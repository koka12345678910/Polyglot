/** Список элементов одной коллекции черновика: поиск и создание. */
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import type { EditorCollection } from '@/data/types'
import { Badge, Empty, inputClass, LinkButton, Loading, Page } from '@/shared/ui/kit'
import { Ruby } from '@/shared/ui/Ruby'
import { COLLECTIONS } from './descriptors'

export default function CollectionPage() {
  const { draftId = '', collection = '' } = useParams()
  const meta = COLLECTIONS[collection as EditorCollection]
  const draft = useLiveQuery(async () => (await getDb().editorDrafts.get(draftId)) ?? null, [draftId])
  const [q, setQ] = useState('')
  if (draft === undefined) return <Loading />
  if (!draft || !meta)
    return (
      <Page title="Не найдено" back="/editor">
        <p>Черновик или раздел не найден.</p>
      </Page>
    )
  const items = draft.items[collection as EditorCollection]
  const needle = q.trim().toLowerCase()
  const shown = needle ? items.filter((i) => JSON.stringify(i).toLowerCase().includes(needle)) : items

  return (
    <Page title={meta.title} back={`/editor/${draftId}`}>
      <p className="text-sm text-muted">
        {draft.manifest.title} · элементов: {items.length}
      </p>
      <LinkButton to={`/editor/${draftId}/c/${collection}/new`} variant="primary" className="w-full">
        + {meta.newLabel}
      </LinkButton>
      {items.length > 5 && <input className={inputClass} placeholder="Поиск по любому полю" aria-label="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />}
      {items.length === 0 && <Empty title="Пока пусто">Создайте первый элемент.</Empty>}
      <ul className="space-y-2">
        {shown.map((it) => {
          let label = String(it.id)
          try {
            label = meta.label(it) || label
          } catch {
            // незаполненный элемент
          }
          return (
            <li key={String(it.id)}>
              <Link
                to={`/editor/${draftId}/c/${collection}/${encodeURIComponent(String(it.id))}`}
                className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 no-underline hover:border-gold"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    <Ruby text={label} furigana={false} />
                  </span>
                  <span className="block truncate text-xs text-muted">{String(it.id)}</span>
                </span>
                {it.status === 'reviewed' && <Badge tone="ok">проверено</Badge>}
                {it.status === 'draft' && <Badge tone="draft">draft</Badge>}
              </Link>
            </li>
          )
        })}
      </ul>
    </Page>
  )
}
