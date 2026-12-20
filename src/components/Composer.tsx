import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isRemoteClient } from '../webapi';
import { ArrowUp, Cpu, Zap, ChevronDown, Lock, Paperclip, PencilLine, ShieldAlert, Square, X, Loader2 } from 'lucide-react';
import { useStore } from '../store';
import { CLAUDE_EFFORTS, CLAUDE_MODELS, ModelPanel, fastTier, isFast, loadCodexModels, shortModel, useCodexModels } from './ModelPicker';
import { IMAGE_RE, imageUrl } from '../webapi';
import type { AgentId, AgentPrefs, Mode, Permission, Settings, Skill, Target } from '../types';
import { AGENT_NAME, MODE_HINT, MODE_LABEL } from '../types';
import { AgentMark, IconSwap, Logo, MenuItem, Popover } from './ui';

const COMMANDS = [
  { cmd: '/goal', args: 'what should be done', desc: 'Split it, build in parallel, cross-check until done (needs Can edit)' },
  { cmd: '/loop', args: 'what should be done', desc: 'Take turns until the goal is done and both agents agree' },
  { cmd: '/btw', args: 'claude|codex question', desc: 'Side question in a private fork. Does not interrupt.' },
  { cmd: '/claude', args: 'message', desc: 'Send to Claude only' },
  { cmd: '/codex', args: 'message', desc: 'Send to Codex only' },
  { cmd: '/both', args: 'message', desc: 'Send to both agents' },
  { cmd: '/stop', args: '', desc: 'Stop all agents now' },
  { cmd: '/next', args: 'claude|codex', desc: 'Let one agent respond next' },
  { cmd: '/first', args: 'claude|codex', desc: 'Choose who answers first' },
  { cmd: '/model', args: 'claude|codex <model>', desc: 'Switch model, e.g. /model claude opus' },
  { cmd: '/effort', args: 'claude|codex <level>', desc: 'Set effort, e.g. /effort codex high' },
  { cmd: '/fast', args: 'on|off', desc: 'Codex Fast mode (quicker, uses more of your limit)' },
  { cmd: '/mode', args: 'collaborate|debate|build|free|manual', desc: 'Switch collaboration mode' },
  { cmd: '/turns', args: 'number', desc: 'Agent turns per message' },
  { cmd: '/edit', args: 'on|off|full', desc: 'File edit permission' },
  { cmd: '/folder', args: '', desc: 'Choose the workspace folder' },
  { cmd: '/new', args: '', desc: 'Start a new session' },
  { cmd: '/settings', args: '', desc: 'Open settings' },
];
const MODES: Mode[] = ['collaborate', 'debate', 'build-review', 'free', 'manual', 'goal', 'loop'];
const MODE_ALIAS: Record<string, Mode> = { collaborate: 'collaborate', collab: 'collaborate', debate: 'debate', build: 'build-review', review: 'build-review', 'build-review': 'build-review', free: 'free', manual: 'manual', goal: 'goal', parallel: 'goal', loop: 'loop' };
const PERM: Record<Permission, { label: string; desc: string; Icon: typeof Lock }> = {
  read: { label: 'Read only', desc: 'Agents can read and run safe commands', Icon: Lock },
  edit: { label: 'Can edit', desc: 'Agents can edit files in the workspace', Icon: PencilLine },
  full: { label: 'Full access', desc: 'No sandbox. Use with care', Icon: ShieldAlert },
};

