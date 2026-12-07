/** Этап 4: экзамены, готовность, квесты, кампания, граф навыков, миграция БД v1→v2. */
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import type { Exercise } from '@/content/schema'
import { computeReadiness, diagnosticPassedSkills, scoreExam, shouldStopSection, weakSkills, type ExamItemState } from '@/domain/exams/exam'
import { planDailyQuests } from '@/domain/rpg/quests'
import { chapterComplete, chapterStages, nextStage, type ChapterInput } from '@/domain/learning/campaign'
import { layoutDag } from '@/domain/mastery/layout'
import type { UserAnswer } from '@/domain/learning/grading'
import { DAY_MS } from '@/domain/clock'
import { PolyglotDB, SCHEMA_V1, setDb } from '@/data/db'
import { finishExam, readinessFor, startOrResumeExam, submitExamAnswer, diagnosticPassedSkillIds } from '@/data/services/examService'
import { refreshTodayQuests } from '@/data/services/questService'
import { awardChapterIfComplete, lessonUnlocks, loadChapter } from '@/data/services/campaignService'
import { completeLesson, startOrResumeLesson, submitAttempt } from '@/data/services/learningService'
import { totalXp } from '@/data/services/xpService'
import { uuid } from '@/shared/lib/hash'
import { installDemo, makeCtx, makeProfile } from '../helpers'

const BOSS = 'ja.n5.exam.boss-intro-food'
const DIAG = 'ja.n5.exam.diagnostic'
const TOPIC = 'ja.n5.topic.intro-food'

function correctAnswer(ex: Exercise): UserAnswer {
  const spec = ex.answerSpec as Record<string, unknown>
  if ('correctId' in spec) return { kind: 'choice', id: spec.correctId as string }
  if (ex.type === 'particle_contrast') return { kind: 'choice', id: (spec.correctIds as string[])[0]! }
  if ('correctIds' in spec) return { kind: 'multi', ids: spec.correctIds as string[] }
  if ('accepted' in spec) return { kind: 'text', value: (spec.accepted as string[])[0]! }
  if ('orders' in spec) return { kind: 'order', ids: (spec.orders as string[][])[0]! }
  if ('pairs' in spec) return { kind: 'pairs', pairs: spec.pairs as [string, string][] }
  return { kind: 'self', rating: 'good' }
}

function wrongAnswer(ex: Exercise): UserAnswer {
  const a = correctAnswer(ex)
  switch (a.kind) {
    case 'choice':
      return { kind: 'choice', id: '__wrong__' }
    case 'multi':
      return { kind: 'multi', ids: ['__wrong__'] }
    case 'text':
      return { kind: 'text', value: 'ぬぬぬ' }
    case 'order':
      return { kind: 'order', ids: [...a.ids].reverse().concat('__wrong__') }
    case 'pairs':
      return { kind: 'pairs', pairs: a.pairs.map(([l], i) => [l, a.pairs[(i + 1) % a.pairs.length]![1]] as [string, string]) }
    default:
      return a
  }
}

async function ex(ctx: ReturnType<typeof makeCtx>['ctx'], id: string) {
  return (await ctx.db.exercises.get(id)) as Exercise
}

const item = (sectionId: string, outcome: ExamItemState['outcome'], skillIds = ['s']): ExamItemState => ({ sectionId, exerciseId: `${sectionId}-${Math.random()}`, skillIds, outcome })

