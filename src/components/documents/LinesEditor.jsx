// Lignes d'une facture ou d'un devis : désignation, quantité, prix unitaire TTC, régime de TVA.
import { Plus, Trash2, Tags, ChevronUp, ChevronDown } from 'lucide-react'
import { computeTotals, lineTotal, euro, emptyLine } from '@/lib/documents'
import { AmountInput, inputCls, Btn } from './ui'
import { cn } from '@/lib/utils'

export default function LinesEditor({ items, onChange, onPickFromGrid, disabled }) {
  const totals = computeTotals(items)
  const set = (i, patch) => onChange(items.map((l, k) => (k === i ? { ...l, ...patch } : l)))
  const remove = (i) => onChange(items.length > 1 ? items.filter((_, k) => k !== i) : [emptyLine()])
  const move = (i, d) => {
    const j = i + d
    if (j < 0 || j >= items.length) return
    const next = [...items]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  const hasMarge = items.some((l) => l.vat_mode === 'marge')

  return (
    <div className="space-y-3">
      <div className="hidden md:grid grid-cols-[minmax(0,1fr)_56px_92px_112px_84px_52px] gap-2 px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        <span>Désignation</span><span className="text-center">Qté</span><span className="text-right">P.U. TTC</span>
        <span>TVA</span><span className="text-right">Total</span><span />
      </div>

      {items.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] md:grid-cols-[minmax(0,1fr)_56px_92px_112px_84px_52px] gap-2 items-start rounded-xl md:rounded-none border md:border-0 border-border p-3 md:p-0">
          <textarea
            rows={String(l.description || '').length > 34 ? 2 : 1}
            value={l.description}
            disabled={disabled}
            onChange={(e) => set(i, { description: e.target.value })}
            placeholder="Ex : Remplacement écran OLED iPhone 13"
            className={cn(inputCls, 'col-span-2 md:col-span-1 resize-y min-h-[42px] py-2.5')}
          />
          <label className="md:contents flex items-center gap-2 text-xs text-muted-foreground">
            <span className="md:hidden w-14">Qté</span>
            <input
              type="number" min="0" step="1" inputMode="numeric"
              value={l.quantity}
              disabled={disabled}
              onChange={(e) => set(i, { quantity: e.target.value === '' ? '' : Number(e.target.value) })}
              className={cn(inputCls, 'text-center px-2 w-20 md:w-auto')}
            />
          </label>
          <label className="md:contents flex items-center gap-2 text-xs text-muted-foreground col-span-2 md:col-span-1">
            <span className="md:hidden w-14">Prix TTC</span>
            <AmountInput value={l.price} disabled={disabled} onChange={(v) => set(i, { price: v })} placeholder="0,00" />
          </label>
          <label className="md:contents flex items-center gap-2 text-xs text-muted-foreground col-span-2 md:col-span-1">
            <span className="md:hidden w-14">TVA</span>
            <select
              value={l.vat_mode || 'normal'}
              disabled={disabled}
              onChange={(e) => set(i, { vat_mode: e.target.value })}
              className={cn(inputCls, 'px-2.5')}
              title="Biens d’occasion : téléphone acheté à un particulier puis revendu (TVA sur la marge, non affichée)."
            >
              <option value="normal">TVA 20 %</option>
              <option value="marge">Occasion</option>
            </select>
          </label>
          <div className="flex items-center md:justify-end h-[42px] text-sm font-bold tabular-nums text-foreground col-span-1">
            <span className="md:hidden text-xs font-normal text-muted-foreground mr-2">Total</span>{euro(lineTotal(l))}
          </div>
          <div className="flex items-center justify-end gap-0.5 h-[42px]">
            {!disabled && (
              <>
                <div className="hidden md:flex flex-col">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="text-muted-foreground hover:text-foreground disabled:opacity-20" aria-label="Monter"><ChevronUp className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} className="text-muted-foreground hover:text-foreground disabled:opacity-20" aria-label="Descendre"><ChevronDown className="w-3.5 h-3.5" /></button>
                </div>
                <button type="button" onClick={() => remove(i)} className="p-2 rounded-lg text-muted-foreground hover:text-red-300 hover:bg-red-500/10" aria-label="Supprimer la ligne">
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      ))}

      {hasMarge && (
        <p className="text-[11px] text-muted-foreground">
          « Occasion » : appareil acheté à un particulier puis revendu. TVA sur la marge (art. 297 A du CGI), non affichée ; la mention légale est imprimée sur le document.
        </p>
      )}

      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <Btn size="sm" icon={Plus} onClick={() => onChange([...items, emptyLine()])}>Ligne libre</Btn>
          {onPickFromGrid && <Btn size="sm" icon={Tags} onClick={onPickFromGrid}>Depuis la grille de prix</Btn>}
          <Btn size="sm" icon={Plus} onClick={() => onChange([...items, emptyLine({ description: 'Remise', price: 0 })])}>Remise</Btn>
        </div>
      )}

      <div className="flex justify-end">
        <dl className="w-full sm:w-72 text-sm space-y-1.5 rounded-xl bg-background border border-border p-3.5">
          {(totals.total_ht !== 0 || !hasMarge) && (
            <>
              <div className="flex justify-between text-muted-foreground"><dt>Total HT</dt><dd className="tabular-nums">{euro(totals.total_ht)}</dd></div>
              <div className="flex justify-between text-muted-foreground"><dt>TVA 20 %</dt><dd className="tabular-nums">{euro(totals.total_vat)}</dd></div>
            </>
          )}
          {hasMarge && <div className="flex justify-between text-muted-foreground"><dt>Occasion (TVA sur marge)</dt><dd className="tabular-nums">{euro(totals.total_marge)}</dd></div>}
          <div className="flex justify-between pt-1.5 border-t border-border text-base font-extrabold text-foreground"><dt>Total TTC</dt><dd className="tabular-nums">{euro(totals.total)}</dd></div>
        </dl>
      </div>
    </div>
  )
}
