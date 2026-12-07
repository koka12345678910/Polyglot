import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { MODE_INFO, type SessionMode } from '@/domain/learning/plan'
import { systemTimeZone } from '@/domain/clock'
import { DB_SCHEMA_VERSION, getDb } from '@/data/db'
import { updateProfile } from '@/data/services/profileService'
import type { Profile } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { formatBytes, requestPersistence, storageInfo, type StorageInfo } from '@/platform/storage'
import { isStandalone } from '@/platform/pwa'
import { Button, Card, ErrorBox, Field, inputClass, LinkButton, Notice, Page } from '@/shared/ui/kit'

export default function SettingsPage() {
  const profile = useProfile()
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<Profile>) => {
    setError(null)
    updateProfile(profile.id, patch).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не сохранено'))
  }
  const packs = useLiveQuery(() => getDb().packs.toArray(), [])

  return (
    <Page title="Настройки" back="/profile">
      {error && <ErrorBox>{error}</ErrorBox>}

      <Card>
        <h2 className="mb-3 font-semibold">Занятия</h2>
        <div className="space-y-3">
          <Field label="Режим по умолчанию">
            <select className={inputClass} value={profile.sessionMode} onChange={(e) => set({ sessionMode: e.target.value as SessionMode })}>
              {(Object.keys(MODE_INFO) as SessionMode[]).map((m) => (
                <option key={m} value={m}>
                  {MODE_INFO[m].title} — {MODE_INFO[m].minutes}
                </option>
              ))}
            </select>
          </Field>
          <NumberField key={`n${profile.dailyNewLimit}`} label="Новых карточек в день" value={profile.dailyNewLimit} min={0} max={100} onCommit={(v) => set({ dailyNewLimit: v })} />
          <NumberField key={`r${profile.dailyReviewLimit}`} label="Лимит повторений в день" value={profile.dailyReviewLimit} min={10} max={2000} onCommit={(v) => set({ dailyReviewLimit: v })} />
          <Field label="Целевое удержание FSRS" hint="0.90 — по умолчанию. Выше — больше повторений.">
            <select className={inputClass} value={String(profile.desiredRetention)} onChange={(e) => set({ desiredRetention: Number(e.target.value) })}>
              {[0.8, 0.85, 0.9, 0.93, 0.95].map((r) => (
                <option key={r} value={r}>
                  {r.toFixed(2)}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">Отображение</h2>
        <div className="space-y-3">
          <Field label="Тема">
            <select className={inputClass} value={profile.theme} onChange={(e) => set({ theme: e.target.value as Profile['theme'] })}>
              <option value="system">Как в системе</option>
              <option value="dark">Тёмная (графит и золото)</option>
              <option value="light">Светлая</option>
            </select>
          </Field>
          <Field label={`Размер шрифта: ${Math.round(profile.fontScale * 100)}%`}>
            <input
              type="range"
              min={0.85}
              max={1.4}
              step={0.05}
              value={profile.fontScale}
              onChange={(e) => set({ fontScale: Number(e.target.value) })}
              className="w-full accent-[var(--c-gold)]"
            />
          </Field>
          <Toggle label="Фуригана над кандзи" checked={profile.furigana === 'always'} onChange={(v) => set({ furigana: v ? 'always' : 'never' })} />
          <Toggle label="Показывать ромадзи в словаре" checked={profile.romaji} onChange={(v) => set({ romaji: v })} />
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">Часовой пояс</h2>
        <Toggle
          label={`Системный (${systemTimeZone()})`}
          checked={profile.timezoneAuto}
          onChange={(v) => set({ timezoneAuto: v, timezone: v ? systemTimeZone() : profile.timezone })}
        />
        {!profile.timezoneAuto && <TimezoneField value={profile.timezone} onCommit={(tz) => set({ timezone: tz })} />}
        <p className="mt-2 text-xs text-muted">Определяет границу «дня» для плана и лимитов. Смена пояса не сбрасывает прогресс и историю.</p>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">Данные</h2>
        <div className="grid gap-2">
          <LinkButton to="/settings/content">Учебные пакеты ({packs?.length ?? '…'})</LinkButton>
          <LinkButton to="/editor">Редактор контента</LinkButton>
          <LinkButton to="/settings/backup">Резервная копия</LinkButton>
          <LinkButton to="/settings/install">Установка на iPhone и напоминания</LinkButton>
        </div>
        <StorageBlock />
      </Card>

      <p className="text-center text-xs text-muted">
        Polyglot Journey v{__APP_VERSION__} · схема БД v{DB_SCHEMA_VERSION} · {isStandalone() ? 'установлено как приложение' : 'открыто в браузере'}
      </p>
    </Page>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-6 w-6 accent-[var(--c-gold)]" />
    </label>
  )
}

function NumberField({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState(String(value))
  const n = Number(v)
  const valid = Number.isInteger(n) && n >= min && n <= max
  return (
    <Field label={label} hint={valid ? undefined : `Целое число от ${min} до ${max}`}>
      <input
        className={inputClass}
        inputMode="numeric"
        value={v}
        aria-invalid={!valid}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => (valid ? n !== value && onCommit(n) : setV(String(value)))}
      />
    </Field>
  )
}

function TimezoneField({ value, onCommit }: { value: string; onCommit: (tz: string) => void }) {
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [value]
  return (
    <select className={`${inputClass} mt-2`} value={value} onChange={(e) => onCommit(e.target.value)} aria-label="Часовой пояс">
      {zones.map((z) => (
        <option key={z} value={z}>
          {z}
        </option>
      ))}
    </select>
  )
}

function StorageBlock() {
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    void storageInfo().then(setInfo)
  }, [])
  if (!info) return null
  return (
    <div className="mt-3 space-y-2 text-sm">
      <p className="text-muted">
        Занято: {formatBytes(info.usage)} из доступных {formatBytes(info.quota)}. Постоянное хранилище:{' '}
        {info.persisted === null ? 'неизвестно' : info.persisted ? 'разрешено' : 'не разрешено'}.
      </p>
      {info.persisted === false && (
        <Button
          onClick={async () => {
            const r = await requestPersistence()
            setMsg(r ? 'Браузер разрешил постоянное хранилище.' : 'Браузер не дал разрешение. Регулярно делайте резервные копии.')
            setInfo(await storageInfo())
          }}
        >
          Запросить постоянное хранилище
        </Button>
      )}
      {msg && <Notice>{msg}</Notice>}
      <p className="text-xs text-muted">Браузер может очистить данные при нехватке места — сохранность не гарантируется, поэтому важны резервные копии.</p>
    </div>
  )
}
