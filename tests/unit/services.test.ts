/** Интеграционные сценарии матрицы ТЗ на IndexedDB (fake-indexeddb). */
import { describe, expect, it, vi } from 'vitest'
import type { Exercise } from '@/content/schema'
import { buildPackArchive } from '@/content/archive'
import { DAY_MS } from '@/domain/clock'
import { submitAttempt, startOrResumeLesson, saveLessonStep, completeLesson, progressKey } from '@/data/services/learningService'
import { addCardsForLesson, nextCard, reviewCard, undoLastReview, todayCounts } from '@/data/services/cardService'
import { commitImport, prepareImport } from '@/data/services/packService'
import { exportBackup, previewBackup, restoreBackup } from '@/data/services/backupService'
import { getOrCreateTodayPlan } from '@/data/services/planService'
import { totalXp } from '@/data/services/xpService'
import { USER_TABLES } from '@/data/db'
import { uuid } from '@/shared/lib/hash'
import { loadSkillTree } from '@/features/skills/skillData'
import { demoPackZip, installDemo, makeCtx, makeProfile, sourcePackZip } from '../helpers'

async function exercise(ctx: ReturnType<typeof makeCtx>['ctx'], id: string) {
  return (await ctx.db.exercises.get(id)) as Exercise
}

describe('Попытки, XP и mastery', () => {
  it('T03: дважды отправленный attempt ID → один результат и одна награда', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.desu-choice-1')
    const input = { attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: 's1', answer: { kind: 'choice' as const, id: 'a' }, hintsUsed: 0, durationMs: 1000 }
    const r1 = await submitAttempt(input, ctx)
    const r2 = await submitAttempt(input, ctx)
    expect(r1.duplicate).toBe(false)
    expect(r2.duplicate).toBe(true)
    expect(await db.attempts.count()).toBe(1)
    expect(await totalXp(db, profile.id)).toBe(10)
  })

  it('повтор того же задания в той же сессии не меняет mastery и не даёт XP', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.desu-understand-1')
    const send = () => submitAttempt({ attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: 's1', answer: { kind: 'choice', id: 'a' }, hintsUsed: 0, durationMs: 1 }, ctx)
    await send()
    const before = await db.skillProgress.get(progressKey(profile.id, 'ja.n5.skill.desu'))
    const r = await send()
    const after = await db.skillProgress.get(progressKey(profile.id, 'ja.n5.skill.desu'))
    expect(r.attempt.countedForMastery).toBe(false)
    expect(after).toEqual(before)
    expect(await totalXp(db, profile.id)).toBe(10)
  })

  it('T04: ошибка в частице обновляет только связанный навык; появляется запись в журнале ошибок', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.o-particle-1')
    const r = await submitAttempt({ attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: 's1', answer: { kind: 'choice', id: 'ga' }, hintsUsed: 0, durationMs: 1 }, ctx)
    expect(r.grade.outcome).toBe('incorrect')
    const progress = await db.skillProgress.where('profileId').equals(profile.id).toArray()
    expect(progress.map((p) => p.skillId)).toEqual(['ja.n5.skill.particle-o-object'])
    expect(progress[0]!.dimensions).toMatchObject({ recognition: 0, understanding: 0, production: null, retention: null })
    expect(await db.mistakes.where('status').equals('open').count()).toBe(1)
    expect(await totalXp(db, profile.id)).toBe(0)
  })

  it('журнал ошибок закрывается после двух верных проверок в разные дни', async () => {
    const { ctx, db, clock } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.o-particle-1')
    const send = (id: string, session: string) =>
      submitAttempt({ attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: session, answer: { kind: 'choice', id }, hintsUsed: 0, durationMs: 1 }, ctx)
    await send('ga', 's1')
    await send('o', 's2')
    expect((await db.mistakes.toArray())[0]!.status).toBe('open')
    clock.advance(DAY_MS)
    await send('o', 's3')
    expect((await db.mistakes.toArray())[0]!.status).toBe('closed')
  })

  it('T12: ошибка записи → исключение, без частичных данных и XP', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.desu-choice-1')
    const spy = vi.spyOn(db.skillProgress, 'put').mockRejectedValueOnce(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }))
    await expect(
      submitAttempt({ attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: 's1', answer: { kind: 'choice', id: 'a' }, hintsUsed: 0, durationMs: 1 }, ctx),
    ).rejects.toThrow(/Недостаточно места/)
    spy.mockRestore()
    expect(await db.attempts.count()).toBe(0)
    expect(await db.xpEvents.count()).toBe(0)
  })
})

