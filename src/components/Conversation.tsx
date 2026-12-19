import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowUp, Code2, Eye, Hammer, Scale, Square, Target, Telescope } from 'lucide-react';
import { useStore } from '../store';
import type { AgentId, Message, SessionMeta, Target as SendTo } from '../types';
import { AGENT_NAME } from '../types';
import { MessageView } from './Message';
import { Composer } from './Composer';
import { AgentMark, EASE, EASE_EMPH, Segmented } from './ui';

const EXAMPLES = [
  { icon: Hammer, label: 'Build something together', prompt: 'Build a small, polished to-do app in a single HTML file. Claude, propose the structure; Codex, implement it; then refine it together.', mode: 'collaborate' as const },
  { icon: Scale, label: 'Debate an idea', prompt: 'Debate: should a small startup build its backend as a monolith or as microservices?', mode: 'debate' as const },
  { icon: Code2, label: 'Review my code', prompt: 'Review the code in this workspace folder for bugs, security issues and readability. One of you builds a list of fixes, the other reviews it.', mode: 'build-review' as const },
  { icon: Telescope, label: 'Research a topic', prompt: 'Research the trade-offs between SQLite and PostgreSQL for a desktop app that may later sync to the cloud. Combine your findings into one recommendation.', mode: 'collaborate' as const },
];

function EmptyState() {
  const setDraft = useStore((s) => s.setDraft);
  const activeId = useStore((s) => s.activeId);
  const pick = async (e: (typeof EXAMPLES)[number]) => {
    setDraft(e.prompt);
    if (activeId) await window.dual.update(activeId, { mode: e.mode, target: 'both' });
    else await useStore.getState().saveSettings({ mode: e.mode, target: 'both' });
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus());
  };
  return (
    <div className="empty">
      <motion.div className="empty-mark" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease: EASE_EMPH }}>
        <svg width="168" height="44" viewBox="0 0 168 44" aria-hidden>
          <circle cx="22" cy="22" r="14" fill="currentColor" />
          <line x1="44" y1="22" x2="124" y2="22" stroke="var(--border-strong)" strokeWidth="1.5" />
          <motion.line x1="44" y1="22" x2="124" y2="22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
            strokeDasharray="14 66" initial={{ strokeDashoffset: 80 }} animate={{ strokeDashoffset: 0 }}
            transition={{ duration: 2.4, ease: 'linear', repeat: Infinity }} />
          <circle cx="146" cy="22" r="13.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </motion.div>
      <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.05, ease: EASE }}>Two minds. One workspace.</motion.h1>
      <motion.p className="sub" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1, ease: EASE }}>
        Give Claude and Codex a problem, and watch them work through it together.
      </motion.p>
      <motion.div style={{ width: '100%', maxWidth: 720 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.15, ease: EASE }}>
        <Composer centered />
        <div className="examples">
          {EXAMPLES.map((e) => (
            <button key={e.label} className="example press" onClick={() => pick(e)}><e.icon />{e.label}</button>
          ))}
        </div>
      </motion.div>
    </div>
  );
}

const PHASE: Record<string, string> = { planning: 'Planning', building: 'Building', checking: 'Cross-check' };

