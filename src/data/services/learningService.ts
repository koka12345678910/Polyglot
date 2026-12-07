/**
 * Результаты занятий: попытка, история, mastery, XP, журнал ошибок —
 * всё пишется атомарно в одной транзакции.
 */
import type { Exercise } from '@/content/schema'
import { shouldCloseMistake } from '@/domain/learning/adaptation'
import { describeAnswer, grade, type GradeResult, type UserAnswer } from '@/domain/learning/grading'
import { applyEvidence, emptyMastery, type DimensionSet } from '@/domain/mastery/mastery'
import { uuid } from '@/shared/lib/hash'
import { defaultCtx, describeStorageError, localDateFor, StorageError, type Ctx } from '../ctx'
import type { AttemptRecord, LessonProgressRecord, MistakeRecord, Profile, SkillProgress } from '../types'
import { awardXp } from './xpService'

export interface SubmitInput {
  attemptId: string
  profile: Profile
  exercise: Exercise
  lessonId: string | null
  sessionId: string
  answer: UserAnswer
  hintsUsed: number
  durationMs: number
}

export interface SubmitResult {
  attempt: AttemptRecord
  grade: GradeResult
  /** true — попытка с этим ID уже была записана (повторная отправка). */
  duplicate: boolean
  xpAwarded: number
}

export function progressKey(profileId: string, targetId: string) {
  return `${profileId}|${targetId}`
}

export async function submitAttempt(input: SubmitInput, ctx: Ctx = defaultCtx()): Promise<SubmitResult> {
  const { db, clock } = ctx
  const now = clock.now()
  const localDate = localDateFor(input.profile, now)
  const ex = input.exercise
  const result = grade(ex, input.answer)

  try {
    return await db.transaction(
      'rw',
      [db.attempts, db.skillProgress, db.xpEvents, db.mistakes, db.skills],
      async (): Promise<SubmitResult> => {
        // Идемпотентность: тот же attempt ID → тот же результат, без второй награды (T03).
        const existing = await db.attempts.get(input.attemptId)
        if (existing) return { attempt: existing, grade: result, duplicate: true, xpAwarded: 0 }

        // Повтор того же задания в пределах сессии не засчитывается в mastery.
        const repeatInSession = await db.attempts
          .where('sessionId')
          .equals(input.sessionId)
          .filter((a) => a.exerciseId === ex.id && a.profileId === input.profile.id)
          .count()
        const counted = repeatInSession === 0 && result.outcome !== 'self_assessed'

        const attempt: AttemptRecord = {
          id: input.attemptId,
          profileId: input.profile.id,
          exerciseId: ex.id,
          lessonId: input.lessonId,
          sessionId: input.sessionId,
          answer: input.answer,
          outcome: result.outcome,
          selfRating: result.selfRating,
          hintsUsed: input.hintsUsed,
          durationMs: input.durationMs,
          skillIds: ex.skillIds,
          createdAt: now.toISOString(),
          localDate,
          countedForMastery: counted,
        }
        await db.attempts.add(attempt)

        // Mastery: обновляются только навыки задания и только его размеченные измерения (T04).
        if (counted) {
          for (const skillId of ex.skillIds) {
            const key = progressKey(input.profile.id, skillId)
            const skill = await db.skills.get(skillId)
            const set: DimensionSet = skill?.dimensionSet ?? 'grammar'
            const prev = (await db.skillProgress.get(key)) ?? {
              ...emptyMastery(set),
              key,
              profileId: input.profile.id,
              skillId,
            }
            const next = applyEvidence(prev, {
              correct: result.outcome === 'correct',
              hintsUsed: input.hintsUsed,
              dimensions: ex.dimensions,
              exerciseId: ex.id,
              at: now,
              localDate,
            })
            await db.skillProgress.put({ ...next, key, profileId: input.profile.id, skillId } satisfies SkillProgress)
          }
        }

        // XP: только за самостоятельный верный ответ; ошибки XP не отнимают.
        let xpAwarded = 0
        if (counted && result.outcome === 'correct' && input.hintsUsed === 0) {
          const base = { profileId: input.profile.id, at: now, localDate }
          const ev =
            ex.type === 'reading_comprehension'
              ? await awardXp(db, { ...base, key: `reading:${ex.id}:first`, reason: 'reading' })
              : ex.type === 'listening_comprehension' || ex.type === 'dictation'
                ? await awardXp(db, { ...base, key: `listening:${ex.id}:first`, reason: 'listening' })
                : await awardXp(db, { ...base, key: `exercise:${ex.id}:${localDate}`, reason: 'exercise' })
          xpAwarded = ev?.amount ?? 0
        }

        // Журнал ошибок
        const open = await db.mistakes
          .where('exerciseId')
          .equals(ex.id)
          .filter((m) => m.status === 'open' && m.profileId === input.profile.id)
          .first()
        if (result.outcome === 'incorrect') {
          if (open) {
            await db.mistakes.update(open.id, { attemptId: attempt.id, answerText: describeAnswer(ex, input.answer), correctCheckDates: [] })
          } else {
            const m: MistakeRecord = {
              id: uuid(),
              profileId: input.profile.id,
              exerciseId: ex.id,
              attemptId: attempt.id,
              skillIds: ex.skillIds,
              status: 'open',
              answerText: describeAnswer(ex, input.answer),
              expected: result.expected,
              createdAt: now.toISOString(),
              correctCheckDates: [],
              closedAt: null,
            }
            await db.mistakes.add(m)
          }
        } else if (open && result.outcome === 'correct' && input.hintsUsed === 0 && counted) {
          const dates = open.correctCheckDates.includes(localDate) ? open.correctCheckDates : [...open.correctCheckDates, localDate]
          const close = shouldCloseMistake(dates)
          await db.mistakes.update(open.id, {
            correctCheckDates: dates,
            status: close ? 'closed' : 'open',
            closedAt: close ? now.toISOString() : null,
          })
        }

        return { attempt, grade: result, duplicate: false, xpAwarded }
      },
    )
  } catch (e) {
    throw new StorageError(describeStorageError(e), e)
  }
}

