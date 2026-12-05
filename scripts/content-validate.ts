/** npm run content:validate — проверка всех пакетов в content-src/. */
import { listPackDirs, printReport, readSourcePack, validateSource } from './content-lib'

const dirs = listPackDirs()
if (dirs.length === 0) {
  console.log('content-src/ пуст — проверять нечего')
  process.exit(0)
}

// Пакеты могут ссылаться друг на друга через requires: собираем ID всех пакетов.
const all = dirs.map((d) => ({ dir: d, src: readSourcePack(d) }))
const firstPass = all.map(({ src }) => validateSource(src))
const idsByPack = firstPass.map((r) => {
  const ids = new Set<string>()
  if (r.data) for (const key of ['skills', 'words', 'kanji', 'lessons', 'exercises', 'grammar', 'particles', 'sources', 'media', 'exams'] as const) r.data[key].forEach((x) => ids.add(x.id))
  return ids
})

let failed = false
all.forEach(({ dir, src }, i) => {
  const external = new Set<string>()
  idsByPack.forEach((ids, j) => {
    if (j !== i) ids.forEach((id) => external.add(id))
  })
  const { report } = validateSource(src, external)
  printReport(dir, report)
  if (!report.ok) failed = true
})

if (failed) {
  console.error('\nПроверка контента не пройдена.')
  process.exit(1)
}
console.log('\nВсе пакеты прошли проверку.')
