/**
 * Форма элемента черновика: поля по описанию коллекции, проверка схемой на лету,
 * предпросмотр (задание — интерактивно, урок — разделы, медиа — плеер/изображение).
 */
import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Exercise } from '@/content/schema'
import { grade, type UserAnswer } from '@/domain/learning/grading'
import { deleteItem, draftMediaFile, putMediaFile, upsertItem, usagesOf } from '@/data/services/editorService'
import type { EditorCollection, EditorDraft } from '@/data/types'
import { readFileBytes } from '@/platform/storage'
import { Badge, Button, Card, ErrorBox, Field, inputClass, Loading, Notice, Page } from '@/shared/ui/kit'
import { Markdown } from '@/shared/ui/Markdown'
import { Ruby } from '@/shared/ui/Ruby'
import { ExerciseView, MediaResolverContext, type ResolvedMedia } from '../lessons/ExerciseView'
import { COLLECTIONS } from './descriptors'
import { FieldView, type FormCtx, type FormIssue } from './fields'
import { useEditorData, type EditorData } from './useEditorData'

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось сохранить')

export default function ItemPage() {
  const { draftId = '', collection = '', itemId = 'new' } = useParams()
  const data = useEditorData(draftId)
  const meta = COLLECTIONS[collection as EditorCollection]
  if (data === undefined) return <Loading />
  if (!data || !meta)
    return (
      <Page title="Не найдено" back="/editor">
        <p>Черновик или раздел не найден.</p>
      </Page>
    )
  const isNew = itemId === 'new'
  const existing = isNew ? null : data.draft.items[collection as EditorCollection].find((i) => i.id === itemId)
  if (!isNew && !existing)
    return (
      <Page title="Элемент не найден" back={`/editor/${draftId}/c/${collection}`}>
        <p>Возможно, он удалён.</p>
      </Page>
    )
  return <ItemEditor key={`${collection}|${itemId}`} data={data} collection={collection as EditorCollection} initial={existing ?? null} />
}

