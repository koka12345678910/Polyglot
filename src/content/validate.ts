/**
 * Валидация учебного пакета: схемы, уникальность ID, ссылки, DAG,
 * соответствие answerSpec типу, медиа и лицензии, покрытие.
 * Используется и CLI (`npm run content:validate`), и импортом в приложении.
 */
import type { z } from 'zod'
import { findCycles } from '@/domain/mastery/dag'
import { READINESS_SECTIONS } from '@/domain/exams/exam'
import { collectMarkupRefs } from './markup'
import {
  PACK_FILES,
  PACK_FILE_KEYS,
  manifestSchema,
  type Exercise,
  type PackData,
  type PackFileName,
} from './schema'

export type IssueLevel = 'error' | 'warning'

export interface ValidationIssue {
  level: IssueLevel
  code: string
  message: string
  path?: string
}

export interface ValidationReport {
  ok: boolean
  issues: ValidationIssue[]
  stats: Record<string, number>
}

function zodIssues(file: string, err: z.ZodError): ValidationIssue[] {
  return err.issues.slice(0, 50).map((i) => ({
    level: 'error' as const,
    code: 'schema',
    message: i.message,
    path: `${file}:${i.path.join('.')}`,
  }))
}

/** Разбор сырых JSON-файлов пакета в типизированные данные. */
export function parsePackFiles(raw: { manifest: unknown; files: Partial<Record<string, unknown>> }): {
  data: PackData | null
  issues: ValidationIssue[]
} {
  const issues: ValidationIssue[] = []
  const m = manifestSchema.safeParse(raw.manifest)
  if (!m.success) return { data: null, issues: zodIssues('manifest.json', m.error) }

  const data: PackData = {
    manifest: m.data,
    skills: [],
    grammar: [],
    particles: [],
    words: [],
    kanji: [],
    lessons: [],
    exercises: [],
    topics: [],
    exams: [],
    sources: [],
    media: [],
  }
  for (const [name, schema] of Object.entries(PACK_FILES) as [PackFileName, (typeof PACK_FILES)[PackFileName]][]) {
    const content = raw.files[name]
    if (content === undefined) continue
    const parsed = schema.safeParse(content)
    if (!parsed.success) {
      issues.push(...zodIssues(name, parsed.error))
      continue
    }
    ;(data as unknown as Record<string, unknown>)[PACK_FILE_KEYS[name]] = parsed.data
  }
  for (const name of Object.keys(raw.files)) {
    if (!(name in PACK_FILES)) issues.push({ level: 'warning', code: 'unknown-file', message: `Неизвестный файл ${name} пропущен` })
  }
  return { data: issues.some((i) => i.level === 'error') ? null : data, issues }
}

export interface ValidateOptions {
  /** ID сущностей из уже установленных пакетов (для ссылок через requires). */
  externalIds?: ReadonlySet<string>
  /** Пути медиафайлов, реально присутствующих в пакете. */
  mediaPaths?: ReadonlySet<string>
}

