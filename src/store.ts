import { create } from 'zustand';
import type { DualEvent, LinkInfo, Limits, Message, Session, SessionMeta, SessionSummary, Settings, UpdateStatus } from './types';

export interface Toast { id: number; level: 'info' | 'warning' | 'error' | 'success'; text: string }

interface State {
  ready: boolean;
  settings: Settings | null;
  sessions: SessionSummary[];
  activeId: string | null;
  meta: Record<string, SessionMeta>;
  messages: Record<string, Message[]>;
  toasts: Toast[];
  limits: Limits;
  offline: boolean;
  update: UpdateStatus | null;
  version: string;
  link: LinkInfo | null;
  friendActive: string | null;           // a friend's chat being viewed (read-only)
  friendMsgs: Record<string, Message[]>;
  openFriend(id: string): Promise<void>;
  ui: { sidebar: boolean; activity: boolean; shareOpen: boolean; settingsOpen: boolean; settingsTab: string; search: string; dark: boolean };
  draft: string;

  init(): Promise<void>;
  apply(ev: DualEvent): void;
  open(id: string | null): Promise<void>;
  newSession(): Promise<string>;
  setUi(patch: Partial<State['ui']>): void;
  setDraft(t: string): void;
  saveSettings(patch: Partial<Settings>): Promise<void>;
  toast(level: Toast['level'], text: string): void;
  dismiss(id: number): void;
}

let toastId = 1;
const wide = () => window.innerWidth;

export const useStore = create<State>((set, get) => ({
  ready: false,
  settings: null,
  sessions: [],
  activeId: null,
  meta: {},
  messages: {},
  toasts: [],
  limits: {},
  offline: false,
  update: null,
  version: '',
  link: null,
  friendActive: null,
  friendMsgs: {},
  ui: { sidebar: wide() >= 900, activity: wide() >= 1200, shareOpen: false, settingsOpen: false, settingsTab: 'appearance', search: '', dark: false },
  draft: '',

  async init() {
    const r = await window.dual.init();
    // after an automatic update the server comes back as a newer version: load its UI
    if (get().version && r.version && r.version !== get().version) { location.reload(); return; }
    const dark = await window.dual.theme(r.settings.theme);
    set({ settings: r.settings, sessions: r.sessions, ready: true, version: r.version || '', ui: { ...get().ui, dark } });
    window.dual.updateStatus?.().then((update) => set({ update })).catch(() => {});
    window.dual.limits().then((limits) => set({ limits: limits || {} })).catch(() => {});
    window.dual.linkInfo?.().then((link) => set({ link })).catch(() => {});
  },

  apply(ev) {
    switch (ev.type) {
      case 'sessions': set({ sessions: ev.sessions }); break;
      case 'meta': set((s) => ({ meta: { ...s.meta, [ev.session.id]: ev.session } })); break;
      case 'full': {
        const { messages, ...meta } = ev.session;
        set((s) => ({ meta: { ...s.meta, [meta.id]: meta }, messages: { ...s.messages, [meta.id]: messages } }));
        break;
      }
      case 'message': set((s) => {
        const list = s.messages[ev.sessionId];
        if (!list) return {};
        const i = list.findIndex((m) => m.id === ev.message.id);
        const next = i >= 0 ? list.slice() : [...list, ev.message];
        if (i >= 0) next[i] = ev.message;
        return { messages: { ...s.messages, [ev.sessionId]: next } };
      }); break;
      case 'toast': get().toast(ev.level, ev.text); break;
      case 'limits': set({ limits: ev.limits }); break;
      case 'update': set({ update: ev.status }); break;
      case 'link': set((s) => {
        const ids = new Set(ev.link.chats.map((c) => c.id));
        return { link: ev.link, friendActive: s.friendActive && ids.has(s.friendActive) ? s.friendActive : null };
      }); break;
      case 'friend-messages': set((s) => {
        const list = s.friendMsgs[ev.chatId];
        if (ev.full) return { friendMsgs: { ...s.friendMsgs, [ev.chatId]: ev.messages } };
        if (!list) return {};
        const next = list.slice();
        for (const m of ev.messages) { const i = next.findIndex((x) => x.id === m.id); if (i >= 0) next[i] = m; else next.push(m); }
        return { friendMsgs: { ...s.friendMsgs, [ev.chatId]: next } };
      }); break;
      case 'connection':
        if (ev.ok && (get().offline || ev.reconnected)) { set({ offline: false }); get().init().catch(() => {}); const id = get().activeId; if (id) get().open(id).catch(() => {}); }
        else if (!ev.ok && !get().offline) set({ offline: true });
        break;
      case 'system-theme':
        if (get().settings?.theme === 'system') set((s) => ({ ui: { ...s.ui, dark: ev.dark } }));
        break;
    }
  },

  async openFriend(id) {
    set({ friendActive: id });
    if (window.innerWidth < 900) set((s) => ({ ui: { ...s.ui, sidebar: false } }));
    const c = await window.dual.friendChat(id);
    set((s) => ({ friendMsgs: { ...s.friendMsgs, [id]: c.messages } }));
  },

  async open(id) {
    set({ activeId: id, friendActive: null });
    if (!id) return;
    if (window.innerWidth < 900) set((s) => ({ ui: { ...s.ui, sidebar: false } }));
    const full = await window.dual.session(id);
    const { messages, ...meta } = full as Session;
    set((s) => ({ meta: { ...s.meta, [id]: meta }, messages: { ...s.messages, [id]: messages } }));
  },

  async newSession() {
    const s = await window.dual.create();
    const { messages, ...meta } = s;
    set((st) => ({ activeId: s.id, friendActive: null, meta: { ...st.meta, [s.id]: meta }, messages: { ...st.messages, [s.id]: messages } }));
    return s.id;
  },

  setUi(patch) { set((s) => ({ ui: { ...s.ui, ...patch } })); },
  setDraft(t) { set({ draft: t }); },

  async saveSettings(patch) {
    const next = await window.dual.settings(patch);
    set({ settings: next });
    if ('theme' in patch) {
      const dark = await window.dual.theme(next.theme);
      set((s) => ({ ui: { ...s.ui, dark } }));
    }
  },

  toast(level, text) {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, level, text }] }));
    setTimeout(() => get().dismiss(id), level === 'error' ? 7000 : 4200);
  },
  dismiss(id) { set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })); },
}));