function ItemEditor({ data, collection, initial }: { data: EditorData; collection: EditorCollection; initial: Record<string, unknown> | null }) {
  const navigate = useNavigate()
  const meta = COLLECTIONS[collection]
  const { draft } = data
  const isNew = initial === null
  const prefix = `${draft.manifest.id}.${meta.segment}.`
  const [idSuffix, setIdSuffix] = useState('')
  const [item, setItem] = useState<Record<string, unknown>>(() => initial ?? meta.blank('', draft))
  const [formKey, setFormKey] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const id = isNew ? `${prefix}${idSuffix}` : String(item.id)
  const full = useMemo<Record<string, unknown>>(() => ({ ...item, id }), [item, id])

  const issues: FormIssue[] = useMemo(() => {
    // Медиа: path/mime/bytes/sha256 появляются после загрузки файла
    const probe = collection === 'media' && !full.path ? { ...full, path: 'media/x.mp3', mime: 'audio/mpeg', bytes: 1, sha256: '0'.repeat(64) } : full
    const r = meta.schema.safeParse(probe)
    if (r.success) return []
    return r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
  }, [full, meta.schema, collection])

  const ctx: FormCtx = { levels: data.levels, candidates: data.candidates, byId: data.byId, issues }
  const fields = meta.fields(item)
  const shownKeys = new Set(fields.map((f) => f.key.split('.')[0]))
  const otherIssues = issues.filter((i) => i.path !== 'id' && !shownKeys.has(i.path.split('.')[0]!))

  const onChange = (next: Record<string, unknown>) => {
    if (next.type !== item.type) setFormKey((k) => k + 1)
    setItem(next)
    setDirty(true)
    setSaved(false)
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      if (collection === 'media') {
        const m = { id, sourceId: String(full.sourceId ?? ''), license: String(full.license ?? ''), synthetic: full.synthetic === true }
        if (!m.sourceId || !m.license) throw new Error('Укажите источник и лицензию файла')
        if (file) await putMediaFile(draft.id, m, file)
        else if (isNew) throw new Error('Выберите файл')
        else await upsertItem(draft.id, collection, { ...full, ...m }, { isNew: false })
      } else {
        await upsertItem(draft.id, collection, full, { isNew })
      }
      setDirty(false)
      setSaved(true)
      setFile(null)
      if (isNew) navigate(`/editor/${draft.id}/c/${collection}/${encodeURIComponent(id)}`, { replace: true })
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy(false)
    }
  }

  const usages = isNew ? [] : usagesOf(draft, id)

  return (
    <Page title={isNew ? meta.newLabel : meta.title} back={`/editor/${draft.id}/c/${collection}`}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Card className="space-y-4">
          {isNew ? (
            <Field label="ID" hint="Постоянный: после сохранения не меняется. Латиница в нижнем регистре, цифры, - и _.">
              <span className="flex items-center gap-1">
                <span className="shrink-0 text-sm text-muted">{prefix}</span>
                <input className={inputClass} value={idSuffix} onChange={(e) => setIdSuffix(e.target.value.toLowerCase())} required placeholder="neko" />
              </span>
            </Field>
          ) : (
            <p className="text-sm text-muted">
              ID: <span className="font-mono">{id}</span>
            </p>
          )}

          {collection === 'media' && <MediaFileInput draft={draft} item={full} file={file} setFile={(f) => (setFile(f), setDirty(true))} />}

          <div key={formKey} className="space-y-4">
            {fields.map((f) => (
              <FieldView key={f.key} spec={f} item={item} onChange={onChange} ctx={ctx} issuePath="" />
            ))}
          </div>
          {otherIssues.length > 0 && (
            <ul className="text-sm text-bad">
              {otherIssues.slice(0, 5).map((i, n) => (
                <li key={n}>
                  ⚠ {i.path}: {i.message}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-20 flex items-center gap-3 rounded-2xl border border-line bg-surface/95 p-3 backdrop-blur">
          <Button type="submit" variant="primary" disabled={busy || (isNew && !idSuffix)}>
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </Button>
          <span className="text-sm" role="status">
            {saved ? <span className="text-ok">Сохранено в черновик</span> : dirty ? <span className="text-muted">Есть несохранённые изменения</span> : null}
          </span>
          {issues.length > 0 && <Badge tone="bad">замечаний: {issues.length}</Badge>}
        </div>
        {error && <ErrorBox>{error}</ErrorBox>}
        <p className="text-xs text-muted">Можно сохранять неполный элемент: черновик не попадёт в учебную базу, пока проверка пакета не пройдёт без ошибок.</p>
      </form>

      <Preview collection={collection} item={full} draft={draft} valid={issues.length === 0} />

      {!isNew && (
        <Card>
          <h2 className="mb-1 font-semibold">Удаление</h2>
          {usages.length > 0 && (
            <Notice tone="warn">
              Используется в: {usages.slice(0, 8).map((u) => u.id).join(', ')}
              {usages.length > 8 ? ` и ещё ${usages.length - 8}` : ''}. После удаления там появятся битые ссылки.
            </Notice>
          )}
          <p className="my-2 text-sm text-muted">Если элемент уже опубликован, после следующей публикации он станет «устаревшим»: история и прогресс сохранятся.</p>
          {confirmDelete ? (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="danger"
                onClick={() =>
                  void deleteItem(draft.id, collection, id)
                    .then(() => navigate(`/editor/${draft.id}/c/${collection}`, { replace: true }))
                    .catch((e: unknown) => setError(msg(e)))
                }
              >
                Удалить из черновика
              </Button>
              <Button onClick={() => setConfirmDelete(false)}>Отмена</Button>
            </div>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Удалить…
            </Button>
          )}
        </Card>
      )}
    </Page>
  )
}

function MediaFileInput({ draft, item, file, setFile }: { draft: EditorDraft; item: Record<string, unknown>; file: { name: string } | null; setFile: (f: { name: string; bytes: Uint8Array }) => void }) {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">Файл</p>
      {item.path ? (
        <p className="text-sm text-muted">
          {String(item.path)} · {String(item.mime)} · {Math.round(Number(item.bytes) / 1024)} КБ
        </p>
      ) : (
        <p className="text-sm text-muted">Файл ещё не загружен.</p>
      )}
      <input
        type="file"
        accept="audio/*,image/png,image/jpeg,image/webp"
        className="block w-full text-sm"
        aria-label={item.path ? 'Заменить файл' : 'Выбрать файл'}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (!f) return
          setError(null)
          void readFileBytes(f)
            .then((bytes) => setFile({ name: f.name, bytes }))
            .catch(() => setError('Не удалось прочитать файл'))
        }}
      />
      {file && <p className="text-sm">Будет загружен: {file.name} (тип проверяется по содержимому при сохранении)</p>}
      {error && <ErrorBox>{error}</ErrorBox>}
      <p className="text-xs text-muted">
        Аудио: MP3, M4A/AAC, OGG, WAV; изображения: PNG, JPEG, WebP; до 20 МБ. Внешние ссылки как медиа не принимаются. Черновик: {draft.manifest.id}
      </p>
    </div>
  )
}

function Preview({ collection, item, draft, valid }: { collection: EditorCollection; item: Record<string, unknown>; draft: EditorDraft; valid: boolean }) {
  const [round, setRound] = useState(0)
  const resolver = useCallback(
    async (mediaId: string): Promise<ResolvedMedia | null> => {
      const entry = draft.items.media.find((m) => m.id === mediaId)
      if (!entry?.path) return null
      const f = await draftMediaFile(draft.id, String(entry.path))
      return { blob: f ? new Blob([f.bytes as BlobPart], { type: f.mime }) : null, synthetic: entry.synthetic === true }
    },
    [draft],
  )

  if (collection === 'exercises') {
    return (
      <Card>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-semibold">Предпросмотр</h2>
          {valid && (
            <Button variant="ghost" onClick={() => setRound((r) => r + 1)}>
              Заново
            </Button>
          )}
        </div>
        {valid ? (
          <MediaResolverContext.Provider value={resolver}>
            <ExerciseView
              key={`${round}|${JSON.stringify(item)}`}
              exercise={item as unknown as Exercise}
              onSubmit={async (answer: UserAnswer) => ({ grade: grade(item as unknown as Exercise, answer), xpAwarded: 0 })}
              onNext={() => setRound((r) => r + 1)}
              nextLabel="Ещё раз"
            />
          </MediaResolverContext.Provider>
        ) : (
          <p className="text-sm text-muted">Предпросмотр появится, когда в задании не останется замечаний.</p>
        )}
        <p className="mt-2 text-xs text-muted">Ответы в предпросмотре не сохраняются и не влияют на прогресс.</p>
      </Card>
    )
  }
  if (collection === 'lessons' && Array.isArray(item.sections)) {
    return (
      <Card>
        <h2 className="mb-2 font-semibold">Предпросмотр разделов</h2>
        <div className="space-y-3">
          {(item.sections as Record<string, unknown>[]).map((s, i) => (
            <section key={i} className="rounded-xl border border-line p-3">
              <p className="mb-1 text-xs font-semibold uppercase text-muted">{String(s.kind)}</p>
              {typeof s.title === 'string' && <h3 className="font-semibold">{s.title}</h3>}
              {typeof s.body === 'string' && <Markdown text={s.body} />}
              {Array.isArray(s.items) &&
                (s.items as { ja?: string; ru?: string }[]).map((ex, j) => (
                  <p key={j}>
                    <Ruby text={ex.ja ?? ''} /> — <span className="text-muted">{ex.ru}</span>
                  </p>
                ))}
              {Array.isArray(s.exerciseIds) && <p className="text-sm text-muted">Заданий: {s.exerciseIds.length}</p>}
            </section>
          ))}
        </div>
      </Card>
    )
  }
  if (collection === 'media' && item.path) return <MediaPreview draftId={draft.id} path={String(item.path)} mime={String(item.mime)} />
  return null
}

function MediaPreview({ draftId, path, mime }: { draftId: string; path: string; mime: string }) {
  const url = useLiveQuery(async () => {
    const f = await draftMediaFile(draftId, path)
    return f ? URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.mime })) : null
  }, [draftId, path])
  if (url === undefined) return <Loading />
  if (!url) return <ErrorBox>Файл черновика не найден — загрузите его заново.</ErrorBox>
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Предпросмотр</h2>
      {mime.startsWith('image/') ? <img src={url} alt="Предпросмотр изображения" className="max-h-64 rounded-xl" /> : <audio src={url} controls preload="none" className="w-full" />}
    </Card>
  )
}
