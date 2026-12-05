/** Страница грамматического пункта или функции частицы. */
import { Link, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { Badge, Card, DraftBadge, LinkButton, Loading, Page } from '@/shared/ui/kit'
import { Markdown } from '@/shared/ui/Markdown'
import { Ruby } from '@/shared/ui/Ruby'
import type { Example } from '@/content/schema'
import { NoteBox } from './NoteBox'

const REGISTER: Record<string, string> = { neutral: 'нейтральный', polite: 'вежливый', casual: 'разговорный', formal: 'официальный', written: 'письменный' }

export default function GrammarPage() {
  const { id = '' } = useParams()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const g = await db.grammar.get(id)
    if (g) return { kind: 'grammar' as const, g, skill: await db.skills.get(g.skillId) }
    const p = await db.particles.get(id)
    if (p) return { kind: 'particle' as const, p, skill: await db.skills.get(p.skillId) }
    return null
  }, [id])
  if (data === undefined) return <Loading />
  if (data === null)
    return (
      <Page title="Не найдено" back="/library?tab=grammar">
        <p>Пункт не найден в установленных пакетах.</p>
      </Page>
    )

  const skillLink = data.skill && (
    <div className="grid grid-cols-2 gap-2">
      <LinkButton to={`/skills/${data.skill.id}`}>Навык и прогресс</LinkButton>
      <LinkButton to={`/practice/skill/${data.skill.id}`} variant="primary">
        Практика
      </LinkButton>
    </div>
  )

  if (data.kind === 'particle') {
    const p = data.p
    return (
      <Page title={`Частица ${p.particle}`} back="/library?tab=particles">
        <Card>
          <p lang="ja" className="ja text-5xl text-gold">
            {p.particle}
          </p>
          <p className="mt-1 text-xl">{p.function}</p>
          <div className="mt-2 flex gap-1">
            <Badge>{p.level}</Badge>
            <DraftBadge status={p.status} />
          </div>
        </Card>
        <Card>
          <Markdown text={p.explanation} />
          {p.restrictions && <Markdown text={p.restrictions} className="mt-3 text-sm text-muted" />}
        </Card>
        <Examples items={p.examples} />
        {p.contrasts.length > 0 && <Contrasts items={p.contrasts} />}
        {skillLink}
        <NoteBox targetId={p.id} />
      </Page>
    )
  }

  const g = data.g
  return (
    <Page title={g.meaningRu} back="/library?tab=grammar">
      <Card>
        <p className="text-2xl">
          <Ruby text={g.pattern} />
        </p>
        <p className="mt-1">{g.meaningRu}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          <Badge>{g.level}</Badge>
          <Badge>регистр: {REGISTER[g.register] ?? g.register}</Badge>
          <DraftBadge status={g.status} />
        </div>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Образование</h2>
        <Markdown text={g.formation} />
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Употребление</h2>
        <Markdown text={g.usage} />
        {g.restrictions && (
          <>
            <h3 className="mb-1 mt-3 font-semibold">Ограничения и исключения</h3>
            <Markdown text={g.restrictions} />
          </>
        )}
      </Card>
      <Examples items={g.examples} />
      {g.contrasts.length > 0 && <Contrasts items={g.contrasts} />}
      {g.commonErrors.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Типичные ошибки</h2>
          <ul className="space-y-3">
            {g.commonErrors.map((e) => (
              <li key={e.wrong}>
                <p className="text-bad">
                  ✗ <Ruby text={e.wrong} />
                </p>
                <p className="text-ok">
                  ✓ <Ruby text={e.right} />
                </p>
                <p className="text-sm text-muted">{e.note}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {skillLink}
      <NoteBox targetId={g.id} />
    </Page>
  )
}

function Examples({ items }: { items: Example[] }) {
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Примеры</h2>
      <ul className="space-y-3">
        {items.map((e) => (
          <li key={e.ja}>
            <p className="text-lg">
              <Ruby text={e.ja} />
            </p>
            <p className="text-sm text-muted">{e.ru}</p>
            {e.note && <p className="text-xs">{e.note}</p>}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Contrasts({ items }: { items: { withId?: string; note: string }[] }) {
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Сравнение</h2>
      <ul className="space-y-2">
        {items.map((c) => (
          <li key={c.note}>
            <Markdown text={c.note} />
            {c.withId && (
              <Link to={`/library/grammar/${c.withId}`} className="text-sm text-gold underline">
                Открыть связанное правило
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
