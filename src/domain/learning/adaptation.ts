/** Адаптация сложности и закрытие записей журнала ошибок (ТЗ §10). */

export interface AttemptLite {
  outcome: 'correct' | 'incorrect' | 'self_assessed'
  hintsUsed: number
  createdAt: string
}

export type Suggestion = 'easier' | 'harder' | null

/**
 * По последним 5 проверенным попыткам навыка:
 * ≥3 ошибки → предложить объяснение/облегчение; ≥4 самостоятельных верных → сложнее.
 */
export function suggestForSkill(attemptsNewestFirst: readonly AttemptLite[]): Suggestion {
  const graded = attemptsNewestFirst.filter((a) => a.outcome !== 'self_assessed').slice(0, 5)
  if (graded.length < 5) {
    // Три ошибки подряд в начале тоже сигнал, даже если попыток меньше пяти.
    const wrong = graded.filter((a) => a.outcome === 'incorrect').length
    return wrong >= 3 ? 'easier' : null
  }
  const wrong = graded.filter((a) => a.outcome === 'incorrect').length
  if (wrong >= 3) return 'easier'
  const independentRight = graded.filter((a) => a.outcome === 'correct' && a.hintsUsed === 0).length
  if (independentRight >= 4) return 'harder'
  return null
}

/**
 * Запись журнала ошибок закрывается после двух независимых верных проверок
 * в разные локальные дни. История при этом сохраняется.
 */
export function shouldCloseMistake(correctCheckDates: readonly string[]): boolean {
  return new Set(correctCheckDates).size >= 2
}
