/**
 * Сдача экзамена: вступление → задания без подсказок и объяснений → итог.
 * Сдача сохраняется после каждого ответа и продолжается после закрытия приложения.
 * Таймер считается от сохранённого дедлайна, а не от фоновых таймеров.
 */
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Exercise } from '@/content/schema'
import { getDb } from '@/data/db'
import { awardChapterIfComplete, topicsWithBoss } from '@/data/services/campaignService'
import { finishExam, skipDiagnostic, startOrResumeExam, submitExamAnswer } from '@/data/services/examService'
import type { ExamResultRecord } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, DraftBadge, ErrorBox, Loading, Notice, Page, ProgressBar } from '@/shared/ui/kit'
import { ExerciseView } from '../lessons/ExerciseView'
import { useActivityGuard } from '../lessons/useExerciseFlow'
import { EXAM_KIND_LABEL, formatDuration } from './examUi'

export default function ExamRunPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const navigate = useNavigate()
  const exam = useLiveQuery(() => getDb().exams.get(id).then((e) => e ?? null), [id])
  const open = useLiveQuery(
    () =>
      getDb()
        .examResults.where('[profileId+examId]')
        .equals([profile.id, id])
        .filter((r) => r.finishedAt === null)
        .first()
        .then((r) => r ?? null),
    [profile.id, id],
  )
  const hasDraft = useLiveQuery(async () => {
    if (!exam) return false
    const list = await getDb().exercises.bulkGet(exam.sections.flatMap((s) => s.exerciseIds))
    return list.some((e) => e?.status === 'draft')
  }, [exam])
  const [result, setResult] = useState<ExamResultRecord | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (exam === undefined || open === undefined) return <Loading />
  if (exam === null)
    return (
      <Page title="Экзамен не найден" back="/exams">
        <p>Возможно, учебный пакет удалён или обновлён.</p>
      </Page>
    )

  const onFinished = async (r: ExamResultRecord) => {
    if (r.kind === 'boss' && r.passed) {
      for (const t of await topicsWithBoss(r.examId)) await awardChapterIfComplete(profile, t.id)
    }
    navigate(`/exams/result/${r.id}`, { replace: true })
  }

  if (result) return <ExamRunner key={result.id} initial={result} onFinished={(r) => void onFinished(r)} />

  const total = exam.sections.reduce((n, s) => n + s.exerciseIds.length, 0)
  const start = async () => {
    setError(null)
    try {
      const r = await startOrResumeExam(profile, exam.id)
      if (r.finishedAt) await onFinished(r)
      else setResult(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось начать экзамен')
    }
  }

  return (
    <Page title={exam.title} back="/exams" actions={hasDraft ? <DraftBadge status="draft" /> : undefined}>
      <div className="flex flex-wrap gap-2">
        <Badge tone="gold">{EXAM_KIND_LABEL[exam.kind]}</Badge>
        <Badge>Уровень {exam.level}</Badge>
      </div>
      <ul className="space-y-1">
        {exam.sections.map((s) => (
          <li key={s.id} className="flex justify-between rounded-xl border border-line px-3 py-2">
            <span>{s.title}</span>
            <span className="text-muted">{s.exerciseIds.length} зад.</span>
          </li>
        ))}
      </ul>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Всего заданий: {total}. Подсказок нет, объяснения — после сдачи.</li>
        {exam.durationSec ? <li>Время: {formatDuration(exam.durationSec * 1000)}. Таймер идёт и при закрытом приложении.</li> : <li>Без ограничения времени.</li>}
        {exam.kind === 'diagnostic' ? (
          <li>Проверка ступенчатая: после двух ошибок подряд раздел заканчивается. Засчитываются только реально проверенные навыки.</li>
        ) : (
          <li>Порог: {exam.passPercent}% (внутренняя настройка). Пересдача без штрафов.</li>
        )}
        {exam.kind === 'mock' && <li>Структура приближена к JLPT, но результат — не официальный балл.</li>}
      </ul>
      {hasDraft && <Notice tone="warn">Часть заданий — черновик, не проверенный специалистом. Результат ориентировочный.</Notice>}
      {error && <ErrorBox>{error}</ErrorBox>}
      <Button variant="primary" block onClick={() => void start()}>
        {open ? `Продолжить (задание ${open.cursor + 1} из ${open.items.length})` : 'Начать'}
      </Button>
      {exam.kind === 'diagnostic' && !profile.diagnosticDone && (
        <Button
          variant="ghost"
          block
          onClick={() =>
            void skipDiagnostic(profile)
              .then(() => navigate('/'))
              .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не удалось сохранить'))
          }
        >
          Пропустить диагностику
        </Button>
      )}
    </Page>
  )
}

