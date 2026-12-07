/**
 * Урок: цель → теория → примеры → guided practice → самостоятельная практика → итог.
 * Шаг сохраняется после каждого перехода — после закрытия приложения урок продолжается (T02).
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Exercise, LessonSection } from '@/content/schema'
import { getDb, type LessonRecord } from '@/data/db'
import { addCardsForLesson } from '@/data/services/cardService'
import { completeLesson, saveLessonStep, startOrResumeLesson } from '@/data/services/learningService'
import { awardChapterIfComplete, topicsWithLesson } from '@/data/services/campaignService'
import type { LessonProgressRecord } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, DraftBadge, ErrorBox, LinkButton, Loading, Notice, Page, ProgressBar } from '@/shared/ui/kit'
import { Markdown } from '@/shared/ui/Markdown'
import { Ruby } from '@/shared/ui/Ruby'
import { ExerciseView } from './ExerciseView'
import { AdaptationNotice } from './AdaptationNotice'
import { useActivityGuard, useSubmitter } from './useExerciseFlow'

type Step = { kind: 'section'; section: Exclude<LessonSection, { kind: 'practice' }> } | { kind: 'exercise'; exerciseId: string; mode: 'guided' | 'independent' }

export function lessonSteps(lesson: LessonRecord): Step[] {
  const steps: Step[] = []
  for (const s of lesson.sections) {
    if (s.kind === 'practice') for (const id of s.exerciseIds) steps.push({ kind: 'exercise', exerciseId: id, mode: s.mode })
    else steps.push({ kind: 'section', section: s })
  }
  return steps
}

export default function LessonPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const navigate = useNavigate()
  useActivityGuard()

  const lesson = useLiveQuery(() => getDb().lessons.get(id).then((l) => l ?? null), [id])
  const steps = useMemo(() => (lesson ? lessonSteps(lesson) : []), [lesson])
  const exerciseIds = useMemo(() => steps.flatMap((s) => (s.kind === 'exercise' ? [s.exerciseId] : [])), [steps])
  const exercises = useLiveQuery(async () => {
    const list = await getDb().exercises.bulkGet(exerciseIds)
    return new Map(list.filter((e): e is NonNullable<typeof e> => !!e).map((e) => [e.id, e as Exercise]))
  }, [exerciseIds])

  const [progress, setProgress] = useState<LessonProgressRecord | null>(null)
  const [resumed, setResumed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [finished, setFinished] = useState<{ xp: number; cards: number; chapterXp: number } | null>(null)
  const [feedbackTick, setFeedbackTick] = useState(0)

  useEffect(() => {
    if (!id) return
    startOrResumeLesson(profile.id, id)
      .then((p) => {
        setProgress(p)
        setResumed(p.step > 0)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не удалось начать урок'))
  }, [id, profile.id])

  const { submit } = useSubmitter(profile, progress?.sessionId ?? null, id)

  if (lesson === undefined || exercises === undefined) return <Loading />
  if (lesson === null)
    return (
      <Page title="Урок не найден" back="/">
        <p>Возможно, учебный пакет удалён или обновлён.</p>
      </Page>
    )
  if (error)
    return (
      <Page title={lesson.title} back="/">
        <ErrorBox>{error}</ErrorBox>
      </Page>
    )
  if (!progress) return <Loading />

  const total = steps.length
  const stepIndex = Math.min(progress.step, total - 1)
  const step = steps[stepIndex]
  const isLast = stepIndex === total - 1

  const goTo = async (n: number) => {
    try {
      await saveLessonStep(profile.id, id, n)
      setProgress({ ...progress, step: n })
      setResumed(false)
      window.scrollTo({ top: 0 })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить шаг')
    }
  }

  const finish = async () => {
    try {
      const { xpAwarded } = await completeLesson(profile, lesson)
      const pack = await getDb().packs.get(lesson.packId)
      const cards = await addCardsForLesson(profile, lesson.wordIds, lesson.kanjiIds, pack?.languageId ?? profile.activeLanguageId)
      // Глава засчитывается, если этот урок был последним недостающим (награда идемпотентна)
      let chapterXp = 0
      for (const t of await topicsWithLesson(lesson.id)) chapterXp += await awardChapterIfComplete(profile, t.id)
      setFinished({ xp: xpAwarded, cards, chapterXp })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось завершить урок')
    }
  }

  if (finished) return <LessonResult lesson={lesson} sessionId={progress.sessionId} xp={finished.xp} cards={finished.cards} chapterXp={finished.chapterXp} />

  return (
    <Page title={lesson.title} back="/" actions={<DraftBadge status={lesson.status} />}>
      <div className="space-y-1">
        <ProgressBar value={stepIndex + 1} max={total} label="Прогресс урока" />
        <p className="text-xs text-muted">
          Шаг {stepIndex + 1} из {total}
          {step?.kind === 'exercise' && (step.mode === 'guided' ? ' · практика с подсказками' : ' · самостоятельная практика')}
        </p>
      </div>
      {resumed && <Notice>Продолжаем с сохранённого шага.</Notice>}

      {step?.kind === 'section' && (
        <SectionView
          section={step.section}
          onPrev={stepIndex > 0 ? () => void goTo(stepIndex - 1) : undefined}
          onNext={() => (isLast ? void finish() : void goTo(stepIndex + 1))}
          isLast={isLast}
        />
      )}
      {step?.kind === 'exercise' &&
        (() => {
          const ex = exercises.get(step.exerciseId)
          if (!ex)
            return (
              <div className="space-y-3">
                <ErrorBox>Задание {step.exerciseId} не найдено в установленном пакете.</ErrorBox>
                <Button block onClick={() => void goTo(stepIndex + 1)}>
                  Пропустить
                </Button>
              </div>
            )
          return (
            <ExerciseView
              key={`${progress.sessionId}-${stepIndex}`}
              exercise={ex}
              onSubmit={async (answer, hints, durationMs) => {
                const r = await submit(ex, `${stepIndex}`, answer, hints, durationMs)
                setFeedbackTick((t) => t + 1)
                return r
              }}
              onNext={() => (isLast ? void finish() : void goTo(stepIndex + 1))}
              nextLabel={isLast ? 'Завершить урок' : 'Далее'}
              afterFeedback={<AdaptationNotice profileId={profile.id} skillIds={ex.skillIds} trigger={feedbackTick} />}
            />
          )
        })()}

      <div className="pt-2 text-center">
        <Button variant="ghost" onClick={() => navigate('/')}>
          Выйти (прогресс сохранён)
        </Button>
      </div>
    </Page>
  )
}

function SectionView({
  section,
  onPrev,
  onNext,
  isLast,
}: {
  section: Exclude<LessonSection, { kind: 'practice' }>
  onPrev?: () => void
  onNext: () => void
  isLast: boolean
}) {
  return (
    <article className="space-y-4">
      {section.kind === 'goal' && (
        <>
          <Badge tone="gold">Цель урока</Badge>
          <Markdown text={section.body} className="text-lg" />
        </>
      )}
      {section.kind === 'theory' && (
        <>
          <h2 className="text-xl font-bold">{section.title}</h2>
          <Markdown text={section.body} />
        </>
      )}
      {section.kind === 'examples' && (
        <>
          <h2 className="text-xl font-bold">{section.title}</h2>
          <ul className="space-y-3">
            {section.items.map((it) => (
              <li key={it.ja} className="rounded-2xl border border-line bg-surface p-4">
                <p className="text-xl">
                  <Ruby text={it.ja} />
                </p>
                <p className="text-muted">{it.ru}</p>
                {it.note && <p className="mt-1 text-sm">{it.note}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      {section.kind === 'summary' && (
        <>
          <Badge tone="gold">Итог</Badge>
          <Markdown text={section.body} />
        </>
      )}
      <div className="flex gap-2">
        {onPrev && (
          <Button onClick={onPrev} className="flex-1">
            Назад
          </Button>
        )}
        <Button variant="primary" onClick={onNext} className="flex-[2]">
          {isLast ? 'Завершить урок' : 'Далее'}
        </Button>
      </div>
    </article>
  )
}

function LessonResult({ lesson, sessionId, xp, cards, chapterXp }: { lesson: LessonRecord; sessionId: string; xp: number; cards: number; chapterXp: number }) {
  const stats = useLiveQuery(async () => {
    const attempts = await getDb().attempts.where('sessionId').equals(sessionId).toArray()
    const graded = attempts.filter((a) => a.outcome !== 'self_assessed')
    const correct = graded.filter((a) => a.outcome === 'correct').length
    const wrongSkills = new Set(graded.filter((a) => a.outcome === 'incorrect').flatMap((a) => a.skillIds))
    const skills = await getDb().skills.bulkGet([...wrongSkills])
    return { correct, total: graded.length, weak: skills.filter((s) => !!s) }
  }, [sessionId])
  return (
    <Page title="Урок завершён" back="/">
      <section className="rounded-2xl border border-gold/50 bg-gold-soft p-5 text-center">
        <p className="text-sm text-muted">{lesson.title}</p>
        <p className="mt-2 text-4xl font-bold">
          {stats ? `${stats.correct} / ${stats.total}` : '…'}
        </p>
        <p className="text-muted">верных ответов</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {xp > 0 ? <Badge tone="gold">+{xp} XP за урок</Badge> : <Badge>XP за урок уже получен ранее</Badge>}
          {cards > 0 && <Badge tone="ok">+{cards} карточек в колоду</Badge>}
          {chapterXp > 0 && <Badge tone="gold">Глава пройдена: +{chapterXp} XP</Badge>}
        </div>
      </section>
      {stats && stats.weak.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Стоит повторить</h2>
          <ul className="space-y-2">
            {stats.weak.map((s) => (
              <li key={s!.id}>
                <LinkButton to={`/skills/${s!.id}`} className="w-full justify-start">
                  {s!.title}
                </LinkButton>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">Ошибки добавлены в журнал ошибок — их можно повторить позже.</p>
        </section>
      )}
      <div className="grid gap-2">
        {cards > 0 && (
          <LinkButton to="/cards/review" variant="primary">
            Повторить новые карточки
          </LinkButton>
        )}
        <LinkButton to="/" variant={cards > 0 ? 'secondary' : 'primary'}>
          На главную
        </LinkButton>
      </div>
    </Page>
  )
}
