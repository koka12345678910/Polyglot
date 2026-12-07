/**
 * Редактор контента: черновики пакетов, CRUD элементов, медиа, диагностика, публикация, ZIP.
 *
 * - Черновик хранится отдельно (editorDrafts / editorMedia) и не влияет на обучение.
 * - Публикация = сборка ZIP → тот же импорт, что для внешних пакетов (проверка схем, ссылок,
 *   циклов, медиа, конфликтов ID) → атомарная установка. При ошибке база не меняется.
 * - ID элементов стабильны: после создания ID не редактируется (история и прогресс привязаны к нему).
 */
import { buildPackArchive, readPackArchive } from '@/content/archive'
import { MAX_MEDIA_BYTES, safeMediaPath, sniffMime } from '@/content/media'
import { PACK_FILE_KEYS, PACK_SCHEMA_VERSION, type PackFileName } from '@/content/schema'
import { parsePackFiles, type ValidationIssue, type ValidationReport } from '@/content/validate'
import { sha256Hex, uuid } from '@/shared/lib/hash'
import { defaultCtx, describeStorageError, StorageError, type Ctx } from '../ctx'
import type { EditorCollection, EditorDraft, EditorMediaRecord } from '../types'
import { commitImport, externalIdOwners, prepareImport, type CommitResult, type PreparedImport } from './packService'

export const EDITOR_COLLECTIONS: readonly EditorCollection[] = [
  'skills',
  'grammar',
  'particles',
  'words',
  'kanji',
  'lessons',
  'exercises',
  'topics',
  'exams',
  'sources',
  'media',
]

const FILE_BY_COLLECTION = Object.fromEntries(Object.entries(PACK_FILE_KEYS).map(([file, key]) => [key, file])) as Record<EditorCollection, PackFileName>

const emptyItems = (): EditorDraft['items'] =>
  Object.fromEntries(EDITOR_COLLECTIONS.map((c) => [c, []])) as unknown as EditorDraft['items']

const mediaKey = (draftId: string, path: string) => `${draftId}|${path}`

export function bumpPatch(v: string): string {
  const [a = 0, b = 0, c = 0] = v.split('.').map(Number)
  return `${a}.${b}.${c + 1}`
}

export function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof EditorError) throw e
    throw new StorageError(describeStorageError(e), e)
  }
}

/** Ошибка действия пользователя в редакторе (не сбой хранилища). */
export class EditorError extends Error {}

// ---------- Черновики ----------