function ExamRunner({ initial, onFinished }: { initial: ExamResultRecord; onFinished: (r: ExamResultRecord) => void }) {
  const profile = useProfile()
  useActivityGuard()
  const [result, setResult] = useState(initial)
  const [pending, setPending] = useState<ExamResultRecord | null>(null)
  const [confirmFinish, setConfirmFinish] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [remaining, setRemaining] = useState<number | null>(null)
  const index = result.cursor
  const item = result.items[index]
  const exercise = useLiveQuery(() => (item ? getDb().exercises.get(item.exerciseId).then((e) => (e as Exercise | undefined) ?? null) : null), [item?.exerciseId])
  const section = useLiveQuery(() => getDb().exams.get(result.examId).then((e) => e?.sections.find((s) => s.id === item?.sectionId)), [result.examId, item?.sectionId])

  const finish = async (timedOut = false) => {
    try {
      onFinished(await finishExam(profile, result.id, undefined, { timedOut }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось завершить экзамен')
    }
  }

  // Таймер: остаток от сохранённого дедлайна; по истечении — завершение.
  useEffect(() => {
    if (!result.deadlineAt) return
    const deadline = Date.parse(result.deadlineAt)
    let done = false
    const tick = () => {
      const left = deadline - Date.now()
      setRemaining(Math.max(0, left))
      if (left <= 0 && !done) {
        done = true
        void finishExam(profile, result.id, undefined, { timedOut: true }).then(onFinished)
      }
    }
    tick()
    const t = window.setInterval(tick, 1000)
    return () => window.clearInterval(t)
  }, [result.deadlineAt, result.id, profile, onFinished])

  if (!item) {
    // Все задания отвечены — показываем завершение
    return (
      <Page title={result.title}>
        <Notice>Все задания отвечены.</Notice>
        {error && <ErrorBox>{error}</ErrorBox>}
        <Button variant="primary" block onClick={() => void finish()}>
          Посмотреть результат
        </Button>
      </Page>
    )
  }
  if (exercise === undefined) return <Loading />

  const answered = result.items.filter((it) => it.outcome !== null && it.outcome !== 'skipped').length
  const skippedSections = [...new Set(result.items.filter((it) => it.outcome === 'skipped').map((it) => it.sectionId))]

  return (
    <Page title={result.title}>
      <div className="space-y-1">
        <ProgressBar value={answered} max={result.items.length} label="Прогресс экзамена" />
        <p className="flex flex-wrap justify-between gap-2 text-xs text-muted">
          <span>
            Задание {index + 1} из {result.items.length}
            {section ? ` · ${section.title}` : ''}
          </span>
          {remaining !== null && (
            <span role="timer" aria-live="off" className={remaining < 60_000 ? 'font-semibold text-bad' : ''}>
              Осталось {formatDuration(remaining)}
            </span>
          )}
        </p>
      </div>
      {result.kind === 'diagnostic' && skippedSections.length > 0 && (
        <Notice>Часть разделов завершена досрочно после двух ошибок подряд — это нормально, дальше было бы сложнее.</Notice>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      {exercise === null ? (
        <div className="space-y-2">
          <ErrorBox>Задание {item.exerciseId} не найдено в установленном пакете.</ErrorBox>
          <Button block onClick={() => void finish()}>
            Завершить экзамен
          </Button>
        </div>
      ) : (
        <ExerciseView
          key={`${result.id}-${index}`}
          exercise={exercise}
          examMode
          onSubmit={async (answer, _hints, durationMs) => {
            const r = await submitExamAnswer(profile, result.id, index, answer, durationMs)
            if (r.timedOut || !r.grade) {
              onFinished(r.result)
              throw new Error('Время вышло — ответ не засчитан')
            }
            setPending(r.result)
            return { grade: r.grade, xpAwarded: 0 }
          }}
          onNext={() => {
            if (!pending) return
            if (pending.cursor >= pending.items.length) void finish()
            else {
              setResult(pending)
              setPending(null)
              window.scrollTo({ top: 0 })
            }
          }}
          nextLabel={pending && pending.cursor >= pending.items.length ? 'Завершить и посмотреть результат' : 'Следующее задание'}
        />
      )}
      <div className="pt-4">
        {confirmFinish ? (
          <div className="space-y-2 rounded-2xl border border-line p-3">
            <p className="text-sm">Неотвеченные задания будут засчитаны как неверные. Завершить?</p>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => setConfirmFinish(false)}>
                Продолжить экзамен
              </Button>
              <Button variant="primary" className="flex-1" onClick={() => void finish()}>
                Завершить
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" block onClick={() => setConfirmFinish(true)}>
            Завершить досрочно…
          </Button>
        )}
        <p className="mt-2 text-center text-xs text-muted">Можно закрыть приложение — сдача сохранится.</p>
      </div>
    </Page>
  )
}
