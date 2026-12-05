import { useState } from 'react'
import { Link } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { createDeck, todayCounts } from '@/data/services/cardService'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, Card, Empty, ErrorBox, Field, inputClass, LinkButton, Loading, Page } from '@/shared/ui/kit'

export default function CardsPage() {
  const profile = useProfile()
  const decks = useLiveQuery(async () => {
    const db = getDb()
    const list = await db.decks.where('profileId').equals(profile.id).toArray()
    return Promise.all(
      list.map(async (d) => ({
        deck: d,
        total: await db.cards.where('deckId').equals(d.id).count(),
        counts: await todayCounts(profile, d.id),
      })),
    )
  }, [profile])
  const all = useLiveQuery(() => todayCounts(profile, null), [profile])
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!decks || !all) return <Loading />
  return (
    <Page title="Карточки">
      <Card>
        <p className="text-lg font-semibold">Все колоды</p>
        <p className="text-sm text-muted">
          К повторению: {all.due} · новых доступно: {all.newAvailable} · лимит новых в день: {profile.dailyNewLimit}
        </p>
        <LinkButton to="/cards/review" variant="primary" className="mt-3 w-full">
          Начать повторение
        </LinkButton>
      </Card>

      {decks.length === 0 ? (
        <Empty title="Колод пока нет">Пройдите урок — слова и кандзи попадут в колоду автоматически. Или создайте свою колоду ниже.</Empty>
      ) : (
        <ul className="space-y-2">
          {decks.map(({ deck, total, counts }) => (
            <li key={deck.id}>
              <Link to={`/cards/deck/${deck.id}`} className="block rounded-2xl border border-line bg-surface p-4 no-underline hover:border-gold">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{deck.title}</span>
                  {deck.auto && <Badge>авто</Badge>}
                </div>
                <p className="mt-1 text-sm text-muted">
                  Всего {total} · к повторению {counts.due} · новых {counts.newAvailable}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Card>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            createDeck(profile, title, profile.activeLanguageId)
              .then(() => setTitle(''))
              .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Ошибка'))
          }}
        >
          <Field label="Новая колода">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Слова из аниме" maxLength={80} />
          </Field>
          {error && <ErrorBox>{error}</ErrorBox>}
          <Button type="submit" disabled={!title.trim()}>
            Создать колоду
          </Button>
        </form>
      </Card>
    </Page>
  )
}
