// Percentage with a short digit roll. Fixed width + tabular numerals, so nothing around it moves.
// Only digits that change animate; reduced motion swaps instantly (MotionConfig reducedMotion="user").
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export function AnimatedPercentage({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const n = Math.max(0, Math.min(100, Math.floor(value)));
  const chars = String(n).split('');
  return (
    <span className="up-pct" aria-hidden>
      {chars.map((c, i) => {
        const place = chars.length - i; // ones = 1, tens = 2: keeps each slot stable as the number grows
        return (
          <span key={place} className="up-digit">
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={c}
                initial={reduce ? false : { y: '0.55em', opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { y: '-0.55em', opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
              >
                {c}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
      <span className="up-digit">%</span>
    </span>
  );
}
