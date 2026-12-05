/**
 * Повторение карточек: due → новые → короткие интервалы в той же сессии.
 * Кнопки показывают реальные интервалы из ts-fsrs. Undo отменяет последнюю оценку.
 */
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { formatInterval, RATINGS, type ReviewPreview, type SrsRating } from '@/domain/srs/fsrs'
import { getDb } from '@/data/db'
import { nextCard, previewIntervals, reviewCard, undoLastReview } from '@/data/services/cardService'
import type { CardRecord } from '@/data/types'
import { useProfile } from '@/app/profileContext'
import { uuid } from '@/shared/lib/hash'
import { Badge, Button, ErrorBox, LinkButton, Loading, Notice, Page } from '@/shared/ui/kit'
import { MixedText, Ruby } from '@/shared/ui/Ruby'
import { useActivityGuard } from '../lessons/useExerciseFlow'

export default function ReviewPage() {
  const profile = useProfile()
  const [params] = useSearchParams()
  const deckId = params.get('deck')
  useActivityGuard()
  const [sessionId] = useState(uuid)
  const [card, setCard] = useState<CardRecord | null | undefined>(undefined)
  const [info, setInfo] = useState<{ backlogBlocksNew: boolean; aheadMs: number | null; due: number; newLeft: number }>({
    backlogBlocksNew: false,
    aheadMs: null,
    due: 0,
    newLeft: 0,
  })
  const [allowNew, setAllowNew] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [previews, setPreviews] = useState<ReviewPreview[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reviewed, setReviewed] = useState(0)
  const [canUndo, setCanUndo] = useState(false)
  const deck = useLiveQuery(() => (deckId ? getDb().decks.get(deckId) : undefined), [deckId])

  const fetchNext = useCallback(async () => {
    const r = await nextCard(profile, deckId, { allowNewDespiteBacklog: allowNew })
    return { r, previews: r.card ? await previewIntervals(profile, r.card) : [] }
  }, [profile, deckId, allowNew])

  const apply = useCallback(
    ({ r, previews: p }: Awaited<ReturnType<typeof fetchNext>>) => {
      setCard(r.card)
      setInfo({
        backlogBlocksNew: r.backlogBlocksNew,
        aheadMs: r.aheadMs,
        due: r.counts.due,
        newLeft: Math.max(0, profile.dailyNewLimit - r.counts.newDoneToday),
      })
      setRevealed(false)
      setPreviews(p)
    },
    [profile.dailyNewLimit],
  )

  const load = useCallback(async () => apply(await fetchNext()), [apply, fetchNext])

  useEffect(() => {
    let alive = true
    fetchNext()
      .then((d) => alive && apply(d))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'Ошибка загрузки'))
    return () => {
      alive = false
    }
  }, [fetchNext, apply])

  const rate = async (rating: SrsRating) => {
    if (!card || busy) return
    setBusy(true)
    setError(null)
    try {
      await reviewCard(profile, card.id, rating, sessionId)
      setReviewed((n) => n + 1)
      setCanUndo(true)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Оценка не сохранена')
    } finally {
      setBusy(false)
    }
  }

  const undo = async () => {
    setBusy(true)
    try {
      const undone = await undoLastReview(profile)
      if (undone) {
        setReviewed((n) => Math.max(0, n - 1))
        // Счётчики пересчитываем заново, а показываем именно отменённую карточку.
        const [d, c] = await Promise.all([fetchNext(), getDb().cards.get(undone.cardId)])
        apply(c ? { r: { ...d.r, card: c }, previews: await previewIntervals(profile, c) } : d)
      }
      setCanUndo(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отменить')
    } finally {
      setBusy(false)
    }
  }

  // Клавиатура: пробел — показать, 1–4 — оценка
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        void rate(Number(e.key) as SrsRating)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const title = deck ? `Повторение: ${deck.title}` : 'Повторение'
  if (card === undefined) return <Loading />

  if (card === null) {
    return (
      <Page title={title} back="/cards">
        <section className="rounded-2xl border border-gold/50 bg-gold-soft p-5 text-center">
          <p className="text-3xl font-bold">{reviewed}</p>
          <p className="text-muted">карточек за эту сессию</p>
        </section>
        {info.backlogBlocksNew && !allowNew && (
          <Notice tone="warn">
            Повторений накопилось больше дневного лимита, поэтому новые карточки сегодня не выдаются.{' '}
            <Button className="mt-2" onClick={() => setAllowNew(true)}>
              Всё равно учить новые
            </Button>
          </Notice>
        )}
        <Notice>На сейчас карточек нет. Следующие появятся по расписанию FSRS.</Notice>
        {canUndo && (
          <Button onClick={() => void undo()} disabled={busy}>
            ↶ Отменить последнюю оценку
          </Button>
        )}
        <LinkButton to="/" variant="primary">
          На главную
        </LinkButton>
      </Page>
    )
  }

  return (
    <Page
      title={title}
      back="/cards"
      actions={
        canUndo ? (
          <Button variant="ghost" onClick={() => void undo()} disabled={busy} aria-label="Отменить последнюю оценку">
            ↶ Отменить
          </Button>
        ) : undefined
      }
    >
      <p className="flex flex-wrap gap-2 text-xs text-muted">
        <span>Сессия: {reviewed}</span>
        <span>· к повторению: {info.due}</span>
        <span>· новых осталось: {info.newLeft}</span>
        {card.isNew === 1 && <Badge tone="gold">новая</Badge>}
        {info.aheadMs !== null && <Badge>повтор из обучения</Badge>}
      </p>
      {error && <ErrorBox>{error}</ErrorBox>}

      <section aria-live="polite" className="flex min-h-64 flex-col items-center justify-center rounded-3xl border border-line bg-surface p-6 text-center">
        <p className="text-4xl leading-snug">
          <Ruby text={card.front} furigana={card.kind === 'reading' ? false : undefined} />
        </p>
        <p className="mt-2 text-xs text-muted">{KIND_HINT[card.kind] ?? ''}</p>
        {revealed && (
          <div className="mt-6 w-full border-t border-line pt-4">
            <p className="text-2xl">
              <MixedText text={card.back} />
            </p>
            {card.extra && (
              <p className="mt-2 text-muted">
                <MixedText text={card.extra} />
              </p>
            )}
          </div>
        )}
      </section>

      {!revealed ? (
        <Button variant="primary" block onClick={() => setRevealed(true)}>
          Показать ответ
        </Button>
      ) : (
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="Оценка ответа">
          {RATINGS.map((r) => {
            const p = previews.find((x) => x.rating === r.rating)
            return (
              <Button
                key={r.rating}
                variant={r.rating === 3 ? 'primary' : r.rating === 1 ? 'danger' : 'secondary'}
                disabled={busy}
                onClick={() => void rate(r.rating)}
                className="flex-col !gap-0 px-1"
              >
                <span className="text-sm font-semibold">{r.label}</span>
                <span className="text-xs opacity-80">{p ? formatInterval(p.intervalMs) : '…'}</span>
              </Button>
            )
          })}
        </div>
      )}
      <p className="text-center text-xs text-muted">Пробел — показать ответ, 1–4 — оценка. Интервалы рассчитывает FSRS.</p>
    </Page>
  )
}

const KIND_HINT: Partial<Record<CardRecord['kind'], string>> = {
  meaning: 'Что означает?',
  reading: 'Как читается?',
  kanji: 'Значение и чтения кандзи',
  listening: 'Что вы услышали?',
  usage: 'Как употребляется?',
}
