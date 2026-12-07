/**
 * Резервная копия: ZIP с backup.json (все пользовательские таблицы) и контрольной суммой.
 * Восстановление — replace в одной транзакции (по умолчанию не merge).
 * Учебные пакеты не входят в копию: перечисляются явным списком для переустановки.
 * Черновики редактора входят целиком, включая их медиафайлы (editor-media/…).
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { z } from 'zod'
import { sha256Hex } from '@/shared/lib/hash'
import { DB_SCHEMA_VERSION, USER_TABLES, type UserTableName } from '../db'
import { defaultCtx, describeStorageError, type Ctx } from '../ctx'

export const BACKUP_FORMAT = 'polyglot-journey-backup'
export const BACKUP_VERSION = 1
const MAX_BACKUP_BYTES = 200 * 1024 * 1024

export interface BackupMeta {
  format: typeof BACKUP_FORMAT
  backupVersion: number
  dbSchemaVersion: number
  appVersion: string
  createdAt: string
  dataSha256: string
  counts: Record<string, number>
  packs: { id: string; version: string; title: string }[]
  /** Ресурсы, которые не входят в копию (пакеты, медиа пакетов). */
  notIncluded: string[]
}

const metaSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  backupVersion: z.number().int().min(1).max(BACKUP_VERSION),
  dbSchemaVersion: z.number().int().min(1),
  appVersion: z.string(),
  createdAt: z.string(),
  dataSha256: z.string().regex(/^[a-f0-9]{64}$/),
  counts: z.record(z.string(), z.number()),
  packs: z.array(z.object({ id: z.string(), version: z.string(), title: z.string() })),
  notIncluded: z.array(z.string()),
})

// Таблицы, которых нет в копиях старых версий схемы (v1), восстанавливаются пустыми.
const dataSchema = z.object(
  Object.fromEntries(USER_TABLES.map((t) => [t, z.array(z.record(z.string(), z.unknown())).default([])])) as Record<
    UserTableName,
    z.ZodDefault<z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>>
  >,
)

export async function exportBackup(appVersion: string, ctx: Ctx = defaultCtx()): Promise<{ bytes: Uint8Array; meta: BackupMeta; filename: string }> {
  const { db, clock } = ctx
  const now = clock.now()
  const data: Record<string, unknown[]> = {}
  await db.transaction('r', USER_TABLES.map((t) => db.table(t)), async () => {
    for (const t of USER_TABLES) data[t] = await db.table(t).toArray()
  })
  const packs = (await db.packs.toArray()).map((p) => ({ id: p.id, version: p.version, title: p.title }))
  const dataBytes = strToU8(JSON.stringify(data))
  // Медиа черновиков: отдельные файлы + индекс с контрольными суммами
  const editorFiles: Record<string, Uint8Array> = {}
  const editorIndex: EditorMediaIndexEntry[] = []
  const editorMedia = await db.editorMedia.toArray()
  for (const [i, m] of editorMedia.entries()) {
    const file = `editor-media/${i}`
    editorFiles[file] = m.bytes
    editorIndex.push({ key: m.key, draftId: m.draftId, path: m.path, type: m.mime, file, sha256: await sha256Hex(m.bytes) })
  }
  const meta: BackupMeta = {
    format: BACKUP_FORMAT,
    backupVersion: BACKUP_VERSION,
    dbSchemaVersion: DB_SCHEMA_VERSION,
    appVersion,
    createdAt: now.toISOString(),
    dataSha256: await sha256Hex(dataBytes),
    counts: Object.fromEntries(USER_TABLES.map((t) => [t, data[t]?.length ?? 0])),
    packs,
    notIncluded: packs.map((p) => `Учебный пакет ${p.title} (${p.id} v${p.version}) — установите заново из каталога или файла`),
  }
  const bytes = zipSync(
    {
      'meta.json': strToU8(JSON.stringify(meta, null, 2)),
      'data.json': dataBytes,
      'editor-media.json': strToU8(JSON.stringify(editorIndex)),
      ...editorFiles,
    },
    { level: 6 },
  )
  const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, '-')
  return { bytes, meta, filename: `polyglot-backup-${stamp}.zip` }
}

export async function markBackupDone(profileId: string, ctx: Ctx = defaultCtx()) {
  await ctx.db.profiles.update(profileId, { lastBackupAt: ctx.clock.now().toISOString() })
}

const EDITOR_MEDIA_FILE_RE = /^editor-media\/\d+$/

interface EditorMediaIndexEntry {
  key: string
  draftId: string
  path: string
  type: string
  file: string
  sha256: string
}

