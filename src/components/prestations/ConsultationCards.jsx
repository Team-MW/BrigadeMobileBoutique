// Onglet « Consultation » sur téléphone : une fiche par appareil au lieu du tableau large.
import { useState } from 'react'
import { formatPrice, priceKey } from '@/lib/prestations'

const PAGE = 30

// Le parent change la clé du composant à chaque filtre : la liste repart des 30 premières fiches.
export default function ConsultationCards({ rows, columns, prices, showBrand }) {
  const [count, setCount] = useState(PAGE)
  if (!rows.length) return <div className="py-16 text-center text-muted-foreground text-sm">Aucun modèle ne correspond à ces filtres.</div>
  return (
    <div className="space-y-3">
      {rows.slice(0, count).map((d) => {
        const priced = columns.filter((c) => prices.get(priceKey(d.id, c.id)) != null).length
        return (
          <article key={d.id} className="rounded-2xl border border-border bg-card shadow-sm p-4">
            <header className="flex items-baseline gap-2 mb-3">
              <h3 className="font-bold text-foreground leading-tight">
                {showBrand && !d.name.toLowerCase().startsWith(d.brand.toLowerCase()) && <span className="font-normal text-muted-foreground">{d.brand} </span>}
                {d.name}
              </h3>
              {d.year && <span className="text-xs text-muted-foreground">{d.year}</span>}
              <span className="ml-auto text-[11px] text-muted-foreground whitespace-nowrap">{priced}/{columns.length} prix</span>
            </header>
            <dl className="divide-y divide-[hsl(var(--border)/0.6)]">
              {columns.map((c) => {
                const v = prices.get(priceKey(d.id, c.id))
                return (
                  <div key={c.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <dt className="text-[hsl(var(--foreground)/0.8)]">{c.name}</dt>
                    <dd className={v == null ? 'text-xs text-muted-foreground' : 'font-semibold tabular-nums'}>{v == null ? 'À définir' : formatPrice(v)}</dd>
                  </div>
                )
              })}
            </dl>
          </article>
        )
      })}
      {count < rows.length && (
        <button type="button" onClick={() => setCount((n) => n + PAGE)}
          className="w-full h-11 rounded-xl border border-border bg-card text-sm font-semibold text-primary">
          Afficher plus ({rows.length - count} restants)
        </button>
      )}
    </div>
  )
}
