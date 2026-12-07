/**
 * Рендерер упражнений: по одному компоненту ввода на тип (discriminated union).
 * После ответа показывается результат, правильные варианты и объяснение.
 * Ошибка не блокирует продолжение.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { ChoiceOption, Exercise } from '@/content/schema'
import { mathRng, shuffle } from '@/domain/clock'
import type { GradeResult, UserAnswer } from '@/domain/learning/grading'
import { getDb } from '@/data/db'
import { Badge, Button, DraftBadge, inputClass } from '@/shared/ui/kit'
import { Markdown } from '@/shared/ui/Markdown'
import { MarkupLinksContext, MixedText, Ruby, stripRuby } from '@/shared/ui/Ruby'

export interface ExerciseFeedback {
  grade: GradeResult
  xpAwarded: number
}

interface Props {
  exercise: Exercise
  /** Режим экзамена: объяснение только после сдачи. */
  examMode?: boolean
  onSubmit: (answer: UserAnswer, hintsUsed: number, durationMs: number) => Promise<ExerciseFeedback>
  onNext: () => void
  nextLabel?: string
  /** Дополнительный блок после ответа (например, предложение облегчения). */
  afterFeedback?: ReactNode
}

/** Типы с текстовым ответом, где пакет может перечислить несколько допустимых вариантов. */
const TEXT_VARIANT_TYPES = new Set<Exercise['type']>(['fill_blank', 'translation', 'conjugation', 'dictation', 'kana_typing'])

const TYPE_LABEL: Record<Exercise['type'], string> = {
  single_choice: 'Выбор ответа',
  multiple_choice: 'Несколько ответов',
  particle_contrast: 'Частица',
  fill_blank: 'Заполните пропуск',
  reorder: 'Порядок слов',
  matching: 'Соответствие',
  conjugation: 'Спряжение',
  translation: 'Перевод',
  kana_typing: 'Чтение каной',
  kanji_recognition: 'Кандзи',
  reading_comprehension: 'Чтение',
  listening_comprehension: 'Аудирование',
  dictation: 'Диктант',
  speaking_self: 'Речь (самопроверка)',
}

