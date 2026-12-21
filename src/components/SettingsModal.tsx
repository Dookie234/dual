import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Cable, Copy, Cpu, Palette, Users, X, RefreshCw, FolderOpen, Sparkles, Plus, Trash2, Download, Smartphone, ShieldAlert } from 'lucide-react';
import { RemoteTab } from './RemoteTab';
import { ExperimentalTab } from './ExperimentalTab';
import { androidApp } from '../webapi';
import { FlaskConical } from 'lucide-react';
import { useStore } from '../store';
import type { AgentId, ConnectionInfo, Settings, Skill } from '../types';
import { AgentMark, EASE, EASE_EMPH, Segmented, Switch } from './ui';

const TABS = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'models', label: 'Agents', icon: Cpu },
  { id: 'skills', label: 'Skills', icon: Sparkles },
  { id: 'collaboration', label: 'Collaboration', icon: Users },
  { id: 'connections', label: 'Connections', icon: Cable },
  { id: 'updates', label: 'Updates', icon: Download },
  { id: 'remote', label: 'Remote', icon: Smartphone },
];

// Same 24-point cloud as the iPhone's native settings.
function SkyTokIcon({ solid = false }: { solid?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={solid ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17.5C1.5 19.2 0 12.1 4.5 10.9C4.5 9 6 7.8 7.8 8.3C10 3.5 16.3 4.3 17.3 9C19 8.7 20 9.9 20 11.3C24 12.7 22.1 19 17.5 17.6C16.2 19 13.9 19.3 12 18.2C10.2 19.3 8.2 18.9 7 17.5Z" />
    </svg>
  );
}

function Field({ label, hint, children, col }: { label: string; hint?: string; children: ReactNode; col?: boolean }) {
  return (
    <div className={`field${col ? ' col' : ''}`}>
      <div><div className="lbl">{label}</div>{hint && <div className="hint">{hint}</div>}</div>
      {children}
    </div>
  );
}

/** Text input that saves on blur / Enter instead of on each keystroke. */
function LazyInput({ value, onSave, ...rest }: { value: string; onSave: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input {...rest} className={`input ${rest.className || ''}`} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
}
function LazyTextarea({ value, onSave, placeholder }: { value: string; onSave: (v: string) => void; placeholder?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <textarea className="input" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />;
}

function Connections() {
  const [info, setInfo] = useState<Record<AgentId, ConnectionInfo> | null>(null);
  const [busy, setBusy] = useState(false);
  const test = async () => { setBusy(true); try { setInfo(await window.dual.connections()); } finally { setBusy(false); } };
  useEffect(() => { test(); }, []);
  return (
    <>
      <h3>Connections</h3>
      <p className="muted" style={{ marginTop: -12, fontSize: 13, lineHeight: 1.55 }}>
        Dual drives the Claude Code and Codex CLIs installed on this computer, using your existing logins. No API keys are stored by Dual.
      </p>
      {(['claude', 'codex'] as AgentId[]).map((a) => {
        const c = info?.[a];
        return (
          <div className="conn" key={a}>
            <AgentMark role={a} size={16} />
            <div className="info">
              <div className="lbl">{a === 'claude' ? 'Claude Code' : 'Codex CLI'} {c?.version && <span className="faint mono" style={{ fontSize: 12 }}>{c.version}</span>}</div>
              <div className="path">{busy ? 'Checking…' : c?.path || 'Not found on PATH'}</div>
              {c && !c.ok && !busy && <div className="hint" style={{ color: 'var(--err)', fontSize: 12.5, marginTop: 4 }}>{c.detail || 'Unavailable'}</div>}
            </div>
            <span className={`badge-state ${busy || !c ? 'wait' : c.ok ? 'ok' : 'bad'}`}>{busy || !c ? 'Checking' : c.ok ? 'Connected' : 'Unavailable'}</span>
          </div>
        );
      })}
      <div style={{ marginTop: 20 }}>
        <button className="btn secondary press" onClick={test} disabled={busy}><RefreshCw style={busy ? { animation: 'spin 0.9s linear infinite' } : undefined} /> Test connections</button>
      </div>
    </>
  );
}

function SkillsTab() {
  const [list, setList] = useState<Skill[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ name: string; description: string; instructions: string } | null>(null);
  const toast = (l: 'info' | 'error', t: string) => useStore.getState().toast(l, t);
  useEffect(() => { window.dual.skills().then(setList).catch(() => setList([])); }, []);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { return await fn(); } catch (e) { toast('error', (e as Error).message); } finally { setBusy(false); }
  };
  const refreshSettings = () => window.dual.settings({}).then((s) => useStore.setState({ settings: s })).catch(() => {});
  const toggle = (k: Skill, on: boolean) => run(async () => { setList(await window.dual.toggleSkill(k.name, on)); refreshSettings(); });
  const addFolder = () => run(async () => {
    const r = await window.dual.addSkillFolder();
    if (r) { setList(r.list); refreshSettings(); toast('info', `Added ${r.names.map((n) => '/' + n).join(', ')}`); }
  });
  const create = () => run(async () => {
    const r = await window.dual.createSkill(form!);
    setList(r.list); setForm(null); refreshSettings(); toast('info', `Created /${r.names[0]}`);
  });
  const remove = (k: Skill) => { if (confirm(`Remove the skill "${k.name}"? Its folder will be deleted.`)) run(async () => { setList(await window.dual.removeSkill(k.name)); refreshSettings(); }); };
  return (
    <>
      <h3>Skills</h3>
      <p className="hint" style={{ marginTop: -4 }}>
        Skills are instructions for a kind of task. Both agents see the list and open a skill when your request fits it, or when you start a message with <span className="mono">/skill-name</span>. A skill is a folder with a <span className="mono">SKILL.md</span> (the same format as Claude Code skills).
      </p>
      <div className="skill-actions">
        <button className="btn secondary press" disabled={busy} onClick={addFolder}><FolderOpen /> Add skill folder…</button>
        <button className="btn secondary press" disabled={busy || !!form} onClick={() => setForm({ name: '', description: '', instructions: '' })}><Plus /> New skill</button>
      </div>
      {form && (
        <div className="skill-form">
          <Field col label="Name" hint="Used as /name. Letters, numbers and dashes.">
            <input className="input mono" value={form.name} placeholder="e.g. roblox-scripting" onChange={(e) => setForm({ ...form, name: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} autoFocus />
          </Field>
          <Field col label="When to use it" hint="The agents read this to decide when the skill applies.">
            <input className="input" value={form.description} placeholder="e.g. Writing or reviewing Luau scripts for Roblox games" onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field col label="Instructions" hint="What the agents should do or follow (Markdown).">
            <textarea className="input" rows={7} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
          </Field>
          <div className="skill-actions">
            <button className="btn primary press" disabled={busy || !form.name || !form.description.trim() || !form.instructions.trim()} onClick={create}>Create skill</button>
            <button className="btn secondary press" disabled={busy} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="skill-list">
        {list === null && <p className="hint">Loading…</p>}
        {list?.length === 0 && <p className="hint">No skills yet.</p>}
        {list?.map((k) => (
          <div key={k.name} className={`skill-row${k.enabled ? '' : ' off'}`}>
            <div className="skill-main">
              <div className="skill-name"><span className="mono">/{k.name}</span>{k.builtin && <span className="msg-tag">Built-in</span>}</div>
              <div className="skill-desc">{k.description}</div>
            </div>
            <button className="icon-btn press" title="Open folder" aria-label={`Open ${k.name} folder`} onClick={() => window.dual.openPath(k.dir)}><FolderOpen /></button>
            {!k.builtin && <button className="icon-btn press" title="Remove" aria-label={`Remove ${k.name}`} disabled={busy} onClick={() => remove(k)}><Trash2 /></button>}
            <Switch on={k.enabled} onChange={(on) => toggle(k, on)} label={`${k.name} skill`} />
          </div>
        ))}
      </div>
    </>
  );
}

function UpdatesTab() {
  const st = useStore((s) => s.settings)!;
  const version = useStore((s) => s.version);
  const u = useStore((s) => s.update);
  const save = useStore((s) => s.saveSettings);
  const busy = !!u && ['checking', 'downloading', 'verifying', 'installing'].includes(u.stage);
  const status = !u ? '' : u.stage === 'checking' ? 'Checking…'
    : u.stage === 'downloading' ? `Downloading ${u.targetVersion}…`
    : u.stage === 'ready' ? `Version ${u.targetVersion} is ready to install.`
    : u.stage === 'available' ? `Version ${u.targetVersion} is available.`
    : u.lastChecked ? `Last checked ${new Date(u.lastChecked).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.` : '';
  const check = () => {
    if (u && (u.stage === 'ready' || u.stage === 'available')) { useStore.setState({ update: { ...u, visible: true } }); return; }
    window.dual.updateCheck().catch((e) => useStore.getState().toast('error', (e as Error).message));
    setUi({ settingsOpen: false });
  };
  const setUi = useStore((s) => s.setUi);
  return (
    <>
      <h3>Updates</h3>
      <Field label="Version" hint={status || 'Dual checks GitHub for a new version every time it opens.'}>
        <span className="mono" style={{ fontSize: 13 }}>{version || '…'}</span>
      </Field>
      <Field label="Install updates automatically" hint="Downloads, verifies and installs new versions when Dual opens. Dual never restarts while an agent is working without asking.">
        <Switch on={st.autoUpdate !== false} onChange={(v) => save({ autoUpdate: v })} label="Install updates automatically" />
      </Field>
      <div style={{ marginTop: 20 }}>
        <button className="btn secondary press" disabled={busy} onClick={check}><RefreshCw style={busy ? { animation: 'spin 0.9s linear infinite' } : undefined} /> {u && (u.stage === 'ready' || u.stage === 'available') ? 'Show update' : 'Check for updates'}</button>
      </div>
    </>
  );
}

export function SettingsModal() {
  const open = useStore((s) => s.ui.settingsOpen);
  const tab = useStore((s) => s.ui.settingsTab);
  const setUi = useStore((s) => s.setUi);
  const st = useStore((s) => s.settings)!;
  const save = useStore((s) => s.saveSettings);
  const set = (p: Partial<Settings>) => save(p);
  const phone = androidApp();
  const tabs = phone?.openSkyTok
    ? [TABS[0], { id: 'skytok', label: 'SkyTok', icon: SkyTokIcon }, ...TABS.slice(1)]
    : [...TABS];
  if (phone?.setNative) tabs.push({ id: 'experimental', label: 'Experimental', icon: FlaskConical });

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setUi({ settingsOpen: false });
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, setUi]);

  const content = () => {
    switch (tab) {
      case 'appearance': return (
        <>
          <h3>Appearance</h3>
          <Field label="Theme"><Segmented id="theme" value={st.theme} onChange={(v) => set({ theme: v })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></Field>
          <Field label="Reduce motion" hint="Turns off most animations. Dual also follows your system setting."><Switch label="Reduce motion" on={st.reducedMotion} onChange={(v) => set({ reducedMotion: v })} /></Field>
          <Field label="Density"><Segmented id="density" value={st.density} onChange={(v) => set({ density: v })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} /></Field>
          <Field label="App name" hint="Shown in the title bar."><LazyInput value={st.appName} onSave={(v) => set({ appName: v || 'Dual' })} /></Field>
        </>
      );
      case 'models': return (
        <>
          <h3>Agents</h3>
          <p className="hint" style={{ marginTop: -6, marginBottom: 14 }}>Pick models and effort from the model button next to Permissions in the chat box, or with /model and /effort.</p>
          <Field col label="Instructions for Claude" hint="Added to Claude's system prompt in every session.">
            <LazyTextarea value={st.instructions.claude} placeholder="e.g. Prefer TypeScript. Keep answers short." onSave={(v) => set({ instructions: { ...st.instructions, claude: v } })} />
          </Field>
          <Field col label="Instructions for Codex" hint="Sent at the start of each new Codex session.">
            <LazyTextarea value={st.instructions.codex} placeholder="e.g. Always write tests for new code." onSave={(v) => set({ instructions: { ...st.instructions, codex: v } })} />
          </Field>
          <Field label="Context per turn" hint="Max characters of new conversation passed to an agent each turn. Older context stays in its own session.">
            <LazyInput className="num" type="number" value={String(st.contextChars)} onSave={(v) => set({ contextChars: Math.max(1000, Number(v) || 12000) })} />
          </Field>
        </>
      );
      case 'skills': return <SkillsTab />;
      case 'updates': return <UpdatesTab />;
      case 'remote': return <RemoteTab />;
      case 'experimental': return <ExperimentalTab />;
      case 'skytok': return phone?.openSkyTok ? (
        <div className="skytok-pane">
          <div className="skytok-mark"><SkyTokIcon solid /></div>
          <h3>SkyTok</h3>
          <button className="btn primary press" onClick={() => {
            phone.openSkyTok?.();
            // Older test IPAs silently ignore the request when no provider is registered.
            if (phone.skyTokAvailable === false && !phone.copySkyTokLogs) {
              useStore.getState().toast('error', 'This iPhone build doesn’t include SkyTok. Update Dual Remote to get launch logs.');
            }
          }}>Open SkyTok</button>
          {phone.copySkyTokLogs && <button className="skytok-copy press" onClick={() => phone.copySkyTokLogs?.()}>
            <Copy size={15} aria-hidden="true" />Copy logs
          </button>}
          <div className="skytok-notice" role="note">
            <ShieldAlert size={16} aria-hidden="true" />
            <span>An IPA from the internet may have been modified. Use it smartly.</span>
          </div>
        </div>
      ) : null;
      case 'collaboration': return (
        <>
          <h3>Collaboration</h3>
          <Field label="Agent turns per message" hint="Hard limit that prevents endless loops. Applies to automatic modes.">
            <LazyInput className="num" type="number" min={1} max={20} value={String(st.maxTurns)} onSave={(v) => set({ maxTurns: Math.min(20, Math.max(1, parseInt(v, 10) || 4)) })} />
          </Field>
          <Field label="Goal / loop safety limit" hint="Max rounds for /goal (plan, build, cross-check) and max turns for /loop before Dual pauses. They stop earlier as soon as both agents confirm the goal is done.">
            <LazyInput className="num" type="number" min={1} max={200} value={String(st.goalMaxTurns ?? 30)} onSave={(v) => set({ goalMaxTurns: Math.min(200, Math.max(1, parseInt(v, 10) || 30)) })} />
          </Field>
          <Field label="Who starts" hint="Default first speaker for new sessions. You can change it per session from the agent menu."><Segmented id="start" value={st.startAgent} onChange={(v) => set({ startAgent: v })} options={[{ value: 'claude', label: 'Claude' }, { value: 'codex', label: 'Codex' }]} /></Field>
          <Field label="Builder in Build & Review" hint="The other agent reviews."><Segmented id="builder" value={st.builder} onChange={(v) => set({ builder: v })} options={[{ value: 'claude', label: 'Claude' }, { value: 'codex', label: 'Codex' }]} /></Field>
          <Field label="Stop at a final result" hint="In Collaborate mode, stop as soon as an agent marks the work as final."><Switch label="Stop at a final result" on={st.stopOnFinal} onChange={(v) => set({ stopOnFinal: v })} /></Field>
          <Field label="Default permissions" hint="For new sessions. Agents can never edit files unless you allow it.">
            <Segmented id="perm" value={st.permission} onChange={(v) => set({ permission: v })} options={[{ value: 'read', label: 'Read only' }, { value: 'edit', label: 'Can edit' }, { value: 'full', label: 'Full' }]} />
          </Field>
          <Field label="Cost budget per session (USD)" hint="Stops automatic turns when reached. 0 means no limit. Only Claude reports cost.">
            <LazyInput className="num" type="number" step="0.5" min={0} value={String(st.maxCostUsd)} onSave={(v) => set({ maxCostUsd: Math.max(0, Number(v) || 0) })} />
          </Field>
          <Field label="Workspace root" hint={st.workspaceRoot || 'Documents\\Dual (default). Each session gets its own folder here.'}>
            <button className="btn secondary press" onClick={async () => { const p = await window.dual.pickFolder(); if (p) set({ workspaceRoot: p }); }}><FolderOpen /> Choose</button>
          </Field>
        </>
      );
      default: return <Connections />;
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && setUi({ settingsOpen: false })}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.14 } }} transition={{ duration: 0.2 }}>
          <motion.div className="modal" role="dialog" aria-modal aria-label="Settings"
            initial={{ opacity: 0, scale: 0.97, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.3, ease: EASE_EMPH } }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.14, ease: EASE } }}>
            <div className="modal-nav">
              <h2>Settings</h2>
              {tabs.map((t) => (
                <button key={t.id} className="side-btn press" aria-label={t.label} style={tab === t.id ? { background: 'var(--surface-active)' } : undefined} onClick={() => setUi({ settingsTab: t.id })} aria-current={tab === t.id}>
                  <t.icon /><span>{t.label}</span>
                </button>
              ))}
            </div>
            <div className="modal-content">
              <button className="icon-btn modal-close" aria-label="Close settings" onClick={() => setUi({ settingsOpen: false })}><X /></button>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }} transition={{ duration: 0.2, ease: EASE }}>
                  {content()}
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
