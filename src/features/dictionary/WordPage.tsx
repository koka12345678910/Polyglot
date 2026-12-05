import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { addDrafts, draftsForWord, ensureAutoDeck } from '@/data/services/cardService'
import { useProfile } from '@/app/profileContext'
import { DIMENSIONS } from '@/domain/mastery/mastery'
import { Badge, Button, Card, DraftBadge, Loading, Notice, Page, ProgressBar } from '@/shared/ui/kit'
import { Ruby } from '@/shared/ui/Ruby'
import { NoteBox } from './NoteBox'

const DIM_LABEL: Record<string, string> = { meaning: 'Значение', reading: 'Чтение', listening: 'На слух', usage: 'Употребление' }

export default function WordPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const w = await db.words.get(id)
    if (!w) return null
    const kanji = (await db.kanji.bulkGet(w.kanjiIds)).filter((k) => !!k)
    const progress = await db.skillProgress.get(`${profile.id}|${w.id}`)
    const pack = await db.packs.get(w.packId)
    const cards = await db.cards.where('sourceId').equals(w.id).filter((c) => c.profileId === profile.id).count()
    return { w, kanji, progress, pack, cards }
  }, [id, profile.id])
  const [added, setAdded] = useState<number | null>(null)

  if (data === undefined) return <Loading />
  if (data === null)
    return (
      <Page title="Слово не найдено" back="/library">
        <p>Возможно, пакет удалён.</p>
      </Page>
    )
  const { w, kanji, progress, pack, cards } = data
  const addCards = async () => {
    const deck = await ensureAutoDeck(profile, pack?.languageId ?? profile.activeLanguageId)
    setAdded(await addDrafts(profile, deck, draftsForWord(w)))
  }
  return (
    <Page title={w.spelling} back="/library">
      <Card>
        <p className="text-5xl">
          <Ruby text={w.spelling !== w.reading ? `{${w.spelling}|${w.reading}}` : w.spelling} />
        </p>
        <p className="mt-1 text-muted">
          <span lang="ja" className="ja">
            {w.reading}
          </span>
          {profile.romaji && w.romaji && <span> · {w.romaji}</span>}
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          <Badge>{w.level}</Badge>
          {w.pos.map((p) => (
            <Badge key={p}>{p}</Badge>
          ))}
          <DraftBadge status={w.status} />
          {w.retired && <Badge tone="bad">устарело</Badge>}
        </div>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Значения</h2>
        <ol className="list-decimal space-y-1 pl-5">
          {w.senses.map((s, i) => (
            <li key={i}>
              {s.ru}
              {s.note && <span className="text-sm text-muted"> — {s.note}</span>}
            </li>
          ))}
        </ol>
      </Card>
      {w.examples.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Примеры</h2>
          <ul className="space-y-2">
            {w.examples.map((e) => (
              <li key={e.ja}>
                <p className="text-lg">
                  <Ruby text={e.ja} />
                </p>
                <p className="text-sm text-muted">{e.ru}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {kanji.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Кандзи в слове</h2>
          <div className="flex flex-wrap gap-2">
            {kanji.map((k) => (
              <Link key={k!.id} to={`/library/kanji/${k!.id}`} className="rounded-xl border border-line px-3 py-2 text-center no-underline hover:border-gold">
                <span lang="ja" className="ja block text-3xl">
                  {k!.character}
                </span>
                <span className="text-xs text-muted">{k!.meaningsRu[0]}</span>
              </Link>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Значение слова не всегда равно сумме значений кандзи.</p>
        </Card>
      )}
      <Card>
        <h2 className="mb-2 font-semibold">Мастерство</h2>
        <div className="space-y-2">
          {DIMENSIONS.word.map((d) => {
            const v = progress?.dimensions[d]
            return (
              <div key={d}>
                <div className="flex justify-between text-sm">
                  <span>{DIM_LABEL[d]}</span>
                  <span className="text-muted">{v == null ? 'не проверено' : Math.round(v)}</span>
                </div>
                <ProgressBar value={v ?? 0} label={DIM_LABEL[d] ?? d} />
              </div>
            )
          })}
        </div>
        <div className="mt-3">
          {cards > 0 ? (
            <p className="text-sm text-muted">Карточек по слову: {cards}</p>
          ) : (
            <Button onClick={() => void addCards()}>Добавить в карточки</Button>
          )}
          {added !== null && <Notice tone="ok">Добавлено карточек: {added}</Notice>}
        </div>
      </Card>
      <NoteBox targetId={w.id} />
    </Page>
  )
}
