/**
 * Глава: 7 рекомендуемых этапов (лексика → грамматика → применение → аудирование →
 * чтение/речь → повторение → испытание). Порядок — рекомендация, не блокировка и не дедлайн.
 */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { nextStage, type StageView } from '@/domain/learning/campaign'
import { awardChapterIfComplete, lessonUnlocks, loadChapter, type ChapterView } from '@/data/services/campaignService'
import { currentTopic } from '@/data/services/planService'
import { updateProfile } from '@/data/services/profileService'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, Card, DraftBadge, ErrorBox, LinkButton, Loading, Page } from '@/shared/ui/kit'

const STATUS_ICON = { done: '✓', todo: '○', empty: '–' } as const
const STATUS_TEXT = { done: 'выполнено', todo: 'не выполнено', empty: 'нет материалов' } as const

export default function ChapterPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const [error, setError] = useState<string | null>(null)
  const data = useLiveQuery(async () => {
    const view = await loadChapter(profile, id)
    if (!view) return null
    const unlocks = await lessonUnlocks(profile.id, view.lessons)
    const current = await currentTopic(profile)
    return { view, unlocks, isCurrent: current?.id === id }
  }, [profile, id])

  // Глава могла стать завершённой (например, после обновления пакета) — награда идемпотентна.
  const complete = data?.view.complete
  useEffect(() => {
    if (complete) void awardChapterIfComplete(profile, id).catch(() => undefined)
  }, [complete, profile, id])

  if (data === undefined) return <Loading />
  if (data === null)
    return (
      <Page title="Глава не найдена" back="/campaign">
        <p>Возможно, учебный пакет удалён или обновлён.</p>
      </Page>
    )
  const { view, unlocks, isCurrent } = data
  const recommended = nextStage(view.stages)

  return (
    <Page title={view.topic.title} back="/campaign" actions={<DraftBadge status={view.topic.status} />}>
      {view.topic.description && <p className="text-muted">{view.topic.description}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {view.complete ? <Badge tone="ok">Глава пройдена</Badge> : <Badge>В процессе</Badge>}
        {isCurrent ? (
          <Badge tone="gold">текущая глава</Badge>
        ) : (
          <Button
            variant="ghost"
            onClick={() => void updateProfile(profile.id, { currentTopicId: id }).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не удалось сохранить'))}
          >
            Сделать текущей
          </Button>
        )}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <p className="text-xs text-muted">Этапы — рекомендуемый порядок, а не календарный план. Любой этап можно открыть сразу; пропуск дней ничего не сбрасывает.</p>

      <ol className="space-y-3">
        {view.stages.map((s, i) => (
          <li key={s.id}>
            <Card className={recommended?.id === s.id ? 'border-gold/60' : ''}>
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className={`w-5 text-center ${s.status === 'done' ? 'text-ok' : 'text-muted'}`}>
                  {STATUS_ICON[s.status]}
                </span>
                <h2 className="flex-1 font-semibold">
                  {i + 1}. {s.title}
                  <span className="sr-only"> — {STATUS_TEXT[s.status]}</span>
                </h2>
                {recommended?.id === s.id && <Badge tone="gold">дальше</Badge>}
              </div>
              <StageBody stage={s} view={view} unlocks={unlocks} />
            </Card>
          </li>
        ))}
      </ol>
    </Page>
  )
}

function StageBody({ stage, view, unlocks }: { stage: StageView; view: ChapterView; unlocks: Map<string, boolean> }) {
  if (stage.status === 'empty') return <p className="mt-1 pl-7 text-sm text-muted">В установленном пакете нет материалов для этого этапа.</p>

  if (stage.id === 'apply')
    return (
      <div className="mt-2 space-y-2 pl-7">
        <p className="text-sm text-muted">
          Разных заданий главы решено самостоятельно вне уроков: {Math.min(view.practiceCorrect, view.practiceTarget)} из {view.practiceTarget}
        </p>
        <LinkButton to={`/practice/topic/${view.topic.id}`} variant={stage.status === 'todo' ? 'primary' : 'secondary'} className="w-full">
          Практика главы
        </LinkButton>
      </div>
    )

  if (stage.id === 'review')
    return (
      <div className="mt-2 space-y-2 pl-7">
        <p className="text-sm text-muted">
          Карточек главы: {view.cards.total}, к повторению сейчас: {view.cards.due}
        </p>
        <LinkButton to="/cards/review" variant={stage.status === 'todo' ? 'primary' : 'secondary'} className="w-full">
          Повторять карточки
        </LinkButton>
      </div>
    )

  if (stage.id === 'boss' && view.bossExam)
    return (
      <div className="mt-2 space-y-2 pl-7">
        <p className="text-sm text-muted">
          {view.bossExam.sections.reduce((n, s) => n + s.exerciseIds.length, 0)} заданий, порог {view.bossExam.passPercent}%.
          {view.bossBestPercent !== null ? ` Лучший результат: ${view.bossBestPercent}%.` : ' Ещё не сдавали.'} Пересдача без штрафов.
        </p>
        <LinkButton to={`/exam/${view.bossExam.id}`} variant={stage.status === 'todo' ? 'primary' : 'secondary'} className="w-full">
          {stage.status === 'done' ? 'Пройти испытание ещё раз' : 'Испытание'}
        </LinkButton>
      </div>
    )

  // Этапы с уроками
  const lessons = view.lessons.filter((l) => stage.lessonIds.includes(l.id))
  return (
    <ul className="mt-2 space-y-2 pl-7">
      {lessons.map((l) => {
        const done = view.completedLessonIds.has(l.id)
        const unlocked = unlocks.get(l.id) ?? true
        return (
          <li key={l.id} className="rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <span aria-hidden="true">{done ? '✓' : unlocked ? '▶' : '🔒'}</span>
              <span className="flex-1">{l.title}</span>
              <span className="text-xs text-muted">~{l.estimatedMinutes} мин</span>
            </div>
            {!unlocked && !done && <p className="mt-1 text-xs text-muted">Рекомендуем сначала закрепить базовые навыки (мастерство ≥ 3). Урок можно открыть и сейчас.</p>}
            <LinkButton to={`/lesson/${l.id}`} variant={!done && unlocked ? 'primary' : 'secondary'} className="mt-2 w-full">
              {done ? 'Пройти ещё раз' : unlocked ? 'Начать урок' : 'Открыть всё равно'}
            </LinkButton>
          </li>
        )
      })}
    </ul>
  )
}
