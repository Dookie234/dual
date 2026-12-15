import { useState } from 'react';
import { motion } from 'motion/react';
import { RefreshCw } from 'lucide-react';
import { useStore } from '../store';
import type { AgentId, LimitWindow } from '../types';
import { AGENT_NAME } from '../types';
import { AgentMark, EASE_EMPH } from './ui';

export function resetIn(t: number | null) {
  if (!t) return '';
  const d = t - Date.now();
  if (d <= 0) return 'resets now';
  const m = Math.round(d / 60000);
  if (m < 60) return `resets in ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `resets in ${h}h ${m % 60}m`;
  return `resets in ${Math.floor(h / 24)}d ${h % 24}h`;
}

function level(p: number) { return p >= 90 ? 'crit' : p >= 75 ? 'high' : ''; }

/** Small progress ring for a usage window. */
export function Ring({ w, size = 18, label }: { w: LimitWindow | null | undefined; size?: number; label: string }) {
  const stroke = 2.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = w ? Math.max(0, Math.min(100, w.pct)) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={`ring ${w ? level(pct) : 'unknown'}`} role="img" aria-label={label}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={stroke} />
      {w && (
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ring-fill)" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct / 100) }}
          transition={{ duration: 0.8, ease: EASE_EMPH }} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </svg>
  );
}

function Window({ w, name }: { w: LimitWindow | null | undefined; name: string }) {
  const tip = w ? `${name} limit: ${w.pct}% used${w.resetsAt ? ` · ${resetIn(w.resetsAt)}` : ''}` : `${name} limit: not known yet`;
  return (
    <span className="usage-win" title={tip}>
      <Ring w={w} label={tip} />
      <span className={`usage-pct ${w ? level(w.pct) : ''}`}>{w ? `${w.pct}%` : '—'}</span>
    </span>
  );
}

/** Sidebar footer: 5-hour and weekly usage for both agents. */
export function UsageMeters() {
  const limits = useStore((s) => s.limits);
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try { useStore.setState({ limits: await window.dual.refreshLimits('codex') }); } finally { setBusy(false); }
  };
  return (
    <div className="usage">
      <div className="usage-head">
        <span>Usage</span>
        <span className="usage-legend"><span>5h</span><span>week</span></span>
        <button className="usage-refresh press" title="Refresh Codex usage (free). Claude's updates after each Claude turn." aria-label="Refresh usage" onClick={refresh} disabled={busy}>
          <RefreshCw style={busy ? { animation: 'spin 0.9s linear infinite' } : undefined} />
        </button>
      </div>
      {(['claude', 'codex'] as AgentId[]).map((a) => (
        <div className="usage-row" key={a}>
          <AgentMark role={a} size={11} />
          <span className="usage-name">{AGENT_NAME[a]}</span>
          <Window w={limits[a]?.fiveHour} name={`${AGENT_NAME[a]} 5-hour`} />
          <Window w={limits[a]?.weekly} name={`${AGENT_NAME[a]} weekly`} />
        </div>
      ))}
    </div>
  );
}
