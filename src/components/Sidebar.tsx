import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Pin, PinOff, Search, Settings, SquarePen, Trash2, Pencil } from 'lucide-react';
import { useStore } from '../store';
import type { FriendChat, SessionSummary } from '../types';

const friendList = (chats: FriendChat[], q: string) => (q ? chats.filter((c) => c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q)) : chats);
import { EASE } from './ui';
import { UsageMeters } from './Usage';

function Item({ s, active }: { s: SessionSummary; active: boolean }) {
  const open = useStore((st) => st.open);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(s.title);
  const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);
  useEffect(() => { if (!confirm) return; const t = setTimeout(() => setConfirm(false), 2500); return () => clearTimeout(t); }, [confirm]);

  const commit = () => { setEditing(false); if (name.trim() && name !== s.title) window.dual.update(s.id, { title: name.trim() }); };
  const del = async () => {
    if (!confirm) return setConfirm(true);
    await window.dual.remove(s.id);
    if (useStore.getState().activeId === s.id) useStore.getState().open(null);
  };

  return (
    <motion.div layout="position" transition={{ duration: 0.2, ease: EASE }}
      className={`side-item${active ? ' active' : ''}`} onClick={() => !editing && open(s.id)}
      role="button" tabIndex={0} aria-current={active} onKeyDown={(e) => e.key === 'Enter' && !editing && open(s.id)}
      onDoubleClick={() => { setName(s.title); setEditing(true); }} title={s.title}>
      {s.running && <span className="live-dot" aria-label="Running" />}
      {editing
        ? <input ref={input} value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }} aria-label="Session name" />
        : <span className="name">{s.title}</span>}
      {!editing && (
        <span className="acts" onClick={(e) => e.stopPropagation()}>
          <button aria-label="Rename" title="Rename" onClick={() => { setName(s.title); setEditing(true); }}><Pencil /></button>
          <button aria-label={s.pinned ? 'Unpin' : 'Pin'} title={s.pinned ? 'Unpin' : 'Pin'} onClick={() => window.dual.update(s.id, { pinned: !s.pinned })}>{s.pinned ? <PinOff /> : <Pin />}</button>
          <button aria-label={confirm ? 'Click again to delete' : 'Delete'} title={confirm ? 'Click again to delete' : 'Delete'} onClick={del} style={confirm ? { color: 'var(--err)' } : undefined}><Trash2 /></button>
        </span>
      )}
    </motion.div>
  );
}

export function Sidebar({ overlay }: { overlay: boolean }) {
  const sessions = useStore((s) => s.sessions);
  const activeId = useStore((s) => s.friendActive ? null : s.activeId);
  const link = useStore((s) => s.link);
  const friendActive = useStore((s) => s.friendActive);
  const openFriend = useStore((s) => s.openFriend);
  const search = useStore((s) => s.ui.search);
  const setUi = useStore((s) => s.setUi);
  const newSession = useStore((s) => s.newSession);

  const q = search.trim().toLowerCase();
  const list = q ? sessions.filter((s) => s.title.toLowerCase().includes(q) || s.preview.toLowerCase().includes(q)) : sessions;
  const pinned = list.filter((s) => s.pinned);
  const recent = list.filter((s) => !s.pinned);

  return (
    <nav className={`sidebar${overlay ? ' overlay' : ''}`} aria-label="Sessions">
      <button className="side-btn press" onClick={() => newSession()}><SquarePen /> New session <kbd>Ctrl N</kbd></button>
      <label className="search">
        <Search />
        <input id="session-search" placeholder="Search sessions" value={search} onChange={(e) => setUi({ search: e.target.value })} />
      </label>
      <div className="side-list">
        <AnimatePresence initial={false}>
          {pinned.length > 0 && <motion.div key="ph" className="side-section" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>Pinned</motion.div>}
          {pinned.map((s) => <Item key={s.id} s={s} active={s.id === activeId} />)}
          {recent.length > 0 && <motion.div key="rh" layout="position" className="side-section">Recent</motion.div>}
          {recent.map((s) => <Item key={s.id} s={s} active={s.id === activeId} />)}
          {link && link.linked && link.useFriend && friendList(link.chats, q).length > 0 && <motion.div key="fh" layout="position" className="side-section">{link.peerName}'s chats{link.status !== 'connected' ? ' · offline' : ''}</motion.div>}
          {link && link.linked && link.useFriend && friendList(link.chats, q).map((c) => (
            <motion.div key={'f' + c.id} layout="position" transition={{ duration: 0.2, ease: EASE }} className={`side-item friend${c.id === friendActive ? ' active' : ''}`}
              role="button" tabIndex={0} aria-current={c.id === friendActive} title={`${c.title} (${link.peerName}'s chat, read-only)`}
              onClick={() => openFriend(c.id)} onKeyDown={(e) => e.key === 'Enter' && openFriend(c.id)}>
              {c.running && <span className="live-dot" aria-label="Agents working" />}
              <span className="name">{c.title}</span>
            </motion.div>
          ))}
        </AnimatePresence>
        {list.length === 0 && <div className="side-empty">{q ? 'No matching sessions' : 'No sessions yet'}</div>}
      </div>
      <div className="side-foot">
        <UsageMeters />
        <button className="side-btn press" onClick={() => setUi({ settingsOpen: true })}><Settings /> Settings <kbd>Ctrl ,</kbd></button>
      </div>
    </nav>
  );
}
