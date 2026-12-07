/** Навыки: список по категориям (мобильная альтернатива) или граф зависимостей. */
import { Link, useSearchParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { useProfile } from '@/app/profileContext'
import { Badge, Card, Empty, Loading, Page, ProgressBar } from '@/shared/ui/kit'
import { loadSkillTree, type CategoryView } from './skillData'
import { SkillGraph } from './SkillGraph'

export default function SkillsPage() {
  const profile = useProfile()
  const [params, setParams] = useSearchParams()
  const graph = params.get('view') === 'graph'
  const tree = useLiveQuery(() => loadSkillTree(profile.id, profile.activeLanguageId), [profile.id, profile.activeLanguageId])
  if (!tree) return <Loading />
  if (!tree.categories.length && !tree.orphans.length)
    return (
      <Page title="Навыки">
        <Empty title="Навыков пока нет">Установите учебный пакет в настройках.</Empty>
      </Page>
    )
  return (
    <Page title="Навыки">
      <p className="text-sm text-muted">
        Мастерство (0–10) считается по реальным ответам и отдельно от XP. Каждая функция частицы — отдельный навык.
      </p>
      <div role="group" aria-label="Вид" className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface-2 p-1">
        {(['list', 'graph'] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={graph === (v === 'graph')}
            onClick={() => setParams(v === 'graph' ? { view: 'graph' } : {}, { replace: true })}
            className={`min-h-11 rounded-lg text-sm font-medium ${graph === (v === 'graph') ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}
          >
            {v === 'graph' ? 'Граф зависимостей' : 'Список'}
          </button>
        ))}
      </div>
      {graph ? (
        <SkillGraph items={[...tree.categories.flatMap((c) => c.leaves), ...tree.orphans]} />
      ) : (
        <>
          {tree.categories.map((c) => (
            <CategoryBlock key={c.category.id} view={c} />
          ))}
          {tree.orphans.length > 0 && <CategoryBlock view={{ category: { title: 'Прочее' } as CategoryView['category'], leaves: tree.orphans, average: 0, mastered: 0 }} />}
        </>
      )}
    </Page>
  )
}

function CategoryBlock({ view }: { view: CategoryView }) {
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{view.category.title}</h2>
        <span className="text-sm text-muted">
          освоено {view.mastered}/{view.leaves.length}
        </span>
      </div>
      <ProgressBar value={view.average} label={`Среднее мастерство: ${view.category.title}`} />
      <p className="mb-3 mt-1 text-xs text-muted">Среднее {Math.round(view.average)}/100, включая неизученные навыки</p>
      <ul className="space-y-2">
        {view.leaves.map(({ skill, progress }) => (
          <li key={skill.id}>
            <Link to={`/skills/${skill.id}`} className="block rounded-xl border border-line p-3 no-underline hover:border-gold">
              <div className="flex items-center gap-2">
                <span className="flex-1 font-medium">{skill.title}</span>
                {progress ? <Badge tone="gold">ур. {progress.masteryLevel}</Badge> : <Badge>не начат</Badge>}
              </div>
              <ProgressBar className="mt-2" value={progress?.masteryScore ?? 0} label={`Мастерство: ${skill.title}`} />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}