const editorIndexSchema = z.array(
  z.object({
    key: z.string().max(400),
    draftId: z.string().max(100),
    path: z.string().regex(/^media\/[A-Za-z0-9._-]+$/),
    type: z.string().max(60),
    file: z.string().regex(EDITOR_MEDIA_FILE_RE),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
)

export interface BackupPreview {
  ok: boolean
  error?: string
  meta?: BackupMeta
  data?: Record<UserTableName, Record<string, unknown>[]>
  editorMedia?: { key: string; draftId: string; path: string; mime: string; bytes: Uint8Array }[]
  missingPacks: { id: string; version: string; title: string }[]
}

export async function previewBackup(bytes: Uint8Array, ctx: Ctx = defaultCtx()): Promise<BackupPreview> {
  const fail = (error: string): BackupPreview => ({ ok: false, error, missingPacks: [] })
  if (bytes.byteLength > MAX_BACKUP_BYTES) return fail('Файл слишком большой')
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: (f) => f.name === 'meta.json' || f.name === 'data.json' || f.name === 'editor-media.json' || EDITOR_MEDIA_FILE_RE.test(f.name),
    })
  } catch {
    return fail('Файл не является архивом резервной копии')
  }
  const metaBytes = files['meta.json']
  const dataBytes = files['data.json']
  if (!metaBytes || !dataBytes) return fail('В архиве нет meta.json или data.json')
  let metaRaw: unknown
  let dataRaw: unknown
  try {
    metaRaw = JSON.parse(strFromU8(metaBytes))
    dataRaw = JSON.parse(strFromU8(dataBytes))
  } catch {
    return fail('Повреждённый JSON в резервной копии')
  }
  const meta = metaSchema.safeParse(metaRaw)
  if (!meta.success) return fail('Неизвестный формат или версия резервной копии')
  if (meta.data.dbSchemaVersion > DB_SCHEMA_VERSION) return fail('Копия создана более новой версией приложения — обновите приложение')
  if ((await sha256Hex(dataBytes)) !== meta.data.dataSha256) return fail('Контрольная сумма не совпадает — файл повреждён')
  const data = dataSchema.safeParse(dataRaw)
  if (!data.success) return fail('Структура данных не соответствует схеме')
  // Медиа черновиков (в копиях старых версий их нет)
  const editorMedia: NonNullable<BackupPreview['editorMedia']> = []
  if (files['editor-media.json']) {
    let idxRaw: unknown
    try {
      idxRaw = JSON.parse(strFromU8(files['editor-media.json']))
    } catch {
      return fail('Повреждённый индекс медиа черновиков')
    }
    const idx = editorIndexSchema.safeParse(idxRaw)
    if (!idx.success) return fail('Индекс медиа черновиков не соответствует схеме')
    for (const e of idx.data) {
      const fileBytes = files[e.file]
      if (!fileBytes || (await sha256Hex(fileBytes)) !== e.sha256) return fail(`Медиафайл черновика ${e.path} повреждён или отсутствует`)
      editorMedia.push({ key: e.key, draftId: e.draftId, path: e.path, mime: e.type, bytes: fileBytes })
    }
  }
  const installed = new Set((await ctx.db.packs.toArray()).map((p) => p.id))
  return {
    ok: true,
    meta: meta.data as BackupMeta,
    data: data.data as Record<UserTableName, Record<string, unknown>[]>,
    editorMedia,
    missingPacks: meta.data.packs.filter((p) => !installed.has(p.id)),
  }
}

/** Полная замена пользовательских данных. При ошибке транзакция откатывается. */
export async function restoreBackup(preview: BackupPreview, ctx: Ctx = defaultCtx()): Promise<{ ok: boolean; message: string }> {
  if (!preview.ok || !preview.data) return { ok: false, message: preview.error ?? 'Копия не проверена' }
  const { db } = ctx
  const data = preview.data
  try {
    await db.transaction('rw', [...USER_TABLES.map((t) => db.table(t)), db.editorMedia, db.meta], async () => {
      for (const t of USER_TABLES) {
        await db.table(t).clear()
        await db.table(t).bulkAdd(data[t])
      }
      await db.editorMedia.clear()
      await db.editorMedia.bulkAdd(preview.editorMedia ?? [])
      const first = data.profiles[0] as { id?: string } | undefined
      if (first?.id) await db.meta.put({ key: 'activeProfileId', value: first.id })
    })
  } catch (e) {
    return { ok: false, message: describeStorageError(e) }
  }
  return { ok: true, message: 'Данные восстановлены из резервной копии' }
}

export const BACKUP_REMINDER_DAYS = 7

/** Пора ли напомнить о резервной копии (есть данные, а копии нет или она старше 7 дней). */
export function backupReminderDue(lastBackupAt: string | null, hasData: boolean, now: Date): boolean {
  if (!hasData) return false
  return !lastBackupAt || now.getTime() - Date.parse(lastBackupAt) > BACKUP_REMINDER_DAYS * 24 * 3_600_000
}
