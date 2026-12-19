// Provider layer over the local Claude Code and Codex CLIs.
//
// Fast path (default):
//   Claude: one persistent `claude -p --input-format stream-json` process per Dual session.
//           No per-turn startup, live text deltas, real interrupts.
//   Codex:  one shared `codex app-server` (JSON-RPC over stdio) for all sessions.
//           Live text deltas, real interrupts, free rate-limit reads.
// Fallback: one-shot `claude -p` / `codex exec --json` per turn (used for /btw forks
//           and if the fast path cannot start).
//
// runTurn(agent, opts, onEvent) -> { promise, cancel }   promise resolves { sessionId, text, isError, cancelled, stderr, code }
// Normalized events:
//   { kind: 'session', sessionId, model? }
//   { kind: 'text', delta }
//   { kind: 'step', step }                      upsert by step.id
//   { kind: 'usage', inputTokens, outputTokens, costUsd? }
//   { kind: 'limits', agent, fiveHour, weekly } each { pct, resetsAt(ms) } or null
//   { kind: 'error', message }
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { claudePath, codexPath, spawnCli, killTree, lineReader } = require('./proc.cjs');

const PERMS = {
  claude: { read: 'default', edit: 'acceptEdits', full: 'bypassPermissions' },
  codex: { read: 'read-only', edit: 'workspace-write', full: 'danger-full-access' },
};

const limitListeners = new Set();
function onLimits(cb) { limitListeners.add(cb); return () => limitListeners.delete(cb); }
function publishLimits(ev) { for (const l of limitListeners) { try { l(ev); } catch {} } }

const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const isImage = (p) => !!IMAGE_TYPES[path.extname(p).toLowerCase()];
function existingImages(list) { return (list || []).filter((p) => isImage(p) && fs.existsSync(p)).slice(0, 8); }

