import { useCallback, useEffect, useRef } from 'react'
import type { Exercise } from '@/content/schema'
import { suggestForSkill, type Suggestion } from '@/domain/learning/adaptation'
import type { UserAnswer } from '@/domain/learning/grading'
import { getDb } from '@/data/db'
import { submitAttempt } from '@/data/services/learningService'
import type { Profile } from '@/data/types'
import { uuid } from '@/shared/lib/hash'
import { useSession } from '@/app/sessionStore'
import type { ExerciseFeedback } from './ExerciseView'

/** Пока экран открыт, обновление SW откладывается. */
export function useActivityGuard() {
  useEffect(() => {
    useSession.getState().beginActivity()
    return () => useSession.getState().endActivity()
  }, [])
}

/**
 * Отправка ответа: один attempt ID на показ задания — повторная отправка
 * (двойной тап, перезагрузка запроса) не создаёт второй результат.
 */
export function useSubmitter(profile: Profile, sessionId: string | null, lessonId: string | null) {
  const attemptIds = useRef(new Map<string, string>())
  const resetFor = useCallback((key: string) => attemptIds.current.delete(key), [])
  const submit = useCallback(
    async (exercise: Exercise, stepKey: string, answer: UserAnswer, hintsUsed: number, durationMs: number): Promise<ExerciseFeedback> => {
      if (!sessionId) throw new Error('Сессия не начата')
      let id = attemptIds.current.get(stepKey)
      if (!id) {
        id = uuid()
        attemptIds.current.set(stepKey, id)
      }
      const r = await submitAttempt({
        attemptId: id,
        profile,
        exercise,
        lessonId,
        sessionId,
        answer,
        hintsUsed,
        durationMs,
      })
      return { grade: r.grade, xpAwarded: r.xpAwarded }
    },
    [profile, sessionId, lessonId],
  )
  return { submit, resetFor }
}

/** Подсказка адаптации по навыкам задания на основе последних попыток. */
export async function adaptationFor(profileId: string, skillIds: string[]): Promise<{ skillId: string; suggestion: Suggestion }[]> {
  const db = getDb()
  const out: { skillId: string; suggestion: Suggestion }[] = []
  for (const skillId of skillIds) {
    const attempts = await db.attempts
      .where('skillIds')
      .equals(skillId)
      .filter((a) => a.profileId === profileId)
      .reverse()
      .sortBy('createdAt')
    const s = suggestForSkill(attempts)
    if (s) out.push({ skillId, suggestion: s })
  }
  return out
}