export function validatePack(data: PackData, opts: ValidateOptions = {}): ValidationReport {
  const issues: ValidationIssue[] = []
  const err = (code: string, message: string, path?: string) => issues.push({ level: 'error', code, message, path })
  const warn = (code: string, message: string, path?: string) => issues.push({ level: 'warning', code, message, path })

  // --- Уникальность ID по всему пакету ---
  const all = new Map<string, string>()
  const collections: [string, { id: string }[]][] = [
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
    ['media', data.media],
  ]
  for (const [kind, items] of collections) {
    for (const it of items) {
      const prev = all.get(it.id)
      if (prev) err('duplicate-id', `ID ${it.id} повторяется (${prev} и ${kind})`, `${kind}:${it.id}`)
      else all.set(it.id, kind)
    }
  }

  const ext = opts.externalIds ?? new Set<string>()
  const ids = (items: { id: string }[]) => new Set(items.map((i) => i.id))
  const skillIds = ids(data.skills)
  const lessonIds = ids(data.lessons)
  const exerciseIds = ids(data.exercises)
  const wordIds = ids(data.words)
  const kanjiIds = ids(data.kanji)
  const sourceIds = ids(data.sources)
  const mediaIds = ids(data.media)
  const examIds = ids(data.exams)
  const has = (set: Set<string>, id: string) => set.has(id) || ext.has(id)
  const ref = (set: Set<string>, id: string, what: string, path: string) => {
    if (!has(set, id)) err('broken-ref', `Битая ссылка на ${what} ${id}`, path)
  }

  // --- Ссылки ---
  for (const s of data.skills) {
    s.prerequisiteIds.forEach((id) => ref(skillIds, id, 'навык', `skills:${s.id}.prerequisiteIds`))
    s.lessonIds.forEach((id) => ref(lessonIds, id, 'урок', `skills:${s.id}.lessonIds`))
    if (s.parentId) ref(skillIds, s.parentId, 'родительский навык', `skills:${s.id}.parentId`)
    if (!data.manifest.levels.includes(s.level) && !ext.has(s.id)) warn('level', `Навык ${s.id}: уровень ${s.level} не указан в manifest.levels`)
  }
  for (const g of data.grammar) {
    ref(skillIds, g.skillId, 'навык', `grammar:${g.id}.skillId`)
    g.sourceIds.forEach((id) => ref(sourceIds, id, 'источник', `grammar:${g.id}`))
    g.contrasts.forEach((c) => c.withId && ref(new Set([...ids(data.grammar), ...ids(data.particles)]), c.withId, 'контраст', `grammar:${g.id}`))
    if (g.examples.length < 3) warn('coverage', `Грамматика ${g.id}: меньше 3 примеров`)
    if (g.contrasts.length === 0) warn('coverage', `Грамматика ${g.id}: нет контраста с похожим правилом`)
    if (g.commonErrors.length === 0) warn('coverage', `Грамматика ${g.id}: нет типичной ошибки`)
  }
  for (const p of data.particles) {
    ref(skillIds, p.skillId, 'навык', `particles:${p.id}.skillId`)
    p.sourceIds.forEach((id) => ref(sourceIds, id, 'источник', `particles:${p.id}`))
  }
  for (const w of data.words) {
    w.kanjiIds.forEach((id) => ref(kanjiIds, id, 'кандзи', `words:${w.id}.kanjiIds`))
    w.sourceIds.forEach((id) => ref(sourceIds, id, 'источник', `words:${w.id}`))
    if (w.audioId) ref(mediaIds, w.audioId, 'медиа', `words:${w.id}.audioId`)
    if (w.sourceIds.length === 0) warn('source', `Слово ${w.id} без источника`)
  }
  for (const k of data.kanji) {
    k.wordIds.forEach((id) => ref(wordIds, id, 'слово', `kanji:${k.id}.wordIds`))
    k.sourceIds.forEach((id) => ref(sourceIds, id, 'источник', `kanji:${k.id}`))
    if (k.strokeAsset) ref(mediaIds, k.strokeAsset, 'медиа', `kanji:${k.id}.strokeAsset`)
  }
  for (const l of data.lessons) {
    l.skillIds.forEach((id) => ref(skillIds, id, 'навык', `lessons:${l.id}.skillIds`))
    l.wordIds.forEach((id) => ref(wordIds, id, 'слово', `lessons:${l.id}.wordIds`))
    l.kanjiIds.forEach((id) => ref(kanjiIds, id, 'кандзи', `lessons:${l.id}.kanjiIds`))
    const practice = l.sections.filter((s) => s.kind === 'practice')
    if (practice.length === 0) warn('coverage', `Урок ${l.id} без практики`)
    for (const s of practice) s.exerciseIds.forEach((id) => ref(exerciseIds, id, 'задание', `lessons:${l.id}.sections`))
  }
  for (const e of data.exercises) {
    e.skillIds.forEach((id) => ref(skillIds, id, 'навык', `exercises:${e.id}.skillIds`))
    e.sourceIds.forEach((id) => ref(sourceIds, id, 'источник', `exercises:${e.id}`))
    checkAnswerSpec(e, err)
    if ('mediaId' in e.payload && e.payload.mediaId) ref(mediaIds, e.payload.mediaId, 'медиа', `exercises:${e.id}.payload.mediaId`)
  }
  for (const t of data.topics) {
    t.lessonIds.forEach((id) => ref(lessonIds, id, 'урок', `topics:${t.id}`))
    t.wordIds.forEach((id) => ref(wordIds, id, 'слово', `topics:${t.id}`))
    t.kanjiIds.forEach((id) => ref(kanjiIds, id, 'кандзи', `topics:${t.id}`))
    t.exerciseIds.forEach((id) => ref(exerciseIds, id, 'задание', `topics:${t.id}`))
    if (t.bossExamId) ref(examIds, t.bossExamId, 'экзамен', `topics:${t.id}.bossExamId`)
    if (t.lessonIds.length === 0) err('empty-topic', `Глава ${t.id} пустая — пустые главы не допускаются`, `topics:${t.id}`)
  }
  const exerciseById = new Map(data.exercises.map((e) => [e.id, e]))
  for (const x of data.exams) {
    const drafts: string[] = []
    const all = x.sections.flatMap((s) => s.exerciseIds)
    const sectionIds = new Set<string>()
    for (const s of x.sections) {
      if (sectionIds.has(s.id)) err('duplicate-id', `Экзамен ${x.id}: раздел ${s.id} повторяется`, `exams:${x.id}`)
      sectionIds.add(s.id)
      if ((x.kind === 'mock' || x.kind === 'diagnostic') && !(READINESS_SECTIONS as readonly string[]).includes(s.id) && s.id !== 'kana')
        warn('exam-section', `Экзамен ${x.id}: раздел «${s.id}» не учитывается в готовности (ожидаются ${READINESS_SECTIONS.join(', ')}, kana)`)
      for (const id of s.exerciseIds) {
        ref(exerciseIds, id, 'задание', `exams:${x.id}.${s.id}`)
        const ex = exerciseById.get(id)
        if (ex?.status === 'draft') drafts.push(id)
        // Самооценка речи не является объективной проверкой — в экзаменах запрещена.
        if (ex?.type === 'speaking_self') err('exam-self-assessed', `Экзамен ${x.id}: задание ${id} с самооценкой нельзя включать в экзамен`, `exams:${x.id}`)
      }
    }
    if (new Set(all).size !== all.length) err('duplicate-id', `Экзамен ${x.id}: задания повторяются — нужны уникальные`, `exams:${x.id}`)
    if (drafts.length) {
      if (x.kind === 'mock') err('draft-in-exam', `Итоговый экзамен ${x.id} содержит draft-задания: ${drafts.join(', ')}`, `exams:${x.id}`)
      else warn('draft-in-exam', `Экзамен ${x.id}: ${drafts.length} из ${all.length} заданий в статусе draft`, `exams:${x.id}`)
    }
    if (x.kind === 'boss' && new Set(all).size < 20) warn('coverage', `Испытание ${x.id}: ${new Set(all).size} уникальных заданий (по ТЗ — 20)`)
  }

  // --- Словарные ссылки в тексте [[表示|id]] ---
  for (const [kind, items] of collections) {
    if (kind === 'media' || kind === 'sources') continue
    for (const it of items) {
      for (const id of new Set(collectMarkupRefs(it))) {
        if (!has(wordIds, id) && !has(kanjiIds, id)) err('broken-ref', `Ссылка в тексте на ${id}: нет такого слова или кандзи`, `${kind}:${it.id}`)
      }
    }
  }

  // --- DAG ---
  for (const cycle of findCycles(data.skills)) err('cycle', `Цикл зависимостей навыков: ${cycle.join(' → ')}`)

  // --- Медиа и лицензии ---
  const licenseIds = new Set(data.manifest.licenses.map((l) => l.id))
  for (const m of data.media) {
    ref(sourceIds, m.sourceId, 'источник', `media:${m.id}`)
    if (opts.mediaPaths && !opts.mediaPaths.has(m.path)) err('missing-media', `Файл ${m.path} отсутствует в пакете`, `media:${m.id}`)
  }
  for (const s of data.sources) {
    if (!s.license.trim()) err('license', `Источник ${s.id} без лицензии`)
  }
  if (licenseIds.size === 0) err('license', 'В manifest.licenses нет ни одной лицензии')
  // Медиафайлы в архиве без записи в media.json — запрещены (нельзя протащить неучтённый файл).
  if (opts.mediaPaths) {
    const declared = new Set(data.media.map((m) => m.path))
    for (const p of opts.mediaPaths) if (!declared.has(p)) err('undeclared-media', `Файл ${p} не описан в media.json`)
  }

  // --- Покрытие ---
  const practicedSkills = new Set(data.exercises.flatMap((e) => e.skillIds))
  const formatsBySkill = new Map<string, Set<string>>()
  for (const e of data.exercises) for (const id of e.skillIds) formatsBySkill.set(id, (formatsBySkill.get(id) ?? new Set()).add(e.type))
  for (const s of data.skills) {
    if (s.kind === 'category') continue
    if (!practicedSkills.has(s.id)) warn('coverage', `Навык ${s.id} без упражнений`)
    // ТЗ §6: минимум 3 разных формата практики на грамматический пункт и функцию частицы
    else if ((s.kind === 'grammar' || s.kind === 'particle') && formatsBySkill.get(s.id)!.size < 3)
      warn('coverage', `Навык ${s.id}: ${formatsBySkill.get(s.id)!.size} формат(а) практики (нужно не меньше 3)`)
  }
  for (const w of data.words) if (w.examples.length === 0) warn('coverage', `Слово ${w.id} без примера`)
  for (const k of data.kanji) if (k.wordIds.length === 0) warn('coverage', `Кандзи ${k.id} без слов (чтения учатся в словах)`)

  const stats: Record<string, number> = {}
  for (const [kind, items] of collections) stats[kind] = items.length
  stats.draft = [...data.exercises, ...data.lessons, ...data.words].filter((x) => x.status === 'draft').length

  return { ok: !issues.some((i) => i.level === 'error'), issues, stats }
}

