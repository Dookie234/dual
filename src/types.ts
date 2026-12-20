export type AgentId = 'claude' | 'codex';
export type Role = AgentId | 'user' | 'system';
export type Mode = 'collaborate' | 'debate' | 'build-review' | 'free' | 'manual' | 'goal' | 'loop';
export type Target = 'both' | AgentId;
export type Permission = 'read' | 'edit' | 'full';
export type AgentStateName = 'idle' | 'waiting' | 'planning' | 'generating' | 'reviewing' | 'completed' | 'failed';

export interface Step {
  id: string;
  type: 'command' | 'file' | 'read' | 'search' | 'tool' | 'note';
  title: string;
  detail?: string;
  output?: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
}

export interface GoalPart { task: string; files: string[] }
export type GoalPlan = Record<AgentId, GoalPart>;

export interface Message {
  id: string;
  role: Role;
  kind?: 'btw' | 'note' | 'plan' | 'ask' | 'ask-in';
  askFrom?: string;            // ask: our agent that asked; ask-in: who asked us ("Sam's Codex")
  askTo?: AgentId;
  askChat?: string;
  answeredIn?: string;
  answerTo?: string;
  plan?: GoalPlan;
  round?: number;
  phase?: 'plan' | 'build' | 'check';
  group?: string;
  level?: 'info' | 'success' | 'warning';
  goal?: boolean | 'parallel' | 'loop';
  skill?: string;
  remote?: { peer: string };   // an answer from the friend's agent (or, in a friend's chat, their message)
  attachedCount?: number;
  fromFriend?: boolean;        // written by the linked friend in one of our chats
  author?: string;             // in a friend's chat: who wrote this user message
  question?: string;
  text: string;
  steps?: Step[];
  status: 'streaming' | 'done' | 'interrupted' | 'error';
  error?: string;
  createdAt: number;
  model?: string | null;
  superseded?: boolean;
  attachments?: string[];
  target?: Target;
  meta?: { durationMs?: number; inputTokens?: number; outputTokens?: number; costUsd?: number };
}

export interface AgentStats {
  messages: number; durationMs: number; lastDurationMs: number;
  inputTokens: number; outputTokens: number; costUsd: number;
}

export interface SessionMeta {
  id: string;
  title: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  cwd: string;
  mode: Mode;
  target: Target;
  permission: Permission;
  starter?: AgentId;
  models?: AgentPrefs;
  efforts?: AgentPrefs;
  tiers?: AgentPrefs;
  goal?: string;
  loopTurn?: number;
  goalPhase?: '' | 'planning' | 'building' | 'checking';
  goalPlan?: GoalPlan | null;
  running: boolean;
  agents: Record<AgentId, { sessionId: string | null; model: string | null; stats: AgentStats }>;
  agentState: Record<AgentId, { state: AgentStateName; task: string }>;
}

export interface RemoteDevice { id: string; name: string; createdAt: number; lastSeen: number; online: boolean }
export interface RemoteInfo { enabled: boolean; tailscale: boolean; network: 'wifi' | 'tailscale'; canWifi: boolean; ip: string | null; port: number | null; error: string; listening: boolean; devices: RemoteDevice[] }

export type LinkStatus = 'off' | 'waiting' | 'connected' | 'connecting' | 'offline' | 'ended';
export interface FriendChat { id: string; title: string; updatedAt: number; createdAt: number; running: boolean; preview: string; pinned: boolean }
export interface LinkInfo {
  name: string; tailscale: boolean; error: string; linked: boolean; status: LinkStatus; lastError: string;
  role?: 'host' | 'guest'; peerName: string; code?: string;
  seeMine: boolean; agentsAsk: boolean; peerEdits: boolean; useFriend: boolean;
  chats: FriendChat[];
}

export interface Session extends SessionMeta { messages: Message[] }

export interface SessionSummary {
  id: string; title: string; pinned: boolean; createdAt: number; updatedAt: number; running: boolean; preview: string;
}

export interface Skill { name: string; description: string; dir: string; builtin: boolean; enabled: boolean }

export interface Settings {
  appName: string;
  theme: 'light' | 'dark' | 'system';
  reducedMotion: boolean;
  density: 'comfortable' | 'compact';
  models: Record<AgentId, string>;
  efforts: AgentPrefs;
  tiers: AgentPrefs;
  instructions: Record<AgentId, string>;
  mode: Mode;
  target: Target;
  startAgent: AgentId;
  builder: AgentId;
  maxTurns: number;
  goalMaxTurns: number;
  skillsOff: string[];
  autoUpdate: boolean;
  displayName: string;
  sharePort: number;
  stopOnFinal: boolean;
  permission: Permission;
  maxCostUsd: number;
  contextChars: number;
  workspaceRoot: string;
}

export interface CodexModel { id: string; name: string; description: string; isDefault: boolean; efforts: { value: string; description: string }[]; defaultEffort: string | null; tiers: { id: string; name: string; description: string }[]; defaultTier: string | null }
export type AgentPrefs = Partial<Record<AgentId, string>>;

export interface LimitWindow { pct: number; resetsAt: number | null }
export interface AgentLimits { fiveHour: LimitWindow | null; weekly: LimitWindow | null; updatedAt: number }
export type Limits = Partial<Record<AgentId, AgentLimits>>;

export interface ConnectionInfo { path: string | null; ok: boolean; version: string | null; detail: string }

