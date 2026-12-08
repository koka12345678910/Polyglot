/**
 * Импорт учебных пакетов: предварительный отчёт → проверка совместимости → atomic commit.
 * При сбое транзакция откатывается, прежний пакет остаётся рабочим.
 * Обновление сохраняет стабильные ID; исчезнувшие элементы помечаются retired.
 */
import { readPackArchive } from '@/content/archive'
import { mimeMatches, sniffMime } from '@/content/media'
import type { PackData } from '@/content/schema'
import { parsePackFiles, validatePack, type ValidationIssue, type ValidationReport } from '@/content/validate'
import { sha256Hex } from '@/shared/lib/hash'
import { CONTENT_TABLES, searchKeysFor } from '../db'
import { defaultCtx, describeStorageError, type Ctx } from '../ctx'
import type { InstalledPack, MediaRecord } from '../types'

export type ImportAction = 'install' | 'update' | 'reinstall' | 'downgrade'

export interface PreparedImport {
  ok: boolean
  action: ImportAction | null
  data: PackData | null
  media: Map<string, Uint8Array>
  checksum: string
  existing: InstalledPack | null
  report: ValidationReport
  sizeBytes: number
}

function cmpSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** Все ID контента из других установленных пакетов: ID → пакет (для ссылок и конфликтов). */
export async function externalIdOwners(ctx: Ctx, excludePackId: string): Promise<Map<string, string>> {
  const owners = new Map<string, string>()
  const { db } = ctx
  for (const t of [db.skills, db.words, db.kanji, db.lessons, db.exercises, db.grammar, db.particles, db.sources, db.media, db.exams, db.topics] as const) {
    await (t as typeof db.skills).each((r) => {
      if (r.packId !== excludePackId) owners.set(r.id, r.packId)
    })
  }
  return owners
}

export async function prepareImport(bytes: Uint8Array, ctx: Ctx = defaultCtx()): Promise<PreparedImport> {
  const checksum = await sha256Hex(bytes)
  const fail = (issues: ValidationIssue[]): PreparedImport => ({
    ok: false,
    action: null,
    data: null,
    media: new Map(),
    checksum,
    existing: null,
    report: { ok: false, issues, stats: {} },
    sizeBytes: bytes.byteLength,
  })

  const raw = await readPackArchive(bytes)
  if (raw.issues.some((i) => i.level === 'error')) return fail(raw.issues)
  const parsed = parsePackFiles({ manifest: raw.manifest, files: raw.files })
  if (!parsed.data) return fail([...raw.issues, ...parsed.issues])
  const data = parsed.data

  // Элементы заменяемых пакетов — не чужие: они перейдут к новому пакету. Ссылаться на них,
  // не включив в пакет, нельзя: после замены они станут retired.
  const superseded = new Set(data.manifest.supersedes.filter((id) => id !== data.manifest.id))
  const owners = new Map([...(await externalIdOwners(ctx, data.manifest.id))].filter(([, owner]) => !superseded.has(owner)))
  const ext = new Set(owners.keys())
  const report = validatePack(data, { externalIds: ext, mediaPaths: new Set(raw.media.keys()) })
  report.issues.unshift(...raw.issues, ...parsed.issues)

  // Пакет не может переопределить элементы другого пакета: установка затёрла бы чужой контент.
  for (const key of ['skills', 'grammar', 'particles', 'words', 'kanji', 'lessons', 'exercises', 'topics', 'exams', 'sources', 'media'] as const) {
    for (const it of data[key]) {
      const owner = owners.get(it.id)
      if (owner) report.issues.push({ level: 'error', code: 'id-conflict', message: `ID ${it.id} уже принадлежит пакету ${owner}`, path: `${key}:${it.id}` })
    }
  }
  // Медиа проверяются по содержимому: сигнатура, размер и контрольная сумма из media.json.
  for (const m of data.media) {
    const bytes = raw.media.get(m.path)
    if (!bytes) continue
    if (!mimeMatches(m.mime, sniffMime(bytes)))
      report.issues.push({ level: 'error', code: 'media-type', message: `${m.path}: содержимое не соответствует типу ${m.mime}`, path: `media:${m.id}` })
    if (bytes.byteLength !== m.bytes || (await sha256Hex(bytes)) !== m.sha256)
      report.issues.push({ level: 'error', code: 'media-checksum', message: `${m.path}: размер или sha256 не совпадает с media.json`, path: `media:${m.id}` })
  }

  // Зависимости между пакетами
  for (const req of data.manifest.requires) {
    const dep = await ctx.db.packs.get(req.id)
    if (!dep) report.issues.push({ level: 'error', code: 'requires', message: `Требуется пакет ${req.id}, он не установлен` })
    else if (req.minVersion && cmpSemver(dep.version, req.minVersion) < 0)
      report.issues.push({ level: 'error', code: 'requires', message: `Требуется ${req.id} ≥ ${req.minVersion}, установлен ${dep.version}` })
  }
  // Язык должен быть известен: из этого пакета или ранее установленного
  if (!data.manifest.language && !(await ctx.db.languages.get(data.manifest.languageId))) {
    report.issues.push({ level: 'error', code: 'language', message: `Язык ${data.manifest.languageId} не описан (manifest.language)` })
  }
  for (const id of superseded) {
    const old = await ctx.db.packs.get(id)
    if (old)
      report.issues.push({
        level: 'warning',
        code: 'supersedes',
        message: `Заменит установленный пакет «${old.title}» (${id}): прогресс по совпадающим ID сохранится, остальные его элементы станут устаревшими`,
      })
  }
  report.ok = !report.issues.some((i) => i.level === 'error')

  const existing = (await ctx.db.packs.get(data.manifest.id)) ?? null
  let action: ImportAction = 'install'
  if (existing) {
    const c = cmpSemver(data.manifest.version, existing.version)
    action = c > 0 ? 'update' : c < 0 ? 'downgrade' : 'reinstall'
  }
  return { ok: report.ok, action, data, media: raw.media, checksum, existing, report, sizeBytes: bytes.byteLength }
}

