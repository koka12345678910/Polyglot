/** Эфемерное UI-состояние (Zustand). Долговечные данные здесь не дублируются. */
import { create } from 'zustand'

interface SessionState {
  /** Идёт урок/практика — обновление SW откладывается до сохранения. */
  activityDepth: number
  updateReady: boolean
  online: boolean
  beginActivity(): void
  endActivity(): void
  setUpdateReady(v: boolean): void
  setOnline(v: boolean): void
}

export const useSession = create<SessionState>((set) => ({
  activityDepth: 0,
  updateReady: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  beginActivity: () => set((s) => ({ activityDepth: s.activityDepth + 1 })),
  endActivity: () => set((s) => ({ activityDepth: Math.max(0, s.activityDepth - 1) })),
  setUpdateReady: (v) => set({ updateReady: v }),
  setOnline: (v) => set({ online: v }),
}))
