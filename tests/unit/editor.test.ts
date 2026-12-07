/** Этап 5: редактор контента, медиа, разметка чтения, миграция v2→v3, резервная копия черновиков. */
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { buildPackArchive } from '@/content/archive'
import { autoLink, markupRefs, parseMarkup, stripMarkup } from '@/content/markup'
import { mimeMatches, safeMediaPath, sniffMime } from '@/content/media'
import { exerciseSchema } from '@/content/schema'
import { PolyglotDB, SCHEMA_V2, setDb } from '@/data/db'
import {
  createDraft,
  deleteItem,
  draftFromInstalled,
  exportDraftZip,
  getDraft,
  importZipAsDraft,
  publishDraft,
  putMediaFile,
  upsertItem,
  usagesOf,
  validateDraft,
} from '@/data/services/editorService'
import { exportBackup, previewBackup, restoreBackup } from '@/data/services/backupService'
import { commitImport, prepareImport } from '@/data/services/packService'
import { sha256Hex } from '@/shared/lib/hash'
import { installDemo, makeCtx, makeProfile } from '../helpers'

/** Минимальный корректный WAV (0,01 с тишины) — тестовый файл, не учебное аудио. */
function wav(): Uint8Array {
  const samples = 80
  const b = new Uint8Array(44 + samples * 2)
  const v = new DataView(b.buffer)
  const str = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, 8000, true)
  v.setUint32(28, 16000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, samples * 2, true)
  return b
}

const html = new TextEncoder().encode('<html><script>alert(1)</script></html>')

async function fillDraft(ctx: ReturnType<typeof makeCtx>['ctx'], draftId: string, level = 'N3') {
  await upsertItem(draftId, 'sources', { id: 'user.src.own', title: 'Свои материалы', license: 'original' }, { isNew: true }, ctx)
  await upsertItem(
    draftId,
    'skills',
    { id: 'user.skill.cat', languageId: 'ja', level, kind: 'category', category: 'Грамматика', title: 'Грамматика N3' },
    { isNew: true },
    ctx,
  )
  await upsertItem(
    draftId,
    'skills',
    { id: 'user.skill.youni', languageId: 'ja', level, kind: 'grammar', category: 'Грамматика', parentId: 'user.skill.cat', title: 'ように', prerequisiteIds: ['ja.n5.skill.desu'] },
    { isNew: true },
    ctx,
  )
  await upsertItem(
    draftId,
    'exercises',
    {
      id: 'user.ex.youni-1',
      type: 'single_choice',
      skillIds: ['user.skill.youni'],
      level,
      prompt: 'Выберите вариант',
      explanation: 'Пояснение.',
      dimensions: ['recognition'],
      payload: { context: '[[{学生|がくせい}|ja.n5.word.gakusei]]のように', options: [{ id: 'a', text: 'как' }, { id: 'b', text: 'чтобы' }] },
      answerSpec: { correctId: 'a' },
    },
    { isNew: true },
    ctx,
  )
  await upsertItem(
    draftId,
    'lessons',
    {
      id: 'user.lesson.youni',
      skillIds: ['user.skill.youni'],
      level,
      title: 'Урок ように',
      estimatedMinutes: 10,
      kind: 'grammar',
      sections: [
        { kind: 'goal', body: 'Цель' },
        { kind: 'practice', mode: 'independent', exerciseIds: ['user.ex.youni-1'] },
      ],
    },
    { isNew: true },
    ctx,
  )
  await upsertItem(draftId, 'topics', { id: 'user.topic.n3-1', level, order: 100, title: 'Глава N3', lessonIds: ['user.lesson.youni'] }, { isNew: true }, ctx)
}

