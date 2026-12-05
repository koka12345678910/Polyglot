import { useState } from 'react'
import { Link } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { useProfile } from '@/app/profileContext'
import { Badge, Button, Card, Empty, LinkButton, Loading, Page } from '@/shared/ui/kit'
import { Markdown } from '@/shared/ui/Markdown'
import { MixedText } from '@/shared/ui/Ruby'

type Filter = 'open' | 'closed' | 'all'

export default function MistakesPage() {
  const profile = useProfile()
  const [filter, setFilter] = useState<Filter>('open')
  const [skillId, setSkillId] = useState('')
  const data = useLiveQuery(async () => {
    const db = getDb()
    const list = (await db.mistakes.where('profileId').equals(profile.id).reverse().sortBy('createdAt')).filter(
      (m) => (filter === 'all' || m.status === filter) && (!skillId || m.skillIds.includes(skillId)),
    )
    const exercises = new Map((await db.exercises.bulkGet([...new Set(list.map((m) => m.exerciseId))])).filter((e) => !!e).map((e) => [e!.id, e!]))
    const skillIds = [...new Set((await db.mistakes.where('profileId').equals(profile.id).toArray()).flatMap((m) => m.skillIds))]
    const skills = (await db.skills.bulkGet(skillIds)).filter((s) => !!s)
    return { list, exercises, skills }
  }, [profile.id, filter, skillId])
  if (!data) return <Loading />
  const openCount = data.list.filter((m) => m.status === 'open').length

  return (
    <Page title="Журнал ошибок" back>
      <p className="text-sm text-muted">Запись закрывается после двух самостоятельных верных ответов в разные дни. История сохраняется.</p>
      <div className="flex flex-wrap gap-2">
        {(['open', 'closed', 'all'] as Filter[]).map((f) => (
          <Button key={f} variant={filter === f ? 'primary' : 'secondary'} aria-pressed={filter === f} onClick={() => setFilter(f)} className="min-h-9 px-3 text-sm">
            {{ open: 'Открытые', closed: 'Закрытые', all: 'Все' }[f]}
          </Button>
        ))}
        <select
          className="min-h-9 rounded-xl border border-line bg-surface-2 px-2 text-sm"
          value={skillId}
          onChange={(e) => setSkillId(e.target.value)}
          aria-label="Фильтр по навыку"
        >
          <option value="">Все навыки</option>
          {data.skills.map((s) => (
            <option key={s!.id} value={s!.id}>
              {s!.title}
            </option>
          ))}
        </select>
      </div>
      {openCount > 0 && filter !== 'closed' && (
        <LinkButton to="/practice/mistakes" variant="primary">
          Повторить открытые ({openCount})
        </LinkButton>
      )}
      {data.list.length === 0 ? (
        <Empty title="Записей нет">{filter === 'open' ? 'Открытых ошибок нет.' : 'Попробуйте другой фильтр.'}</Empty>
      ) : (
        <ul className="space-y-3">
          {data.list.map((m) => {
            const ex = data.exercises.get(m.exerciseId)
            return (
              <Card key={m.id} as="li">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>{new Date(m.createdAt).toLocaleDateString('ru-RU')}</span>
                  {m.status === 'open' ? <Badge tone="bad">открыта</Badge> : <Badge tone="ok">закрыта</Badge>}
                  {m.status === 'open' && m.correctCheckDates.length > 0 && <span>верных проверок: {m.correctCheckDates.length}/2</span>}
                </div>
                {ex ? (
                  <>
                    <p className="font-medium">
                      <MixedText text={ex.prompt} />
                    </p>
                    <p className="mt-1 text-sm">
                      <span className="text-bad">Ваш ответ:</span> {m.answerText}
                    </p>
                    <p className="text-sm">
                      <span className="text-ok">Верно:</span>{' '}
                      {m.expected.map((e, i) => (
                        <span key={e}>
                          {i > 0 && ' / '}
                          <MixedText text={e} />
                        </span>
                      ))}
                    </p>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-sm text-gold">Объяснение</summary>
                      <Markdown text={ex.explanation} className="mt-2 text-sm" />
                    </details>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.skillIds.map((sid) => {
                        const s = data.skills.find((x) => x?.id === sid)
                        return s ? (
                          <Link key={sid} to={`/skills/${sid}`} className="text-xs text-gold underline">
                            {s.title}
                          </Link>
                        ) : null
                      })}
                    </div>
                    {m.status === 'open' && (
                      <LinkButton to={`/practice/mistakes/${ex.id}`} className="mt-2 w-full">
                        Повторить
                      </LinkButton>
                    )}
                  </>
                ) : (
                  <p className="text-muted">Задание удалено из пакета.</p>
                )}
              </Card>
            )
          })}
        </ul>
      )}
    </Page>
  )
}
