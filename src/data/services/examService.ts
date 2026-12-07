/**
 * Экзамены: диагностика, испытание главы (boss), пробный экзамен уровня.
 * Сдача хранится в examResults и продолжается после закрытия приложения.
 * Ответ на задание = обычная попытка (attempt, mastery, журнал ошибок) +
 * отметка в результате экзамена — одной транзакцией. ID попытки детерминирован,
 * поэтому повторная отправка не создаёт второй результат (T03).
 */
import type { Exercise } from '@/content/schema'
import {
  computeReadiness,
  diagnosticPassedSkills,
  scoreExam,
  shouldStopSection,
  type Readiness,
} from '@/domain/exams/exam'
import { grade, type GradeResult, type UserAnswer } from '@/domain/learning/grading'
import { uuid } from '@/shared/lib/hash'
import { defaultCtx, describeStorageError, localDateFor, StorageError, type Ctx } from '../ctx'
import type { ExamRecord } from '../db'
import type { ExamItemRecord, ExamResultRecord, Profile } from '../types'
import { submitAttempt } from './learningService'
import { awardXp } from './xpService'

/** Экзамены активного языка (без retired). */
export async function listExams(profile: Profile, ctx: Ctx = defaultCtx()): Promise<ExamRecord[]> {
  const packs = new Map((await ctx.db.packs.toArray()).map((p) => [p.id, p]))
  return (await ctx.db.exams.toArray()).filter((e) => !e.retired && packs.get(e.packId)?.languageId === profile.activeLanguageId)
}

export async function findDiagnostic(profile: Profile, ctx: Ctx = defaultCtx()): Promise<ExamRecord | null> {
  const lang = await ctx.db.languages.get(profile.activeLanguageId)
  const order = lang?.orderedLevels ?? []
  const list = (await listExams(profile, ctx)).filter((e) => e.kind === 'diagnostic')
  list.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))
  return list[0] ?? null
}

function buildItems(resultId: string, exam: ExamRecord, exercises: Map<string, Exercise>): ExamItemRecord[] {
  const items: ExamItemRecord[] = []
  for (const s of exam.sections) {
    for (const id of s.exerciseIds) {
      const ex = exercises.get(id)
      // Отсутствующие, выведенные из употребления и самооценочные задания в экзамен не попадают.
      if (!ex || (ex as { retired?: boolean }).retired || ex.type === 'speaking_self') continue
      items.push({ sectionId: s.id, exerciseId: id, skillIds: [...ex.skillIds], attemptId: `${resultId}:${items.length}`, outcome: null })
    }
  }
  return items
}

/** Незавершённая сдача продолжается; если время вышло — завершается автоматически. */
export async function startOrResumeExam(profile: Profile, examId: string, ctx: Ctx = defaultCtx()): Promise<ExamResultRecord> {
  const { db, clock } = ctx
  const now = clock.now()
  const open = await db.examResults
    .where('[profileId+examId]')
    .equals([profile.id, examId])
    .filter((r) => r.finishedAt === null)
    .first()
  if (open) {
    if (open.deadlineAt && Date.parse(open.deadlineAt) <= now.getTime()) return finishExam(profile, open.id, ctx, { timedOut: true })
    return open
  }
  const exam = await db.exams.get(examId)
  if (!exam || exam.retired) throw new Error('Экзамен не найден в установленных пакетах')
  const ids = exam.sections.flatMap((s) => s.exerciseIds)
  const exercises = new Map((await db.exercises.bulkGet(ids)).filter((e) => !!e).map((e) => [e!.id, e as Exercise]))
  const id = uuid()
  const items = buildItems(id, exam, exercises)
  if (items.length === 0) throw new Error('В экзамене нет доступных заданий')
  const rec: ExamResultRecord = {
    id,
    profileId: profile.id,
    examId,
    kind: exam.kind,
    level: exam.level,
    title: exam.title,
    startedAt: now.toISOString(),
    deadlineAt: exam.durationSec ? new Date(now.getTime() + exam.durationSec * 1000).toISOString() : null,
    finishedAt: null,
    cursor: 0,
    items,
    passPercent: exam.passPercent,
    sectionScores: {},
    percent: null,
    passed: null,
    diagnosticPassedSkillIds: [],
    timedOut: false,
  }
  try {
    await db.examResults.add(rec)
  } catch (e) {
    throw new StorageError(describeStorageError(e), e)
  }
  return rec
}

export interface ExamAnswerResult {
  result: ExamResultRecord
  grade: GradeResult | null
  /** Время вышло до ответа: ответ не засчитан, экзамен завершён. */
  timedOut: boolean
}

