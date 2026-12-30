// Choix d'une prestation dans la grille tarifaire (mêmes prix que la caisse et la page Prestations).
import { useEffect, useMemo, useState } from 'react'
import { Search, Tags, Plus, Check, Loader2, ArrowLeft } from 'lucide-react'
import { norm, priceKey, columnLabel } from '@/lib/prestations'
import { loadGrid, deviceLabel } from '@/lib/grid'
import { euro } from '@/lib/documents'
import { Modal, inputCls } from './ui'
import { cn } from '@/lib/utils'

const KIND_LABEL = { phone: 'Smartphone', tablet: 'Tablette', computer: 'Ordinateur', watch: 'Montre', console: 'Console' }

export default function PrestationPicker({ open, onClose, onPick }) {
  const [grid, setGrid] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [device, setDevice] = useState(null)
  const [added, setAdded] = useState([])

  useEffect(() => {
    if (!open || grid) return
    let alive = true
    loadGrid().then((g) => { if (alive) setGrid(g) }).catch((e) => { if (alive) setError(e.message || 'Grille indisponible') })
    return () => { alive = false }
  }, [open, grid])

  const matches = useMemo(() => {
    if (!grid) return []
    const words = norm(query).split(' ').filter(Boolean)
    if (!words.length) return []
    const priced = new Set()
    for (const key of grid.prices.keys()) priced.add(key.split('|')[0])
    return grid.devices
      .filter((d) => { const hay = norm(`${d.brand} ${d.name}`); return words.every((w) => hay.includes(w)) })
      .sort((a, b) => (priced.has(b.id) - priced.has(a.id)) || (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name, 'fr', { numeric: true }))
      .slice(0, 30)
  }, [grid, query])

  const columns = useMemo(() => {
    if (!grid || !device) return []
    return grid.columns
      .filter((c) => c.kind === device.kind && c.active !== false)
      .map((c) => ({ ...c, price: grid.prices.get(priceKey(device.id, c.id)) }))
  }, [grid, device])

  const close = () => { setDevice(null); setQuery(''); setAdded([]); onClose() }

  const pick = (col) => {
    const name = `${columnLabel(col)} ${deviceLabel(device)}`
    onPick({ description: name, quantity: 1, price: col.price ?? 0, vat_mode: 'normal', ref: { device_id: device.id, type_id: col.id } }, deviceLabel(device))
    setAdded((a) => [...a, `${device.id}|${col.id}`])
  }

  return (
    <Modal
      open={open}
      onClose={close}
      icon={Tags}
      size="md"
      title={device ? deviceLabel(device) : 'Ajouter depuis la grille tarifaire'}
      subtitle={device ? `${KIND_LABEL[device.kind] || ''} · cliquez sur une ou plusieurs prestations` : 'Prix TTC de la page Prestations (les mêmes que la caisse)'}
      footer={<button type="button" onClick={close} className="text-sm font-bold text-primary px-3 py-2">{added.length ? `Terminé (${added.length} ajoutée${added.length > 1 ? 's' : ''})` : 'Fermer'}</button>}
    >
      {error && <p className="text-sm text-red-300">{error}</p>}
      {!grid && !error && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Chargement de la grille…</p>}

      {grid && !device && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} className={cn(inputCls, 'pl-9')} placeholder="Modèle : iphone 13, s21, ipad 9, ps5…" />
          </div>
          {query.trim() && !matches.length && <p className="text-sm text-muted-foreground">Aucun modèle trouvé. Vous pouvez saisir la ligne à la main.</p>}
          <ul className="divide-y divide-[hsl(var(--border))] rounded-xl border border-border overflow-hidden">
            {matches.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => setDevice(d)} className="w-full text-left px-3.5 py-2.5 hover:bg-accent flex items-center gap-3">
                  <span className="text-sm font-semibold text-foreground">{deviceLabel(d)}</span>
                  <span className="text-[11px] text-muted-foreground">{KIND_LABEL[d.kind]}{d.year ? ` · ${d.year}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {grid && device && (
        <div className="space-y-3">
          <button type="button" onClick={() => setDevice(null)} className="text-xs font-bold text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
            <ArrowLeft className="w-3.5 h-3.5" /> Autre modèle
          </button>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {columns.map((c) => {
              const done = added.includes(`${device.id}|${c.id}`)
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => pick(c)}
                  className={cn('flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-all',
                    done ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-border bg-background hover:border-[hsl(var(--primary)/0.6)]')}
                >
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-foreground truncate">{columnLabel(c)}</span>
                    <span className={cn('block text-xs tabular-nums', c.price == null ? 'text-amber-300' : 'text-muted-foreground')}>
                      {c.price == null ? 'Prix à saisir' : c.price === 0 ? 'Gratuit' : euro(c.price)}
                    </span>
                  </span>
                  {done ? <Check className="w-4 h-4 text-emerald-300" /> : <Plus className="w-4 h-4 text-muted-foreground" />}
                </button>
              )
            })}
          </div>
          {!columns.length && <p className="text-sm text-muted-foreground">Aucune prestation pour ce type d’appareil.</p>}
        </div>
      )}
    </Modal>
  )
}
