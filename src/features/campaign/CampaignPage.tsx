/** Кампания: список глав. Можно открыть любую главу и вернуться к старой. */
import { useLiveQuery } from 'dexie-react-hooks'
import { listChapters } from '@/data/services/campaignService'
import { currentTopic } from '@/data/services/planService'
import { useProfile } from '@/app/profileContext'
import { Badge, Card, Empty, LinkButton, Loading, Page, ProgressBar } from '@/shared/ui/kit'

export default function CampaignPage() {
  const profile = useProfile()
  const data = useLiveQuery(async () => ({ chapters: await listChapters(profile), current: (await currentTopic(profile))?.id ?? null }), [profile])
  if (!data) return <Loading />
  return (
    <Page title="Кампания" back="/">
      {data.chapters.length === 0 && <Empty title="Глав пока нет">Главы появятся вместе с учебными пакетами.</Empty>}
      <ol className="space-y-3">
        {data.chapters.map((c) => (
          <li key={c.topic.id}>
            <Card className={c.topic.id === data.current ? 'border-gold/60' : ''}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{c.topic.title}</h2>
                <span className="flex gap-1">
                  {c.topic.id === data.current && <Badge tone="gold">текущая</Badge>}
                  {c.complete && <Badge tone="ok">пройдена</Badge>}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {c.topic.level} · уроков {c.lessonsDone}/{c.lessonsTotal}
                {c.hasBoss ? ` · испытание ${c.bossPassed ? 'сдано' : 'не сдано'}` : ''}
              </p>
              <ProgressBar className="mt-2" value={c.lessonsDone + (c.bossPassed ? 1 : 0)} max={c.lessonsTotal + (c.hasBoss ? 1 : 0) || 1} label={`Прогресс главы ${c.topic.title}`} />
              <LinkButton to={`/campaign/${c.topic.id}`} className="mt-2 w-full" variant={c.topic.id === data.current ? 'primary' : 'secondary'}>
                {c.complete ? 'Повторить главу' : 'Открыть главу'}
              </LinkButton>
            </Card>
          </li>
        ))}
      </ol>
    </Page>
  )
}
