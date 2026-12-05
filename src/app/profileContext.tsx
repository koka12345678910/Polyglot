import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { describeStorageError } from '@/data/ctx'
import { ensureProfile } from '@/data/services/profileService'
import type { Profile } from '@/data/types'
import { ErrorBox, Loading } from '@/shared/ui/kit'

const ProfileCtx = createContext<Profile | null>(null)

export function useProfile(): Profile {
  const p = useContext(ProfileCtx)
  if (!p) throw new Error('useProfile вне ProfileProvider')
  return p
}

export function useFurigana(): boolean {
  const p = useContext(ProfileCtx)
  return p ? p.furigana !== 'never' : true
}

function applyAppearance(p: Profile) {
  const root = document.documentElement
  const dark = p.theme === 'dark' || (p.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  root.classList.toggle('dark', !!dark)
  root.style.setProperty('--font-scale', String(p.fontScale))
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#16171b' : '#f6f3ec')
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profileId, setProfileId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ensureProfile()
      .then((p) => setProfileId(p.id))
      .catch((e) => setError(describeStorageError(e)))
  }, [])

  const profile = useLiveQuery(() => (profileId ? getDb().profiles.get(profileId) : undefined), [profileId])

  useEffect(() => {
    if (!profile) return
    applyAppearance(profile)
    if (profile.theme !== 'system') return
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const onChange = () => applyAppearance(profile)
    mq?.addEventListener('change', onChange)
    return () => mq?.removeEventListener('change', onChange)
  }, [profile])

  if (error)
    return (
      <div className="p-4">
        <ErrorBox>
          Не удалось открыть локальное хранилище. {error} В режиме «Частный доступ» Safari хранилище может быть недоступно.
        </ErrorBox>
      </div>
    )
  if (!profile) return <Loading label="Открываем хранилище…" />
  return <ProfileCtx.Provider value={profile}>{children}</ProfileCtx.Provider>
}
