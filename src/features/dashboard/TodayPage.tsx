import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { MODE_INFO, type SessionMode } from '@/domain/learning/plan'
import { questTemplate } from '@/domain/rpg/quests'
import { levelFromTotalXp, rankForLevel } from '@/domain/rpg/xp'
import { getDb } from '@/data/db'
import { todayCounts } from '@/data/services/cardService'
import { currentTopic, getOrCreateTodayPlan, completedLessonIds } from '@/data/services/planService'
import { lessonUnlocks } from '@/data/services/campaignService'
import { findDiagnostic, skipDiagnostic } from '@/data/services/examService'
import { refreshTodayQuests } from '@/data/services/questService'
import { updateProfile } from '@/data/services/profileService'
import { totalXp } from '@/data/services/xpService'
import { backupReminderDue } from '@/data/services/backupService'
import type { DailyPlanRecord, QuestRecord } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, Card, ErrorBox, LinkButton, Loading, Notice, Page, ProgressBar } from '@/shared/ui/kit'
import { WelcomeCard } from './WelcomeCard'

export default function TodayPage() {
  const profile = useProfile()
  const db = getDb()
  const packCount = useLiveQuery(() => db.packs.count(), [])
  const xp = useLiveQuery(() => totalXp(db, profile.id), [profile.id])
  const counts = useLiveQuery(() => todayCounts(profile, null), [profile])
  const backupDue = useLiveQuery(async () => backupReminderDue(profile.lastBackupAt, (await db.xpEvents.where('profileId').equals(profile.id).count()) > 0, new Date()), [profile])
  const [plan, setPlan] = useState<DailyPlanRecord | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!packCount) return
    getOrCreateTodayPlan(profile)
      .then(setPlan)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не удалось составить план'))
  }, [profile, packCount])

  if (packCount === undefined || xp === undefined) return <Loading />
  if (packCount === 0)
    return (
      <Page title="Polyglot Journey">
        <WelcomeCard />
      </Page>
    )

  const lvl = levelFromTotalXp(xp)

  return (
    <Page title="Сегодня">
      <Card>
        <div className="flex items-baseline justify-between">
          <p className="text-lg font-semibold">
            Уровень {lvl.level} · <span className="text-gold">{rankForLevel(lvl.level)}</span>
          </p>
          <span className="text-sm text-muted">{xp} XP</span>
        </div>
        <ProgressBar className="mt-2" value={lvl.intoLevel} max={lvl.needed || 1} label="Опыт до следующего уровня" />
        <p className="mt-1 text-xs text-muted">
          {lvl.needed ? `${lvl.needed - lvl.intoLevel} XP до уровня ${lvl.level + 1}` : 'Максимальный уровень'} · XP отражает активность, а не знание
        </p>
      </Card>

      {error && <ErrorBox>{error}</ErrorBox>}
      {backupDue && (
        <Notice tone="warn">
          Данные хранятся только на этом устройстве.{' '}
          <Link to="/settings/backup" className="font-semibold text-gold underline">
            Сделайте резервную копию
          </Link>
          {profile.lastBackupAt ? ` — последняя была ${new Date(profile.lastBackupAt).toLocaleDateString('ru-RU')}.` : ' — копий ещё не было.'}
        </Notice>
      )}

      <DiagnosticInvite />

      <ModePicker mode={profile.sessionMode} onChange={(m) => void updateProfile(profile.id, { sessionMode: m })} />

      <ContinueLesson profileId={profile.id} />

      <Card>
        <h2 className="mb-3 text-lg font-semibold">План на сегодня</h2>
        {!plan || !counts ? (
          <Loading label="Составляем план…" />
        ) : plan.tasks.length === 0 ? (
          <p className="text-muted">На сегодня всё сделано или нечего повторять. Можно открыть главу или практику навыка.</p>
        ) : (
          <ul className="space-y-2">
            {plan.tasks.map((t) => (
              <PlanTaskRow key={t.id} task={t} counts={counts} profileId={profile.id} />
            ))}
          </ul>
        )}
        {counts && (
          <p className="mt-3 text-xs text-muted">
            К повторению: {counts.due} · новых в колоде: {counts.newAvailable} · сегодня повторено: {counts.reviewsDoneToday}, новых: {counts.newDoneToday}
          </p>
        )}
      </Card>

      <QuestsCard />
      <ChapterCard />
      <MistakesLink profileId={profile.id} />
      <LinkButton to="/exams" className="w-full">
        Экзамены и готовность
      </LinkButton>
    </Page>
  )
}