function clip(s, n = 4000) {
  s = s == null ? '' : String(s);
  return s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more characters)` : s;
}

// ===================================================================== Claude
function describeClaudeTool(name, input = {}) {
  const i = input || {};
  switch (name) {
    case 'Bash': return { type: 'command', title: i.command || 'shell command', detail: i.description };
    case 'Read': return { type: 'read', title: `Read ${i.file_path || ''}` };
    case 'Write': return { type: 'file', title: `Wrote ${i.file_path || ''}` };
    case 'Edit': case 'MultiEdit': return { type: 'file', title: `Edited ${i.file_path || ''}` };
    case 'Glob': return { type: 'search', title: `Found files ${i.pattern || ''}` };
    case 'Grep': return { type: 'search', title: `Searched for ${i.pattern || ''}` };
    case 'WebSearch': return { type: 'search', title: `Web search: ${i.query || ''}` };
    case 'WebFetch': return { type: 'search', title: `Fetched ${i.url || ''}` };
    case 'TodoWrite': return { type: 'note', title: 'Updated plan', detail: (i.todos || []).map((t) => `${t.status === 'completed' ? '✓' : '○'} ${t.content}`).join('\n') };
    default: return { type: 'tool', title: name, detail: clip(JSON.stringify(i), 600) };
  }
}

function claudeLimits(info) {
  const w = info?.unifiedWindows || {};
  const win = (x) => (x && typeof x.utilization === 'number' ? { pct: Math.round(x.utilization * 100), resetsAt: x.resetsAt ? x.resetsAt * 1000 : null } : null);
  return { kind: 'limits', agent: 'claude', fiveHour: win(w.five_hour), weekly: win(w.seven_day) };
}

/** Parses Claude stream-json output for one turn. */
function claudeParser(onEvent) {
  const st = { sessionId: null, text: '', resultText: '', isError: false, done: false };
  const handle = (e) => {
    if (e.type === 'system' && e.subtype === 'init') {
      st.sessionId = e.session_id || st.sessionId;
      onEvent({ kind: 'session', sessionId: st.sessionId, model: e.model });
    } else if (e.type === 'stream_event') {
      const ev = e.event || {};
      if (ev.type === 'content_block_start' && ev.content_block?.type === 'text' && st.text.trim()) {
        st.text += '\n\n'; onEvent({ kind: 'text', delta: '\n\n' });
      } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
        st.text += ev.delta.text; onEvent({ kind: 'text', delta: ev.delta.text });
      }
    } else if (e.type === 'assistant') {
      for (const c of e.message?.content || []) {
        if (c.type === 'tool_use') onEvent({ kind: 'step', step: { id: c.id, status: 'running', ...describeClaudeTool(c.name, c.input) } });
      }
    } else if (e.type === 'user') {
      for (const c of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (c.type !== 'tool_result') continue;
        const out = typeof c.content === 'string' ? c.content : (c.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n');
        onEvent({ kind: 'step', step: { id: c.tool_use_id, status: c.is_error ? 'error' : 'done', output: clip(out) } });
      }
    } else if (e.type === 'rate_limit_event') {
      const l = claudeLimits(e.rate_limit_info); onEvent(l); publishLimits(l);
    } else if (e.type === 'result') {
      st.sessionId = e.session_id || st.sessionId;
      st.isError = !!e.is_error;
      st.resultText = e.result || '';
      const u = e.usage || {};
      onEvent({ kind: 'usage', inputTokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), outputTokens: u.output_tokens || 0, costUsd: e.total_cost_usd });
      st.done = true;
    }
  };
  return { st, handle };
}

function claudeArgs(opts) {
  const args = ['--permission-mode', PERMS.claude[opts.permission] || 'default', '--disallowedTools', 'mcp__codex-bridge__ask_codex'];
  if (opts.model) args.push('--model', opts.model);
  if (opts.effort) args.push('--effort', opts.effort);
  if (opts.systemPrompt) args.push('--append-system-prompt', opts.systemPrompt);
  for (const d of opts.addDirs || []) args.push('--add-dir', d);
  return args;
}

/** One-shot turn (used for /btw forks and as a fallback). */
function claudeOneShot(opts, onEvent) {
  const exe = claudePath();
  if (!exe) throw new Error('Claude Code CLI not found. Install it and make sure `claude` is on your PATH.');
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', ...claudeArgs(opts)];
  if (opts.sessionId) { args.push('--resume', opts.sessionId); if (opts.fork) args.push('--fork-session'); }
  const child = spawnCli(exe, args, { cwd: opts.cwd });
  const p = claudeParser(onEvent);
  let stderr = '', junk = '';
  return wire(child, opts.prompt, (line) => { let e; try { e = JSON.parse(line); } catch { junk = (junk + line + '\n').slice(-2000); return; } try { p.handle(e); } catch {} }, (s) => (stderr += s), () => {
    if (!p.st.text.trim() && p.st.resultText) { p.st.text = p.st.resultText; onEvent({ kind: 'text', delta: p.st.resultText }); }
    return { sessionId: p.st.sessionId, text: p.st.text, isError: p.st.isError, stderr: stderr.trim() || junk.trim() };
  });
}

/** A long-lived Claude process for one Dual session. */
class ClaudeSession {
  constructor(key) { this.key = key; this.proc = null; this.sig = null; this.sessionId = null; this.current = null; this.stderr = ''; this.idle = null; }

  ensure(opts) {
    const sig = JSON.stringify({ m: opts.model || '', e: opts.effort || '', p: opts.permission, s: opts.systemPrompt || '', c: opts.cwd, d: opts.addDirs || [] });
    const alive = this.proc && this.proc.exitCode === null && !this.proc.killed;
    if (alive && sig === this.sig && (!opts.sessionId || opts.sessionId === this.sessionId)) return;
    this.close();
    const exe = claudePath();
    if (!exe) throw new Error('Claude Code CLI not found. Install it and make sure `claude` is on your PATH.');
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', ...claudeArgs(opts)];
    if (opts.sessionId) args.push('--resume', opts.sessionId);
    const proc = spawnCli(exe, args, { cwd: opts.cwd });
    this.proc = proc; this.sig = sig; this.sessionId = opts.sessionId || null; this.stderr = '';
    this.junk = '';
    const reader = lineReader((line) => {
      // Claude prints some errors (usage limits, logged out…) as plain text, not JSON: keep them to show
      let e; try { e = JSON.parse(line); } catch { this.junk = (this.junk + line + '\n').slice(-2000); return; }
      if (e.session_id) this.sessionId = e.session_id;
      const cur = this.current;
      if (!cur) return;
      cur.parser.handle(e);
      if (e.type === 'result') this.finish({});
    });
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (d) => reader.push(d));
    proc.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-4000); });
    proc.stdin.on('error', () => {});
    proc.on('error', (e) => { this.stderr += e.message; });
    proc.on('close', (code) => {
      if (this.proc === proc) this.proc = null;
      if (this.current) this.finish({ exited: true, code });
    });
  }

  finish({ exited, code }) {
    const cur = this.current; if (!cur) return;
    this.current = null;
    clearTimeout(cur.killTimer);
    const st = cur.parser.st;
    if (!st.text.trim() && st.resultText && !cur.cancelled) { st.text = st.resultText; cur.onEvent({ kind: 'text', delta: st.resultText }); }
    cur.resolve({
      sessionId: st.sessionId || this.sessionId, text: st.text, cancelled: cur.cancelled,
      isError: cur.cancelled ? false : (st.isError || (exited && !st.done)),
      stderr: exited && !st.done ? (this.stderr.trim() || this.junk.trim() || (code ? `Claude stopped (exit code ${code}) without saying why. Try running \`claude\` in a terminal to see if it needs a login or hit a usage limit.` : '')) : '', code: exited ? code : 0,
    });
    this.touch();
  }

  turn(opts, onEvent) {
    this.ensure(opts);
    clearTimeout(this.idle);
    if (this.current) throw new Error('Claude is already answering in this session.');
    const parser = claudeParser(onEvent);
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    this.current = { parser, onEvent, resolve, cancelled: false };
    const imgs = existingImages(opts.images);
    const content = imgs.length
      ? [...imgs.map((p) => ({ type: 'image', source: { type: 'base64', media_type: IMAGE_TYPES[path.extname(p).toLowerCase()], data: fs.readFileSync(p).toString('base64') } })), { type: 'text', text: opts.prompt }]
      : opts.prompt;
    this.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');
    return {
      promise,
      cancel: () => {
        const cur = this.current; if (!cur || cur.cancelled) return;
        cur.cancelled = true;
        try { this.proc.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'int-' + Date.now(), request: { subtype: 'interrupt' } }) + '\n'); } catch {}
        cur.killTimer = setTimeout(() => this.close(), 5000); // hard stop if it doesn't wind down
      },
    };
  }

  touch() { clearTimeout(this.idle); this.idle = setTimeout(() => this.close(), 15 * 60 * 1000); }
  close() { clearTimeout(this.idle); const p = this.proc; this.proc = null; if (p) { try { p.stdin.end(); } catch {} killTree(p); } }
}

