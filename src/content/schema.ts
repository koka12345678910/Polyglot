/**
 * Схемы учебных пакетов (runtime-валидация Zod).
 * Схема не зависит от языка: японские поля (reading, onyomi…) — расширение метаданных.
 */
import { z } from 'zod'
import { ru } from 'zod/locales'

// Сообщения проверки — по-русски (редактор, импорт, CLI)
z.config(ru())
// Понятнее локали для списков: «Добавьте хотя бы 2» вместо «array будет иметь >=2 элемент»
z.config({
  customError: (iss) => {
    if (iss.code === 'too_small' && iss.origin === 'array') return Number(iss.minimum) <= 1 ? 'Добавьте хотя бы один элемент' : `Нужно не меньше ${String(iss.minimum)}`
    if (iss.code === 'too_big' && iss.origin === 'array') return `Не больше ${String(iss.maximum)}`
    return undefined
  },
})

export const PACK_SCHEMA_VERSION = 1

/** Namespaced стабильный ID: ja.n5.word.taberu */
export const contentId = z
  .string()
  .min(3)
  .max(120)
  .regex(/^[a-z0-9]+(\.[a-z0-9_-]+)+$/, 'ID: латиница в нижнем регистре, цифры, точки, -, _')

const HTML_RE = /<\/?[a-z!][^>]*>/i
const DANGEROUS_RE = /(javascript|vbscript|data):/i

/** Текст без HTML и опасных схем URL. Форматирование — ограниченный Markdown. */
export const safeText = (max = 4000) =>
  z
    .string()
    .max(max)
    .refine((s) => !HTML_RE.test(s), 'HTML-разметка запрещена')
    .refine((s) => !DANGEROUS_RE.test(s), 'Опасная схема URL запрещена')

const filled = (s: string) => s.trim().length > 0
/** Обязательный текст: пустая строка или одни пробелы — ошибка (иначе пакет с пустыми заданиями прошёл бы проверку). */
const shortText = safeText(300).refine(filled, 'Заполните поле')
const longText = safeText(8000).refine(filled, 'Заполните поле')
/** Текст, который может быть пустым (описания по умолчанию, части предложения вокруг пропуска). */
const anyShortText = safeText(300)
const anyLongText = safeText(8000)

export const contentStatus = z.enum(['draft', 'reviewed'])
export type ContentStatus = z.infer<typeof contentStatus>

export const example = z.object({
  ja: shortText,
  ru: shortText,
  note: shortText.optional(),
})
export type Example = z.infer<typeof example>

// ---------- Язык и манифест ----------

export const languageSchema = z.object({
  id: z.string().regex(/^[a-z]{2,3}$/),
  locale: z.string().min(2).max(20),
  title: shortText,
  levelScheme: shortText,
  orderedLevels: z.array(z.string().min(1).max(20)).min(1),
})
export type Language = z.infer<typeof languageSchema>

export const manifestSchema = z.object({
  schemaVersion: z.literal(PACK_SCHEMA_VERSION),
  id: contentId,
  languageId: z.string().regex(/^[a-z]{2,3}$/),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, 'Версия в формате semver x.y.z'),
  title: shortText,
  description: longText.optional(),
  levels: z.array(z.string().min(1).max(20)).min(1),
  demo: z.boolean().optional(),
  language: languageSchema.optional(),
  requires: z.array(z.object({ id: contentId, minVersion: z.string().optional() })).default([]),
  /**
   * Пакеты, которые этот пакет заменяет (например, демо → полный курс). Их элементы с теми же ID
   * переходят к новому пакету вместе с прогрессом; остальные помечаются retired, сам пакет снимается.
   */
  supersedes: z.array(contentId).default([]),
  files: z.array(
    z.object({
      path: z.string().min(1).max(200),
      sha256: z.string().regex(/^[a-f0-9]{64}$/, 'sha256 hex'),
    }),
  ),
  licenses: z.array(z.object({ id: z.string().min(1).max(60), notice: longText })).min(1),
})
export type PackManifest = z.infer<typeof manifestSchema>

