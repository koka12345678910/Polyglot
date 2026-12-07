/** Черновик + кандидаты для ссылок (элементы черновика и других установленных пакетов). */
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb } from '@/data/db'
import { EDITOR_COLLECTIONS } from '@/data/services/editorService'
import type { EditorCollection, EditorDraft } from '@/data/types'
import { COLLECTIONS } from './descriptors'
import type { Candidate } from './fields'

export interface EditorData {
  draft: EditorDraft
  candidates: Map<EditorCollection, Candidate[]>
  byId: Map<string, Candidate>
  levels: string[]
}

export function useEditorData(draftId: string): EditorData | null | undefined {
  return useLiveQuery(async () => {
    const db = getDb()
    const draft = await db.editorDrafts.get(draftId)
    if (!draft) return null
    const candidates = new Map<EditorCollection, Candidate[]>()
    for (const c of EDITOR_COLLECTIONS) {
      const own: Candidate[] = draft.items[c].map((it) => toCandidate(c, it, 'draft'))
      const installed = ((await db.table(c).toArray()) as Record<string, unknown>[])
        .filter((r) => r.packId !== draft.manifest.id && !r.retired)
        .map((r) => toCandidate(c, r, String(r.packId)))
      candidates.set(c, [...own, ...installed])
    }
    const byId = new Map<string, Candidate>()
    for (const list of candidates.values()) for (const c of list) if (!byId.has(c.id)) byId.set(c.id, c)
    const lang = await db.languages.get(draft.manifest.languageId)
    const levels = [...new Set([...draft.manifest.levels, ...(lang?.orderedLevels ?? draft.manifest.language?.orderedLevels ?? [])])]
    return { draft, candidates, byId, levels }
  }, [draftId])
}

function toCandidate(collection: EditorCollection, it: Record<string, unknown>, origin: string): Candidate {
  let label = String(it.id)
  try {
    label = COLLECTIONS[collection].label(it) || label
  } catch {
    // незаполненный элемент
  }
  return { id: String(it.id), label, collection, origin, spelling: collection === 'words' && typeof it.spelling === 'string' ? it.spelling : undefined }
}
