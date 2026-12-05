/** Ежедневный план (ТЗ §10). Чистая функция от входных данных. */

export type SessionMode = 'chill' | 'normal' | 'adventure'

export const MODE_INFO: Record<SessionMode, { title: string; minutes: string; description: string }> = {
  chill: { title: 'Chill', minutes: '5 мин', description: 'Пара знакомых карточек — чтобы не терять ритм.' },
  normal: { title: 'Normal', minutes: '20 мин', description: 'Повторения, до 5 новых слов и одно занятие.' },
  adventure: { title: 'Adventure', minutes: '45–60 мин', description: 'Повторения, до 10 слов, грамматика и практика.' },
}

export interface PlanInputs {
  mode: SessionMode
  dueCount: number
  newAvailable: number
  dailyNewLimit: number
  dailyReviewLimit: number
  /** Сколько новых карточек уже введено сегодня. */
  newIntroducedToday: number
  /** Следующие рекомендованные уроки текущей главы (по порядку). */
  nextLessonIds: string[]
  /** Пользователь вручную разрешил новые при большом backlog. */
  allowNewDespiteBacklog?: boolean
}

export type PlanTask =
  | { id: 'review'; kind: 'review'; target: number }
  | { id: 'new'; kind: 'new_cards'; target: number }
  | { id: string; kind: 'lesson'; lessonId: string }

export interface PlanResult {
  tasks: PlanTask[]
  backlogBlocksNew: boolean
}

const MODE_LIMITS: Record<SessionMode, { reviews: number; newCards: number; lessons: number }> = {
  chill: { reviews: 5, newCards: 0, lessons: 0 },
  normal: { reviews: Infinity, newCards: 5, lessons: 1 },
  adventure: { reviews: Infinity, newCards: 10, lessons: 2 },
}

export function buildDailyPlan(input: PlanInputs): PlanResult {
  const lim = MODE_LIMITS[input.mode]
  const tasks: PlanTask[] = []
  // Лимиты профиля имеют приоритет над режимом.
  const reviewTarget = Math.min(input.dueCount, input.dailyReviewLimit, lim.reviews)
  if (reviewTarget > 0) tasks.push({ id: 'review', kind: 'review', target: reviewTarget })

  const backlogBlocksNew = input.dueCount > input.dailyReviewLimit && !input.allowNewDespiteBacklog
  const newLeft = Math.max(0, input.dailyNewLimit - input.newIntroducedToday)
  const newTarget = backlogBlocksNew ? 0 : Math.min(newLeft, lim.newCards, input.newAvailable)
  if (newTarget > 0) tasks.push({ id: 'new', kind: 'new_cards', target: newTarget })

  // Chill без повторений: предлагаем короткий урок вместо пустого плана.
  const lessonCount = input.mode === 'chill' && reviewTarget === 0 ? 1 : lim.lessons
  for (const lessonId of input.nextLessonIds.slice(0, lessonCount)) {
    tasks.push({ id: `lesson:${lessonId}`, kind: 'lesson', lessonId })
  }
  return { tasks, backlogBlocksNew }
}
