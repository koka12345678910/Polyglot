/**
 * Итог экзамена: точность по разделам, слабые навыки, разбор заданий с объяснениями.
 * В экзамене объяснения показываются только здесь — после сдачи.
 */
import { useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Exercise } from '@/content/schema'
import { weakSkills } from '@/domain/exams/exam'
import { describeAnswer, expectedAnswers } from '@/domain/learning/grading'
import { getDb } from '@/data/db'
import { useProfile } from '@/app/profileContext'
import { Badge, Card, LinkButton, Loading, Notice, Page, ProgressBar } from '@/shared/ui/kit'
import { Markdown } from '@/shared/ui/Markdown'
import { MixedText } from '@/shared/ui/Ruby'
import { EXAM_KIND_LABEL, formatDate } from './examUi'

const OUTCOME_LABEL = { correct: '✓ верно', incorrect: '✗ неверно', unanswered: '— без ответа', skipped: '· не проверялось' } as const

export default function ExamResultPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const result = await db.examResults.get(id)
    if (!result || result.profileId !== profile.id) return null
    const exam = await db.exams.get(result.examId)
    const exercises = new Map((await db.exercises.bulkGet(result.items.map((i) => i.exerciseId))).filter((e) => !!e).map((e) => [e!.id, e as Exercise]))
    const attempts = new Map((await db.attempts.bulkGet(result.items.map((i) => i.attemptId))).filter((a) => !!a).map((a) => [a!.id, a!]))
    const weak = weakSkills(result.items)
    const skills = new Map((await db.skills.bulkGet([...new Set([...weak, ...result.diagnosticPassedSkillIds])])).filter((s) => !!s).map((s) => [s!.id, s!]))
    return { result, exam, exercises, attempts, weak, skills }
  }, [id, profile.id])

  if (data === undefined) return <Loading />
  if (data === null)
    return (
      <Page title="Результат не найден" back="/exams">
        <p>Запись о сдаче отсутствует.</p>
      </Page>
    )
  const { result, exam, exercises, attempts, weak, skills } = data
  if (!result.finishedAt)
    return (
      <Page title={result.title} back="/exams">
        <Notice>Экзамен ещё не завершён.</Notice>
        <LinkButton to={`/exam/${result.examId}`} variant="primary">
          Продолжить
        </LinkButton>
      </Page>
    )
  const sectionTitle = (sid: string) => exam?.sections.find((s) => s.id === sid)?.title ?? sid
  const isDiagnostic = result.kind === 'diagnostic'

  return (
    <Page title="Результат" back="/exams">
      <section className="rounded-2xl border border-gold/50 bg-gold-soft p-5 text-center">
        <p className="text-sm text-muted">
          {EXAM_KIND_LABEL[result.kind]} · {result.title}
        </p>
        <p className="mt-2 text-4xl font-bold">{result.percent ?? 0}%</p>
        <p className="text-muted">верных ответов · {formatDate(result.finishedAt)}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {!isDiagnostic &&
            (result.passed ? <Badge tone="ok">Пройдено (порог {result.passPercent}%)</Badge> : <Badge tone="bad">Не пройдено (порог {result.passPercent}%)</Badge>)}
          {result.timedOut && <Badge>Время вышло</Badge>}
        </div>
        {result.kind === 'mock' && <p className="mt-2 text-xs text-muted">Это внутренний процент верных ответов, а не официальный балл JLPT.</p>}
      </section>

      <Card>
        <h2 className="mb-2 font-semibold">По разделам</h2>
        <ul className="space-y-3">
          {Object.entries(result.sectionScores).map(([sid, s]) => (
            <li key={sid}>
              <div className="flex justify-between text-sm">
                <span>{sectionTitle(sid)}</span>
                <span className="text-muted">
                  {s.correct}/{s.total} · {s.percent}%
                </span>
              </div>
              <ProgressBar value={s.correct} max={s.total || 1} label={`Раздел ${sectionTitle(sid)}`} />
            </li>
          ))}
        </ul>
        {isDiagnostic && (
          <p className="mt-2 text-xs text-muted">Разделы, прерванные после двух ошибок подряд, учитывают только реально заданные вопросы.</p>
        )}
      </Card>

      {isDiagnostic && (
        <Card>
          <h2 className="mb-2 font-semibold">Засчитано диагностикой</h2>
          {result.diagnosticPassedSkillIds.length ? (
            <>
              <ul className="list-disc pl-5">
                {result.diagnosticPassedSkillIds.map((sid) => (
                  <li key={sid}>{skills.get(sid)?.title ?? sid}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">
                Рекомендованные уроки после этих навыков открыты. Мастерство не выставляется максимальным — оно растёт по мере практики.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">Ни один навык не проверен достаточно (нужно минимум 2 верных задания по навыку). Начните с первой главы.</p>
          )}
        </Card>
      )}

      {weak.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Стоит подтянуть</h2>
          <ul className="space-y-2">
            {weak.slice(0, 6).map((sid) => (
              <li key={sid} className="flex items-center gap-2">
                <span className="flex-1">{skills.get(sid)?.title ?? sid}</span>
                <LinkButton to={`/practice/skill/${sid}`}>Практика</LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {result.items.some((it) => it.outcome === 'unanswered') && (
        <p className="text-sm text-muted">
          Без ответа: {result.items.filter((it) => it.outcome === 'unanswered').length}. В итоговом проценте они считаются неверными, но навыки по ним не
          помечаются слабыми — они просто не проверены.
        </p>
      )}

      <Card>
        <h2 className="mb-2 font-semibold">Разбор заданий</h2>
        <ol className="space-y-2">
          {result.items.map((it, i) => {
            const ex = exercises.get(it.exerciseId)
            const at = attempts.get(it.attemptId)
            const expected = ex ? expectedAnswers(ex) : []
            return (
              <li key={it.attemptId}>
                <details className="rounded-xl border border-line p-3">
                  <summary className="cursor-pointer">
                    <span className="mr-2 text-xs text-muted">{i + 1}.</span>
                    <span className={it.outcome === 'correct' ? 'text-ok' : it.outcome === 'skipped' ? 'text-muted' : 'text-bad'}>{OUTCOME_LABEL[it.outcome ?? 'unanswered']}</span>{' '}
                    {ex ? <MixedText text={ex.prompt} /> : it.exerciseId}
                  </summary>
                  {ex && (
                    <div className="mt-2 space-y-2 text-sm">
                      {at && (
                        <p>
                          <span className="text-muted">Ваш ответ: </span>
                          <MixedText text={describeAnswer(ex, at.answer)} />
                        </p>
                      )}
                      {expected.length > 0 && (
                        <p>
                          <span className="text-muted">{expected.length > 1 ? 'Допустимые ответы: ' : 'Правильный ответ: '}</span>
                          <MixedText text={expected.join(' / ')} />
                        </p>
                      )}
                      <Markdown text={ex.explanation} />
                    </div>
                  )}
                </details>
              </li>
            )
          })}
        </ol>
      </Card>

      <div className="grid gap-2">
        <LinkButton to={`/exam/${result.examId}`} variant="primary">
          {isDiagnostic ? 'Пройти диагностику ещё раз' : 'Пересдать'}
        </LinkButton>
        <LinkButton to="/exams">Все экзамены</LinkButton>
      </div>
    </Page>
  )
}
