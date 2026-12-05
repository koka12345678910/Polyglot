/**
 * Безопасное чтение архива учебного пакета (ZIP).
 * Ограничения размеров, запрет path traversal, HTML/JS и любых файлов,
 * кроме JSON-данных и медиа в media/.
 */
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { sha256Hex } from '@/shared/lib/hash'
import type { ValidationIssue } from './validate'

export const LIMITS = {
  maxArchiveBytes: 80 * 1024 * 1024,
  maxUnpackedBytes: 250 * 1024 * 1024,
  maxFiles: 3000,
  maxJsonBytes: 20 * 1024 * 1024,
}

const JSON_FILE_RE = /^[a-z_-]+\.json$/
const MEDIA_FILE_RE = /^media\/[A-Za-z0-9._-]+\.(mp3|m4a|aac|ogg|wav|png|jpe?g|webp)$/i

export function checkEntryPath(path: string): string | null {
  if (path.endsWith('/')) return null // каталоги игнорируем
  if (path.includes('\\')) return 'обратный слэш в пути'
  if (path.startsWith('/') || /^[a-z]:/i.test(path)) return 'абсолютный путь'
  if (path.split('/').some((seg) => seg === '..' || seg === '.')) return 'path traversal (..)'
  if ([...path].some((ch) => ch.charCodeAt(0) < 32)) return 'управляющие символы в имени'
  if (JSON_FILE_RE.test(path) || MEDIA_FILE_RE.test(path)) return null
  return 'недопустимый тип файла (разрешены только *.json и медиа в media/)'
}

export interface RawPack {
  manifest: unknown
  files: Record<string, unknown>
  media: Map<string, Uint8Array>
  issues: ValidationIssue[]
}

export async function readPackArchive(bytes: Uint8Array): Promise<RawPack> {
  const issues: ValidationIssue[] = []
  const fail = (code: string, message: string): RawPack => ({
    manifest: null,
    files: {},
    media: new Map(),
    issues: [...issues, { level: 'error', code, message }],
  })

  if (bytes.byteLength > LIMITS.maxArchiveBytes) return fail('too-large', `Архив больше ${LIMITS.maxArchiveBytes / 1024 / 1024} МБ`)

  let entries: Record<string, Uint8Array>
  let total = 0
  let count = 0
  let pathError: string | null = null
  try {
    entries = unzipSync(bytes, {
      filter(file) {
        count++
        total += file.originalSize
        if (count > LIMITS.maxFiles || total > LIMITS.maxUnpackedBytes) {
          throw new Error('limits')
        }
        const problem = checkEntryPath(file.name)
        if (problem && !pathError) pathError = `${file.name}: ${problem}`
        return !problem && !file.name.endsWith('/')
      },
    })
  } catch (e) {
    if (e instanceof Error && e.message === 'limits') return fail('too-large', 'Слишком много файлов или распакованных данных')
    return fail('bad-zip', 'Файл не является корректным ZIP-архивом')
  }
  if (pathError) return fail('unsafe-path', `Опасный файл в архиве — ${pathError}`)

  const manifestBytes = entries['manifest.json']
  if (!manifestBytes) return fail('no-manifest', 'В архиве нет manifest.json')

  const parseJson = (name: string, data: Uint8Array): unknown => {
    if (data.byteLength > LIMITS.maxJsonBytes) throw new Error(`${name}: слишком большой JSON`)
    return JSON.parse(strFromU8(data))
  }

  let manifest: unknown
  try {
    manifest = parseJson('manifest.json', manifestBytes)
  } catch {
    return fail('bad-json', 'manifest.json — некорректный JSON')
  }

  // Контрольные суммы из manifest.files
  const declared = new Map<string, string>()
  const mf = (manifest as { files?: { path?: unknown; sha256?: unknown }[] })?.files
  if (Array.isArray(mf)) for (const f of mf) if (typeof f.path === 'string' && typeof f.sha256 === 'string') declared.set(f.path, f.sha256)

  const files: Record<string, unknown> = {}
  const media = new Map<string, Uint8Array>()
  for (const [name, data] of Object.entries(entries)) {
    if (name === 'manifest.json') continue
    const expected = declared.get(name)
    if (!expected) {
      issues.push({ level: 'error', code: 'checksum', message: `${name} не указан в manifest.files` })
      continue
    }
    const actual = await sha256Hex(data)
    if (actual !== expected) {
      issues.push({ level: 'error', code: 'checksum', message: `${name}: контрольная сумма не совпадает` })
      continue
    }
    if (name.startsWith('media/')) {
      media.set(name, data)
      continue
    }
    try {
      files[name] = parseJson(name, data)
    } catch (e) {
      issues.push({ level: 'error', code: 'bad-json', message: e instanceof Error ? `${name}: ${e.message}` : `${name}: ошибка JSON` })
    }
  }
  for (const path of declared.keys()) {
    if (!(path in entries)) issues.push({ level: 'error', code: 'missing-file', message: `Файл ${path} указан в manifest, но отсутствует` })
  }
  return { manifest, files, media, issues }
}

/** Сборка ZIP пакета (используется редактором/экспортом и CLI). */
export async function buildPackArchive(
  manifestBase: Record<string, unknown>,
  jsonFiles: Record<string, unknown>,
  mediaFiles: Map<string, Uint8Array> = new Map(),
): Promise<Uint8Array> {
  const zipInput: Record<string, Uint8Array> = {}
  const fileEntries: { path: string; sha256: string }[] = []
  for (const [name, content] of Object.entries(jsonFiles).sort(([a], [b]) => a.localeCompare(b))) {
    const bytes = strToU8(JSON.stringify(content, null, 2) + '\n')
    zipInput[name] = bytes
    fileEntries.push({ path: name, sha256: await sha256Hex(bytes) })
  }
  for (const [path, bytes] of [...mediaFiles.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    zipInput[path] = bytes
    fileEntries.push({ path, sha256: await sha256Hex(bytes) })
  }
  const manifest = { ...manifestBase, files: fileEntries }
  zipInput['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2) + '\n')
  return zipSync(zipInput, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') })
}
