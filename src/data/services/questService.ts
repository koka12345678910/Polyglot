/**
 * Ежедневные квесты. Экземпляры создаются при открытии приложения (без фоновых таймеров),
 * прогресс выводится из журнала повторений и попыток за локальный день,
 * награда (30 XP) — идемпотентно по ключу `quest:<templateId>:<periodKey>`.
 */
import { DAILY_QUESTS, planDailyQuests, questProgress, questTemplate, type DayActivity } from '@/domain/rpg/quests'
import { defaultCtx, localDateFor, type Ctx } from '../ctx'
import type { Profile, QuestRecord } from '../types'
import { todayCounts } from './cardService'
import { awardXp } from './xpService'

export function questId(profileId: string, templateId: string, periodKey: string) {
  return `${profileId}|${templateId}|${periodKey}`
}

/** Активность за локальный день — из событий, а не из кликов UI. */
export async function dayActivity(profileId: string, localDate: string, ctx: Ctx = defaultCtx()): Promise<DayActivity> {
  const logs = await ctx.db.reviewLogs
    .where('localDate')
    .equals(localDate)
    .filter((l) => l.profileId === profileId && l.undoneAt === null)
    .toArray()
  const reviews = new Set(logs.filter((l) => !l.wasNew).map((l) => l.cardId)).size
  const newCards = new Set(logs.filter((l) => l.wasNew).map((l) => l.cardId)).size
  const correctExercises = await ctx.db.attempts
    .where('localDate')
    .equals(localDate)
    .filter((a) => a.profileId === profileId && a.outcome === 'correct' && a.hintsUsed === 0 && a.countedForMastery)
    .count()
  return { reviews, newCards, correctExercises }
}

/** Создаёт квесты дня (один раз) и пересчитывает прогресс; выдаёт награды за выполненные. */
export async function refreshTodayQuests(profile: Profile, ctx: Ctx = defaultCtx()): Promise<QuestRecord[]> {
  const { db, clock } = ctx
  const now = clock.now()
  const periodKey = localDateFor(profile, now)

  let quests = await db.quests.where('[profileId+periodKey]').equals([profile.id, periodKey]).toArray()
  if (quests.length === 0) {
    const counts = await todayCounts(profile, null, ctx)
    const backlog = counts.due > profile.dailyReviewLimit
    const newAllowed = backlog ? 0 : Math.max(0, Math.min(profile.dailyNewLimit, counts.newAvailable + counts.newDoneToday))
    const hasExercises = (await db.exercises.limit(1).count()) > 0
    const planned = planDailyQuests(profile.sessionMode, { due: counts.due + counts.reviewsDoneToday, newAllowed, hasExercises })
    const fresh: QuestRecord[] = planned.map((q) => ({
      id: questId(profile.id, q.templateId, periodKey),
      profileId: profile.id,
      templateId: q.templateId,
      periodKey,
      target: q.target,
      progress: 0,
      completedAt: null,
      rewardedAt: null,
    }))
    // Идемпотентно: детерминированные ID, существующие записи не перезаписываются.
    await db.transaction('rw', db.quests, async () => {
      for (const q of fresh) if (!(await db.quests.get(q.id))) await db.quests.add(q)
    })
    quests = await db.quests.where('[profileId+periodKey]').equals([profile.id, periodKey]).toArray()
  }

  const activity = await dayActivity(profile.id, periodKey, ctx)
  return db.transaction('rw', db.quests, db.xpEvents, async () => {
    const out: QuestRecord[] = []
    for (const q of quests) {
      const t = questTemplate(q.templateId)
      if (!t) continue
      const progress = Math.min(q.target, questProgress(t.metric, activity))
      const next: QuestRecord = { ...q, progress }
      if (progress >= q.target && !q.completedAt) next.completedAt = now.toISOString()
      if (next.completedAt && !q.rewardedAt) {
        await awardXp(db, { profileId: profile.id, key: `quest:${q.templateId}:${periodKey}`, reason: 'quest', at: now, localDate: periodKey })
        next.rewardedAt = now.toISOString()
      }
      if (next.progress !== q.progress || next.completedAt !== q.completedAt || next.rewardedAt !== q.rewardedAt) await db.quests.put(next)
      out.push(next)
    }
    const order = DAILY_QUESTS.map((d) => d.id)
    return out.sort((a, b) => order.indexOf(a.templateId) - order.indexOf(b.templateId))
  })
}
