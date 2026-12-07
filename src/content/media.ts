/**
 * Проверка медиафайлов по содержимому (сигнатуре), а не по расширению или заявленному MIME.
 * Принимаются только аудио и растровые изображения из белого списка; SVG/HTML/скрипты отклоняются.
 */
import type { MediaEntry } from './schema'

export type MediaMime = MediaEntry['mime']

export const MAX_MEDIA_BYTES = 20 * 1024 * 1024

export const EXT_BY_MIME: Record<MediaMime, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len))

/** Определить тип по сигнатуре. null — формат не поддерживается. */
export function sniffMime(b: Uint8Array): MediaMime | null {
  if (b.length < 12) return null
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return 'audio/wav'
  if (ascii(b, 0, 4) === 'OggS') return 'audio/ogg'
  if (ascii(b, 4, 4) === 'ftyp') return 'audio/mp4'
  if (ascii(b, 0, 3) === 'ID3') return 'audio/mpeg'
  // ADTS AAC: 0xFFF, layer 00
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return 'audio/aac'
  // MPEG audio frame sync (layer III/II)
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x06) !== 0) return 'audio/mpeg'
  return null
}

/** Совместимость заявленного MIME с содержимым (m4a иногда заявляют как audio/aac и т.п.). */
export function mimeMatches(declared: MediaMime, sniffed: MediaMime | null): boolean {
  if (!sniffed) return false
  if (declared === sniffed) return true
  const audioMp4 = new Set<MediaMime>(['audio/mp4', 'audio/aac'])
  return audioMp4.has(declared) && audioMp4.has(sniffed)
}

/** Безопасное имя файла внутри media/. */
export function safeMediaPath(name: string, mime: MediaMime, taken: ReadonlySet<string>): string {
  const stem =
    name
      .replace(/\.[^.]*$/, '')
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'file'
  const ext = EXT_BY_MIME[mime]
  let path = `media/${stem}.${ext}`
  for (let i = 2; taken.has(path); i++) path = `media/${stem}-${i}.${ext}`
  return path
}

export function mediaKind(mime: string): 'audio' | 'image' {
  return mime.startsWith('image/') ? 'image' : 'audio'
}