export function ExerciseView({ exercise, examMode, onSubmit, onNext, nextLabel = 'Далее', afterFeedback }: Props) {
  const [answer, setAnswer] = useState<UserAnswer | null>(null)
  const [hintShown, setHintShown] = useState(false)
  const [feedback, setFeedback] = useState<ExerciseFeedback | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const shownAt = useRef(0)

  useEffect(() => {
    shownAt.current = Date.now()
  }, [])

  useEffect(() => {
    if (feedback) nextRef.current?.focus()
  }, [feedback])

  const submit = async (a: UserAnswer | null = answer) => {
    if (!a || busy || feedback) return
    setBusy(true)
    setError(null)
    try {
      setFeedback(await onSubmit(a, hintShown ? 1 : 0, Date.now() - shownAt.current))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить ответ')
    } finally {
      setBusy(false)
    }
  }

  const locked = !!feedback
  const isSpeaking = exercise.type === 'speaking_self'

  return (
    <MarkupLinksContext.Provider value={!examMode}>
    <article className="space-y-4" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="gold">{TYPE_LABEL[exercise.type]}</Badge>
        <DraftBadge status={exercise.status} />
      </div>
      <h2 className="text-lg font-semibold">
        <MixedText text={exercise.prompt} />
      </h2>

      <ExerciseInput exercise={exercise} answer={answer} setAnswer={setAnswer} locked={locked} submit={submit} />

      {exercise.hint && !locked && !examMode && (
        <div>
          {hintShown ? (
            <p className="rounded-xl bg-surface-2 p-3 text-sm">
              <span className="font-semibold">Подсказка: </span>
              <MixedText text={exercise.hint} />
            </p>
          ) : (
            <Button variant="ghost" onClick={() => setHintShown(true)}>
              💡 Подсказка
            </Button>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-bad-soft p-3 text-bad">
          {error}
        </p>
      )}

      {!locked && !isSpeaking && (
        <Button variant="primary" block disabled={!answer || busy} onClick={() => void submit()}>
          {busy ? 'Проверяем…' : 'Проверить'}
        </Button>
      )}

      {feedback && (
        <FeedbackBlock exercise={exercise} feedback={feedback} examMode={examMode} />
      )}
      {feedback && afterFeedback}
      {feedback && (
        <Button ref={nextRef} variant="primary" block onClick={onNext}>
          {nextLabel}
        </Button>
      )}
    </article>
    </MarkupLinksContext.Provider>
  )
}

function FeedbackBlock({ exercise, feedback, examMode }: { exercise: Exercise; feedback: ExerciseFeedback; examMode?: boolean }) {
  const { grade, xpAwarded } = feedback
  if (examMode) return <p className="text-muted">Ответ сохранён.</p>
  const tone =
    grade.outcome === 'correct' ? 'border-ok/50 bg-ok-soft' : grade.outcome === 'incorrect' ? 'border-bad/50 bg-bad-soft' : 'border-line bg-surface-2'
  return (
    <div className={`space-y-2 rounded-2xl border p-4 ${tone}`}>
      <p className="flex items-center gap-2 text-lg font-bold">
        {grade.outcome === 'correct' && <span className="text-ok">✓ Верно</span>}
        {grade.outcome === 'incorrect' && <span className="text-bad">✗ Неверно</span>}
        {grade.outcome === 'self_assessed' && <span>Самооценка записана</span>}
        {xpAwarded > 0 && <Badge tone="gold">+{xpAwarded} XP</Badge>}
      </p>
      {grade.outcome !== 'correct' && grade.expected.length > 0 && exercise.type !== 'speaking_self' && (
        <div>
          <p className="text-sm font-semibold">{grade.expected.length > 1 ? 'Допустимые ответы:' : 'Правильный ответ:'}</p>
          <ul className="list-disc pl-5">
            {grade.expected.map((e) => (
              <li key={e}>
                <MixedText text={e} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {grade.outcome === 'correct' && grade.expected.length > 1 && TEXT_VARIANT_TYPES.has(exercise.type) && (
        <p className="text-sm text-muted">
          Также верно: {grade.expected.slice(0, 4).map((e, i) => <span key={e}>{i > 0 && ', '}<MixedText text={e} /></span>)}
        </p>
      )}
      <Markdown text={exercise.explanation} className="text-sm" />
      {grade.outcome === 'self_assessed' && <p className="text-xs text-muted">Самооценка речи хранится отдельно и не повышает объективный mastery.</p>}
    </div>
  )
}

// ---------- Ввод по типам ----------

interface InputProps {
  exercise: Exercise
  answer: UserAnswer | null
  setAnswer: (a: UserAnswer | null) => void
  locked: boolean
  submit: (a?: UserAnswer | null) => Promise<void>
}

function ExerciseInput(p: InputProps) {
  const ex = p.exercise
  switch (ex.type) {
    case 'single_choice':
      return (
        <>
          {ex.payload.context && <Context text={ex.payload.context} />}
          <Choices options={ex.payload.options} {...p} />
        </>
      )
    case 'kanji_recognition':
      return (
        <>
          <p lang="ja" className="ja py-2 text-center text-7xl">
            {ex.payload.kanji}
          </p>
          <Choices options={ex.payload.options} {...p} />
        </>
      )
    case 'particle_contrast':
      return (
        <>
          <Context text={ex.payload.sentence} sub={ex.payload.translation} />
          <Choices options={ex.payload.options} {...p} horizontal />
        </>
      )
    case 'reading_comprehension':
      return (
        <>
          <div className="whitespace-pre-line rounded-2xl border border-line bg-surface p-4 text-lg">
            <Ruby text={ex.payload.passage} />
          </div>
          <p className="font-medium">{ex.payload.question}</p>
          <Choices options={ex.payload.options} {...p} />
        </>
      )
    case 'listening_comprehension':
      return (
        <>
          <AudioPlayer mediaId={ex.payload.mediaId} />
          {p.locked && <Transcript text={ex.payload.transcript} />}
          <p className="font-medium">{ex.payload.question}</p>
          <Choices options={ex.payload.options} {...p} />
        </>
      )
    case 'multiple_choice':
      return (
        <>
          {ex.payload.context && <Context text={ex.payload.context} />}
          <MultiChoices options={ex.payload.options} {...p} />
        </>
      )
    case 'fill_blank':
      return (
        <>
          <p className="text-lg">
            <Ruby text={ex.payload.before} /> <span className="mx-1 inline-block min-w-12 border-b-2 border-gold align-baseline">&nbsp;</span>{' '}
            <Ruby text={ex.payload.after} />
          </p>
          {ex.payload.translation && <p className="text-muted">{ex.payload.translation}</p>}
          <TextAnswer {...p} lang="ja" placeholder="Ответ по-японски (кана или ромадзи)" />
        </>
      )
    case 'conjugation':
      return (
        <>
          <p className="text-2xl">
            <Ruby text={ex.payload.base} />
          </p>
          <p className="text-muted">→ {ex.payload.targetForm}</p>
          <TextAnswer {...p} lang="ja" placeholder="Форма глагола" />
        </>
      )
    case 'translation':
      return (
        <>
          <Context text={ex.payload.text} />
          <TextAnswer {...p} lang={ex.payload.direction === 'ru-ja' ? 'ja' : 'ru'} placeholder={ex.payload.direction === 'ru-ja' ? 'Перевод на японский' : 'Перевод на русский'} />
        </>
      )
    case 'kana_typing':
      return (
        <>
          <p lang="ja" className="ja py-2 text-center text-5xl">
            {ex.payload.display}
          </p>
          <TextAnswer {...p} lang="ja" placeholder="かな или romaji" />
        </>
      )
    case 'dictation':
      return (
        <>
          <AudioPlayer mediaId={ex.payload.mediaId} />
          {p.locked && <Transcript text={ex.payload.transcript} />}
          <TextAnswer {...p} lang="ja" placeholder="Запишите услышанное" />
        </>
      )
    case 'reorder':
      return <Reorder tokens={ex.payload.tokens} translation={ex.payload.translation} {...p} />
    case 'matching':
      return <Matching left={ex.payload.left} right={ex.payload.right} {...p} />
    case 'speaking_self':
      return <SpeakingSelf situation={ex.payload.situation} models={ex.payload.modelAnswers} mediaId={ex.payload.mediaId} {...p} />
  }
}

function Context({ text, sub }: { text: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-xl">
        <Ruby text={text} />
      </p>
      {sub && <p className="mt-1 text-muted">{sub}</p>}
    </div>
  )
}

function Transcript({ text }: { text: string }) {
  return (
    <details open className="rounded-xl bg-surface-2 p-3">
      <summary className="cursor-pointer font-medium">Транскрипт</summary>
      <p className="mt-2 whitespace-pre-line">
        <Ruby text={text} />
      </p>
    </details>
  )
}

function optionState(locked: boolean, selected: boolean) {
  if (selected) return 'border-gold bg-gold-soft'
  return locked ? 'border-line opacity-70' : 'border-line hover:border-gold'
}

function Choices({ options, answer, setAnswer, locked, horizontal }: InputProps & { options: ChoiceOption[]; horizontal?: boolean }) {
  const selected = answer?.kind === 'choice' ? answer.id : null
  return (
    <div role="radiogroup" className={horizontal ? 'flex flex-wrap gap-2' : 'grid gap-2'}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={selected === o.id}
          aria-label={stripRuby(o.text)}
          disabled={locked}
          onClick={() => setAnswer({ kind: 'choice', id: o.id })}
          className={`min-h-12 rounded-xl border-2 bg-surface px-4 py-2 text-left text-lg ${horizontal ? 'min-w-16 text-center' : ''} ${optionState(locked, selected === o.id)}`}
        >
          <MixedText text={o.text} />
        </button>
      ))}
    </div>
  )
}

function MultiChoices({ options, answer, setAnswer, locked }: InputProps & { options: ChoiceOption[] }) {
  const ids = answer?.kind === 'multi' ? answer.ids : []
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    setAnswer(next.length ? { kind: 'multi', ids: next } : null)
  }
  return (
    <div className="grid gap-2">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="checkbox"
          aria-checked={ids.includes(o.id)}
          aria-label={stripRuby(o.text)}
          disabled={locked}
          onClick={() => toggle(o.id)}
          className={`flex min-h-12 items-center gap-3 rounded-xl border-2 bg-surface px-4 py-2 text-left text-lg ${optionState(locked, ids.includes(o.id))}`}
        >
          <span aria-hidden="true" className="w-5 text-gold">
            {ids.includes(o.id) ? '☑' : '☐'}
          </span>
          <MixedText text={o.text} />
        </button>
      ))}
    </div>
  )
}