// ---------- Прогресс урока (продолжение с сохранённого шага, T02) ----------

export async function getLessonProgress(profileId: string, lessonId: string, ctx: Ctx = defaultCtx()) {
  return ctx.db.lessonProgress.get(progressKey(profileId, lessonId))
}

export async function startOrResumeLesson(profileId: string, lessonId: string, ctx: Ctx = defaultCtx()): Promise<LessonProgressRecord> {
  const { db, clock } = ctx
  return db.transaction('rw', db.lessonProgress, async () => {
    const key = progressKey(profileId, lessonId)
    const prev = await db.lessonProgress.get(key)
    const now = clock.now().toISOString()
    if (prev && prev.completedAt === null) return prev
    const rec: LessonProgressRecord = {
      key,
      profileId,
      lessonId,
      step: 0,
      sessionId: uuid(),
      startedAt: now,
      updatedAt: now,
      completedAt: null,
      completions: prev?.completions ?? 0,
    }
    // Повторное прохождение: completedAt сбрасываем только для нового прохода, сохраняя счётчик.
    await db.lessonProgress.put(rec)
    return rec
  })
}

export async function saveLessonStep(profileId: string, lessonId: string, step: number, ctx: Ctx = defaultCtx()) {
  const n = await ctx.db.lessonProgress.update(progressKey(profileId, lessonId), { step, updatedAt: ctx.clock.now().toISOString() })
  if (n === 0) throw new Error('Не удалось сохранить шаг урока')
}

export async function completeLesson(
  profile: Profile,
  lesson: { id: string; kind: string },
  ctx: Ctx = defaultCtx(),
): Promise<{ xpAwarded: number }> {
  const { db, clock } = ctx
  const now = clock.now()
  const localDate = localDateFor(profile, now)
  return db.transaction('rw', db.lessonProgress, db.xpEvents, async () => {
    const key = progressKey(profile.id, lesson.id)
    const prev = await db.lessonProgress.get(key)
    if (!prev) throw new Error('Урок не начат')
    if (prev.completedAt === null) {
      await db.lessonProgress.update(key, { completedAt: now.toISOString(), updatedAt: now.toISOString(), completions: prev.completions + 1 })
    }
    // XP за первое завершение урока (повторное прохождение XP не даёт).
    const ev = await awardXp(db, { profileId: profile.id, key: `lesson:${lesson.id}:first`, reason: 'lesson', at: now, localDate })
    return { xpAwarded: ev?.amount ?? 0 }
  })
}
