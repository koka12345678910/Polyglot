import { buildPackArchive } from '@/content/archive'
import { fixedClock } from '@/domain/clock'
import { PolyglotDB, setDb } from '@/data/db'
import type { Ctx } from '@/data/ctx'
import { defaultProfile } from '@/data/services/profileService'
import { commitImport, prepareImport } from '@/data/services/packService'
import type { Profile } from '@/data/types'
import { readSourcePack } from '../scripts/content-lib'

let n = 0

export function makeCtx(iso = '2026-03-01T09:00:00.000Z') {
  const db = new PolyglotDB(`test-${Date.now()}-${n++}`)
  setDb(db)
  const clock = fixedClock(iso)
  const ctx: Ctx = { db, clock }
  return { db, clock, ctx }
}

export async function makeProfile(ctx: Ctx, patch: Partial<Profile> = {}): Promise<Profile> {
  const p = { ...defaultProfile(ctx.clock.now()), timezone: 'Europe/Moscow', timezoneAuto: false, ...patch }
  await ctx.db.profiles.add(p)
  await ctx.db.meta.put({ key: 'activeProfileId', value: p.id })
  return p
}

/** ZIP демо-пакета из content-src (с возможностью модифицировать файлы). */
export async function demoPackZip(mutate?: (files: Record<string, unknown>, manifest: Record<string, unknown>) => void): Promise<Uint8Array> {
  const src = readSourcePack('ja.demo.n5')
  const files = structuredClone(src.jsonFiles)
  const manifest = structuredClone(src.manifestRaw)
  mutate?.(files, manifest)
  return buildPackArchive(manifest, files, src.media)
}

export async function installDemo(ctx: Ctx, mutate?: Parameters<typeof demoPackZip>[0]) {
  const prep = await prepareImport(await demoPackZip(mutate), ctx)
  if (!prep.ok) throw new Error(JSON.stringify(prep.report.issues.filter((i) => i.level === 'error')))
  const r = await commitImport(prep, ctx)
  if (!r.ok) throw new Error(r.message)
  return prep
}
