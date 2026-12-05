import { describe, expect, it } from 'vitest'
import { levelFromTotalXp, MAX_LEVEL, rankForLevel, xpToNext } from '@/domain/rpg/xp'
import { applyEvidence, computeLevel, emptyMastery, weightedScore, type MasteryState } from '@/domain/mastery/mastery'
import { findCycles, isUnlocked } from '@/domain/mastery/dag'
import { buildDailyPlan } from '@/domain/learning/plan'
import { suggestForSkill, shouldCloseMistake } from '@/domain/learning/adaptation'
import { localDateIn, seededRng, shuffle } from '@/domain/clock'

describe('XP', () => {
  it('кривая ceil(100 * L^1.35)', () => {
    expect(xpToNext(1)).toBe(100)
    expect(xpToNext(2)).toBe(Math.ceil(100 * Math.pow(2, 1.35)))
    expect(xpToNext(10)).toBe(Math.ceil(100 * Math.pow(10, 1.35)))
  })
  it('уровень из суммарного XP', () => {
    expect(levelFromTotalXp(0)).toMatchObject({ level: 1, intoLevel: 0, needed: 100 })
    expect(levelFromTotalXp(99).level).toBe(1)
    expect(levelFromTotalXp(100)).toMatchObject({ level: 2, intoLevel: 0 })
  })
  it('предел 100 с сохранением суммарного XP', () => {
    const info = levelFromTotalXp(10_000_000)
    expect(info.level).toBe(MAX_LEVEL)
    expect(info.totalXp).toBe(10_000_000)
    expect(info.needed).toBe(0)
  })
  it('ранг каждые 10 уровней', () => {
    expect(rankForLevel(1)).toBe(rankForLevel(10))
    expect(rankForLevel(10)).not.toBe(rankForLevel(11))
  })
})

const at = (iso: string) => new Date(iso)
const ev = (o: Partial<Parameters<typeof applyEvidence>[1]> = {}) => ({
  correct: true,
  hintsUsed: 0,
  dimensions: ['production'],
  exerciseId: 'ex.a',
  at: at('2026-01-01T10:00:00Z'),
  localDate: '2026-01-01',
  ...o,
})

describe('Mastery', () => {
  it('первое измерение с 0, alpha=0.2 для самостоятельного ответа', () => {
    const s = applyEvidence(emptyMastery('grammar'), ev())
    expect(s.dimensions.production).toBe(20)
    expect(s.dimensions.recognition).toBeNull()
  })
  it('с подсказкой alpha=0.1 и target=65', () => {
    const s = applyEvidence(emptyMastery('grammar'), ev({ hintsUsed: 1 }))
    expect(s.dimensions.production).toBeCloseTo(6.5)
  })
  it('неверный ответ снижает только размеченное измерение', () => {
    let s = applyEvidence(emptyMastery('grammar'), ev({ dimensions: ['recognition', 'production'] }))
    s = applyEvidence(s, ev({ correct: false, dimensions: ['recognition'] }))
    expect(s.dimensions.recognition).toBeCloseTo(16)
    expect(s.dimensions.production).toBe(20)
  })
  it('retention обновляется только при отложенной проверке ≥24ч', () => {
    let s = applyEvidence(emptyMastery('grammar'), ev({ dimensions: ['retention', 'production'] }))
    expect(s.dimensions.retention).toBeNull()
    s = applyEvidence(s, ev({ at: at('2026-01-01T20:00:00Z') }))
    expect(s.dimensions.retention).toBeNull()
    s = applyEvidence(s, ev({ at: at('2026-01-02T21:00:00Z'), localDate: '2026-01-02' }))
    expect(s.dimensions.retention).toBe(20)
    expect(s.delayedCheckDates).toEqual(['2026-01-02'])
  })
  it('неизмеренные измерения = 0 в агрегате; только выбором ответа высокий уровень не получить', () => {
    let s: MasteryState = emptyMastery('grammar')
    for (let i = 0; i < 60; i++) s = applyEvidence(s, ev({ dimensions: ['recognition', 'understanding'], exerciseId: `e${i % 5}` }))
    expect(weightedScore(s)).toBeLessThan(46)
    expect(s.masteryLevel).toBeLessThanOrEqual(4)
  })
  it('уровень 10 только при всех условиях, иначе максимум 9', () => {
    const perfect: MasteryState = {
      ...emptyMastery('grammar'),
      dimensions: { recognition: 100, understanding: 100, production: 100, retention: 100 },
      independentCorrect: 20,
      contextIds: ['a', 'b', 'c'],
      delayedCheckDates: ['2026-01-02', '2026-01-10'],
      firstPracticedAt: '2026-01-01T00:00:00Z',
    }
    expect(computeLevel(perfect)).toBe(10)
    expect(computeLevel({ ...perfect, contextIds: ['a'] })).toBe(9)
    expect(computeLevel({ ...perfect, delayedCheckDates: ['2026-01-02'] })).toBe(9)
    expect(computeLevel({ ...perfect, delayedCheckDates: ['2026-01-02', '2026-01-03'] })).toBe(9)
    expect(computeLevel({ ...perfect, independentCorrect: 7 })).toBe(9)
  })
})