export async function listDrafts(ctx: Ctx = defaultCtx()): Promise<EditorDraft[]> {
  return (await ctx.db.editorDrafts.toArray()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getDraft(id: string, ctx: Ctx = defaultCtx()): Promise<EditorDraft | undefined> {
  return ctx.db.editorDrafts.get(id)
}

export interface NewDraftInput {
  packId: string
  title: string
  languageId: string
  levels: string[]
}

export async function createDraft(input: NewDraftInput, ctx: Ctx = defaultCtx()): Promise<EditorDraft> {
  const now = ctx.clock.now().toISOString()
  if (!/^[a-z0-9]+(\.[a-z0-9_-]+)+$/.test(input.packId)) throw new EditorError('ID пакета: латиница в нижнем регистре, цифры и точки, например user.my-words')
  if ((await ctx.db.packs.get(input.packId)) || (await ctx.db.editorDrafts.filter((d) => d.manifest.id === input.packId).count()))
    throw new EditorError(`Пакет или черновик ${input.packId} уже существует`)
  const draft: EditorDraft = {
    id: uuid(),
    manifest: {
      id: input.packId,
      languageId: input.languageId,
      version: '0.1.0',
      title: input.title.trim() || input.packId,
      levels: input.levels.length ? input.levels : ['N5'],
      licenses: [{ id: 'original', notice: 'Собственные учебные материалы пользователя.' }],
    },
    items: emptyItems(),
    basedOn: null,
    createdAt: now,
    updatedAt: now,
    lastPublishedAt: null,
    lastPublishedVersion: null,
  }
  await guard(() => ctx.db.editorDrafts.add(draft))
  return draft
}

export async function saveDraft(draft: EditorDraft, ctx: Ctx = defaultCtx()): Promise<EditorDraft> {
  const next = { ...draft, updatedAt: ctx.clock.now().toISOString() }
  await guard(() => ctx.db.editorDrafts.put(next))
  return next
}

export async function updateManifest(draftId: string, patch: Partial<EditorDraft['manifest']>, ctx: Ctx = defaultCtx()): Promise<EditorDraft> {
  const draft = await requireDraft(draftId, ctx)
  if (patch.id && patch.id !== draft.manifest.id && draft.lastPublishedAt) throw new EditorError('ID опубликованного пакета менять нельзя')
  return saveDraft({ ...draft, manifest: { ...draft.manifest, ...patch } }, ctx)
}

export async function deleteDraft(draftId: string, ctx: Ctx = defaultCtx()): Promise<void> {
  await guard(() =>
    ctx.db.transaction('rw', ctx.db.editorDrafts, ctx.db.editorMedia, async () => {
      await ctx.db.editorMedia.where('draftId').equals(draftId).delete()
      await ctx.db.editorDrafts.delete(draftId)
    }),
  )
}

async function requireDraft(draftId: string, ctx: Ctx): Promise<EditorDraft> {
  const d = await ctx.db.editorDrafts.get(draftId)
  if (!d) throw new EditorError('Черновик не найден')
  return d
}

// ---------- Элементы ----------

export function findItem(draft: EditorDraft, id: string): { collection: EditorCollection; item: Record<string, unknown> } | null {
  for (const c of EDITOR_COLLECTIONS) {
    const item = draft.items[c].find((i) => i.id === id)
    if (item) return { collection: c, item }
  }
  return null
}

/** Где используется ID (по всем текстовым полям черновика). */
export function usagesOf(draft: EditorDraft, id: string): { collection: EditorCollection; id: string }[] {
  const out: { collection: EditorCollection; id: string }[] = []
  const needle = JSON.stringify(id).slice(1, -1)
  for (const c of EDITOR_COLLECTIONS) {
    for (const it of draft.items[c]) {
      if (it.id === id) continue
      const json = JSON.stringify(it)
      if (json.includes(`"${needle}"`) || json.includes(`|${needle}]]`)) out.push({ collection: c, id: String(it.id) })
    }
  }
  return out
}

/** Создать или сохранить элемент. Новый ID должен быть уникален в черновике и среди чужих пакетов. */
export async function upsertItem(
  draftId: string,
  collection: EditorCollection,
  item: Record<string, unknown>,
  opts: { isNew: boolean },
  ctx: Ctx = defaultCtx(),
): Promise<EditorDraft> {
  const draft = await requireDraft(draftId, ctx)
  const id = String(item.id ?? '')
  if (!/^[a-z0-9]+(\.[a-z0-9_-]+)+$/.test(id)) throw new EditorError('ID: латиница в нижнем регистре, цифры, точки, - и _ (например user.word.neko)')
  const list = [...draft.items[collection]]
  const idx = list.findIndex((i) => i.id === id)
  if (opts.isNew) {
    if (findItem(draft, id)) throw new EditorError(`ID ${id} уже есть в этом черновике`)
    const owner = (await externalIdOwners(ctx, draft.manifest.id)).get(id)
    if (owner) throw new EditorError(`ID ${id} уже занят пакетом ${owner}`)
    list.push(item)
  } else {
    if (idx === -1) throw new EditorError('Элемент не найден — возможно, он удалён')
    list[idx] = item
  }
  return saveDraft({ ...draft, items: { ...draft.items, [collection]: list } }, ctx)
}

export async function deleteItem(draftId: string, collection: EditorCollection, id: string, ctx: Ctx = defaultCtx()): Promise<EditorDraft> {
  const draft = await requireDraft(draftId, ctx)
  const removed = draft.items[collection].find((i) => i.id === id)
  const next = await saveDraft({ ...draft, items: { ...draft.items, [collection]: draft.items[collection].filter((i) => i.id !== id) } }, ctx)
  if (collection === 'media' && removed?.path) await guard(() => ctx.db.editorMedia.delete(mediaKey(draftId, String(removed.path))))
  return next
}

// ---------- Медиа ----------

export interface MediaUpload {
  name: string
  bytes: Uint8Array
}

/**
 * Загрузить файл медиа в черновик. Тип определяется по содержимому; заявленное расширение не важно.
 * Если elementId уже есть — файл заменяется (ID сохраняется).
 */
export async function putMediaFile(
  draftId: string,
  meta: { id: string; sourceId: string; license: string; synthetic: boolean },
  file: MediaUpload,
  ctx: Ctx = defaultCtx(),
): Promise<EditorDraft> {
  if (file.bytes.byteLength === 0) throw new EditorError('Пустой файл')
  if (file.bytes.byteLength > MAX_MEDIA_BYTES) throw new EditorError(`Файл больше ${MAX_MEDIA_BYTES / 1024 / 1024} МБ`)
  const mime = sniffMime(file.bytes)
  if (!mime) throw new EditorError('Неподдерживаемый формат. Аудио: MP3, M4A/AAC, OGG, WAV; изображения: PNG, JPEG, WebP')
  const draft = await requireDraft(draftId, ctx)
  const existing = draft.items.media.find((m) => m.id === meta.id)
  const taken = new Set(draft.items.media.filter((m) => m.id !== meta.id).map((m) => String(m.path)))
  const path = safeMediaPath(file.name, mime, taken)
  const entry = { ...meta, path, mime, bytes: file.bytes.byteLength, sha256: await sha256Hex(file.bytes) }
  if (!existing) {
    if (findItem(draft, meta.id)) throw new EditorError(`ID ${meta.id} уже есть в этом черновике`)
    const owner = (await externalIdOwners(ctx, draft.manifest.id)).get(meta.id)
    if (owner) throw new EditorError(`ID ${meta.id} уже занят пакетом ${owner}`)
  }
  const media = existing ? draft.items.media.map((m) => (m.id === meta.id ? entry : m)) : [...draft.items.media, entry]
  const next: EditorDraft = { ...draft, items: { ...draft.items, media }, updatedAt: ctx.clock.now().toISOString() }
  await guard(() =>
    ctx.db.transaction('rw', ctx.db.editorDrafts, ctx.db.editorMedia, async () => {
      if (existing?.path) await ctx.db.editorMedia.delete(mediaKey(draftId, String(existing.path)))
      const rec: EditorMediaRecord = { key: mediaKey(draftId, path), draftId, path, mime, bytes: file.bytes }
      await ctx.db.editorMedia.put(rec)
      await ctx.db.editorDrafts.put(next)
    }),
  )
  return next
}

export async function draftMediaFile(draftId: string, path: string, ctx: Ctx = defaultCtx()): Promise<EditorMediaRecord | null> {
  return (await ctx.db.editorMedia.get(mediaKey(draftId, path))) ?? null
}

// ---------- Сборка пакета ----------

export interface BuiltDraft {
  manifest: Record<string, unknown>
  files: Record<string, unknown>
  media: Map<string, Uint8Array>
  /** Пакеты, на которые ссылается черновик (вычислено автоматически). */
  requires: { id: string; minVersion: string }[]
  missingMedia: string[]
}

/** Черновик → файлы пакета. requires и описание языка (новые уровни) вычисляются автоматически. */
export async function buildDraft(draft: EditorDraft, ctx: Ctx = defaultCtx()): Promise<BuiltDraft> {
  const files: Record<string, unknown> = {}
  for (const c of EDITOR_COLLECTIONS) if (draft.items[c].length) files[FILE_BY_COLLECTION[c]] = draft.items[c]

  // Ссылки на элементы других пакетов → requires
  const owners = await externalIdOwners(ctx, draft.manifest.id)
  const json = JSON.stringify(draft.items)
  const used = new Set<string>()
  for (const m of json.matchAll(/"([a-z0-9]+(?:\.[a-z0-9_-]+)+)"|\|([a-z0-9]+(?:\.[a-z0-9_-]+)+)\]\]/g)) {
    const id = m[1] ?? m[2]
    const owner = id ? owners.get(id) : undefined
    if (owner) used.add(owner)
  }
  const requires: BuiltDraft['requires'] = []
  for (const packId of [...used].sort()) {
    const p = await ctx.db.packs.get(packId)
    if (p) requires.push({ id: packId, minVersion: p.version })
  }

  // Язык: если установлен — добавить в его шкалу уровни черновика, которых там нет
  let language = draft.manifest.language
  const installedLang = await ctx.db.languages.get(draft.manifest.languageId)
  if (installedLang) {
    const missing = draft.manifest.levels.filter((l) => !installedLang.orderedLevels.includes(l))
    language = missing.length ? { ...installedLang, orderedLevels: [...installedLang.orderedLevels, ...missing] } : undefined
  }

  const media = new Map<string, Uint8Array>()
  const missingMedia: string[] = []
  for (const m of draft.items.media) {
    const path = String(m.path ?? '')
    const file = await draftMediaFile(draft.id, path, ctx)
    if (file) media.set(path, file.bytes)
    else missingMedia.push(path)
  }

  const manifest: Record<string, unknown> = {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: draft.manifest.id,
    languageId: draft.manifest.languageId,
    version: draft.manifest.version,
    title: draft.manifest.title,
    ...(draft.manifest.description ? { description: draft.manifest.description } : {}),
    levels: draft.manifest.levels,
    ...(language ? { language } : {}),
    requires,
    licenses: draft.manifest.licenses,
  }
  return { manifest, files, media, requires, missingMedia }
}

