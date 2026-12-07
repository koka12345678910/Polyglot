/** Эфемерное состояние: какая словарная ссылка открыта в нижней панели. */
import { create } from 'zustand'

interface WordPeekState {
  id: string | null
  open(id: string): void
  close(): void
}

export const useWordPeek = create<WordPeekState>((set) => ({
  id: null,
  open: (id) => set({ id }),
  close: () => set({ id: null }),
}))
