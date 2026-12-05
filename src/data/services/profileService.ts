import { systemTimeZone } from '@/domain/clock'
import { uuid } from '@/shared/lib/hash'
import { defaultCtx, type Ctx } from '../ctx'
import type { Profile } from '../types'

const ACTIVE_PROFILE_KEY = 'activeProfileId'

export function defaultProfile(now: Date): Profile {
  return {
    id: uuid(),
    createdAt: now.toISOString(),
    locale: 'ru',
    timezone: systemTimeZone(),
    timezoneAuto: true,
    dailyNewLimit: 5,
    dailyReviewLimit: 100,
    desiredRetention: 0.9,
    sessionMode: 'normal',
    theme: 'system',
    fontScale: 1,
    furigana: 'always',
    romaji: false,
    activeLanguageId: 'ja',
    currentTopicId: null,
    lastBackupAt: null,
    diagnosticDone: false,
    onboardingDone: false,
  }
}

/** Возвращает активный профиль, создавая его при первом запуске. */
export async function ensureProfile(ctx: Ctx = defaultCtx()): Promise<Profile> {
  const { db, clock } = ctx
  return db.transaction('rw', db.profiles, db.meta, async () => {
    const meta = await db.meta.get(ACTIVE_PROFILE_KEY)
    if (meta && typeof meta.value === 'string') {
      const p = await db.profiles.get(meta.value)
      if (p) return p
    }
    const existing = await db.profiles.toCollection().first()
    const profile = existing ?? defaultProfile(clock.now())
    if (!existing) await db.profiles.add(profile)
    await db.meta.put({ key: ACTIVE_PROFILE_KEY, value: profile.id })
    return profile
  })
}

export async function getActiveProfileId(ctx: Ctx = defaultCtx()): Promise<string | null> {
  const meta = await ctx.db.meta.get(ACTIVE_PROFILE_KEY)
  return typeof meta?.value === 'string' ? meta.value : null
}

export async function updateProfile(id: string, patch: Partial<Omit<Profile, 'id' | 'createdAt'>>, ctx: Ctx = defaultCtx()) {
  const n = await ctx.db.profiles.update(id, patch)
  if (n === 0) throw new Error('Профиль не найден')
}
