/**
 * Колоды и карточки FSRS: автосоздание из слов/кандзи, очередь, оценка, Undo.
 * Оценка обновляет state карточки, ReviewLog, XP и word-mastery атомарно.
 */
import { applyEvidence, emptyMastery, type MasteryState } from '@/domain/mastery/mastery'
import { createSrsEngine, type SrsEngine, type SrsRating, type StoredFsrsState } from '@/domain/srs/fsrs'
import { uuid } from '@/shared/lib/hash'
import { defaultCtx, describeStorageError, localDateFor, type Ctx } from '../ctx'
import type { WordRecord, KanjiRecord } from '../db'
import type { CardKind, CardRecord, Deck, Profile, ReviewLogRecord } from '../types'
import { progressKey } from './learningService'
import { awardXp, compensateXp } from './xpService'

const engines = new Map<number, Promise<SrsEngine>>()
export function getEngine(desiredRetention: number): Promise<SrsEngine> {
  let e = engines.get(desiredRetention)
  if (!e) {
    e = createSrsEngine({ desiredRetention })
    engines.set(desiredRetention, e)
  }
  return e
}

export const AUTO_DECK_TITLE = 'Мои слова и кандзи'

export async function ensureAutoDeck(profile: Profile, languageId: string, ctx: Ctx = defaultCtx()): Promise<Deck> {
  const { db, clock } = ctx
  return db.transaction('rw', db.decks, async () => {
    const existing = await db.decks
      .where('profileId')
      .equals(profile.id)
      .filter((d) => d.auto && d.languageId === languageId)
      .first()
    if (existing) return existing
    const deck: Deck = {
      id: uuid(),
      profileId: profile.id,
      languageId,
      title: AUTO_DECK_TITLE,
      auto: true,
      createdAt: clock.now().toISOString(),
      settings: {},
    }
    await db.decks.add(deck)
    return deck
  })
}

export async function createDeck(profile: Profile, title: string, languageId: string, ctx: Ctx = defaultCtx()): Promise<Deck> {
  const t = title.trim()
  if (!t) throw new Error('Название колоды не может быть пустым')
  const deck: Deck = { id: uuid(), profileId: profile.id, languageId, title: t.slice(0, 80), auto: false, createdAt: ctx.clock.now().toISOString(), settings: {} }
  await ctx.db.decks.add(deck)
  return deck
}

interface CardDraft {
  sourceId: string | null
  kind: CardKind
  front: string
  back: string
  extra?: string
  tags?: string[]
}

function newCard(deck: Deck, d: CardDraft, fsrs: StoredFsrsState, now: string): CardRecord {
  return {
    id: uuid(),
    deckId: deck.id,
    profileId: deck.profileId,
    sourceId: d.sourceId,
    kind: d.kind,
    dedupKey: d.sourceId ? `${deck.id}|${d.sourceId}|${d.kind}` : null,
    front: d.front,
    back: d.back,
    extra: d.extra ?? '',
    tags: d.tags ?? [],
    mediaIds: [],
    suspended: 0,
    isNew: 1,
    fsrs,
    dueAt: fsrs.dueAt,
    createdAt: now,
    updatedAt: now,
  }
}

export function draftsForWord(w: WordRecord): CardDraft[] {
  const meaning = w.senses.map((s) => s.ru).join('; ')
  const hasKanji = w.spelling !== w.reading
  const drafts: CardDraft[] = [
    {
      sourceId: w.id,
      kind: 'meaning',
      front: hasKanji ? `{${w.spelling}|${w.reading}}` : w.spelling,
      back: meaning,
      extra: w.examples[0] ? `${w.examples[0].ja} — ${w.examples[0].ru}` : '',
      tags: [w.level, 'слово'],
    },
  ]
  if (hasKanji) {
    drafts.push({ sourceId: w.id, kind: 'reading', front: w.spelling, back: w.reading, extra: meaning, tags: [w.level, 'чтение'] })
  }
  return drafts
}