describe('Урок', () => {
  it('T02: продолжение с сохранённого шага; повторное завершение не даёт XP дважды', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const p1 = await startOrResumeLesson(profile.id, 'ja.n5.lesson.intro', ctx)
    await saveLessonStep(profile.id, 'ja.n5.lesson.intro', 5, ctx)
    const p2 = await startOrResumeLesson(profile.id, 'ja.n5.lesson.intro', ctx)
    expect(p2.step).toBe(5)
    expect(p2.sessionId).toBe(p1.sessionId)
    const lesson = (await db.lessons.get('ja.n5.lesson.intro'))!
    expect((await completeLesson(profile, lesson, ctx)).xpAwarded).toBe(20)
    await startOrResumeLesson(profile.id, lesson.id, ctx)
    expect((await completeLesson(profile, lesson, ctx)).xpAwarded).toBe(0)
  })
})

describe('Карточки', () => {
  it('автокарточки дедуплицируются по sourceId+kind+deckId', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const lesson = (await db.lessons.get('ja.n5.lesson.intro'))!
    const first = await addCardsForLesson(profile, lesson.wordIds, lesson.kanjiIds, 'ja', ctx)
    const second = await addCardsForLesson(profile, lesson.wordIds, lesson.kanjiIds, 'ja', ctx)
    expect(first).toBeGreaterThan(10)
    expect(second).toBe(0)
  })

  it('T06: оценка и Undo восстанавливают состояние, историю и связанные показатели', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    await addCardsForLesson(profile, ['ja.n5.word.gakusei'], [], 'ja', ctx)
    const { card } = await nextCard(profile, null, {}, ctx)
    expect(card).not.toBeNull()
    const before = (await db.cards.get(card!.id))!
    const log = await reviewCard(profile, card!.id, 3, 's1', ctx)
    expect(await totalXp(db, profile.id)).toBe(card!.kind === 'meaning' ? 5 : 0)
    expect((await db.cards.get(card!.id))!.isNew).toBe(0)
    expect(await db.skillProgress.get(progressKey(profile.id, 'ja.n5.word.gakusei'))).toBeDefined()

    const undone = await undoLastReview(profile, ctx)
    expect(undone?.id).toBe(log.id)
    const restored = (await db.cards.get(card!.id))!
    expect(restored.fsrs).toEqual(before.fsrs)
    expect(restored.isNew).toBe(1)
    expect((await db.reviewLogs.get(log.id))!.undoneAt).not.toBeNull()
    expect(await db.reviewLogs.count()).toBe(1) // история не удалена
    expect(await totalXp(db, profile.id)).toBe(0)
    expect(await db.skillProgress.get(progressKey(profile.id, 'ja.n5.word.gakusei'))).toBeUndefined()
  })

  it('очередь: due раньше новых; Again возвращает карточку в ту же сессию', async () => {
    const { ctx, clock } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx, { dailyNewLimit: 1 })
    await addCardsForLesson(profile, ['ja.n5.word.mizu', 'ja.n5.word.pan'], [], 'ja', ctx)
    const first = (await nextCard(profile, null, {}, ctx)).card!
    await reviewCard(profile, first.id, 1, 's', ctx)
    // Лимит новых исчерпан → следующая — та же карточка из обучения
    const next = await nextCard(profile, null, {}, ctx)
    expect(next.card?.id).toBe(first.id)
    expect(next.aheadMs).not.toBeNull()
    clock.advance(2 * 60_000)
    const due = await nextCard(profile, null, {}, ctx)
    expect(due.card?.id).toBe(first.id)
    expect(due.aheadMs).toBeNull()
  })
})

