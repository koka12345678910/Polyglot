/** Учебные пакеты: каталог, импорт из файла с предварительным отчётом, установленные пакеты. */
import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { commitImport, fetchPack, prepareImport, type PreparedImport } from '@/data/services/packService'
import { formatBytes, readFileBytes } from '@/platform/storage'
import { Badge, Button, Card, Empty, ErrorBox, Loading, Notice, Page } from '@/shared/ui/kit'

interface CatalogEntry {
  id: string
  title: string
  description: string
  version: string
  levels: string[]
  demo: boolean
  file: string
  bytes: number
}

const ACTION_LABEL = { install: 'Установка', update: 'Обновление', reinstall: 'Переустановка той же версии', downgrade: 'Откат на более старую версию' }

export default function ContentPage() {
  const packs = useLiveQuery(() => getDb().packs.toArray(), [])
  const missingMedia = useLiveQuery(() => getDb().media.filter((m) => !m.blob).count(), [])
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [prep, setPrep] = useState<PreparedImport | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}packs/catalog.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: { packs: CatalogEntry[] }) => setCatalog(j.packs))
      .catch(() => setCatalogError('Каталог недоступен без сети. Установленные пакеты работают офлайн; новый пакет можно импортировать из файла.'))
  }, [])

  const analyze = async (load: () => Promise<Uint8Array>) => {
    setBusy(true)
    setMsg(null)
    setPrep(null)
    try {
      setPrep(await prepareImport(await load()))
    } catch (e) {
      setMsg({ ok: false, text: e instanceof TypeError ? 'Нет сети — скачать пакет не удалось.' : e instanceof Error ? e.message : 'Ошибка чтения пакета' })
    } finally {
      setBusy(false)
    }
  }

  const commit = async () => {
    if (!prep) return
    setBusy(true)
    const r = await commitImport(prep)
    setBusy(false)
    setMsg({ ok: r.ok, text: r.ok && r.retired ? `${r.message}. Помечено устаревшими: ${r.retired}` : r.message })
    if (r.ok) setPrep(null)
  }

  if (!packs) return <Loading />
  const installed = new Map(packs.map((p) => [p.id, p]))

  return (
    <Page title="Учебные пакеты" back="/settings">
      {msg && (msg.ok ? <Notice tone="ok">{msg.text}</Notice> : <ErrorBox>{msg.text}</ErrorBox>)}

      {prep && <ImportPreview prep={prep} busy={busy} onCommit={() => void commit()} onCancel={() => setPrep(null)} />}

      <Card>
        <h2 className="mb-2 font-semibold">Установленные</h2>
        {packs.length === 0 ? (
          <Empty title="Нет установленных пакетов" />
        ) : (
          <ul className="space-y-2">
            {packs.map((p) => (
              <li key={p.id} className="rounded-xl border border-line p-3">
                <p className="font-medium">{p.title}</p>
                <p className="text-xs text-muted">
                  {p.id} · v{p.version} · {p.levels.join(', ')} · обновлён {new Date(p.updatedAt).toLocaleDateString('ru-RU')}
                </p>
                <div className="mt-1 flex gap-1">
                  {p.demo && <Badge tone="gold">демо</Badge>}
                </div>
                <details className="mt-1 text-xs text-muted">
                  <summary className="cursor-pointer">Лицензии</summary>
                  {p.licenses.map((l) => (
                    <p key={l.id} className="mt-1">
                      <strong>{l.id}:</strong> {l.notice}
                    </p>
                  ))}
                </details>
              </li>
            ))}
          </ul>
        )}
        {!!missingMedia && <ErrorBox>Отсутствует медиафайлов: {missingMedia}. Переустановите пакет при наличии сети.</ErrorBox>}
        <p className="mt-2 text-xs text-muted">Обновление пакета сохраняет прогресс, карточки и заметки. Удалённые из пакета элементы помечаются устаревшими, а не стираются.</p>
      </Card>

      <Card>
        <h2 className="mb-2 font-semibold">Каталог</h2>
        {catalogError && <Notice>{catalogError}</Notice>}
        {!catalog && !catalogError && <Loading label="Загружаем каталог…" />}
        {catalog && (
          <ul className="space-y-2">
            {catalog.map((c) => {
              const inst = installed.get(c.id)
              return (
                <li key={c.id} className="rounded-xl border border-line p-3">
                  <p className="font-medium">{c.title}</p>
                  <p className="text-sm text-muted">{c.description}</p>
                  <p className="mt-1 text-xs text-muted">
                    v{c.version} · {formatBytes(c.bytes)} · {inst ? `установлена v${inst.version}` : 'не установлен'}
                  </p>
                  <Button className="mt-2" disabled={busy} onClick={() => void analyze(() => fetchPack(`${import.meta.env.BASE_URL}packs/${c.file}`))}>
                    {inst ? (inst.version === c.version ? 'Проверить и переустановить' : 'Обновить') : 'Скачать и проверить'}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-2 font-semibold">Импорт из файла</h2>
        <p className="mb-2 text-sm text-muted">ZIP-архив пакета (manifest.json + JSON-ресурсы). На iPhone файл можно выбрать в приложении «Файлы».</p>
        <Button disabled={busy} onClick={() => fileRef.current?.click()}>
          Выбрать ZIP…
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void analyze(() => readFileBytes(f))
          }}
        />
      </Card>
    </Page>
  )
}

function ImportPreview({ prep, busy, onCommit, onCancel }: { prep: PreparedImport; busy: boolean; onCommit: () => void; onCancel: () => void }) {
  const errors = prep.report.issues.filter((i) => i.level === 'error')
  const warnings = prep.report.issues.filter((i) => i.level === 'warning')
  const m = prep.data?.manifest
  return (
    <Card className={prep.ok ? 'border-gold' : 'border-bad'}>
      <h2 className="mb-2 font-semibold">Предварительный отчёт</h2>
      {m && (
        <p className="text-sm">
          <strong>{m.title}</strong> · {m.id} v{m.version} · {formatBytes(prep.sizeBytes)}
          {prep.action && <> · {ACTION_LABEL[prep.action]}</>}
          {prep.existing && <> (сейчас v{prep.existing.version})</>}
        </p>
      )}
      {Object.keys(prep.report.stats).length > 0 && (
        <p className="mt-1 text-xs text-muted">
          {Object.entries(prep.report.stats)
            .filter(([, v]) => v > 0)
            .map(([k, v]) => `${k}: ${v}`)
            .join(' · ')}
        </p>
      )}
      {errors.length > 0 && (
        <div className="mt-2">
          <p className="font-semibold text-bad">Ошибок: {errors.length}. Пакет не будет установлен, текущие данные не изменятся.</p>
          <ul className="mt-1 max-h-60 list-disc space-y-1 overflow-auto pl-5 text-sm">
            {errors.slice(0, 50).map((i, n) => (
              <li key={n}>
                {i.message}
                {i.path && <span className="text-muted"> ({i.path})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer">Предупреждений: {warnings.length}</summary>
          <ul className="mt-1 list-disc pl-5">
            {warnings.slice(0, 50).map((i, n) => (
              <li key={n}>{i.message}</li>
            ))}
          </ul>
        </details>
      )}
      {prep.action === 'downgrade' && prep.ok && <Notice tone="warn">Версия пакета старее установленной. Прогресс сохранится, но часть элементов может стать устаревшей.</Notice>}
      <div className="mt-3 flex gap-2">
        {prep.ok && (
          <Button variant="primary" disabled={busy} onClick={onCommit}>
            {busy ? 'Устанавливаем…' : 'Установить'}
          </Button>
        )}
        <Button onClick={onCancel}>Отмена</Button>
      </div>
    </Card>
  )
}
