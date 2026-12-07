/**
 * Экзамены и готовность (ТЗ §11). Чистые функции без доступа к хранилищу.
 *
 * - Подсчёт — простая точность по разделам. Это внутренний показатель,
 *   а не имитация официального шкалирования JLPT.
 * - Диагностика ступенчатая: раздел прерывается после двух ошибок подряд,
 *   непроверенные задания не считаются ни верными, ни неверными.
 * - Навык засчитывается диагностикой только при реальной проверке:
 *   минимум 2 задания по навыку и все верные. Массово mastery не присваивается.
 */

export type ExamKind = 'boss' | 'mock' | 'diagnostic'
export type ItemOutcome = 'correct' | 'incorrect' | 'unanswered' | 'skipped'

export interface ExamItemState {
  sectionId: string
  exerciseId: string
  skillIds: readonly string[]
  outcome: ItemOutcome | null
}

export interface SectionScore {
  correct: number
  /** Задания, вошедшие в оценку (без пропущенных диагностикой). */
  total: number
  percent: number
}

export interface ExamScore {
  sections: Record<string, SectionScore>
  correct: number
  total: number
  percent: number
  passed: boolean
}

const pct = (c: number, t: number) => (t === 0 ? 0 : Math.round((c / t) * 1000) / 10)

/** Итог: незаполненные задания считаются неотвеченными (неверными), пропущенные диагностикой — исключаются. */
export function scoreExam(items: readonly ExamItemState[], passPercent: number): ExamScore {
  const sections: Record<string, SectionScore> = {}
  let correct = 0
  let total = 0
  for (const it of items) {
    const outcome = it.outcome ?? 'unanswered'
    if (outcome === 'skipped') continue
    const s = (sections[it.sectionId] ??= { correct: 0, total: 0, percent: 0 })
    s.total++
    total++
    if (outcome === 'correct') {
      s.correct++
      correct++
    }
  }
  for (const s of Object.values(sections)) s.percent = pct(s.correct, s.total)
  const percent = pct(correct, total)
  return { sections, correct, total, percent, passed: total > 0 && percent >= passPercent }
}

export const DIAGNOSTIC_STOP_AFTER = 2

/** Диагностика: прервать раздел после N ошибок подряд (ступенчатая проверка). */
export function shouldStopSection(outcomesInSection: readonly (ItemOutcome | null)[], stopAfter = DIAGNOSTIC_STOP_AFTER): boolean {
  const answered = outcomesInSection.filter((o): o is 'correct' | 'incorrect' => o === 'correct' || o === 'incorrect')
  if (answered.length < stopAfter) return false
  return answered.slice(-stopAfter).every((o) => o === 'incorrect')
}

/** Навыки, засчитанные диагностикой: ≥ minItems проверенных заданий, все верные. */
export function diagnosticPassedSkills(items: readonly ExamItemState[], minItems = 2): string[] {
  const stat = new Map<string, { answered: number; correct: number }>()
  for (const it of items) {
    if (it.outcome !== 'correct' && it.outcome !== 'incorrect') continue
    for (const sk of it.skillIds) {
      const s = stat.get(sk) ?? { answered: 0, correct: 0 }
      s.answered++
      if (it.outcome === 'correct') s.correct++
      stat.set(sk, s)
    }
  }
  return [...stat].filter(([, s]) => s.answered >= minItems && s.correct === s.answered).map(([id]) => id)
}

/** Навыки с реальными ошибками (по убыванию). Неотвеченные и пропущенные — «не проверено», не «слабые». */
export function weakSkills(items: readonly ExamItemState[]): string[] {
  const errors = new Map<string, number>()
  for (const it of items) {
    if (it.outcome !== 'incorrect') continue
    for (const sk of it.skillIds) errors.set(sk, (errors.get(sk) ?? 0) + 1)
  }
  return [...errors].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}

// ---------- Готовность к уровню ----------

/** Канонические разделы готовности: ID раздела экзамена должен совпадать с одним из них. */
export const READINESS_SECTIONS = ['vocab', 'grammar', 'reading', 'listening'] as const
export type ReadinessSection = (typeof READINESS_SECTIONS)[number]

export const READINESS_SECTION_TITLES: Record<ReadinessSection, string> = {
  vocab: 'Лексика',
  grammar: 'Грамматика',
  reading: 'Чтение',
  listening: 'Аудирование',
}

export const READINESS_FRESH_DAYS = 60

export interface ExamResultLike {
  kind: ExamKind
  level: string
  finishedAt: string | null
  sectionScores: Record<string, SectionScore>
}

export interface Readiness {
  level: string
  sections: Record<ReadinessSection, { percent: number; finishedAt: string; total: number } | null>
  missing: ReadinessSection[]
  /** Достаточно ли данных: свежие результаты всех разделов. */
  complete: boolean
  /** Консервативный индикатор: худший раздел. null, если данных недостаточно. */
  indicator: number | null
}

/**
 * Готовность — только по пробным экзаменам и диагностике выбранного уровня
 * (испытания глав и разговорные самооценки не учитываются).
 */
export function computeReadiness(level: string, results: readonly ExamResultLike[], now: Date, freshDays = READINESS_FRESH_DAYS): Readiness {
  const minTime = now.getTime() - freshDays * 86_400_000
  const relevant = results
    .filter((r) => r.level === level && (r.kind === 'mock' || r.kind === 'diagnostic') && r.finishedAt && Date.parse(r.finishedAt) >= minTime)
    .sort((a, b) => Date.parse(b.finishedAt!) - Date.parse(a.finishedAt!))
  const sections = Object.fromEntries(READINESS_SECTIONS.map((s) => [s, null])) as Readiness['sections']
  for (const r of relevant) {
    for (const s of READINESS_SECTIONS) {
      const sc = r.sectionScores[s]
      if (!sections[s] && sc && sc.total > 0) sections[s] = { percent: sc.percent, finishedAt: r.finishedAt!, total: sc.total }
    }
  }
  const missing = READINESS_SECTIONS.filter((s) => !sections[s])
  const complete = missing.length === 0
  const indicator = complete ? Math.min(...READINESS_SECTIONS.map((s) => sections[s]!.percent)) : null
  return { level, sections, missing, complete, indicator }
}
