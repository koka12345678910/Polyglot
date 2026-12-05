/**
 * Текст с фуриганой. Разметка контента: {漢字|かんじ}. Никакого HTML —
 * разбираем строку и строим React-узлы.
 */
import { Fragment, type ReactNode } from 'react'
import { useFurigana } from '@/app/profileContext'

const RUBY_RE = /\{([^{}|]+)\|([^{}|]+)\}/g

export function parseRuby(text: string): ({ base: string; rt: string } | string)[] {
  const out: ({ base: string; rt: string } | string)[] = []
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

/** Убрать разметку фуриганы: {漢字|かんじ} → 漢字 (или чтение). */
export function stripRuby(text: string, mode: 'base' | 'reading' = 'base'): string {
  return text.replace(RUBY_RE, (_, base: string, rt: string) => (mode === 'base' ? base : rt))
}

export function Ruby({ text, className, furigana }: { text: string; className?: string; furigana?: boolean }) {
  const pref = useFurigana()
  const show = furigana ?? pref
  const parts = parseRuby(text)
  const nodes: ReactNode[] = parts.map((p, i) =>
    typeof p === 'string' ? (
      <Fragment key={i}>{p}</Fragment>
    ) : show ? (
      <ruby key={i}>
        {p.base}
        <rp>(</rp>
        <rt>{p.rt}</rt>
        <rp>)</rp>
      </ruby>
    ) : (
      <Fragment key={i}>{p.base}</Fragment>
    ),
  )
  return (
    <span lang="ja" className={className ? `ja ${className}` : 'ja'}>
      {nodes}
    </span>
  )
}

/** Текст, где японские фрагменты могут содержать разметку фуриганы (смешанный русский/японский). */
export function MixedText({ text }: { text: string }) {
  if (!text.includes('{')) return <>{text}</>
  return <Ruby text={text} />
}
