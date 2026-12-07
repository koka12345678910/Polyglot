import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { levelFromTotalXp, rankForLevel, MAX_LEVEL } from '@/domain/rpg/xp'
import { useProfile } from '@/app/profileContext'
import { Badge, Card, LinkButton, Loading, Page, ProgressBar } from '@/shared/ui/kit'
import { loadSkillTree } from '../skills/skillData'

const REASON: Record<string, string> = {
  word_new: 'новое слово',
  review: 'повторение',
  kanji: 'кандзи',
  lesson: 'урок',
  exercise: 'упражнение',
  listening: 'аудирование',
  reading: 'чтение',
  quest: 'квест',
  chapter: 'глава',
  boss_first: 'испытание',
  undo: 'отмена',
}

export default function ProfilePage() {
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const xpEvents = await db.xpEvents.where('profileId').equals(profile.id).toArray()
    const total = Math.max(0, xpEvents.reduce((s, e) => s + e.amount, 0))
    const attempts = await db.attempts.where('profileId').equals(profile.id).toArray()
    const graded = attempts.filter((a) => a.outcome !== 'self_assessed')
    const reviews = await db.reviewLogs.where('profileId').equals(profile.id).filter((l) => l.undoneAt === null).count()
    const lessons = (await db.lessonProgress.where('profileId').equals(profile.id).toArray()).filter((l) => l.completions > 0).length
    const days = new Set([...attempts.map((a) => a.localDate), ...xpEvents.map((e) => e.localDate)]).size
    const tree = await loadSkillTree(profile.id, profile.activeLanguageId)
    const recent = xpEvents.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8)
    return {
      total,
      accuracy: graded.length ? Math.round((graded.filter((a) => a.outcome === 'correct').length / graded.length) * 100) : null,
      attempts: graded.length,
      reviews,
      lessons,
      days,
      tree,
      recent,
    }
  }, [profile.id, profile.activeLanguageId])
  if (!data) return <Loading />
  const lvl = levelFromTotalXp(data.total)

  return (
    <Page title="Профиль" actions={<LinkButton to="/settings" variant="ghost">⚙ Настройки</LinkButton>}>
      <Card className="text-center">
        <p lang="ja" className="ja text-5xl text-gold">
          {lvl.level >= MAX_LEVEL ? '極' : '道'}
        </p>
        <p className="mt-2 text-2xl font-bold">Уровень {lvl.level}</p>
        <p className="text-gold">{rankForLevel(lvl.level)}</p>
        <ProgressBar className="mt-3" value={lvl.intoLevel} max={lvl.needed || 1} label="Опыт до следующего уровня" />
        <p className="mt-1 text-sm text-muted">
          {data.total} XP всего{lvl.needed ? ` · ${lvl.needed - lvl.intoLevel} до следующего уровня` : ''}
        </p>
        <p className="mt-2 text-xs text-muted">XP — мера активности. Знания показывает мастерство навыков ниже.</p>
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <Stat label="Уроков пройдено" value={data.lessons} />
        <Stat label="Повторений карточек" value={data.reviews} />
        <Stat label="Ответов в упражнениях" value={data.attempts} />
        <Stat label="Точность" value={data.accuracy === null ? '—' : `${data.accuracy}%`} />
        <Stat label="Дней с занятиями" value={data.days} />
      </div>

      <Card>
        <h2 className="mb-3 font-semibold">Мастерство по категориям</h2>
        {data.tree.categories.length === 0 ? (
          <p className="text-sm text-muted">Нет данных — установите пакет и пройдите урок.</p>
        ) : (
          <ul className="space-y-3">
            {data.tree.categories.map((c) => (
              <li key={c.category.id}>
                <div className="flex justify-between text-sm">
                  <span>{c.category.title}</span>
                  <span className="text-muted">
                    {Math.round(c.average)}/100 · освоено {c.mastered}/{c.leaves.length}
                  </span>
                </div>
                <ProgressBar value={c.average} label={c.category.title} />
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted">Готовность к JLPT появится после пробных экзаменов по всем секциям; сейчас данных недостаточно.</p>
      </Card>

      {data.recent.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Последние награды</h2>
          <ul className="space-y-1 text-sm">
            {data.recent.map((e) => (
              <li key={e.id} className="flex justify-between">
                <span>{REASON[e.reason] ?? e.reason}</span>
                <Badge tone={e.amount >= 0 ? 'gold' : 'neutral'}>
                  {e.amount >= 0 ? '+' : ''}
                  {e.amount} XP
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="grid gap-2">
        <LinkButton to="/exams">Экзамены и готовность к уровню</LinkButton>
        <LinkButton to="/campaign">Кампания: главы</LinkButton>
        <LinkButton to="/skills?view=graph">Граф навыков</LinkButton>
        <LinkButton to="/mistakes">Журнал ошибок</LinkButton>
        <LinkButton to="/settings">Настройки, контент и резервная копия</LinkButton>
      </div>
    </Page>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-3">
      <p className="text-2xl font-bold">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  )
}
