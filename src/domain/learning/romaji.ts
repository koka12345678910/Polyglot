/**
 * Конвертер ромадзи → хирагана (хэпбёрн + ввод как в японской раскладке).
 * Нужен для упражнений на кану, если на устройстве нет японской клавиатуры.
 * Различия っ/つ, долгих гласных и дакутэна сохраняются: ввод должен быть точным.
 */
const TABLE: Record<string, string> = {
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  sa: 'さ', si: 'し', shi: 'し', su: 'す', se: 'せ', so: 'そ',
  ta: 'た', ti: 'ち', chi: 'ち', tu: 'つ', tsu: 'つ', te: 'て', to: 'と',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を', wi: 'うぃ', we: 'うぇ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  sha: 'しゃ', shu: 'しゅ', she: 'しぇ', sho: 'しょ', sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
  cha: 'ちゃ', chu: 'ちゅ', che: 'ちぇ', cho: 'ちょ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  ja: 'じゃ', ju: 'じゅ', je: 'じぇ', jo: 'じょ', zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ', la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ', lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ',
  xtu: 'っ', xtsu: 'っ', ltu: 'っ', ltsu: 'っ',
  "n'": 'ん', nn: 'ん',
  '-': 'ー',
}

const VOWELS = new Set(['a', 'i', 'u', 'e', 'o'])

export function romajiToHiragana(input: string): string {
  const s = input.toLowerCase()
  let out = ''
  let i = 0
  while (i < s.length) {
    const c = s[i] as string
    const next = s[i + 1]
    // Удвоенная согласная → っ (кроме n)
    if (next && c === next && /[bcdfghjklmpqrstvwxyz]/.test(c) && c !== 'n') {
      out += 'っ'
      i += 1
      continue
    }
    // "tch" → っち
    if (c === 't' && s.startsWith('tch', i)) {
      out += 'っ'
      i += 1
      continue
    }
    // "nn": перед гласной/y — первая n даёт ん, вторая начинает слог (konnichiha → こんにちは)
    if (c === 'n' && next === 'n') {
      const after = s[i + 2]
      out += 'ん'
      i += after !== undefined && (VOWELS.has(after) || after === 'y') ? 1 : 2
      continue
    }
    let matched = false
    for (const len of [4, 3, 2, 1]) {
      const chunk = s.slice(i, i + len)
      const kana = TABLE[chunk]
      if (kana !== undefined) {
        // 'n' + гласная/y обрабатывается как слог na/nya…; одиночная n — ниже
        out += kana
        i += len
        matched = true
        break
      }
    }
    if (matched) continue
    if (c === 'n') {
      // n перед согласной (кроме y) или в конце → ん
      if (next === undefined || (!VOWELS.has(next) && next !== 'y')) {
        out += 'ん'
        i += 1
        continue
      }
    }
    // Неизвестный символ оставляем как есть (кана, кандзи, пунктуация)
    out += input[i]
    i += 1
  }
  return out
}

export function hasLatin(s: string): boolean {
  return /[a-z]/i.test(s)
}

/** Катакана → хирагана (для сравнения чтений, где это явно разрешено). */
export function katakanaToHiragana(s: string): string {
  return s.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
}
