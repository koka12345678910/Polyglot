/** Persistent storage и оценка квоты. Сохранность не гарантируется — только запрашивается. */
export interface StorageInfo {
  supported: boolean
  persisted: boolean | null
  usage: number | null
  quota: number | null
}

export async function storageInfo(): Promise<StorageInfo> {
  const s = navigator.storage
  if (!s) return { supported: false, persisted: null, usage: null, quota: null }
  const persisted = s.persisted ? await s.persisted().catch(() => null) : null
  const est = s.estimate ? await s.estimate().catch(() => null) : null
  return { supported: true, persisted, usage: est?.usage ?? null, quota: est?.quota ?? null }
}

export async function requestPersistence(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null
  try {
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} Б`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} КБ`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} МБ`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} ГБ`
}

/** Скачать файл, созданный в приложении (резервная копия, экспорт). */
export function downloadBytes(bytes: Uint8Array | string, filename: string, mime: string) {
  const blob = new Blob([bytes as BlobPart], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function readFileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer())
}
