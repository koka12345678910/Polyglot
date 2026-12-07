/**
 * Кампания: главы и их этапы. Статус этапов выводится из событий
 * (завершённые уроки, попытки, карточки, результаты испытаний).
 * Награда за главу — 100 XP один раз (`chapter:<topicId>:first`).
 */
import { chapterComplete, chapterStages, type StageView } from '@/domain/learning/campaign'
import { isUnlocked } from '@/domain/mastery/dag'
import { defaultCtx, localDateFor, type Ctx } from '../ctx'
import type { ExamRecord, LessonRecord, TopicRecord } from '../db'
import type { Profile } from '../types'
import { bossPassed, diagnosticPassedSkillIds } from './examService'
import { activeTopics, completedLessonIds } from './planService'
import { awardXp } from './xpService'

export const PRACTICE_TARGET = 5

export interface ChapterView {
  topic: TopicRecord
  lessons: LessonRecord[]
  completedLessonIds: Set<string>
  stages: StageView[]
  complete: boolean
  bossExam: ExamRecord | null
  bossBestPercent: number | null
  practiceExerciseIds: string[]
  practiceCorrect: number
  practiceTarget: number
  cards: { total: number; due: number }
}

/** Задания этапа «Применение»: явные задания главы или задания её уроков. */
export function practiceIdsFor(topic: TopicRecord, lessons: readonly LessonRecord[]): string[] {
  if (topic.exerciseIds.length) return [...topic.exerciseIds]
  return [...new Set(lessons.flatMap((l) => l.sections.flatMap((s) => (s.kind === 'practice' ? s.exerciseIds : []))))]
}

export async function loadChapter(profile: Profile, topicId: string, ctx: Ctx = defaultCtx()): Promise<ChapterView | null> {
  const { db, clock } = ctx
  const topic = await db.topics.get(topicId)
  if (!topic || topic.retired) return null
  const lessons = (await db.lessons.bulkGet(topic.lessonIds)).filter((l): l is LessonRecord => !!l && !l.retired)
  const completed = await completedLessonIds(profile.id, ctx)

  const practiceExerciseIds = practiceIdsFor(topic, lessons)
  const practiceSet = new Set(practiceExerciseIds)
  // Применение: разные задания главы, решённые самостоятельно вне уроков (практика или испытание).
  const practiceCorrect = new Set(
    (
      await db.attempts
        .where('profileId')
        .equals(profile.id)
        .filter((a) => a.lessonId === null && practiceSet.has(a.exerciseId) && a.outcome === 'correct' && a.hintsUsed === 0)
        .toArray()
    ).map((a) => a.exerciseId),
  ).size
  const practiceTarget = Math.min(PRACTICE_TARGET, practiceExerciseIds.length)

  const sources = new Set([...topic.wordIds, ...topic.kanjiIds])
  const nowIso = clock.now().toISOString()
  const cards = await db.cards.where('profileId').equals(profile.id).filter((c) => !!c.sourceId && sources.has(c.sourceId) && c.suspended === 0).toArray()
  const due = cards.filter((c) => c.isNew === 0 && c.dueAt <= nowIso).length
  const reviewed = cards.filter((c) => c.isNew === 0).length

  const bossExam = topic.bossExamId ? ((await db.exams.get(topic.bossExamId)) ?? null) : null
  const usableBoss = bossExam && !bossExam.retired ? bossExam : null
  const passed = usableBoss ? await bossPassed(profile.id, usableBoss.id, ctx) : false
  const bossResults = usableBoss
    ? await db.examResults
        .where('[profileId+examId]')
        .equals([profile.id, usableBoss.id])
        .filter((r) => r.percent !== null)
        .toArray()
    : []
  const bossBestPercent = bossResults.length ? Math.max(...bossResults.map((r) => r.percent!)) : null

  const input = {
    lessons,
    completedLessonIds: completed,
    hasPracticeItems: practiceExerciseIds.length > 0,
    practiceCorrect,
    practiceTarget,
    chapterCards: cards.length,
    chapterCardsDue: due,
    chapterCardsReviewed: reviewed,
    bossExamId: usableBoss?.id ?? null,
    bossPassed: passed,
  }
  return {
    topic,
    lessons,
    completedLessonIds: completed,
    stages: chapterStages(input),
    complete: chapterComplete(input),
    bossExam: usableBoss,
    bossBestPercent,
    practiceExerciseIds,
    practiceCorrect,
    practiceTarget,
    cards: { total: cards.length, due },
  }
}

