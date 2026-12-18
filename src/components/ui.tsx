import { AnimatePresence, motion, useSpring, useTransform } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, CircleAlert, Info, X } from 'lucide-react';
import { useStore } from '../store';
import type { Role } from '../types';

export const EASE = [0.2, 0, 0, 1] as const;
export const EASE_EMPH = [0.333, 0, 0, 1] as const;

/** App logo: two overlapping circles, solid + outlined. Adapts to theme via currentColor. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg className="logo" viewBox="0 0 32 32" width={size} height={size} aria-hidden>
      <circle cx="11" cy="16" r="9" fill="currentColor" />
      <circle cx="21" cy="16" r="8" fill="var(--bg)" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Agent identity marks taken from the logo: Claude = solid circle, Codex = outlined circle. */
export function AgentMark({ role, size = 18, letter }: { role: Role; size?: number; letter?: string }) {
  if (role === 'user') return <div className={`avatar user${letter ? ' peer' : ''}`} style={{ width: size + 6, height: size + 6 }}>{letter || 'Y'}</div>;
  return (
    <div className="avatar" style={{ width: size + 6, height: size + 6 }} aria-hidden>
      <svg viewBox="0 0 20 20" width={size} height={size}>
        {role === 'claude'
          ? <circle cx="10" cy="10" r="8" fill="currentColor" />
          : <circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />}
      </svg>
    </div>
  );
}

/** Crossfade icons with a short scale + blur instead of swapping abruptly. */
export function IconSwap({ k, children }: { k: string; children: ReactNode }) {
  return (
    <span className="icon-swap">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={k}
          initial={{ opacity: 0, scale: 0.6, filter: 'blur(4px)' }}
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, scale: 0.6, filter: 'blur(4px)' }}
          transition={{ duration: 0.16, ease: EASE }}
          style={{ display: 'grid', placeItems: 'center' }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Smoothly interpolated number. */
export function AnimatedNumber({ value, format = (n) => Math.round(n).toLocaleString() }: { value: number; format?: (n: number) => string }) {
  const spring = useSpring(value, { stiffness: 140, damping: 24, mass: 0.6 });
  const text = useTransform(spring, (v) => format(v));
  useEffect(() => { spring.set(value); }, [value, spring]);
  return <motion.span>{text}</motion.span>;
}

/** Menu that grows from its trigger. Positions itself above/below the anchor. */
export function Popover({ open, onClose, anchor, children, placement = 'top-start', width }: {
  open: boolean; onClose: () => void; anchor: React.RefObject<HTMLElement | null>; children: ReactNode;
  placement?: 'top-start' | 'bottom-start' | 'bottom-end' | 'top-end'; width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const a = anchor.current.getBoundingClientRect();
    const st: React.CSSProperties = { position: 'fixed', width };
    if (placement.startsWith('top')) st.bottom = window.innerHeight - a.top + 6; else st.top = a.bottom + 6;
    if (placement.endsWith('start')) st.left = Math.max(8, a.left); else st.right = Math.max(8, window.innerWidth - a.right);
    setPos(st);
  }, [open, anchor, placement, width]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node) || anchor.current?.contains(e.target as Node)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [open, onClose, anchor]);
  const origin = `${placement.endsWith('start') ? 'left' : 'right'} ${placement.startsWith('top') ? 'bottom' : 'top'}`;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref} className="popover" role="menu" style={{ ...pos, transformOrigin: origin }}
          initial={{ opacity: 0, scale: 0.92, filter: 'blur(2px)' }}
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.2, ease: EASE_EMPH } }}
          exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12, ease: EASE } }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function MenuItem({ onClick, selected, children, desc, icon, highlighted }: {
  onClick: () => void; selected?: boolean; children: ReactNode; desc?: string; icon?: ReactNode; highlighted?: boolean;
}) {
  return (
    <button className={`menu-item press${highlighted ? ' hl' : ''}`} role="menuitemradio" aria-checked={!!selected} onClick={onClick}>
      {icon}
      <span style={{ flex: 1 }}>{children}{desc && <span className="desc">{desc}</span>}</span>
      {selected && <Check className="check" />}
    </button>
  );
}

/** Animated segmented control with a sliding thumb. */
export function Segmented<T extends string>({ value, options, onChange, id }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; id: string;
}) {
  return (
    <div className="seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} className={`press${o.value === value ? ' on' : ''}`} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.value === value && <motion.span layoutId={`seg-${id}`} className="thumb" transition={{ duration: 0.25, ease: EASE_EMPH }} />}
          <span style={{ position: 'relative' }}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button className={`switch${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <motion.span className="knob" animate={{ x: on ? 16 : 0 }} transition={{ duration: 0.2, ease: EASE_EMPH }} />
    </button>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismiss);
  const icon = { info: <Info className="lead" />, success: <Check className="lead" />, warning: <AlertTriangle className="lead" />, error: <CircleAlert className="lead" /> };
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id} layout className={`toast ${t.level}`}
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.3, ease: EASE_EMPH } }}
            exit={{ opacity: 0, y: -8, scale: 0.98, transition: { duration: 0.14, ease: EASE } }}
          >
            {icon[t.level]}
            <span style={{ flex: 1 }}>{t.text}</span>
            <button className="x" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={14} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function timeAgo(t: number) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return new Date(t).toLocaleDateString();
}

export function fmtDuration(ms?: number) {
  if (!ms) return '—';
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}