describe('Домен: экзамены и готовность', () => {
  it('scoreExam: неотвеченные — неверные, пропущенные не учитываются, порог', () => {
    const s = scoreExam([item('a', 'correct'), item('a', 'correct'), item('a', 'incorrect'), item('b', null), item('b', 'skipped'), item('b', 'correct')], 60)
    expect(s.sections.a).toEqual({ correct: 2, total: 3, percent: 66.7 })
    expect(s.sections.b).toEqual({ correct: 1, total: 2, percent: 50 })
    expect(s.percent).toBe(60)
    expect(s.passed).toBe(true)
  })

  it('ступенчатая диагностика: стоп после двух ошибок подряд', () => {
    expect(shouldStopSection(['incorrect', 'incorrect', null])).toBe(true)
    expect(shouldStopSection(['incorrect', 'correct', 'incorrect', null])).toBe(false)
  })

  it('навык засчитан диагностикой только при ≥2 заданиях и всех верных', () => {
    const items = [item('v', 'correct', ['x']), item('v', 'correct', ['x']), item('v', 'correct', ['y']), item('g', 'correct', ['z']), item('g', 'incorrect', ['z'])]
    expect(diagnosticPassedSkills(items)).toEqual(['x'])
    expect(weakSkills(items)).toEqual(['z'])
  })

  it('T16: без раздела аудирования готовность — «недостаточно данных»', () => {
    const now = new Date('2026-03-10T00:00:00Z')
    const sec = (percent: number) => ({ correct: 1, total: 1, percent })
    const noListening = { kind: 'diagnostic' as const, level: 'N5', finishedAt: '2026-03-09T00:00:00Z', sectionScores: { vocab: sec(90), grammar: sec(70), reading: sec(80) } }
    const r = computeReadiness('N5', [noListening], now)
    expect(r.complete).toBe(false)
    expect(r.indicator).toBeNull()
    expect(r.missing).toEqual(['listening'])

    const mock = { kind: 'mock' as const, level: 'N5', finishedAt: '2026-03-09T12:00:00Z', sectionScores: { listening: sec(60) } }
    const full = computeReadiness('N5', [noListening, mock], now)
    expect(full.complete).toBe(true)
    expect(full.indicator).toBe(60)

    // Устаревшие результаты и испытания глав не учитываются
    const old = computeReadiness('N5', [noListening, mock], new Date('2026-06-01T00:00:00Z'))
    expect(old.complete).toBe(false)
    const boss = { kind: 'boss' as const, level: 'N5', finishedAt: '2026-03-09T00:00:00Z', sectionScores: { listening: sec(100) } }
    expect(computeReadiness('N5', [noListening, boss], now).complete).toBe(false)
  })
})

describe('Домен: квесты, главы, граф', () => {
  it('квесты: цель не больше доступного, недостижимые не создаются', () => {
    expect(planDailyQuests('normal', { due: 3, newAllowed: 0, hasExercises: true })).toEqual([
      { templateId: 'daily-reviews', target: 3 },
      { templateId: 'daily-practice', target: 5 },
    ])
    expect(planDailyQuests('chill', { due: 0, newAllowed: 5, hasExercises: false })).toEqual([])
  })

  it('этапы главы и завершение', () => {
    const base: ChapterInput = {
      lessons: [
        { id: 'l1', kind: 'vocab' },
        { id: 'l2', kind: 'grammar' },
      ],
      completedLessonIds: new Set(['l1']),
      hasPracticeItems: true,
      practiceCorrect: 0,
      practiceTarget: 5,
      chapterCards: 0,
      chapterCardsDue: 0,
      chapterCardsReviewed: 0,
      bossExamId: 'b',
      bossPassed: false,
    }
    const st = chapterStages(base)
    expect(st.map((s) => s.status)).toEqual(['done', 'todo', 'todo', 'empty', 'empty', 'empty', 'todo'])
    expect(nextStage(st)?.id).toBe('grammar')
    expect(chapterComplete(base)).toBe(false)
    expect(chapterComplete({ ...base, completedLessonIds: new Set(['l1', 'l2']), bossPassed: true })).toBe(true)
  })

  it('layoutDag: prerequisites всегда в более левом слое', () => {
    const nodes = [
      { id: 'c', prerequisiteIds: ['a', 'b'] },
      { id: 'a', prerequisiteIds: [] },
      { id: 'b', prerequisiteIds: ['a'] },
      { id: 'd', prerequisiteIds: [] },
    ]
    const l = layoutDag(nodes)
    const layer = new Map(l.nodes.map((n) => [n.id, n.layer]))
    expect(l.layers).toBe(3)
    for (const e of l.edges) expect(layer.get(e.from)!).toBeLessThan(layer.get(e.to)!)
    expect(l.maxPerLayer).toBe(2)
    // Цикл не зацикливает раскладку
    expect(() => layoutDag([{ id: 'x', prerequisiteIds: ['y'] }, { id: 'y', prerequisiteIds: ['x'] }])).not.toThrow()
  })
})

