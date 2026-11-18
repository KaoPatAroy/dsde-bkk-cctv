import { useEffect, useMemo, useRef, useState } from 'react'
import type { CameraHealthFinding } from '../hooks/useFindings'
import type { FrameQualityStatus, TrustFrameQuality } from '../hooks/useTrustData'
import type { Camera } from '../types'

interface CameraHealthTimelineProps {
  quality: TrustFrameQuality[]
  health: CameraHealthFinding[]
  cameras: Camera[]
}

interface TimelineSlot {
  date: string
  hour: number
  minute: number
}

interface TimelineRow {
  cameraId: string
  location: string
  score: number
  statuses: FrameQualityStatus[]
}

interface HoverState {
  x: number
  y: number
  cameraId: string
  location: string
  slot: TimelineSlot
  status: FrameQualityStatus
}

const COLORS: Record<FrameQualityStatus, string> = {
  ok: '#6fbd32',
  frozen: '#55b7cb',
  missing: '#707d81',
  blank: '#3d4d52',
  corrupt: '#d15f62',
  blur: '#d6a547',
  dark: '#675e91',
  glare: '#dbc96e',
}

const LABELS: Record<FrameQualityStatus, string> = {
  ok: 'Usable',
  frozen: 'Frozen',
  missing: 'Missing',
  blank: 'Blank',
  corrupt: 'Corrupt',
  blur: 'Blurred',
  dark: 'Dark',
  glare: 'Glare',
}

function slotIndex(timestamp: string, dates: string[]) {
  const date = timestamp.slice(0, 10)
  const day = dates.indexOf(date)
  const hour = Number(timestamp.slice(11, 13))
  const minute = Number(timestamp.slice(14, 16))
  if (day < 0 || !Number.isFinite(hour) || !Number.isFinite(minute)) return -1
  const withinDay = Math.round(((hour - 6) * 60 + minute) / 10)
  return withinDay < 0 || withinDay > 90 ? -1 : day * 91 + withinDay
}

function buildSlots(dates: string[]): TimelineSlot[] {
  return dates.flatMap((date) => Array.from({ length: 91 }, (_, index) => ({
    date,
    hour: 6 + Math.floor(index / 6),
    minute: index === 90 ? 0 : index % 6 * 10,
  })))
}

export function CameraHealthTimeline({ quality, health, cameras }: CameraHealthTimelineProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [hover, setHover] = useState<HoverState | null>(null)

  const dates = useMemo(() => [...new Set(quality.map((row) => row.timestamp.slice(0, 10)))].sort(), [quality])
  const slots = useMemo(() => buildSlots(dates), [dates])
  const rows = useMemo<TimelineRow[]>(() => {
    const healthMap = new Map(health.map((item) => [item.cameraId, item]))
    const statusByCamera = new Map<string, FrameQualityStatus[]>()

    quality.forEach((item) => {
      const index = slotIndex(item.timestamp, dates)
      if (index < 0) return
      const statuses = statusByCamera.get(item.cameraId) ?? Array.from({ length: slots.length }, () => 'missing' as FrameQualityStatus)
      statuses[index] = item.status
      statusByCamera.set(item.cameraId, statuses)
    })

    return cameras.map((camera) => ({
      cameraId: camera.cameraId,
      location: camera.location,
      score: healthMap.get(camera.cameraId)?.score ?? 1,
      statuses: statusByCamera.get(camera.cameraId) ?? Array.from({ length: slots.length }, () => 'missing' as FrameQualityStatus),
    })).sort((left, right) => left.score - right.score || left.cameraId.localeCompare(right.cameraId, undefined, { numeric: true }))
  }, [cameras, dates, health, quality, slots.length])

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas || !slots.length || !rows.length) return

    const labelWidth = 112
    const headerHeight = 30
    const rowHeight = 19
    const height = headerHeight + rows.length * rowHeight

    const draw = () => {
      const width = Math.max(1180, container.clientWidth)
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      const context = canvas.getContext('2d')
      if (!context) return
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)
      context.fillStyle = '#242e32'
      context.fillRect(0, 0, width, height)

      const cellWidth = (width - labelWidth) / slots.length
      context.font = '600 10px IBM Plex Sans Thai, sans-serif'
      context.textBaseline = 'middle'
      dates.forEach((date, day) => {
        const x = labelWidth + day * 91 * cellWidth
        context.fillStyle = '#9ba8a4'
        context.fillText(new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`)), x + 5, headerHeight / 2)
        context.strokeStyle = '#5c696d'
        context.beginPath()
        context.moveTo(x, 0)
        context.lineTo(x, height)
        context.stroke()
      })

      rows.forEach((row, rowIndex) => {
        const y = headerHeight + rowIndex * rowHeight
        context.fillStyle = rowIndex % 2 ? '#273136' : '#2a3438'
        context.fillRect(0, y, width, rowHeight)
        context.fillStyle = '#dce4e1'
        context.fillText(`CAM-${row.cameraId}`, 10, y + rowHeight / 2)
        row.statuses.forEach((status, slot) => {
          const x = labelWidth + slot * cellWidth
          context.fillStyle = COLORS[status]
          context.fillRect(x + .25, y + 3, Math.max(.75, cellWidth - .5), rowHeight - 6)
        })
      })
    }

    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(container)
    return () => observer.disconnect()
  }, [dates, rows, slots.length])

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const labelWidth = 112
    const headerHeight = 30
    const rowHeight = 19
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (x < labelWidth || y < headerHeight) {
      setHover(null)
      return
    }
    const rowIndex = Math.floor((y - headerHeight) / rowHeight)
    const slotIndex = Math.floor((x - labelWidth) / ((rect.width - labelWidth) / slots.length))
    const row = rows[rowIndex]
    const slot = slots[slotIndex]
    if (!row || !slot) {
      setHover(null)
      return
    }
    setHover({ x: Math.min(rect.width - 230, x + 12), y: y + 10, cameraId: row.cameraId, location: row.location, slot, status: row.statuses[slotIndex] })
  }

  return <div className="health-timeline-shell">
    <div className="health-timeline-legend"><span><i className="ok"></i>Usable</span><span><i className="frozen"></i>Frozen</span><span><i className="missing"></i>Missing</span><span><i className="blank"></i>Blank</span><span><i className="other"></i>Other quality issue</span><b>Worst health score first · 10-minute slots</b></div>
    <div className="health-timeline-scroll" ref={containerRef} onScroll={() => setHover(null)}>
      <canvas ref={canvasRef} onPointerMove={handlePointerMove} onPointerLeave={() => setHover(null)} aria-label="Camera health timeline sorted from lowest health score to highest" />
      {hover && <div className="health-timeline-tooltip" style={{ left: hover.x, top: hover.y }}><strong>CAM-{hover.cameraId}</strong><span>{hover.location}</span><b>{hover.slot.date} · {String(hover.slot.hour).padStart(2, '0')}:{String(hover.slot.minute).padStart(2, '0')}</b><em><i style={{ background: COLORS[hover.status] }}></i>{LABELS[hover.status]}</em></div>}
    </div>
  </div>
}
