/** Виджеты формы редактора, построенные по описаниям полей (descriptors.ts). */
import { useId, useMemo, useState, type ReactNode } from 'react'
import { autoLink } from '@/content/markup'
import type { EditorCollection } from '@/data/types'
import { Button, inputClass } from '@/shared/ui/kit'
import { Ruby } from '@/shared/ui/Ruby'
import { COLLECTIONS, getPath, setPath, type FieldSpec } from './descriptors'

export interface Candidate {
  id: string
  label: string
  collection: EditorCollection
  /** 'draft' — элемент этого черновика, иначе ID пакета. */
  origin: string
  spelling?: string
}

export interface FormIssue {
  path: string
  message: string
}

export interface FormCtx {
  levels: string[]
  candidates: Map<EditorCollection, Candidate[]>
  byId: Map<string, Candidate>
  issues: FormIssue[]
}

type Item = Record<string, unknown>

const issuesAt = (ctx: FormCtx, path: string) => ctx.issues.filter((i) => i.path === path || i.path.startsWith(`${path}.`))

function Label({ htmlFor, spec, children }: { htmlFor?: string; spec: FieldSpec; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {spec.label}
      </label>
      {spec.optional && <span className="text-xs text-muted">необязательно</span>}
      {children}
    </div>
  )
}

function Issues({ list, id }: { list: FormIssue[]; id?: string }) {
  if (!list.length) return null
  return (
    <ul id={id} className="space-y-0.5 text-sm text-bad">
      {list.slice(0, 5).map((i, n) => (
        <li key={n}>⚠ {i.message}</li>
      ))}
    </ul>
  )
}

