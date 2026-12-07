/**
 * Послойная раскладка DAG для визуализации дерева навыков:
 * слой = длина самого длинного пути от корней (prerequisites всегда левее),
 * порядок внутри слоя — по барицентру предпосылок (меньше пересечений).
 */
import type { DagNode } from './dag'

export interface LayoutNode {
  id: string
  layer: number
  index: number
}

export interface DagLayout {
  nodes: LayoutNode[]
  layers: number
  maxPerLayer: number
  edges: { from: string; to: string }[]
}

/** Предполагает ацикличный граф (пакеты с циклами не устанавливаются). */
export function layoutDag(nodes: readonly DagNode[], order: (a: string, b: string) => number = (a, b) => a.localeCompare(b)): DagLayout {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const depth = new Map<string, number>()
  const visiting = new Set<string>()
  const depthOf = (id: string): number => {
    const known = depth.get(id)
    if (known !== undefined) return known
    if (visiting.has(id)) return 0 // защита от цикла: не зацикливаемся
    visiting.add(id)
    const prereqs = (byId.get(id)?.prerequisiteIds ?? []).filter((p) => byId.has(p))
    const d = prereqs.length ? 1 + Math.max(...prereqs.map(depthOf)) : 0
    visiting.delete(id)
    depth.set(id, d)
    return d
  }
  for (const n of nodes) depthOf(n.id)

  const layerCount = nodes.length ? Math.max(...depth.values()) + 1 : 0
  const layers: string[][] = Array.from({ length: layerCount }, () => [])
  for (const n of nodes) layers[depth.get(n.id)!]!.push(n.id)

  const pos = new Map<string, number>()
  layers.forEach((ids, li) => {
    if (li === 0) ids.sort(order)
    else {
      const bary = (id: string) => {
        const ps = (byId.get(id)?.prerequisiteIds ?? []).map((p) => pos.get(p)).filter((x): x is number => x !== undefined)
        return ps.length ? ps.reduce((s, x) => s + x, 0) / ps.length : Infinity
      }
      ids.sort((a, b) => bary(a) - bary(b) || order(a, b))
    }
    ids.forEach((id, i) => pos.set(id, i))
  })

  const edges = nodes.flatMap((n) => n.prerequisiteIds.filter((p) => byId.has(p)).map((p) => ({ from: p, to: n.id })))
  return {
    nodes: nodes.map((n) => ({ id: n.id, layer: depth.get(n.id)!, index: pos.get(n.id)! })),
    layers: layerCount,
    maxPerLayer: Math.max(0, ...layers.map((l) => l.length)),
    edges,
  }
}
