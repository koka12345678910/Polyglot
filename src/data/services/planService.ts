/**
 * Дневной план создаётся при открытии приложения (без фоновых таймеров iOS)
 * и устойчив к перезапуску: одна запись на [profileId+localDate].
 */
import { buildDailyPlan } from '@/domain/learning/plan'
import { defaultCtx, localDateFor, type Ctx } from '../ctx'
import type { TopicRecord } from '../db'
import type { DailyPlanRecord, Profile } from '../types'
import { todayCounts } from './cardService'
import { bossPassed } from './examService'
import { progressKey } from './learningService'

export async function activeTopics(profile: Profile, ctx: Ctx = defaultCtx()): Promise<TopicRecord[]> {
  const lang = await ctx.db.languages.get(profile.activeLanguageId)
  const order = lang?.orderedLevels ?? []
  const topics = await ctx.db.topics.filter((t) => !t.retired).toArray()
  const packs = new Map((await ctx.db.packs.toArray()).map((p) => [p.id, p]))
  return topics
    .filter((t) => packs.get(t.packId)?.languageId === profile.activeLanguageId)
    .sort((a, b) => {
      const la = order.indexOf(a.level)
      const lb = order.indexOf(b.level)
      return la !== lb ? la - lb : a.order - b.order
    })
}

export async function completedLessonIds(profileId: string, ctx: Ctx = defaultCtx()): Promise<Set<string>> {
  const recs = await ctx.db.lessonProgress.where('profileId').equals(profileId).toArray()
  return new Set(recs.filter((r) => r.completions > 0).map((r) => r.lessonId))
}

/** Текущая глава: выбранная пользователем, иначе первая незавершённая. */
export async function currentTopic(profile: Profile, ctx: Ctx = defaultCtx()): Promise<TopicRecord | null> {
  const topics = await activeTopics(profile, ctx)
  if (profile.currentTopicId) {
    const t = topics.find((x) => x.id === profile.currentTopicId)
    if (t) return t
  }
  const done = await completedLessonIds(profile.id, ctx)
  // Первая незавершённая глава: не все уроки пройдены или испытание главы не сдано.
  for (const t of topics) {
    if (t.lessonIds.some((id) => !done.has(id))) return t
    if (t.bossExamId && !(await bossPassed(profile.id, t.bossExamId, ctx))) return t
  }
  return topics[topics.length - 1] ?? null
}

export async function nextLessonIds(profile: Profile, topic: TopicRecord | null, ctx: Ctx = defaultCtx()): Promise<string[]> {
  if (!topic) return []
  const done = await completedLessonIds(profile.id, ctx)
  const lessons = await ctx.db.lessons.bulkGet(topic.lessonIds)
  return lessons.filter((l) => l && !l.retired && !done.has(l.id)).map((l) => l!.id)
}

export async function getOrCreateTodayPlan(profile: Profile, ctx: Ctx = defaultCtx()): Promise<DailyPlanRecord> {
  const { db, clock } = ctx
  const now = clock.now()
  const localDate = localDateFor(profile, now)
  const key = progressKey(profile.id, localDate)
  const existing = await db.dailyPlans.get(key)
  if (existing && existing.mode === profile.sessionMode) return existing

  const counts = await todayCounts(profile, null, ctx)
  const topic = await currentTopic(profile, ctx)
  const lessons = await nextLessonIds(profile, topic, ctx)
  const { tasks } = buildDailyPlan({
    mode: profile.sessionMode,
    dueCount: counts.due + counts.reviewsDoneToday,
    newAvailable: counts.newAvailable + counts.newDoneToday,
    dailyNewLimit: profile.dailyNewLimit,
    dailyReviewLimit: profile.dailyReviewLimit,
    newIntroducedToday: 0,
    nextLessonIds: lessons,
  })
  const plan: DailyPlanRecord = {
    key,
    profileId: profile.id,
    localDate,
    mode: profile.sessionMode,
    topicId: topic?.id ?? null,
    tasks,
    createdAt: existing?.createdAt ?? now.toISOString(),
    baseline: { reviewsDone: 0, newDone: 0 },
  }
  // put по ключу [profile|date]: повторное открытие/смена режима не плодит планы.
  await db.dailyPlans.put(plan)
  return plan
}
