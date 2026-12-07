/**
 * Разметка учебного текста (без HTML):
 *   {漢字|かんじ}         — фуригана;
 *   [[表示|content.id]]   — ссылка на словарную статью (слово или кандзи);
 *                            внутри можно использовать фуригану: [[{学生|がくせい}|ja.n5.word.gakusei]].
 * Разбиение на слова задаётся явно автором (или подсказкой редактора и проверяется человеком),
 * а не наивно по пробелам — в японском их нет.
 */

export type RubyPart = { base: string; rt: string }
export type InlinePart = string | RubyPart
export type MarkupToken = InlinePart | { link: string; parts: InlinePart[] }

const RUBY_RE = /\{([^{}|]+)\|([^{}|]+)\}/g
const LINK_RE = /\[\[((?:\{[^{}|]+\|[^{}|]+\}|[^[\]{}|])+)\|([a-z0-9]+(?:\.[a-z0-9_-]+)+)\]\]/g

export function parseRubyParts(text: string): InlinePart[] {
  const out: InlinePart[] = []
  let last = 0
  for (const m of text.matchAll(RUBY_RE)) {
    const idx = m.index ?? 0
    if (idx > last) out.push(text.slice(last, idx))
    out.push({ base: m[1] as string, rt: m[2] as string })
    last = idx + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function parseMarkup(text: string): MarkupToken[] {
  const out: MarkupToken[] = []
  let last = 0
  for (const m of text.matchAll(LINK_RE)) {
    const idx = m.index ?? 0
    if (idx > last) out.push(...parseRubyParts(text.slice(last, idx)))
    out.push({ link: m[2] as string, parts: parseRubyParts(m[1] as string) })
    last = idx + m[0].length
  }
  if (last < text.length) out.push(...parseRubyParts(text.slice(last)))
  return out
}

/** Текст без разметки: {漢字|かんじ} → 漢字 (или чтение), [[X|id]] → X. */
export function stripMarkup(text: string, mode: 'base' | 'reading' = 'base'): string {
  return text
    .replace(LINK_RE, (_, inner: string) => inner)
    .replace(RUBY_RE, (_, base: string, rt: string) => (mode === 'base' ? base : rt))
}

/** ID, на которые ссылается текст. */
export function markupRefs(text: string): string[] {
  return [...text.matchAll(LINK_RE)].map((m) => m[2] as string)
}

/** Все ссылки разметки во вложенной структуре (строки любых полей). */
export function collectMarkupRefs(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    if (value.includes('[[')) out.push(...markupRefs(value))
  } else if (Array.isArray(value)) {
    for (const v of value) collectMarkupRefs(v, out)
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectMarkupRefs(v, out)
  }
  return out
}

export interface LinkCandidate {
  id: string
  spelling: string
  reading?: string
}

const JA_CHAR = /[぀-ヿ㐀-鿿豈-﫿々ー]/

/**
 * Подсказка для автора: расставить ссылки на слова словаря по самому длинному совпадению
 * написания. Уже размеченные ссылки не трогаются; фрагмент с фуриганой связывается,
 * только если его основа целиком совпадает со словом. Результат — черновик:
 * автор обязан проверить (омонимы, грамматические формы не распознаются).
 */
export function autoLink(text: string, words: readonly LinkCandidate[]): { text: string; added: number } {
  const bySpelling = new Map<string, string>()
  for (const w of words) {
    // Однобуквенная кана слишком часто совпадает с частицами и окончаниями
    if (w.spelling.length < 2 && !/[㐀-鿿]/.test(w.spelling)) continue
    if (!bySpelling.has(w.spelling)) bySpelling.set(w.spelling, w.id)
  }
  const lengths = [...new Set([...bySpelling.keys()].map((s) => s.length))].sort((a, b) => b - a)
  let added = 0

  const linkPlain = (s: string): string => {
    let out = ''
    let i = 0
    while (i < s.length) {
      let hit: string | null = null
      if (JA_CHAR.test(s[i]!)) {
        for (const len of lengths) {
          const cand = s.slice(i, i + len)
          if (cand.length === len && bySpelling.has(cand)) {
            hit = cand
            break
          }
        }
      }
      if (hit) {
        out += `[[${hit}|${bySpelling.get(hit)}]]`
        added++
        i += hit.length
      } else {
        out += s[i]
        i++
      }
    }
    return out
  }

  let result = ''
  let last = 0
  for (const m of text.matchAll(LINK_RE)) {
    const idx = m.index ?? 0
    result += linkSegment(text.slice(last, idx))
    result += m[0]
    last = idx + m[0].length
  }
  result += linkSegment(text.slice(last))
  return { text: result, added }

  function linkSegment(seg: string): string {
    let out = ''
    for (const p of parseRubyParts(seg)) {
      if (typeof p === 'string') out += linkPlain(p)
      else {
        const id = bySpelling.get(p.base)
        const raw = `{${p.base}|${p.rt}}`
        if (id) {
          out += `[[${raw}|${id}]]`
          added++
        } else out += raw
      }
    }
    return out
  }
}
