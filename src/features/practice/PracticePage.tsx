/**
 * Ручная практика: по навыку или по журналу ошибок. Никогда не блокируется прогрессом.
 * Каждая практика — новая сессия; повтор того же задания внутри сессии не даёт mastery.
 * Список заданий загружается один раз на сессию, чтобы порядок не менялся по ходу.
 */
import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import type { Exercise } from '@/content/schema'
import { mathRng, shuffle } from '@/domain/clock'
import { getDb } from '@/data/db'
import { practiceIdsFor } from '@/data/services/campaignService'
import { useProfile } from '@/app/profileContext'
import { uuid } from '@/shared/lib/hash'
import { Badge, Button, Empty, LinkButton, Loading, Page, ProgressBar } from '@/shared/ui/kit'
import { ExerciseView } from '../lessons/ExerciseView'
import { AdaptationNotice } from '../lessons/AdaptationNotice'
import { useActivityGuard, useSubmitter } from '../lessons/useExerciseFlow'

const MAX_ITEMS = 10

async function loadPractice(mode: string, id: string | undefined, hard: boolean, profileId: string): Promise<{ title: string; items: Exercise[] }> {
  const db = getDb()
  if (mode === 'mistakes') {
    const open = await db.mistakes
      .where('profileId')
      .equals(profileId)
      .filter((m) => m.status === 'open' && (!id || m.exerciseId === id))
      .toArray()
    const exs = await db.exercises.bulkGet([...new Set(open.map((m) => m.exerciseId))])
    return { title: 'Повторение ошибок', items: (exs.filter((e) => !!e && !e.retired) as Exercise[]).slice(0, MAX_ITEMS) }
  }
  if (mode === 'topic') {
    const topic = id ? await db.topics.get(id) : undefined
    if (!topic) return { title: 'Практика главы', items: [] }
    const lessons = (await db.lessons.bulkGet(topic.lessonIds)).filter((l): l is NonNullable<typeof l> => !!l && !l.retired)
    const exs = (await db.exercises.bulkGet(practiceIdsFor(topic, lessons))).filter((e) => !!e && !e.retired) as Exercise[]
    return { title: `Применение: ${topic.title}`, items: shuffle(exs, mathRng).slice(0, MAX_ITEMS) }
  }
  const skill = id ? await db.skills.get(id) : undefined
  if (!skill) return { title: 'Практика', items: [] }
  let list = (await db.exercises.where('skillIds').equals(skill.id).toArray()).filter((e) => !e.retired) as Exercise[]
  if (hard) {
    const harder = list.filter((e) => e.difficulty >= 2)
    if (harder.length) list = harder
  }
  // Сначала задания с открытыми ошибками, остальные — в случайном порядке
  const openIds = new Set(
    (await db.mistakes.where('profileId').equals(profileId).filter((m) => m.status === 'open').toArray()).map((m) => m.exerciseId),
  )
  const withMistakes = list.filter((e) => openIds.has(e.id))
  const rest = shuffle(list.filter((e) => !openIds.has(e.id)), mathRng)
  return { title: `Практика: ${skill.title}`, items: [...withMistakes, ...rest].slice(0, MAX_ITEMS) }
}

export default function PracticePage() {
  const { mode = 'skill', id } = useParams()
  const [params] = useSearchParams()
  const hard = params.get('level') === 'hard'
  const profile = useProfile()
  useActivityGuard()
  const [sessionId] = useState(uuid)
  const [data, setData] = useState<{ title: string; items: Exercise[] } | null>(null)

  useEffect(() => {
    let alive = true
    void loadPractice(mode, id, hard, profile.id).then((d) => alive && setData(d))
    return () => {
      alive = false
    }
    // profile.id намеренно: список фиксируется на сессию
  }, [mode, id, hard, profile.id])

  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<boolean[]>([])
  const [tick, setTick] = useState(0)
  const { submit } = useSubmitter(profile, sessionId, null)

  const items = data?.items
  if (!data || !items) return <Loading />
  if (items.length === 0)
    return (
      <Page title={data.title} back>
        <Empty title={mode === 'mistakes' ? 'Открытых ошибок нет' : mode === 'topic' ? 'В этой главе пока нет заданий' : 'Для этого навыка пока нет заданий'}>
          {mode === 'mistakes' ? 'Отличная работа!' : 'Задания появятся с учебными пакетами.'}
        </Empty>
      </Page>
    )

  if (index >= items.length) {
    const correct = results.filter(Boolean).length
    return (
      <Page title="Практика завершена" back="/">
        <section className="rounded-2xl border border-gold/50 bg-gold-soft p-5 text-center">
          <p className="text-4xl font-bold">
            {correct} / {results.length}
          </p>
          <p className="text-muted">верных ответов</p>
        </section>
        <div className="grid gap-2">
          <LinkButton to="/mistakes">Журнал ошибок</LinkButton>
          <LinkButton to="/" variant="primary">
            На главную
          </LinkButton>
        </div>
      </Page>
    )
  }

  const ex = items[index]!
  return (
    <Page title={data.title} back>
      <div className="space-y-1">
        <ProgressBar value={index + 1} max={items.length} label="Прогресс практики" />
        <p className="flex items-center gap-2 text-xs text-muted">
          Задание {index + 1} из {items.length}
          {hard && <Badge tone="gold">сложнее</Badge>}
        </p>
      </div>
      <ExerciseView
        key={`${sessionId}-${index}`}
        exercise={ex}
        onSubmit={async (answer, hints, durationMs) => {
          const r = await submit(ex, `${index}`, answer, hints, durationMs)
          if (r.grade.outcome !== 'self_assessed') setResults((prev) => [...prev, r.grade.outcome === 'correct'])
          setTick((t) => t + 1)
          return r
        }}
        onNext={() => {
          setIndex((i) => i + 1)
          window.scrollTo({ top: 0 })
        }}
        nextLabel={index === items.length - 1 ? 'Завершить' : 'Далее'}
        afterFeedback={<AdaptationNotice profileId={profile.id} skillIds={ex.skillIds} trigger={tick} />}
      />
      <div className="text-center">
        <Button variant="ghost" onClick={() => setIndex(items.length)}>
          Закончить практику
        </Button>
      </div>
    </Page>
  )
}
