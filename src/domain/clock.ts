/** Внедряемые источники времени и случайности — для воспроизводимых тестов. */
export interface Clock {
  now(): Date
}

export interface Rng {
  /** Равномерное число в [0, 1). */
  next(): number
}

export const systemClock: Clock = { now: () => new Date() }

export const mathRng: Rng = { next: () => Math.random() }

export function fixedClock(iso: string): Clock & { set(iso: string): void; advance(ms: number): void } {
  let t = new Date(iso).getTime()
  return {
    now: () => new Date(t),
    set: (v: string) => {
      t = new Date(v).getTime()
    },
    advance: (ms: number) => {
      t += ms
    },
  }
}

/** Детерминированный ГПСЧ mulberry32. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
  }
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1))
    const tmp = a[i] as T
    a[i] = a[j] as T
    a[j] = tmp
  }
  return a
}

/** Локальная дата YYYY-MM-DD в заданной IANA timezone. */
export function localDateIn(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
    return `${get('year')}-${get('month')}-${get('day')}`
  } catch {
    // Неизвестная timezone — используем UTC, а не роняем приложение.
    return date.toISOString().slice(0, 10)
  }
}

export function systemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export const HOUR_MS = 3_600_000
export const DAY_MS = 24 * HOUR_MS