// ---------- Сущности ----------

export const skillKind = z.enum(['kana', 'grammar', 'particle', 'vocab', 'kanji', 'reading', 'listening', 'speaking', 'category'])

export const skillSchema = z.object({
  id: contentId,
  languageId: z.string(),
  level: z.string(),
  kind: skillKind,
  category: shortText,
  /** Родитель только для отображения; prerequisites — отдельно. */
  parentId: contentId.optional(),
  title: shortText,
  description: anyLongText.default(''),
  prerequisiteIds: z.array(contentId).default([]),
  lessonIds: z.array(contentId).default([]),
  dimensionSet: z.enum(['grammar', 'word']).default('grammar'),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type Skill = z.infer<typeof skillSchema>

export const grammarSchema = z.object({
  id: contentId,
  skillId: contentId,
  level: z.string(),
  pattern: shortText,
  meaningRu: shortText,
  formation: longText,
  usage: longText,
  restrictions: anyLongText.default(''),
  register: z.enum(['neutral', 'polite', 'casual', 'formal', 'written']),
  examples: z.array(example).min(1),
  contrasts: z.array(z.object({ withId: contentId.optional(), note: shortText })).default([]),
  commonErrors: z.array(z.object({ wrong: shortText, right: shortText, note: shortText })).default([]),
  sourceIds: z.array(contentId).default([]),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type GrammarPoint = z.infer<typeof grammarSchema>

export const particleSchema = z.object({
  id: contentId,
  skillId: contentId,
  level: z.string(),
  particle: z.string().min(1).max(10),
  function: shortText,
  explanation: longText,
  examples: z.array(example).min(1),
  contrasts: z.array(z.object({ withId: contentId.optional(), note: shortText })).default([]),
  restrictions: anyLongText.default(''),
  sourceIds: z.array(contentId).default([]),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type ParticleFunction = z.infer<typeof particleSchema>

export const wordSchema = z.object({
  id: contentId,
  languageId: z.string(),
  level: z.string(),
  spelling: z.string().min(1).max(60),
  reading: z.string().min(1).max(60),
  romaji: z.string().max(80).optional(),
  senses: z.array(z.object({ ru: shortText, note: shortText.optional() })).min(1),
  pos: z.array(z.string().max(40)).min(1),
  kanjiIds: z.array(contentId).default([]),
  examples: z.array(example).default([]),
  tags: z.array(z.string().max(40)).default([]),
  audioId: contentId.optional(),
  sourceIds: z.array(contentId).default([]),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type Word = z.infer<typeof wordSchema>

export const kanjiSchema = z.object({
  id: contentId,
  character: z.string().min(1).max(2),
  level: z.string(),
  meaningsRu: z.array(shortText).min(1),
  onyomi: z.array(z.string().max(20)).default([]),
  kunyomi: z.array(z.string().max(20)).default([]),
  radical: z.string().max(10).default(''),
  components: z.array(z.string().max(10)).default([]),
  strokes: z.number().int().min(1).max(40),
  strokeAsset: contentId.optional(),
  wordIds: z.array(contentId).default([]),
  similar: z.array(z.string().max(2)).default([]),
  mnemonicRu: shortText.optional(),
  sourceIds: z.array(contentId).default([]),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type Kanji = z.infer<typeof kanjiSchema>

// ---------- Упражнения: discriminated union ----------

const option = z.object({ id: z.string().min(1).max(40), text: shortText })
export type ChoiceOption = z.infer<typeof option>

const dimensionName = z.enum([
  'recognition',
  'understanding',
  'production',
  'retention',
  'meaning',
  'reading',
  'listening',
  'usage',
])

const exerciseBase = {
  id: contentId,
  skillIds: z.array(contentId).min(1),
  level: z.string(),
  difficulty: z.number().int().min(1).max(5).default(2),
  prompt: shortText,
  explanation: longText,
  hint: shortText.optional(),
  /** Какие измерения mastery обновляет попытка. */
  dimensions: z.array(dimensionName).min(1),
  sourceIds: z.array(contentId).default([]),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
}

const textAnswer = z.object({ accepted: z.array(z.string().min(1).max(300)).min(1) })

export const exerciseSchema = z.discriminatedUnion('type', [
  z.object({
    ...exerciseBase,
    type: z.literal('single_choice'),
    payload: z.object({ context: shortText.optional(), options: z.array(option).min(2).max(8) }),
    answerSpec: z.object({ correctId: z.string() }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('multiple_choice'),
    payload: z.object({ context: shortText.optional(), options: z.array(option).min(2).max(10) }),
    answerSpec: z.object({ correctIds: z.array(z.string()).min(1) }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('particle_contrast'),
    /** Предложение с ＿＿ на месте частицы. */
    payload: z.object({ sentence: shortText, translation: shortText.optional(), options: z.array(option).min(2).max(8) }),
    /** Все допустимые частицы (например に и へ при движении). */
    answerSpec: z.object({ correctIds: z.array(z.string()).min(1) }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('fill_blank'),
    payload: z
      .object({ before: anyShortText, after: anyShortText, translation: shortText.optional() })
      .refine((p) => filled(p.before) || filled(p.after), { message: 'Нужен текст до или после пропуска', path: ['before'] }),
    answerSpec: textAnswer,
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('reorder'),
    payload: z.object({ tokens: z.array(option).min(2).max(12), translation: shortText.optional() }),
    answerSpec: z.object({ orders: z.array(z.array(z.string())).min(1) }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('matching'),
    payload: z.object({ left: z.array(option).min(2).max(8), right: z.array(option).min(2).max(8) }),
    answerSpec: z.object({ pairs: z.array(z.tuple([z.string(), z.string()])).min(2) }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('conjugation'),
    payload: z.object({ base: shortText, baseReading: shortText.optional(), targetForm: shortText }),
    answerSpec: textAnswer,
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('translation'),
    payload: z.object({ text: shortText, direction: z.enum(['ja-ru', 'ru-ja']) }),
    answerSpec: textAnswer,
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('kana_typing'),
    payload: z.object({ display: shortText }),
    /** Ответ каной; ромадзи конвертируется в хирагану перед сравнением. */
    answerSpec: textAnswer,
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('kanji_recognition'),
    payload: z.object({ kanji: z.string().min(1).max(20), options: z.array(option).min(2).max(8) }),
    answerSpec: z.object({ correctId: z.string() }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('reading_comprehension'),
    payload: z.object({ passage: longText, question: shortText, options: z.array(option).min(2).max(6) }),
    answerSpec: z.object({ correctId: z.string() }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('listening_comprehension'),
    payload: z.object({ mediaId: contentId, transcript: longText, question: shortText, options: z.array(option).min(2).max(6) }),
    answerSpec: z.object({ correctId: z.string() }),
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('dictation'),
    payload: z.object({ mediaId: contentId, transcript: longText }),
    answerSpec: textAnswer,
  }),
  z.object({
    ...exerciseBase,
    type: z.literal('speaking_self'),
    payload: z.object({ situation: longText, modelAnswers: z.array(shortText).min(1), mediaId: contentId.optional() }),
    answerSpec: z.object({ selfAssessed: z.literal(true) }),
  }),
])
export type Exercise = z.infer<typeof exerciseSchema>
export type ExerciseType = Exercise['type']
export const EXERCISE_TYPES = exerciseSchema.options.map((o) => o.shape.type.value) as ExerciseType[]

// ---------- Уроки, главы, экзамены ----------

export const lessonSectionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('goal'), body: longText }),
  z.object({ kind: z.literal('theory'), title: shortText, body: longText }),
  z.object({ kind: z.literal('examples'), title: shortText, items: z.array(example).min(1) }),
  z.object({ kind: z.literal('practice'), mode: z.enum(['guided', 'independent']), exerciseIds: z.array(contentId).min(1) }),
  z.object({ kind: z.literal('summary'), body: longText }),
])
export type LessonSection = z.infer<typeof lessonSectionSchema>

export const lessonSchema = z.object({
  id: contentId,
  skillIds: z.array(contentId).min(1),
  level: z.string(),
  title: shortText,
  estimatedMinutes: z.number().int().min(1).max(120),
  /** grammar / vocab / kanji / reading / listening — влияет на XP за завершение. */
  kind: z.enum(['grammar', 'vocab', 'kanji', 'kana', 'reading', 'listening', 'speaking']),
  sections: z.array(lessonSectionSchema).min(1),
  wordIds: z.array(contentId).default([]),
  kanjiIds: z.array(contentId).default([]),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type Lesson = z.infer<typeof lessonSchema>

export const topicSchema = z.object({
  id: contentId,
  level: z.string(),
  order: z.number().int(),
  title: shortText,
  description: anyLongText.default(''),
  lessonIds: z.array(contentId).default([]),
  wordIds: z.array(contentId).default([]),
  kanjiIds: z.array(contentId).default([]),
  exerciseIds: z.array(contentId).default([]),
  bossExamId: contentId.optional(),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type Topic = z.infer<typeof topicSchema>

export const examSchema = z.object({
  id: contentId,
  level: z.string(),
  kind: z.enum(['boss', 'mock', 'diagnostic']),
  title: shortText,
  sections: z.array(z.object({ id: z.string().min(1).max(40), title: shortText, exerciseIds: z.array(contentId).min(1) })).min(1),
  durationSec: z.number().int().positive().optional(),
  passPercent: z.number().min(0).max(100).default(80),
  status: contentStatus.default('draft'),
  retired: z.boolean().optional(),
})
export type Exam = z.infer<typeof examSchema>

export const sourceSchema = z.object({
  id: contentId,
  title: shortText,
  url: z
    .string()
    .url()
    .refine((u) => u.startsWith('https://'), 'Только https')
    .optional(),
  license: shortText,
  attribution: shortText.optional(),
})
export type Source = z.infer<typeof sourceSchema>

export const ALLOWED_MEDIA_MIME = ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'image/png', 'image/jpeg', 'image/webp'] as const

export const mediaSchema = z.object({
  id: contentId,
  path: z.string().regex(/^media\/[A-Za-z0-9._-]+$/, 'Медиа только внутри media/ без подпапок'),
  mime: z.enum(ALLOWED_MEDIA_MIME),
  bytes: z.number().int().positive().max(20 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sourceId: contentId,
  license: shortText,
  synthetic: z.boolean().default(false),
})
export type MediaEntry = z.infer<typeof mediaSchema>

/** Файлы данных пакета и их схемы. Все необязательны. */
export const PACK_FILES = {
  'skills.json': z.array(skillSchema),
  'grammar.json': z.array(grammarSchema),
  'particles.json': z.array(particleSchema),
  'words.json': z.array(wordSchema),
  'kanji.json': z.array(kanjiSchema),
  'lessons.json': z.array(lessonSchema),
  'exercises.json': z.array(exerciseSchema),
  'topics.json': z.array(topicSchema),
  'exams.json': z.array(examSchema),
  'sources.json': z.array(sourceSchema),
  'media.json': z.array(mediaSchema),
} as const
export type PackFileName = keyof typeof PACK_FILES

export interface PackData {
  manifest: PackManifest
  skills: Skill[]
  grammar: GrammarPoint[]
  particles: ParticleFunction[]
  words: Word[]
  kanji: Kanji[]
  lessons: Lesson[]
  exercises: Exercise[]
  topics: Topic[]
  exams: Exam[]
  sources: Source[]
  media: MediaEntry[]
}

export const PACK_FILE_KEYS: Record<PackFileName, Exclude<keyof PackData, 'manifest'>> = {
  'skills.json': 'skills',
  'grammar.json': 'grammar',
  'particles.json': 'particles',
  'words.json': 'words',
  'kanji.json': 'kanji',
  'lessons.json': 'lessons',
  'exercises.json': 'exercises',
  'topics.json': 'topics',
  'exams.json': 'exams',
  'sources.json': 'sources',
  'media.json': 'media',
}
