import { DEFAULT_XP_CONFIG, type XpReason } from '@/domain/rpg/xp'
import { uuid } from '@/shared/lib/hash'
import type { PolyglotDB } from '../db'
import type { XpEventRecord } from '../types'

/**
 * Начислить XP идемпотентно (вызывать внутри транзакции, включающей xpEvents).
 * Повторная отправка/перезагрузка с тем же ключом не начисляет второй раз.
 */
export async function awardXp(
  db: PolyglotDB,
  e: { profileId: string; key: string; reason: Exclude<XpReason, 'undo'>; at: Date; localDate: string; amount?: number },
): Promise<XpEventRecord | null> {
  const exists = await db.xpEvents.where('uniqueEventKey').equals(e.key).first()
  if (exists) return null
  const rec: XpEventRecord = {
    id: uuid(),
    profileId: e.profileId,
    uniqueEventKey: e.key,
    amount: e.amount ?? DEFAULT_XP_CONFIG[e.reason],
    reason: e.reason,
    createdAt: e.at.toISOString(),
    localDate: e.localDate,
  }
  await db.xpEvents.add(rec)
  return rec
}

/** Обратимое событие: компенсирует ранее начисленный XP (например, при Undo). */
export async function compensateXp(db: PolyglotDB, original: XpEventRecord, at: Date, localDate: string) {
  const key = `undo:${original.id}`
  if (await db.xpEvents.where('uniqueEventKey').equals(key).first()) return
  await db.xpEvents.add({
    id: uuid(),
    profileId: original.profileId,
    uniqueEventKey: key,
    amount: -original.amount,
    reason: 'undo',
    createdAt: at.toISOString(),
    localDate,
  })
}

export async function totalXp(db: PolyglotDB, profileId: string): Promise<number> {
  let sum = 0
  await db.xpEvents.where('profileId').equals(profileId).each((e) => {
    sum += e.amount
  })
  return Math.max(0, sum)
}
