// Petits éléments d'interface communs aux factures, devis et attestations (thème sombre du logiciel).
// Les couleurs du thème passent par des valeurs arbitraires : sans bloc @theme, « bg-primary/10 » ne génère rien.
import { useEffect, useState } from 'react'
import { X, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export const inputCls = 'w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground '
  + 'placeholder:text-[hsl(var(--muted-foreground)/0.6)] focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary)/0.25)] '
  + 'focus:border-[hsl(var(--primary))] disabled:opacity-60 transition-all'

export function Field({ label, hint, children, className }) {
  return (
    <label className={cn('block min-w-0', className)}>
      <span className="block text-xs font-semibold text-muted-foreground mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-[hsl(var(--muted-foreground)/0.75)] mt-1">{hint}</span>}
    </label>
  )
}

export function Section({ icon, title, right, children, className }) {
  const Icon = icon
  return (
    <section className={cn('bg-card border border-border rounded-2xl p-4 md:p-5 space-y-4', className)}>
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
          {Icon && <Icon className="w-4 h-4 text-primary" />} {title}
        </h2>
        {right && <div className="ml-auto">{right}</div>}
      </div>
      {children}
    </section>
  )
}

const BTN = {
  primary: 'bg-primary text-primary-foreground hover:bg-[hsl(var(--primary)/0.9)] font-bold',
  outline: 'bg-card border border-border text-foreground hover:bg-accent font-semibold',
  ghost: 'text-muted-foreground hover:text-foreground hover:bg-accent font-semibold',
  success: 'bg-emerald-600 text-white hover:bg-emerald-500 font-bold',
  danger: 'bg-red-600 text-white hover:bg-red-500 font-bold',
  warning: 'bg-amber-500 text-slate-950 hover:bg-amber-400 font-bold',
}

export function Btn({ variant = 'outline', size = 'md', icon, busy, className, children, ...props }) {
  const Icon = busy ? Loader2 : icon
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'text-xs py-1.5 px-2.5' : 'text-sm py-2.5 px-4',
        BTN[variant], className,
      )}
    >
      {Icon && <Icon className={cn(size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4', busy && 'animate-spin')} />}
      {children}
    </button>
  )
}

const TONES = {
  green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  orange: 'bg-orange-500/15 text-orange-300 border-orange-500/40',
  red: 'bg-red-500/15 text-red-300 border-red-500/30',
  blue: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  violet: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  slate: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
}
export function StateBadge({ state, className }) {
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap', TONES[state.tone] || TONES.slate, className)}>
      {state.label}
    </span>
  )
}

// Fenêtre : plein écran sur mobile, centrée sur ordinateur. Échap ferme.
export function Modal({ open, onClose, title, subtitle, icon, size = 'lg', children, footer }) {
  useEffect(() => {
    if (!open) return
    const esc = (e) => { if (e.key === 'Escape') onClose?.() }
    document.addEventListener('keydown', esc)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  const Icon = icon
  const width = { sm: 'md:max-w-md', md: 'md:max-w-2xl', lg: 'md:max-w-5xl', xl: 'md:max-w-[1400px]' }[size]
  return (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={cn('relative w-full bg-card border border-border shadow-2xl flex flex-col max-h-[100dvh] md:max-h-[92vh] rounded-t-2xl md:rounded-2xl md:mx-4 animate-fade-in', width)}>
        <div className="flex items-start gap-3 px-4 md:px-6 py-4 border-b border-border">
          {Icon && <div className="mt-0.5 w-9 h-9 rounded-xl bg-[hsl(var(--primary)/0.15)] text-primary flex items-center justify-center shrink-0"><Icon className="w-5 h-5" /></div>}
          <div className="min-w-0 flex-1">
            <h2 className="text-base md:text-lg font-bold text-foreground truncate">{title}</h2>
            {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-2 -mr-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent" aria-label="Fermer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4">{children}</div>
        {footer && <div className="px-4 md:px-6 py-3 border-t border-border flex flex-wrap items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

// Confirmation simple (remplace window.confirm, illisible sur mobile).
export function ConfirmDialog({ open, title, children, confirmLabel = 'Confirmer', variant = 'primary', busy, onConfirm, onClose }) {
  return (
    <Modal open={open} onClose={busy ? undefined : onClose} title={title} size="sm" footer={(
      <>
        <Btn variant="ghost" onClick={onClose} disabled={busy}>Annuler</Btn>
        <Btn variant={variant} busy={busy} onClick={onConfirm}>{confirmLabel}</Btn>
      </>
    )}>
      <div className="text-sm text-foreground space-y-3">{children}</div>
    </Modal>
  )
}

// Saisie d'un montant en euros : garde le texte tapé (« 12, ») tant que le champ a le focus.
export function AmountInput({ value, onChange, className, ...props }) {
  const [text, setText] = useState(null)
  const shown = text ?? (value === 0 || value ? String(value).replace('.', ',') : '')
  return (
    <input
      {...props}
      inputMode="decimal"
      value={shown}
      onFocus={(e) => { setText(shown); e.target.select() }}
      onChange={(e) => {
        const raw = e.target.value
        setText(raw)
        const s = raw.replace(/[\s\u202f\u00a0€]/g, '').replace(',', '.')
        if (s === '' || s === '-') onChange(0)
        else if (/^-?\d{0,7}(\.\d{0,2})?$/.test(s)) onChange(Number(s))
      }}
      onBlur={() => setText(null)}
      className={cn(inputCls, 'text-right tabular-nums', className)}
    />
  )
}

export function Kpi({ label, value, hint, tone = 'default', icon }) {
  const Icon = icon
  const tones = {
    default: 'text-foreground',
    green: 'text-emerald-300',
    amber: 'text-amber-300',
    orange: 'text-orange-300',
    blue: 'text-sky-300',
  }
  return (
    <div className="bg-card border border-border rounded-2xl p-4 min-w-0">
      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        {Icon && <Icon className="w-3.5 h-3.5" />} <span className="truncate">{label}</span>
      </div>
      <p className={cn('mt-1.5 text-xl md:text-2xl font-extrabold tabular-nums truncate', tones[tone])}>{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{hint}</p>}
    </div>
  )
}

export function Chip({ active, onClick, children, count }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap',
        active ? 'bg-primary text-primary-foreground border-transparent' : 'bg-card text-muted-foreground border-border hover:text-foreground')}
    >
      {children}
      {count != null && <span className={cn('rounded-full px-1.5 text-[10px]', active ? 'bg-black/20' : 'bg-accent')}>{count}</span>}
    </button>
  )
}
