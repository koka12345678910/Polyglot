import { useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { z } from 'zod'
import { getDb } from '@/data/db'
import { addManualCard, deleteCard, setSuspended, updateCardText } from '@/data/services/cardService'
import type { CardRecord } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { parseCsv, toCsv } from '@/shared/lib/csv'
import { downloadBytes, readFileBytes } from '@/platform/storage'
import { Badge, Button, Card, Empty, ErrorBox, Field, inputClass, LinkButton, Loading, Notice, Page } from '@/shared/ui/kit'
import { MixedText } from '@/shared/ui/Ruby'

type Filter = 'all' | 'due' | 'new' | 'suspended'
type Sort = 'due' | 'created' | 'front'

const importSchema = z.array(
  z.object({
    front: z.string().min(1).max(500),
    back: z.string().min(1).max(1000),
    extra: z.string().max(1000).optional(),
    tags: z.array(z.string().max(40)).max(20).optional(),
  }),
).max(5000)

export default function DeckPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const navigate = useNavigate()
  const deck = useLiveQuery(() => getDb().decks.get(id).then((d) => d ?? null), [id])
  const cards = useLiveQuery(() => getDb().cards.where('deckId').equals(id).toArray(), [id])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('due')
  const [editing, setEditing] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const visible = useMemo(() => {
    if (!cards) return []
    const now = new Date().toISOString()
    const needle = q.trim().toLowerCase()
    return cards
      .filter((c) => {
        if (filter === 'due' && !(c.isNew === 0 && c.dueAt <= now && c.suspended === 0)) return false
        if (filter === 'new' && c.isNew !== 1) return false
        if (filter === 'suspended' && c.suspended !== 1) return false
        if (!needle) return true
        return [c.front, c.back, c.extra, ...c.tags].some((s) => s.toLowerCase().includes(needle))
      })
      .sort((a, b) => (sort === 'due' ? a.dueAt.localeCompare(b.dueAt) : sort === 'created' ? b.createdAt.localeCompare(a.createdAt) : a.front.localeCompare(b.front, 'ja')))
  }, [cards, q, filter, sort])

  if (deck === undefined || cards === undefined) return <Loading />
  if (deck === null)
    return (
      <Page title="Колода не найдена" back="/cards">
        <LinkButton to="/cards">К колодам</LinkButton>
      </Page>
    )

  const exportAs = (fmt: 'csv' | 'json') => {
    const rows = cards.map((c) => ({ front: c.front, back: c.back, extra: c.extra, tags: c.tags }))
    const base = deck.title.replace(/[^\p{L}\p{N}_-]+/gu, '_')
    if (fmt === 'json') downloadBytes(JSON.stringify(rows, null, 2), `${base}.json`, 'application/json')
    else downloadBytes(toCsv([['front', 'back', 'extra', 'tags'], ...rows.map((r) => [r.front, r.back, r.extra, r.tags.join(' ')])]), `${base}.csv`, 'text/csv')
  }

  const importFile = async (file: File) => {
    setMsg(null)
    if (file.size > 5 * 1024 * 1024) return setMsg({ tone: 'err', text: 'Файл больше 5 МБ' })
    const text = new TextDecoder().decode(await readFileBytes(file))
    let items: { front: string; back: string; extra?: string; tags?: string[] }[]
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = importSchema.safeParse(JSON.parse(text))
        if (!parsed.success) return setMsg({ tone: 'err', text: 'JSON не соответствует формату [{front, back, extra?, tags?}]' })
        items = parsed.data
      } else {
        const rows = parseCsv(text)
        const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? []
        const hasHeader = header.includes('front') && header.includes('back')
        const fi = hasHeader ? header.indexOf('front') : 0
        const bi = hasHeader ? header.indexOf('back') : 1
        const ei = hasHeader ? header.indexOf('extra') : 2
        const ti = hasHeader ? header.indexOf('tags') : 3
        items = rows
          .slice(hasHeader ? 1 : 0)
          .map((r) => ({ front: r[fi] ?? '', back: r[bi] ?? '', extra: ei >= 0 ? r[ei] : '', tags: ti >= 0 && r[ti] ? r[ti]!.split(/\s+/).filter(Boolean) : [] }))
          .filter((r) => r.front.trim() && r.back.trim())
      }
    } catch {
      return setMsg({ tone: 'err', text: 'Не удалось прочитать файл' })
    }
    let added = 0
    for (const it of items) added += await addManualCard(profile, deck, it.front, it.back, it.extra ?? '', it.tags ?? [])
    setMsg({ tone: 'ok', text: `Импортировано карточек: ${added} из ${items.length}` })
  }

  return (
    <Page title={deck.title} back="/cards">
      <div className="grid grid-cols-2 gap-2">
        <LinkButton to={`/cards/review?deck=${deck.id}`} variant="primary">
          Повторять
        </LinkButton>
        <Button onClick={() => fileRef.current?.click()}>Импорт CSV/JSON</Button>
        <Button onClick={() => exportAs('csv')}>Экспорт CSV</Button>
        <Button onClick={() => exportAs('json')}>Экспорт JSON</Button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.json,.txt,text/csv,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void importFile(f)
        }}
      />
      {msg && (msg.tone === 'ok' ? <Notice tone="ok">{msg.text}</Notice> : <ErrorBox>{msg.text}</ErrorBox>)}

      <NewCardForm onAdd={async (f, b, x) => { await addManualCard(profile, deck, f, b, x) }} />

      <div className="space-y-2">
        <input className={inputClass} placeholder="Поиск по карточкам" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск по карточкам" />
        <div className="flex flex-wrap gap-2">
          {(['all', 'due', 'new', 'suspended'] as Filter[]).map((f) => (
            <Button key={f} variant={filter === f ? 'primary' : 'secondary'} onClick={() => setFilter(f)} aria-pressed={filter === f} className="min-h-9 px-3 text-sm">
              {{ all: 'Все', due: 'К повторению', new: 'Новые', suspended: 'Приостановленные' }[f]}
            </Button>
          ))}
          <select className={`${inputClass} !w-auto`} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Сортировка">
            <option value="due">По сроку</option>
            <option value="created">Сначала новые</option>
            <option value="front">По алфавиту</option>
          </select>
        </div>
      </div>

      {visible.length === 0 ? (
        <Empty title="Карточек нет">Измените фильтр или добавьте карточку.</Empty>
      ) : (
        <ul className="space-y-2">
          {visible.slice(0, 300).map((c) =>
            editing === c.id ? (
              <EditRow key={c.id} card={c} onDone={() => setEditing(null)} />
            ) : (
              <li key={c.id} className="rounded-2xl border border-line bg-surface p-3">
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <p className="text-lg">
                      <MixedText text={c.front} />
                    </p>
                    <p className="text-muted">
                      <MixedText text={c.back} />
                    </p>
                    <p className="mt-1 flex flex-wrap gap-1 text-xs text-muted">
                      {c.isNew ? <Badge tone="gold">новая</Badge> : <span>след. {new Date(c.dueAt).toLocaleDateString('ru-RU')}</span>}
                      {c.suspended === 1 && <Badge>приостановлена</Badge>}
                      <Badge>{c.kind}</Badge>
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button className="min-h-9 px-3 text-sm" onClick={() => setEditing(c.id)}>
                    Изменить
                  </Button>
                  <Button className="min-h-9 px-3 text-sm" onClick={() => void setSuspended(c.id, c.suspended !== 1)}>
                    {c.suspended === 1 ? 'Возобновить' : 'Приостановить'}
                  </Button>
                  <Button
                    variant="danger"
                    className="min-h-9 px-3 text-sm"
                    onClick={() => {
                      if (window.confirm('Удалить карточку? История повторений сохранится, расписание будет потеряно.')) void deleteCard(c.id)
                    }}
                  >
                    Удалить
                  </Button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {visible.length > 300 && <p className="text-center text-sm text-muted">Показаны первые 300 — уточните поиск.</p>}
      <Button variant="ghost" onClick={() => navigate('/cards')}>
        ← К колодам
      </Button>
    </Page>
  )
}

function NewCardForm({ onAdd }: { onAdd: (front: string, back: string, extra: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [extra, setExtra] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!open)
    return (
      <Button block onClick={() => setOpen(true)}>
        + Новая карточка
      </Button>
    )
  return (
    <Card>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          onAdd(front, back, extra)
            .then(() => {
              setFront('')
              setBack('')
              setExtra('')
            })
            .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Ошибка'))
        }}
      >
        <Field label="Лицевая сторона" hint="Фуригана: {漢字|かんじ}">
          <input className={`${inputClass} ja`} lang="ja" value={front} onChange={(e) => setFront(e.target.value)} maxLength={500} />
        </Field>
        <Field label="Оборот">
          <input className={inputClass} value={back} onChange={(e) => setBack(e.target.value)} maxLength={1000} />
        </Field>
        <Field label="Дополнительно (пример, заметка)">
          <input className={inputClass} value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={1000} />
        </Field>
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={!front.trim() || !back.trim()}>
            Добавить
          </Button>
          <Button onClick={() => setOpen(false)}>Закрыть</Button>
        </div>
      </form>
    </Card>
  )
}

function EditRow({ card, onDone }: { card: CardRecord; onDone: () => void }) {
  const [front, setFront] = useState(card.front)
  const [back, setBack] = useState(card.back)
  const [extra, setExtra] = useState(card.extra)
  const [error, setError] = useState<string | null>(null)
  return (
    <li className="rounded-2xl border border-gold bg-surface p-3">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          updateCardText(card.id, { front, back, extra })
            .then(onDone)
            .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Ошибка'))
        }}
      >
        <input className={`${inputClass} ja`} lang="ja" value={front} onChange={(e) => setFront(e.target.value)} aria-label="Лицевая сторона" />
        <input className={inputClass} value={back} onChange={(e) => setBack(e.target.value)} aria-label="Оборот" />
        <input className={inputClass} value={extra} onChange={(e) => setExtra(e.target.value)} aria-label="Дополнительно" />
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="flex gap-2">
          <Button type="submit" variant="primary">
            Сохранить
          </Button>
          <Button onClick={onDone}>Отмена</Button>
        </div>
      </form>
    </li>
  )
}