describe('Пакеты', () => {
  it('T09: некорректный пакет отклоняется, прежние данные сохранены', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const wordsBefore = await db.words.count()
    const bad = await demoPackZip((files, manifest) => {
      manifest.version = '0.4.0'
      ;(files['skills.json'] as { id: string; prerequisiteIds?: string[] }[])[3]!.prerequisiteIds = ['ja.n5.skill.masu']
      ;(files['words.json'] as unknown[]).splice(0, 5)
    })
    const prep = await prepareImport(bad, ctx)
    expect(prep.ok).toBe(false)
    expect((await commitImport(prep, ctx)).ok).toBe(false)
    expect(await db.words.count()).toBe(wordsBefore)
    expect((await db.packs.get('ja.demo.n5'))!.version).toBe('0.3.0')
  })

  it('T10: обновление со стабильными ID сохраняет прогресс и заметки; удалённое → retired', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.desu-choice-1')
    await submitAttempt({ attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: 's1', answer: { kind: 'choice', id: 'a' }, hintsUsed: 0, durationMs: 1 }, ctx)
    await db.notes.add({ id: uuid(), profileId: profile.id, targetId: 'ja.n5.word.pan', text: 'моя заметка', updatedAt: new Date().toISOString() })
    await addCardsForLesson(profile, ['ja.n5.word.pan'], [], 'ja', ctx)
    const cardsBefore = await db.cards.count()

    const prep = await prepareImport(
      await demoPackZip((files, manifest) => {
        manifest.version = '0.4.0'
        const gone = 'ja.n5.word.gohan'
        files['words.json'] = (files['words.json'] as { id: string }[]).filter((w) => w.id !== gone)
        for (const key of ['lessons.json', 'topics.json']) {
          for (const item of files[key] as { wordIds: string[] }[]) item.wordIds = item.wordIds.filter((id) => id !== gone)
        }
        // Словарные ссылки на удалённое слово тоже убираются из текста
        files['exercises.json'] = JSON.parse(JSON.stringify(files['exercises.json']).split(`[[ごはん|${gone}]]`).join('ごはん'))
      }),
      ctx,
    )
    expect(prep.action).toBe('update')
    expect((await commitImport(prep, ctx)).ok).toBe(true)
    expect((await db.words.get('ja.n5.word.gohan'))!.retired).toBe(true)
    expect(await db.notes.count()).toBe(1)
    expect(await db.cards.count()).toBe(cardsBefore)
    expect(await db.skillProgress.count()).toBeGreaterThan(0)
    expect(await db.attempts.count()).toBe(1)
  })

  it('supersedes: курс N5 заменяет демо-пакет, сохраняя прогресс по общим ID', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.desu-choice-1')
    await submitAttempt({ attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: 's1', answer: { kind: 'choice', id: 'a' }, hintsUsed: 0, durationMs: 1 }, ctx)
    await db.notes.add({ id: uuid(), profileId: profile.id, targetId: 'ja.n5.word.pan', text: 'заметка', updatedAt: new Date().toISOString() })
    await addCardsForLesson(profile, ['ja.n5.word.pan'], [], 'ja', ctx)
    const progressBefore = await db.skillProgress.toArray()
    const cardsBefore = await db.cards.count()

    const prep = await prepareImport(await sourcePackZip('ja.core.n5'), ctx)
    expect(prep.ok).toBe(true)
    expect(prep.report.issues.some((i) => i.code === 'supersedes')).toBe(true)
    expect((await commitImport(prep, ctx)).ok).toBe(true)

    // Запись демо-пакета удалена, общие ID теперь принадлежат курсу и не retired
    expect(await db.packs.get('ja.demo.n5')).toBeUndefined()
    expect((await db.packs.get('ja.core.n5'))!.version).toBe('0.1.0')
    const lesson = (await db.lessons.get('ja.n5.lesson.intro'))!
    expect(lesson.retired).toBeFalsy()
    expect(lesson.packId).toBe('ja.core.n5')
    expect((await db.exercises.get('ja.n5.ex.desu-choice-1'))!.retired).toBeFalsy()
    // То, чего в курсе нет, помечено retired, а не удалено
    expect((await db.topics.get('ja.n5.topic.intro-food'))!.retired).toBe(true)
    expect((await db.exams.get('ja.n5.exam.boss-intro-food'))!.retired).toBe(true)
    // Пользовательские данные не тронуты
    expect(await db.skillProgress.toArray()).toEqual(progressBefore)
    expect(await db.attempts.count()).toBe(1)
    expect(await db.notes.count()).toBe(1)
    expect(await db.cards.count()).toBe(cardsBefore)

    // Повторная установка курса — обновление того же пакета, без новых предупреждений supersedes
    const again = await prepareImport(await sourcePackZip('ja.core.n5'), ctx)
    expect(again.report.issues.some((i) => i.code === 'supersedes')).toBe(false)
  })

  it('T13: тестовый уровень N3 и другой язык отображаются без хардкода', async () => {
    const { ctx } = makeCtx()
    const profile = await makeProfile(ctx, { activeLanguageId: 'ko' })
    const zip = await buildPackArchive(
      {
        schemaVersion: 1,
        id: 'ko.test.topik1',
        languageId: 'ko',
        version: '1.0.0',
        title: 'Корейский тест',
        levels: ['TOPIK1'],
        language: { id: 'ko', locale: 'ko-KR', title: 'Корейский', levelScheme: 'TOPIK', orderedLevels: ['TOPIK1', 'TOPIK2'] },
        requires: [],
        licenses: [{ id: 'original', notice: 'test' }],
      },
      {
        'sources.json': [{ id: 'ko.src.test', title: 't', license: 'original' }],
        'skills.json': [
          { id: 'ko.cat.grammar', languageId: 'ko', level: 'TOPIK1', kind: 'category', category: 'Грамматика', title: 'Грамматика' },
          { id: 'ko.skill.ida', languageId: 'ko', level: 'TOPIK1', kind: 'grammar', category: 'Грамматика', parentId: 'ko.cat.grammar', title: '이다', lessonIds: ['ko.lesson.1'] },
        ],
        'exercises.json': [
          {
            id: 'ko.ex.1',
            type: 'single_choice',
            skillIds: ['ko.skill.ida'],
            level: 'TOPIK1',
            prompt: '?',
            explanation: 'e',
            dimensions: ['recognition'],
            payload: { options: [{ id: 'a', text: '학생이에요' }, { id: 'b', text: '학생을' }] },
            answerSpec: { correctId: 'a' },
          },
        ],
        'lessons.json': [{ id: 'ko.lesson.1', skillIds: ['ko.skill.ida'], level: 'TOPIK1', title: 'Урок', estimatedMinutes: 5, kind: 'grammar', sections: [{ kind: 'practice', mode: 'guided', exerciseIds: ['ko.ex.1'] }] }],
        'topics.json': [{ id: 'ko.topic.1', level: 'TOPIK1', order: 1, title: 'Глава', lessonIds: ['ko.lesson.1'] }],
      },
    )
    const prep = await prepareImport(zip, ctx)
    expect(prep.report.issues.filter((i) => i.level === 'error')).toEqual([])
    expect((await commitImport(prep, ctx)).ok).toBe(true)
    const tree = await loadSkillTree(profile.id, 'ko')
    expect(tree.categories[0]!.leaves[0]!.skill.level).toBe('TOPIK1')
    const plan = await getOrCreateTodayPlan(profile, ctx)
    expect(plan.tasks.some((t) => t.kind === 'lesson' && t.lessonId === 'ko.lesson.1')).toBe(true)

    // N3 в японском: уровень из пакета, без изменения движка
    const { ctx: ctx2 } = makeCtx()
    await installDemo(ctx2, (files, manifest) => {
      manifest.levels = ['N5', 'N3']
      const skills = files['skills.json'] as { id: string; level: string }[]
      skills.find((s) => s.id === 'ja.n5.skill.masu')!.level = 'N3'
    })
    expect((await ctx2.db.skills.get('ja.n5.skill.masu'))!.level).toBe('N3')
  })
})

