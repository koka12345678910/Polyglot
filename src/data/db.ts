/**
 * IndexedDB (Dexie) — единственный источник истины.
 * Версия схемы БД независима от версии приложения и контента.
 */
import Dexie, { type Table } from 'dexie'
import type { Exam, Exercise, GrammarPoint, Kanji, Lesson, ParticleFunction, Skill, Source, Topic, Word } from '@/content/schema'
import type {
  AttemptRecord,
  CardRecord,
  ContentMeta,
  DailyPlanRecord,
  Deck,
  EditorDraft,
  EditorMediaRecord,
  ExamResultRecord,
  InstalledPack,
  LanguageRecord,
  LessonProgressRecord,
  MediaRecord,
  MetaRecord,
  MistakeRecord,
  Profile,
  QuestRecord,
  ReviewLogRecord,
  SkillProgress,
  UserNote,
  XpEventRecord,
} from './types'

export const DB_NAME = 'polyglot-journey'
export const DB_SCHEMA_VERSION = 3

export type WordRecord = Word & ContentMeta & { searchKeys: string[] }
export type KanjiRecord = Kanji & ContentMeta & { searchKeys: string[] }
export type SkillRecord = Skill & ContentMeta
export type GrammarRecord = GrammarPoint & ContentMeta
export type ParticleRecord = ParticleFunction & ContentMeta
export type LessonRecord = Lesson & ContentMeta
export type ExerciseRecord = Exercise & ContentMeta
export type TopicRecord = Topic & ContentMeta
export type ExamRecord = Exam & ContentMeta
export type SourceRecord = Source & ContentMeta

export class PolyglotDB extends Dexie {
  // Контент
  languages!: Table<LanguageRecord, string>
  packs!: Table<InstalledPack, string>
  skills!: Table<SkillRecord, string>
  grammar!: Table<GrammarRecord, string>
  particles!: Table<ParticleRecord, string>
  words!: Table<WordRecord, string>
  kanji!: Table<KanjiRecord, string>
  lessons!: Table<LessonRecord, string>
  exercises!: Table<ExerciseRecord, string>
  topics!: Table<TopicRecord, string>
  exams!: Table<ExamRecord, string>
  sources!: Table<SourceRecord, string>
  media!: Table<MediaRecord, string>
  // Пользователь
  profiles!: Table<Profile, string>
  skillProgress!: Table<SkillProgress, string>
  decks!: Table<Deck, string>
  cards!: Table<CardRecord, string>
  reviewLogs!: Table<ReviewLogRecord, string>
  attempts!: Table<AttemptRecord, string>
  mistakes!: Table<MistakeRecord, string>
  xpEvents!: Table<XpEventRecord, string>
  lessonProgress!: Table<LessonProgressRecord, string>
  dailyPlans!: Table<DailyPlanRecord, string>
  notes!: Table<UserNote, string>
  examResults!: Table<ExamResultRecord, string>
  quests!: Table<QuestRecord, string>
  editorDrafts!: Table<EditorDraft, string>
  editorMedia!: Table<EditorMediaRecord, string>
  meta!: Table<MetaRecord, string>

  constructor(name = DB_NAME) {
    super(name)
    this.version(1).stores(SCHEMA_V1)
    // v2: экзамены и квесты. Новые таблицы, существующие данные не меняются.
    this.version(2).stores(SCHEMA_V2)
    // v3: черновики редактора контента (только новые таблицы)
    this.version(3).stores({
      ...SCHEMA_V2,
      editorDrafts: 'id, updatedAt',
      editorMedia: 'key, draftId',
    })
  }
}

/** Схема v1 — оставлена неизменной для миграции существующих баз. */
export const SCHEMA_V1 = {
  languages: 'id',
  packs: 'id, languageId',
  skills: 'id, packId, level, kind, parentId, languageId',
  grammar: 'id, packId, skillId, level',
  particles: 'id, packId, skillId, particle',
  words: 'id, packId, level, spelling, reading, *searchKeys',
  kanji: 'id, packId, level, character, *searchKeys',
  lessons: 'id, packId, level, *skillIds',
  exercises: 'id, packId, type, *skillIds',
  topics: 'id, packId, level, order',
  exams: 'id, packId, level, kind',
  sources: 'id, packId',
  media: 'id, packId, path',

  profiles: 'id',
  skillProgress: 'key, profileId, skillId, [profileId+skillId]',
  decks: 'id, profileId, languageId',
  cards: 'id, deckId, profileId, dueAt, suspended, sourceId, &dedupKey, [deckId+dueAt], [profileId+dueAt]',
  reviewLogs: 'id, profileId, cardId, reviewedAt, localDate, sessionId',
  attempts: 'id, profileId, exerciseId, sessionId, createdAt, localDate, *skillIds, [profileId+createdAt]',
  mistakes: 'id, profileId, exerciseId, status, createdAt',
  xpEvents: 'id, profileId, &uniqueEventKey, createdAt, localDate',
  lessonProgress: 'key, profileId, lessonId',
  dailyPlans: 'key, profileId, localDate, [profileId+localDate]',
  notes: 'id, profileId, targetId',
  meta: 'key',
} as const

export const SCHEMA_V2 = {
  ...SCHEMA_V1,
  examResults: 'id, profileId, examId, kind, finishedAt, [profileId+examId]',
  quests: 'id, profileId, periodKey, [profileId+periodKey]',
} as const

export const CONTENT_TABLES = [
  'languages',
  'packs',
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
] as const

export const USER_TABLES = [
  'profiles',
  'skillProgress',
  'decks',
  'cards',
  'reviewLogs',
  'attempts',
  'mistakes',
  'xpEvents',
  'lessonProgress',
  'dailyPlans',
  'notes',
  'examResults',
  'quests',
  'editorDrafts',
] as const

export type UserTableName = (typeof USER_TABLES)[number]

let instance: PolyglotDB | null = null

export function getDb(): PolyglotDB {
  if (!instance) instance = new PolyglotDB()
  return instance
}

/** Для тестов: подменить экземпляр (fake-indexeddb). */
export function setDb(db: PolyglotDB | null) {
  instance = db
}

/** Нормализация для поиска: NFKC, нижний регистр, катакана → хирагана. */
export function searchKeysFor(...values: (string | undefined)[]): string[] {
  const keys = new Set<string>()
  for (const v of values) {
    if (!v) continue
    const n = v.normalize('NFKC').toLowerCase().trim()
    if (!n) continue
    keys.add(n)
    keys.add(n.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60)))
    // Отдельные слова русского значения: «есть, кушать» → есть, кушать
    for (const part of n.split(/[\s,;/()]+/)) if (part.length > 1) keys.add(part)
  }
  return [...keys]
}
