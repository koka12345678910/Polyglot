/** Базовые UI-компоненты: кнопки ≥44px, карточки, состояния loading/empty/error. */
import type { ComponentPropsWithRef, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-gold text-on-gold hover:brightness-110 font-semibold',
  secondary: 'bg-surface-2 text-ink border border-line hover:border-gold',
  ghost: 'text-ink hover:bg-surface-2',
  danger: 'bg-bad-soft text-bad border border-bad/40 hover:border-bad',
}

export function Button({
  variant = 'secondary',
  className = '',
  block,
  ...props
}: ComponentPropsWithRef<'button'> & { variant?: Variant; block?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-base transition disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${block ? 'w-full' : ''} ${className}`}
    />
  )
}

export function LinkButton({ to, variant = 'secondary', className = '', children }: { to: string; variant?: Variant; className?: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-base no-underline transition ${VARIANTS[variant]} ${className}`}
    >
      {children}
    </Link>
  )
}

export function Card({ children, className = '', as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' | 'li' }) {
  return <As className={`rounded-2xl border border-line bg-surface p-4 ${className}`}>{children}</As>
}

export function Page({ title, children, back, actions }: { title: string; children: ReactNode; back?: boolean | string; actions?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4">
      <header className="mb-4 flex min-h-11 items-center gap-2">
        {back && (
          <button
            type="button"
            onClick={() => (typeof back === 'string' ? navigate(back) : navigate(-1))}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-xl hover:bg-surface-2"
            aria-label="Назад"
          >
            ←
          </button>
        )}
        <h1 className="flex-1 text-2xl font-bold tracking-tight">{title}</h1>
        {actions}
      </header>
      <div className="space-y-4">{children}</div>
    </main>
  )
}

export function ProgressBar({ value, max = 100, label, className = '' }: { value: number; max?: number; label: string; className?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      className={`h-2.5 w-full overflow-hidden rounded-full bg-surface-2 ${className}`}
    >
      <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'gold' | 'ok' | 'bad' | 'draft' }) {
  const tones = {
    neutral: 'bg-surface-2 text-muted border-line',
    gold: 'bg-gold-soft text-gold border-gold/40',
    ok: 'bg-ok-soft text-ok border-ok/40',
    bad: 'bg-bad-soft text-bad border-bad/40',
    draft: 'bg-surface-2 text-muted border-dashed border-muted',
  }
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
}

export function Loading({ label = 'Загрузка…' }: { label?: string }) {
  return (
    <div role="status" className="py-10 text-center text-muted">
      {label}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line p-6 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-2 text-muted">{children}</div>}
    </div>
  )
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-bad/50 bg-bad-soft p-3 text-bad">
      <span className="font-semibold">Ошибка: </span>
      {children}
    </div>
  )
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'ok' | 'warn' }) {
  const t = { info: 'border-line bg-surface-2', ok: 'border-ok/50 bg-ok-soft', warn: 'border-gold/50 bg-gold-soft' }[tone]
  return (
    <div role="status" className={`rounded-xl border p-3 ${t}`}>
      {children}
    </div>
  )
}

export function DraftBadge({ status }: { status?: string }) {
  if (status !== 'draft') return null
  return <Badge tone="draft">черновик · не проверено</Badge>
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  )
}

export const inputClass =
  'min-h-11 w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-base text-ink placeholder:text-muted focus:border-gold focus:outline-none'
