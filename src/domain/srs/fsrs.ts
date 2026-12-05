/**
 * Адаптер ts-fsrs. Алгоритм не реализуем сами: только сериализация
 * (ISO-строки в хранилище ↔ Date в библиотеке) и единый интерфейс.
 */
import { DefaultScheduler, Rating } from 'ts-fsrs'

export const FSRS_STATE_VERSION = 'ts-fsrs@6/FSRS-7'

export type SrsRating = 1 | 2 | 3 | 4
export const RATINGS: readonly { rating: SrsRating; label: string }[] = [
  { rating: 1, label: 'Снова' },
  { rating: 2, label: 'Трудно' },
  { rating: 3, label: 'Хорошо' },
  { rating: 4, label: 'Легко' },
]

/** Состояние карточки FSRS в сериализуемом виде (даты — UTC ISO). */
export interface StoredFsrsState {
  version: string
  dueAt: string
  lastReviewAt: string | null
  state: number
  reps: number
  lapses: number
  /** Остальные поля модели храним как есть (числа/строки). */
  fields: Record<string, string | number | boolean | null>
}

export interface SrsOptions {
  desiredRetention: number
  maximumInterval?: number
  enableFuzz?: boolean
}

export interface ReviewPreview {
  rating: SrsRating
  dueAt: string
  intervalMs: number
}

export interface SrsEngine {
  newState(now: Date): StoredFsrsState
  preview(state: StoredFsrsState, now: Date): ReviewPreview[]
  review(state: StoredFsrsState, rating: SrsRating, now: Date): StoredFsrsState
}

type LibCard = Record<string, unknown> & { dueAt: Date; lastReviewAt: Date | null }

const DATE_FIELDS = new Set(['dueAt', 'lastReviewAt'])

export function serialize(card: Record<string, unknown>): StoredFsrsState {
  const fields: StoredFsrsState['fields'] = {}
  for (const [k, v] of Object.entries(card)) {
    if (DATE_FIELDS.has(k)) continue
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') fields[k] = v
  }
  const due = card.dueAt as Date
  const last = card.lastReviewAt as Date | null | undefined
  return {
    version: FSRS_STATE_VERSION,
    dueAt: due.toISOString(),
    lastReviewAt: last ? last.toISOString() : null,
    state: Number(card.state ?? 0),
    reps: Number(card.reps ?? 0),
    lapses: Number(card.lapses ?? 0),
    fields,
  }
}

export function deserialize(s: StoredFsrsState): LibCard {
  return {
    ...s.fields,
    state: s.state,
    reps: s.reps,
    lapses: s.lapses,
    dueAt: new Date(s.dueAt),
    lastReviewAt: s.lastReviewAt ? new Date(s.lastReviewAt) : null,
  }
}

const gradeOf: Record<SrsRating, Rating> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
}

export async function createSrsEngine(opts: SrsOptions): Promise<SrsEngine> {
  const scheduler = await DefaultScheduler({
    desiredRetention: opts.desiredRetention,
    maximumInterval: opts.maximumInterval ?? 36_500,
    enableFuzz: opts.enableFuzz ?? false,
    enableShortTerm: true,
    // Шаги обучения 1м/10м (повторение 10м) как в базовом Anki: новая карточка сначала
    // возвращается в той же сессии. Без этого модель FSRS-7 сразу ставит «Хорошо» = дни.
    allowModelOverride: false,
  })
  // Типы библиотеки генеричны по middleware; работаем через узкий интерфейс.
  const s = scheduler as unknown as {
    newCard(a: { now: Date }): LibCard
    preview(a: { card: LibCard; now: Date }): Iterable<{ grade: number; card: LibCard }>
    review(a: { card: LibCard; grade: Rating; now: Date }): { card: LibCard }
  }
  return {
    newState(now) {
      return serialize(s.newCard({ now }))
    },
    preview(state, now) {
      const out: ReviewPreview[] = []
      for (const p of s.preview({ card: deserialize(state), now })) {
        const due = p.card.dueAt
        out.push({ rating: p.grade as SrsRating, dueAt: due.toISOString(), intervalMs: due.getTime() - now.getTime() })
      }
      return out.sort((a, b) => a.rating - b.rating)
    },
    review(state, rating, now) {
      return serialize(s.review({ card: deserialize(state), grade: gradeOf[rating], now }).card)
    },
  }
}

/** Человекочитаемый интервал: «1 мин», «14 ч», «5 дн», «2 мес». */
export function formatInterval(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000))
  if (min < 60) return `${min} мин`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} ч`
  const d = Math.round(h / 24)
  if (d < 31) return `${d} дн`
  const mo = Math.round(d / 30)
  if (mo < 12) return `${mo} мес`
  return `${Math.round((d / 365) * 10) / 10} г`
}

export const STATE_NEW = 0
