// Liste déroulante des marques : recherche, « Toutes les marques », groupe « Favoris »,
// puis toutes les marques par ordre alphabétique (seulement celles du type d'appareil choisi).
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search, Star, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { norm } from '@/lib/prestations'

export default function BrandPicker({ brands, counts, value, onChange, className }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    setTimeout(() => inputRef.current?.focus(), 0)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  const collator = useMemo(() => new Intl.Collator('fr', { sensitivity: 'base', numeric: true }), [])
  const sorted = useMemo(() => [...brands].sort((a, b) => collator.compare(a.name, b.name)), [brands, collator])
  const q = norm(query)
  const match = (b) => !q || norm(b.name).includes(q)
  const favorites = sorted.filter((b) => b.favorite && match(b))
  const all = sorted.filter(match)

  const pick = (v) => { onChange(v); setOpen(false); setQuery('') }
  const option = (b, keyPrefix) => (
    <button key={`${keyPrefix}-${b.name}`} type="button" role="option" aria-selected={value === b.name} onClick={() => pick(b.name)}
      className={cn('w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-left hover:bg-[hsl(var(--accent))]',
        value === b.name && 'bg-[hsl(var(--accent))] text-primary font-semibold')}>
      <span className="flex-1 truncate">{b.name}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{counts[b.name] || 0}</span>
      {value === b.name && <Check className="w-4 h-4 text-primary" />}
    </button>
  )

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}
        className="w-full h-10 flex items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground hover:border-[hsl(var(--primary)/0.5)]">
        <span className="flex-1 text-left truncate">{value === 'all' ? 'Toutes les marques' : value}</span>
        <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute z-40 mt-2 w-[min(320px,90vw)] rounded-2xl border border-border bg-card shadow-xl p-2">
          <div className="relative mb-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher une marque"
              className="w-full h-9 rounded-lg border border-border bg-[hsl(var(--secondary))] pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-[hsl(var(--primary))]" />
          </div>
          <div role="listbox" className="max-h-80 overflow-y-auto pr-1">
            {!q && (
              <button type="button" role="option" aria-selected={value === 'all'} onClick={() => pick('all')}
                className={cn('w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-left hover:bg-[hsl(var(--accent))]',
                  value === 'all' && 'bg-[hsl(var(--accent))] text-primary font-semibold')}>
                <span className="flex-1">Toutes les marques</span>
                {value === 'all' && <Check className="w-4 h-4 text-primary" />}
              </button>
            )}
            {favorites.length > 0 && (
              <>
                <div className="flex items-center gap-1.5 px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  <Star className="w-3 h-3" /> Favoris
                </div>
                {favorites.map((b) => option(b, 'fav'))}
              </>
            )}
            <div className="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Toutes les marques</div>
            {all.map((b) => option(b, 'all'))}
            {all.length === 0 && <div className="px-3 py-4 text-sm text-muted-foreground">Aucune marque trouvée.</div>}
          </div>
        </div>
      )}
    </div>
  )
}
