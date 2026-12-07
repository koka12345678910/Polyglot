/**
 * Граф зависимостей навыков (DAG): prerequisites слева, зависимые навыки справа.
 * Перемещение — перетаскиванием, масштаб — колесом, щипком или кнопками.
 * Узлы — обычные ссылки (Tab/Enter); при фокусе узел прокручивается в видимую область.
 * Мобильная и доступная альтернатива — список навыков на той же странице.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { layoutDag } from '@/domain/mastery/layout'
import type { SkillRecord } from '@/data/db'
import type { SkillProgress } from '@/data/types'
import { Button } from '@/shared/ui/kit'

const NODE_W = 172
const NODE_H = 52
const GAP_X = 56
const GAP_Y = 16
const PAD = 16
const MIN_SCALE = 0.3
const MAX_SCALE = 2.5
const DRAG_THRESHOLD = 5

export interface GraphSkill {
  skill: SkillRecord
  progress: SkillProgress | undefined
}

interface View {
  scale: number
  tx: number
  ty: number
}

const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
const short = (t: string, n = 22) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

function zoomAt(v: View, k: number, px: number, py: number): View {
  const scale = clampScale(v.scale * k)
  const r = scale / v.scale
  return { scale, tx: px - (px - v.tx) * r, ty: py - (py - v.ty) * r }
}

export function SkillGraph({ items }: { items: readonly GraphSkill[] }) {
  const layout = useMemo(() => {
    const ids = new Set(items.map((i) => i.skill.id))
    const l = layoutDag(
      items.map((i) => ({ id: i.skill.id, prerequisiteIds: i.skill.prerequisiteIds.filter((p) => ids.has(p)) })),
      (a, b) => a.localeCompare(b),
    )
    const pos = new Map(l.nodes.map((n) => [n.id, { x: PAD + n.layer * (NODE_W + GAP_X), y: PAD + n.index * (NODE_H + GAP_Y) }]))
    return {
      ...l,
      pos,
      width: PAD * 2 + Math.max(1, l.layers) * (NODE_W + GAP_X) - GAP_X,
      height: PAD * 2 + Math.max(1, l.maxPerLayer) * (NODE_H + GAP_Y) - GAP_Y,
    }
  }, [items])

  const [view, setView] = useState<View>({ scale: 1, tx: 0, ty: 0 })
  const svgRef = useRef<SVGSVGElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef({ moved: false, travel: 0, pinchDist: 0 })

  // Колесо: нужен non-passive обработчик, чтобы не прокручивать страницу.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = svg.getBoundingClientRect()
      setView((v) => zoomAt(v, Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  const local = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (pointers.current.size === 0) gesture.current = { moved: false, travel: 0, pinchDist: 0 }
    pointers.current.set(e.pointerId, local(e))
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      gesture.current.pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
    }
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const p = local(e)
    pointers.current.set(e.pointerId, p)
    if (pointers.current.size === 1) {
      const dx = p.x - prev.x
      const dy = p.y - prev.y
      gesture.current.travel += Math.abs(dx) + Math.abs(dy)
      if (!gesture.current.moved && gesture.current.travel > DRAG_THRESHOLD) {
        gesture.current.moved = true
        // Захват только после начала перетаскивания — иначе клик по узлу не дойдёт до ссылки.
        svgRef.current?.setPointerCapture(e.pointerId)
      }
      if (gesture.current.moved) setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }))
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      const prevDist = gesture.current.pinchDist
      gesture.current.moved = true
      gesture.current.pinchDist = dist
      if (prevDist > 0) setView((v) => zoomAt(v, dist / prevDist, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2))
    }
  }

  const onPointerEnd = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
    gesture.current.pinchDist = 0
  }

  const zoomCenter = (k: number) => {
    const svg = svgRef.current
    if (!svg) return
    setView((v) => zoomAt(v, k, svg.clientWidth / 2, svg.clientHeight / 2))
  }

  const fit = () => {
    const svg = svgRef.current
    if (!svg) return
    const scale = clampScale(Math.min(1, svg.clientWidth / layout.width, svg.clientHeight / layout.height))
    setView({ scale, tx: (svg.clientWidth - layout.width * scale) / 2, ty: 0 })
  }

  /** Узел, получивший фокус с клавиатуры, сдвигается в видимую область. */
  const reveal = (id: string) => {
    const svg = svgRef.current
    const p = layout.pos.get(id)
    if (!svg || !p) return
    setView((v) => {
      const left = v.tx + p.x * v.scale
      const top = v.ty + p.y * v.scale
      const w = NODE_W * v.scale
      const h = NODE_H * v.scale
      let { tx, ty } = v
      if (left < 0) tx -= left - PAD
      else if (left + w > svg.clientWidth) tx -= left + w - svg.clientWidth + PAD
      if (top < 0) ty -= top - PAD
      else if (top + h > svg.clientHeight) ty -= top + h - svg.clientHeight + PAD
      return { ...v, tx, ty }
    })
  }

  const byId = new Map(items.map((i) => [i.skill.id, i]))

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => zoomCenter(1.25)} aria-label="Приблизить">
          +
        </Button>
        <Button onClick={() => zoomCenter(0.8)} aria-label="Отдалить">
          −
        </Button>
        <Button onClick={fit}>Вписать</Button>
        <Button onClick={() => setView({ scale: 1, tx: 0, ty: 0 })}>Сброс</Button>
        <span className="text-xs text-muted">{Math.round(view.scale * 100)}%</span>
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <svg
          ref={svgRef}
          role="group"
          aria-label="Граф зависимостей навыков. Перетаскивайте для перемещения, колесо или щипок — масштаб."
          className="block h-[60dvh] min-h-80 w-full cursor-grab touch-none select-none active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={(e) => {
            // После перетаскивания отпускание не должно открывать узел.
            if (gesture.current.moved) {
              e.preventDefault()
              e.stopPropagation()
              gesture.current.moved = false
            }
          }}
        >
          <defs>
            <marker id="skill-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L8,4 L0,8 z" fill="var(--c-muted)" />
            </marker>
          </defs>
          <g transform={`translate(${view.tx} ${view.ty}) scale(${view.scale})`}>
            {layout.edges.map((e) => {
              const a = layout.pos.get(e.from)!
              const b = layout.pos.get(e.to)!
              const x1 = a.x + NODE_W
              const y1 = a.y + NODE_H / 2
              const x2 = b.x - 2
              const y2 = b.y + NODE_H / 2
              const mx = (x1 + x2) / 2
              return (
                <path
                  key={`${e.from}->${e.to}`}
                  d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                  fill="none"
                  stroke="var(--c-muted)"
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                  markerEnd="url(#skill-arrow)"
                />
              )
            })}
            {layout.nodes.map((n) => {
              const item = byId.get(n.id)!
              const p = layout.pos.get(n.id)!
              const level = item.progress?.masteryLevel ?? null
              const tone = level === null ? 'none' : level >= 8 ? 'ok' : 'gold'
              const fill = tone === 'ok' ? 'var(--c-ok-soft)' : tone === 'gold' ? 'var(--c-gold-soft)' : 'var(--c-surface-2)'
              const stroke = tone === 'ok' ? 'var(--c-ok)' : tone === 'gold' ? 'var(--c-gold)' : 'var(--c-border)'
              const status = level === null ? 'не начат' : `ур. ${level}`
              return (
                <a
                  key={n.id}
                  href={`#/skills/${encodeURIComponent(n.id)}`}
                  aria-label={`${item.skill.title}, ${status}`}
                  className="skill-node"
                  onFocus={() => reveal(n.id)}
                >
                  <title>{`${item.skill.title} — ${status}`}</title>
                  <rect x={p.x} y={p.y} width={NODE_W} height={NODE_H} rx="10" fill={fill} stroke={stroke} strokeWidth="1.5" />
                  <text x={p.x + 10} y={p.y + 21} fontSize="13" fill="var(--c-text)" fontWeight="600">
                    {short(item.skill.title)}
                  </text>
                  <text x={p.x + 10} y={p.y + 40} fontSize="11" fill="var(--c-muted)">
                    {item.skill.level} · {status}
                  </text>
                  {level !== null && (
                    <rect x={p.x + 10} y={p.y + NODE_H - 6} width={((NODE_W - 20) * (item.progress?.masteryScore ?? 0)) / 100} height="3" rx="1.5" fill={stroke} />
                  )}
                </a>
              )
            })}
          </g>
        </svg>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>Стрелка: «сначала» → «затем»</span>
        <span>
          <span aria-hidden="true" className="mr-1 inline-block h-3 w-3 rounded-sm border border-line bg-surface-2 align-middle" />
          не начат
        </span>
        <span>
          <span aria-hidden="true" className="mr-1 inline-block h-3 w-3 rounded-sm border border-gold bg-gold-soft align-middle" />
          в процессе
        </span>
        <span>
          <span aria-hidden="true" className="mr-1 inline-block h-3 w-3 rounded-sm border border-ok bg-ok-soft align-middle" />
          освоен (ур. 8+)
        </span>
      </p>
    </div>
  )
}