function ModePicker({ mode, onChange }: { mode: SessionMode; onChange: (m: SessionMode) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">Режим занятия</legend>
      <div className="grid grid-cols-3 gap-2">
        {(Object.keys(MODE_INFO) as SessionMode[]).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => onChange(m)}
            className={`min-h-14 rounded-xl border-2 px-2 py-1 text-center ${mode === m ? 'border-gold bg-gold-soft' : 'border-line bg-surface'}`}
          >
            <span className="block font-semibold">{MODE_INFO[m].title}</span>
            <span className="block text-xs text-muted">{MODE_INFO[m].minutes}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">{MODE_INFO[mode].description} Пропуск дня не штрафуется.</p>
    </fieldset>
  )
}

function PlanTaskRow({
  task,
  counts,
  profileId,
}: {
  task: DailyPlanRecord['tasks'][number]
  counts: { reviewsDoneToday: number; newDoneToday: number }
  profileId: string
}) {
  const lesson = useLiveQuery(() => (task.kind === 'lesson' ? getDb().lessons.get(task.lessonId) : undefined), [task])
  const done = useLiveQuery(async () => {
    if (task.kind !== 'lesson') return false
    const ids = await completedLessonIds(profileId)
    return ids.has(task.lessonId)
  }, [task, profileId])
  if (task.kind === 'review') {
    const ok = counts.reviewsDoneToday >= task.target
    return (
      <Row done={ok} title={`Повторить карточки: ${Math.min(counts.reviewsDoneToday, task.target)} / ${task.target}`} to="/cards/review" action="Повторять" />
    )
  }
  if (task.kind === 'new_cards') {
    const ok = counts.newDoneToday >= task.target
    return <Row done={ok} title={`Новые слова: ${Math.min(counts.newDoneToday, task.target)} / ${task.target}`} to="/cards/review" action="Учить" />
  }
  return <Row done={!!done} title={`Урок: ${lesson?.title ?? '…'}`} to={`/lesson/${task.lessonId}`} action={done ? 'Повторить' : 'Начать'} />
}

function Row({ done, title, to, action }: { done: boolean; title: string; to: string; action: string }) {
  return (
    <li className="flex items-center gap-3">
      <span aria-hidden="true" className={`text-xl ${done ? 'text-ok' : 'text-muted'}`}>
        {done ? '✓' : '○'}
      </span>
      <span className={`flex-1 ${done ? 'text-muted line-through' : ''}`}>
        {title}
        <span className="sr-only">{done ? ' — выполнено' : ' — не выполнено'}</span>
      </span>
      <LinkButton to={to} variant={done ? 'ghost' : 'primary'} className="min-w-28">
        {action}
      </LinkButton>
    </li>
  )
}

function ContinueLesson({ profileId }: { profileId: string }) {
  const rec = useLiveQuery(async () => {
    const list = await getDb()
      .lessonProgress.where('profileId')
      .equals(profileId)
      .filter((p) => p.completedAt === null && p.step > 0)
      .sortBy('updatedAt')
    const last = list[list.length - 1]
    if (!last) return null
    const lesson = await getDb().lessons.get(last.lessonId)
    return lesson ? { lesson, step: last.step } : null
  }, [profileId])
  if (!rec) return null
  return (
    <Card className="border-gold/60">
      <p className="text-sm text-muted">Незавершённый урок</p>
      <p className="mb-3 text-lg font-semibold">{rec.lesson.title}</p>
      <LinkButton to={`/lesson/${rec.lesson.id}`} variant="primary" className="w-full">
        Продолжить с шага {rec.step + 1}
      </LinkButton>
    </Card>
  )
}

