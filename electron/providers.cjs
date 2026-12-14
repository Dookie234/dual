// Provider abstraction over the local Claude Code and Codex CLIs.
// Each runTurn() streams normalized events and resolves with the turn result.
//
// Normalized events:
//   { kind: 'session', sessionId, model? }
//   { kind: 'text', delta }                 streaming answer text
//   { kind: 'step', step }                  a tool/command/file step started or finished (upsert by step.id)
//   { kind: 'usage', inputTokens, outputTokens, costUsd? }
//   { kind: 'error', message }
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { claudePath, codexPath, spawnCli, killTree, lineReader } = require('./proc.cjs');

const PERMS = {
  claude: { read: 'default', edit: 'acceptEdits', full: 'bypassPermissions' },
  codex: { read: 'read-only', edit: 'workspace-write', full: 'danger-full-access' },
};

function clip(s, n = 4000) {
  s = s == null ? '' : String(s);
  return s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more characters)` : s;
}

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

// ---------------------------------------------------------------- Claude
function claudeTurn(opts, onEvent) {
  const exe = claudePath();
  if (!exe) throw new Error('Claude Code CLI not found. Install it and make sure `claude` is on your PATH.');
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-mode', PERMS.claude[opts.permission] || 'default',
    '--disallowedTools', 'mcp__codex-bridge__ask_codex'];
  if (opts.model) args.push('--model', opts.model);
  if (opts.systemPrompt) args.push('--append-system-prompt', opts.systemPrompt);
  if (opts.sessionId) { args.push('--resume', opts.sessionId); if (opts.fork) args.push('--fork-session'); }
  for (const d of opts.addDirs || []) args.push('--add-dir', d);

  const child = spawnCli(exe, args, { cwd: opts.cwd });
  let sessionId = opts.sessionId && !opts.fork ? opts.sessionId : null;
  let text = '';
  let stderr = '';
  let isError = false;
  let resultText = '';
  const toolNames = new Map();

  const handle = (line) => {
    let e; try { e = JSON.parse(line); } catch { return; }
    if (e.type === 'system' && e.subtype === 'init') {
      sessionId = e.session_id || sessionId;
      onEvent({ kind: 'session', sessionId, model: e.model });
    } else if (e.type === 'stream_event') {
      const ev = e.event || {};
      if (ev.type === 'content_block_start' && ev.content_block?.type === 'text' && text.trim()) {
        text += '\n\n'; onEvent({ kind: 'text', delta: '\n\n' });
      } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
        text += ev.delta.text; onEvent({ kind: 'text', delta: ev.delta.text });
      }
    } else if (e.type === 'assistant') {
      for (const c of e.message?.content || []) {
        if (c.type === 'tool_use') {
          toolNames.set(c.id, c.name);
          onEvent({ kind: 'step', step: { id: c.id, status: 'running', ...describeClaudeTool(c.name, c.input) } });
        }
      }
    } else if (e.type === 'user') {
      const content = Array.isArray(e.message?.content) ? e.message.content : [];
      for (const c of content) {
        if (c.type !== 'tool_result') continue;
        const out = typeof c.content === 'string' ? c.content
          : (c.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n');
        onEvent({ kind: 'step', step: { id: c.tool_use_id, status: c.is_error ? 'error' : 'done', output: clip(out) } });
      }
    } else if (e.type === 'result') {
      sessionId = e.session_id || sessionId;
      isError = !!e.is_error;
      resultText = e.result || '';
      const u = e.usage || {};
      onEvent({ kind: 'usage', inputTokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), outputTokens: u.output_tokens || 0, costUsd: e.total_cost_usd });
      if (isError) onEvent({ kind: 'error', message: resultText || e.subtype || 'Claude returned an error' });
    }
  };

  return wire(child, opts.prompt, handle, (s) => (stderr += s), () => {
    if (!text.trim() && resultText) { text = resultText; onEvent({ kind: 'text', delta: resultText }); }
    return { sessionId, text, isError, stderr };
  });
}

// ---------------------------------------------------------------- Codex
function codexConfiguredModel() {
  try {
    const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    const toml = fs.readFileSync(path.join(home, 'config.toml'), 'utf8');
    const top = toml.split(/^\s*\[/m)[0];
    const m = top.match(/^\s*model\s*=\s*["']([^"']+)["']/m);
    return m ? m[1] : null;
  } catch { return null; }
}

function codexTurn(opts, onEvent) {
  const exe = codexPath();
  if (!exe) throw new Error('Codex CLI not found. Install it and make sure `codex` is on your PATH.');
  const args = ['exec', '--json', '--skip-git-repo-check',
    '-c', 'approval_policy="never"',
    '-c', `sandbox_mode="${PERMS.codex[opts.permission] || 'read-only'}"`];
  if (opts.model) args.push('-m', opts.model);
  if (opts.cwd) args.push('-C', opts.cwd);
  if (opts.sessionId) args.push(opts.fork ? 'fork' : 'resume', opts.sessionId, '-');
  else args.push('-');

  const model = opts.model || codexConfiguredModel();
  const child = spawnCli(exe, args, { cwd: opts.cwd });
  let sessionId = opts.sessionId && !opts.fork ? opts.sessionId : null;
  let text = '';
  let stderr = '';
  let isError = false;

  const stepFor = (it, status) => {
    switch (it.type) {
      case 'command_execution':
        return { id: it.id, type: 'command', title: it.command, status: status === 'done' && it.exit_code && it.exit_code !== 0 ? 'error' : status, output: it.aggregated_output ? clip(it.aggregated_output) : undefined, detail: it.exit_code != null ? `exit ${it.exit_code}` : undefined };
      case 'file_change':
        return { id: it.id, type: 'file', title: (it.changes || []).map((c) => `${c.kind === 'add' ? 'Created' : c.kind === 'delete' ? 'Deleted' : 'Edited'} ${c.path}`).join('\n') || 'File change', status };
      case 'mcp_tool_call':
        return { id: it.id, type: 'tool', title: `${it.server}.${it.tool}`, status: it.status === 'failed' ? 'error' : status };
      case 'web_search':
        return { id: it.id, type: 'search', title: `Web search: ${it.query || ''}`, status };
      case 'todo_list':
        return { id: it.id, type: 'note', title: 'Updated plan', detail: (it.items || []).map((t) => `${t.completed ? '✓' : '○'} ${t.text}`).join('\n'), status };
      default: return null;
    }
  };

  const handle = (line) => {
    let e; try { e = JSON.parse(line); } catch { return; }
    switch (e.type) {
      case 'thread.started':
        sessionId = e.thread_id; onEvent({ kind: 'session', sessionId, model }); break;
      case 'item.started': case 'item.updated': case 'item.completed': {
        const it = e.item || {};
        const done = e.type === 'item.completed';
        if (it.type === 'agent_message' && done) {
          const delta = (text.trim() ? '\n\n' : '') + (it.text || '');
          text += delta; onEvent({ kind: 'text', delta });
        } else if (it.type !== 'reasoning' && it.type !== 'agent_message') {
          const s = stepFor(it, done ? 'done' : 'running');
          if (s) onEvent({ kind: 'step', step: s });
          if (it.type === 'error') onEvent({ kind: 'error', message: it.message });
        }
        break;
      }
      case 'turn.completed': {
        const u = e.usage || {};
        onEvent({ kind: 'usage', inputTokens: u.input_tokens || 0, outputTokens: u.output_tokens || 0 });
        break;
      }
      case 'turn.failed': isError = true; onEvent({ kind: 'error', message: e.error?.message || 'Codex turn failed' }); break;
      case 'error': isError = true; onEvent({ kind: 'error', message: e.message || 'Codex error' }); break;
    }
  };

  if (model) setTimeout(() => onEvent({ kind: 'session', sessionId, model }), 0);
  return wire(child, opts.prompt, handle, (s) => (stderr += s), () => ({ sessionId, text, isError, stderr }));
}

// ---------------------------------------------------------------- shared
function wire(child, prompt, onLine, onErr, finish) {
  let cancelled = false;
  const reader = lineReader(onLine);
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (d) => reader.push(d));
  child.stderr.on('data', (d) => onErr(d));
  const promise = new Promise((resolve, reject) => {
    child.on('error', (e) => reject(e));
    child.on('close', (code) => {
      reader.flush();
      const r = finish();
      resolve({ ...r, code, cancelled });
    });
  });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt, 'utf8');
  return { promise, cancel() { cancelled = true; killTree(child); } };
}

const providers = { claude: claudeTurn, codex: codexTurn };

/** Start a turn. Returns { promise, cancel }. */
function runTurn(agent, opts, onEvent) {
  return providers[agent](opts, onEvent);
}

module.exports = { runTurn, codexConfiguredModel };
