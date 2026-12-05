/**
 * Регистрация Service Worker. Новая версия не активируется сама:
 * пользователь подтверждает обновление, и только вне урока (T15).
 */
import { useSession } from '@/app/sessionStore'

let applyUpdate: (() => Promise<void>) | null = null

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  try {
    const { registerSW } = await import('virtual:pwa-register')
    const update = registerSW({
      immediate: true,
      onNeedRefresh() {
        useSession.getState().setUpdateReady(true)
      },
      onRegisteredSW(_url: string, reg: ServiceWorkerRegistration | undefined) {
        if (!reg) return
        // iOS в standalone редко сам проверяет sw.js: проверяем при возврате в приложение.
        // Новая версия только скачивается; применяется после подтверждения (onNeedRefresh).
        const check = () => {
          if (document.visibilityState === 'visible' && navigator.onLine) void reg.update().catch(() => undefined)
        }
        document.addEventListener('visibilitychange', check)
        check()
      },
      onRegisterError(e: unknown) {
        console.warn('SW registration failed', e)
      },
    })
    applyUpdate = () => update(true)
  } catch (e) {
    console.warn('PWA недоступна', e)
  }
}

/** Применить обновление. Вызывать только когда нет активного урока. */
export async function applyPendingUpdate(): Promise<boolean> {
  if (useSession.getState().activityDepth > 0) return false
  if (!applyUpdate) return false
  await applyUpdate()
  return true
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function watchOnline() {
  const set = useSession.getState().setOnline
  window.addEventListener('online', () => set(true))
  window.addEventListener('offline', () => set(false))
}