function ChapterCard() {
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const topic = await currentTopic(profile)
    if (!topic) return null
    const lessons = (await db.lessons.bulkGet(topic.lessonIds)).filter((l): l is NonNullable<typeof l> => !!l && !l.retired)
    const done = await completedLessonIds(profile.id)
    const unlocks = await lessonUnlocks(profile.id, lessons)
    const rows = lessons.map((l) => ({ lesson: l, done: done.has(l.id), unlocked: unlocks.get(l.id) ?? true }))
    const all = (await db.topics.toArray()).filter((t) => !t.retired).length
    return { topic, rows, topicsTotal: all }
  }, [profile])
  if (data === undefined) return null
  if (data === null) return <Notice>В установленных пакетах нет глав.</Notice>
  const doneCount = data.rows.filter((r) => r.done).length
  return (
    <Card>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{data.topic.title}</h2>
        <Badge>
          {doneCount}/{data.rows.length}
        </Badge>
      </div>
      {data.topic.description && <p className="mb-3 text-sm text-muted">{data.topic.description}</p>}
      <ul className="space-y-2">
        {data.rows.map(({ lesson, done, unlocked }) => (
          <li key={lesson.id} className="rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <span aria-hidden="true">{done ? '✓' : unlocked ? '▶' : '🔒'}</span>
              <span className="flex-1 font-medium">{lesson.title}</span>
              <span className="text-xs text-muted">~{lesson.estimatedMinutes} мин</span>
            </div>
            {!unlocked && !done && (
              <p className="mt-1 text-xs text-muted">
                Рекомендуем сначала закрепить базовые навыки (уровень мастерства ≥ 3). Урок можно открыть и сейчас.
              </p>
            )}
            <LinkButton to={`/lesson/${lesson.id}`} variant={!done && unlocked ? 'primary' : 'secondary'} className="mt-2 w-full">
              {done ? 'Пройти ещё раз' : unlocked ? 'Начать урок' : 'Открыть всё равно'}
            </LinkButton>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <LinkButton to={`/campaign/${data.topic.id}`} variant="secondary">
          Этапы главы
        </LinkButton>
        <LinkButton to="/campaign" variant="ghost">
          Все главы
        </LinkButton>
      </div>
    </Card>
  )
}

function DiagnosticInvite() {
  const profile = useProfile()
  const [error, setError] = useState<string | null>(null)
  const diag = useLiveQuery(() => (profile.diagnosticDone ? null : findDiagnostic(profile)), [profile])
  if (!diag) return null
  return (
    <Card className="border-gold/60">
      <h2 className="font-semibold">Диагностика: с чего начать?</h2>
      <p className="mt-1 text-sm text-muted">
        Короткая ступенчатая проверка ({diag.level}). Засчитываются только реально проверенные навыки. Можно пропустить и начать с первой главы.
      </p>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <LinkButton to={`/exam/${diag.id}`} variant="primary">
          Пройти
        </LinkButton>
        <Button onClick={() => void skipDiagnostic(profile).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не удалось сохранить'))}>
          Пропустить
        </Button>
      </div>
    </Card>
  )
}

/** Квесты дня: прогресс пересчитывается из событий при каждом новом ответе или повторении. */
function QuestsCard() {
  const profile = useProfile()
  const signature = useLiveQuery(
    async () => (await getDb().attempts.where('profileId').equals(profile.id).count()) + 1000 * (await getDb().reviewLogs.where('profileId').equals(profile.id).count()),
    [profile.id],
  )
  const [quests, setQuests] = useState<QuestRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (signature === undefined) return
    refreshTodayQuests(profile)
      .then(setQuests)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не удалось обновить квесты'))
  }, [profile, signature])
  if (error) return <ErrorBox>{error}</ErrorBox>
  if (!quests || quests.length === 0) return null
  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">Квесты дня</h2>
      <ul className="space-y-3">
        {quests.map((q) => {
          const t = questTemplate(q.templateId)
          if (!t) return null
          const done = !!q.completedAt
          return (
            <li key={q.id}>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className={done ? 'text-muted line-through' : ''}>
                  {t.title(q.target)}
                  <span className="sr-only">{done ? ' — выполнено' : ''}</span>
                </span>
                {done ? <Badge tone="ok">+30 XP</Badge> : <span className="text-xs text-muted">{q.progress}/{q.target}</span>}
              </div>
              <ProgressBar value={q.progress} max={q.target} label={t.title(q.target)} />
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">Квесты считаются по реальным повторениям и ответам. Невыполненные просто сгорают в полночь — без штрафа.</p>
    </Card>
  )
}

function MistakesLink({ profileId }: { profileId: string }) {
  const open = useLiveQuery(
    () =>
      getDb()
        .mistakes.where('profileId')
        .equals(profileId)
        .filter((m) => m.status === 'open')
        .count(),
    [profileId],
  )
  if (!open) return null
  return (
    <Card>
      <div className="flex items-center gap-3">
        <p className="flex-1">
          Открытых ошибок: <strong>{open}</strong>
        </p>
        <LinkButton to="/practice/mistakes">Повторить</LinkButton>
        <LinkButton to="/mistakes" variant="ghost">
          Журнал
        </LinkButton>
      </div>
    </Card>
  )
}
