import { describe, expect, it } from 'vitest'
import { createSrsEngine, deserialize, formatInterval, serialize } from '@/domain/srs/fsrs'

const DAY = 86_400_000

describe('FSRS адаптер (ts-fsrs, фиксированное время)', async () => {
  const engine = await createSrsEngine({ desiredRetention: 0.9 })
  const t0 = new Date('2026-01-01T00:00:00.000Z')

  it('новая карточка due сейчас; превью даёт 4 интервала по возрастанию', () => {
    const s = engine.newState(t0)
    expect(s.dueAt).toBe(t0.toISOString())
    const p = engine.preview(s, t0)
    expect(p.map((x) => x.rating)).toEqual([1, 2, 3, 4])
    for (let i = 1; i < p.length; i++) expect(p[i]!.intervalMs).toBeGreaterThanOrEqual(p[i - 1]!.intervalMs)
    // Again/Hard/Good — шаги обучения внутри сессии (1м/6м/10м), а не дни от модели
    expect(p[0]!.intervalMs).toBeLessThan(DAY)
    expect(p[2]!.intervalMs).toBe(10 * 60_000)
  })

  it('оценка детерминирована и совпадает с превью; сериализация переживает JSON', () => {
    const s = engine.newState(t0)
    const preview = engine.preview(s, t0).find((x) => x.rating === 3)!
    const after = engine.review(s, 3, t0)
    expect(after.dueAt).toBe(preview.dueAt)
    const roundtrip = JSON.parse(JSON.stringify(after))
    expect(engine.review(roundtrip, 3, new Date(after.dueAt)).dueAt).toBe(engine.review(after, 3, new Date(after.dueAt)).dueAt)
  })

  it('повторная загрузка (deserialize ∘ serialize) не меняет состояние', () => {
    const after = engine.review(engine.newState(t0), 3, t0)
    expect(serialize(deserialize(after))).toEqual(after)
  })

  it('просрочка: повтор спустя долгое время даёт больший интервал, чем вовремя', () => {
    const s1 = engine.review(engine.newState(t0), 3, t0)
    const onTime = engine.review(s1, 3, new Date(s1.dueAt))
    const late = engine.review(s1, 3, new Date(Date.parse(s1.dueAt) + 20 * DAY))
    const intOnTime = Date.parse(onTime.dueAt) - Date.parse(s1.dueAt)
    const intLate = Date.parse(late.dueAt) - (Date.parse(s1.dueAt) + 20 * DAY)
    expect(intLate).toBeGreaterThan(intOnTime)
  })

  it('Again после изучения → lapses растёт, короткий интервал', () => {
    const s1 = engine.review(engine.newState(t0), 3, t0)
    const s2 = engine.review(s1, 3, new Date(s1.dueAt))
    const lapse = engine.review(s2, 1, new Date(s2.dueAt))
    expect(lapse.lapses).toBe(1)
    expect(Date.parse(lapse.dueAt) - Date.parse(s2.dueAt)).toBeLessThan(DAY)
  })

  it('форматирование интервалов', () => {
    expect(formatInterval(60_000)).toBe('1 мин')
    expect(formatInterval(3 * 3_600_000)).toBe('3 ч')
    expect(formatInterval(5 * DAY)).toBe('5 дн')
  })
})