describe('Резервная копия', () => {
  it('T11: экспорт → очистка → восстановление; данные совпадают', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const ex = await exercise(ctx, 'ja.n5.ex.desu-choice-1')
    await submitAttempt({ attemptId: uuid(), profile, exercise: ex, lessonId: null, sessionId: 's1', answer: { kind: 'choice', id: 'a' }, hintsUsed: 0, durationMs: 1 }, ctx)
    await addCardsForLesson(profile, ['ja.n5.word.pan'], [], 'ja', ctx)
    const card = (await nextCard(profile, null, {}, ctx)).card!
    await reviewCard(profile, card.id, 3, 's1', ctx)

    const snapshot: Record<string, unknown[]> = {}
    for (const t of USER_TABLES) snapshot[t] = await db.table(t).toArray()
    const { bytes } = await exportBackup('test', ctx)

    for (const t of USER_TABLES) await db.table(t).clear()
    expect(await db.cards.count()).toBe(0)

    const preview = await previewBackup(bytes, ctx)
    expect(preview.ok).toBe(true)
    expect((await restoreBackup(preview, ctx)).ok).toBe(true)
    for (const t of USER_TABLES) expect(await db.table(t).toArray()).toEqual(snapshot[t])
  })

  it('повреждённая копия отклоняется', async () => {
    const { ctx } = makeCtx()
    const r = await previewBackup(new TextEncoder().encode('garbage'), ctx)
    expect(r.ok).toBe(false)
  })
})