describe('Сервис экзаменов', () => {
  it('испытание: повторная отправка не дублирует попытку; 250 XP один раз за первое прохождение', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const run = async () => {
      let r = await startOrResumeExam(profile, BOSS, ctx)
      expect(r.items).toHaveLength(20)
      for (let i = 0; i < r.items.length; i++) {
        const e = await ex(ctx, r.items[i]!.exerciseId)
        const res = await submitExamAnswer(profile, r.id, i, correctAnswer(e), 100, ctx)
        expect(res.grade?.outcome, `${e.id} ${e.type} ${JSON.stringify(e.answerSpec)}`).toBe('correct')
        r = res.result
      }
      // T03: повтор той же отправки
      const dup = await submitExamAnswer(profile, r.id, 0, wrongAnswer(await ex(ctx, r.items[0]!.exerciseId)), 100, ctx)
      expect(dup.grade?.outcome).toBe('correct')
      return finishExam(profile, r.id, ctx)
    }
    const first = await run()
    expect(first.passed).toBe(true)
    expect(first.percent).toBe(100)
    expect(await db.attempts.where('sessionId').equals(first.id).count()).toBe(20)
    // Повторное завершение идемпотентно
    expect((await finishExam(profile, first.id, ctx)).finishedAt).toBe(first.finishedAt)
    const bossXp = async () => (await db.xpEvents.where('profileId').equals(profile.id).filter((e) => e.reason === 'boss_first').toArray()).length
    expect(await bossXp()).toBe(1)
    const second = await run()
    expect(second.passed).toBe(true)
    expect(await bossXp()).toBe(1)
  })

  it('незавершённая сдача продолжается; по истечении времени завершается с неотвеченными', async () => {
    const { ctx, clock } = makeCtx()
    await installDemo(ctx, (files) => {
      const exams = files['exams.json'] as { id: string; durationSec?: number }[]
      exams.find((e) => e.id === BOSS)!.durationSec = 600
    })
    const profile = await makeProfile(ctx)
    const r = await startOrResumeExam(profile, BOSS, ctx)
    await submitExamAnswer(profile, r.id, 0, correctAnswer(await ex(ctx, r.items[0]!.exerciseId)), 100, ctx)
    const again = await startOrResumeExam(profile, BOSS, ctx)
    expect(again.id).toBe(r.id)
    expect(again.cursor).toBe(1)
    clock.advance(601_000)
    const late = await submitExamAnswer(profile, r.id, 1, correctAnswer(await ex(ctx, r.items[1]!.exerciseId)), 100, ctx)
    expect(late.timedOut).toBe(true)
    expect(late.result.finishedAt).not.toBeNull()
    expect(late.result.timedOut).toBe(true)
    expect(late.result.items.filter((i) => i.outcome === 'unanswered')).toHaveLength(19)
    expect(late.result.passed).toBe(false)
  })

  it('диагностика: ступенчатый стоп, засчитываются только проверенные навыки, неполная готовность (T16)', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    let r = await startOrResumeExam(profile, DIAG, ctx)
    for (let i = 0; i < r.items.length; i++) {
      if (r.items[i]!.outcome !== null) continue
      const e = await ex(ctx, r.items[i]!.exerciseId)
      // Раздел «Лексика» проваливаем — оставшиеся задания раздела должны пропуститься
      const answer = r.items[i]!.sectionId === 'vocab' ? wrongAnswer(e) : correctAnswer(e)
      r = (await submitExamAnswer(profile, r.id, i, answer, 100, ctx)).result
    }
    const vocab = r.items.filter((i) => i.sectionId === 'vocab')
    expect(vocab.map((i) => i.outcome)).toEqual(['incorrect', 'incorrect', 'skipped', 'skipped'])
    const done = await finishExam(profile, r.id, ctx)
    expect(done.sectionScores.vocab).toEqual({ correct: 0, total: 2, percent: 0 })
    expect((await db.profiles.get(profile.id))!.diagnosticDone).toBe(true)
    // Навыки лексики не засчитаны; засчитанные — только с ≥2 верными заданиями
    const passed = await diagnosticPassedSkillIds(profile.id, ctx)
    for (const it of vocab) for (const s of it.skillIds) expect(passed.has(s)).toBe(false)
    // mastery не выставляется массово: прогресс только у реально отвеченных навыков
    const answeredSkills = new Set(done.items.filter((i) => i.outcome === 'correct' || i.outcome === 'incorrect').flatMap((i) => i.skillIds))
    const progress = await db.skillProgress.where('profileId').equals(profile.id).toArray()
    for (const p of progress) expect(answeredSkills.has(p.skillId)).toBe(true)
    const readiness = await readinessFor(profile, 'N5', ctx)
    expect(readiness.complete).toBe(false)
    expect(readiness.missing).toContain('listening')
  })
})

