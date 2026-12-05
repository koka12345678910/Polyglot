import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { checkEntryPath, readPackArchive } from '@/content/archive'
import { parsePackFiles, validatePack } from '@/content/validate'
import { listPackDirs, readSourcePack, validateSource } from '../../scripts/content-lib'
import { demoPackZip } from '../helpers'

describe('Пакеты content-src', () => {
  it.each(listPackDirs())('%s проходит валидацию', (dir) => {
    const { report } = validateSource(readSourcePack(dir))
    expect(report.issues.filter((i) => i.level === 'error')).toEqual([])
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
