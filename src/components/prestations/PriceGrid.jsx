// Tableau de la grille tarifaire : une ligne par modèle, une colonne par prestation.
// - Lignes virtualisées (seules les lignes visibles sont dessinées) : fluide avec ~1300 modèles.
// - En-tête et colonne « Modèle » toujours visibles au défilement.
// - Le parent change la clé du composant à chaque filtre : retour en haut, saisie fermée.
// - Saisie sur place : Entrée enregistre et descend, Tab passe à droite (Maj+Tab à gauche), Échap annule.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MoreVertical, Pencil, Euro, Trash2, Plus, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { columnShortLabel, formatPrice, formatPlain, priceKey } from '@/lib/prestations'

const ROW_H = 44
const HEAD_H = 40
const OVERSCAN = 10
const MODEL_W = 270
const MODEL_W_COMPACT = 165 // téléphone : laisser la place à au moins deux colonnes de prix
const CELL_W = 118
const ADD_W = 56

const PriceCell = memo(function PriceCell({ value, state, editable, readOnly, onStart }) {
  const empty = value == null
  return (
    <button
      type="button"
      tabIndex={editable ? 0 : -1}
      disabled={!editable}
      onClick={onStart}
      className={cn(
        'w-full h-[34px] rounded-lg flex items-center justify-end px-2.5 transition-colors outline-none',
        editable && 'cursor-text hover:bg-[hsl(var(--accent))] focus-visible:ring-2 focus-visible:ring-[hsl(var(--primary))]',
        !editable && 'cursor-default',
        state === 'saving' && 'opacity-60',
        state === 'ok' && 'bg-emerald-50 ring-1 ring-emerald-400',
        state === 'error' && 'bg-red-50 ring-1 ring-red-400',
      )}
      aria-label={empty ? 'À définir' : formatPrice(value)}
    >
      {empty ? (
        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
          readOnly ? 'text-[hsl(var(--muted-foreground)/0.7)]' : 'bg-[hsl(var(--muted))] text-muted-foreground')}>À définir</span>
      ) : (
        <span className="font-semibold tabular-nums text-foreground whitespace-nowrap">{formatPrice(value)}</span>
      )}
      {state === 'ok' && <Check className="w-3.5 h-3.5 text-emerald-500 ml-1 shrink-0" />}
    </button>
  )
})

function ColumnMenu({ menu, onAction, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    const close = (e) => { if (!ref.current?.contains(e.target)) onClose() }
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    window.addEventListener('resize', onClose)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); window.removeEventListener('resize', onClose) }
  }, [onClose])
  const item = 'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left rounded-md hover:bg-[hsl(var(--accent))]'
  return (
    <div ref={ref} role="menu" style={{ position: 'fixed', top: menu.y, left: menu.x, width: 220 }}
      className="z-50 rounded-xl border border-border bg-card p-1.5 shadow-xl">
      <div className="px-3 pt-1.5 pb-2 text-xs font-semibold text-muted-foreground truncate">{menu.col.name}</div>
      <button role="menuitem" className={item} onClick={() => onAction('rename', menu.col)}><Pencil className="w-4 h-4" /> Renommer</button>
      <button role="menuitem" className={item} onClick={() => onAction('default', menu.col)}><Euro className="w-4 h-4" /> Fixer un prix par défaut</button>
      <button role="menuitem" className={cn(item, 'text-red-600')} onClick={() => onAction('remove', menu.col)}><Trash2 className="w-4 h-4" /> Retirer la colonne</button>
    </div>
  )
}

