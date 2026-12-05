/**
 * XP — показатель активности, а не владения языком.
 * Конфигурация наград и кривая уровней из ТЗ §8.
 */
export type XpReason =
  | 'word_new'
  | 'review'
  | 'kanji'
  | 'lesson'
  | 'exercise'
  | 'listening'
  | 'reading'
  | 'quest'
  | 'chapter'
  | 'boss_first'
  | 'undo'

export type XpConfig = Record<Exclude<XpReason, 'undo'>, number>

export const DEFAULT_XP_CONFIG: XpConfig = {
  word_new: 5,
  review: 3,
  kanji: 10,
  lesson: 20,
  exercise: 10,
  listening: 20,
  reading: 25,
  quest: 30,
  chapter: 100,
  boss_first: 250,
}

export const MAX_LEVEL = 100

/** XP, нужный для перехода с уровня L на L+1. */
export function xpToNext(level: number): number {
  return Math.ceil(100 * Math.pow(level, 1.35))
}

export interface LevelInfo {
  level: number
  /** XP, набранный внутри текущего уровня. */
  intoLevel: number
  /** XP до следующего уровня (0 на максимуме). */
  needed: number
  totalXp: number
}

export function levelFromTotalXp(totalXp: number): LevelInfo {
  let level = 1
  let rest = Math.max(0, Math.floor(totalXp))
  while (level < MAX_LEVEL) {
    const need = xpToNext(level)
    if (rest < need) return { level, intoLevel: rest, needed: need, totalXp }
    rest -= need
    level++
  }
  return { level: MAX_LEVEL, intoLevel: rest, needed: 0, totalXp }
}

const RANKS = [
  'Новичок',
  'Ученик',
  'Странник',
  'Искатель',
  'Самурай слов',
  'Хранитель свитков',
  'Мастер кандзи',
  'Мудрец',
  'Сэнсэй',
  'Легенда',
  'Легенда',
] as const

/** Ранг меняется каждые 10 уровней. */
export function rankForLevel(level: number): string {
  const idx = Math.min(RANKS.length - 1, Math.floor((Math.max(1, level) - 1) / 10))
  return RANKS[idx] ?? RANKS[0]
}

export function sumXp(events: readonly { amount: number }[]): number {
  return events.reduce((s, e) => s + e.amount, 0)
}