export async function exportDraftZip(draft: EditorDraft, ctx: Ctx = defaultCtx()): Promise<{ bytes: Uint8Array; filename: string }> {
  const built = await buildDraft(draft, ctx)
  const bytes = await buildPackArchive(built.manifest, built.files, built.media)
  return { bytes, filename: `${draft.manifest.id}-${draft.manifest.version}.zip` }
}

/** Полная проверка черновика тем же импортом, что и при публикации (без записи в базу). */
export async function validateDraft(draft: EditorDraft, ctx: Ctx = defaultCtx()): Promise<{ report: ValidationReport; prepared: PreparedImport }> {
  const { bytes } = await exportDraftZip(draft, ctx)
  const prepared = await prepareImport(bytes, ctx)
  const issues: ValidationIssue[] = [...prepared.report.issues]
  return { report: { ...prepared.report, issues }, prepared }
}

export interface PublishResult extends CommitResult {
  report: ValidationReport
  version: string | null
}

/**
 * Публикация в локальную учебную базу. Версия повышается автоматически, если не больше установленной.
 * При ошибках проверки ничего не устанавливается.
 */
export async function publishDraft(draftId: string, ctx: Ctx = defaultCtx()): Promise<PublishResult> {
  let draft = await requireDraft(draftId, ctx)
  const installed = await ctx.db.packs.get(draft.manifest.id)
  // Новая версия только в памяти: в черновик она попадает лишь после успешной установки
  if (installed && cmpVersion(draft.manifest.version, installed.version) <= 0) {
    draft = { ...draft, manifest: { ...draft.manifest, version: bumpPatch(installed.version) } }
  }
  const { report, prepared } = await validateDraft(draft, ctx)
  if (!prepared.ok) return { ok: false, message: 'Черновик не прошёл проверку — исправьте ошибки', retired: 0, report, version: null }
  const res = await commitImport(prepared, ctx)
  if (res.ok) {
    const now = ctx.clock.now().toISOString()
    await saveDraft({ ...draft, lastPublishedAt: now, lastPublishedVersion: draft.manifest.version }, ctx)
  }
  return { ...res, report, version: res.ok ? draft.manifest.version : null }
}

