import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useSession } from './sessionStore'
import { applyPendingUpdate } from '@/platform/pwa'
import { Button } from '@/shared/ui/kit'
import { WordPeekSheet } from '@/shared/ui/WordPeekSheet'
import { useWordPeek } from '@/shared/ui/wordPeekStore'

const NAV = [
  { to: '/', label: 'Сегодня', icon: '今' },
  { to: '/skills', label: 'Навыки', icon: '技' },
  { to: '/cards', label: 'Карточки', icon: '札' },
  { to: '/library', label: 'Библиотека', icon: '書' },
  { to: '/profile', label: 'Профиль', icon: '我' },
]

function UpdateBanner() {
  const updateReady = useSession((s) => s.updateReady)
  const busy = useSession((s) => s.activityDepth > 0)
  if (!updateReady || busy) return null
  return (
    <div role="status" className="mx-auto mt-2 flex max-w-2xl items-center gap-3 rounded-xl border border-gold/50 bg-gold-soft px-4 py-2">
      <span className="flex-1 text-sm">Доступна новая версия приложения. Прогресс сохранён.</span>
      <Button variant="primary" onClick={() => void applyPendingUpdate()}>
        Обновить
      </Button>
    </div>
  )
}

function OfflineBadge() {
  const online = useSession((s) => s.online)
  if (online) return null
  return (
    <div role="status" className="fixed right-3 top-[calc(env(safe-area-inset-top)+0.5rem)] z-40 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted shadow">
      офлайн — всё работает локально
    </div>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  // В уроке и повторении нижняя навигация скрыта, чтобы не отвлекать.
  const focusMode = /^\/(lesson|practice|cards\/review|exam\/)/.test(pathname)
  // Панель словаря закрывается при переходе на другой экран
  useEffect(() => useWordPeek.getState().close(), [pathname])
  return (
    <div className="safe-top min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">
        К содержимому
      </a>
      <OfflineBadge />
      <UpdateBanner />
      <div id="main">
        <Outlet />
      </div>
      <WordPeekSheet />
      {!focusMode && (
        <nav aria-label="Основная навигация" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur">
          <ul className="mx-auto flex max-w-2xl">
            {NAV.map((n) => (
              <li key={n.to} className="flex-1">
                <NavLink
                  to={n.to}
                  end={n.to === '/'}
                  className={({ isActive }) =>
                    `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs no-underline ${isActive ? 'text-gold' : 'text-muted hover:text-ink'}`
                  }
                >
                  <span aria-hidden="true" lang="ja" className="ja text-lg leading-none">
                    {n.icon}
                  </span>
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  )
}