function TextAnswer({ answer, setAnswer, locked, submit, lang, placeholder }: InputProps & { lang: 'ja' | 'ru'; placeholder: string }) {
  const value = answer?.kind === 'text' ? answer.value : ''
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <label className="sr-only" htmlFor="answer-input">
        Ваш ответ
      </label>
      <input
        id="answer-input"
        lang={lang}
        className={`${inputClass} text-lg ${lang === 'ja' ? 'ja' : ''}`}
        value={value}
        disabled={locked}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(e) => setAnswer(e.target.value ? { kind: 'text', value: e.target.value } : null)}
      />
    </form>
  )
}

function Reorder({ tokens, translation, answer, setAnswer, locked }: InputProps & { tokens: ChoiceOption[]; translation?: string }) {
  const shuffled = useMemo(() => {
    // Перемешиваем, но не оставляем исходный (правильный) порядок, если токенов больше одного.
    let s = shuffle(tokens, mathRng)
    for (let i = 0; i < 5 && tokens.length > 1 && s.every((t, j) => t.id === tokens[j]?.id); i++) s = shuffle(tokens, mathRng)
    return s
  }, [tokens])
  const chosen = answer?.kind === 'order' ? answer.ids : []
  const byId = new Map(tokens.map((t) => [t.id, t]))
  const set = (ids: string[]) => setAnswer(ids.length === tokens.length ? { kind: 'order', ids } : ids.length ? { kind: 'order', ids } : null)
  return (
    <div className="space-y-3">
      {translation && <p className="text-muted">{translation}</p>}
      <div aria-label="Ваше предложение" className="flex min-h-16 flex-wrap gap-2 rounded-2xl border-2 border-dashed border-line p-3">
        {chosen.length === 0 && <span className="text-muted">Нажимайте на слова по порядку</span>}
        {chosen.map((id, i) => (
          <button
            key={`${id}-${i}`}
            type="button"
            disabled={locked}
            onClick={() => set(chosen.filter((_, j) => j !== i))}
            className="min-h-11 rounded-xl border border-gold bg-gold-soft px-3 text-lg"
            aria-label={`Убрать ${stripRuby(byId.get(id)?.text ?? '')}`}
          >
            <MixedText text={byId.get(id)?.text ?? ''} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {shuffled
          .filter((t) => !chosen.includes(t.id))
          .map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={locked}
              onClick={() => set([...chosen, t.id])}
              aria-label={stripRuby(t.text)}
              className="min-h-11 rounded-xl border border-line bg-surface px-3 text-lg hover:border-gold"
            >
              <MixedText text={t.text} />
            </button>
          ))}
      </div>
      {chosen.length > 0 && chosen.length < tokens.length && <p className="text-xs text-muted">Используйте все слова.</p>}
    </div>
  )
}

function Matching({ left, right, answer, setAnswer, locked }: InputProps & { left: ChoiceOption[]; right: ChoiceOption[] }) {
  const rightShuffled = useMemo(() => shuffle(right, mathRng), [right])
  const pairs = answer?.kind === 'pairs' ? answer.pairs : []
  const [activeLeft, setActiveLeft] = useState<string | null>(null)
  const pairOf = (l: string) => pairs.find((p) => p[0] === l)?.[1]
  const leftOf = (r: string) => pairs.find((p) => p[1] === r)?.[0]
  const indexOf = (l: string) => left.findIndex((x) => x.id === l) + 1

  const commit = (next: [string, string][]) => setAnswer(next.length === left.length ? { kind: 'pairs', pairs: next } : next.length ? { kind: 'pairs', pairs: next } : null)

  const pickRight = (r: string) => {
    if (!activeLeft) return
    const next = pairs.filter((p) => p[0] !== activeLeft && p[1] !== r)
    next.push([activeLeft, r])
    commit(next)
    setActiveLeft(null)
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">Выберите слово слева, затем значение справа. Нажмите ещё раз, чтобы снять пару.</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-2">
          {left.map((l) => {
            const paired = pairOf(l.id)
            return (
              <button
                key={l.id}
                type="button"
                disabled={locked}
                aria-pressed={activeLeft === l.id}
                aria-label={paired ? `${stripRuby(l.text)}, пара ${indexOf(l.id)}` : stripRuby(l.text)}
                onClick={() => {
                  if (paired) commit(pairs.filter((p) => p[0] !== l.id))
                  setActiveLeft(activeLeft === l.id ? null : l.id)
                }}
                className={`flex min-h-12 w-full items-center gap-2 rounded-xl border-2 bg-surface px-3 text-left text-lg ${activeLeft === l.id ? 'border-gold' : paired ? 'border-info/60' : 'border-line'}`}
              >
                {paired && <span className="text-xs font-bold text-info">{indexOf(l.id)}</span>}
                <MixedText text={l.text} />
              </button>
            )
          })}
        </div>
        <div className="space-y-2">
          {rightShuffled.map((r) => {
            const l = leftOf(r.id)
            return (
              <button
                key={r.id}
                type="button"
                disabled={locked || !activeLeft}
                onClick={() => pickRight(r.id)}
                aria-label={l ? `${stripRuby(r.text)}, пара ${indexOf(l)}` : stripRuby(r.text)}
                className={`flex min-h-12 w-full items-center gap-2 rounded-xl border-2 bg-surface px-3 text-left ${l ? 'border-info/60' : 'border-line'} ${activeLeft ? 'hover:border-gold' : ''}`}
              >
                {l && <span className="text-xs font-bold text-info">{indexOf(l)}</span>}
                <MixedText text={r.text} />
              </button>
            )
          })}
        </div>
      </div>
      <p className="text-xs text-muted" aria-live="polite">
        Пар: {pairs.length} из {left.length}
      </p>
    </div>
  )
}

function SpeakingSelf({ situation, models, mediaId, locked, submit }: InputProps & { situation: string; models: string[]; mediaId?: string }) {
  const [revealed, setRevealed] = useState(false)
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-surface p-4">
        <Markdown text={situation} />
      </div>
      <p className="text-sm text-muted">Произнесите ответ вслух. Автоматической оценки произношения нет — сравните себя с образцом.</p>
      {!revealed ? (
        <Button block onClick={() => setRevealed(true)}>
          Показать образец
        </Button>
      ) : (
        <div className="space-y-2 rounded-2xl border border-gold/40 bg-gold-soft p-4">
          <p className="text-sm font-semibold">Образец:</p>
          {models.map((m) => (
            <p key={m} className="text-lg">
              <Ruby text={m} />
            </p>
          ))}
          {mediaId && (
            <>
              <AudioPlayer mediaId={mediaId} />
              <p className="text-sm text-muted">
                Shadowing: включите запись диктора и проговаривайте вслух одновременно с ним, отставая на полслога. Повторите 2–3 раза, затем на 0,75×.
              </p>
            </>
          )}
        </div>
      )}
      {revealed && !locked && (
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Самооценка">
          <Button onClick={() => void submit({ kind: 'self', rating: 'again' })}>Не получилось</Button>
          <Button onClick={() => void submit({ kind: 'self', rating: 'hard' })}>С трудом</Button>
          <Button variant="primary" onClick={() => void submit({ kind: 'self', rating: 'good' })}>
            Получилось
          </Button>
        </div>
      )}
    </div>
  )
}

