/**
 * Нижняя панель со словарной статьёй для ссылки из текста ([[表示|id]]).
 * Не уводит со страницы урока: прогресс шага не теряется.
 */
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { useWordPeek } from './wordPeekStore'

export function WordPeekSheet() {
  const id = useWordPeek((s) => s.id)
  const close = useWordPeek((s) => s.close)
  const closeRef = useRef<HTMLButtonElement>(null)
  const entry = useLiveQuery(async () => {
    if (!id) return null
    const db = getDb()
    const word = await db.words.get(id)
    if (word && !word.retired) return { kind: 'word' as const, word }
    const kanji = await db.kanji.get(id)
    if (kanji && !kanji.retired) return { kind: 'kanji' as const, kanji }
    return { kind: 'missing' as const }
  }, [id])

  const ready = entry != null
  useEffect(() => {
    if (!id) return
    // Статья загружается асинхронно: фокус переносим, когда панель отрисована, и возвращаем ссылке при закрытии.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (opener?.isConnected && !useWordPeek.getState().id) opener.focus()
    }
  }, [id, close])
  useEffect(() => {
    if (id && ready) closeRef.current?.focus()
  }, [id, ready])

  if (!id || !entry) return null
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Словарная статья"
      className="safe-bottom fixed inset-x-0 bottom-0 z-50 mx-auto max-w-2xl rounded-t-2xl border border-line bg-surface p-4 shadow-2xl"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {entry.kind === 'word' && (
            <>
              <p lang="ja" className="ja text-2xl font-semibold">
                {entry.word.spelling}
              </p>
              <p lang="ja" className="ja text-muted">
                {entry.word.reading}
                <span className="ml-2 text-xs" lang="ru">
                  {entry.word.pos.join(', ')}
                </span>
              </p>
              <p className="mt-1">{entry.word.senses.map((s) => s.ru).join('; ')}</p>
            </>
          )}
          {entry.kind === 'kanji' && (
            <>
              <p lang="ja" className="ja text-3xl font-semibold">
                {entry.kanji.character}
              </p>
              <p className="mt-1">{entry.kanji.meaningsRu.join(', ')}</p>
              <p lang="ja" className="ja text-sm text-muted">
                {[...entry.kanji.onyomi, ...entry.kanji.kunyomi].join('・')}
              </p>
            </>
          )}
          {entry.kind === 'missing' && <p className="text-muted">Статья {id} не найдена в установленных пакетах.</p>}
        </div>
        <button ref={closeRef} type="button" onClick={close} className="min-h-11 min-w-11 rounded-xl border border-line text-lg" aria-label="Закрыть">
          ×
        </button>
      </div>
      {entry.kind !== 'missing' && (
        <Link to={entry.kind === 'word' ? `/library/word/${id}` : `/library/kanji/${id}`} onClick={close} className="mt-2 inline-block text-sm">
          Открыть статью полностью
        </Link>
      )}
    </div>
  )
}
