/** Граф зависимостей навыков (DAG): проверка циклов и доступности. */

export interface DagNode {
  id: string
  prerequisiteIds: readonly string[]
}

/** Возвращает найденные циклы (каждый — путь id), пусто если граф ацикличен. */
export function findCycles(nodes: readonly DagNode[]): string[][] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const state = new Map<string, 0 | 1 | 2>() // 0/undefined — не посещён, 1 — в стеке, 2 — готов
  const cycles: string[][] = []
  const stack: string[] = []

  const visit = (id: string) => {
    state.set(id, 1)
    stack.push(id)
    for (const dep of byId.get(id)?.prerequisiteIds ?? []) {
      if (!byId.has(dep)) continue // битые ссылки проверяются отдельно
      const s = state.get(dep)
      if (s === 1) {
        const from = stack.indexOf(dep)
        cycles.push([...stack.slice(from), dep])
      } else if (s !== 2) {
        visit(dep)
      }
    }
    stack.pop()
    state.set(id, 2)
  }

  for (const n of nodes) if (!state.get(n.id)) visit(n.id)
  return cycles
}

/** Топологический порядок (prerequisites раньше). Предполагает отсутствие циклов. */
export function topoOrder(nodes: readonly DagNode[]): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const seen = new Set<string>()
  const out: string[] = []
  const visit = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    for (const dep of byId.get(id)?.prerequisiteIds ?? []) if (byId.has(dep)) visit(dep)
    out.push(id)
  }
  for (const n of nodes) visit(n.id)
  return out
}

export const UNLOCK_LEVEL = 3

/**
 * Рекомендованный урок доступен, если все обязательные prerequisites имеют masteryLevel ≥ 3
 * либо засчитаны диагностикой. Справочник и ручная практика не блокируются никогда.
 */
export function isUnlocked(
  node: DagNode,
  levelOf: (skillId: string) => number,
  diagnosticPassed: (skillId: string) => boolean = () => false,
): boolean {
  return node.prerequisiteIds.every((id) => levelOf(id) >= UNLOCK_LEVEL || diagnosticPassed(id))
}