describe('Время', () => {
  it('T07: пропуск недели — XP не снижается, глава доступна', async () => {
    const { ctx, db, clock } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const lesson = (await db.lessons.get('ja.n5.lesson.intro'))!
    await startOrResumeLesson(profile.id, lesson.id, ctx)
    await completeLesson(profile, lesson, ctx)
    const xp = await totalXp(db, profile.id)
    clock.advance(7 * DAY_MS)
    const plan = await getOrCreateTodayPlan(profile, ctx)
    expect(await totalXp(db, profile.id)).toBe(xp)
    expect(plan.topicId).toBe('ja.n5.topic.intro-food')
    expect(plan.tasks.some((t) => t.kind === 'lesson' && t.lessonId === 'ja.n5.lesson.food')).toBe(true)
  })

  it('T08: смена timezone около полуночи — нет двойной награды и потери истории', async () => {
    const { ctx, db, clock } = makeCtx('2026-03-01T20:30:00.000Z') // Москва: 23:30
    await installDemo(ctx)
    const profile = await makeProfile(ctx, { timezone: 'Europe/Moscow' })
    const lesson = (await db.lessons.get('ja.n5.lesson.intro'))!
    await startOrResumeLesson(profile.id, lesson.id, ctx)
    await completeLesson(profile, lesson, ctx)
    await addCardsForLesson(profile, ['ja.n5.word.pan'], [], 'ja', ctx)
    const card = (await nextCard(profile, null, {}, ctx)).card!
    await reviewCard(profile, card.id, 3, 's', ctx)
    const xpBefore = await totalXp(db, profile.id)
    const logsBefore = await db.reviewLogs.count()

    const tokyo = { ...profile, timezone: 'Asia/Tokyo' }
    await db.profiles.put(tokyo)
    clock.advance(60_000)
    await startOrResumeLesson(tokyo.id, lesson.id, ctx)
    expect((await completeLesson(tokyo, lesson, ctx)).xpAwarded).toBe(0)
    expect(await totalXp(db, profile.id)).toBe(xpBefore)
    expect(await db.reviewLogs.count()).toBe(logsBefore)
    const counts = await todayCounts(tokyo, null, ctx)
    expect(counts.newDoneToday).toBe(0) // в Токио уже другой день — лимит считается по новой дате
  })
})