/** Одно поле формы. path — путь элемента в общем дереве ошибок (для строк вложенных списков). */
export function FieldView({ spec, item, onChange, ctx, issuePath }: { spec: FieldSpec; item: Item; onChange: (next: Item) => void; ctx: FormCtx; issuePath: string }) {
  const id = useId()
  const errId = `${id}-err`
  const value = getPath(item, spec.key)
  const set = (v: unknown) => onChange(setPath(item, spec.key, v))
  const fullPath = issuePath ? `${issuePath}.${spec.key}` : spec.key
  const errs = issuesAt(ctx, fullPath)
  const help = spec.help ? <p className="text-xs text-muted">{spec.help}</p> : null
  const described = errs.length ? errId : undefined

  switch (spec.kind) {
    case 'text':
      return (
        <div className="space-y-1">
          <Label htmlFor={id} spec={spec} />
          <input
            id={id}
            className={inputClass}
            lang={spec.ja ? 'ja' : undefined}
            value={typeof value === 'string' ? value : ''}
            aria-invalid={errs.length > 0}
            aria-describedby={described}
            onChange={(e) => set(spec.optional && e.target.value === '' ? undefined : e.target.value)}
          />
          {help}
          <Issues list={errs} id={errId} />
        </div>
      )
    case 'textarea':
      return (
        <div className="space-y-1">
          <Label htmlFor={id} spec={spec} />
          <textarea
            id={id}
            rows={4}
            className={inputClass}
            lang={spec.ja ? 'ja' : undefined}
            value={typeof value === 'string' ? value : ''}
            aria-invalid={errs.length > 0}
            aria-describedby={described}
            onChange={(e) => set(spec.optional && e.target.value === '' ? undefined : e.target.value)}
          />
          {help}
          <Issues list={errs} id={errId} />
        </div>
      )
    case 'markup':
      return <MarkupField spec={spec} id={id} value={typeof value === 'string' ? value : ''} set={set} ctx={ctx} errs={errs} errId={errId} />
    case 'number':
      return (
        <div className="space-y-1">
          <Label htmlFor={id} spec={spec} />
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min={spec.min}
            max={spec.max}
            className={`${inputClass} max-w-40`}
            value={typeof value === 'number' && Number.isFinite(value) ? value : ''}
            aria-invalid={errs.length > 0}
            aria-describedby={described}
            onChange={(e) => set(e.target.value === '' ? undefined : Number(e.target.value))}
          />
          {help}
          <Issues list={errs} id={errId} />
        </div>
      )
    case 'bool':
      return (
        <div className="space-y-1">
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="h-5 w-5 accent-[var(--c-gold)]" checked={value === true} onChange={(e) => set(e.target.checked)} />
            <span className="text-sm font-medium">{spec.label}</span>
          </label>
          {help}
        </div>
      )
    case 'select': {
      const options = spec.options === 'levels' ? ctx.levels.map((l) => ({ value: l, label: l })) : spec.options
      const current = typeof value === 'string' ? value : ''
      const all = current && !options.some((o) => o.value === current) ? [...options, { value: current, label: `${current} (нет в списке)` }] : options
      return (
        <div className="space-y-1">
          <Label htmlFor={id} spec={spec} />
          <select
            id={id}
            className={inputClass}
            value={current}
            aria-invalid={errs.length > 0}
            aria-describedby={described}
            onChange={(e) => {
              const v = e.target.value
              if (spec.resets) onChange(spec.resets(v, item))
              else set(v === '' && spec.optional ? undefined : v)
            }}
          >
            {(spec.optional || !current) && <option value="">—</option>}
            {all.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {help}
          <Issues list={errs} id={errId} />
        </div>
      )
    }
    case 'checks': {
      const sel = new Set(Array.isArray(value) ? (value as string[]) : [])
      return (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{spec.label}</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {spec.options.map((o) => (
              <label key={o.value} className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--c-gold)]"
                  checked={sel.has(o.value)}
                  onChange={(e) => {
                    const next = new Set(sel)
                    if (e.target.checked) next.add(o.value)
                    else next.delete(o.value)
                    set(spec.options.map((x) => x.value).filter((v) => next.has(v)))
                  }}
                />
                <span className="text-sm">{o.label}</span>
              </label>
            ))}
          </div>
          {help}
          <Issues list={errs} />
        </fieldset>
      )
    }
    case 'lines':
      return (
        <LinesField
          id={id}
          spec={spec}
          value={Array.isArray(value) ? (value as string[]) : []}
          toText={(v) => v.join('\n')}
          parse={(t) => t.split('\n').map((s) => s.trim()).filter(Boolean)}
          set={set}
          errs={errs}
          errId={errId}
          ja={spec.ja}
        />
      )
    case 'orders': {
      const tokens = (getPath(item, spec.from) as { id: string; text: string }[] | undefined) ?? []
      return (
        <LinesField
          id={id}
          spec={{ ...spec, help: `По одному порядку на строку: коды фрагментов через пробел. Фрагменты: ${tokens.map((t) => `${t.id}=${t.text}`).join(', ') || 'нет'}` }}
          value={Array.isArray(value) ? (value as string[][]) : []}
          toText={(v) => v.map((o) => o.join(' ')).join('\n')}
          parse={(t) => t.split('\n').map((l) => l.split(/\s+/).filter(Boolean)).filter((o) => o.length)}
          set={set}
          errs={errs}
          errId={errId}
        />
      )
    }
    case 'ref':
    case 'refs':
      return <RefField spec={spec} id={id} value={value} set={set} ctx={ctx} errs={errs} errId={errId} />
    case 'rows':
      return <RowsField spec={spec} value={Array.isArray(value) ? (value as Item[]) : []} set={set} ctx={ctx} issuePath={fullPath} errs={errs} />
    case 'optionPick':
    case 'optionPicks': {
      const options = (getPath(item, spec.from) as { id: string; text: string }[] | undefined) ?? []
      const multi = spec.kind === 'optionPicks'
      const sel = new Set(multi ? ((value as string[] | undefined) ?? []) : typeof value === 'string' ? [value] : [])
      return (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{spec.label}</legend>
          {options.length === 0 && <p className="text-sm text-muted">Сначала добавьте варианты.</p>}
          {options.map((o, i) => (
            <label key={`${i}-${o.id}`} className="flex min-h-11 items-center gap-3">
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={id}
                className="h-5 w-5 accent-[var(--c-gold)]"
                checked={sel.has(o.id)}
                onChange={(e) => {
                  if (!multi) return set(o.id)
                  const next = new Set(sel)
                  if (e.target.checked) next.add(o.id)
                  else next.delete(o.id)
                  set(options.map((x) => x.id).filter((v) => next.has(v)))
                }}
              />
              <span>
                <span className="text-muted">{o.id || '?'}:</span> <Ruby text={o.text || '—'} />
              </span>
            </label>
          ))}
          <Issues list={errs} />
        </fieldset>
      )
    }
    case 'pairs': {
      const left = (getPath(item, spec.left) as { id: string; text: string }[] | undefined) ?? []
      const right = (getPath(item, spec.right) as { id: string; text: string }[] | undefined) ?? []
      const pairs = new Map(((value as [string, string][] | undefined) ?? []).map(([a, b]) => [a, b]))
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{spec.label}</legend>
          {left.map((l) => (
            <div key={l.id} className="grid grid-cols-[1fr_1fr] items-center gap-2">
              <span>
                <Ruby text={l.text || l.id} />
              </span>
              <select
                className={inputClass}
                aria-label={`Пара для ${l.text || l.id}`}
                value={pairs.get(l.id) ?? ''}
                onChange={(e) => {
                  const next = new Map(pairs)
                  if (e.target.value) next.set(l.id, e.target.value)
                  else next.delete(l.id)
                  set(left.filter((x) => next.has(x.id)).map((x) => [x.id, next.get(x.id)!]))
                }}
              >
                <option value="">—</option>
                {right.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.text || r.id}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <Issues list={errs} />
        </fieldset>
      )
    }
    case 'const':
      return (
        <div className="space-y-1">
          <p className="text-sm font-medium">{spec.label}</p>
          {help}
        </div>
      )
  }
}

function LinesField<T>({
  id,
  spec,
  value,
  toText,
  parse,
  set,
  errs,
  errId,
  ja,
}: {
  id: string
  spec: FieldSpec
  value: T
  toText: (v: T) => string
  parse: (t: string) => T
  set: (v: unknown) => void
  errs: FormIssue[]
  errId: string
  ja?: boolean
}) {
  // Локальный текст: позволяет набирать пробелы и пустые строки; родитель получает разобранное значение.
  const [text, setText] = useState(() => toText(value))
  return (
    <div className="space-y-1">
      <Label htmlFor={id} spec={spec} />
      <textarea
        id={id}
        rows={3}
        lang={ja ? 'ja' : undefined}
        className={inputClass}
        value={text}
        aria-invalid={errs.length > 0}
        aria-describedby={errs.length ? errId : undefined}
        onChange={(e) => {
          setText(e.target.value)
          set(parse(e.target.value))
        }}
      />
      {spec.help ? <p className="text-xs text-muted">{spec.help}</p> : <p className="text-xs text-muted">По одному на строку.</p>}
      <Issues list={errs} id={errId} />
    </div>
  )
}

function MarkupField({ spec, id, value, set, ctx, errs, errId }: { spec: FieldSpec; id: string; value: string; set: (v: unknown) => void; ctx: FormCtx; errs: FormIssue[]; errId: string }) {
  const [note, setNote] = useState<string | null>(null)
  const words = useMemo(() => (ctx.candidates.get('words') ?? []).filter((c) => c.spelling).map((c) => ({ id: c.id, spelling: c.spelling! })), [ctx.candidates])
  const hasJa = /[぀-ヿ一-鿿]/.test(value)
  return (
    <div className="space-y-1">
      <Label htmlFor={id} spec={spec} />
      <textarea
        id={id}
        rows={value.length > 80 ? 5 : 2}
        className={inputClass}
        value={value}
        aria-invalid={errs.length > 0}
        aria-describedby={errs.length ? errId : undefined}
        onChange={(e) => set(spec.optional && e.target.value === '' ? undefined : e.target.value)}
      />
      {spec.help && <p className="text-xs text-muted">{spec.help}</p>}
      {hasJa && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            className="min-h-9 px-2 text-sm"
            onClick={() => {
              const r = autoLink(value, words)
              set(r.text)
              setNote(r.added ? `Добавлено ссылок: ${r.added}. Проверьте каждую — формы слов и омонимы не распознаются.` : 'Новых совпадений со словарём нет.')
            }}
          >
            Связать слова со словарём
          </Button>
          {note && <span className="text-xs text-muted">{note}</span>}
        </div>
      )}
      {(value.includes('{') || value.includes('[[')) && (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm" aria-label="Предпросмотр разметки">
          <Ruby text={value} furigana />
        </p>
      )}
      <Issues list={errs} id={errId} />
    </div>
  )
}

