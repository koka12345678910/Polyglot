/** Записи пользовательских данных в IndexedDB. Контент — типы из content/schema. */
import type { SessionMode } from '@/domain/learning/plan'
import type { MasteryState } from '@/domain/mastery/mastery'
import type { StoredFsrsState, SrsRating } from '@/domain/srs/fsrs'
import type { UserAnswer, Outcome } from '@/domain/learning/grading'
import type { XpReason } from '@/domain/rpg/xp'
import type { ExamKind, ItemOutcome, SectionScore } from '@/domain/exams/exam'

export type ThemePref = 'system' | 'dark' | 'light'
export type FuriganaPref = 'always' | 'never'

export interface Profile {
  id: string
  createdAt: string
  locale: 'ru'
  timezone: string
  /** true — брать системную timezone при каждом запуске. */
  timezoneAuto: boolean
  dailyNewLimit: number
  dailyReviewLimit: number
  desiredRetention: number
  sessionMode: SessionMode
  theme: ThemePref
  fontScale: number
  furigana: FuriganaPref
  romaji: boolean
  activeLanguageId: string
  currentTopicId: string | null
  lastBackupAt: string | null
  diagnosticDone: boolean
  onboardingDone: boolean
}

export interface InstalledPack {
  id: string
  languageId: string
  version: string
  schemaVersion: number
  checksum: string
  title: string
  levels: string[]
  demo: boolean
  installedAt: string
  updatedAt: string
  licenses: { id: string; notice: string }[]
}

export interface LanguageRecord {
  id: string
  locale: string
  title: string
  levelScheme: string
  orderedLevels: string[]
}

/** Хранение контента: исходная запись + технические поля. */
export interface ContentMeta {
  packId: string
  retired?: boolean
}

export interface MediaRecord {
  id: string
  packId: string
  path: string
  mime: string
  bytes: number
  sha256: string
  sourceId: string
  license: string
  synthetic: boolean
  blob: Blob | null
}

export interface SkillProgress extends MasteryState {
  /** `${profileId}|${targetId}` */
  key: string
  profileId: string
  skillId: string
}

export type CardKind = 'meaning' | 'reading' | 'listening' | 'usage' | 'kanji' | 'grammar' | 'custom' | 'cloze'

export interface Deck {
  id: string
  profileId: string
  languageId: string
  title: string
  auto: boolean
  createdAt: string
  settings: { newPerDay?: number }
}

export interface CardRecord {
  id: string
  deckId: string
  profileId: string
  /** Источник автокарточки (word/kanji/grammar id). */
  sourceId: string | null
  kind: CardKind
  /** Ключ дедупликации: `${deckId}|${sourceId}|${kind}` или null для ручных. */
  dedupKey: string | null
  front: string
  back: string
  /** Доп. поле: чтение/пример. */
  extra: string
  tags: string[]
  mediaIds: string[]
  suspended: 0 | 1
  isNew: 0 | 1
  fsrs: StoredFsrsState
  dueAt: string
  createdAt: string
  updatedAt: string
}

export interface ReviewLogRecord {
  id: string
  profileId: string
  cardId: string
  rating: SrsRating
  reviewedAt: string
  beforeState: StoredFsrsState
  afterState: StoredFsrsState
  /** Была ли карточка новой до оценки. */
  wasNew: boolean
  sessionId: string
  localDate: string
  undoneAt: string | null
  /** Снимок word-mastery до оценки — для обратимого Undo. */
  masteryBefore: { key: string; state: SkillProgress | null } | null
}

export interface AttemptRecord {
  id: string
  profileId: string
  exerciseId: string
  lessonId: string | null
  sessionId: string
  answer: UserAnswer
  outcome: Outcome
  selfRating?: 'again' | 'hard' | 'good'
  hintsUsed: number
  durationMs: number
  skillIds: string[]
  createdAt: string
  localDate: string
  /** Засчитано ли в mastery (повтор того же задания в сессии — нет). */
  countedForMastery: boolean
}

