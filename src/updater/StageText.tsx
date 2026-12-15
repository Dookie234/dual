// Soft text-state swap: the old text fades with a slight blur, the new one rises into place.
// Both sit in the same grid cell, so the block never collapses or jumps between states.
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';

export function StageText({ k, children, className }: { k: string; children: ReactNode; className?: string }) {
  return (
    <div className={`up-swap ${className || ''}`}>
      <AnimatePresence initial={false}>
        <motion.div
          key={k}
          className="up-swap-item"
          initial={{ opacity: 0, y: 4, filter: 'blur(2px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.22, delay: 0.04, ease: [0.2, 0, 0, 1] } }}
          exit={{ opacity: 0, y: -3, filter: 'blur(2px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
