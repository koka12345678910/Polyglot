import { useRef, useState } from 'react'
import { exportBackup, markBackupDone, previewBackup, restoreBackup, type BackupPreview } from '@/data/services/backupService'
import { useProfile } from '@/app/profileContext'
import { downloadBytes, readFileBytes } from '@/platform/storage'
import { Button, Card, ErrorBox, Notice, Page } from '@/shared/ui/kit'

export default function BackupPage() {
  const profile = useProfile()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [exportedBeforeRestore, setExportedBeforeRestore] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const doExport = async (): Promise<boolean> => {
    setBusy(true)
    setMsg(null)
    try {
      const { bytes, filename } = await exportBackup(__APP_VERSION__)
      downloadBytes(bytes, filename, 'application/zip')
      await markBackupDone(profile.id)
      setMsg({ ok: true, text: `Резервная копия сформирована: ${filename}. Сохраните файл в «Файлы» или iCloud Drive.` })
      return true
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Не удалось создать копию' })
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page title="Резервная копия" back="/settings">
      {msg && (msg.ok ? <Notice tone="ok">{msg.text}</Notice> : <ErrorBox>{msg.text}</ErrorBox>)}
      <Card>
        <h2 className="mb-2 font-semibold">Экспорт</h2>
        <p className="mb-3 text-sm text-muted">
          ZIP с профилем, карточками, расписанием FSRS, историей ответов, XP, прогрессом и заметками. Учебные пакеты в копию не входят — их список указан внутри, их можно установить заново.
        </p>
        <p className="mb-3 text-sm">
          Последняя копия: {profile.lastBackupAt ? new Date(profile.lastBackupAt).toLocaleString('ru-RU') : 'ещё не создавалась'}
        </p>
        <Button variant="primary" disabled={busy} onClick={() => void doExport()}>
          Скачать резервную копию
        </Button>
      </Card>

      <Card>
        <h2 className="mb-2 font-semibold">Восстановление</h2>
        <p className="mb-3 text-sm text-muted">Восстановление полностью заменяет текущие данные (не объединяет). Перед этим будет показан отчёт.</p>
        <Button disabled={busy} onClick={() => fileRef.current?.click()}>
          Выбрать файл копии…
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            setBusy(true)
            setMsg(null)
            setPreview(await previewBackup(await readFileBytes(f)))
            setBusy(false)
          }}
        />
        {preview && !preview.ok && (
          <div className="mt-3">
            <ErrorBox>{preview.error}</ErrorBox>
          </div>
        )}
        {preview?.ok && preview.meta && (
          <div className="mt-3 space-y-2 rounded-xl border border-gold/60 p-3">
            <p className="font-semibold">Копия от {new Date(preview.meta.createdAt).toLocaleString('ru-RU')}</p>
            <p className="text-sm text-muted">
              Версия приложения {preview.meta.appVersion} · карточек {preview.meta.counts.cards ?? 0} · повторений {preview.meta.counts.reviewLogs ?? 0} · ответов{' '}
              {preview.meta.counts.attempts ?? 0} · заметок {preview.meta.counts.notes ?? 0}
            </p>
            {preview.missingPacks.length > 0 && (
              <Notice tone="warn">
                Не установлены пакеты из копии: {preview.missingPacks.map((p) => `${p.title} v${p.version}`).join(', ')}. Прогресс восстановится, но уроки появятся после установки пакетов.
              </Notice>
            )}
            {!exportedBeforeRestore && (
              <Notice tone="warn">
                Текущие данные будут заменены.{' '}
                <Button className="mt-2" disabled={busy} onClick={async () => setExportedBeforeRestore(await doExport())}>
                  Сначала сохранить текущие данные
                </Button>
              </Notice>
            )}
            <div className="flex gap-2">
              <Button
                variant="danger"
                disabled={busy}
                onClick={async () => {
                  if (!window.confirm('Заменить все текущие данные данными из копии?')) return
                  setBusy(true)
                  const r = await restoreBackup(preview)
                  setBusy(false)
                  setMsg({ ok: r.ok, text: r.message })
                  if (r.ok) {
                    setPreview(null)
                    setTimeout(() => window.location.reload(), 800)
                  }
                }}
              >
                Заменить данные
              </Button>
              <Button onClick={() => setPreview(null)}>Отмена</Button>
            </div>
          </div>
        )}
      </Card>
    </Page>
  )
}