describe('Квесты дня', () => {
  it('прогресс из событий; награда 30 XP один раз; новый день — новые квесты без штрафа', async () => {
    const { ctx, db, clock } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const q0 = await refreshTodayQuests(profile, ctx)
    expect(q0.map((q) => q.templateId)).toEqual(['daily-practice'])
    expect(q0[0]!.target).toBe(5)

    const ids = (await db.exercises.toArray()).filter((e) => e.type !== 'speaking_self').slice(0, 5)
    for (const e of ids) {
      await submitAttempt({ attemptId: uuid(), profile, exercise: e as Exercise, lessonId: null, sessionId: 'q', answer: correctAnswer(e as Exercise), hintsUsed: 0, durationMs: 1 }, ctx)
    }
    const xpBefore = await totalXp(db, profile.id)
    const q1 = await refreshTodayQuests(profile, ctx)
    expect(q1[0]!.progress).toBe(5)
    expect(q1[0]!.completedAt).not.toBeNull()
    expect((await totalXp(db, profile.id)) - xpBefore).toBe(30)
    await refreshTodayQuests(profile, ctx)
    await refreshTodayQuests(profile, ctx)
    expect((await totalXp(db, profile.id)) - xpBefore).toBe(30)
    expect(await db.quests.count()).toBe(1)

    clock.advance(DAY_MS)
    const q2 = await refreshTodayQuests(profile, ctx)
    expect(q2[0]!.progress).toBe(0)
    expect(await db.quests.count()).toBe(2)
    expect(await totalXp(db, profile.id)).toBe(xpBefore + 30)
  })
})

