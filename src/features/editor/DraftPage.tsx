/** Черновик пакета: описание, коллекции, диагностика, публикация, экспорт ZIP. */
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import type { ValidationIssue } from '@/content/validate'
import { getDb } from '@/data/db'
import { deleteDraft, exportDraftZip, publishDraft, updateManifest, validateDraft } from '@/data/services/editorService'
import type { EditorCollection, EditorDraft } from '@/data/types'
import { downloadBytes } from '@/platform/storage'
import { Badge, Button, Card, ErrorBox, Field, inputClass, LinkButton, Loading, Notice, Page } from '@/shared/ui/kit'
import { COLLECTION_ORDER, COLLECTIONS } from './descriptors'

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось выполнить действие')

export default function DraftPage() {
  const { draftId = '' } = useParams()
  const draft = useLiveQuery(async () => (await getDb().editorDrafts.get(draftId)) ?? null, [draftId])
  if (draft === undefined) return <Loading />
  if (draft === null)
    return (
      <Page title="Черновик не найден" back="/editor">
        <p>Возможно, он удалён.</p>
      </Page>
    )
  return <DraftView key={draft.id} draft={draft} />
}

function DraftView({ draft }: { draft: EditorDraft }) {
  const navigate = useNavigate()
  const [issues, setIssues] = useState<ValidationIssue[] | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const languageInstalled = useLiveQuery(async () => !!(await getDb().languages.get(draft.manifest.languageId)), [draft.manifest.languageId])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      await fn()
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy(false)
    }
  }

  const errors = issues?.filter((i) => i.level === 'error') ?? []
  const warnings = issues?.filter((i) => i.level === 'warning') ?? []

  return (
    <Page title={draft.manifest.title} back="/editor">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>
          {draft.manifest.id} · v{draft.manifest.version}
        </span>
        {draft.lastPublishedVersion ? <Badge tone="ok">опубликован v{draft.lastPublishedVersion}</Badge> : <Badge>не опубликован</Badge>}
      </div>
      {draft.basedOn && (
        <Notice tone="warn">
          Черновик создан из установленного пакета {draft.basedOn.packId} v{draft.basedOn.version}. Публикация обновит его; прогресс и заметки сохраняются, удалённые
          элементы станут «устаревшими».
        </Notice>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}

      <ManifestForm key={`${draft.manifest.version}|${draft.lastPublishedAt ?? ''}`} draft={draft} languageInstalled={languageInstalled ?? true} onError={setError} />

      <section className="space-y-2">
        <h2 className="font-semibold">Содержимое</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {COLLECTION_ORDER.map((c) => (
            <li key={c}>
              <LinkButton to={`/editor/${draft.id}/c/${c}`} className="w-full justify-between">
                <span>{COLLECTIONS[c].title}</span>
                <span className="text-sm text-muted">{draft.items[c].length}</span>
              </LinkButton>
            </li>
          ))}
        </ul>
      </section>

      <Card>
        <h2 className="mb-1 font-semibold">Проверка и публикация</h2>
        <p className="mb-3 text-sm text-muted">
          Проверяются схемы, уникальность ID, ссылки (в том числе словарные в тексте), циклы зависимостей, ответы заданий, медиа и лицензии. Публикация — тот же
          безопасный импорт, что и для внешних пакетов: при ошибке учебная база не меняется.
        </p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const r = await validateDraft(draft)
                setIssues(r.report.issues)
              })
            }
          >
            Проверить
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const r = await publishDraft(draft.id)
                setIssues(r.report.issues)
                setResult({ ok: r.ok, text: r.ok ? `${r.message}${r.retired ? `. Устаревших элементов: ${r.retired}` : ''}` : r.message })
              })
            }
          >
            Опубликовать
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const { bytes, filename } = await exportDraftZip(draft)
                downloadBytes(bytes, filename, 'application/zip')
              })
            }
          >
            Экспорт ZIP
          </Button>
        </div>
        {busy && <p className="mt-2 text-sm text-muted" role="status">Выполняется…</p>}
        {result && (
          <div className="mt-3">
            {result.ok ? <Notice tone="ok">{result.text}</Notice> : <ErrorBox>{result.text}</ErrorBox>}
          </div>
        )}
        {issues && (
          <div className="mt-3 space-y-2">
            <p className="text-sm font-medium">
              Ошибок: {errors.length}, предупреждений: {warnings.length}
            </p>
            <IssueList draft={draft} list={[...errors, ...warnings]} />
          </div>
        )}
      </Card>

      <Card>
        <h2 className="mb-2 font-semibold">Удаление черновика</h2>
        <p className="mb-2 text-sm text-muted">Удаляется только черновик. Опубликованный пакет и прогресс остаются.</p>
        {confirmDelete ? (
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await deleteDraft(draft.id)
                  navigate('/editor')
                })
              }
            >
              Удалить черновик
            </Button>
            <Button onClick={() => setConfirmDelete(false)}>Отмена</Button>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            Удалить…
          </Button>
        )}
      </Card>
    </Page>
  )
}

/**
 * Путь ошибки → элемент: «exercises:ID…» (проверка ссылок) или «exercises.json:3.payload…» (схема, по индексу).
 */