export interface MistakeRecord {
  id: string
  profileId: string
  exerciseId: string
  attemptId: string
  skillIds: string[]
  status: 'open' | 'closed'
  answerText: string
  expected: string[]
  createdAt: string
  /** Даты независимых верных проверок после ошибки. */
  correctCheckDates: string[]
  closedAt: string | null
}

export interface XpEventRecord {
  id: string
  profileId: string
  uniqueEventKey: string
  amount: number
  reason: XpReason
  createdAt: string
  localDate: string
}

export interface LessonProgressRecord {
  key: string // `${profileId}|${lessonId}`
  profileId: string
  lessonId: string
  /** Индекс текущего шага (секция/задание), для продолжения. */
  step: number
  sessionId: string
  startedAt: string
  updatedAt: string
  completedAt: string | null
  completions: number
}

export interface DailyPlanRecord {
  key: string // `${profileId}|${localDate}`
  profileId: string
  localDate: string
  mode: SessionMode
  topicId: string | null
  tasks: import('@/domain/learning/plan').PlanTask[]
  createdAt: string
  /** Количество повторений/новых на момент создания (для прогресса). */
  baseline: { reviewsDone: number; newDone: number }
}

export interface ExamItemRecord {
  sectionId: string
  exerciseId: string
  skillIds: string[]
  /** Детерминированный ID попытки: `${resultId}:${index}` — повторная отправка не создаёт вторую. */
  attemptId: string
  outcome: ItemOutcome | null
}

/** ExamResult из ТЗ §4; хранит и незавершённую попытку сдачи (для продолжения). */
export interface ExamResultRecord {
  id: string
  profileId: string
  examId: string
  kind: ExamKind
  level: string
  title: string
  startedAt: string
  /** Дедлайн по таймеру (UTC) или null без ограничения времени. */
  deadlineAt: string | null
  finishedAt: string | null
  cursor: number
  items: ExamItemRecord[]
  passPercent: number
  sectionScores: Record<string, SectionScore>
  percent: number | null
  passed: boolean | null
  /** Только для диагностики: навыки, засчитанные реальной проверкой. */
  diagnosticPassedSkillIds: string[]
  /** Время истекло — завершено автоматически. */
  timedOut: boolean
}

/** QuestInstance из ТЗ §4. id = `${profileId}|${templateId}|${periodKey}`. */
export interface QuestRecord {
  id: string
  profileId: string
  templateId: string
  periodKey: string
  target: number
  progress: number
  completedAt: string | null
  rewardedAt: string | null
}

export interface UserNote {
  id: string
  profileId: string
  targetId: string
  text: string
  updatedAt: string
}

export interface MetaRecord {
  key: string
  value: unknown
}

/** Коллекции учебного пакета, которые редактирует редактор. */
export type EditorCollection = 'skills' | 'grammar' | 'particles' | 'words' | 'kanji' | 'lessons' | 'exercises' | 'topics' | 'exams' | 'sources' | 'media'

/**
 * Черновик пакета в редакторе. Хранится отдельно от установленного контента;
 * в учебную базу попадает только через публикацию (валидация + атомарный импорт).
 * Элементы хранятся «как в JSON пакета» и могут быть временно невалидными.
 */
export interface EditorDraft {
  id: string
  manifest: {
    id: string
    languageId: string
    version: string
    title: string
    description?: string
    levels: string[]
    /** Описание языка — только если его нет среди установленных или добавлены новые уровни. */
    language?: { id: string; locale: string; title: string; levelScheme: string; orderedLevels: string[] }
    licenses: { id: string; notice: string }[]
  }
  items: Record<EditorCollection, Record<string, unknown>[]>
  /** Пакет, из которого создан черновик (редактирование установленного). */
  basedOn: { packId: string; version: string } | null
  createdAt: string
  updatedAt: string
  lastPublishedAt: string | null
  lastPublishedVersion: string | null
}

/** Файл медиа черновика. key = `${draftId}|${path}`. Байты, а не Blob: надёжно клонируются в IndexedDB. */
export interface EditorMediaRecord {
  key: string
  draftId: string
  path: string
  mime: string
  bytes: Uint8Array
}
