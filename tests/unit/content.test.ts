import { beforeAll, describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { checkEntryPath, readPackArchive } from '@/content/archive'
import { parsePackFiles, validatePack } from '@/content/validate'
import { listPackDirs, readSourcePack, validateSource } from '../../scripts/content-lib'
import { grade, type UserAnswer } from '@/domain/learning/grading'
import type { Exercise } from '@/content/schema'
import { demoPackZip, sourcePackZip } from '../helpers'

describe('Пакеты content-src', () => {
  it.each(listPackDirs())('%s проходит валидацию', (dir) => {
    const { report } = validateSource(readSourcePack(dir))
    expect(report.issues.filter((i) => i.level === 'error')).toEqual([])
  })
})

describe('Самосогласованность заданий курса', () => {
  const exercises: Exercise[] = []
  beforeAll(async () => {
    for (const dir of listPackDirs()) {
      const parsed = parsePackFiles(await readPackArchive(await sourcePackZip(dir)))
      exercises.push(...(parsed.data?.exercises ?? []))
    }
  })

  const reference = (ex: Exercise): UserAnswer => {
    switch (ex.type) {
      case 'single_choice':
      case 'kanji_recognition':
      case 'reading_comprehension':
      case 'listening_comprehension':
        return { kind: 'choice', id: ex.answerSpec.correctId }
      case 'particle_contrast':
        return { kind: 'choice', id: ex.answerSpec.correctIds[0]! }
      case 'multiple_choice':
        return { kind: 'multi', ids: ex.answerSpec.correctIds }
      case 'reorder':
        return { kind: 'order', ids: ex.answerSpec.orders[0]! }
      case 'matching':
        return { kind: 'pairs', pairs: ex.answerSpec.pairs }
      case 'speaking_self':
        return { kind: 'self', rating: 'good' }
      default:
        return { kind: 'text', value: ex.answerSpec.accepted[0]! }
    }
  }

  it('эталонный ответ каждого задания засчитывается, ссылки ответа указывают на существующие варианты', () => {
    expect(exercises.length).toBeGreaterThan(100)
    const broken: string[] = []
    for (const ex of exercises) {
      const r = grade(ex, reference(ex))
      if (r.outcome === 'incorrect') broken.push(ex.id)
      const optionIds = 'options' in ex.payload ? new Set(ex.payload.options.map((o) => o.id)) : null
      const ids = 'correctId' in ex.answerSpec ? [ex.answerSpec.correctId] : 'correctIds' in ex.answerSpec ? ex.answerSpec.correctIds : []
      if (optionIds && ids.some((id) => !optionIds.has(id))) broken.push(`${ex.id}: вариант ответа`)
      if (ex.type === 'matching') {
        const left = new Set(ex.payload.left.map((t) => t.id))
        const right = new Set(ex.payload.right.map((t) => t.id))
        if (ex.answerSpec.pairs.some(([a, b]) => !left.has(a) || !right.has(b)) || ex.answerSpec.pairs.length !== ex.payload.left.length) broken.push(`${ex.id}: пары`)
      }
      if (ex.type === 'reorder' && ex.answerSpec.orders.some((o) => o.length !== ex.payload.tokens.length)) broken.push(`${ex.id}: порядок`)
    }
    expect(broken).toEqual([])
  })

  it('набор латиницей принимается для заданий на кану (включая долготу и っ)', () => {
    const byId = new Map(exercises.map((e) => [e.id, e]))
    const cases: [string, string[]][] = [
      ['ja.n5.ex.hira2-type-hon', ['hon', 'honn']],
      ['ja.n5.ex.hira4-type-gakkou', ['gakkou']],
      ['ja.n5.ex.hira3-type-ocha', ['ocha']],
      ['ja.n5.ex.kata3-type-koohii', ['koohii', 'ko-hi-', 'コーヒー']],
      ['ja.n5.ex.kata3-type-teeburu', ['teeburu', 'te-buru']],
      ['ja.n5.ex.kata3-type-beddo', ['beddo']],
      ['ja.n5.ex.reading-roshiajin', ['roshiajin', 'ロシアじん']],
    ]
    for (const [id, inputs] of cases) {
      const ex = byId.get(id)
      expect(ex, id).toBeDefined()
      for (const value of inputs) expect(grade(ex!, { kind: 'text', value }).outcome, `${id} ← ${value}`).toBe('correct')
    }
    // Долгота и っ остаются смыслоразличительными
    expect(grade(byId.get('ja.n5.ex.hira4-type-gakkou')!, { kind: 'text', value: 'gakou' }).outcome).toBe('incorrect')
    expect(grade(byId.get('ja.n5.ex.hira4-type-okaasan')!, { kind: 'text', value: 'okasan' }).outcome).toBe('incorrect')
  })
})

describe('Валидатор', () => {
  const load = async (mutate: Parameters<typeof demoPackZip>[0]) => {
    const raw = await readPackArchive(await demoPackZip(mutate))
    const parsed = parsePackFiles(raw)
    return parsed.data ? validatePack(parsed.data, { mediaPaths: new Set(raw.media.keys()) }) : { ok: false, issues: parsed.issues, stats: {} }
  }

  it('T09: цикл зависимостей → ошибка', async () => {
    const r = await load((files) => {
      const skills = files['skills.json'] as { id: string; prerequisiteIds?: string[] }[]
      skills.find((s) => s.id === 'ja.n5.skill.desu')!.prerequisiteIds = ['ja.n5.skill.particle-o-object']
    })
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.code === 'cycle')).toBe(true)
  })

  it('T09: битая ссылка → ошибка', async () => {
    const r = await load((files) => {
      const lessons = files['lessons.json'] as { sections: { kind: string; exerciseIds?: string[] }[] }[]
      lessons[0]!.sections.find((s) => s.kind === 'practice')!.exerciseIds!.push('ja.n5.ex.does-not-exist')
    })
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.code === 'broken-ref')).toBe(true)
  })

  it('answerSpec не соответствует вариантам → ошибка', async () => {
    const r = await load((files) => {
      const ex = (files['exercises.json'] as { id: string; answerSpec: { correctId?: string } }[]).find((e) => e.id === 'ja.n5.ex.desu-choice-1')!
      ex.answerSpec.correctId = 'zzz'
    })
    expect(r.issues.some((i) => i.code === 'answer-spec')).toBe(true)
  })

  it('дубликат ID → ошибка', async () => {
    const r = await load((files) => {
      const words = files['words.json'] as { id: string }[]
      words.push({ ...words[0]! })
    })
    expect(r.issues.some((i) => i.code === 'duplicate-id')).toBe(true)
  })

  it('пустая глава → ошибка', async () => {
    const r = await load((files) => {
      ;(files['topics.json'] as { lessonIds: string[] }[])[0]!.lessonIds = []
    })
    expect(r.issues.some((i) => i.code === 'empty-topic')).toBe(true)
  })
})