describe('DAG', () => {
  it('находит цикл', () => {
    const cycles = findCycles([
      { id: 'a', prerequisiteIds: ['b'] },
      { id: 'b', prerequisiteIds: ['c'] },
      { id: 'c', prerequisiteIds: ['a'] },
    ])
    expect(cycles.length).toBeGreaterThan(0)
  })
  it('ацикличный граф без циклов', () => {
    expect(findCycles([{ id: 'a', prerequisiteIds: [] }, { id: 'b', prerequisiteIds: ['a'] }])).toEqual([])
  })
  it('доступность: mastery ≥ 3 или диагностика', () => {
    const node = { id: 'x', prerequisiteIds: ['a', 'b'] }
    expect(isUnlocked(node, (id) => (id === 'a' ? 3 : 2))).toBe(false)
    expect(isUnlocked(node, (id) => (id === 'a' ? 3 : 2), (id) => id === 'b')).toBe(true)
  })
})

describe('Дневной план', () => {
  const base = { dueCount: 30, newAvailable: 20, dailyNewLimit: 5, dailyReviewLimit: 100, newIntroducedToday: 0, nextLessonIds: ['l1', 'l2', 'l3'] }
  it('Normal: due, до 5 новых, урок', () => {
    const p = buildDailyPlan({ ...base, mode: 'normal' })
    expect(p.tasks).toEqual([
      { id: 'review', kind: 'review', target: 30 },
      { id: 'new', kind: 'new_cards', target: 5 },
      { id: 'lesson:l1', kind: 'lesson', lessonId: 'l1' },
    ])
  })
  it('лимиты профиля приоритетнее режима', () => {
    const p = buildDailyPlan({ ...base, mode: 'adventure', dailyNewLimit: 3 })
    expect(p.tasks.find((t) => t.kind === 'new_cards')).toMatchObject({ target: 3 })
  })
  it('backlog больше лимита блокирует новые', () => {
    const p = buildDailyPlan({ ...base, mode: 'normal', dueCount: 150 })
    expect(p.backlogBlocksNew).toBe(true)
    expect(p.tasks.find((t) => t.kind === 'new_cards')).toBeUndefined()
    const allowed = buildDailyPlan({ ...base, mode: 'normal', dueCount: 150, allowNewDespiteBacklog: true })
    expect(allowed.tasks.find((t) => t.kind === 'new_cards')).toBeDefined()
  })
  it('Chill: 5 карточек; без повторений — короткий урок', () => {
    expect(buildDailyPlan({ ...base, mode: 'chill' }).tasks).toEqual([{ id: 'review', kind: 'review', target: 5 }])
    expect(buildDailyPlan({ ...base, mode: 'chill', dueCount: 0 }).tasks).toEqual([{ id: 'lesson:l1', kind: 'lesson', lessonId: 'l1' }])
  })
})

describe('Адаптация (T05)', () => {
  const a = (outcome: 'correct' | 'incorrect', hintsUsed = 0) => ({ outcome, hintsUsed, createdAt: '' })
  it('3 ошибки из 5 → облегчение', () => {
    expect(suggestForSkill([a('incorrect'), a('correct'), a('incorrect'), a('correct'), a('incorrect')])).toBe('easier')
  })
  it('4 из 5 самостоятельных верных → сложнее', () => {
    expect(suggestForSkill([a('correct'), a('correct'), a('incorrect'), a('correct'), a('correct')])).toBe('harder')
    expect(suggestForSkill([a('correct', 1), a('correct', 1), a('incorrect'), a('correct'), a('correct')])).toBeNull()
  })
  it('ошибка закрывается после двух верных проверок в разные дни', () => {
    expect(shouldCloseMistake(['2026-01-01', '2026-01-01'])).toBe(false)
    expect(shouldCloseMistake(['2026-01-01', '2026-01-02'])).toBe(true)
  })
})

describe('Время и RNG', () => {
  it('локальная дата по timezone', () => {
    const d = new Date('2026-01-01T22:30:00Z')
    expect(localDateIn(d, 'UTC')).toBe('2026-01-01')
    expect(localDateIn(d, 'Asia/Tokyo')).toBe('2026-01-02')
    expect(localDateIn(d, 'Not/AZone')).toBe('2026-01-01')
  })
  it('seeded shuffle воспроизводим', () => {
    expect(shuffle([1, 2, 3, 4, 5], seededRng(42))).toEqual(shuffle([1, 2, 3, 4, 5], seededRng(42)))
  })
})