export function draftsForKanji(k: KanjiRecord): CardDraft[] {
  const readings = [k.onyomi.length ? `он: ${k.onyomi.join('、')}` : '', k.kunyomi.length ? `кун: ${k.kunyomi.join('、')}` : '']
    .filter(Boolean)
    .join(' · ')
  return [{ sourceId: k.id, kind: 'kanji', front: k.character, back: k.meaningsRu.join(', '), extra: readings, tags: [k.level, 'кандзи'] }]
}

/** Добавить карточки; дубликаты (sourceId+kind+deckId) пропускаются. */
export async function addDrafts(profile: Profile, deck: Deck, drafts: CardDraft[], ctx: Ctx = defaultCtx()): Promise<number> {
  const { db, clock } = ctx
  const engine = await getEngine(profile.desiredRetention)
  const nowDate = clock.now()
  const now = nowDate.toISOString()
  return db.transaction('rw', db.cards, async () => {
    let added = 0
    for (const d of drafts) {
      if (d.sourceId) {
        const dup = await db.cards.where('dedupKey').equals(`${deck.id}|${d.sourceId}|${d.kind}`).first()
        if (dup) continue
      }
      await db.cards.add(newCard(deck, d, engine.newState(nowDate), now))
      added++
    }
    return added
  })
}

export async function addCardsForLesson(profile: Profile, wordIds: string[], kanjiIds: string[], languageId: string, ctx: Ctx = defaultCtx()) {
  const deck = await ensureAutoDeck(profile, languageId, ctx)
  const words = (await ctx.db.words.bulkGet(wordIds)).filter((w): w is WordRecord => !!w && !w.retired)
  const kanji = (await ctx.db.kanji.bulkGet(kanjiIds)).filter((k): k is KanjiRecord => !!k && !k.retired)
  return addDrafts(profile, deck, [...words.flatMap(draftsForWord), ...kanji.flatMap(draftsForKanji)], ctx)
}

export async function addManualCard(profile: Profile, deck: Deck, front: string, back: string, extra = '', tags: string[] = [], ctx: Ctx = defaultCtx()) {
  if (!front.trim() || !back.trim()) throw new Error('Заполните обе стороны карточки')
  return addDrafts(profile, deck, [{ sourceId: null, kind: 'custom', front: front.trim(), back: back.trim(), extra: extra.trim(), tags }], ctx)
}

// ---------- Очередь повторения ----------

export interface QueueCounts {
  due: number
  newAvailable: number
  reviewsDoneToday: number
  newDoneToday: number
}

export async function todayCounts(profile: Profile, deckId: string | null, ctx: Ctx = defaultCtx()): Promise<QueueCounts> {
  const { db, clock } = ctx
  const now = clock.now()
  const localDate = localDateFor(profile, now)
  const nowIso = now.toISOString()
  const inDeck = (c: CardRecord) => c.profileId === profile.id && (deckId === null || c.deckId === deckId) && c.suspended === 0
  const due = await db.cards
    .where('dueAt')
    .belowOrEqual(nowIso)
    .filter((c) => inDeck(c) && c.isNew === 0)
    .count()
  const newAvailable = await db.cards.filter((c) => inDeck(c) && c.isNew === 1).count()
  const logs = await db.reviewLogs
    .where('localDate')
    .equals(localDate)
    .filter((l) => l.profileId === profile.id && l.undoneAt === null)
    .toArray()
  // Считаем уникальные карточки: повтор после короткого интервала — не новое повторение.
  const reviewed = new Set(logs.filter((l) => !l.wasNew).map((l) => l.cardId))
  const introduced = new Set(logs.filter((l) => l.wasNew).map((l) => l.cardId))
  return { due, newAvailable, reviewsDoneToday: reviewed.size, newDoneToday: introduced.size }
}

/** Окно, в котором карточки с коротким интервалом возвращаются в ту же сессию. */
export const LEARN_AHEAD_MS = 20 * 60_000

/**
 * Следующая карточка: сначала due (по dueAt), затем новые (если лимит и backlog позволяют),
 * затем карточки из обучения, срок которых наступит в ближайшие 20 минут.
 */
