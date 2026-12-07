/**
 * Глава кампании (ТЗ §10): рекомендуемые 7 этапов — лексика, грамматика,
 * применение, аудирование, чтение/речь, повторение, испытание.
 * Это порядок, а не календарный дедлайн: любой этап можно открыть в любой момент.
 */

export type StageId = 'vocab' | 'grammar' | 'apply' | 'listening' | 'reading_speaking' | 'review' | 'boss'

export const STAGES: readonly { id: StageId; title: string }[] = [
  { id: 'vocab', title: 'Лексика и кандзи' },
  { id: 'grammar', title: 'Грамматика' },
  { id: 'apply', title: 'Применение' },
  { id: 'listening', title: 'Аудирование' },
  { id: 'reading_speaking', title: 'Чтение и речь' },
  { id: 'review', title: 'Повторение' },
  { id: 'boss', title: 'Испытание главы' },
]

const LESSON_STAGE: Record<string, StageId> = {
  vocab: 'vocab',
  kanji: 'vocab',
  kana: 'vocab',
  grammar: 'grammar',
  listening: 'listening',
  reading: 'reading_speaking',
  speaking: 'reading_speaking',
}

export type StageStatus = 'done' | 'todo' | 'empty'

export interface StageView {
  id: StageId
  title: string
  status: StageStatus
  lessonIds: string[]
}

export interface ChapterInput {
  lessons: readonly { id: string; kind: string }[]
  completedLessonIds: ReadonlySet<string>
  /** Есть задания для этапа «Применение». */
  hasPracticeItems: boolean
  /** Независимых верных ответов на задания главы вне уроков. */
  practiceCorrect: number
  /** Сколько нужно для этапа «Применение». */
  practiceTarget: number
  /** Карточек главы всего и к повторению сейчас. */
  chapterCards: number
  chapterCardsDue: number
  chapterCardsReviewed: number
  bossExamId: string | null
  bossPassed: boolean
}

export function chapterStages(c: ChapterInput): StageView[] {
  return STAGES.map(({ id, title }) => {
    if (id === 'apply') {
      return { id, title, lessonIds: [], status: !c.hasPracticeItems ? 'empty' : c.practiceCorrect >= c.practiceTarget ? 'done' : 'todo' }
    }
    if (id === 'review') {
      const status: StageStatus = c.chapterCards === 0 ? 'empty' : c.chapterCardsDue === 0 && c.chapterCardsReviewed > 0 ? 'done' : 'todo'
      return { id, title, lessonIds: [], status }
    }
    if (id === 'boss') {
      return { id, title, lessonIds: [], status: !c.bossExamId ? 'empty' : c.bossPassed ? 'done' : 'todo' }
    }
    const lessonIds = c.lessons.filter((l) => LESSON_STAGE[l.kind] === id).map((l) => l.id)
    const status: StageStatus = lessonIds.length === 0 ? 'empty' : lessonIds.every((l) => c.completedLessonIds.has(l)) ? 'done' : 'todo'
    return { id, title, lessonIds, status }
  })
}

/** Глава завершена: все уроки пройдены и испытание (если есть) сдано. Применение и повторение — рекомендации. */
export function chapterComplete(c: Pick<ChapterInput, 'lessons' | 'completedLessonIds' | 'bossExamId' | 'bossPassed'>): boolean {
  return c.lessons.length > 0 && c.lessons.every((l) => c.completedLessonIds.has(l.id)) && (!c.bossExamId || c.bossPassed)
}

/** Рекомендуемый следующий этап — первый незавершённый. */
export function nextStage(stages: readonly StageView[]): StageView | null {
  return stages.find((s) => s.status === 'todo') ?? null
}