export type DualEvent =
  | { type: 'sessions'; sessions: SessionSummary[] }
  | { type: 'meta'; session: SessionMeta }
  | { type: 'full'; session: Session }
  | { type: 'message'; sessionId: string; message: Message }
  | { type: 'toast'; level: 'info' | 'warning' | 'error' | 'success'; text: string }
  | { type: 'system-theme'; dark: boolean }
  | { type: 'limits'; limits: Limits }
  | { type: 'connection'; ok: boolean; reconnected?: boolean }
  | { type: 'update'; status: UpdateStatus }
  | { type: 'link'; link: LinkInfo }
  | { type: 'remote'; remote: RemoteInfo }
  | { type: 'friend-messages'; chatId: string; full: boolean; messages: Message[] };

export type UpdateStage = 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'completed' | 'failed' | 'cancelled';
/** Reported by the backend updater (electron/updater.cjs); the window only draws it. */
export interface UpdateStatus {
  stage: UpdateStage;
  currentVersion: string;
  targetVersion?: string;
  fromVersion?: string;
  notes?: string[];
  downloadedBytes?: number;
  totalBytes?: number;
  progress?: number;              // 0..1, only when the size is known
  bytesPerSecond?: number;        // only after a few seconds of steady data
  estimatedSecondsRemaining?: number;
  errorMessage?: string;
  category?: string;
  details?: string;
  currentStillAvailable?: boolean;
  canCancel: boolean;
  requiresRestart: boolean;
  visible: boolean;
  busy?: boolean;                 // an agent is working
  waitingForIdle?: boolean;       // "restart after current task" chosen
  trigger?: 'startup' | 'periodic' | 'manual';
  lastChecked?: number;
}

export interface DualApi {
  init(): Promise<{ sessions: SessionSummary[]; settings: Settings; platform: string; version: string }>;
  session(id: string): Promise<Session>;
  create(): Promise<Session>;
  update(id: string, patch: Partial<Pick<SessionMeta, 'title' | 'pinned' | 'mode' | 'target' | 'permission' | 'cwd' | 'starter' | 'goal' | 'models' | 'efforts' | 'tiers'>>): Promise<void>;
  remove(id: string): Promise<void>;
  send(id: string, payload: { text: string; target: Target; mode: Mode; attachments: string[]; permission: Permission; starter?: AgentId }): Promise<void>;
  stop(id: string): Promise<void>;
  next(id: string, agent: AgentId): Promise<void>;
  btw(id: string, agent: AgentId, question: string): Promise<void>;
  regenerate(id: string, messageId: string): Promise<void>;
  settings(patch: Partial<Settings>): Promise<Settings>;
  connections(): Promise<Record<AgentId, ConnectionInfo>>;
  limits(): Promise<Limits>;
  saveImage(dataUrl: string): Promise<string>;
  saveUpload(name: string, dataUrl: string): Promise<string>;
  openFile(sessionId: string, path: string): Promise<void>;
  codexModels(): Promise<CodexModel[]>;
  updateStatus(): Promise<UpdateStatus | null>;
  updateCheck(): Promise<UpdateStatus>;
  updateDownload(): Promise<UpdateStatus>;
  updateInstall(when: 'now' | 'after'): Promise<UpdateStatus>;
  updateCancel(): Promise<UpdateStatus>;
  updateLater(): Promise<UpdateStatus>;
  updateDismiss(): Promise<UpdateStatus>;
  updateRetry(): Promise<UpdateStatus>;
  remoteInfo(): Promise<RemoteInfo>;
  remoteSet(patch: { enabled?: boolean; network?: 'wifi' | 'tailscale' }): Promise<RemoteInfo>;
  remoteAdd(name: string): Promise<{ url: string; id: string; info: RemoteInfo }>;
  remoteRemove(id: string): Promise<RemoteInfo>;
  linkInfo(): Promise<LinkInfo>;
  linkInvite(): Promise<LinkInfo>;
  linkJoin(code: string): Promise<LinkInfo>;
  linkSet(patch: Partial<Pick<LinkInfo, 'seeMine' | 'agentsAsk' | 'peerEdits' | 'useFriend'>>): Promise<LinkInfo>;
  linkStop(): Promise<LinkInfo>;
  friendChat(id: string): Promise<FriendChat & { messages: Message[] }>;
  friendSay(id: string, text: string, target: Target): Promise<void>;
  skills(): Promise<Skill[]>;
  toggleSkill(name: string, on: boolean): Promise<Skill[]>;
  addSkillFolder(): Promise<{ names: string[]; list: Skill[] } | null>;
  createSkill(spec: { name: string; description: string; instructions: string }): Promise<{ names: string[]; list: Skill[] }>;
  removeSkill(name: string): Promise<Skill[]>;
  refreshLimits(which?: 'all' | AgentId): Promise<Limits>;
  pickFiles(): Promise<string[]>;
  pickFolder(id?: string): Promise<string | null>;
  openPath(p: string): Promise<string>;
  theme(mode: Settings['theme']): Promise<boolean>;
  onEvent(cb: (ev: DualEvent) => void): () => void;
}

declare global { interface Window { dual: DualApi } }

export const AGENT_NAME: Record<Role, string> = { claude: 'Claude', codex: 'Codex', user: 'You', system: 'Dual' };
export const MODE_LABEL: Record<Mode, string> = {
  collaborate: 'Collaborate', debate: 'Debate', 'build-review': 'Build & Review', free: 'Free conversation', manual: 'Manual', goal: 'Goal', loop: 'Loop',
};
export const MODE_HINT: Record<Mode, string> = {
  collaborate: 'Both work toward one combined result',
  debate: 'Argue opposing views, then summarize',
  'build-review': 'One builds, the other reviews',
  free: 'Take turns up to the turn limit',
  manual: 'Starter answers, then you pick who goes next',
  goal: 'Split the work, build in parallel, cross-check until done',
  loop: 'Take turns until the goal is done and both agree',
};
