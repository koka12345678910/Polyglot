import { systemClock, systemTimeZone, localDateIn, type Clock } from '@/domain/clock'
import { getDb, type PolyglotDB } from './db'
import type { Profile } from './types'

/** Зависимости сервисов: БД и часы внедряются (тесты подменяют). */
export interface Ctx {
  db: PolyglotDB
  clock: Clock
}

export function defaultCtx(): Ctx {
  return { db: getDb(), clock: systemClock }
}

export function profileTimeZone(p: Pick<Profile, 'timezone' | 'timezoneAuto'>): string {
  return p.timezoneAuto ? systemTimeZone() : p.timezone
}

export function localDateFor(p: Pick<Profile, 'timezone' | 'timezoneAuto'>, at: Date): string {
  return localDateIn(at, profileTimeZone(p))
}

/** Ошибка записи в хранилище — показываем честное сообщение, без ложного success. */
export class StorageError extends Error {
  constructor(
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'StorageError'
  }
}

export function describeStorageError(e: unknown): string {
  const name = (e as { name?: string })?.name ?? ''
  const inner = (e as { inner?: { name?: string } })?.inner?.name ?? ''
  if (name === 'QuotaExceededError' || inner === 'QuotaExceededError')
    return 'Недостаточно места в хранилище браузера. Удалите неиспользуемые пакеты или освободите место на устройстве.'
  if (e instanceof StorageError) return e.message
  if (e instanceof Error) return `Ошибка сохранения: ${e.message}`
  return 'Неизвестная ошибка сохранения'
}