describe('Кампания', () => {
  it('глава засчитывается после всех уроков и испытания; 100 XP один раз', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const view0 = (await loadChapter(profile, TOPIC, ctx))!
    expect(view0.stages).toHaveLength(7)
    expect(view0.complete).toBe(false)
    expect(await awardChapterIfComplete(profile, TOPIC, ctx)).toBe(0)

    for (const l of view0.lessons) {
      await startOrResumeLesson(profile.id, l.id, ctx)
      await completeLesson(profile, l, ctx)
    }
    expect((await loadChapter(profile, TOPIC, ctx))!.complete).toBe(false) // испытание не сдано

    let r = await startOrResumeExam(profile, BOSS, ctx)
    for (let i = 0; i < r.items.length; i++) r = (await submitExamAnswer(profile, r.id, i, correctAnswer(await ex(ctx, r.items[i]!.exerciseId)), 1, ctx)).result
    await finishExam(profile, r.id, ctx)

    const view = (await loadChapter(profile, TOPIC, ctx))!
    expect(view.complete).toBe(true)
    expect(view.stages.find((s) => s.id === 'boss')!.status).toBe('done')
    expect(view.bossBestPercent).toBe(100)
    expect(await awardChapterIfComplete(profile, TOPIC, ctx)).toBe(100)
    expect(await awardChapterIfComplete(profile, TOPIC, ctx)).toBe(0)
    expect(await db.xpEvents.filter((e) => e.reason === 'chapter').count()).toBe(1)
  })

  it('диагностический зачёт открывает рекомендованный урок без mastery', async () => {
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    const lessons = (await db.lessons.toArray()).filter((l) => !l.retired)
    const skills = new Map((await db.skills.toArray()).map((s) => [s.id, s]))
    const locked = lessons.find((l) => l.skillIds.some((sid) => (skills.get(sid)?.prerequisiteIds ?? []).some((p) => !l.skillIds.includes(p))))
    expect(locked).toBeDefined()
    expect((await lessonUnlocks(profile.id, [locked!], ctx)).get(locked!.id)).toBe(false)
    const prereqs = [...new Set(locked!.skillIds.flatMap((sid) => skills.get(sid)?.prerequisiteIds ?? []))].filter((p) => !locked!.skillIds.includes(p))
    await db.examResults.add({
      id: uuid(),
      profileId: profile.id,
      examId: DIAG,
      kind: 'diagnostic',
      level: 'N5',
      title: 'diag',
      startedAt: '2026-03-01T09:00:00.000Z',
      deadlineAt: null,
      finishedAt: '2026-03-01T09:10:00.000Z',
      cursor: 0,
      items: [],
      passPercent: 80,
      sectionScores: {},
      percent: 100,
      passed: true,
      diagnosticPassedSkillIds: prereqs,
      timedOut: false,
    })
    expect((await lessonUnlocks(profile.id, [locked!], ctx)).get(locked!.id)).toBe(true)
  })
})

describe('Миграция БД', () => {
  it('v1 → текущая: данные v1 сохраняются, появляются таблицы экзаменов и квестов', async () => {
    const name = `migr-${Date.now()}`
    const v1 = new Dexie(name)
    v1.version(1).stores(SCHEMA_V1)
    await v1.open()
    await v1.table('meta').put({ key: 'probe', value: 42 })
    v1.close()

    const db = new PolyglotDB(name)
    setDb(db)
    await db.open()
    expect(db.verno).toBe(3)
    expect((await db.meta.get('probe'))?.value).toBe(42)
    expect(await db.examResults.count()).toBe(0)
    expect(await db.quests.count()).toBe(0)
    db.close()
  })
})

describe('Резервная копия v1', () => {
  it('копия схемы v1 (без экзаменов и квестов) восстанавливается в v2', async () => {
    const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate')
    const { exportBackup, previewBackup, restoreBackup } = await import('@/data/services/backupService')
    const { sha256Hex } = await import('@/shared/lib/hash')
    const { ctx, db } = makeCtx()
    await installDemo(ctx)
    const profile = await makeProfile(ctx)
    await refreshTodayQuests(profile, ctx)
    const { bytes } = await exportBackup('test', ctx)
    const files = unzipSync(bytes)
    const data = JSON.parse(strFromU8(files['data.json']!)) as Record<string, unknown>
    delete data.examResults
    delete data.quests
    const dataBytes = strToU8(JSON.stringify(data))
    const meta = { ...JSON.parse(strFromU8(files['meta.json']!)), dbSchemaVersion: 1, dataSha256: await sha256Hex(dataBytes) }
    const v1 = zipSync({ 'meta.json': strToU8(JSON.stringify(meta)), 'data.json': dataBytes })

    const preview = await previewBackup(v1, ctx)
    expect(preview.ok).toBe(true)
    expect((await restoreBackup(preview, ctx)).ok).toBe(true)
    expect(await db.profiles.get(profile.id)).toBeDefined()
    expect(await db.quests.count()).toBe(0)
  })
})