export async function nextCard(
  profile: Profile,
  deckId: string | null,
  opts: { allowNewDespiteBacklog?: boolean; skipIds?: string[] } = {},
  ctx: Ctx = defaultCtx(),
): Promise<{ card: CardRecord | null; counts: QueueCounts; backlogBlocksNew: boolean; aheadMs: number | null }> {
  const { db, clock } = ctx
  const now = clock.now()
  const nowIso = now.toISOString()
  const counts = await todayCounts(profile, deckId, ctx)
  const skip = new Set(opts.skipIds ?? [])
  const inDeck = (c: CardRecord) => c.profileId === profile.id && (deckId === null || c.deckId === deckId) && c.suspended === 0 && !skip.has(c.id)

  const reviewsLeft = profile.dailyReviewLimit - counts.reviewsDoneToday
  const backlogBlocksNew = counts.due > profile.dailyReviewLimit && !opts.allowNewDespiteBacklog

  if (reviewsLeft > 0) {
    const due = await db.cards
      .where('dueAt')
      .belowOrEqual(nowIso)
      .filter((c) => inDeck(c) && c.isNew === 0)
      .first()
    if (due) return { card: due, counts, backlogBlocksNew, aheadMs: null }
  }
  const newLeft = profile.dailyNewLimit - counts.newDoneToday
  if (newLeft > 0 && !backlogBlocksNew) {
    const fresh = await db.cards.filter((c) => inDeck(c) && c.isNew === 1).sortBy('createdAt')
    if (fresh[0]) return { card: fresh[0], counts, backlogBlocksNew, aheadMs: null }
  }
  // Повтор в той же сессии после короткого интервала (Again → 1 мин)
  const aheadIso = new Date(now.getTime() + LEARN_AHEAD_MS).toISOString()
  const soon = await db.cards
    .where('dueAt')
    .between(nowIso, aheadIso, false, true)
    .filter((c) => inDeck(c) && c.isNew === 0 && c.fsrs.state !== 2)
    .first()
  if (soon) return { card: soon, counts, backlogBlocksNew, aheadMs: Date.parse(soon.dueAt) - now.getTime() }
  return { card: null, counts, backlogBlocksNew, aheadMs: null }
}

export async function previewIntervals(profile: Profile, card: CardRecord, ctx: Ctx = defaultCtx()) {
  const engine = await getEngine(profile.desiredRetention)
  return engine.preview(card.fsrs, ctx.clock.now())
}

// ---------- Оценка и Undo ----------

const WORD_DIM_BY_KIND: Partial<Record<CardKind, string>> = { meaning: 'meaning', reading: 'reading', listening: 'listening', usage: 'usage' }