describe('T17: безопасность архива', () => {
  it.each([
    ['../evil.json', 'path traversal'],
    ['/abs.json', 'абсолютный'],
    ['script.js', 'недопустимый'],
    ['index.html', 'недопустимый'],
    ['media/../../x.mp3', 'path traversal'],
    ['media/sub/a.mp3', 'недопустимый'],
    ['C:/x.json', 'абсолютный'],
  ])('%s отклоняется', (path, reason) => {
    expect(checkEntryPath(path)).toContain(reason)
  })

  it('архив со скриптом отклоняется целиком', async () => {
    const zip = zipSync({ 'manifest.json': strToU8('{}'), 'payload.js': strToU8('alert(1)') })
    const r = await readPackArchive(zip)
    expect(r.issues.some((i) => i.code === 'unsafe-path')).toBe(true)
  })

  it('не ZIP → понятная ошибка', async () => {
    const r = await readPackArchive(strToU8('not a zip at all'))
    expect(r.issues[0]?.code).toBe('bad-zip')
  })

  it('изменённый файл после сборки → ошибка контрольной суммы', async () => {
    const good = await demoPackZip()
    const { unzipSync } = await import('fflate')
    const entries = unzipSync(good)
    entries['words.json'] = strToU8('[]')
    const r = await readPackArchive(zipSync(entries))
    expect(r.issues.some((i) => i.code === 'checksum')).toBe(true)
  })
})
