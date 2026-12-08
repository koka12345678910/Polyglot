/** Общие функции CLI: чтение исходников пакетов из content-src/. */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { PACK_FILES } from '../src/content/schema'
import { parsePackFiles, validatePack, type ValidationReport } from '../src/content/validate'
import type { PackData } from '../src/content/schema'

export const CONTENT_SRC = join(process.cwd(), 'content-src')

export function listPackDirs(): string[] {
  if (!existsSync(CONTENT_SRC)) return []
  return readdirSync(CONTENT_SRC)
    .filter((d) => statSync(join(CONTENT_SRC, d)).isDirectory())
    .sort()
}

export interface SourcePack {
  dir: string
  manifestRaw: Record<string, unknown>
  jsonFiles: Record<string, unknown>
  media: Map<string, Uint8Array>
}

/**
 * Исходники пакета удобнее авторам, чем итоговый формат:
 * - коллекцию можно разбить на файлы `exercises.json`, `exercises.ch2.json`… — они склеиваются по алфавиту;
 * - `_defaults.json` задаёт общие поля по коллекциям ({"words": {"level": "N5"}}); поля элемента важнее.
 * В собранный пакет попадают обычные полные файлы.
 */
export function readSourcePack(dir: string, root = CONTENT_SRC): SourcePack {
  const base = join(root, dir)
  const manifestRaw = JSON.parse(readFileSync(join(base, 'manifest.json'), 'utf8')) as Record<string, unknown>
  const defaultsPath = join(base, '_defaults.json')
  const defaults = existsSync(defaultsPath) ? (JSON.parse(readFileSync(defaultsPath, 'utf8')) as Record<string, Record<string, unknown>>) : {}
  const entries = readdirSync(base)
  const jsonFiles: Record<string, unknown> = {}
  for (const name of Object.keys(PACK_FILES)) {
    const stem = name.replace(/\.json$/, '')
    const parts = entries.filter((f) => f === name || (f.startsWith(`${stem}.`) && f.endsWith('.json'))).sort()
    if (!parts.length) continue
    const items: unknown[] = []
    for (const f of parts) {
      const value = JSON.parse(readFileSync(join(base, f), 'utf8')) as unknown
      if (!Array.isArray(value)) throw new Error(`${dir}/${f}: ожидается массив`)
      items.push(...value)
    }
    const d = defaults[stem]
    jsonFiles[name] = d ? items.map((it) => (it && typeof it === 'object' ? { ...d, ...(it as object) } : it)) : items
  }
  const media = new Map<string, Uint8Array>()
  const mediaDir = join(base, 'media')
  if (existsSync(mediaDir)) {
    for (const f of readdirSync(mediaDir)) media.set(`media/${f}`, new Uint8Array(readFileSync(join(mediaDir, f))))
  }
  return { dir, manifestRaw, jsonFiles, media }
}

/** Валидация исходников. Контрольные суммы считаются при сборке, здесь — заглушки нужного формата. */
export function validateSource(src: SourcePack, externalIds = new Set<string>()): { data: PackData | null; report: ValidationReport } {
  const manifest = {
    ...src.manifestRaw,
    files: [...Object.keys(src.jsonFiles), ...src.media.keys()].map((path) => ({ path, sha256: '0'.repeat(64) })),
  }
  const parsed = parsePackFiles({ manifest, files: src.jsonFiles })
  if (!parsed.data) return { data: null, report: { ok: false, issues: parsed.issues, stats: {} } }
  const report = validatePack(parsed.data, { externalIds, mediaPaths: new Set(src.media.keys()) })
  report.issues.unshift(...parsed.issues)
  report.ok = !report.issues.some((i) => i.level === 'error')
  return { data: parsed.data, report }
}

export function printReport(name: string, report: ValidationReport) {
  const errors = report.issues.filter((i) => i.level === 'error')
  const warnings = report.issues.filter((i) => i.level === 'warning')
  console.log(`\n▶ ${name}: ${report.ok ? 'OK' : 'ОШИБКИ'} — ${errors.length} ошибок, ${warnings.length} предупреждений`)
  if (Object.keys(report.stats).length) console.log('  ', Object.entries(report.stats).map(([k, v]) => `${k}=${v}`).join(' '))
  for (const i of errors) console.log(`  ✖ [${i.code}] ${i.message}${i.path ? ` (${i.path})` : ''}`)
  for (const i of warnings) console.log(`  ⚠ [${i.code}] ${i.message}${i.path ? ` (${i.path})` : ''}`)
}
