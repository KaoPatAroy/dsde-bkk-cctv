// Lists that scroll inside their card (.pane-scroll, .atlas-rows) keep their place per page: each list's scroll
// is recorded as you scroll; coming back to the page (Back button or a link) restores it once the rows are there.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

const SELECTOR = '.pane-scroll, .atlas-rows'
const saved = new Map<string, number[]>()

export function useScrollMemory(): void {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  params.delete('slot') // Stepping through a day's photos keeps the same scroll position.
  const key = `${location.pathname}?${params}`
  const keyRef = useRef(key)
  keyRef.current = key

  // Record while scrolling (a scroll event does not bubble, so listen in the capture phase).
  useEffect(() => {
    const onScroll = (event: Event) => {
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.matches(SELECTOR)) return
      const lists = [...document.querySelectorAll<HTMLElement>(SELECTOR)]
      const index = lists.indexOf(target)
      if (index < 0) return
      const entry = saved.get(keyRef.current) ?? []
      entry[index] = target.scrollTop
      saved.set(keyRef.current, entry)
    }
    document.addEventListener('scroll', onScroll, true)
    return () => document.removeEventListener('scroll', onScroll, true)
  }, [])

  // Restore on arrival, retrying until each list is tall enough (rows load after the page).
  useLayoutEffect(() => {
    const wanted = saved.get(key)
    if (!wanted?.some((top) => top > 0)) return
    let tries = 0
    let frame = 0
    const restore = () => {
      const lists = [...document.querySelectorAll<HTMLElement>(SELECTOR)]
      let done = true
      wanted.forEach((top, index) => {
        if (!top) return
        const list = lists[index]
        if (list && list.scrollHeight - list.clientHeight >= top) list.scrollTop = top
        else done = false
      })
      if (!done && tries++ < 60) frame = requestAnimationFrame(restore)
    }
    frame = requestAnimationFrame(restore)
    return () => cancelAnimationFrame(frame)
  }, [key])
}