export interface ResolvedMedia {
  blob: Blob | null
  synthetic: boolean
}

/** Откуда брать медиа: по умолчанию — установленные пакеты; редактор подставляет черновик. */
export const MediaResolverContext = createContext<(id: string) => Promise<ResolvedMedia | null>>(async (id) => {
  const m = await getDb().media.get(id)
  return m ? { blob: m.blob, synthetic: m.synthetic } : null
})

/** Локальное аудио из IndexedDB. Звук только по действию пользователя. */
export function AudioPlayer({ mediaId }: { mediaId: string }) {
  const resolve = useContext(MediaResolverContext)
  const media = useLiveQuery(() => resolve(mediaId), [mediaId, resolve])
  const [rate, setRate] = useState(1)
  const audioRef = useRef<HTMLAudioElement>(null)
  const url = useMemo(() => (media?.blob ? URL.createObjectURL(media.blob) : null), [media])
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])
  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate
  }, [rate])

  if (media === undefined) return <p className="text-muted">Загрузка аудио…</p>
  if (!media || !url)
    return (
      <p role="alert" className="rounded-xl bg-bad-soft p-3 text-bad">
        Аудиофайл отсутствует. Переустановите пакет в «Настройки → Контент», когда будет сеть. Задание можно пропустить.
      </p>
    )
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-surface p-3">
      <audio ref={audioRef} src={url} controls preload="none" className="w-full" />
      <div className="flex items-center gap-2 text-sm">
        <span>Скорость:</span>
        {[0.75, 1].map((r) => (
          <Button key={r} variant={rate === r ? 'primary' : 'secondary'} onClick={() => setRate(r)} className="min-h-9 px-3">
            {r}×
          </Button>
        ))}
        {media.synthetic && <Badge>синтезированный голос</Badge>}
      </div>
    </div>
  )
}
