/**
 * Редактор контента: список черновиков, создание, импорт ZIP, редактирование установленного пакета.
 * Черновики не влияют на обучение до публикации.
 */
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { createDraft, draftFromInstalled, importZipAsDraft, listDrafts } from '@/data/services/editorService'
import { readFileBytes } from '@/platform/storage'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, Card, ErrorBox, Field, inputClass, LinkButton, Loading, Notice, Page } from '@/shared/ui/kit'

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось выполнить действие')

export default function EditorHomePage() {
  const profile = useProfile()
  const navigate = useNavigate()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const drafts = await listDrafts()
    const packs = await db.packs.toArray()
    const languages = await db.languages.toArray()
    return { drafts, packs, languages }
  }, [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState('')
  const [packId, setPackId] = useState('user.my-pack')
  const [languageId, setLanguageId] = useState(profile.activeLanguageId)
  const [level, setLevel] = useState('')

  if (!data) return <Loading />
  const lang = data.languages.find((l) => l.id === languageId)
  const levelValue = level || lang?.orderedLevels[0] || ''
  const draftPackIds = new Set(data.drafts.map((d) => d.manifest.id))

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page title="Редактор контента" back="/settings">
      <p className="text-sm text-muted">
        Создавайте свои навыки, слова, кандзи, уроки, задания, главы и экзамены без кода. Черновик хранится отдельно и попадает в учебную базу только после
        проверки и публикации. Лингвистическую правильность приложение не проверяет — это делает человек.
      </p>
      {error && <ErrorBox>{error}</ErrorBox>}

      <section className="space-y-2">
        <h2 className="font-semibold">Черновики</h2>
        {data.drafts.length === 0 && <p className="text-sm text-muted">Пока нет черновиков.</p>}
        <ul className="space-y-2">
          {data.drafts.map((d) => {
            const total = Object.values(d.items).reduce((n, l) => n + l.length, 0)
            return (
              <li key={d.id}>
                <LinkButton to={`/editor/${d.id}`} className="w-full justify-between text-left">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{d.manifest.title}</span>
                    <span className="block truncate text-xs text-muted">
                      {d.manifest.id} · v{d.manifest.version} · элементов: {total}
                    </span>
                  </span>
                  {d.lastPublishedVersion ? <Badge tone="ok">опубликован v{d.lastPublishedVersion}</Badge> : <Badge>не опубликован</Badge>}
                </LinkButton>
              </li>
            )
          })}
        </ul>
      </section>

      <Card>
        <h2 className="mb-2 font-semibold">Новый пакет</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              const d = await createDraft({ packId: packId.trim(), title, languageId, levels: levelValue ? [levelValue] : [] })
              navigate(`/editor/${d.id}`)
            })
          }}
        >
          <Field label="Название">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Мои слова N4" required />
          </Field>
          <Field label="ID пакета" hint="Латиница в нижнем регистре и точки. От него строятся ID элементов; после публикации не меняется.">
            <input className={inputClass} value={packId} onChange={(e) => setPackId(e.target.value.toLowerCase())} required />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Язык">
              <select className={inputClass} value={languageId} onChange={(e) => setLanguageId(e.target.value)}>
                {data.languages.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
                {data.languages.length === 0 && <option value="ja">ja</option>}
              </select>
            </Field>
            <Field label="Уровень" hint="Можно ввести новый, например N3">
              <input className={inputClass} list="editor-levels" value={levelValue} onChange={(e) => setLevel(e.target.value)} required />
              <datalist id="editor-levels">
                {lang?.orderedLevels.map((l) => <option key={l} value={l} />)}
              </datalist>
            </Field>
          </div>
          <Button type="submit" variant="primary" block disabled={busy}>
            Создать черновик
          </Button>
        </form>
      </Card>

      <Card>
        <h2 className="mb-1 font-semibold">Импорт ZIP в редактор</h2>
        <p className="mb-2 text-sm text-muted">Архив пакета открывается как черновик — например, чтобы продолжить работу на другом устройстве.</p>
        <input
          type="file"
          accept=".zip,application/zip"
          className="block w-full text-sm"
          aria-label="Выбрать ZIP пакета для редактора"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            void run(async () => {
              const r = await importZipAsDraft(await readFileBytes(file))
              if (!r.draft) throw new Error(r.issues.filter((i) => i.level === 'error').map((i) => i.message).slice(0, 5).join('; ') || 'Архив не принят')
              navigate(`/editor/${r.draft.id}`)
            })
          }}
        />
      </Card>

      {data.packs.some((p) => !draftPackIds.has(p.id)) && (
        <Card>
          <h2 className="mb-1 font-semibold">Изменить установленный пакет</h2>
          <Notice tone="warn">
            Правки встроенного пакета будут перезаписаны его следующим обновлением из каталога. Для своих материалов надёжнее создать отдельный пакет — он может
            ссылаться на навыки и слова установленных.
          </Notice>
          <ul className="mt-2 space-y-2">
            {data.packs
              .filter((p) => !draftPackIds.has(p.id))
              .map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {p.title} <span className="text-muted">v{p.version}</span>
                  </span>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const d = await draftFromInstalled(p.id)
                        navigate(`/editor/${d.id}`)
                      })
                    }
                  >
                    Открыть как черновик
                  </Button>
                </li>
              ))}
          </ul>
        </Card>
      )}
    </Page>
  )
}
