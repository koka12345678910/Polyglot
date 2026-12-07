/**
 * Экзамены: готовность по уровням, диагностика, испытания глав, пробные экзамены, история.
 * Готовность — внутренний индикатор; без свежих результатов всех разделов — «недостаточно данных».
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { READINESS_FRESH_DAYS, READINESS_SECTIONS, READINESS_SECTION_TITLES, computeReadiness, type ExamKind } from '@/domain/exams/exam'
import { getDb, type ExamRecord } from '@/data/db'
import { finishedResults, listExams } from '@/data/services/examService'
import type { ExamResultRecord } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { Badge, Card, Empty, LinkButton, Loading, Page, ProgressBar } from '@/shared/ui/kit'
import { EXAM_KIND_LABEL, formatDate } from './examUi'

const KIND_ORDER: ExamKind[] = ['diagnostic', 'boss', 'mock']

export default function ExamsPage() {
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const exams = await listExams(profile)
    const results = await finishedResults(profile.id)
    const open = await db.examResults.where('profileId').equals(profile.id).filter((r) => r.finishedAt === null).toArray()
    const lang = await db.languages.get(profile.activeLanguageId)
    const order = lang?.orderedLevels ?? []
    const levels = [...new Set(exams.filter((e) => e.kind !== 'boss').map((e) => e.level))].sort((a, b) => order.indexOf(a) - order.indexOf(b))
    const now = new Date()
    const readiness = levels.map((level) => computeReadiness(level, results, now))
    return { exams, results, open, readiness }
  }, [profile])

  if (!data) return <Loading />
  const { exams, results, open, readiness } = data

  return (
    <Page title="Экзамены" back="/profile">
      {readiness.length > 0 && (
        <Card>
          <h2 className="mb-1 font-semibold">Готовность к уровню</h2>
          <p className="mb-3 text-xs text-muted">
            Внутренний индикатор по пробным экзаменам и диагностике за последние {READINESS_FRESH_DAYS} дней. Не официальный балл JLPT. Испытания глав и самооценка речи не учитываются.
          </p>
          <div className="space-y-4">
            {readiness.map((r) => {
              const level = r.level
              return (
                <div key={level}>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-semibold">{level}</span>
                    {r.complete ? <Badge tone="gold">худший раздел: {r.indicator}%</Badge> : <Badge>недостаточно данных</Badge>}
                  </div>
                  <ul className="space-y-1">
                    {READINESS_SECTIONS.map((s) => {
                      const sec = r.sections[s]
                      return (
                        <li key={s} className="grid grid-cols-[7rem_1fr_auto] items-center gap-2 text-sm">
                          <span>{READINESS_SECTION_TITLES[s]}</span>
                          {sec ? <ProgressBar value={sec.percent} label={`${READINESS_SECTION_TITLES[s]} ${level}`} /> : <span className="text-xs text-muted">не проверено</span>}
                          <span className="text-xs text-muted">{sec ? `${sec.percent}%` : '—'}</span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {exams.length === 0 && <Empty title="В установленных пакетах нет экзаменов">Экзамены появятся вместе с учебными пакетами.</Empty>}

      {KIND_ORDER.map((kind) => {
        const list = exams.filter((e) => e.kind === kind)
        if (!list.length) return null
        return (
          <section key={kind} className="space-y-2">
            <h2 className="font-semibold">{kind === 'boss' ? 'Испытания глав' : kind === 'mock' ? 'Пробные экзамены' : 'Диагностика'}</h2>
            {list.map((e) => (
              <ExamRow key={e.id} exam={e} results={results.filter((r) => r.examId === e.id)} inProgress={open.find((o) => o.examId === e.id)} />
            ))}
          </section>
        )
      })}

      {results.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">История</h2>
          <ul className="space-y-2">
            {results.slice(0, 20).map((r) => (
              <li key={r.id}>
                <LinkButton to={`/exams/result/${r.id}`} className="w-full justify-between">
                  <span className="truncate">
                    {EXAM_KIND_LABEL[r.kind]}: {r.title}
                  </span>
                  <span className="shrink-0 text-xs text-muted">
                    {r.percent}% · {formatDate(r.finishedAt!)}
                  </span>
                </LinkButton>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  )
}

function ExamRow({ exam, results, inProgress }: { exam: ExamRecord; results: ExamResultRecord[]; inProgress?: ExamResultRecord }) {
  const best = results.length ? Math.max(...results.map((r) => r.percent ?? 0)) : null
  const passed = results.some((r) => r.passed)
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{exam.title}</p>
          <p className="text-xs text-muted">
            {exam.level} · {exam.sections.reduce((n, s) => n + s.exerciseIds.length, 0)} заданий
            {best !== null ? ` · лучший результат ${best}%` : ' · ещё не сдавали'}
          </p>
        </div>
        {exam.kind === 'boss' && passed && <Badge tone="ok">пройдено</Badge>}
      </div>
      <LinkButton to={`/exam/${exam.id}`} variant={inProgress ? 'primary' : 'secondary'} className="mt-2 w-full">
        {inProgress ? `Продолжить (${inProgress.cursor + 1}/${inProgress.items.length})` : results.length ? 'Пройти ещё раз' : 'Начать'}
      </LinkButton>
    </Card>
  )
}
