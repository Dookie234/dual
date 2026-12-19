import { memo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, ArrowDownLeft, Check, Flag, Paperclip, ChevronRight, CircleSlash, FileText, Info, ListChecks, RotateCcw, Search, SquareTerminal, Wrench, FileSearch, MessageCircleQuestion } from 'lucide-react';
import type { Message as Msg, Step } from '../types';
import { AGENT_NAME } from '../types';
import { useStore } from '../store';
import { IMAGE_RE, imageUrl } from '../webapi';
import { AgentMark, EASE, fmtDuration } from './ui';
import { CopyButton, Markdown } from './Markdown';

const stepIcon = { command: SquareTerminal, file: FileText, read: FileSearch, search: Search, tool: Wrench, note: ListChecks };

function summarize(steps: Step[]) {
  const c = { command: 0, file: 0, other: 0 };
  for (const s of steps) { if (s.type === 'command') c.command++; else if (s.type === 'file') c.file++; else c.other++; }
  const parts = [];
  if (c.command) parts.push(`${c.command} command${c.command > 1 ? 's' : ''}`);
  if (c.file) parts.push(`${c.file} file change${c.file > 1 ? 's' : ''}`);
  if (c.other) parts.push(`${c.other} other step${c.other > 1 ? 's' : ''}`);
  return parts.join(', ');
}

function StepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  const Icon = stepIcon[step.type] || Wrench;
  const hasMore = !!(step.output || (step.detail && step.type !== 'command'));
  const mono = step.type === 'command' || step.type === 'file' || step.type === 'read';
  return (
    <div className="step">
      <div className={`step-row${hasMore ? ' clickable' : ''}${step.status === 'error' ? ' error' : ''}`} onClick={() => hasMore && setOpen(!open)}>
        <Icon />
        <span className={`st${mono ? '' : ' plain'}${step.status === 'running' ? ' shimmer' : ''}`}>{step.title}</span>
        <span className="badge">{step.status === 'running' ? '' : step.status === 'error' ? (step.detail || 'failed') : step.status === 'cancelled' ? 'stopped' : step.type === 'command' ? step.detail : ''}</span>
      </div>
      <AnimatePresence initial={false}>
        {open && hasMore && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: EASE }} style={{ overflow: 'hidden' }}>
            <div className="step-out">{[step.type !== 'command' ? step.detail : '', step.output].filter(Boolean).join('\n\n') || '(no output)'}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Steps({ steps, live }: { steps: Step[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;
  const running = steps.filter((s) => s.status === 'running');
  const current = running[running.length - 1];
  return (
    <div className="steps">
      <button className={`steps-toggle press${open ? ' open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight className="chev" />
        {live && current
          ? <span className="shimmer">{current.type === 'command' ? 'Running ' : 'Working: '}{current.title.split('\n')[0].slice(0, 70)}</span>
          : <span>{live ? 'Working' : 'Worked'} · {summarize(steps)}</span>}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: EASE }} style={{ overflow: 'hidden' }}>
            <div className="step-list">{steps.map((s) => <StepRow key={s.id} step={s} />)}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const clean = (t: string) => t
  .replace(/\[PLAN\][\s\S]*?(\[\/PLAN\]|$)/gi, '')
  .replace(/\[NO AGREEMENT\]/gi, '')
  .replace(/\n?[ \t]*\[(FINAL|GOAL COMPLETE)\][ \t]*\s*$/, '')
  .trimEnd();
const PHASE_LABEL = { plan: 'Plan', build: 'Build', check: 'Cross-check' } as const;

function time(t: number) { return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }

export const MessageView = memo(function MessageView({ m, onRegenerate, canRegenerate, owner }: { m: Msg; onRegenerate?: (id: string) => void; canRegenerate: boolean; owner?: string }) {
  const [showMeta, setShowMeta] = useState(false);
  const friend = useStore((s) => s.link?.peerName) || 'Your friend';
  const live = m.status === 'streaming';
  const enter = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.32, ease: EASE } };

  if (m.kind === 'plan' && m.plan) {
    return (
      <motion.div className="plan-card" {...enter} role="note" aria-label={`Plan for round ${m.round}`}>
        <div className="plan-head"><ListChecks /><span>Plan{m.round && m.round > 1 ? ` · round ${m.round}` : ''}</span><span className="plan-sub">building in parallel</span></div>
        <div className="plan-grid">
          {(['claude', 'codex'] as const).map((a) => (
            <div className="plan-part" key={a}>
              <div className="plan-who"><AgentMark role={a} size={12} />{AGENT_NAME[a]}</div>
              <div className="plan-task">{m.plan![a].task}</div>
              <div className="plan-files">{m.plan![a].files.map((f) => <code key={f}>{f}</code>)}</div>
            </div>
          ))}
        </div>
      </motion.div>
    );
  }

  if (m.kind === 'ask') {
    const from = m.askFrom === 'codex' ? 'Codex' : 'Claude';
    const to = m.askTo ? AGENT_NAME[m.askTo] : 'agent';
    const title = owner ? `${owner}'s ${from} asked your ${to}` : `${from} asked ${friend}'s ${to}`;
    return (
      <motion.div className={`ask-card${m.status === 'error' ? ' error' : ''}`} {...enter} role="note">
        <div className="ask-head"><ArrowUpRight /><span>{title}</span>{m.askChat && <span className="msg-tag">chat: {m.askChat}</span>}
          <span className="ask-state">{m.status === 'streaming' ? <span className="shimmer">Waiting for the answer…</span> : m.status === 'error' ? 'Not answered' : `Answered${m.answeredIn ? ` in "${m.answeredIn}"` : ''}`}</span>
        </div>
        <div className="ask-q">{m.question}</div>
        {m.status === 'error' && m.error && <div className="err-box">{m.error}</div>}
      </motion.div>
    );
  }

  if (m.kind === 'ask-in') {
    const me = AGENT_NAME[m.role];
    return (
      <motion.div className="btw ask-in" {...enter}>
        <div className="btw-head"><ArrowDownLeft size={14} /> {owner ? `${m.askFrom || 'An agent'} asked ${owner}'s ${me}` : `Question from ${m.askFrom || "your friend's agent"} · answered by your ${me}`}</div>
        <div className="btw-q">{m.question}</div>
        <Steps steps={m.steps || []} live={live} />
        {m.text ? <Markdown text={m.text} /> : live ? <span className="status-line"><span className="shimmer">Answering…</span></span> : null}
        {m.status === 'error' && <div className="err-box">{m.error}</div>}
      </motion.div>
    );
  }

  if (m.kind === 'note') {
    return (
      <motion.div className={`note ${m.level || ''}`} {...enter} role="status">
        <span className="pill">{m.level === 'success' ? <Check /> : <Flag />}{m.text}</span>
      </motion.div>
    );
  }

  if (m.role === 'user') {
    return (
      <motion.div className="msg user" {...enter}>
        <div className="msg-head">
          <AgentMark role="user" letter={m.remote ? (m.remote.peer[0] || 'F').toUpperCase() : undefined} />
          <span className="who">{m.remote ? m.remote.peer : 'You'}</span>
          {m.remote && <span className="msg-tag remote">friend</span>}
          {m.goal && <span className="msg-tag goal">Goal</span>}
          {m.skill && <span className="msg-tag skill">/{m.skill}</span>}
          {m.target && m.target !== 'both' && <span className="msg-tag">to {AGENT_NAME[m.target]}</span>}
          <span className="time">{time(m.createdAt)}</span>
        </div>
        <div className="msg-body">
          {!!m.attachments?.length && (
            <div className="msg-files">
              {m.attachments.map((a) => {
                const src = IMAGE_RE.test(a) ? imageUrl(a) : null;
                return src
                  ? <button key={a} className="msg-img press" title="Open image" onClick={() => window.dual.openPath(a)}><img src={src} alt="Attached image" loading="lazy" /></button>
                  : <span key={a} className="attachment" title={a}><Paperclip size={12} /><span>{a.split(/[\\/]/).pop()}</span></span>;
              })}
            </div>
          )}
          {!!m.attachedCount && <div className="msg-files"><span className="attachment"><Paperclip size={12} /><span>{m.attachedCount} attached file{m.attachedCount > 1 ? 's' : ''} (on {m.remote?.peer}'s PC)</span></span></div>}
          {m.text && <div className="bubble">{m.text}</div>}
        </div>
      </motion.div>
    );
  }

  if (m.kind === 'btw') {
    return (
      <motion.div className="btw" {...enter}>
        <div className="btw-head"><MessageCircleQuestion size={14} /> Side question to {AGENT_NAME[m.role]} · not shared with the other agent</div>
        <div className="btw-q">{m.question}</div>
        {m.text ? <Markdown text={m.text} /> : live ? <span className="status-line"><span className="shimmer">Thinking about it…</span></span> : null}
        {m.status === 'error' && <div className="err-box">{m.error}</div>}
      </motion.div>
    );
  }

  const meta = m.meta || {};
  return (
    <motion.div className={`msg${m.remote ? ' remote' : ''}`} {...enter} aria-busy={live}>
      <div className="msg-head">
        <AgentMark role={m.role} />
        <span className="who">{m.remote ? `${m.remote.peer}'s ${AGENT_NAME[m.role]}` : AGENT_NAME[m.role]}</span>
        {m.remote && <span className="msg-tag remote">friend's agent</span>}
        {m.model && <span className="model">{m.model}</span>}
        {m.phase && <span className="msg-tag">{m.round ? `R${m.round} · ` : ''}{PHASE_LABEL[m.phase]}</span>}
        <span className="time">{time(m.createdAt)}</span>
        {!live && m.status !== 'error' && (
          <div className="msg-actions">
            <CopyButton text={clean(m.text)} />
            {canRegenerate && <button className="icon-btn press" aria-label="Regenerate" title="Regenerate" onClick={() => onRegenerate?.(m.id)}><RotateCcw /></button>}
            <button className={`icon-btn press${showMeta ? ' on' : ''}`} aria-label="Response details" title="Details" onClick={() => setShowMeta(!showMeta)}><Info /></button>
          </div>
        )}
      </div>
      <div className="msg-body">
        <Steps steps={m.steps || []} live={live} />
        {m.text ? <Markdown text={clean(m.text)} /> : live && !(m.steps || []).length ? (
          <div style={{ display: 'grid', gap: 8, padding: '6px 0', maxWidth: 420 }}>
            <div className="skeleton" style={{ width: '92%' }} /><div className="skeleton" style={{ width: '70%' }} />
          </div>
        ) : null}
        {m.status === 'error' && <div className="err-box">{m.error || 'Something went wrong.'}</div>}
        {m.status === 'interrupted' && <div className="interrupted"><CircleSlash size={13} /> Interrupted</div>}
        {!live && m.status !== 'error' && (
          <>
            <AnimatePresence initial={false}>
              {showMeta && (
                <motion.div className="meta-row" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2, ease: EASE }}>
                  <span>Time {fmtDuration(meta.durationMs)}</span>
                  {meta.inputTokens != null && <span>Input {meta.inputTokens.toLocaleString()} tokens</span>}
                  {meta.outputTokens != null && <span>Output {meta.outputTokens.toLocaleString()} tokens</span>}
                  {meta.costUsd != null && <span>Cost ${meta.costUsd.toFixed(4)}</span>}
                  {m.model && <span>Model {m.model}</span>}
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
    </motion.div>
  );
});
