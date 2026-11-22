import { useRef, type ReactNode } from 'react'
import { motion } from 'motion/react'

/**
 * Drill in = the new level slides in from the right; drill out = from the left (220 ms). The old level
 * leaves at once (no exit wait), and the new one starts partly visible, so a throttled or background tab
 * never shows a blank or stale level. MotionConfig reducedMotion="user" turns the slide off.
 */
export function DrillTransition({ routeKey, depth, children }: { routeKey: string; depth: number; children: ReactNode }) {
  const previous = useRef({ key: routeKey, depth, direction: 0 })
  if (previous.current.key !== routeKey) {
    previous.current = { key: routeKey, depth, direction: depth === previous.current.depth ? 0 : depth > previous.current.depth ? 1 : -1 }
  }
  const direction = previous.current.direction
  return (
    <motion.div
      key={routeKey}
      initial={direction === 0 ? { opacity: 0.6 } : { opacity: 0.6, x: direction * 16 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      className="drill-pane"
    >
      {children}
    </motion.div>
  )
}
