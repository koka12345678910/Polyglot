import { getDb, type SkillRecord } from '@/data/db'
import { categoryAverage } from '@/domain/mastery/mastery'
import type { SkillProgress } from '@/data/types'

export interface CategoryView {
  category: SkillRecord
  leaves: { skill: SkillRecord; progress: SkillProgress | undefined }[]
  average: number
  mastered: number
}

/** Дерево отображения (родитель → листья) отдельно от prerequisites. */
export async function loadSkillTree(profileId: string, languageId: string): Promise<{ categories: CategoryView[] }> {
  const db = getDb()
  const packs = new Map((await db.packs.toArray()).map((p) => [p.id, p]))
  const skills = (await db.skills.toArray()).filter((s) => !s.retired && packs.get(s.packId)?.languageId === languageId)
  const progress = new Map((await db.skillProgress.where('profileId').equals(profileId).toArray()).map((p) => [p.skillId, p]))
  const lang = await db.languages.get(languageId)
  const order = lang?.orderedLevels ?? []
  const cats = skills.filter((s) => s.kind === 'category').sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))
  const byParent = new Map<string, SkillRecord[]>()
  for (const s of skills) if (s.kind !== 'category' && s.parentId) byParent.set(s.parentId, [...(byParent.get(s.parentId) ?? []), s])
  const view = (category: SkillRecord, skillsOf: SkillRecord[]): CategoryView => {
    const leaves = skillsOf.map((skill) => ({ skill, progress: progress.get(skill.id) }))
    return {
      category,
      leaves,
      // Среднее по обязательным листьям, включая неизученные (0)
      average: categoryAverage(leaves.map((l) => l.progress?.masteryScore)),
      mastered: leaves.filter((l) => (l.progress?.masteryLevel ?? 0) >= 8).length,
    }
  }
  const categories = cats.map((c) => view(c, byParent.get(c.id) ?? []))
  const catIds = new Set(cats.map((c) => c.id))
  // Навыки без узла-категории (например, из своего пакета) группируются по подписи категории и уровню
  const groups = new Map<string, SkillRecord[]>()
  for (const s of skills) {
    if (s.kind === 'category' || (s.parentId && catIds.has(s.parentId))) continue
    const key = `${s.category} ${s.level}`.trim()
    groups.set(key, [...(groups.get(key) ?? []), s])
  }
  const virtual = [...groups.entries()]
    .sort(([, a], [, b]) => order.indexOf(a[0]!.level) - order.indexOf(b[0]!.level))
    .map(([title, list]) => view({ ...list[0]!, id: `group:${title}`, kind: 'category', title, parentId: undefined }, list))
  return { categories: [...categories, ...virtual] }
}