export default function PriceGrid({
  rows, columns, prices, editable, readOnly = false, showBrand, cellState,
  onCommit, onColumnAction, onAddColumn, height, compact = false,
}) {
  const scrollRef = useRef(null)
  const [range, setRange] = useState({ start: 0, end: 40 })
  const [editing, setEditingState] = useState(null) // { r, c, draft, invalid }
  const editingRef = useRef(null)
  const [menu, setMenu] = useState(null)
  const hasGroups = columns.some((c) => c.grp)
  const modelW = compact ? MODEL_W_COMPACT : MODEL_W
  const headerH = hasGroups ? HEAD_H * 2 : HEAD_H

  const setEditing = useCallback((v) => { editingRef.current = v; setEditingState(v) }, [])

  // Regroupe les colonnes consécutives d'un même groupe (« Écran ») sous un seul en-tête.
  const groups = useMemo(() => {
    const out = []
    columns.forEach((c) => {
      const last = out[out.length - 1]
      if (c.grp && last?.grp === c.grp) last.cols.push(c)
      else out.push({ grp: c.grp || null, cols: [c] })
    })
    return out
  }, [columns])

  const updateRange = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const top = Math.max(0, el.scrollTop - headerH)
    const start = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN)
    const end = Math.min(rows.length, Math.ceil((top + el.clientHeight) / ROW_H) + OVERSCAN)
    setRange((r) => (r.start === start && r.end === end ? r : { start, end }))
  }, [rows.length, headerH])

  useLayoutEffect(() => { updateRange() }, [updateRange])
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => updateRange())
    ro.observe(el)
    return () => ro.disconnect()
  }, [updateRange])

  const raf = useRef(0)
  const onScroll = () => {
    if (menu) setMenu(null)
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(updateRange)
  }

  const ensureVisible = (r, c) => {
    const el = scrollRef.current
    if (!el) return
    const rowTop = r * ROW_H
    if (rowTop < el.scrollTop) el.scrollTop = rowTop
    else if (headerH + rowTop + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = headerH + rowTop + ROW_H - el.clientHeight
    const colLeft = modelW + c * CELL_W
    if (colLeft < el.scrollLeft + modelW) el.scrollLeft = colLeft - modelW
    else if (colLeft + CELL_W > el.scrollLeft + el.clientWidth) el.scrollLeft = colLeft + CELL_W - el.clientWidth
    updateRange()
  }

  const startEdit = (r, c) => {
    if (!editable) return
    const v = prices.get(priceKey(rows[r].id, columns[c].id))
    setEditing({ r, c, draft: v == null ? '' : formatPlain(v), invalid: false })
    ensureVisible(r, c)
  }

  const finish = (move) => {
    const e = editingRef.current
    if (!e) return
    const ok = onCommit(rows[e.r], columns[e.c], e.draft)
    if (!ok) {
      if (move) { setEditing({ ...e, invalid: true }); return } // on reste sur la case
      setEditing(null) // clic ailleurs : saisie invalide abandonnée
      return
    }
    let { r, c } = e
    if (move === 'down') r += 1
    else if (move === 'right') { c += 1; if (c >= columns.length) { c = 0; r += 1 } }
    else if (move === 'left') { c -= 1; if (c < 0) { c = columns.length - 1; r -= 1 } }
    else { setEditing(null); return }
    if (r < 0 || r >= rows.length) { setEditing(null); return }
    startEdit(r, c)
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); finish('down') }
    else if (ev.key === 'Tab') { ev.preventDefault(); finish(ev.shiftKey ? 'left' : 'right') }
    else if (ev.key === 'Escape') { ev.preventDefault(); setEditing(null) }
  }

  const openMenu = (ev, col) => {
    const rect = ev.currentTarget.getBoundingClientRect()
    setMenu({ col, x: Math.max(8, Math.min(window.innerWidth - 228, rect.right - 220)), y: rect.bottom + 6 })
  }

  const width = modelW + columns.length * CELL_W + (editable ? ADD_W : 0)
  const colCount = columns.length + 1 + (editable ? 1 : 0)
  const visible = rows.slice(range.start, range.end)

  const headerCell = (col, rowSpan) => (
    <th key={col.id} rowSpan={rowSpan} scope="col"
      style={{ top: rowSpan === 1 && hasGroups ? HEAD_H : 0, height: rowSpan === 2 ? HEAD_H * 2 : HEAD_H }}
      className="sticky z-20 bg-[hsl(var(--head))] border-b border-border px-2 text-[12.5px] font-semibold text-[hsl(var(--foreground)/0.8)] align-middle">
      <div className="flex items-center justify-end gap-1">
        <span className="text-right leading-tight line-clamp-2" title={col.name}>{rowSpan === 1 ? columnShortLabel(col) : col.name}</span>
        {editable && (
          <button type="button" onClick={(e) => openMenu(e, col)} aria-label={`Options de la colonne ${col.name}`}
            className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground hover:bg-[hsl(var(--accent))] hover:text-[hsl(var(--foreground))]">
            <MoreVertical className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </th>
  )

  return (
    <div className="relative">
      <div ref={scrollRef} onScroll={onScroll} className="overflow-auto overscroll-contain rounded-b-2xl" style={{ height }}>
        <table style={{ width, tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0 }} className="text-sm">
          <colgroup>
            <col style={{ width: modelW }} />
            {columns.map((c) => <col key={c.id} style={{ width: CELL_W }} />)}
            {editable && <col style={{ width: ADD_W }} />}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={hasGroups ? 2 : 1} scope="col" style={{ height: headerH, top: 0, left: 0 }}
                className="sticky z-30 bg-[hsl(var(--head))] border-b border-r border-border px-4 text-left text-[12.5px] font-semibold text-[hsl(var(--foreground)/0.8)]">
                Modèle
              </th>
              {groups.map((g) => (g.grp
                ? <th key={`g-${g.cols[0].id}`} colSpan={g.cols.length} scope="colgroup" style={{ top: 0, height: HEAD_H }}
                    className="sticky z-20 bg-[hsl(var(--head))] border-b border-border text-center text-[12.5px] font-bold text-foreground">
                    <span className="inline-block px-3 py-0.5 rounded-full bg-[hsl(var(--accent))] text-primary">{g.grp}</span>
                  </th>
                : headerCell(g.cols[0], hasGroups ? 2 : 1)))}
              {editable && (
                <th rowSpan={hasGroups ? 2 : 1} style={{ top: 0, height: headerH }} className="sticky z-20 bg-[hsl(var(--head))] border-b border-border">
                  <button type="button" onClick={onAddColumn} title="Ajouter une colonne" aria-label="Ajouter une colonne"
                    className="mx-auto w-8 h-8 rounded-lg flex items-center justify-center text-primary border border-dashed border-[hsl(var(--primary)/0.5)] hover:bg-[hsl(var(--accent))]">
                    <Plus className="w-4 h-4" />
                  </button>
                </th>
              )}
            </tr>
            {hasGroups && (
              <tr>{groups.filter((g) => g.grp).flatMap((g) => g.cols.map((c) => headerCell(c, 1)))}</tr>
            )}
          </thead>
          <tbody>
            {range.start > 0 && <tr aria-hidden style={{ height: range.start * ROW_H }}><td colSpan={colCount} /></tr>}
            {visible.map((d, i) => {
              const r = range.start + i
              const alt = r % 2 === 1
              const bg = alt ? 'bg-[hsl(var(--row-alt))]' : 'bg-card'
              return (
                <tr key={d.id} style={{ height: ROW_H }} className="group">
                  <th scope="row" style={{ left: 0 }}
                    className={cn('sticky z-10 border-r border-b border-[hsl(var(--border)/0.6)] text-left font-normal', compact ? 'px-2.5' : 'px-4', 'group-hover:bg-[hsl(var(--row-hover))]', bg)}>
                    <div className="flex items-baseline gap-1.5 min-w-0" title={`${d.brand} ${d.name}${d.year ? ` (${d.year})` : ''}`}>
                      {showBrand && !compact && !d.name.toLowerCase().startsWith(d.brand.toLowerCase()) && (
                        <span className="text-muted-foreground shrink-0">{d.brand}</span>
                      )}
                      <span className="font-semibold text-foreground truncate">{d.name}</span>
                      {d.year && <span className="text-[11px] text-muted-foreground shrink-0">{d.year}</span>}
                    </div>
                  </th>
                  {columns.map((col, c) => {
                    const key = priceKey(d.id, col.id)
                    const isEditing = editing && editing.r === r && editing.c === c
                    return (
                      <td key={col.id} className={cn('border-b border-[hsl(var(--border)/0.6)] px-1 group-hover:bg-[hsl(var(--row-hover))]', bg)}>
                        {isEditing ? (
                          <input
                            autoFocus
                            inputMode="decimal"
                            aria-label={`Prix ${col.name} — ${d.name}`}
                            value={editing.draft}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setEditing({ ...editingRef.current, draft: e.target.value, invalid: false })}
                            onKeyDown={onKeyDown}
                            onBlur={() => { const e = editingRef.current; if (e && e.r === r && e.c === c) finish(null) }}
                            placeholder="À définir"
                            className={cn('w-full h-[34px] rounded-lg border-2 bg-card px-2 text-right font-semibold tabular-nums outline-none',
                              editing.invalid ? 'border-red-500 bg-red-50' : 'border-[hsl(var(--primary))]')}
                          />
                        ) : (
                          <PriceCell value={prices.get(key)} state={cellState.get(key)} editable={editable} readOnly={readOnly}
                            onStart={() => startEdit(r, c)} />
                        )}
                      </td>
                    )
                  })}
                  {editable && <td className={cn('border-b border-[hsl(var(--border)/0.6)] group-hover:bg-[hsl(var(--row-hover))]', bg)} />}
                </tr>
              )
            })}
            {range.end < rows.length && <tr aria-hidden style={{ height: (rows.length - range.end) * ROW_H }}><td colSpan={colCount} /></tr>}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="py-16 text-center text-muted-foreground text-sm">Aucun modèle ne correspond à ces filtres.</div>
        )}
      </div>
      {menu && <ColumnMenu menu={menu} onClose={() => setMenu(null)} onAction={(a, col) => { setMenu(null); onColumnAction(a, col) }} />}
    </div>
  )
}
