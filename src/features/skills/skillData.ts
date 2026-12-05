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
export async function loadSkillTree(profileId: string, languageId: string): Promise<{ categories: CategoryView[]; orphans: CategoryView['leaves'] }> {
  const db = getDb()
  const packs = new Map((await db.packs.toArray()).map((p) => [p.id, p]))
  const skills = (await db.skills.toArray()).filter((s) => !s.retired && packs.get(s.packId)?.languageId === languageId)
  const progress = new Map((await db.skillProgress.where('profileId').equals(profileId).toArray()).map((p) => [p.skillId, p]))
  const lang = await db.languages.get(languageId)
  const order = lang?.orderedLevels ?? []
  const cats = skills.filter((s) => s.kind === 'category').sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))
  const byParent = new Map<string, SkillRecord[]>()
  for (const s of skills) if (s.kind !== 'category' && s.parentId) byParent.set(s.parentId, [...(byParent.get(s.parentId) ?? []), s])
  const categories = cats.map((c) => {
    const leaves = (byParent.get(c.id) ?? []).map((skill) => ({ skill, progress: progress.get(skill.id) }))
    return {
      category: c,
      leaves,
      // Среднее по обязательным листьям, включая неизученные (0)
      average: categoryAverage(leaves.map((l) => l.progress?.masteryScore)),
      mastered: leaves.filter((l) => (l.progress?.masteryLevel ?? 0) >= 8).length,
    }
  })
  const catIds = new Set(cats.map((c) => c.id))
  const orphans = skills.filter((s) => s.kind !== 'category' && (!s.parentId || !catIds.has(s.parentId))).map((skill) => ({ skill, progress: progress.get(skill.id) }))
  return { categories, orphans }
}
