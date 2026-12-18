import { AnimatePresence, motion } from 'motion/react';
import { FolderOpen, X } from 'lucide-react';
import { useStore } from '../store';
import type { AgentId, AgentStateName, Message } from '../types';
import { AGENT_NAME, MODE_LABEL } from '../types';
import { AgentMark, AnimatedNumber, EASE, fmtDuration } from './ui';
import { Ring, leftPct, resetIn } from './Usage';

const STATE_LABEL: Record<AgentStateName, string> = {
  idle: 'Idle', waiting: 'Waiting', planning: 'Planning', generating: 'Generating', reviewing: 'Reviewing', completed: 'Completed', failed: 'Connection failed',
};

function deriveState(agent: AgentId, raw: AgentStateName | undefined, msgs: Message[], running: boolean): AgentStateName {
  if (running && raw && raw !== 'idle') return raw;
  const last = [...msgs].reverse().find((m) => m.role === agent && !m.kind && !m.superseded && !m.remote);
  if (!running && last?.status === 'error') return 'failed';
  if (!running && last?.status === 'done') return 'completed';
  return raw || 'idle';
}

function StateBadge({ state }: { state: AgentStateName }) {
  return (
    <span className={`state ${state}`}>
      <span className="dot" />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={state}
          initial={{ opacity: 0, scale: 0.9, filter: 'blur(3px)' }} animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, scale: 0.9, filter: 'blur(3px)' }} transition={{ duration: 0.18, ease: EASE }}>
          {STATE_LABEL[state]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const EMPTY: Message[] = [];

export function ActivityPanel({ overlay }: { overlay: boolean }) {
  const activeId = useStore((s) => s.activeId);
  const meta = useStore((s) => (s.activeId ? s.meta[s.activeId] : undefined));
  const msgs = useStore((s) => (s.activeId ? s.messages[s.activeId] : undefined)) ?? EMPTY;
  const settings = useStore((s) => s.settings)!;
  const setUi = useStore((s) => s.setUi);
  const limits = useStore((s) => s.limits);
  const visible = msgs.filter((m) => !m.superseded);

  return (
    <aside className={`activity${overlay ? ' overlay' : ''}`} aria-label="Agent activity">
      <div className="panel-title">
        <span>Agents</span>
        {overlay && <button className="icon-btn" aria-label="Close panel" onClick={() => setUi({ activity: false })}><X /></button>}
      </div>
      {(['claude', 'codex'] as AgentId[]).map((a) => {
        const st = meta?.agents[a].stats;
        const state = deriveState(a, meta?.agentState[a]?.state, visible, !!meta?.running);
        const task = meta?.running ? meta?.agentState[a]?.task : '';
        const model = meta?.agents[a].model || settings.models[a] || 'CLI default';
        return (
          <div className="agent-card" key={a}>
            <div className="agent-top">
              <AgentMark role={a} size={16} />
              <span className="nm">{AGENT_NAME[a]}</span>
              <StateBadge state={state} />
            </div>
            <dl className="kv">
              <dt>Model</dt><dd className="mono" title={model}>{model}</dd>
              <dt>Messages</dt><dd><AnimatedNumber value={st?.messages || 0} /></dd>
              <dt>Last response</dt><dd>{fmtDuration(st?.lastDurationMs)}</dd>
              <dt>Tokens in</dt><dd>{st?.inputTokens ? <AnimatedNumber value={st.inputTokens} /> : '—'}</dd>
              <dt>Tokens out</dt><dd>{st?.outputTokens ? <AnimatedNumber value={st.outputTokens} /> : '—'}</dd>
              {a === 'claude' && (<>
                <dt title="API-equivalent cost reported by Claude Code. On a subscription plan you pay your plan, not this.">Cost (API est.)</dt>
                <dd>{st?.costUsd ? <AnimatedNumber value={st.costUsd} format={(n) => `$${n.toFixed(4)}`} /> : '—'}</dd>
              </>)}
              {([['fiveHour', '5-hour limit'], ['weekly', 'Weekly limit']] as const).map(([k, nm]) => {
                const w = limits[a]?.[k];
                return (
                  <div className="limit-row" key={k} title={w ? `${leftPct(w)}% left · ${resetIn(w.resetsAt)}` : 'Updates after this agent answers'}>
                    <span className="nm">{nm}</span>
                    <Ring w={w} size={14} label={nm} />
                    <span className="v">{w ? `${leftPct(w)}% left` : '—'}</span>
                    <span className="rs">{w ? resetIn(w.resetsAt) : ''}</span>
                  </div>
                );
              })}
              <AnimatePresence initial={false}>
                {task && (
                  <motion.dd key="task" className="task" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2, ease: EASE }}>
                    {task.length > 160 ? task.slice(0, 160) + '…' : task}
                  </motion.dd>
                )}
              </AnimatePresence>
            </dl>
          </div>
        );
      })}

      <div className="panel-title" style={{ marginTop: 8 }}><span>Session</span></div>
      {meta ? (
        <>
          <dl className="kv">
            <dt>Messages</dt><dd><AnimatedNumber value={visible.filter((m) => !m.kind).length} /></dd>
            <dt>Mode</dt><dd>{meta.target === 'both' ? MODE_LABEL[meta.mode] : `${AGENT_NAME[meta.target]} only`}</dd>
            <dt>Turn limit</dt><dd>{meta.mode === 'goal' ? `${settings.goalMaxTurns} rounds` : meta.mode === 'loop' ? `${settings.goalMaxTurns} turns` : `${settings.maxTurns} per message`}</dd>
            <dt>Status</dt><dd>{meta.running ? 'Running' : 'Idle'}</dd>
          </dl>
          <div className="panel-title" style={{ marginTop: 8 }}>
            <span>Workspace folder</span>
            <button className="text-btn" onClick={() => window.dual.pickFolder(activeId!)}>Change</button>
          </div>
          {meta.cwd
            ? <button className="folder press" style={{ width: '100%', textAlign: 'left' }} onClick={() => window.dual.openPath(meta.cwd)} title={`Open ${meta.cwd}`}><FolderOpen size={14} style={{ flex: 'none' }} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl', textAlign: 'left' }}>{meta.cwd}</span></button>
            : <div className="folder">Created when the session starts</div>}
        </>
      ) : <div className="muted" style={{ fontSize: 13 }}>Start a session to see activity.</div>}
    </aside>
  );
}
