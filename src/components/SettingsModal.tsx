import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Cable, Cpu, Palette, Users, X, RefreshCw, FolderOpen } from 'lucide-react';
import { useStore } from '../store';
import type { AgentId, ConnectionInfo, Settings } from '../types';
import { AgentMark, EASE, EASE_EMPH, Segmented, Switch } from './ui';

const TABS = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'models', label: 'Agents', icon: Cpu },
  { id: 'collaboration', label: 'Collaboration', icon: Users },
  { id: 'connections', label: 'Connections', icon: Cable },
];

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

function PlaybookField() {
  const [info, setInfo] = useState<{ dir: string; files: string[]; builtin: boolean } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const reload = () => window.dual.playbook().then(setInfo).catch(() => setInfo(null));
  useEffect(() => { reload(); }, []);
  const apply = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { const r = await fn(); if (r && typeof r === 'object' && 'appName' in r) useStore.setState({ settings: r as never }); await reload(); }
    catch (e) { useStore.getState().toast('error', (e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Field col label="UI design playbook" hint="Dual ships with a UI playbook (18 guides). When on, both agents read the relevant guides whenever you ask for UI work and follow its rules and roles. You can also use your own folder.">
      <div className="playbook">
        <span className={`playbook-state${info ? ' on' : ''}`}>{info === undefined ? 'Checking…' : info ? `On · ${info.builtin ? 'built-in, ' : ''}${info.files.length} guides` : 'Off'}</span>
        {info && !info.builtin && <span className="playbook-dir mono" title={info.dir}>{info.dir}</span>}
        <span className="grow" />
        {info && <button className="btn secondary press" disabled={busy} onClick={() => window.dual.openPath(info.dir)}>Open</button>}
        <button className="btn secondary press" disabled={busy} onClick={() => apply(() => window.dual.importPlaybook())}>{info ? 'Use my own…' : 'Choose folder…'}</button>
        {(!info || !info.builtin) && <button className="btn secondary press" disabled={busy} onClick={() => apply(() => window.dual.builtinPlaybook())}>{info ? 'Use built-in' : 'Turn on (built-in)'}</button>}
        {info && <button className="btn secondary press" disabled={busy} onClick={() => apply(() => window.dual.clearPlaybook())}>Turn off</button>}
      </div>
    </Field>
  );
}

export function SettingsModal() {
  const open = useStore((s) => s.ui.settingsOpen);
  const tab = useStore((s) => s.ui.settingsTab);
  const setUi = useStore((s) => s.setUi);
  const st = useStore((s) => s.settings)!;
  const save = useStore((s) => s.saveSettings);
  const set = (p: Partial<Settings>) => save(p);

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
          <PlaybookField />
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
              {TABS.map((t) => (
                <button key={t.id} className="side-btn press" style={tab === t.id ? { background: 'var(--surface-active)' } : undefined} onClick={() => setUi({ settingsTab: t.id })} aria-current={tab === t.id}>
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