export interface CommitResult {
  ok: boolean
  message: string
  retired: number
}

export async function commitImport(prep: PreparedImport, ctx: Ctx = defaultCtx()): Promise<CommitResult> {
  if (!prep.ok || !prep.data) return { ok: false, message: 'Пакет не прошёл проверку', retired: 0 }
  const { db, clock } = ctx
  const data = prep.data
  const packId = data.manifest.id
  const now = clock.now().toISOString()
  let retired = 0

  const tag = <T extends { id: string }>(items: T[]) => items.map((it) => ({ ...it, packId }))
  const superseded = data.manifest.supersedes.filter((id) => id !== packId)

  try {
    await db.transaction('rw', CONTENT_TABLES.map((t) => db.table(t)), async () => {
      // Пометить retired то, что исчезло из новой версии (без каскадного удаления).
      // Элементы заменяемых пакетов переходят к этому пакету: совпадающие перезапишутся, прочие — retired.
      const retire = async (table: string, newIds: Set<string>) => {
        for (const owner of [packId, ...superseded]) {
          const old = await db.table(table).where('packId').equals(owner).primaryKeys()
          for (const id of old as string[]) {
            if (!newIds.has(id)) {
              await db.table(table).update(id, { retired: true, packId })
              retired++
            }
          }
        }
      }
      const sets: [string, { id: string }[]][] = [
        ['skills', data.skills],
        ['grammar', data.grammar],
        ['particles', data.particles],
        ['words', data.words],
        ['kanji', data.kanji],
        ['lessons', data.lessons],
        ['exercises', data.exercises],
        ['topics', data.topics],
        ['exams', data.exams],
        ['sources', data.sources],
      ]
      for (const [table, items] of sets) await retire(table, new Set(items.map((i) => i.id)))

      await db.skills.bulkPut(tag(data.skills))
      await db.grammar.bulkPut(tag(data.grammar))
      await db.particles.bulkPut(tag(data.particles))
      await db.words.bulkPut(
        tag(data.words).map((w) => ({ ...w, searchKeys: searchKeysFor(w.spelling, w.reading, w.romaji, ...w.senses.map((s) => s.ru)) })),
      )
      await db.kanji.bulkPut(
        tag(data.kanji).map((k) => ({ ...k, searchKeys: searchKeysFor(k.character, ...k.onyomi, ...k.kunyomi, ...k.meaningsRu) })),
      )
      await db.lessons.bulkPut(tag(data.lessons))
      await db.exercises.bulkPut(tag(data.exercises))
      await db.topics.bulkPut(tag(data.topics))
      await db.exams.bulkPut(tag(data.exams))
      await db.sources.bulkPut(tag(data.sources))

      const mediaRecords: MediaRecord[] = data.media.map((m) => {
        const bytes = prep.media.get(m.path)
        return {
          id: m.id,
          packId,
          path: m.path,
          mime: m.mime,
          bytes: m.bytes,
          sha256: m.sha256,
          sourceId: m.sourceId,
          license: m.license,
          synthetic: m.synthetic,
          blob: bytes ? new Blob([bytes as BlobPart], { type: m.mime }) : null,
        }
      })
      await db.media.bulkPut(mediaRecords)
      for (const owner of superseded) {
        // Медиа заменённого пакета не удаляются (на них могут ссылаться личные карточки), а переходят к новому.
        await db.media.where('packId').equals(owner).modify({ packId })
        await db.packs.delete(owner)
      }

      if (data.manifest.language) {
        // Уровни объединяются: пакет не может «потерять» уровни, добавленные другими пакетами.
        const prev = await db.languages.get(data.manifest.language.id)
        const orderedLevels = [...data.manifest.language.orderedLevels]
        for (const l of prev?.orderedLevels ?? []) if (!orderedLevels.includes(l)) orderedLevels.push(l)
        await db.languages.put({ ...data.manifest.language, orderedLevels })
      }
      await db.packs.put({
        id: packId,
        languageId: data.manifest.languageId,
        version: data.manifest.version,
        schemaVersion: data.manifest.schemaVersion,
        checksum: prep.checksum,
        title: data.manifest.title,
        levels: data.manifest.levels,
        demo: data.manifest.demo ?? false,
        installedAt: prep.existing?.installedAt ?? now,
        updatedAt: now,
        licenses: data.manifest.licenses,
      })
    })
  } catch (e) {
    return { ok: false, message: describeStorageError(e), retired: 0 }
  }
  const verb = prep.action === 'update' ? 'обновлён' : prep.action === 'reinstall' ? 'переустановлен' : 'установлен'
  return { ok: true, message: `Пакет «${data.manifest.title}» ${verb} (v${data.manifest.version})`, retired }
}

/** Проверка наличия медиа пакета (для показа отсутствующего аудио). */
export async function missingMedia(ctx: Ctx = defaultCtx()): Promise<MediaRecord[]> {
  return ctx.db.media.filter((m) => !m.blob).toArray()
}

export async function fetchPack(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { cache: 'no-cache' })
  if (!res.ok) throw new Error(`Не удалось скачать пакет (HTTP ${res.status})`)
  return new Uint8Array(await res.arrayBuffer())
}
