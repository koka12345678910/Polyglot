import { describe, expect, it } from 'vitest'
import { exerciseSchema, type Exercise } from '@/content/schema'
import { describeAnswer, grade, normalizeAnswer } from '@/domain/learning/grading'
import { romajiToHiragana } from '@/domain/learning/romaji'

const base = { skillIds: ['ja.n5.skill.x'], level: 'N5', prompt: 'p', explanation: 'e', dimensions: ['production'] }
const ex = (o: Record<string, unknown>) => exerciseSchema.parse({ id: 'ja.test.ex', ...base, ...o }) as Exercise

describe('Нормализация', () => {
  it('убирает пунктуацию и пробелы, но не стирает っ/つ, ー, дакутэн', () => {
    expect(normalizeAnswer(' がくせい。', 'ja')).toBe('がくせい')
    expect(normalizeAnswer('きって', 'ja')).not.toBe(normalizeAnswer('きつて', 'ja'))
    expect(normalizeAnswer('ビール', 'ja')).not.toBe(normalizeAnswer('ビル', 'ja'))
    expect(normalizeAnswer('がくせい', 'ja')).not.toBe(normalizeAnswer('かくせい', 'ja'))
    expect(normalizeAnswer('おばあさん', 'ja')).not.toBe(normalizeAnswer('おばさん', 'ja'))
  })
  it('NFKC: комбинирующий дакутэн и полуширинная катакана приводятся к канону', () => {
    expect(normalizeAnswer('が', 'ja')).toBe('が')
    expect(normalizeAnswer('ｶﾞｸｾｲ', 'ja')).toBe('ガクセイ')
  })
  it('русский: регистр, ё/е, пунктуация', () => {
    expect(normalizeAnswer('Учитель пьёт чай.', 'ru')).toBe(normalizeAnswer('учитель пьет чай', 'ru'))
  })
  it('японский ответ, набранный ромадзи целиком, конвертируется; смешанный — нет', () => {
    expect(normalizeAnswer('jaarimasen', 'ja')).toBe('じゃありません')
    expect(normalizeAnswer('kitte', 'ja')).not.toBe(normalizeAnswer('kite', 'ja'))
    expect(normalizeAnswer('Tシャツ', 'ja')).toBe('Tシャツ')
  })
})

describe('Ромадзи → хирагана', () => {
  it.each([
    ['gakusei', 'がくせい'],
    ['ocha', 'おちゃ'],
    ['kitte', 'きって'],
    ['nihon', 'にほん'],
    ['konnichiha', 'こんにちは'],
    ["kin'en", 'きんえん'],
    ['shinbun', 'しんぶん'],
    ['matcha', 'まっちゃ'],
  ])('%s → %s', (r, k) => expect(romajiToHiragana(r)).toBe(k))
})