const claudeSessions = new Map();
function claudeTurn(opts, onEvent) {
  if (opts.fork || !opts.key) return claudeOneShot(opts, onEvent);
  let s = claudeSessions.get(opts.key);
  if (!s) { s = new ClaudeSession(opts.key); claudeSessions.set(opts.key, s); }
  try { return s.turn(opts, onEvent); } catch (e) {
    if (/already answering/.test(e.message)) throw e;
    return claudeOneShot(opts, onEvent);
  }
}

// ===================================================================== Codex
function codexHome() { return process.env.CODEX_HOME || path.join(os.homedir(), '.codex'); }
function codexConfigText() { try { return fs.readFileSync(path.join(codexHome(), 'config.toml'), 'utf8'); } catch { return ''; } }
function codexConfiguredModel() {
  const m = codexConfigText().split(/^\s*\[/m)[0].match(/^\s*model\s*=\s*["']([^"']+)["']/m);
  return m ? m[1] : null;
}

function codexLimitsFrom(rl) {
  if (!rl) return null;
  const out = { kind: 'limits', agent: 'codex', fiveHour: null, weekly: null };
  for (const w of [rl.primary, rl.secondary]) {
    if (!w) continue;
    const v = { pct: Math.round(w.usedPercent ?? 0), resetsAt: w.resetsAt ? w.resetsAt * 1000 : null };
    if ((w.windowDurationMins ?? 0) >= 1440) out.weekly = v; else out.fiveHour = v;
  }
  return out;
}

function codexStep(it) {
  const status = (s) => (s === 'failed' || s === 'declined' ? 'error' : s === 'inProgress' ? 'running' : 'done');
  switch (it.type) {
    case 'commandExecution': {
      const cmd = Array.isArray(it.command) ? it.command.join(' ') : it.command;
      return { id: it.id, type: 'command', title: cmd || 'command', status: status(it.status), output: it.aggregatedOutput ? clip(it.aggregatedOutput) : undefined, detail: it.exitCode != null ? `exit ${it.exitCode}` : undefined };
    }
    case 'fileChange':
      return { id: it.id, type: 'file', status: status(it.status), title: (it.changes || []).map((c) => `${c.kind?.type === 'add' ? 'Created' : c.kind?.type === 'delete' ? 'Deleted' : 'Edited'} ${c.path}`).join('\n') || 'File change', output: (it.changes || []).map((c) => c.diff).filter(Boolean).join('\n').slice(0, 4000) || undefined };
    case 'mcpToolCall':
      return { id: it.id, type: 'tool', title: `${it.server}.${it.tool}`, status: it.error ? 'error' : status(it.status), detail: it.error ? String(it.error.message || it.error) : undefined };
    case 'dynamicToolCall':
      return { id: it.id, type: 'tool', title: it.tool || 'tool', status: it.success === false ? 'error' : status(it.status) };
    case 'webSearch':
      return { id: it.id, type: 'search', title: `Web search: ${it.query || ''}`, status: 'done' };
    case 'plan':
      return { id: it.id, type: 'note', title: 'Updated plan', detail: it.text, status: 'done' };
    default: return null;
  }
}

class CodexServer {
  constructor() { this.proc = null; this.ready = null; this.pending = new Map(); this.nextId = 1; this.threads = new Map(); this.loaded = new Map(); this.stderr = ''; }

  ensure() {
    if (this.ready && this.proc && this.proc.exitCode === null) return this.ready;
    const exe = codexPath();
    if (!exe) return Promise.reject(new Error('Codex CLI not found. Install it and make sure `codex` is on your PATH.'));
    const args = ['app-server'];
    // The claude-codex-bridge MCP is useless inside Dual; skip starting it.
    if (/^\s*\[mcp_servers\.claude-bridge\]/m.test(codexConfigText())) args.push('-c', 'mcp_servers.claude-bridge.enabled=false');
    const proc = spawnCli(exe, args, {});
    this.proc = proc; this.loaded.clear(); this.stderr = '';
    const reader = lineReader((line) => { let m; try { m = JSON.parse(line); } catch { return; } this.onMessage(m); });
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (d) => reader.push(d));
    proc.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-4000); });
    proc.stdin.on('error', () => {});
    proc.on('close', () => {
      if (this.proc === proc) { this.proc = null; this.ready = null; }
      for (const [, p] of this.pending) p.reject(new Error('Codex app-server stopped. ' + this.stderr.trim().split('\n').pop()));
      this.pending.clear();
      for (const [, h] of this.threads) h('closed', {});
    });
    this.ready = (async () => {
      await this.request('initialize', { clientInfo: { name: 'dual', title: 'Dual', version: '0.2.0' } }, 20000);
      this.notify('initialized');
    })();
    this.ready.catch(() => { this.ready = null; killTree(proc); });
    return this.ready;
  }

  request(method, params, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      if (!this.proc) return reject(new Error('Codex app-server is not running'));
      const id = this.nextId++;
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`Codex ${method} timed out`)); }, timeoutMs);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.proc.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }
  notify(method, params) { if (this.proc) this.proc.stdin.write(JSON.stringify(params ? { method, params } : { method }) + '\n'); }

  onMessage(m) {
    if (m.id != null && !m.method) {
      const p = this.pending.get(m.id); if (!p) return;
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message || JSON.stringify(m.error))); else p.resolve(m.result);
      return;
    }
    if (m.id != null && m.method) {
      // Server-initiated request (approvals etc.). Dual runs with approvalPolicy "never", so decline anything else.
      this.proc?.stdin.write(JSON.stringify({ id: m.id, error: { code: -32601, message: 'Not supported by Dual' } }) + '\n');
      return;
    }
    if (m.method === 'account/rateLimits/updated') { const l = codexLimitsFrom(m.params?.rateLimits); if (l) publishLimits(l); return; }
    const tid = m.params?.threadId;
    const h = tid && this.threads.get(tid);
    if (h) h(m.method, m.params);
  }

  async rateLimits() {
    await this.ensure();
    const r = await this.request('account/rateLimits/read', undefined, 20000);
    return codexLimitsFrom(r?.rateLimits);
  }

  async openThread(opts) {
    const sandbox = PERMS.codex[opts.permission] || 'read-only';
    const base = { cwd: opts.cwd, sandbox, approvalPolicy: 'never', ...(opts.model ? { model: opts.model } : {}), ...(opts.systemPrompt ? { developerInstructions: opts.systemPrompt } : {}) };
    let r;
    if (opts.fork && opts.sessionId) {
      r = await this.request('thread/fork', { ...base, threadId: opts.sessionId, ephemeral: true, excludeTurns: true });
    } else if (opts.sessionId) {
      const l = this.loaded.get(opts.sessionId);
      if (l && l.sandbox === sandbox && l.cwd === opts.cwd && l.model === (opts.model || '')) return { threadId: opts.sessionId, model: l.resolvedModel };
      if (l) await this.request('thread/unsubscribe', { threadId: opts.sessionId }).catch(() => {});
      r = await this.request('thread/resume', { ...base, threadId: opts.sessionId, excludeTurns: true });
    } else {
      r = await this.request('thread/start', base);
    }
    const threadId = r.thread.id;
    if (!opts.fork) this.loaded.set(threadId, { sandbox, cwd: opts.cwd, model: opts.model || '', resolvedModel: r.model });
    return { threadId, model: r.model };
  }

  turn(opts, onEvent) {
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    const st = { threadId: null, turnId: null, text: '', cancelled: false, isError: false, lastItem: null, streamed: new Set(), outputs: new Map(), usage: null, done: false };
    const finish = (extra = {}) => {
      if (st.done) return; st.done = true;
      if (st.threadId) this.threads.delete(st.threadId);
      if (st.usage) onEvent({ kind: 'usage', inputTokens: st.usage.inputTokens || 0, outputTokens: st.usage.outputTokens || 0 });
      resolve({ sessionId: opts.fork ? null : st.threadId, text: st.text, isError: st.isError, cancelled: st.cancelled, stderr: extra.stderr || '', code: 0 });
    };
    const addText = (itemId, delta) => {
      if (st.lastItem !== itemId && st.text.trim()) { st.text += '\n\n'; onEvent({ kind: 'text', delta: '\n\n' }); }
      st.lastItem = itemId;
      st.text += delta; onEvent({ kind: 'text', delta });
    };
    const handler = (method, p) => {
      switch (method) {
        case 'turn/started': if (!st.turnId) st.turnId = p.turn?.id; break;
        case 'item/agentMessage/delta': st.streamed.add(p.itemId); addText(p.itemId, p.delta); break;
        case 'item/started': case 'item/completed': {
          const it = p.item || {};
          if (it.type === 'agentMessage') { if (method === 'item/completed' && !st.streamed.has(it.id) && it.text) addText(it.id, it.text); break; }
          const s = codexStep(it);
          if (s) { if (s.type === 'command' && !s.output && st.outputs.get(it.id)) s.output = clip(st.outputs.get(it.id)); onEvent({ kind: 'step', step: s }); }
          break;
        }
        case 'item/commandExecution/outputDelta': {
          const o = (st.outputs.get(p.itemId) || '') + (p.delta || '');
          st.outputs.set(p.itemId, o.slice(-8000));
          onEvent({ kind: 'step', step: { id: p.itemId, output: clip(o.slice(-8000)) } });
          break;
        }
        case 'thread/tokenUsage/updated': st.usage = p.tokenUsage?.last || st.usage; break;
        case 'error': if (!p.willRetry) { st.isError = true; onEvent({ kind: 'error', message: p.error?.message || 'Codex error' }); } break;
        case 'turn/completed': {
          const t = p.turn || {};
          if (t.status === 'interrupted') st.cancelled = true;
          if (t.status === 'failed') { st.isError = true; if (t.error?.message) onEvent({ kind: 'error', message: t.error.message }); }
          finish();
          break;
        }
        case 'closed': st.isError = !st.cancelled; finish({ stderr: 'Codex app-server stopped unexpectedly. ' + this.stderr.trim().split('\n').slice(-3).join('\n') }); break;
      }
    };

    let fallback = null;
    (async () => {
      try {
        try { await this.ensure(); } catch (e) {
          // app-server unavailable (older Codex?) -> use `codex exec` from now on
          codexFastPathBroken = true;
          fallback = codexExec(opts, onEvent);
          return fallback.promise.then((r) => { st.done = true; resolve(r); }, (err) => { st.isError = true; finish({ stderr: err.message }); });
        }
        const th = await this.openThread(opts);
        st.threadId = th.threadId;
        this.threads.set(th.threadId, handler);
        onEvent({ kind: 'session', sessionId: opts.fork ? null : th.threadId, model: th.model });
        if (st.cancelled) return finish();
        const input = [...existingImages(opts.images).map((p) => ({ type: 'localImage', path: p })), { type: 'text', text: opts.prompt }];
        const r = await this.request('turn/start', { threadId: th.threadId, input, ...(opts.model ? { model: opts.model } : {}), ...(opts.effort ? { effort: opts.effort } : {}), ...(opts.tier ? { serviceTierForTurn: opts.tier } : {}) });
        st.turnId = st.turnId || r?.turn?.id;
        if (st.cancelled) this.interrupt(st);
      } catch (e) { st.isError = true; finish({ stderr: e.message }); }
    })();

    return {
      promise,
      cancel: () => {
        if (fallback) return fallback.cancel();
        if (st.done || st.cancelled) return;
        st.cancelled = true;
        this.interrupt(st);
        setTimeout(() => finish(), 6000); // in case the server never confirms
      },
    };
  }

  interrupt(st) { if (st.threadId && st.turnId) this.request('turn/interrupt', { threadId: st.threadId, turnId: st.turnId }, 10000).catch(() => {}); }
  close() { if (this.proc) { try { this.proc.stdin.end(); } catch {} killTree(this.proc); } this.proc = null; this.ready = null; }
}