// ---------- Импорт в редактор ----------

/** ZIP пакета → новый черновик. Безопасность архива и схемы проверяются так же, как при установке. */
export async function importZipAsDraft(bytes: Uint8Array, ctx: Ctx = defaultCtx()): Promise<{ draft: EditorDraft | null; issues: ValidationIssue[] }> {
  const raw = await readPackArchive(bytes)
  if (raw.issues.some((i) => i.level === 'error')) return { draft: null, issues: raw.issues }
  const parsed = parsePackFiles({ manifest: raw.manifest, files: raw.files })
  if (!parsed.data) return { draft: null, issues: [...raw.issues, ...parsed.issues] }
  const d = parsed.data
  if (await ctx.db.editorDrafts.filter((x) => x.manifest.id === d.manifest.id).count())
    return { draft: null, issues: [{ level: 'error', code: 'exists', message: `Черновик пакета ${d.manifest.id} уже есть — удалите его или отредактируйте` }] }
  const now = ctx.clock.now().toISOString()
  const items = emptyItems()
  for (const c of EDITOR_COLLECTIONS) items[c] = (d[c] as unknown as Record<string, unknown>[]).map((x) => ({ ...x }))
  const installed = await ctx.db.packs.get(d.manifest.id)
  const draft: EditorDraft = {
    id: uuid(),
    manifest: {
      id: d.manifest.id,
      languageId: d.manifest.languageId,
      version: d.manifest.version,
      title: d.manifest.title,
      ...(d.manifest.description ? { description: d.manifest.description } : {}),
      levels: d.manifest.levels,
      ...(d.manifest.language ? { language: d.manifest.language } : {}),
      licenses: d.manifest.licenses,
    },
    items,
    basedOn: installed ? { packId: installed.id, version: installed.version } : null,
    createdAt: now,
    updatedAt: now,
    lastPublishedAt: null,
    lastPublishedVersion: null,
  }
  await guard(() =>
    ctx.db.transaction('rw', ctx.db.editorDrafts, ctx.db.editorMedia, async () => {
      await ctx.db.editorDrafts.add(draft)
      for (const [path, b] of raw.media) {
        const mime = d.media.find((m) => m.path === path)?.mime ?? 'application/octet-stream'
        await ctx.db.editorMedia.put({ key: mediaKey(draft.id, path), draftId: draft.id, path, mime, bytes: b })
      }
    }),
  )
  return { draft, issues: parsed.issues }
}