describe('Проверка ответов', () => {
  it('T14: два допустимых ответа принимаются оба', () => {
    const e = ex({ type: 'kana_typing', payload: { display: '日本' }, answerSpec: { accepted: ['にほん', 'にっぽん'] } })
    expect(grade(e, { kind: 'text', value: 'にほん' }).outcome).toBe('correct')
    expect(grade(e, { kind: 'text', value: 'にっぽん' }).outcome).toBe('correct')
    expect(grade(e, { kind: 'text', value: 'nippon' }).outcome).toBe('correct')
    expect(grade(e, { kind: 'text', value: 'にぽん' }).outcome).toBe('incorrect')
  })
  it('маленькая ゃ значима', () => {
    const e = ex({ type: 'kana_typing', payload: { display: 'お茶' }, answerSpec: { accepted: ['おちゃ'] } })
    expect(grade(e, { kind: 'text', value: 'おちや' }).outcome).toBe('incorrect')
  })
  it('частица: несколько допустимых (に/へ)', () => {
    const e = ex({
      type: 'particle_contrast',
      payload: { sentence: '学校＿＿行きます。', options: [{ id: 'ni', text: 'に' }, { id: 'he', text: 'へ' }, { id: 'o', text: 'を' }] },
      answerSpec: { correctIds: ['ni', 'he'] },
    })
    expect(grade(e, { kind: 'choice', id: 'ni' }).outcome).toBe('correct')
    expect(grade(e, { kind: 'choice', id: 'he' }).outcome).toBe('correct')
    expect(grade(e, { kind: 'choice', id: 'o' }).outcome).toBe('incorrect')
    expect(describeAnswer(e, { kind: 'choice', id: 'o' })).toBe('を')
  })
  it('порядок слов: несколько допустимых порядков', () => {
    const e = ex({
      type: 'reorder',
      payload: { tokens: [{ id: 'a', text: '私は' }, { id: 'b', text: '水を' }, { id: 'c', text: '飲みます' }] },
      answerSpec: { orders: [['a', 'b', 'c'], ['b', 'a', 'c']] },
    })
    expect(grade(e, { kind: 'order', ids: ['a', 'b', 'c'] }).outcome).toBe('correct')
    expect(grade(e, { kind: 'order', ids: ['b', 'a', 'c'] }).outcome).toBe('correct')
    expect(grade(e, { kind: 'order', ids: ['c', 'a', 'b'] }).outcome).toBe('incorrect')
  })
  it('сопоставление и множественный выбор', () => {
    const m = ex({
      type: 'matching',
      payload: { left: [{ id: 'l1', text: '水' }, { id: 'l2', text: '人' }], right: [{ id: 'r1', text: 'вода' }, { id: 'r2', text: 'человек' }] },
      answerSpec: { pairs: [['l1', 'r1'], ['l2', 'r2']] },
    })
    expect(grade(m, { kind: 'pairs', pairs: [['l2', 'r2'], ['l1', 'r1']] }).outcome).toBe('correct')
    expect(grade(m, { kind: 'pairs', pairs: [['l1', 'r2'], ['l2', 'r1']] }).outcome).toBe('incorrect')
    const mc = ex({ type: 'multiple_choice', payload: { options: [{ id: 'a', text: 'a' }, { id: 'b', text: 'b' }, { id: 'c', text: 'c' }] }, answerSpec: { correctIds: ['a', 'c'] } })
    expect(grade(mc, { kind: 'multi', ids: ['c', 'a'] }).outcome).toBe('correct')
    expect(grade(mc, { kind: 'multi', ids: ['a'] }).outcome).toBe('incorrect')
  })
  it('перевод ja→ru принимает варианты с ё/е и регистром', () => {
    const e = ex({ type: 'translation', payload: { text: '水を飲みます', direction: 'ja-ru' }, answerSpec: { accepted: ['Пью воду'] } })
    expect(grade(e, { kind: 'text', value: 'пью воду.' }).outcome).toBe('correct')
  })
  it('самооценка речи не выдаётся за объективную оценку', () => {
    const e = ex({ type: 'speaking_self', payload: { situation: 's', modelAnswers: ['はい'] }, answerSpec: { selfAssessed: true } })
    expect(grade(e, { kind: 'self', rating: 'good' })).toMatchObject({ outcome: 'self_assessed', selfRating: 'good' })
  })
  it('пустой ответ — неверный', () => {
    const e = ex({ type: 'fill_blank', payload: { before: 'a', after: 'b' }, answerSpec: { accepted: ['です'] } })
    expect(grade(e, { kind: 'text', value: '  。' }).outcome).toBe('incorrect')
  })
})

describe('Безопасность схемы', () => {
  it('HTML в тексте отклоняется', () => {
    expect(() => ex({ type: 'single_choice', prompt: '<img src=x onerror=alert(1)>', payload: { options: [{ id: 'a', text: 'a' }, { id: 'b', text: 'b' }] }, answerSpec: { correctId: 'a' } })).toThrow()
  })
})
