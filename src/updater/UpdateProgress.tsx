// Progress bar for the updater. Draws only what the backend reports:
// a determinate fill when the size is known, an indeterminate sweep when it isn't.
// The fill eases toward the latest real value (CSS transition retargets from the current width,
// so new data never queues animations) and can never pass it.
import { motion, AnimatePresence } from 'motion/react';

export type ProgressTone = 'active' | 'paused' | 'failed' | 'done';

export function UpdateProgress({ value, tone = 'active', label }: { value?: number; tone?: ProgressTone; label: string }) {
  const determinate = typeof value === 'number' && Number.isFinite(value);
  const pct = determinate ? Math.max(0, Math.min(1, value!)) * 100 : 0;
  return (
    <div
      className={`up-progress${tone === 'failed' ? ' failed' : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? 100 : undefined}
      aria-valuenow={determinate ? Math.floor(pct) : undefined}
      aria-busy={!determinate && tone === 'active'}
    >
      <AnimatePresence initial={false}>
        {determinate ? (
          <motion.div key="fill" className="up-progress-fill" style={{ width: `${pct}%` }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            {tone === 'active' && pct > 0 && pct < 100 && <span className="up-progress-shine" aria-hidden />}
          </motion.div>
        ) : (
          tone === 'active' && <motion.div key="sweep" className="up-progress-sweep" aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
        )}
      </AnimatePresence>
    </div>
  );
}
