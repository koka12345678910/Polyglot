import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import type { UserNote } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { uuid } from '@/shared/lib/hash'
import { Button, ErrorBox } from '@/shared/ui/kit'

/** Личная заметка к слову/кандзи/правилу. Обновление пакета её не трогает. */
export function NoteBox({ targetId }: { targetId: string }) {
  const profile = useProfile()
  const note = useLiveQuery(
    () =>
      getDb()
        .notes.where('targetId')
        .equals(targetId)
        .filter((n) => n.profileId === profile.id)
        .first()
        .then((n) => n ?? null),
    [targetId, profile.id],
  )
  if (note === undefined) return null
  // key: редактор пересоздаётся при смене сохранённой версии — без синхронизации через effect
  return <NoteEditor key={note?.updatedAt ?? 'new'} note={note} targetId={targetId} profileId={profile.id} />
}

function NoteEditor({ note, targetId, profileId }: { note: UserNote | null; targetId: string; profileId: string }) {
  const [text, setText] = useState(note?.text ?? '')
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setError(null)
    try {
      await getDb().notes.put({ id: note?.id ?? uuid(), profileId, targetId, text: text.slice(0, 4000), updatedAt: new Date().toISOString() })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не сохранено')
    }
  }
  const dirty = text !== (note?.text ?? '')
  return (
    <section className="space-y-2">
      <label htmlFor={`note-${targetId}`} className="font-semibold">
        Моя заметка
      </label>
      <textarea
        id={`note-${targetId}`}
        className="min-h-24 w-full rounded-xl border border-line bg-surface-2 p-3"
        value={text}
        maxLength={4000}
        onChange={(e) => setText(e.target.value)}
        placeholder="Ассоциации, примеры, где встретили…"
      />
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="flex items-center gap-3">
        <Button onClick={() => void save()} disabled={!dirty}>
          Сохранить заметку
        </Button>
        {!dirty && note && <span className="text-sm text-muted">Сохранено {new Date(note.updatedAt).toLocaleString('ru-RU')}</span>}
      </div>
    </section>
  )
}