function checkAnswerSpec(e: Exercise, err: (code: string, msg: string, path?: string) => void) {
  const path = `exercises:${e.id}.answerSpec`
  const optIds = (opts: { id: string }[]) => {
    const s = new Set(opts.map((o) => o.id))
    if (s.size !== opts.length) err('answer-spec', `Задание ${e.id}: повторяющиеся id вариантов`, path)
    return s
  }
  switch (e.type) {
    case 'single_choice':
    case 'kanji_recognition':
    case 'reading_comprehension':
    case 'listening_comprehension':
      if (!optIds(e.payload.options).has(e.answerSpec.correctId)) err('answer-spec', `Задание ${e.id}: correctId нет среди вариантов`, path)
      break
    case 'multiple_choice':
    case 'particle_contrast': {
      const s = optIds(e.payload.options)
      for (const id of e.answerSpec.correctIds) if (!s.has(id)) err('answer-spec', `Задание ${e.id}: ${id} нет среди вариантов`, path)
      break
    }
    case 'reorder': {
      const s = optIds(e.payload.tokens)
      for (const order of e.answerSpec.orders) {
        if (order.length !== e.payload.tokens.length || new Set(order).size !== order.length || order.some((id) => !s.has(id)))
          err('answer-spec', `Задание ${e.id}: порядок должен использовать каждый токен ровно один раз`, path)
      }
      break
    }
    case 'matching': {
      const l = optIds(e.payload.left)
      const r = optIds(e.payload.right)
      for (const [a, b] of e.answerSpec.pairs) if (!l.has(a) || !r.has(b)) err('answer-spec', `Задание ${e.id}: пара ${a}/${b} ссылается на несуществующий элемент`, path)
      const lefts = e.answerSpec.pairs.map((p) => p[0])
      if (new Set(lefts).size !== lefts.length) err('answer-spec', `Задание ${e.id}: левый элемент в нескольких парах`, path)
      break
    }
    default:
      break
  }
  if (e.type === 'particle_contrast' && !e.payload.sentence.includes('＿')) {
    err('answer-spec', `Задание ${e.id}: в предложении нет пропуска ＿`, `exercises:${e.id}.payload.sentence`)
  }
}
