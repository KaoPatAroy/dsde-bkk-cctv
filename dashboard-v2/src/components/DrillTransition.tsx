import { useRef, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'

const variants = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 16 }),
  center: { opacity: 1, x: 0 },
  exit: (direction: number) => ({ opacity: 0, x: direction * -16 }),
}

/**
 * Drill in = content slides in from the right; drill out = from the left (220 ms).
 * MotionConfig reducedMotion="user" turns the slide off; the fade is short.
 */
export function DrillTransition({ routeKey, depth, children }: { routeKey: string; depth: number; children: ReactNode }) {
  const previous = useRef({ key: routeKey, depth, direction: 0 })
  if (previous.current.key !== routeKey) {
    previous.current = { key: routeKey, depth, direction: depth === previous.current.depth ? 0 : depth > previous.current.depth ? 1 : -1 }
  }
  const direction = previous.current.direction
  return (
    <AnimatePresence mode="wait" initial={false} custom={direction}>
      <motion.div
        key={routeKey}
        custom={direction}
        variants={variants}
        initial="enter"
        animate="center"
        exit="exit"
        transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
        className="drill-pane"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