/** Установленный пакет → черновик (для расширения). Устаревшие (retired) элементы не переносятся. */
export async function draftFromInstalled(packId: string, ctx: Ctx = defaultCtx()): Promise<EditorDraft> {
  const { db } = ctx
  const pack = await db.packs.get(packId)
  if (!pack) throw new EditorError('Пакет не установлен')
  if (await db.editorDrafts.filter((x) => x.manifest.id === packId).count()) throw new EditorError(`Черновик пакета ${packId} уже есть`)
  const lang = await db.languages.get(pack.languageId)
  const strip = (r: Record<string, unknown>) => {
    const { packId: _p, searchKeys: _s, retired: _r, blob: _b, ...rest } = r
    void _p
    void _s
    void _r
    void _b
    return rest
  }
  const items = emptyItems()
  const blobs: EditorMediaRecord[] = []
  const id = uuid()
  for (const c of EDITOR_COLLECTIONS) {
    const rows = (await db.table(c).where('packId').equals(packId).toArray()) as Record<string, unknown>[]
    const active = rows.filter((r) => !r.retired)
    items[c] = active.map(strip)
    if (c === 'media')
      for (const r of active)
        if (r.blob instanceof Blob)
          blobs.push({ key: mediaKey(id, String(r.path)), draftId: id, path: String(r.path), mime: String(r.mime), bytes: new Uint8Array(await r.blob.arrayBuffer()) })
  }
  const now = ctx.clock.now().toISOString()
  const draft: EditorDraft = {
    id,
    manifest: {
      id: pack.id,
      languageId: pack.languageId,
      version: pack.version,
      title: pack.title,
      levels: pack.levels,
      ...(lang ? { language: { id: lang.id, locale: lang.locale, title: lang.title, levelScheme: lang.levelScheme, orderedLevels: lang.orderedLevels } } : {}),
      licenses: pack.licenses,
    },
    items,
    basedOn: { packId: pack.id, version: pack.version },
    createdAt: now,
    updatedAt: now,
    lastPublishedAt: null,
    lastPublishedVersion: null,
  }
  await guard(() =>
    db.transaction('rw', db.editorDrafts, db.editorMedia, async () => {
      await db.editorDrafts.add(draft)
      await db.editorMedia.bulkPut(blobs)
    }),
  )
  return draft
}