const codexServer = new CodexServer();
let codexFastPathBroken = false;

/** Fallback: one `codex exec --json` per turn. */
function codexExec(opts, onEvent) {
  const exe = codexPath();
  if (!exe) throw new Error('Codex CLI not found. Install it and make sure `codex` is on your PATH.');
  const args = ['exec', '--json', '--skip-git-repo-check', '-c', 'approval_policy="never"', '-c', `sandbox_mode="${PERMS.codex[opts.permission] || 'read-only'}"`];
  if (opts.model) args.push('-m', opts.model);
  if (opts.cwd) args.push('-C', opts.cwd);
  for (const img of existingImages(opts.images)) args.push('-i', img);
  if (opts.effort) args.push('-c', `model_reasoning_effort="${opts.effort}"`);
  if (opts.sessionId) args.push(opts.fork ? 'fork' : 'resume', opts.sessionId, '-'); else args.push('-');
  const prompt = !opts.sessionId && opts.systemPrompt ? `${opts.systemPrompt}\n\n${opts.prompt}` : opts.prompt;
  const model = opts.model || codexConfiguredModel();
  const child = spawnCli(exe, args, { cwd: opts.cwd });
  let sessionId = opts.sessionId && !opts.fork ? opts.sessionId : null;
  let text = '', stderr = '', isError = false;
  const handle = (line) => {
    let e; try { e = JSON.parse(line); } catch { return; }
    if (e.type === 'thread.started') { sessionId = e.thread_id; onEvent({ kind: 'session', sessionId, model }); }
    else if (/^item\./.test(e.type)) {
      const it = e.item || {};
      const done = e.type === 'item.completed';
      if (it.type === 'agent_message') { if (done) { const d = (text.trim() ? '\n\n' : '') + (it.text || ''); text += d; onEvent({ kind: 'text', delta: d }); } }
      else if (it.type === 'command_execution') onEvent({ kind: 'step', step: { id: it.id, type: 'command', title: it.command, status: done ? (it.exit_code ? 'error' : 'done') : 'running', output: it.aggregated_output ? clip(it.aggregated_output) : undefined, detail: it.exit_code != null ? `exit ${it.exit_code}` : undefined } });
      else if (it.type === 'file_change') onEvent({ kind: 'step', step: { id: it.id, type: 'file', status: done ? 'done' : 'running', title: (it.changes || []).map((c) => `${c.kind === 'add' ? 'Created' : c.kind === 'delete' ? 'Deleted' : 'Edited'} ${c.path}`).join('\n') } });
    } else if (e.type === 'turn.completed') { const u = e.usage || {}; onEvent({ kind: 'usage', inputTokens: u.input_tokens || 0, outputTokens: u.output_tokens || 0 }); }
    else if (e.type === 'turn.failed' || e.type === 'error') { isError = true; onEvent({ kind: 'error', message: e.error?.message || e.message || 'Codex error' }); }
  };
  return wire(child, prompt, handle, (s) => (stderr += s), () => ({ sessionId, text, isError, stderr }));
}

