/**
 * npm run content:build — собрать ZIP-пакеты с контрольными суммами
 * в public/packs/ и каталог public/packs/catalog.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildPackArchive } from '../src/content/archive'
import { sha256Hex } from '../src/shared/lib/hash'
import { listPackDirs, printReport, readSourcePack, validateSource } from './content-lib'

const OUT = join(process.cwd(), 'public', 'packs')
mkdirSync(OUT, { recursive: true })

interface CatalogEntry {
  id: string
  title: string
  description: string
  version: string
  languageId: string
  levels: string[]
  demo: boolean
  file: string
  bytes: number
  sha256: string
}

const catalog: CatalogEntry[] = []
let failed = false

for (const dir of listPackDirs()) {
  const src = readSourcePack(dir)
  const { data, report } = validateSource(src)
  printReport(dir, report)
  if (!report.ok || !data) {
    failed = true
    continue
  }
  const { files: _files, ...manifestBase } = src.manifestRaw as Record<string, unknown> & { files?: unknown }
  const bytes = await buildPackArchive(manifestBase, src.jsonFiles, src.media)
  const file = `${data.manifest.id}.zip`
  writeFileSync(join(OUT, file), bytes)
  catalog.push({
    id: data.manifest.id,
    title: data.manifest.title,
    description: data.manifest.description ?? '',
    version: data.manifest.version,
    languageId: data.manifest.languageId,
    levels: data.manifest.levels,
    demo: data.manifest.demo ?? false,
    file,
    bytes: bytes.byteLength,
    sha256: await sha256Hex(bytes),
  })
  console.log(`  → public/packs/${file} (${(bytes.byteLength / 1024).toFixed(1)} КБ)`)
}

writeFileSync(join(OUT, 'catalog.json'), JSON.stringify({ generatedAt: new Date().toISOString(), packs: catalog }, null, 2) + '\n')
if (failed) {
  console.error('\nСборка не выполнена для пакетов с ошибками.')
  process.exit(1)
}
console.log(`\nКаталог: ${catalog.length} пакет(ов).`)