function GoalBar({ meta, max }: { meta: SessionMeta; max: number }) {
  const parallel = meta.mode === 'goal';
  const plan = meta.goalPlan;
  const doing = (a: AgentId) => {
    const st = meta.agentState?.[a];
    if (meta.goalPhase === 'building' && plan) return st?.state === 'generating' ? plan[a].task : 'Done, waiting';
    return st && st.state !== 'idle' && st.state !== 'waiting' ? st.task || 'Working' : 'Waiting';
  };
  return (
    <motion.div className={`goal-bar${parallel ? ' parallel' : ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.22, ease: EASE }} role="status">
      <div className="goal-top">
      <span className="lbl"><Target />{parallel ? 'Goal' : 'Loop'}</span>
      <span className="txt" title={meta.goal}>{meta.goal}</span>
      {parallel && meta.goalPhase && <span className="phase">{PHASE[meta.goalPhase]}</span>}
      <span className="turn">{parallel ? 'round' : 'turn'} {meta.loopTurn || 1} / {max}</span>
      <button className="btn secondary press" onClick={() => window.dual.stop(meta.id)}><Square fill="currentColor" style={{ width: 10, height: 10 }} />Stop</button>
      </div>
      {parallel && meta.goalPhase && (
        <div className="goal-agents">
          {(['claude', 'codex'] as AgentId[]).map((a) => (
            <span key={a} className={`goal-agent${meta.agentState?.[a]?.state && !['idle', 'waiting'].includes(meta.agentState[a].state) ? ' on' : ''}`} title={doing(a)}>
              <AgentMark role={a} size={11} /><span>{doing(a)}</span>
            </span>
          ))}
        </div>
      )}
    </motion.div>
  );
}

function ManualBar({ id }: { id: string }) {
  return (
    <div className="manual-bar">
      <span>Who goes next?</span>
      {(['claude', 'codex'] as AgentId[]).map((a) => (
        <button key={a} className="pill-btn press" onClick={() => window.dual.next(id, a)}><AgentMark role={a} size={12} />{AGENT_NAME[a]}</button>
      ))}
    </div>
  );
}

const EMPTY: Message[] = [];

/** Parallel build turns (same group) are shown side by side. */
function groupParallel(list: Message[]): (Message | Message[])[] {
  const out: (Message | Message[])[] = [];
  for (const m of list) {
    const last = out[out.length - 1];
    if (m.group && Array.isArray(last) && last[0].group === m.group) last.push(m);
    else if (m.group) out.push([m]);
    else out.push(m);
  }
  return out.map((x) => (Array.isArray(x) && x.length === 1 ? x[0] : x));
}

/** A friend's chat: read-only, live. */
function FriendConversation({ id }: { id: string }) {
  const link = useStore((s) => s.link);
  const raw = useStore((s) => s.friendMsgs[id]) ?? EMPTY;
  const chat = link?.chats.find((c) => c.id === id);
  const peer = link?.peerName || 'Friend';
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const list = raw.filter((m) => !m.superseded && !(m.status === 'done' && !m.kind && !m.text && !(m.steps || []).length && m.role !== 'user'))
    .map((m) => (m.role === 'system' || (m.role === 'user' && m.author && m.author === link?.name) ? m : { ...m, remote: { peer: m.role === 'user' && m.author ? m.author : peer } }));
  const [text, setText] = useState('');
  const [to, setTo] = useState<SendTo>('both');
  const [sending, setSending] = useState(false);
  const send = async () => {
    const t = text.trim(); if (!t || sending) return;
    setSending(true);
    try { await window.dual.friendSay(id, t, to); setText(''); nearBottom.current = true; }
    catch (e) { useStore.getState().toast('error', (e as Error).message.replace(/^Error:\s*/, '')); }
    finally { setSending(false); }
  };
  useLayoutEffect(() => { const el = scroller.current; if (el && nearBottom.current) el.scrollTop = el.scrollHeight; }, [raw]);
  useEffect(() => { nearBottom.current = true; requestAnimationFrame(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }); }, [id]);
  const live = link?.status === 'connected';
  return (
    <>
    <div className="convo" ref={scroller} onScroll={() => { const el = scroller.current; if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140; }}>
      <div className="convo-inner" role="log" aria-live="polite">
        <div className="friend-banner"><Eye /><span><b>{peer}'s chat</b>{chat?.running ? ' · agents working' : ''}</span>
          <span className={`live${live ? '' : ' off'}`}><i />{live ? 'Live' : 'Offline, last copy'}</span></div>
        {groupParallel(list).map((m) => Array.isArray(m) ? (
          <div className="parallel-row" key={m[0].group}>{m.map((x) => <MessageView key={x.id} m={x} canRegenerate={false} owner={peer} />)}</div>
        ) : <MessageView key={m.id} m={m} canRegenerate={false} owner={peer} />)}
        {list.length === 0 && <div className="friend-foot">No messages yet.</div>}
      </div>
    </div>
    <div className="composer-dock">
      <div className="inner">
        <div className="composer friend-composer">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} disabled={!live}
            placeholder={live ? `Message ${peer}'s agents in this chat. ${peer} sees it too.` : `${peer}'s Dual is offline`}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} aria-label={`Message ${peer}'s agents`} />
          <div className="composer-row friend-composer-row">
            <span className="faint">To {peer}'s</span>
            <Segmented id="friend-to" value={to} onChange={setTo} options={[{ value: 'both', label: 'Both' }, { value: 'claude', label: 'Claude' }, { value: 'codex', label: 'Codex' }]} />
            <span className="grow" />
            <button className="send press" aria-label="Send" disabled={!live || !text.trim() || sending} onClick={send}><ArrowUp /></button>
          </div>
        </div>
        <div className="friend-foot">{peer}'s agents answer read-only unless {peer} allows edits.</div>
      </div>
    </div>
    </>
  );
}

export function Conversation() {
  const friendActive = useStore((s) => s.friendActive);
  if (friendActive) return <FriendConversation id={friendActive} />;
  return <OwnConversation />;
}

function OwnConversation() {
  const activeId = useStore((s) => s.activeId);
  const messages = useStore((s) => (s.activeId ? s.messages[s.activeId] : undefined)) ?? EMPTY;
  const meta = useStore((s) => (s.activeId ? s.meta[s.activeId] : undefined));
  const settings = useStore((s) => s.settings);
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);

  // hide agent turns that only asked the friend's agents something (the question card shows it)
  const visible = messages.filter((m) => !m.superseded && !(m.status === 'done' && !m.kind && !m.text && !(m.steps || []).length && (m.role === 'claude' || m.role === 'codex')));
  const lastAgentId = [...visible].reverse().find((m) => (m.role === 'claude' || m.role === 'codex') && !m.kind && !m.remote)?.id;

  const onScroll = () => {
    const el = scroller.current; if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    nearBottom.current = near;
    setShowJump(!near);
  };
  const toBottom = useCallback((smooth = false) => {
    const el = scroller.current; if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Follow new output only if the reader is already near the bottom.
  useLayoutEffect(() => { if (nearBottom.current) toBottom(); }, [messages, toBottom]);
  useEffect(() => { nearBottom.current = true; setShowJump(false); requestAnimationFrame(() => toBottom()); }, [activeId, toBottom]);

  const regenerate = useCallback((mid: string) => { if (activeId) window.dual.regenerate(activeId, mid); }, [activeId]);

  if (!activeId || visible.length === 0) return <EmptyState />;

  return (
    <>
      <div className="convo" ref={scroller} onScroll={onScroll}>
        <div className="convo-inner" role="log" aria-live="polite">
          {groupParallel(visible).map((m) => Array.isArray(m) ? (
            <div className="parallel-row" key={m[0].group}>
              {m.map((x) => <MessageView key={x.id} m={x} onRegenerate={regenerate} canRegenerate={false} />)}
            </div>
          ) : (
            <MessageView key={m.id} m={m} onRegenerate={regenerate} canRegenerate={m.id === lastAgentId && !meta?.running} />
          ))}
        </div>
      </div>
      <div className="composer-dock">
        <div className="inner">
          <AnimatePresence>
            {showJump && (
              <motion.button className="jump press" onClick={() => toBottom(true)}
                initial={{ opacity: 0, y: 6, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }} exit={{ opacity: 0, y: 4, x: '-50%', transition: { duration: 0.12 } }}
                transition={{ duration: 0.2, ease: EASE }}>
                <ArrowDown /> Jump to latest
              </motion.button>
            )}
          </AnimatePresence>
          <AnimatePresence>{meta && (meta.mode === 'goal' || meta.mode === 'loop') && meta.running && meta.goal && <GoalBar key="goal" meta={meta} max={settings?.goalMaxTurns || 30} />}</AnimatePresence>
          {meta && meta.mode === 'manual' && meta.target === 'both' && !meta.running && messages.some((m) => (m.role === 'claude' || m.role === 'codex') && !m.remote) && <ManualBar id={activeId} />}
          <Composer />
        </div>
      </div>
    </>
  );
}