function codexTurn(opts, onEvent) {
  if (codexFastPathBroken) return codexExec(opts, onEvent);
  return codexServer.turn(opts, onEvent);
}

// ===================================================================== shared
function wire(child, prompt, onLine, onErr, finish) {
  let cancelled = false;
  const reader = lineReader(onLine);
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (d) => reader.push(d));
  child.stderr.on('data', (d) => onErr(d));
  const promise = new Promise((resolve, reject) => {
    child.on('error', (e) => reject(e));
    child.on('close', (code) => { reader.flush(); resolve({ ...finish(), code, cancelled }); });
  });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt, 'utf8');
  return { promise, cancel() { cancelled = true; killTree(child); } };
}

function runTurn(agent, opts, onEvent) {
  return agent === 'claude' ? claudeTurn(opts, onEvent) : codexTurn(opts, onEvent);
}

/** Models the user's Codex account can use, with their reasoning-effort levels. */
async function listCodexModels() {
  await codexServer.ensure();
  const out = []; let cursor = null;
  for (let i = 0; i < 5; i++) {
    const r = await codexServer.request('model/list', cursor ? { cursor } : {}, 20000);
    for (const m of r.data || []) {
      if (m.hidden) continue;
      out.push({ id: m.model || m.id, name: m.displayName || m.id, description: m.description || '', isDefault: !!m.isDefault,
        efforts: (m.supportedReasoningEfforts || []).map((e) => ({ value: e.reasoningEffort, description: e.description || '' })),
        defaultEffort: m.defaultReasoningEffort || null,
        tiers: (m.serviceTiers || []).map((t) => ({ id: t.id, name: t.name, description: t.description || '' })), defaultTier: m.defaultServiceTier || null });
    }
    cursor = r.nextCursor; if (!cursor) break;
  }
  return out;
}

/** Free read of Codex's 5-hour / weekly limits (no model call). Also warms up the app-server. */
async function readCodexLimits() {
  try { return await codexServer.rateLimits(); } catch { return null; }
}

/** Claude has no free read; a tiny Haiku call returns the current limits. */
function readClaudeLimits() {
  return new Promise((resolve) => {
    let got = null;
    try {
      const h = claudeOneShot({ prompt: 'Reply with just: ok', model: 'haiku', permission: 'read', cwd: os.tmpdir() }, (ev) => { if (ev.kind === 'limits') got = ev; });
      h.promise.then(() => resolve(got), () => resolve(null));
      setTimeout(() => { h.cancel(); resolve(got); }, 45000);
    } catch { resolve(null); }
  });
}

function closeSession(key) { const s = claudeSessions.get(key); if (s) { s.close(); claudeSessions.delete(key); } }
function shutdownAll() { for (const s of claudeSessions.values()) s.close(); claudeSessions.clear(); codexServer.close(); }

module.exports = { listCodexModels, isImage, runTurn, onLimits, readCodexLimits, readClaudeLimits, closeSession, shutdownAll, codexConfiguredModel, setCodexFallback: (v) => (codexFastPathBroken = v) };