function RefField({ spec, id, value, set, ctx, errs, errId }: { spec: FieldSpec & { targets: EditorCollection[] }; id: string; value: unknown; set: (v: unknown) => void; ctx: FormCtx; errs: FormIssue[]; errId: string }) {
  const multi = spec.kind === 'refs'
  const selected: string[] = multi ? ((value as string[] | undefined) ?? []) : typeof value === 'string' && value ? [value] : []
  const [q, setQ] = useState('')
  const pool = spec.targets.flatMap((t) => ctx.candidates.get(t) ?? [])
  const needle = q.trim().toLowerCase()
  const matches = needle
    ? pool.filter((c) => !selected.includes(c.id) && (c.id.toLowerCase().includes(needle) || c.label.toLowerCase().includes(needle))).slice(0, 8)
    : []
  const remove = (rid: string) => (multi ? set(selected.filter((x) => x !== rid)) : set(spec.optional ? undefined : ''))
  const move = (i: number, d: number) => {
    const next = [...selected]
    const j = i + d
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    set(next)
  }
  return (
    <div className="space-y-1">
      <Label htmlFor={id} spec={spec} />
      {selected.length > 0 && (
        <ul className="space-y-1">
          {selected.map((sid, i) => {
            const c = ctx.byId.get(sid)
            return (
              <li key={sid} className={`flex items-center gap-2 rounded-lg border px-2 py-1 text-sm ${c ? 'border-line' : 'border-bad text-bad'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{c ? <Ruby text={c.label} furigana={false} /> : 'нет такого элемента'}</span>
                  <span className="block truncate text-xs text-muted">
                    {sid}
                    {c && c.origin !== 'draft' ? ` · из пакета ${c.origin}` : ''}
                  </span>
                </span>
                {multi && selected.length > 1 && (
                  <>
                    <button type="button" className="min-h-9 min-w-9 rounded-lg hover:bg-surface-2" aria-label={`Выше: ${sid}`} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button type="button" className="min-h-9 min-w-9 rounded-lg hover:bg-surface-2" aria-label={`Ниже: ${sid}`} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                  </>
                )}
                <button type="button" className="min-h-9 min-w-9 rounded-lg hover:bg-surface-2" aria-label={`Убрать ${sid}`} onClick={() => remove(sid)}>
                  ×
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {(multi || selected.length === 0) && (
        <>
          <input
            id={id}
            className={inputClass}
            placeholder={`Поиск: ${spec.targets.map((t) => COLLECTIONS[t].title.toLowerCase()).join(', ')}`}
            value={q}
            aria-describedby={errs.length ? errId : undefined}
            onChange={(e) => setQ(e.target.value)}
          />
          {needle && (
            <ul className="space-y-1" aria-label="Найдено">
              {matches.length === 0 && <li className="text-sm text-muted">Ничего не найдено</li>}
              {matches.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full flex-col items-start rounded-lg border border-line px-3 py-1 text-left hover:border-gold"
                    onClick={() => {
                      set(multi ? [...selected, c.id] : c.id)
                      setQ('')
                    }}
                  >
                    <span className="text-sm">
                      <Ruby text={c.label} furigana={false} />
                    </span>
                    <span className="text-xs text-muted">
                      {c.id}
                      {c.origin !== 'draft' ? ` · ${c.origin}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {spec.help && <p className="text-xs text-muted">{spec.help}</p>}
      <Issues list={errs} id={errId} />
    </div>
  )
}

function RowsField({ spec, value, set, ctx, issuePath, errs }: { spec: FieldSpec & { kind: 'rows' }; value: Item[]; set: (v: unknown) => void; ctx: FormCtx; issuePath: string; errs: FormIssue[] }) {
  const update = (i: number, row: Item) => set(value.map((r, j) => (j === i ? row : r)))
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= value.length) return
    const next = [...value]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    set(next)
  }
  const ownErrs = errs.filter((e) => e.path === issuePath)
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{spec.label}</legend>
      {spec.help && <p className="text-xs text-muted">{spec.help}</p>}
      {value.map((row, i) => {
        const columns = typeof spec.columns === 'function' ? spec.columns(row) : spec.columns
        return (
          <div key={i} className="space-y-2 rounded-xl border border-line p-3">
            <div className="flex items-center gap-1">
              <span className="flex-1 text-xs font-semibold text-muted">
                {spec.itemLabel} {i + 1}
              </span>
              <button type="button" className="min-h-9 min-w-9 rounded-lg hover:bg-surface-2" aria-label={`${spec.itemLabel} ${i + 1}: выше`} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button type="button" className="min-h-9 min-w-9 rounded-lg hover:bg-surface-2" aria-label={`${spec.itemLabel} ${i + 1}: ниже`} onClick={() => move(i, 1)}>
                ↓
              </button>
              <button
                type="button"
                className="min-h-9 min-w-9 rounded-lg text-bad hover:bg-bad-soft"
                aria-label={`Удалить: ${spec.itemLabel} ${i + 1}`}
                onClick={() => set(value.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
            {columns.map((col) => (
              <FieldView key={col.key} spec={col} item={row} onChange={(r) => update(i, r)} ctx={ctx} issuePath={`${issuePath}.${i}`} />
            ))}
          </div>
        )
      })}
      <Button variant="ghost" onClick={() => set([...value, spec.blank()])}>
        + {spec.itemLabel}
      </Button>
      <Issues list={ownErrs} />
    </fieldset>
  )
}