export async function submitExamAnswer(
  profile: Profile,
  resultId: string,
  index: number,
  answer: UserAnswer,
  durationMs: number,
  ctx: Ctx = defaultCtx(),
): Promise<ExamAnswerResult> {
  const { db, clock } = ctx
  const now = clock.now()
  const pre = await db.examResults.get(resultId)
  if (!pre || pre.profileId !== profile.id) throw new Error('Сдача экзамена не найдена')
  if (pre.finishedAt) throw new Error('Экзамен уже завершён')
  if (pre.deadlineAt && Date.parse(pre.deadlineAt) <= now.getTime()) {
    return { result: await finishExam(profile, resultId, ctx, { timedOut: true }), grade: null, timedOut: true }
  }
  try {
    return await db.transaction(
      'rw',
      [db.attempts, db.skillProgress, db.xpEvents, db.mistakes, db.skills, db.exercises, db.examResults],
      async (): Promise<ExamAnswerResult> => {
        const result = await db.examResults.get(resultId)
        const item = result?.items[index]
        if (!result || !item) throw new Error('Задание экзамена не найдено')
        const ex = (await db.exercises.get(item.exerciseId)) as Exercise | undefined
        if (!ex) throw new Error(`Задание ${item.exerciseId} не найдено`)
        // Повторная отправка: результат уже записан — возвращаем его, без второй награды.
        if (item.outcome !== null) {
          const prev = await db.attempts.get(item.attemptId)
          return { result, grade: prev ? grade(ex, prev.answer) : null, timedOut: false }
        }

        const r = await submitAttempt(
          { attemptId: item.attemptId, profile, exercise: ex, lessonId: null, sessionId: result.id, answer, hintsUsed: 0, durationMs },
          ctx,
        )
        const items = result.items.map((it) => ({ ...it }))
        items[index]!.outcome = r.grade.outcome === 'correct' ? 'correct' : 'incorrect'
        // Диагностика ступенчатая: после двух ошибок подряд оставшиеся задания раздела пропускаются.
        if (result.kind === 'diagnostic') {
          const section = items.filter((it) => it.sectionId === item.sectionId)
          if (shouldStopSection(section.map((it) => it.outcome))) {
            for (const it of items) if (it.sectionId === item.sectionId && it.outcome === null) it.outcome = 'skipped'
          }
        }
        const next = items.findIndex((it) => it.outcome === null)
        const updated: ExamResultRecord = { ...result, items, cursor: next === -1 ? items.length : next }
        await db.examResults.put(updated)
        return { result: updated, grade: r.grade, timedOut: false }
      },
    )
  } catch (e) {
    throw new StorageError(describeStorageError(e), e)
  }
}

/**
 * Завершить сдачу: неотвеченные — неверные, итог по разделам, награда за первое прохождение
 * испытания (250 XP, один раз), отметка диагностики. Идемпотентно.
 */
export async function finishExam(profile: Profile, resultId: string, ctx: Ctx = defaultCtx(), opts: { timedOut?: boolean } = {}): Promise<ExamResultRecord> {
  const { db, clock } = ctx
  const now = clock.now()
  const localDate = localDateFor(profile, now)
  try {
    return await db.transaction('rw', [db.examResults, db.xpEvents, db.profiles], async () => {
      const result = await db.examResults.get(resultId)
      if (!result || result.profileId !== profile.id) throw new Error('Сдача экзамена не найдена')
      if (result.finishedAt) return result
      const items = result.items.map((it) => ({ ...it, outcome: it.outcome ?? 'unanswered' }))
      const score = scoreExam(items, result.passPercent)
      const finished: ExamResultRecord = {
        ...result,
        items,
        cursor: items.length,
        finishedAt: now.toISOString(),
        sectionScores: score.sections,
        percent: score.percent,
        passed: score.passed,
        timedOut: !!opts.timedOut,
        diagnosticPassedSkillIds: result.kind === 'diagnostic' ? diagnosticPassedSkills(items) : [],
      }
      await db.examResults.put(finished)
      if (result.kind === 'boss' && score.passed) {
        await awardXp(db, { profileId: profile.id, key: `boss:${result.examId}:firstPass`, reason: 'boss_first', at: now, localDate })
      }
      if (result.kind === 'diagnostic') await db.profiles.update(profile.id, { diagnosticDone: true })
      return finished
    })
  } catch (e) {
    throw new StorageError(describeStorageError(e), e)
  }
}

export async function skipDiagnostic(profile: Profile, ctx: Ctx = defaultCtx()) {
  await ctx.db.profiles.update(profile.id, { diagnosticDone: true })
}

/** Навыки, засчитанные любой завершённой диагностикой (для доступа к рекомендованным урокам). */
export async function diagnosticPassedSkillIds(profileId: string, ctx: Ctx = defaultCtx()): Promise<Set<string>> {
  const results = await ctx.db.examResults.where('profileId').equals(profileId).filter((r) => r.kind === 'diagnostic' && !!r.finishedAt).toArray()
  return new Set(results.flatMap((r) => r.diagnosticPassedSkillIds))
}

export async function bossPassed(profileId: string, examId: string, ctx: Ctx = defaultCtx()): Promise<boolean> {
  const n = await ctx.db.examResults
    .where('[profileId+examId]')
    .equals([profileId, examId])
    .filter((r) => r.passed === true)
    .count()
  return n > 0
}

export async function finishedResults(profileId: string, ctx: Ctx = defaultCtx()): Promise<ExamResultRecord[]> {
  const list = await ctx.db.examResults.where('profileId').equals(profileId).filter((r) => !!r.finishedAt).toArray()
  return list.sort((a, b) => Date.parse(b.finishedAt!) - Date.parse(a.finishedAt!))
}

/** Готовность по уровню — только пробные экзамены и диагностика (T16). */
export async function readinessFor(profile: Profile, level: string, ctx: Ctx = defaultCtx()): Promise<Readiness> {
  return computeReadiness(level, await finishedResults(profile.id, ctx), ctx.clock.now())
}
