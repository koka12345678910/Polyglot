/**
 * Проверка ответов. Нормализация выбирается по типу задания и НЕ стирает
 * смыслоразличительные признаки: っ/つ, ー и долгие гласные, дакутэн, частицы.
 */
import type { Exercise } from '@/content/schema'
import { hasLatin, romajiToHiragana } from './romaji'

export type NormalizeMode = 'ja' | 'ru' | 'kana'

// Пунктуация, которую безопасно игнорировать в конце/внутри ответа.
const JA_PUNCT = /[。、．，,.!?！？「」『』（）()・\s\u3000]/g
const RU_PUNCT = /[.,!?;:«»"'()—–-]/g

export function normalizeAnswer(raw: string, mode: NormalizeMode): string {
  // NFKC приводит полуширинную катакану и полноширинную латиницу к канону;
  // дакутэн при этом композируется (か+゛→が), а не удаляется.
  let s = raw.normalize('NFKC').trim()
  if (mode === 'kana') {
    if (hasLatin(s)) s = romajiToHiragana(s)
    return s.replace(JA_PUNCT, '')
  }
  if (mode === 'ja') {
    // Ответ, набранный целиком латиницей (нет японской раскладки), читаем как ромадзи.
    // Смешанный ввод не трогаем: латиница внутри японского ответа может быть значимой.
    if (/^[a-z' -]+$/i.test(s)) s = romajiToHiragana(s)
    return s.replace(JA_PUNCT, '')
  }
  // ru: регистр и ё/е не смыслоразличительны для проверки перевода
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(RU_PUNCT, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function textModeFor(ex: Exercise): NormalizeMode {
  switch (ex.type) {
    case 'kana_typing':
      return 'kana'
    case 'translation':
      return ex.payload.direction === 'ja-ru' ? 'ru' : 'ja'
    default:
      return 'ja'
  }
}

export type UserAnswer =
  | { kind: 'choice'; id: string }
  | { kind: 'multi'; ids: string[] }
  | { kind: 'text'; value: string }
  | { kind: 'order'; ids: string[] }
  | { kind: 'pairs'; pairs: [string, string][] }
  | { kind: 'self'; rating: 'again' | 'hard' | 'good' }

export type Outcome = 'correct' | 'incorrect' | 'self_assessed'

export interface GradeResult {
  outcome: Outcome
  /** Правильные варианты для показа после ответа. */
  expected: string[]
  /** Для самооценки: оценка пользователя, не объективный mastery. */
  selfRating?: 'again' | 'hard' | 'good'
}

const sameSet = (a: readonly string[], b: readonly string[]) => {
  const sa = new Set(a)
  return sa.size === new Set(b).size && [...sa].every((x) => b.includes(x))
}

function optionText(options: readonly { id: string; text: string }[], id: string): string {
  return options.find((o) => o.id === id)?.text ?? id
}

export function grade(ex: Exercise, answer: UserAnswer): GradeResult {
  const wrong = (expected: string[]): GradeResult => ({ outcome: 'incorrect', expected })
  const right = (expected: string[]): GradeResult => ({ outcome: 'correct', expected })

  switch (ex.type) {
    case 'single_choice':
    case 'kanji_recognition':
    case 'reading_comprehension':
    case 'listening_comprehension': {
      const expected = [optionText(ex.payload.options, ex.answerSpec.correctId)]
      return answer.kind === 'choice' && answer.id === ex.answerSpec.correctId ? right(expected) : wrong(expected)
    }
    case 'particle_contrast': {
      const expected = ex.answerSpec.correctIds.map((id) => optionText(ex.payload.options, id))
      return answer.kind === 'choice' && ex.answerSpec.correctIds.includes(answer.id) ? right(expected) : wrong(expected)
    }
    case 'multiple_choice': {
      const expected = ex.answerSpec.correctIds.map((id) => optionText(ex.payload.options, id))
      return answer.kind === 'multi' && sameSet(answer.ids, ex.answerSpec.correctIds) ? right(expected) : wrong(expected)
    }
    case 'fill_blank':
    case 'conjugation':
    case 'translation':
    case 'kana_typing':
    case 'dictation': {
      const expected = ex.answerSpec.accepted
      if (answer.kind !== 'text') return wrong(expected)
      const mode = textModeFor(ex)
      const given = normalizeAnswer(answer.value, mode)
      if (!given) return wrong(expected)
      const ok = ex.answerSpec.accepted.some((acc) => normalizeAnswer(acc, mode) === given)
      return ok ? right(expected) : wrong(expected)
    }
    case 'reorder': {
      const byId = new Map(ex.payload.tokens.map((t) => [t.id, t.text]))
      const expected = ex.answerSpec.orders.map((o) => o.map((id) => byId.get(id) ?? id).join(''))
      if (answer.kind !== 'order') return wrong(expected)
      // Принимаем и любой порядок, дающий тот же текст (одинаковые токены).
      const givenText = answer.ids.map((id) => byId.get(id) ?? '').join('')
      const ok = ex.answerSpec.orders.some(
        (o) => o.length === answer.ids.length && (o.every((id, i) => id === answer.ids[i]) || o.map((id) => byId.get(id)).join('') === givenText),
      )
      return ok ? right(expected) : wrong(expected)
    }
    case 'matching': {
      const l = new Map(ex.payload.left.map((t) => [t.id, t.text]))
      const r = new Map(ex.payload.right.map((t) => [t.id, t.text]))
      const expected = ex.answerSpec.pairs.map(([a, b]) => `${l.get(a)} — ${r.get(b)}`)
      if (answer.kind !== 'pairs') return wrong(expected)
      const key = (p: readonly [string, string]) => `${p[0]}→${p[1]}`
      const ok = sameSet(answer.pairs.map(key), ex.answerSpec.pairs.map(key))
      return ok ? right(expected) : wrong(expected)
    }
    case 'speaking_self': {
      return {
        outcome: 'self_assessed',
        expected: ex.payload.modelAnswers,
        selfRating: answer.kind === 'self' ? answer.rating : 'again',
      }
    }
  }
}

/** Человекочитаемый ответ для журнала ошибок: тексты вариантов, а не их ID. */
export function describeAnswer(ex: Exercise, a: UserAnswer): string {
  const options: readonly { id: string; text: string }[] =
    ex.type === 'reorder' ? ex.payload.tokens : 'options' in ex.payload ? ex.payload.options : []
  const label = (id: string) => optionText(options, id)
  switch (a.kind) {
    case 'choice':
      return label(a.id)
    case 'multi':
      return a.ids.map(label).join(', ')
    case 'text':
      return a.value
    case 'order':
      return a.ids.map(label).join('')
    case 'pairs': {
      if (ex.type !== 'matching') return a.pairs.map((p) => p.join(' — ')).join(', ')
      const l = (id: string) => optionText(ex.payload.left, id)
      const r = (id: string) => optionText(ex.payload.right, id)
      return a.pairs.map(([x, y]) => `${l(x)} — ${r(y)}`).join(', ')
    }
    case 'self':
      return `самооценка: ${a.rating}`
  }
}

/** Эталонные ответы задания (для разбора после экзамена). */
export function expectedAnswers(ex: Exercise): string[] {
  return grade(ex, { kind: 'text', value: '' }).expected
}
