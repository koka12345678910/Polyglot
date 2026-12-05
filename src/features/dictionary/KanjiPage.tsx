import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { addDrafts, draftsForKanji, ensureAutoDeck } from '@/data/services/cardService'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, Card, DraftBadge, Loading, Notice, Page } from '@/shared/ui/kit'
import { Ruby } from '@/shared/ui/Ruby'
import { NoteBox } from './NoteBox'

export default function KanjiPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const k = await db.kanji.get(id)
    if (!k) return null
    const words = (await db.words.bulkGet(k.wordIds)).filter((w) => !!w)
    const similar = await db.kanji.where('character').anyOf(k.similar).toArray()
    const pack = await db.packs.get(k.packId)
    const hasCard = (await db.cards.where('sourceId').equals(k.id).filter((c) => c.profileId === profile.id).count()) > 0
    return { k, words, similar, pack, hasCard }
  }, [id, profile.id])
  const [added, setAdded] = useState<number | null>(null)
  if (data === undefined) return <Loading />
  if (data === null)
    return (
      <Page title="Кандзи не найден" back="/library?tab=kanji">
        <p>Возможно, пакет удалён.</p>
      </Page>
    )
  const { k, words, similar, pack, hasCard } = data
  return (
    <Page title={`Кандзи ${k.character}`} back="/library?tab=kanji">
      <Card className="text-center">
        <p lang="ja" className="ja text-8xl leading-tight">
          {k.character}
        </p>
        <p className="mt-2 text-xl">{k.meaningsRu.join(', ')}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-1">
          <Badge>{k.level}</Badge>
          <Badge>{k.strokes} черт</Badge>
          {k.radical && <Badge>ключ {k.radical}</Badge>}
          <DraftBadge status={k.status} />
        </div>
      </Card>
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <dt className="text-muted">Он-ёми</dt>
          <dd lang="ja" className="ja">
            {k.onyomi.join('、') || '—'}
          </dd>
          <dt className="text-muted">Кун-ёми</dt>
          <dd lang="ja" className="ja">
            {k.kunyomi.join('、') || '—'}
          </dd>
          {k.components.length > 0 && (
            <>
              <dt className="text-muted">Компоненты</dt>
              <dd lang="ja" className="ja">
                {k.components.join(' + ')}
              </dd>
            </>
          )}
          {k.mnemonicRu && (
            <>
              <dt className="text-muted">Подсказка</dt>
              <dd>{k.mnemonicRu}</dd>
            </>
          )}
        </dl>
        <p className="mt-3 text-xs text-muted">Чтения учим в составе слов: редкие чтения вне контекста не обязательны.</p>
        <p className="mt-1 text-xs text-muted">Анимация порядка черт появится вместе с данными KanjiVG (P1).</p>
      </Card>
      {words.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Слова</h2>
          <ul className="space-y-1">
            {words.map((w) => (
              <li key={w!.id}>
                <Link to={`/library/word/${w!.id}`} className="flex gap-3 no-underline hover:text-gold">
                  <Ruby text={`{${w!.spelling}|${w!.reading}}`} className="text-lg" />
                  <span className="text-muted">{w!.senses[0]?.ru}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {k.similar.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Похожие символы</h2>
          <div className="flex gap-3 text-3xl">
            {k.similar.map((ch) => {
              const s = similar.find((x) => x.character === ch)
              return s ? (
                <Link key={ch} to={`/library/kanji/${s.id}`} lang="ja" className="ja no-underline hover:text-gold">
                  {ch}
                </Link>
              ) : (
                <span key={ch} lang="ja" className="ja text-muted">
                  {ch}
                </span>
              )
            })}
          </div>
        </Card>
      )}
      {!hasCard && (
        <Button
          onClick={async () => {
            const deck = await ensureAutoDeck(profile, pack?.languageId ?? profile.activeLanguageId)
            setAdded(await addDrafts(profile, deck, draftsForKanji(k)))
          }}
        >
          Добавить в карточки
        </Button>
      )}
      {added !== null && <Notice tone="ok">Добавлено карточек: {added}</Notice>}
      <NoteBox targetId={k.id} />
    </Page>
  )
}