export async function reviewCard(
  profile: Profile,
  cardId: string,
  rating: SrsRating,
  sessionId: string,
  ctx: Ctx = defaultCtx(),
): Promise<ReviewLogRecord> {
  const { db, clock } = ctx
  const engine = await getEngine(profile.desiredRetention)
  const now = clock.now()
  const localDate = localDateFor(profile, now)
  try {
    return await db.transaction('rw', [db.cards, db.reviewLogs, db.xpEvents, db.skillProgress], async () => {
      const card = await db.cards.get(cardId)
      if (!card) throw new Error('Карточка не найдена')
      const before = card.fsrs
      const after = engine.review(before, rating, now)
      const wasNew = card.isNew === 1
      const wasDue = !wasNew && Date.parse(card.dueAt) <= now.getTime()

      // Word-mastery: отдельные измерения по виду карточки; снимок «до» хранится в логе для Undo.
      const dim = WORD_DIM_BY_KIND[card.kind]
      let masteryBefore: ReviewLogRecord['masteryBefore'] = null
      if (dim && card.sourceId) {
        const key = progressKey(profile.id, card.sourceId)
        const prev = (await db.skillProgress.get(key)) ?? null
        masteryBefore = { key, state: prev }
        const baseState: MasteryState = prev ?? emptyMastery('word')
        const next = applyEvidence(baseState, {
          correct: rating >= 2,
          hintsUsed: 0,
          dimensions: [dim],
          exerciseId: card.id,
          at: now,
          localDate,
        })
        await db.skillProgress.put({ ...next, key, profileId: profile.id, skillId: card.sourceId })
      }

      const log: ReviewLogRecord = {
        id: uuid(),
        profileId: profile.id,
        cardId,
        rating,
        reviewedAt: now.toISOString(),
        beforeState: before,
        afterState: after,
        wasNew,
        sessionId,
        localDate,
        undoneAt: null,
        masteryBefore,
      }
      await db.reviewLogs.add(log)
      await db.cards.update(cardId, { fsrs: after, dueAt: after.dueAt, isNew: 0, updatedAt: now.toISOString() })

      // XP: новое слово/кандзи — при первом знакомстве; плановое повторение — при успехе.
      const base = { profileId: profile.id, at: now, localDate }
      if (wasNew && card.sourceId) {
        if (card.kind === 'kanji') await awardXp(db, { ...base, key: `newcard:${card.id}:${log.id}`, reason: 'kanji' })
        else if (card.kind === 'meaning') await awardXp(db, { ...base, key: `newcard:${card.id}:${log.id}`, reason: 'word_new' })
      } else if (wasDue && rating >= 2) {
        await awardXp(db, { ...base, key: `review:${log.id}`, reason: 'review' })
      }
      return log
    })
  } catch (e) {
    throw new Error(describeStorageError(e), { cause: e })
  }
}

/** Отменить последнюю оценку: восстановить state, пометить лог, компенсировать XP и mastery (T06). */
export async function undoLastReview(profile: Profile, ctx: Ctx = defaultCtx()): Promise<ReviewLogRecord | null> {
  const { db, clock } = ctx
  const now = clock.now()
  const localDate = localDateFor(profile, now)
  return db.transaction('rw', [db.cards, db.reviewLogs, db.xpEvents, db.skillProgress], async () => {
    const logs = await db.reviewLogs
      .where('profileId')
      .equals(profile.id)
      .filter((l) => l.undoneAt === null)
      .sortBy('reviewedAt')
    const last = logs[logs.length - 1]
    if (!last) return null
    const card = await db.cards.get(last.cardId)
    if (card) {
      await db.cards.update(card.id, {
        fsrs: last.beforeState,
        dueAt: last.beforeState.dueAt,
        isNew: last.wasNew ? 1 : 0,
        updatedAt: now.toISOString(),
      })
    }
    await db.reviewLogs.update(last.id, { undoneAt: now.toISOString() })
    for (const key of [`review:${last.id}`, `newcard:${last.cardId}:${last.id}`]) {
      const ev = await db.xpEvents.where('uniqueEventKey').equals(key).first()
      if (ev) await compensateXp(db, ev, now, localDate)
    }
    const snap = last.masteryBefore
    if (snap) {
      if (snap.state) await db.skillProgress.put(snap.state)
      else await db.skillProgress.delete(snap.key)
    }
    return last
  })
}

export async function setSuspended(cardId: string, suspended: boolean, ctx: Ctx = defaultCtx()) {
  await ctx.db.cards.update(cardId, { suspended: suspended ? 1 : 0, updatedAt: ctx.clock.now().toISOString() })
}

export async function updateCardText(cardId: string, patch: { front?: string; back?: string; extra?: string; tags?: string[] }, ctx: Ctx = defaultCtx()) {
  if (patch.front !== undefined && !patch.front.trim()) throw new Error('Лицевая сторона пустая')
  if (patch.back !== undefined && !patch.back.trim()) throw new Error('Оборотная сторона пустая')
  await ctx.db.cards.update(cardId, { ...patch, updatedAt: ctx.clock.now().toISOString() })
}

/** Удаление личной карточки: история повторений сохраняется в reviewLogs. */
export async function deleteCard(cardId: string, ctx: Ctx = defaultCtx()) {
  await ctx.db.cards.delete(cardId)
}
