import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { Notice } from '@/shared/ui/kit'
import { adaptationFor } from './useExerciseFlow'
import type { Suggestion } from '@/domain/learning/adaptation'

/** После ответа: при 3 ошибках из 5 — предложить объяснение; 4 из 5 верно — сложнее. Всегда можно пропустить. */
export function AdaptationNotice({ profileId, skillIds, trigger }: { profileId: string; skillIds: string[]; trigger: number }) {
  const [items, setItems] = useState<{ skillId: string; suggestion: Suggestion }[]>([])
  useEffect(() => {
    let alive = true
    void adaptationFor(profileId, skillIds).then((r) => alive && setItems(r))
    return () => {
      alive = false
    }
  }, [profileId, skillIds, trigger])
  const skills = useLiveQuery(() => getDb().skills.bulkGet(items.map((i) => i.skillId)), [items])
  if (!items.length || !skills) return null
  return (
    <div className="space-y-2">
      {items.map((it, i) => {
        const skill = skills[i]
        if (!skill) return null
        return it.suggestion === 'easier' ? (
          <Notice key={it.skillId} tone="warn">
            <p className="font-semibold">«{skill.title}» пока даётся трудно — это нормально.</p>
            <p className="text-sm">
              Можно перечитать объяснение и пройти лёгкую практику:{' '}
              <Link className="text-gold underline" to={`/skills/${skill.id}`}>
                открыть навык
              </Link>
              {skill.prerequisiteIds.length > 0 && ' (там же — базовые навыки, на которые он опирается)'}. Или просто продолжайте — ошибка не блокирует урок.
            </p>
          </Notice>
        ) : (
          <Notice key={it.skillId} tone="ok">
            <p className="text-sm">
              «{skill.title}»: 4 из 5 последних ответов верны без подсказок. Попробуйте задания сложнее —{' '}
              <Link className="text-gold underline" to={`/practice/skill/${skill.id}?level=hard`}>
                практика повышенной сложности
              </Link>
              .
            </p>
          </Notice>
        )
      })}
    </div>
  )
}