function issueTarget(draft: EditorDraft, path?: string): { collection: EditorCollection; id: string } | null {
  if (!path) return null
  const sep = path.indexOf(':')
  if (sep < 0) return null
  const head = path.slice(0, sep)
  const rest = path.slice(sep + 1)
  const collection = head.replace(/\.json$/, '') as EditorCollection
  if (!COLLECTIONS[collection]) return null
  const list = draft.items[collection]
  if (head.endsWith('.json')) {
    const item = list[Number(rest.split('.')[0])]
    return item ? { collection, id: String(item.id) } : null
  }
  const id = list.map((i) => String(i.id)).find((x) => rest === x || rest.startsWith(`${x}.`))
  return id ? { collection, id } : null
}

function IssueList({ draft, list }: { draft: EditorDraft; list: ValidationIssue[] }) {
  if (!list.length) return <Notice tone="ok">Проблем не найдено.</Notice>
  return (
    <ul className="max-h-96 space-y-1 overflow-auto text-sm">
      {list.slice(0, 200).map((i, n) => {
        const t = issueTarget(draft, i.path)
        return (
          <li key={n} className={`rounded-lg px-2 py-1 ${i.level === 'error' ? 'bg-bad-soft text-bad' : 'bg-surface-2'}`}>
            <span className="font-semibold">{i.level === 'error' ? 'Ошибка' : 'Предупреждение'}:</span> {i.message}
            {t && (
              <>
                {' '}
                <Link to={`/editor/${draft.id}/c/${t.collection}/${encodeURIComponent(t.id)}`}>открыть</Link>
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function ManifestForm({ draft, languageInstalled, onError }: { draft: EditorDraft; languageInstalled: boolean; onError: (e: string) => void }) {
  const m = draft.manifest
  const [title, setTitle] = useState(m.title)
  const [description, setDescription] = useState(m.description ?? '')
  const [version, setVersion] = useState(m.version)
  const [levels, setLevels] = useState(m.levels.join(', '))
  const [license, setLicense] = useState(m.licenses.map((l) => `${l.id}: ${l.notice}`).join('\n'))
  const [lang, setLang] = useState(m.language ?? { id: m.languageId, locale: m.languageId, title: m.languageId, levelScheme: '', orderedLevels: m.levels })
  const [saved, setSaved] = useState(false)

  const save = async () => {
    setSaved(false)
    const licenses = license
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf(':')
        return i > 0 ? { id: l.slice(0, i).trim(), notice: l.slice(i + 1).trim() } : { id: 'original', notice: l }
      })
    if (!/^\d+\.\d+\.\d+$/.test(version)) return onError('Версия в формате x.y.z, например 1.0.0')
    if (!licenses.length) return onError('Нужна хотя бы одна лицензия')
    const lv = levels
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!lv.length) return onError('Укажите хотя бы один уровень')
    try {
      await updateManifest(draft.id, {
        title: title.trim() || m.id,
        description: description.trim() || undefined,
        version,
        levels: lv,
        licenses,
        language: languageInstalled ? m.language : { ...lang, id: m.languageId, orderedLevels: [...new Set([...lang.orderedLevels, ...lv])] },
      })
      setSaved(true)
    } catch (e) {
      onError(msg(e))
    }
  }

  return (
    <Card>
      <h2 className="mb-2 font-semibold">Описание пакета</h2>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label="Название">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Описание">
          <textarea className={inputClass} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Версия" hint="При публикации повышается автоматически, если не больше установленной">
            <input className={inputClass} value={version} onChange={(e) => setVersion(e.target.value)} />
          </Field>
          <Field label="Уровни" hint="Через запятую. Новые уровни добавятся в шкалу языка">
            <input className={inputClass} value={levels} onChange={(e) => setLevels(e.target.value)} />
          </Field>
        </div>
        <Field label="Лицензии" hint="По одной на строку: код: условия. Например «original: собственные материалы»">
          <textarea className={inputClass} rows={2} value={license} onChange={(e) => setLicense(e.target.value)} />
        </Field>
        {!languageInstalled && (
          <fieldset className="space-y-2 rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-medium">Новый язык «{m.languageId}»</legend>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Название языка">
                <input className={inputClass} value={lang.title} onChange={(e) => setLang({ ...lang, title: e.target.value })} />
              </Field>
              <Field label="Локаль (например ko-KR)">
                <input className={inputClass} value={lang.locale} onChange={(e) => setLang({ ...lang, locale: e.target.value })} />
              </Field>
              <Field label="Шкала уровней">
                <input className={inputClass} value={lang.levelScheme} onChange={(e) => setLang({ ...lang, levelScheme: e.target.value })} placeholder="TOPIK" />
              </Field>
              <Field label="Порядок уровней (через запятую)">
                <input
                  className={inputClass}
                  value={lang.orderedLevels.join(', ')}
                  onChange={(e) => setLang({ ...lang, orderedLevels: e.target.value.split(/[,\s]+/).filter(Boolean) })}
                />
              </Field>
            </div>
          </fieldset>
        )}
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary">
            Сохранить описание
          </Button>
          {saved && <span className="text-sm text-ok" role="status">Сохранено</span>}
        </div>
      </form>
    </Card>
  )
}
