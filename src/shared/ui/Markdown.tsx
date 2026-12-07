/**
 * Ограниченный Markdown без HTML: абзацы, списки «- », **жирный**, фуригана {漢字|かな}.
 * Импортированный текст никогда не вставляется как HTML.
 */
import { Fragment, type ReactNode } from 'react'
import { Ruby } from './Ruby'

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = []
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  parts.forEach((part, i) => {
    if (!part) return
    const bold = part.startsWith('**') && part.endsWith('**') && part.length > 4
    const body = bold ? part.slice(2, -2) : part
    const content = /[぀-ヿ一-龯]|\{|\[\[/.test(body) ? <Ruby text={body} /> : body
    out.push(bold ? <strong key={`${keyBase}-${i}`}>{content}</strong> : <Fragment key={`${keyBase}-${i}`}>{content}</Fragment>)
  })
  return out
}

export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const blocks = text.split(/\n{2,}/)
  return (
    <div className={`space-y-3 leading-relaxed ${className}`}>
      {blocks.flatMap((block, bi) => {
        // Группируем подряд идущие строки «- » в список, остальные — в абзац
        const groups: { list: boolean; lines: string[] }[] = []
        for (const line of block.split('\n')) {
          const list = line.trim().startsWith('- ')
          const last = groups[groups.length - 1]
          if (last && last.list === list) last.lines.push(line)
          else groups.push({ list, lines: [line] })
        }
        return groups.map((g, gi) =>
          g.list ? (
            <ul key={`${bi}-${gi}`} className="list-disc space-y-1 pl-5">
              {g.lines.map((l, li) => (
                <li key={li}>{inline(l.trim().slice(2), `${bi}-${gi}-${li}`)}</li>
              ))}
            </ul>
          ) : (
            <p key={`${bi}-${gi}`}>
              {g.lines.map((l, li) => (
                <Fragment key={li}>
                  {li > 0 && <br />}
                  {inline(l, `${bi}-${gi}-${li}`)}
                </Fragment>
              ))}
            </p>
          ),
        )
      })}
    </div>
  )
}