/** Начислить награду за главу, если она завершена. Идемпотентно. Возвращает начисленный XP. */
export async function awardChapterIfComplete(profile: Profile, topicId: string, ctx: Ctx = defaultCtx()): Promise<number> {
  const view = await loadChapter(profile, topicId, ctx)
  if (!view?.complete) return 0
  const now = ctx.clock.now()
  const ev = await ctx.db.transaction('rw', ctx.db.xpEvents, () =>
    awardXp(ctx.db, { profileId: profile.id, key: `chapter:${topicId}:first`, reason: 'chapter', at: now, localDate: localDateFor(profile, now) }),
  )
  return ev?.amount ?? 0
}

/** Главы, в которые входит урок (для награды после завершения урока). */
export async function topicsWithLesson(lessonId: string, ctx: Ctx = defaultCtx()): Promise<TopicRecord[]> {
  return (await ctx.db.topics.toArray()).filter((t) => !t.retired && t.lessonIds.includes(lessonId))
}

export async function topicsWithBoss(examId: string, ctx: Ctx = defaultCtx()): Promise<TopicRecord[]> {
  return (await ctx.db.topics.toArray()).filter((t) => !t.retired && t.bossExamId === examId)
}

export interface ChapterSummary {
  topic: TopicRecord
  complete: boolean
  lessonsDone: number
  lessonsTotal: number
  hasBoss: boolean
  bossPassed: boolean
}

export async function listChapters(profile: Profile, ctx: Ctx = defaultCtx()): Promise<ChapterSummary[]> {
  const topics = await activeTopics(profile, ctx)
  const done = await completedLessonIds(profile.id, ctx)
  const out: ChapterSummary[] = []
  for (const t of topics) {
    const passed = t.bossExamId ? await bossPassed(profile.id, t.bossExamId, ctx) : false
    const lessons = t.lessonIds
    const lessonsDone = lessons.filter((l) => done.has(l)).length
    out.push({
      topic: t,
      lessonsDone,
      lessonsTotal: lessons.length,
      hasBoss: !!t.bossExamId,
      bossPassed: passed,
      complete: chapterComplete({ lessons: lessons.map((id) => ({ id, kind: '' })), completedLessonIds: done, bossExamId: t.bossExamId ?? null, bossPassed: passed }),
    })
  }
  return out
}

/**
 * Доступность рекомендованных уроков: все prerequisites (вне самого урока) с mastery ≥ 3
 * или засчитаны диагностикой. Блокировка мягкая — урок всё равно можно открыть.
 */
export async function lessonUnlocks(profileId: string, lessons: readonly LessonRecord[], ctx: Ctx = defaultCtx()): Promise<Map<string, boolean>> {
  const { db } = ctx
  const progress = new Map((await db.skillProgress.where('profileId').equals(profileId).toArray()).map((p) => [p.skillId, p.masteryLevel]))
  const diag = await diagnosticPassedSkillIds(profileId, ctx)
  const skills = new Map((await db.skills.toArray()).map((s) => [s.id, s]))
  const out = new Map<string, boolean>()
  for (const l of lessons) {
    const prereqs = [...new Set(l.skillIds.flatMap((sid) => skills.get(sid)?.prerequisiteIds ?? []))].filter((p) => !l.skillIds.includes(p))
    out.set(l.id, isUnlocked({ id: l.id, prerequisiteIds: prereqs }, (sid) => progress.get(sid) ?? 0, (sid) => diag.has(sid)))
  }
  return out
}
