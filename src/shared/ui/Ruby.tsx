/**
 * Текст с фуриганой и словарными ссылками. Разметка контента: {漢字|かんじ}, [[表示|id]]
 * (см. content/markup.ts). Никакого HTML — разбираем строку и строим React-узлы.
 */
import { createContext, Fragment, useContext, type ReactNode } from 'react'
import { parseMarkup, type InlinePart } from '@/content/markup'
import { useFurigana } from '@/app/profileContext'
import { useWordPeek } from './wordPeekStore'

export { stripMarkup as stripRuby } from '@/content/markup'

/** Можно ли открывать словарные ссылки (в экзамене — нет: это подсказка). */
export const MarkupLinksContext = createContext(true)

function renderInline(parts: InlinePart[], show: boolean, keyPrefix: string): ReactNode[] {
  return parts.map((p, i) =>
    typeof p === 'string' ? (
      <Fragment key={`${keyPrefix}${i}`}>{p}</Fragment>
    ) : show ? (
      <ruby key={`${keyPrefix}${i}`}>
        {p.base}
        <rp>(</rp>
        <rt>{p.rt}</rt>
        <rp>)</rp>
      </ruby>
    ) : (
      <Fragment key={`${keyPrefix}${i}`}>{p.base}</Fragment>
    ),
  )
}

export function Ruby({ text, className, furigana }: { text: string; className?: string; furigana?: boolean }) {
  const pref = useFurigana()
  const linksEnabled = useContext(MarkupLinksContext)
  const open = useWordPeek((s) => s.open)
  const show = furigana ?? pref
  const nodes: ReactNode[] = parseMarkup(text).map((t, i) => {
    if (typeof t === 'string' || !('link' in t)) return renderInline([t], show, `${i}-`)
    const inner = renderInline(t.parts, show, `${i}-`)
    if (!linksEnabled) return <Fragment key={i}>{inner}</Fragment>
    const label = t.parts.map((p) => (typeof p === 'string' ? p : p.base)).join('')
    return (
      <button
        key={i}
        type="button"
        className="word-link"
        aria-label={`${label} — открыть в словаре`}
        onClick={(e) => {
          e.stopPropagation()
          open(t.link)
        }}
      >
        {inner}
      </button>
    )
  })
  return (
    <span lang="ja" className={className ? `ja ${className}` : 'ja'}>
      {nodes}
    </span>
  )
}

/** Текст, где японские фрагменты могут содержать разметку (смешанный русский/японский). */
export function MixedText({ text }: { text: string }) {
  if (!text.includes('{') && !text.includes('[[')) return <>{text}</>
  return <Ruby text={text} />
}

/** Разбор только фуриганы (ссылки разворачиваются в свой текст). */
export function parseRuby(text: string): InlinePart[] {
  return parseMarkup(text).flatMap((t) => (typeof t === 'string' || !('link' in t) ? [t] : t.parts))
}
