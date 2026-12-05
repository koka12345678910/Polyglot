/**
 * Mastery — балансируемая эвристика (не психометрическая модель), ТЗ §8.
 * Чистые функции: никакого доступа к хранилищу.
 */
import { DAY_MS, HOUR_MS } from '../clock'

export type DimensionSet = 'grammar' | 'word'

export const DIMENSIONS = {
  grammar: ['recognition', 'understanding', 'production', 'retention'],
  word: ['meaning', 'reading', 'listening', 'usage'],
} as const satisfies Record<DimensionSet, readonly string[]>

export type GrammarDimension = (typeof DIMENSIONS.grammar)[number]
export type WordDimension = (typeof DIMENSIONS.word)[number]
export type Dimension = GrammarDimension | WordDimension

export interface MasteryConfig {
  alphaIndependent: number
  alphaHinted: number
  targetCorrect: number
  targetHinted: number
  targetWrong: number
  delayedCheckMs: number
  weights: Record<DimensionSet, Record<string, number>>
  level10: {
    minScore: number
    minIndependentCorrect: number
    minContexts: number
    minDelayedChecks: number
    minSpanDays: number
  }
}

export const DEFAULT_MASTERY_CONFIG: MasteryConfig = {
  alphaIndependent: 0.2,
  alphaHinted: 0.1,
  targetCorrect: 100,
  targetHinted: 65,
  targetWrong: 0,
  delayedCheckMs: 24 * HOUR_MS,
  weights: {
    grammar: { recognition: 0.2, understanding: 0.25, production: 0.35, retention: 0.2 },
    word: { meaning: 0.25, reading: 0.25, listening: 0.25, usage: 0.25 },
  },
  level10: { minScore: 95, minIndependentCorrect: 8, minContexts: 3, minDelayedChecks: 2, minSpanDays: 7 },
}

export interface MasteryState {
  dimensionSet: DimensionSet
  /** null — измерение ещё не проверялось. */
  dimensions: Record<string, number | null>
  evidenceCount: number
  independentCorrect: number
  /** Различные задания (контексты), в которых был самостоятельный верный ответ. */
  contextIds: string[]
  /** Локальные даты верных отложенных проверок (уникальные). */
  delayedCheckDates: string[]
  firstPracticedAt: string | null
  lastPracticedAt: string | null
  masteryScore: number
  masteryLevel: number
}

export interface Evidence {
  correct: boolean
  hintsUsed: number
  /** Измерения, явно размеченные у задания. Остальные не трогаем. */
  dimensions: readonly string[]
  exerciseId: string
  at: Date
  localDate: string
}

export function emptyMastery(dimensionSet: DimensionSet): MasteryState {
  const dims: Record<string, number | null> = {}
  for (const d of DIMENSIONS[dimensionSet]) dims[d] = null
  return {
    dimensionSet,
    dimensions: dims,
    evidenceCount: 0,
    independentCorrect: 0,
    contextIds: [],
    delayedCheckDates: [],
    firstPracticedAt: null,
    lastPracticedAt: null,
    masteryScore: 0,
    masteryLevel: 0,
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function updateScore(old: number | null, target: number, alpha: number): number {
  const base = old ?? 0
  return clamp(base + alpha * (target - base), 0, 100)
}

/** Взвешенный агрегат: неизмеренные обязательные измерения = 0. */
export function weightedScore(state: MasteryState, cfg: MasteryConfig = DEFAULT_MASTERY_CONFIG): number {
  const weights = cfg.weights[state.dimensionSet]
  let sum = 0
  for (const [dim, w] of Object.entries(weights)) sum += w * (state.dimensions[dim] ?? 0)
  return sum
}

export function unmeasuredDimensions(state: MasteryState): string[] {
  return DIMENSIONS[state.dimensionSet].filter((d) => state.dimensions[d] == null)
}

export function computeLevel(state: MasteryState, cfg: MasteryConfig = DEFAULT_MASTERY_CONFIG): number {
  const score = weightedScore(state, cfg)
  const raw = Math.min(10, Math.floor(score / 10))
  if (raw < 10) return raw
  const l = cfg.level10
  const delayed = [...state.delayedCheckDates].sort()
  const first = state.firstPracticedAt ? Date.parse(state.firstPracticedAt) : NaN
  const lastDelayed = delayed.length ? Date.parse(`${delayed[delayed.length - 1]}T23:59:59Z`) : NaN
  const spanOk = Number.isFinite(first) && Number.isFinite(lastDelayed) && lastDelayed - first >= l.minSpanDays * DAY_MS
  const ok =
    score >= l.minScore &&
    state.independentCorrect >= l.minIndependentCorrect &&
    state.contextIds.length >= l.minContexts &&
    delayed.length >= l.minDelayedChecks &&
    spanOk
  return ok ? 10 : 9
}

/**
 * Применить одно свидетельство. Возвращает новое состояние (иммутабельно).
 * Retention обновляется только при отложенной проверке (≥ 24 ч с прошлой практики).
 */
export function applyEvidence(
  prev: MasteryState,
  ev: Evidence,
  cfg: MasteryConfig = DEFAULT_MASTERY_CONFIG,
): MasteryState {
  const independent = ev.hintsUsed === 0
  const alpha = independent ? cfg.alphaIndependent : cfg.alphaHinted
  const target = !ev.correct ? cfg.targetWrong : independent ? cfg.targetCorrect : cfg.targetHinted
  const allowed = new Set<string>(DIMENSIONS[prev.dimensionSet])

  const dims = { ...prev.dimensions }
  for (const d of ev.dimensions) {
    if (d === 'retention') continue // только через отложенную проверку
    if (allowed.has(d)) dims[d] = updateScore(dims[d] ?? null, target, alpha)
  }

  const last = prev.lastPracticedAt ? Date.parse(prev.lastPracticedAt) : NaN
  const isDelayed = Number.isFinite(last) && ev.at.getTime() - last >= cfg.delayedCheckMs

  let delayedCheckDates = prev.delayedCheckDates
  if (isDelayed) {
    if (allowed.has('retention')) dims.retention = updateScore(dims.retention ?? null, target, alpha)
    if (ev.correct && independent && !delayedCheckDates.includes(ev.localDate)) {
      delayedCheckDates = [...delayedCheckDates, ev.localDate]
    }
  }

  const correctIndependent = ev.correct && independent
  const contextIds =
    correctIndependent && !prev.contextIds.includes(ev.exerciseId)
      ? [...prev.contextIds, ev.exerciseId].slice(-50)
      : prev.contextIds

  const next: MasteryState = {
    ...prev,
    dimensions: dims,
    evidenceCount: prev.evidenceCount + 1,
    independentCorrect: prev.independentCorrect + (correctIndependent ? 1 : 0),
    contextIds,
    delayedCheckDates,
    firstPracticedAt: prev.firstPracticedAt ?? ev.at.toISOString(),
    lastPracticedAt: ev.at.toISOString(),
  }
  next.masteryScore = Math.round(weightedScore(next, cfg) * 10) / 10
  next.masteryLevel = computeLevel(next, cfg)
  return next
}

/** Среднее по обязательным листовым узлам категории, включая неизученные (= 0). */
export function categoryAverage(scores: readonly (number | undefined)[]): number {
  if (scores.length === 0) return 0
  return scores.reduce<number>((s, v) => s + (v ?? 0), 0) / scores.length
}
