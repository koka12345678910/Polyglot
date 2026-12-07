/**
 * Ежедневные квесты (ТЗ §8, §10). Прогресс выводится из событий
 * (журнал повторений, попытки), а не из кликов в UI. Награда идемпотентна:
 * ключ `quest:<templateId>:<periodKey>`.
 */
import type { SessionMode } from '../learning/plan'

export type QuestMetric = 'reviews' | 'new_cards' | 'correct_exercises'

export interface QuestTemplate {
  id: string
  metric: QuestMetric
  title: (target: number) => string
  targets: Record<SessionMode, number>
}

export const DAILY_QUESTS: readonly QuestTemplate[] = [
  { id: 'daily-reviews', metric: 'reviews', title: (n) => `Повторить ${n} карт.`, targets: { chill: 5, normal: 10, adventure: 20 } },
  { id: 'daily-new', metric: 'new_cards', title: (n) => `Выучить ${n} нов. карт.`, targets: { chill: 0, normal: 3, adventure: 5 } },
  { id: 'daily-practice', metric: 'correct_exercises', title: (n) => `${n} верных ответов без подсказок`, targets: { chill: 3, normal: 5, adventure: 10 } },
]

export interface QuestAvailability {
  /** Карточек к повторению на момент создания. */
  due: number
  /** Сколько новых карточек можно ввести сегодня (с учётом лимита и backlog). */
  newAllowed: number
  /** Есть ли вообще задания для практики. */
  hasExercises: boolean
}

/** Квесты дня: цель не больше доступного, недостижимые не создаются. */
export function planDailyQuests(mode: SessionMode, a: QuestAvailability): { templateId: string; target: number }[] {
  const out: { templateId: string; target: number }[] = []
  for (const t of DAILY_QUESTS) {
    const cap = t.metric === 'reviews' ? a.due : t.metric === 'new_cards' ? a.newAllowed : a.hasExercises ? Infinity : 0
    const target = Math.min(t.targets[mode], cap)
    if (target > 0) out.push({ templateId: t.id, target })
  }
  return out
}

export interface DayActivity {
  reviews: number
  newCards: number
  correctExercises: number
}

export function questProgress(metric: QuestMetric, a: DayActivity): number {
  return metric === 'reviews' ? a.reviews : metric === 'new_cards' ? a.newCards : a.correctExercises
}

export function questTemplate(id: string): QuestTemplate | undefined {
  return DAILY_QUESTS.find((t) => t.id === id)
}
