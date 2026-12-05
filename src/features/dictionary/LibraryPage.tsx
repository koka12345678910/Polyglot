/** Справочник всегда открыт, независимо от прогресса. Поиск по индексу, без загрузки всего словаря. */
import { useDeferredValue, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDb, searchKeysFor } from '@/data/db'
import { romajiToHiragana } from '@/domain/learning/romaji'
import { Badge, DraftBadge, Empty, inputClass, Loading, Page } from '@/shared/ui/kit'
import { Ruby } from '@/shared/ui/Ruby'

type Tab = 'words' | 'kanji' | 'grammar' | 'particles'
const TABS: { id: Tab; label: string }[] = [
  { id: 'words', label: 'Слова' },
  { id: 'kanji', label: 'Кандзи' },
  { id: 'grammar', label: 'Грамматика' },
  { id: 'particles', label: 'Частицы' },
]
const LIMIT = 100

export default function LibraryPage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'words'
  const [q, setQ] = useState('')
  const [level, setLevel] = useState<string>('')
  const query = useDeferredValue(q)
  const levels = useLiveQuery(async () => {
    const langs = await getDb().languages.toArray()
    return [...new Set(langs.flatMap((l) => l.orderedLevels))]
  }, [])

  return (
    <Page title="Библиотека">
      <div role="tablist" aria-label="Разделы библиотеки" className="grid grid-cols-4 gap-1 rounded-xl bg-surface-2 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
            className={`min-h-11 rounded-lg text-sm ${tab === t.id ? 'bg-surface font-semibold text-gold shadow' : 'text-muted'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          className={inputClass}
          placeholder="Поиск: кана, кандзи, ромадзи или по-русски"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Поиск в библиотеке"
          lang="ja"
        />
        <select className={`${inputClass} !w-24`} value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Уровень">
          <option value="">Все</option>
          {levels?.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {tab === 'words' && <WordList q={query} level={level} />}
      {tab === 'kanji' && <KanjiList q={query} level={level} />}
      {tab === 'grammar' && <GrammarList q={query} level={level} />}
      {tab === 'particles' && <ParticleList q={query} level={level} />}
    </Page>
  )
}

/** Ключи запроса: как есть + ромадзи → хирагана. */
function queryKeys(q: string): string[] {
  const t = q.trim()
  if (!t) return []
  const keys = searchKeysFor(t)
  if (/^[a-z' -]+$/i.test(t)) keys.push(...searchKeysFor(romajiToHiragana(t)))
  return [...new Set(keys)].slice(0, 4)
}

function WordList({ q, level }: { q: string; level: string }) {
  const words = useLiveQuery(async () => {
    const db = getDb()
    const keys = queryKeys(q)
    const base = keys.length ? db.words.where('searchKeys').startsWithAnyOf(keys).distinct() : db.words.orderBy('level')
    return base.filter((w) => !w.retired && (!level || w.level === level)).limit(LIMIT).toArray()
  }, [q, level])
  if (!words) return <Loading />
  if (!words.length) return <Empty title="Ничего не найдено">Установите учебный пакет или измените запрос.</Empty>
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
      {words.map((w) => (
        <li key={w.id}>
          <Link to={`/library/word/${w.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 no-underline hover:bg-surface-2">
            <span className="min-w-24 text-xl">
              <Ruby text={w.spelling !== w.reading ? `{${w.spelling}|${w.reading}}` : w.spelling} />
            </span>
            <span className="flex-1 text-sm">{w.senses.map((s) => s.ru).join('; ')}</span>
            <Badge>{w.level}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function KanjiList({ q, level }: { q: string; level: string }) {
  const kanji = useLiveQuery(async () => {
    const db = getDb()
    const keys = queryKeys(q)
    const base = keys.length ? db.kanji.where('searchKeys').startsWithAnyOf(keys).distinct() : db.kanji.orderBy('level')
    return base.filter((k) => !k.retired && (!level || k.level === level)).limit(LIMIT).toArray()
  }, [q, level])
  if (!kanji) return <Loading />
  if (!kanji.length) return <Empty title="Ничего не найдено" />
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {kanji.map((k) => (
        <li key={k.id}>
          <Link to={`/library/kanji/${k.id}`} className="block rounded-2xl border border-line bg-surface p-3 text-center no-underline hover:border-gold">
            <span lang="ja" className="ja block text-4xl">
              {k.character}
            </span>
            <span className="block truncate text-xs text-muted">{k.meaningsRu.join(', ')}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function GrammarList({ q, level }: { q: string; level: string }) {
  const items = useLiveQuery(async () => {
    const needle = q.trim().toLowerCase()
    return getDb()
      .grammar.filter((g) => !g.retired && (!level || g.level === level) && (!needle || `${g.pattern} ${g.meaningRu}`.toLowerCase().includes(needle)))
      .limit(LIMIT)
      .toArray()
  }, [q, level])
  if (!items) return <Loading />
  if (!items.length) return <Empty title="Ничего не найдено" />
  return (
    <ul className="space-y-2">
      {items.map((g) => (
        <li key={g.id}>
          <Link to={`/library/grammar/${g.id}`} className="block rounded-2xl border border-line bg-surface p-4 no-underline hover:border-gold">
            <p className="text-lg">
              <Ruby text={g.pattern} />
            </p>
            <p className="text-sm text-muted">{g.meaningRu}</p>
            <p className="mt-1 flex gap-1">
              <Badge>{g.level}</Badge>
              <DraftBadge status={g.status} />
            </p>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function ParticleList({ q, level }: { q: string; level: string }) {
  const items = useLiveQuery(async () => {
    const needle = q.trim().toLowerCase()
    return getDb()
      .particles.filter((p) => !p.retired && (!level || p.level === level) && (!needle || `${p.particle} ${p.function}`.toLowerCase().includes(needle)))
      .limit(LIMIT)
      .toArray()
  }, [q, level])
  if (!items) return <Loading />
  if (!items.length) return <Empty title="Ничего не найдено" />
  return (
    <ul className="space-y-2">
      {items.map((p) => (
        <li key={p.id}>
          <Link to={`/library/grammar/${p.id}`} className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 no-underline hover:border-gold">
            <span lang="ja" className="ja text-3xl text-gold">
              {p.particle}
            </span>
            <span className="flex-1">{p.function}</span>
            <Badge>{p.level}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  )
}
