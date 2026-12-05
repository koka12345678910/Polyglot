import { Link, useParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { DIMENSIONS, unmeasuredDimensions } from '@/domain/mastery/mastery'
import { UNLOCK_LEVEL } from '@/domain/mastery/dag'
import { useProfile } from '@/app/profileContext'
import { Badge, Card, LinkButton, Loading, Page, ProgressBar } from '@/shared/ui/kit'
import { Markdown } from '@/shared/ui/Markdown'
import { Ruby } from '@/shared/ui/Ruby'

const DIM_LABEL: Record<string, string> = {
  recognition: 'Узнавание',
  understanding: 'Понимание',
  production: 'Воспроизведение',
  retention: 'Удержание (≥24 ч)',
  meaning: 'Значение',
  reading: 'Чтение',
  listening: 'На слух',
  usage: 'Употребление',
}

export default function SkillDetailPage() {
  const { id = '' } = useParams()
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const db = getDb()
    const skill = await db.skills.get(id)
    if (!skill) return null
    const progress = await db.skillProgress.get(`${profile.id}|${skill.id}`)
    const prereqs = await Promise.all(
      skill.prerequisiteIds.map(async (pid) => ({ skill: await db.skills.get(pid), progress: await db.skillProgress.get(`${profile.id}|${pid}`) })),
    )
    const dependents = await db.skills.filter((s) => s.prerequisiteIds.includes(skill.id)).toArray()
    const lessons = (await db.lessons.bulkGet(skill.lessonIds)).filter((l) => !!l)
    const grammar = await db.grammar.where('skillId').equals(skill.id).toArray()
    const particles = await db.particles.where('skillId').equals(skill.id).toArray()
    const exerciseCount = await db.exercises.where('skillIds').equals(skill.id).count()
    const mistakes = await db.mistakes
      .where('profileId')
      .equals(profile.id)
      .filter((m) => m.status === 'open' && m.skillIds.includes(skill.id))
      .count()
    return { skill, progress, prereqs, dependents, lessons, grammar, particles, exerciseCount, mistakes }
  }, [id, profile.id])

  if (data === undefined) return <Loading />
  if (data === null)
    return (
      <Page title="Навык не найден" back="/skills">
        <p>Возможно, пакет удалён.</p>
      </Page>
    )
  const { skill, progress, prereqs, dependents, lessons, grammar, particles, exerciseCount, mistakes } = data
  const dims = DIMENSIONS[skill.dimensionSet]
  const unmeasured = progress ? unmeasuredDimensions(progress) : [...dims]

  return (
    <Page title={skill.title} back="/skills">
      <Card>
        <div className="mb-2 flex flex-wrap gap-1">
          <Badge>{skill.level}</Badge>
          <Badge>{skill.category}</Badge>
          {skill.retired && <Badge tone="bad">устарел</Badge>}
        </div>
        {skill.description && <Markdown text={skill.description} />}
      </Card>

      <Card>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Мастерство</h2>
          <Badge tone="gold">уровень {progress?.masteryLevel ?? 0} / 10</Badge>
        </div>
        <div className="space-y-2">
          {dims.map((d) => {
            const v = progress?.dimensions[d]
            return (
              <div key={d}>
                <div className="flex justify-between text-sm">
                  <span>{DIM_LABEL[d] ?? d}</span>
                  <span className="text-muted">{v == null ? 'не проверено' : Math.round(v)}</span>
                </div>
                <ProgressBar value={v ?? 0} label={DIM_LABEL[d] ?? d} />
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-muted">
          Попыток: {progress?.evidenceCount ?? 0} · самостоятельно верных: {progress?.independentCorrect ?? 0}
          {unmeasured.length > 0 && ` · не проверено: ${unmeasured.map((d) => DIM_LABEL[d] ?? d).join(', ')} (в среднем считаются как 0)`}
        </p>
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <LinkButton to={`/practice/skill/${skill.id}`} variant="primary">
          Практика ({exerciseCount})
        </LinkButton>
        {mistakes > 0 ? <LinkButton to="/mistakes">Ошибки: {mistakes}</LinkButton> : <LinkButton to="/mistakes">Журнал ошибок</LinkButton>}
      </div>

      {(grammar.length > 0 || particles.length > 0) && (
        <Card>
          <h2 className="mb-2 font-semibold">Теория</h2>
          <ul className="space-y-2">
            {grammar.map((g) => (
              <li key={g.id}>
                <Link to={`/library/grammar/${g.id}`} className="block rounded-xl border border-line p-3 no-underline hover:border-gold">
                  <Ruby text={g.pattern} className="text-lg" /> — <span className="text-muted">{g.meaningRu}</span>
                </Link>
              </li>
            ))}
            {particles.map((p) => (
              <li key={p.id}>
                <Link to={`/library/grammar/${p.id}`} className="block rounded-xl border border-line p-3 no-underline hover:border-gold">
                  <span lang="ja" className="ja text-lg text-gold">
                    {p.particle}
                  </span>{' '}
                  — {p.function}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {lessons.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Уроки</h2>
          <ul className="space-y-2">
            {lessons.map((l) => (
              <li key={l!.id}>
                <LinkButton to={`/lesson/${l!.id}`} className="w-full justify-start">
                  {l!.title}
                </LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="mb-2 font-semibold">Зависимости</h2>
        {prereqs.length === 0 ? (
          <p className="text-sm text-muted">Базовый навык — без предварительных требований.</p>
        ) : (
          <>
            <p className="mb-2 text-sm text-muted">Рекомендуется освоить до уровня {UNLOCK_LEVEL}:</p>
            <ul className="space-y-1">
              {prereqs.map(({ skill: s, progress: p }, i) =>
                s ? (
                  <li key={s.id} className="flex items-center gap-2">
                    <span aria-hidden="true">{(p?.masteryLevel ?? 0) >= UNLOCK_LEVEL ? '✓' : '○'}</span>
                    <Link to={`/skills/${s.id}`} className="flex-1 text-gold underline">
                      {s.title}
                    </Link>
                    <Badge>ур. {p?.masteryLevel ?? 0}</Badge>
                  </li>
                ) : (
                  <li key={i} className="text-bad">
                    Навык {skill.prerequisiteIds[i]} не установлен
                  </li>
                ),
              )}
            </ul>
          </>
        )}
        {dependents.length > 0 && (
          <>
            <p className="mb-1 mt-3 text-sm text-muted">Открывает:</p>
            <ul className="flex flex-wrap gap-2">
              {dependents.map((d) => (
                <li key={d.id}>
                  <Link to={`/skills/${d.id}`} className="text-sm text-gold underline">
                    {d.title}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </Page>
  )
}
