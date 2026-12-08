/**
 * npm run content:coverage — пересобирает автоматическую часть docs/CONTENT_COVERAGE.md
 * по исходникам content-src/. Ручные разделы (дорожная карта, статус групп ТЗ)
 * остаются вне маркеров и не перезаписываются.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Exercise, PackData } from '../src/content/schema'
import { listPackDirs, readSourcePack, validateSource } from './content-lib'

const DOC = join(process.cwd(), 'docs', 'CONTENT_COVERAGE.md')
const START = '<!-- coverage:auto:start -->'
const END = '<!-- coverage:auto:end -->'
const AUDIO_TYPES = new Set<Exercise['type']>(['listening_comprehension', 'dictation'])

const short = (id: string) => id.split('.').slice(2).join('.') || id
const cell = (s: string) => s.replace(/\|/g, '\\|')

function statusCount(items: { status?: string; retired?: boolean }[]) {
  const live = items.filter((i) => !i.retired)
  const reviewed = live.filter((i) => i.status === 'reviewed').length
  return `${live.length} (проверено ${reviewed}, draft ${live.length - reviewed})`
}

function packSection(dir: string, d: PackData): string {
  const out: string[] = []
  const exById = new Map(d.exercises.map((e) => [e.id, e]))
  const lessonsBySkill = new Map<string, string[]>()
  for (const l of d.lessons) for (const s of l.skillIds) lessonsBySkill.set(s, [...(lessonsBySkill.get(s) ?? []), short(l.id)])
  const exBySkill = new Map<string, Exercise[]>()
  for (const e of d.exercises) for (const s of e.skillIds) exBySkill.set(s, [...(exBySkill.get(s) ?? []), e])
  const sources = new Map(d.sources.map((s) => [s.id, s]))
  const audioExercises = d.exercises.filter((e) => AUDIO_TYPES.has(e.type)).length

  out.push(`### Пакет \`${d.manifest.id}\` v${d.manifest.version} — ${cell(d.manifest.title ?? dir)}`, '')
  out.push('| Показатель | Количество |', '|---|---|')
  out.push(`| Навыки (без категорий) | ${statusCount(d.skills.filter((s) => s.kind !== 'category'))} |`)
  out.push(`| Грамматические пункты | ${statusCount(d.grammar)} |`)
  out.push(`| Функции частиц | ${statusCount(d.particles)} |`)
  out.push(`| Слова | ${statusCount(d.words)} |`)
  out.push(`| Кандзи | ${statusCount(d.kanji)} |`)
  out.push(`| Уроки | ${statusCount(d.lessons)} |`)
  out.push(`| Упражнения | ${statusCount(d.exercises)} |`)
  out.push(`| Главы | ${statusCount(d.topics)} |`)
  out.push(`| Экзамены | ${d.exams.filter((e) => !e.retired).length} |`)
  out.push(`| Медиафайлы | ${d.media.length} |`)
  out.push(`| Задания с аудио | ${audioExercises} |`, '')

  out.push('#### Главы', '')
  out.push('| # | Глава | Уроки | Слов | Кандзи | Испытание |', '|---|---|---|---|---|---|')
  for (const t of [...d.topics].sort((a, b) => a.order - b.order)) {
    const exam = d.exams.find((e) => e.id === t.bossExamId)
    const ids = exam ? exam.sections.flatMap((s) => s.exerciseIds) : []
    const draft = ids.filter((id) => exById.get(id)?.status !== 'reviewed').length
    const boss = exam ? `${ids.length} заданий (draft ${draft}): ${exam.sections.map((s) => `${s.id} ${s.exerciseIds.length}`).join(', ')}` : 'нет'
    out.push(`| ${t.order} | ${cell(t.title)} | ${t.lessonIds.map(short).join(', ')} | ${t.wordIds.length} | ${t.kanjiIds.length} | ${boss} |`)
  }
  out.push('')

  const other = d.exams.filter((e) => e.kind !== 'boss' && !e.retired)
  if (other.length) {
    out.push('#### Диагностика и пробные экзамены', '')
    for (const e of other) out.push(`- \`${e.id}\` (${e.kind}): ${e.sections.map((s) => `${s.id} ${s.exerciseIds.length}`).join(', ')}; аудирования ${e.sections.some((s) => s.id === 'listening') ? 'есть' : 'нет'}`)
    out.push('')
  }

  out.push('#### Навыки', '')
  out.push('| Skill | Тип | Уровень | Статус | Уроки | Упражнений | Форматы практики | Аудио | Источник |', '|---|---|---|---|---|---|---|---|---|')
  for (const s of d.skills) {
    if (s.kind === 'category' || s.retired) continue
    const ex = exBySkill.get(s.id) ?? []
    const formats = [...new Set(ex.map((e) => e.type))]
    const audio = ex.some((e) => AUDIO_TYPES.has(e.type)) ? 'есть' : 'нет'
    const src = [...new Set(ex.flatMap((e) => e.sourceIds))].map((id) => sources.get(id)?.license ?? id).join(', ') || '—'
    out.push(`| ${short(s.id)} | ${s.kind} | ${s.level} | ${s.status} | ${(lessonsBySkill.get(s.id) ?? []).join(', ') || '—'} | ${ex.length} | ${formats.join(', ')} | ${audio} | ${src} |`)
  }
  out.push('')

  out.push('#### Кандзи', '')
  out.push(d.kanji.filter((k) => !k.retired).map((k) => k.character).join(' '), '')
  return out.join('\n')
}

const sections: string[] = []
for (const dir of listPackDirs()) {
  const { data, report } = validateSource(readSourcePack(dir))
  if (!data) {
    console.error(`${dir}: пакет не разбирается, сначала исправьте ошибки (npm run content:validate)`)
    process.exit(1)
  }
  if (!report.ok) console.warn(`${dir}: есть ошибки валидации — реестр всё равно построен`)
  sections.push(packSection(dir, data))
}

const auto = [START, '', `_Сгенерировано \`npm run content:coverage\`: ${new Date().toISOString().slice(0, 10)}. Не редактируйте вручную — правьте исходники в content-src/._`, '', ...sections, END].join('\n')
const doc = existsSync(DOC) ? readFileSync(DOC, 'utf8') : '# Реестр покрытия контента\n\n'
const next = doc.includes(START) && doc.includes(END) ? doc.slice(0, doc.indexOf(START)) + auto + doc.slice(doc.indexOf(END) + END.length) : `${doc.trimEnd()}\n\n## Автоматический реестр\n\n${auto}\n`
writeFileSync(DOC, next)
console.log(`Обновлён ${DOC}`)