export function Composer({ centered = false }: { centered?: boolean }) {
  const activeId = useStore((s) => s.activeId);
  const meta = useStore((s) => (s.activeId ? s.meta[s.activeId] : undefined));
  const settings = useStore((s) => s.settings)!;
  const draft = useStore((s) => s.draft);
  const setDraft = useStore((s) => s.setDraft);
  const toast = useStore((s) => s.toast);
  const [attachments, setAttachments] = useState<string[]>([]);
  const codexModels = useCodexModels();
  const modelBtn = useRef<HTMLButtonElement>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [dragging, setDragging] = useState(false);

  /** Pasted or dropped images: saved by Dual, then attached (both agents see the actual image). */
  const addImages = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return false;
    for (const f of imgs) {
      if (f.size > 20 * 1024 * 1024) { toast('error', `${f.name || 'Image'} is larger than 20 MB.`); continue; }
      try {
        const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
        const file = await window.dual.saveImage(dataUrl);
        setPreviews((p) => ({ ...p, [file]: dataUrl }));
        setAttachments((a) => [...new Set([...a, file])]);
      } catch (e) { toast('error', (e as Error).message); }
    }
    return true;
  };
  /** Files picked on a phone: images go through the image path (previews), others are uploaded to the PC. */
  const phoneFiles = useRef<HTMLInputElement>(null);
  const uploadFiles = async (files: File[]) => {
    await addImages(files);
    for (const f of files.filter((x) => !x.type.startsWith('image/'))) {
      if (f.size > 25 * 1024 * 1024) { toast('error', `${f.name} is larger than 25 MB.`); continue; }
      try {
        const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
        const file = await window.dual.saveUpload(f.name, dataUrl);
        setAttachments((a) => [...new Set([...a, file])]);
      } catch (e) { toast('error', (e as Error).message); }
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (files.some((f) => f.type.startsWith('image/'))) { e.preventDefault(); addImages(files); }
  };
  const onDrop = (e: React.DragEvent) => {
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (files.length) { e.preventDefault(); if (!files.some((f) => f.type.startsWith('image/'))) toast('info', 'Drop images here, or use the paperclip to attach other files.'); else addImages(files); }
  };
  const [menu, setMenu] = useState<null | 'agent' | 'mode' | 'perm' | 'model'>(null);
  const [stopping, setStopping] = useState(false);
  const [hl, setHl] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const agentBtn = useRef<HTMLButtonElement>(null);
  const modeBtn = useRef<HTMLButtonElement>(null);
  const permBtn = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const target: Target = meta?.target ?? settings.target;
  const mode: Mode = meta?.mode ?? settings.mode;
  const permission: Permission = meta?.permission ?? settings.permission;
  const starter: AgentId = meta?.starter ?? settings.startAgent;
  const running = !!meta?.running;

  useEffect(() => { if (!running) setStopping(false); }, [running]);
  useEffect(() => { ta.current?.focus(); }, [activeId]);
  useLayoutEffect(() => {
    const el = ta.current; if (!el) return;
    el.style.height = '0px'; el.style.height = Math.min(el.scrollHeight, 260) + 'px';
  }, [draft]);

  const models: AgentPrefs = meta?.models ?? settings.models;
  const efforts: AgentPrefs = meta?.efforts ?? settings.efforts ?? {};
  const tiers: AgentPrefs = meta?.tiers ?? settings.tiers ?? {};
  const codexFast = target !== 'claude' && isFast(tiers, codexModels, models.codex);
  const setOpt = async (patch: { target?: Target; mode?: Mode; permission?: Permission; starter?: AgentId; models?: AgentPrefs; efforts?: AgentPrefs; tiers?: AgentPrefs }) => {
    if (activeId) {
      await window.dual.update(activeId, patch);
      // picks are also remembered as the default for new chats
      if (patch.models || patch.efforts || patch.tiers) {
        const cur = useStore.getState().settings!;
        useStore.setState({ settings: { ...cur, ...(patch.models ? { models: { ...cur.models, ...patch.models } as Settings['models'] } : {}), ...(patch.efforts ? { efforts: { ...cur.efforts, ...patch.efforts } } : {}), ...(patch.tiers ? { tiers: { ...cur.tiers, ...patch.tiers } } : {}) } });
      }
    } else {
      const { starter: st, models: m, efforts: e, tiers: tr, ...rest } = patch;
      const cur = useStore.getState().settings!;
      await useStore.getState().saveSettings({ ...rest, ...(st ? { startAgent: st } : {}), ...(m ? { models: { ...cur.models, ...m } as Settings['models'] } : {}), ...(e ? { efforts: { ...cur.efforts, ...e } } : {}), ...(tr ? { tiers: { ...cur.tiers, ...tr } } : {}) });
    }
  };

  // skills for the slash menu (reloaded when settings change, e.g. a skill is added or turned off)
  const [skills, setSkills] = useState<Skill[]>([]);
  const settingsVer = useStore((s) => s.settings);
  useEffect(() => { window.dual.skills().then(setSkills).catch(() => {}); }, [settingsVer]);

  // slash suggestions while typing the command word
  const suggestions = useMemo(() => {
    const m = /^\/(\S*)$/.exec(draft);
    if (!m) return [];
    const q = m[1].toLowerCase();
    const sk = skills.filter((k) => k.enabled).map((k) => ({ cmd: '/' + k.name, args: 'request', desc: k.description, skill: true }));
    return [...COMMANDS.map((c) => ({ ...c, skill: false })), ...sk].filter((c) => c.cmd.slice(1).startsWith(q));
  }, [draft, skills]);
  useEffect(() => setHl(0), [suggestions.length]);

  const ensureSession = async () => activeId || (await useStore.getState().newSession());

  const [pendingGoal, setPendingGoal] = useState<string | null>(null);
  const sendText = async (text: string, t: Target = target, m: Mode = mode, perm: Permission = permission) => {
    // parallel /goal writes files at the same time: ask before running it read-only
    if (m === 'goal' && t === 'both' && perm === 'read') { setPendingGoal(text); return; }
    setPendingGoal(null);
    const id = await ensureSession();
    setDraft(''); setAttachments([]);
    await window.dual.send(id, { text, target: t, mode: m, attachments, permission: perm, starter });
  };

  const runCommand = async (raw: string) => {
    const [, cmd, rest = ''] = /^\/(\w+)\s*([\s\S]*)$/.exec(raw) || [];
    const arg = rest.trim();
    const agentArg = (s: string): AgentId | null => (/^(claude|codex)$/i.test(s) ? (s.toLowerCase() as AgentId) : null);
    switch ((cmd || '').toLowerCase()) {
      case 'btw': {
        const [first, ...more] = arg.split(/\s+/);
        const named = agentArg((first || '').replace(/^[\[(<@]+|[\])>:,]+$/g, '')); // also [codex], @codex, codex:
        const agent: AgentId = named || (target === 'codex' ? 'codex' : 'claude');
        const q = (named ? more.join(' ') : arg).trim();
        if (!q) return toast('info', 'Usage: /btw [claude|codex] your question');
        const id = await ensureSession(); setDraft('');
        return window.dual.btw(id, agent, q);
      }
      case 'goal': {
        if (!arg) { await setOpt({ mode: 'goal', target: 'both' }); setDraft(''); return toast('success', 'Goal mode: describe the goal and send. They split it, build in parallel and cross-check until done.'); }
        await setOpt({ mode: 'goal', target: 'both' });
        return sendText(arg, 'both', 'goal');
      }
      case 'loop': {
        if (!arg) { await setOpt({ mode: 'loop', target: 'both' }); setDraft(''); return toast('success', 'Loop mode: describe the goal and send. They take turns until it is done.'); }
        if (permission === 'read') toast('info', 'Heads up: agents are read-only. Use /edit on if the goal needs file changes.');
        await setOpt({ mode: 'loop', target: 'both' });
        return sendText(arg, 'both', 'loop');
      }
      case 'model': case 'effort': {
        const [who, val = ''] = arg.split(/\s+/);
        const a = agentArg(who || '');
        if (!a) return toast('info', `Usage: /${cmd.toLowerCase()} claude|codex <${cmd.toLowerCase() === 'model' ? 'model' : 'level'}>`);
        if (cmd.toLowerCase() === 'model') {
          let id = val.toLowerCase() === 'default' ? '' : val;
          if (a === 'claude') { const hit = CLAUDE_MODELS.find((m) => m.id && (m.id === id.toLowerCase() || m.name.toLowerCase().startsWith(id.toLowerCase()))); if (hit) id = hit.id; }
          else { const list = await loadCodexModels(); const hit = list.find((m) => m.id.toLowerCase() === id.toLowerCase() || m.name.toLowerCase() === id.toLowerCase()); if (hit) id = hit.id; else if (id && list.length) return toast('info', `Codex models: ${list.map((m) => m.id).join(', ')}`); }
          await setOpt({ models: { [a]: id } }); setDraft('');
          return toast('success', `${AGENT_NAME[a]} model: ${id || 'default'}`);
        }
        const lv = val.toLowerCase().replace(/^extra[- ]?high$/, 'xhigh');
        const allowed = a === 'claude' ? CLAUDE_EFFORTS : ((await loadCodexModels()).find((m) => m.id === models.codex) || (await loadCodexModels()).find((m) => m.isDefault))?.efforts.map((x) => x.value) || [];
        if (lv && lv !== 'default' && allowed.length && !allowed.includes(lv)) return toast('info', `${AGENT_NAME[a]} effort: ${allowed.join(', ')}`);
        await setOpt({ efforts: { [a]: lv === 'default' ? '' : lv } }); setDraft('');
        return toast('success', `${AGENT_NAME[a]} effort: ${lv && lv !== 'default' ? lv : 'default'}`);
      }
      case 'fast': {
        const t = fastTier(await loadCodexModels(), models.codex);
        if (!t) return toast('info', 'This Codex model has no Fast mode.');
        const on = /^(on|1|true|yes)$/i.test(arg) ? true : /^(off|0|false|no)$/i.test(arg) ? false : !isFast(tiers, await loadCodexModels(), models.codex);
        await setOpt({ tiers: { codex: on ? t.id : 'default' } }); setDraft('');
        return toast('success', `Codex Fast mode ${on ? 'on' : 'off'}`);
      }
      case 'first': {
        const a = agentArg(arg); if (!a) return toast('info', 'Usage: /first claude or /first codex');
        await setOpt({ starter: a, target: 'both' }); setDraft(''); return toast('success', `${AGENT_NAME[a]} answers first`);
      }
      case 'claude': case 'codex': case 'both':
        if (!arg) { await setOpt({ target: cmd as Target }); setDraft(''); return toast('success', `Now talking to ${cmd === 'both' ? 'both agents' : AGENT_NAME[cmd as AgentId]}`); }
        return sendText(arg, cmd as Target);
      case 'stop': setDraft(''); if (activeId) { setStopping(true); await window.dual.stop(activeId); } return;
      case 'next': {
        const a = agentArg(arg); if (!a) return toast('info', 'Usage: /next claude or /next codex');
        const id = await ensureSession(); setDraft(''); return window.dual.next(id, a);
      }
      case 'mode': {
        const m = MODE_ALIAS[arg.toLowerCase()]; if (!m) return toast('info', 'Modes: collaborate, debate, build, free, manual');
        await setOpt({ mode: m }); setDraft(''); return toast('success', `Mode: ${MODE_LABEL[m]}`);
      }
      case 'turns': {
        const n = parseInt(arg, 10); if (!(n >= 1 && n <= 20)) return toast('info', 'Usage: /turns 1-20');
        await useStore.getState().saveSettings({ maxTurns: n }); setDraft(''); return toast('success', `Up to ${n} agent turns per message`);
      }
      case 'edit': {
        const p: Permission | undefined = ({ on: 'edit', off: 'read', full: 'full' } as Record<string, Permission>)[arg.toLowerCase()];
        if (!p) return toast('info', 'Usage: /edit on, off or full');
        await setOpt({ permission: p }); setDraft(''); return toast('success', PERM[p].label);
      }
      case 'folder': { const id = await ensureSession(); setDraft(''); await window.dual.pickFolder(id); return; }
      case 'new': setDraft(''); await useStore.getState().newSession(); return;
      case 'settings': setDraft(''); useStore.getState().setUi({ settingsOpen: true }); return;
      default: return sendText(raw);
    }
  };

  const submit = async () => {
    const text = draft.trim();
    if (!text && !attachments.length) return;
    if (text.startsWith('/') && !text.startsWith('//')) return runCommand(text);
    await sendText(text.replace(/^\/\//, '/'));
  };

  const stop = async () => { if (!activeId) return; setStopping(true); await window.dual.stop(activeId); };

  const onKey = (e: React.KeyboardEvent) => {
    if (suggestions.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); return setHl((hl + 1) % suggestions.length); }
      if (e.key === 'ArrowUp') { e.preventDefault(); return setHl((hl - 1 + suggestions.length) % suggestions.length); }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && suggestions[hl] && draft !== suggestions[hl].cmd)) {
        e.preventDefault(); const c = suggestions[hl];
        return setDraft(c.cmd + (c.args ? ' ' : ''));
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
    if (e.key === 'Escape' && running) { e.preventDefault(); stop(); }
  };

  const hasText = !!draft.trim() || attachments.length > 0;
  const btnState = stopping ? 'stopping' : running && !hasText ? 'stop' : hasText ? 'ready' : 'idle';
  const P = PERM[permission];

  return (
    <div className={centered ? 'composer-slot' : ''}>
      <div className={`composer${dragging ? ' dragging' : ''}`} ref={boxRef}
        onDragOver={(e) => { if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
        onDrop={onDrop}>
        {suggestions.length > 0 && (
          <div className="popover slash-menu" style={{ position: 'absolute', bottom: 'calc(100% + 8px)', left: 0, right: 0 }}>
            {suggestions.map((c, i) => (<div key={c.cmd} style={{ display: 'contents' }}>
              {(i === 0 || suggestions[i - 1].skill !== c.skill) && <div className="menu-label">{c.skill ? 'Skills' : 'Commands'}</div>}
              <button key={c.cmd} ref={(el) => { if (i === hl && el) el.scrollIntoView({ block: 'nearest' }); }} className={`menu-item${i === hl ? ' hl' : ''}`} onMouseEnter={() => setHl(i)} onClick={() => { setDraft(c.cmd + (c.args ? ' ' : '')); ta.current?.focus(); }}>
                <span className="cmd">{c.cmd}</span>
                <span className="slash-desc">{c.desc}</span>{c.args && <span className="slash-args mono">{c.args}</span>}
              </button>
            </div>))}
          </div>
        )}
        {pendingGoal !== null && (
          <div className="goal-confirm" role="alertdialog" aria-label="Parallel goal needs edit permission">
            <ShieldAlert />
            <span className="txt"><b>/goal needs Can edit.</b> Both agents write their own files at the same time; on Read only they can't build anything.</span>
            <button className="btn primary press" onClick={async () => { const t = pendingGoal; await setOpt({ permission: 'edit' }); await sendText(t, 'both', 'goal', 'edit'); }}>Switch to Can edit and start</button>
            <button className="btn secondary press" onClick={() => { setDraft(pendingGoal); setPendingGoal(null); }}>Cancel</button>
          </div>
        )}
        {attachments.length > 0 && (
          <div className="attachments">
            {attachments.map((a) => {
              const src = previews[a] || (IMAGE_RE.test(a) ? imageUrl(a) : null);
              return src ? (
                <span key={a} className="attachment img" title={a}>
                  <img src={src} alt="Pasted image" />
                  <button aria-label="Remove image" onClick={() => setAttachments(attachments.filter((x) => x !== a))}><X /></button>
                </span>
              ) : (
                <span key={a} className="attachment" title={a}>
                  <Paperclip size={12} /><span>{a.split(/[\\/]/).pop()}</span>
                  <button aria-label="Remove attachment" onClick={() => setAttachments(attachments.filter((x) => x !== a))}><X /></button>
                </span>
              );
            })}
          </div>
        )}
        <textarea
          ref={ta} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onPaste={onPaste}
          placeholder={running ? 'Interrupt and steer, or type /btw for a side question…' : 'Ask or instruct the agents, or type / for commands'}
          aria-label="Message"
        />
        <div className="composer-row">
          <button className="chip-btn round press" aria-label="Attach files" title="Attach files" onClick={async () => {
            if (isRemoteClient()) return phoneFiles.current?.click(); // the PC's file dialog can't open on a phone
            const f = await window.dual.pickFiles(); if (f.length) setAttachments([...new Set([...attachments, ...f])]);
          }}><Paperclip /></button>
          <input ref={phoneFiles} type="file" multiple hidden onChange={(e) => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) uploadFiles(fs); }} />
          <button ref={agentBtn} className="chip-btn press" data-open={menu === 'agent'} onClick={() => setMenu(menu === 'agent' ? null : 'agent')} aria-haspopup="menu">
            {target === 'both' ? <Logo size={16} /> : <AgentMark role={target} size={13} />}
            <span className="lbl">{target === 'both' ? `${AGENT_NAME[starter]} first` : AGENT_NAME[target]}</span><ChevronDown className="chev" />
          </button>
          <button ref={modeBtn} className="chip-btn press" data-open={menu === 'mode'} onClick={() => setMenu(menu === 'mode' ? null : 'mode')} aria-haspopup="menu" title={target === 'both' ? MODE_LABEL[mode] : 'Modes are for both agents: picking one switches to both'} style={target !== 'both' ? { opacity: 0.6 } : undefined}>
            <span className="lbl mode-lbl">{target === 'both' ? MODE_LABEL[mode] : 'Mode'}</span><ChevronDown className="chev" />
          </button>
          <button ref={permBtn} className={`chip-btn press${permission === 'full' ? ' warn' : ''}`} data-open={menu === 'perm'} onClick={() => setMenu(menu === 'perm' ? null : 'perm')} aria-haspopup="menu" title={P.desc}>
            <P.Icon /><span className="lbl">{P.label}</span>
          </button>
          <button ref={modelBtn} className="chip-btn press" data-open={menu === 'model'} onClick={() => setMenu(menu === 'model' ? null : 'model')} aria-haspopup="dialog" title={codexFast ? 'Model and effort · Codex Fast mode on' : 'Model and effort'}>
            {codexFast ? <Zap className="fast-chip" /> : <Cpu />}<span className="lbl">{(target === 'both' ? (['claude', 'codex'] as AgentId[]) : [target]).map((a) => shortModel(a, models[a], codexModels)).join(' · ')}</span><ChevronDown className="chev" />
          </button>
          <span className="grow" />
          <button
            className="send press" disabled={btnState === 'idle'}
            aria-label={btnState === 'stop' ? 'Stop' : running ? 'Interrupt and send' : 'Send'}
            title={btnState === 'stop' ? 'Stop (Esc)' : running ? 'Interrupt and send (Enter)' : 'Send (Enter)'}
            onClick={() => (btnState === 'stop' ? stop() : submit())}
          >
            <IconSwap k={btnState === 'ready' || btnState === 'idle' ? 'send' : btnState}>
              {btnState === 'stopping' ? <Loader2 className="spin" style={{ animation: 'spin 0.8s linear infinite' }} /> : btnState === 'stop' ? <Square fill="currentColor" style={{ width: 13, height: 13 }} /> : <ArrowUp />}
            </IconSwap>
          </button>
        </div>
      </div>

      <Popover open={menu === 'agent'} onClose={() => setMenu(null)} anchor={agentBtn} width={240}>
        <div className="menu-label">Send to</div>
        <MenuItem icon={<Logo size={16} />} selected={target === 'both' && starter === 'claude'} onClick={() => { setOpt({ target: 'both', starter: 'claude' }); setMenu(null); }} desc="Claude answers first, then they take turns">Both · Claude first</MenuItem>
        <MenuItem icon={<Logo size={16} />} selected={target === 'both' && starter === 'codex'} onClick={() => { setOpt({ target: 'both', starter: 'codex' }); setMenu(null); }} desc="Codex answers first, then they take turns">Both · Codex first</MenuItem>
        <MenuItem icon={<AgentMark role="claude" size={13} />} selected={target === 'claude'} onClick={() => { setOpt({ target: 'claude' }); setMenu(null); }}>Claude only</MenuItem>
        <MenuItem icon={<AgentMark role="codex" size={13} />} selected={target === 'codex'} onClick={() => { setOpt({ target: 'codex' }); setMenu(null); }}>Codex only</MenuItem>
      </Popover>
      <Popover open={menu === 'mode'} onClose={() => setMenu(null)} anchor={modeBtn} width={290}>
        <div className="menu-label">{target === 'both' ? 'Collaboration mode' : 'Collaboration mode · switches to both agents'}</div>
        {MODES.map((m) => (
          <MenuItem key={m} selected={mode === m} desc={m === 'build-review' ? `${AGENT_NAME[settings.builder]} builds, ${AGENT_NAME[settings.builder === 'claude' ? 'codex' : 'claude']} reviews` : MODE_HINT[m]} onClick={() => { setOpt(target === 'both' ? { mode: m } : { mode: m, target: 'both' }); setMenu(null); }}>{MODE_LABEL[m]}</MenuItem>
        ))}
      </Popover>
      <Popover open={menu === 'perm'} onClose={() => setMenu(null)} anchor={permBtn} width={300}>
        <div className="menu-label">Permissions</div>
        {(Object.keys(PERM) as Permission[]).map((p) => {
          const I = PERM[p].Icon;
          return <MenuItem key={p} icon={<I className="lead" />} selected={permission === p} desc={PERM[p].desc} onClick={() => { setOpt({ permission: p }); setMenu(null); }}>{PERM[p].label}</MenuItem>;
        })}
      </Popover>
      <Popover open={menu === 'model'} onClose={() => setMenu(null)} anchor={modelBtn} width={target === 'both' ? 560 : 300} placement={target === 'both' ? 'top-end' : 'top-start'}>
        <ModelPanel agents={target === 'both' ? ['claude', 'codex'] : [target]} models={models} efforts={efforts} tiers={tiers} onChange={(p) => setOpt(p)} />
      </Popover>
      {!centered && <div className="composer-hint">Enter to send · Shift+Enter for a new line · Esc to stop · / for commands</div>}
    </div>
  );
}
