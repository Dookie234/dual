// Updater illustration. Independent layers, so each stage animates only its own part:
//   StaticBackground (still) / DecorativeRing (orbit or real progress) / ApplicationLogo (breathes
//   while checking, still otherwise) / MovingHighlight (clipped to the logo) / StatusIcon (verify,
//   check, alert) / SuccessParticles (once, on a confirmed install).
// The box has a fixed size, so nothing here can push the text or the progress bar.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ShieldCheck } from 'lucide-react';
import type { UpdateStage } from '../types';

const SIZE = 88;
const R = 42;
const C = 2 * Math.PI * R;
const swap = {
  initial: { opacity: 0, scale: 0.7, filter: 'blur(3px)' },
  animate: { opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.22, ease: [0.2, 0, 0, 1] } },
  exit: { opacity: 0, scale: 0.8, filter: 'blur(3px)', transition: { duration: 0.14 } },
} as const;

type Mark = 'logo' | 'verify' | 'check' | 'alert';
function markFor(stage: UpdateStage): Mark {
  if (stage === 'verifying') return 'verify';
  if (stage === 'completed' || stage === 'none') return 'check';
  if (stage === 'failed') return 'alert';
  return 'logo';
}

export function UpdateLogo({ stage, progress }: { stage: UpdateStage; progress?: number }) {
  const reduce = useReducedMotion();
  const mark = markFor(stage);
  const determinate = stage === 'downloading' && typeof progress === 'number';
  const spinning = !reduce && (stage === 'checking' || stage === 'installing' || (stage === 'downloading' && !determinate));
  const settled = mark === 'check' || mark === 'alert';
  const ringValue = stage === 'verifying' || stage === 'ready' ? 1 : determinate ? progress! : 0;
  const showArc = determinate || stage === 'verifying' || stage === 'ready';

  return (
    <div className="up-logo" style={{ width: SIZE, height: SIZE }} aria-hidden>
      {/* StaticBackground */}
      <div className="up-logo-bg" />

      {/* DecorativeRing: track + real progress arc, or a short orbit when progress can't be measured */}
      <motion.svg className="up-ring" viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE}
        animate={{ scale: settled ? 0.9 : 1, opacity: settled ? 0.6 : 1 }} transition={{ duration: 0.28, ease: [0.333, 0, 0, 1] }}>
        <circle cx={SIZE / 2} cy={SIZE / 2} r={R} className="up-ring-track" />
        {showArc && (
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} className="up-ring-arc"
            strokeDasharray={C} strokeDashoffset={C * (1 - ringValue)} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} />
        )}
        {spinning && (
          <g className="up-ring-orbit" style={{ transformOrigin: '50% 50%' }}>
            <circle cx={SIZE / 2} cy={SIZE / 2} r={R} className="up-ring-arc" strokeDasharray={`${C * 0.18} ${C}`} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} />
          </g>
        )}
      </motion.svg>

      <AnimatePresence initial={false}>
        {mark === 'logo' && (
          <motion.div key="logo" className="up-mark" {...swap}>
            {/* ApplicationLogo: breathes only while checking; never spins */}
            <motion.svg viewBox="0 0 32 32" width={40} height={40}
              animate={stage === 'checking' && !reduce ? { scale: [1, 1.04, 1] } : { scale: 1 }}
              transition={stage === 'checking' && !reduce ? { duration: 2.4, ease: 'easeInOut', repeat: Infinity } : { duration: 0.2 }}>
              <defs>
                <clipPath id="up-logo-clip"><circle cx="11" cy="16" r="9" /><circle cx="21" cy="16" r="8.75" /></clipPath>
                <linearGradient id="up-shine" x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0" stopColor="var(--up-shine)" stopOpacity="0" />
                  <stop offset="0.5" stopColor="var(--up-shine)" stopOpacity="0.35" />
                  <stop offset="1" stopColor="var(--up-shine)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <circle cx="11" cy="16" r="9" fill="var(--text)" />
              <circle cx="21" cy="16" r="8" fill="var(--up-surface)" stroke="var(--text)" strokeWidth="1.5" />
              {/* MovingHighlight: clipped to the logo, only while downloading */}
              {stage === 'downloading' && !reduce && (
                <g clipPath="url(#up-logo-clip)">
                  <motion.rect y="0" width="14" height="32" fill="url(#up-shine)"
                    initial={{ x: -16 }} animate={{ x: 34 }} transition={{ duration: 1.6, ease: [0.4, 0, 0.2, 1], repeat: Infinity, repeatDelay: 1.2 }} />
                </g>
              )}
            </motion.svg>
          </motion.div>
        )}

        {mark === 'verify' && (
          <motion.div key="verify" className="up-mark" {...swap}><ShieldCheck size={34} strokeWidth={1.6} /></motion.div>
        )}

        {mark === 'check' && (
          <motion.div key="check" className="up-mark"
            initial={{ opacity: 0, scale: 0.6, filter: 'blur(3px)' }}
            animate={{ opacity: 1, scale: reduce ? 1 : [0.6, 1.05, 1], filter: 'blur(0px)' }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.42, times: [0, 0.65, 1], ease: [0.2, 0, 0, 1] }}>
            <svg viewBox="0 0 40 40" width={40} height={40}>
              <circle cx="20" cy="20" r="18" fill="var(--text)" />
              <motion.path d="M12.5 20.5 L17.8 25.6 L27.8 14.8" fill="none" stroke="var(--up-surface)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.34, delay: 0.16, ease: [0.333, 0, 0, 1] }} />
            </svg>
          </motion.div>
        )}

        {mark === 'alert' && (
          <motion.div key="alert" className="up-mark"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1, x: reduce ? 0 : [0, -5, 4, -3, 2, 0] }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ opacity: { duration: 0.2 }, scale: { duration: 0.2 }, x: { duration: 0.42, delay: 0.12 } }}>
            <svg viewBox="0 0 40 40" width={40} height={40}>
              <circle cx="20" cy="20" r="17.25" fill="none" stroke="var(--text)" strokeWidth="1.5" />
              <path d="M20 11.5 V22.5" stroke="var(--err)" strokeWidth="3" strokeLinecap="round" />
              <circle cx="20" cy="28" r="1.9" fill="var(--err)" />
            </svg>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SuccessParticles: a few small monochrome dots, once, only after a confirmed install */}
      {stage === 'completed' && !reduce && (
        <div className="up-particles">
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const a = (i / 6) * Math.PI * 2 - Math.PI / 2 + 0.3;
            return (
              <motion.span key={i} className="up-particle"
                initial={{ x: 0, y: 0, opacity: 0, scale: 0.6 }}
                animate={{ x: Math.cos(a) * 50, y: Math.sin(a) * 50, opacity: [0, 0.9, 0], scale: 1 }}
                transition={{ duration: 0.7, delay: 0.32, ease: [0.2, 0, 0, 1] }} />
            );
          })}
        </div>
      )}
    </div>
  );
}