describe('Разметка чтения', () => {
  it('ссылки на словарь с фуриганой разбираются и снимаются', () => {
    const t = '[[{学生|がくせい}|ja.n5.word.gakusei]]です。{私|わたし}'
    const tokens = parseMarkup(t)
    expect(tokens[0]).toEqual({ link: 'ja.n5.word.gakusei', parts: [{ base: '学生', rt: 'がくせい' }] })
    expect(stripMarkup(t)).toBe('学生です。私')
    expect(stripMarkup(t, 'reading')).toBe('がくせいです。わたし')
    expect(markupRefs(t)).toEqual(['ja.n5.word.gakusei'])
  })

  it('автоссылки: самое длинное совпадение, существующие ссылки не трогаются', () => {
    const words = [
      { id: 'w.gakusei', spelling: '学生' },
      { id: 'w.daigakusei', spelling: '大学生' },
      { id: 'w.ocha', spelling: 'おちゃ' },
      { id: 'w.o', spelling: 'お' },
    ]
    const r = autoLink('大学生は{学生|がくせい}とおちゃを[[飲む|w.nomu]]', words)
    expect(r.text).toBe('[[大学生|w.daigakusei]]は[[{学生|がくせい}|w.gakusei]]と[[おちゃ|w.ocha]]を[[飲む|w.nomu]]')
    expect(r.added).toBe(3)
  })
})

describe('Медиа по содержимому', () => {
  it('сигнатуры: WAV принят, HTML отклонён; путь безопасный', () => {
    expect(sniffMime(wav())).toBe('audio/wav')
    expect(sniffMime(html)).toBeNull()
    expect(mimeMatches('audio/mpeg', 'audio/wav')).toBe(false)
    expect(safeMediaPath('../../Диалог 1.mp3', 'audio/wav', new Set(['media/1.wav']))).toBe('media/1-2.wav')
  })
})

describe('Пустые обязательные тексты', () => {
  const base = { id: 'x.ex.e1', skillIds: ['x.s'], level: 'N5', explanation: 'Пояснение', dimensions: ['understanding'] }
  it('задание с пустой формулировкой или пробелами в варианте отклоняется', () => {
    const reading = {
      ...base,
      type: 'reading_comprehension',
      prompt: 'Прочитайте',
      payload: { passage: '本です。', question: 'Что это?', options: [{ id: 'a', text: 'книга' }, { id: 'b', text: ' ' }] },
      answerSpec: { correctId: 'a' },
    }
    expect(exerciseSchema.safeParse(reading).success).toBe(false)
    expect(exerciseSchema.safeParse({ ...reading, prompt: '' }).success).toBe(false)
    const ok = { ...reading, payload: { ...reading.payload, options: [{ id: 'a', text: 'книга' }, { id: 'b', text: 'ручка' }] } }
    expect(exerciseSchema.safeParse(ok).success).toBe(true)
    const noSkills = exerciseSchema.safeParse({ ...ok, skillIds: [], payload: { ...ok.payload, options: [ok.payload.options[0]] } })
    const messages = Object.fromEntries((noSkills.error?.issues ?? []).map((i) => [i.path.join('.'), i.message]))
    expect(messages).toMatchObject({ skillIds: 'Добавьте хотя бы один элемент', 'payload.options': 'Нужно не меньше 2' })
  })
  it('пропуск: пустой текст с одной стороны допустим, с обеих — нет', () => {
    const fill = { ...base, type: 'fill_blank', prompt: 'Вставьте', payload: { before: '本', after: '' }, answerSpec: { accepted: ['です'] } }
    expect(exerciseSchema.safeParse(fill).success).toBe(true)
    expect(exerciseSchema.safeParse({ ...fill, payload: { before: '', after: ' ' } }).success).toBe(false)
  })
})

