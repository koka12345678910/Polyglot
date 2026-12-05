/**
 * Генерация иконок PWA без внешних зависимостей: PNG через zlib.
 * Мотив: золотой круг-«солнце» и арка на графитовом фоне.
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const BG = [0x16, 0x17, 0x1b]
const GOLD = [0xd4, 0xb4, 0x6a]
const GOLD_DARK = [0x8a, 0x6a, 0x1f]

function crc32(buf) {
  let c
  const table = []
  for (let n = 0; n < 256; n++) {
    c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  let crc = 0xffffffff
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x + 0.5, y + 0.5, size)
      const o = y * (size * 3 + 1) + 1 + x * 3
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))

/** scale — доля размера, занимаемая рисунком (для maskable меньше, safe zone). */
function design(scale) {
  return (x, y, size) => {
    const cx = size / 2
    const cy = size / 2
    const u = (x - cx) / (size * scale)
    const v = (y - cy) / (size * scale)
    const r = Math.hypot(u, v + 0.06)
    // Сглаживание краёв
    const aa = 1.2 / (size * scale)
    const sun = Math.min(1, Math.max(0, (0.27 - r) / aa + 0.5))
    let col = mix(BG, GOLD, sun)
    // Арка (тории-подобная перекладина) под солнцем
    const barTop = Math.abs(v - 0.3) < 0.035 && Math.abs(u) < 0.42
    const barLow = Math.abs(v - 0.39) < 0.025 && Math.abs(u) < 0.32
    const posts = (Math.abs(u - 0.24) < 0.035 || Math.abs(u + 0.24) < 0.035) && v > 0.3 && v < 0.62
    if (barTop || barLow || posts) col = GOLD_DARK.map((c, i) => Math.round(c * 0.4 + GOLD[i] * 0.6))
    return col
  }
}

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon-192.png', png(192, design(0.9)))
writeFileSync('public/icons/icon-512.png', png(512, design(0.9)))
writeFileSync('public/icons/icon-maskable-512.png', png(512, design(0.62)))
writeFileSync('public/icons/apple-touch-icon.png', png(180, design(0.8)))
writeFileSync(
  'public/icons/favicon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#16171b"/><circle cx="32" cy="28" r="15" fill="#d4b46a"/><rect x="12" y="44" width="40" height="4" rx="2" fill="#b8994f"/><rect x="20" y="44" width="4" height="14" fill="#b8994f"/><rect x="40" y="44" width="4" height="14" fill="#b8994f"/></svg>\n`,
)
console.log('Иконки созданы в public/icons/')