describe('Редактор', () => {
  it('новый урок и уровень N3 публикуются без изменения кода; прогресс прежних пакетов цел', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    await makeProfile(ctx)
    const draft = await createDraft({ packId: 'user.n3', title: 'Мой N3', languageId: 'ja', levels: ['N3'] }, ctx)
    await fillDraft(ctx, draft.id)
    const res = await publishDraft(draft.id, ctx)
    expect(res.ok, JSON.stringify(res.report.issues.filter((i) => i.level === 'error'))).toBe(true)
    expect((await db.lessons.get('user.lesson.youni'))?.packId).toBe('user.n3')
    expect((await db.topics.get('user.topic.n3-1'))?.level).toBe('N3')
    expect((await db.languages.get('ja'))!.orderedLevels).toContain('N3')
    // Автоматически вычисленная зависимость от демо-пакета
    const installed = await db.packs.get('user.n3')
    expect(installed?.version).toBe('0.1.0')
    expect((await getDraft(draft.id, ctx))!.lastPublishedVersion).toBe('0.1.0')
    // Демо-пакет не тронут
    expect((await db.packs.get('ja.demo.n5'))?.version).toBe('0.3.0')

    // Повторная публикация повышает версию автоматически
    const again = await publishDraft(draft.id, ctx)
    expect(again.ok).toBe(true)
    expect(again.version).toBe('0.1.1')

    // Неудачная публикация не меняет версию черновика
    const skill = (await getDraft(draft.id, ctx))!.items.skills[0]!
    await upsertItem(draft.id, 'skills', { ...skill, prerequisiteIds: ['user.skill.nope'] }, { isNew: false }, ctx)
    const failed = await publishDraft(draft.id, ctx)
    expect(failed.ok).toBe(false)
    expect((await getDraft(draft.id, ctx))!.manifest.version).toBe('0.1.1')
    expect((await db.packs.get('user.n3'))?.version).toBe('0.1.1')
  })

  it('черновик с битой ссылкой и циклом не публикуется; база не меняется', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const draft = await createDraft({ packId: 'user.bad', title: 'Плохой', languageId: 'ja', levels: ['N5'] }, ctx)
    await fillDraft(ctx, draft.id, 'N5')
    const d = (await getDraft(draft.id, ctx))!
    const skills = d.items.skills.map((s) => (s.id === 'user.skill.cat' ? s : { ...s, prerequisiteIds: ['user.skill.loop'] }))
    skills.push({ id: 'user.skill.loop', languageId: 'ja', level: 'N5', kind: 'grammar', category: 'Г', title: 'Цикл', prerequisiteIds: ['user.skill.youni'] })
    await upsertItem(draft.id, 'skills', skills.find((s) => s.id === 'user.skill.youni')!, { isNew: false }, ctx)
    await upsertItem(draft.id, 'skills', skills.find((s) => s.id === 'user.skill.loop')!, { isNew: true }, ctx)
    await upsertItem(draft.id, 'topics', { id: 'user.topic.broken', level: 'N5', order: 1, title: 'Битая', lessonIds: ['user.lesson.nope'] }, { isNew: true }, ctx)
    const lessonsBefore = await db.lessons.count()

    const { report } = await validateDraft((await getDraft(draft.id, ctx))!, ctx)
    const codes = report.issues.filter((i) => i.level === 'error').map((i) => i.code)
    expect(codes).toContain('cycle')
    expect(codes).toContain('broken-ref')
    const res = await publishDraft(draft.id, ctx)
    expect(res.ok).toBe(false)
    expect(await db.packs.get('user.bad')).toBeUndefined()
    expect(await db.lessons.count()).toBe(lessonsBefore)
  })

  it('ID чужого пакета занять нельзя — ни в редакторе, ни внешним пакетом', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const draft = await createDraft({ packId: 'user.x', title: 'X', languageId: 'ja', levels: ['N5'] }, ctx)
    await expect(upsertItem(draft.id, 'words', { id: 'ja.n5.word.gakusei' }, { isNew: true }, ctx)).rejects.toThrow(/ja\.demo\.n5/)

    const titleBefore = (await db.words.get('ja.n5.word.gakusei'))!.senses
    const zip = await buildPackArchive(
      { schemaVersion: 1, id: 'evil.pack', languageId: 'ja', version: '1.0.0', title: 'Evil', levels: ['N5'], requires: [], licenses: [{ id: 'x', notice: 'x' }] },
      { 'words.json': [{ id: 'ja.n5.word.gakusei', languageId: 'ja', level: 'N5', spelling: '学生', reading: 'がくせい', senses: [{ ru: 'подмена' }], pos: ['сущ.'] }] },
    )
    const prep = await prepareImport(zip, ctx)
    expect(prep.ok).toBe(false)
    expect(prep.report.issues.map((i) => i.code)).toContain('id-conflict')
    expect((await commitImport(prep, ctx)).ok).toBe(false)
    expect((await db.words.get('ja.n5.word.gakusei'))!.senses).toEqual(titleBefore)
  })

  it('медиа: HTML под видом аудио отклоняется; WAV публикуется и доступен офлайн', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const draft = await createDraft({ packId: 'user.audio', title: 'Аудио', languageId: 'ja', levels: ['N5'] }, ctx)
    await upsertItem(draft.id, 'sources', { id: 'user.src.rec', title: 'Моя запись', license: 'CC0' }, { isNew: true }, ctx)
    const meta = { id: 'user.media.dialog', sourceId: 'user.src.rec', license: 'CC0', synthetic: false }
    await expect(putMediaFile(draft.id, meta, { name: 'dialog.mp3', bytes: html }, ctx)).rejects.toThrow(/формат/)
    await putMediaFile(draft.id, meta, { name: 'Диалог 1.mp3', bytes: wav() }, ctx)
    const d = (await getDraft(draft.id, ctx))!
    expect(d.items.media[0]).toMatchObject({ id: 'user.media.dialog', mime: 'audio/wav', path: 'media/1.wav' })

    await upsertItem(
      draft.id,
      'skills',
      { id: 'user.skill.listen', languageId: 'ja', level: 'N5', kind: 'listening', category: 'Аудирование', title: 'Диалоги' },
      { isNew: true },
      ctx,
    )
    await upsertItem(
      draft.id,
      'exercises',
      {
        id: 'user.ex.listen-1',
        type: 'listening_comprehension',
        skillIds: ['user.skill.listen'],
        level: 'N5',
        prompt: 'Послушайте',
        explanation: 'Пояснение',
        dimensions: ['understanding'],
        payload: { mediaId: 'user.media.dialog', transcript: 'こんにちは', question: 'Что сказали?', options: [{ id: 'a', text: 'Привет' }, { id: 'b', text: 'Пока' }] },
        answerSpec: { correctId: 'a' },
      },
      { isNew: true },
      ctx,
    )
    expect(usagesOf((await getDraft(draft.id, ctx))!, 'user.media.dialog')).toEqual([{ collection: 'exercises', id: 'user.ex.listen-1' }])
    const res = await publishDraft(draft.id, ctx)
    expect(res.ok, JSON.stringify(res.report.issues.filter((i) => i.level === 'error'))).toBe(true)
    const m = await db.media.get('user.media.dialog')
    // fake-indexeddb не сохраняет Blob, поэтому проверяем запись, а не байты
    expect(m?.bytes).toBe(wav().byteLength)
    expect(m?.sha256).toBe(await sha256Hex(wav()))

    // Удаление медиа из черновика удаляет и файл черновика
    await deleteItem(draft.id, 'media', 'user.media.dialog', ctx)
    expect(await db.editorMedia.count()).toBe(0)
  })

  it('медиа в пакете с подменённым типом отклоняется при импорте', async () => {
    const { ctx } = makeCtx()
    const bytes = html
    const zip = await buildPackArchive(
      {
        schemaVersion: 1,
        id: 'user.fake',
        languageId: 'ja',
        version: '1.0.0',
        title: 'Fake',
        levels: ['N5'],
        language: { id: 'ja', locale: 'ja-JP', title: 'Японский', levelScheme: 'JLPT', orderedLevels: ['N5'] },
        requires: [],
        licenses: [{ id: 'x', notice: 'x' }],
      },
      {
        'sources.json': [{ id: 'user.src', title: 's', license: 'CC0' }],
        'media.json': [{ id: 'user.m', path: 'media/a.mp3', mime: 'audio/mpeg', bytes: bytes.byteLength, sha256: await sha256Hex(bytes), sourceId: 'user.src', license: 'CC0' }],
      },
      new Map([['media/a.mp3', bytes]]),
    )
    const prep = await prepareImport(zip, ctx)
    expect(prep.ok).toBe(false)
    expect(prep.report.issues.map((i) => i.code)).toContain('media-type')
  })

  it('экспорт ZIP → импорт в редактор: те же элементы и медиа', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const draft = await createDraft({ packId: 'user.rt', title: 'RT', languageId: 'ja', levels: ['N3'] }, ctx)
    await fillDraft(ctx, draft.id)
    await putMediaFile(draft.id, { id: 'user.media.a', sourceId: 'user.src.own', license: 'original', synthetic: true }, { name: 'a.wav', bytes: wav() }, ctx)
    const { bytes } = await exportDraftZip((await getDraft(draft.id, ctx))!, ctx)
    // Тот же пакет уже в редакторе — второй черновик не создаётся
    expect((await importZipAsDraft(bytes, ctx)).draft).toBeNull()
    await db.editorDrafts.clear()
    await db.editorMedia.clear()
    const imported = await importZipAsDraft(bytes, ctx)
    expect(imported.draft).not.toBeNull()
    const src = (await exportDraftZip(imported.draft!, ctx)).bytes
    const a = await prepareImport(bytes, ctx)
    const b = await prepareImport(src, ctx)
    // Байты JSON могут отличаться порядком ключей (значения по умолчанию), содержимое — нет
    const norm = (p: typeof a) => ({ ...p.data!, manifest: { ...p.data!.manifest, files: [] } })
    expect(norm(b)).toEqual(norm(a))
    expect(await db.editorMedia.count()).toBe(1)
  })

  it('установленный пакет открывается как черновик и обновляется с сохранением прогресса', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    await db.notes.add({ id: 'n1', profileId: profile.id, targetId: 'ja.n5.word.gakusei', text: 'моя заметка', updatedAt: '2026-03-01T00:00:00Z' })
    const draft = await draftFromInstalled('ja.demo.n5', ctx)
    expect(draft.items.exercises.length).toBe(await db.exercises.where('packId').equals('ja.demo.n5').count())
    expect(draft.items.words[0]).not.toHaveProperty('searchKeys')
    const w = draft.items.words.find((x) => x.id === 'ja.n5.word.gakusei')!
    await upsertItem(draft.id, 'words', { ...w, senses: [{ ru: 'студент (вуз)' }] }, { isNew: false }, ctx)
    const res = await publishDraft(draft.id, ctx)
    expect(res.ok, JSON.stringify(res.report.issues.filter((i) => i.level === 'error'))).toBe(true)
    expect(res.version).toBe('0.3.1')
    expect((await db.words.get('ja.n5.word.gakusei'))!.senses[0]!.ru).toBe('студент (вуз)')
    expect(await db.notes.get('n1')).toBeDefined()
  })

  it('резервная копия включает черновики и их медиа', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    await makeProfile(ctx)
    const draft = await createDraft({ packId: 'user.bk', title: 'BK', languageId: 'ja', levels: ['N5'] }, ctx)
    await upsertItem(draft.id, 'sources', { id: 'user.src.bk', title: 's', license: 'CC0' }, { isNew: true }, ctx)
    await putMediaFile(draft.id, { id: 'user.media.bk', sourceId: 'user.src.bk', license: 'CC0', synthetic: false }, { name: 'x.wav', bytes: wav() }, ctx)
    const { bytes } = await exportBackup('test', ctx)
    await db.editorDrafts.clear()
    await db.editorMedia.clear()
    const preview = await previewBackup(bytes, ctx)
    expect(preview.ok).toBe(true)
    expect((await restoreBackup(preview, ctx)).ok).toBe(true)
    expect((await getDraft(draft.id, ctx))?.items.media).toHaveLength(1)
    expect(Array.from((await db.editorMedia.toArray())[0]!.bytes)).toEqual(Array.from(wav()))
  })

  it('ссылка в тексте на несуществующее слово — ошибка проверки', async () => {
    const { ctx } = makeCtx()
    await installDemo(ctx)
    const draft = await createDraft({ packId: 'user.link', title: 'L', languageId: 'ja', levels: ['N5'] }, ctx)
    await fillDraft(ctx, draft.id, 'N5')
    const d = (await getDraft(draft.id, ctx))!
    const ex = d.items.exercises[0]!
    await upsertItem(
      draft.id,
      'exercises',
      { ...ex, payload: { ...(ex.payload as object), context: '[[猫|user.word.neko]]' } },
      { isNew: false },
      ctx,
    )
    const { report } = await validateDraft((await getDraft(draft.id, ctx))!, ctx)
    expect(report.issues.some((i) => i.code === 'broken-ref' && i.message.includes('user.word.neko'))).toBe(true)
  })
})

describe('Миграция БД v2 → v3', () => {
  it('данные v2 сохраняются, появляются таблицы редактора', async () => {
    const name = `migr3-${Date.now()}`
    const v2 = new Dexie(name)
    v2.version(2).stores(SCHEMA_V2)
    await v2.open()
    await v2.table('quests').put({ id: 'q1', profileId: 'p', periodKey: '2026-01-01' })
    v2.close()
    const db = new PolyglotDB(name)
    setDb(db)
    await db.open()
    expect(db.verno).toBe(3)
    expect(await db.quests.get('q1')).toBeDefined()
    expect(await db.editorDrafts.count()).toBe(0)
    db.close()
  })
})
