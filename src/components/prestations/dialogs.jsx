// Fenêtres de la page Prestations : ajout de modèle / de colonne, renommage, prix par défaut,
// retrait de colonne, réglages avancés.
import { useMemo, useState } from 'react'
import { Loader2, Search, Eye, EyeOff, AlertTriangle } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { columnShortLabel, norm, parsePriceInput } from '@/lib/prestations'

function Modal({ title, description, children, onClose, onSubmit, submitLabel, busy, danger, error, wide }) {
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn('max-h-[90vh] overflow-y-auto', wide && 'max-w-2xl')}>
        <form onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit() }}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="space-y-4">{children}</div>
          {error && <p role="alert" className="mt-4 text-sm text-red-600 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Annuler</Button>
            <Button type="submit" variant={danger ? 'destructive' : 'default'} disabled={busy}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}{submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// Exécute une action asynchrone en affichant l'attente et l'erreur dans la fenêtre.
function useSubmit(action, onDone) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (...args) => {
    setBusy(true); setError('')
    try { const res = await action(...args); onDone?.(res) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return { busy, error, setError, run }
}

export function AddModelDialog({ types, brands, defaultKind, defaultBrand, exists, onSubmit, onClose }) {
  const [form, setForm] = useState({ kind: defaultKind, brand: defaultBrand || '', name: '', year: String(new Date().getFullYear()) })
  const { busy, error, setError, run } = useSubmit(onSubmit, onClose)
  const submit = () => {
    const brand = form.brand.trim(), name = form.name.trim()
    if (!brand || !name) return setError('La marque et le nom du modèle sont obligatoires.')
    const year = form.year.trim() === '' ? null : Number(form.year)
    if (year != null && (!Number.isInteger(year) || year < 1990 || year > 2100)) return setError('Année invalide.')
    if (exists(brand, name)) return setError(`Ce modèle existe déjà : ${brand} ${name}.`)
    run({ kind: form.kind, brand, name, year })
  }
  return (
    <Modal title="Ajouter un modèle" description="Le modèle apparaît aussitôt dans la grille et dans la caisse." onClose={onClose}
      onSubmit={submit} submitLabel="Ajouter" busy={busy} error={error}>
      <div className="space-y-1.5">
        <Label htmlFor="am-kind">Type d’appareil</Label>
        <select id="am-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}
          className="w-full h-10 rounded-lg border border-border bg-[hsl(var(--secondary))] px-3 text-sm">
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="am-brand">Marque</Label>
        <Input id="am-brand" list="am-brands" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Ex. Samsung" autoComplete="off" />
        <datalist id="am-brands">{brands.map((b) => <option key={b.name} value={b.name} />)}</datalist>
        <p className="text-xs text-muted-foreground">Une marque inconnue est créée automatiquement.</p>
      </div>
      <div className="grid grid-cols-[1fr_110px] gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="am-name">Nom du modèle</Label>
          <Input id="am-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex. Galaxy S26 Edge" autoFocus />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="am-year">Année</Label>
          <Input id="am-year" inputMode="numeric" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
        </div>
      </div>
    </Modal>
  )
}

export function AddColumnDialog({ typeName, onSubmit, onClose }) {
  const [name, setName] = useState('')
  const { busy, error, run } = useSubmit(onSubmit, onClose)
  return (
    <Modal title="Ajouter une colonne" description={`Nouvelle prestation pour le type « ${typeName} ».`} onClose={onClose}
      onSubmit={() => run(name)} submitLabel="Ajouter" busy={busy} error={error}>
      <div className="space-y-1.5">
        <Label htmlFor="ac-name">Nom de la prestation</Label>
        <Input id="ac-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Bouton power" autoFocus />
        <p className="text-xs text-muted-foreground">Une colonne retirée auparavant sous ce nom est rétablie avec ses prix.</p>
      </div>
    </Modal>
  )
}

export function RenameColumnDialog({ column, onSubmit, onClose }) {
  const [name, setName] = useState(columnShortLabel(column))
  const { busy, error, run } = useSubmit(onSubmit, onClose)
  return (
    <Modal title="Renommer la colonne" onClose={onClose} onSubmit={() => run(name)} submitLabel="Renommer" busy={busy} error={error}>
      <div className="space-y-1.5">
        <Label htmlFor="rc-name">Nouveau nom</Label>
        <div className="flex items-center gap-2">
          {column.grp && <span className="text-sm font-semibold text-muted-foreground shrink-0">{column.grp}</span>}
          <Input id="rc-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
      </div>
    </Modal>
  )
}

export function DefaultPriceDialog({ column, typeName, emptyCount, onSubmit, onClose }) {
  const [raw, setRaw] = useState(column.default_price != null ? String(column.default_price).replace('.', ',') : '')
  const { busy, error, setError, run } = useSubmit(onSubmit, onClose)
  const submit = () => {
    const p = parsePriceInput(raw)
    if (!p.ok || p.value == null) return setError(p.ok ? 'Indiquez un montant (0 pour gratuit).' : p.error)
    run(p.value)
  }
  return (
    <Modal title="Prix par défaut" onClose={onClose} onSubmit={submit} submitLabel="Remplir les cases vides" busy={busy} error={error}
      description={`Colonne « ${column.name} » (${typeName}). Seules les ${emptyCount} cases vides sont remplies : les prix déjà saisis ne changent pas.`}>
      <div className="space-y-1.5">
        <Label htmlFor="dp-price">Montant TTC (€)</Label>
        <Input id="dp-price" inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="Ex. 29,90" autoFocus />
        <p className="text-xs text-muted-foreground">Il sera aussi proposé pour les modèles ajoutés plus tard.</p>
      </div>
    </Modal>
  )
}

export function RemoveColumnDialog({ column, priceCount, onSubmit, onClose }) {
  const { busy, error, run } = useSubmit(onSubmit, onClose)
  return (
    <Modal title="Retirer la colonne ?" danger onClose={onClose} onSubmit={() => run()} submitLabel="Retirer" busy={busy} error={error}
      description={`La colonne « ${column.name} » contient ${priceCount} prix. Ils restent enregistrés mais ne sont plus affichés ni proposés en caisse. En recréant une colonne du même nom, ils reviennent.`} />
  )
}

export function AdvancedSettingsDialog({ types, brands, counts, onSubmit, onClose }) {
  const [hiddenTypes, setHiddenTypes] = useState(() => new Set(types.filter((t) => t.hidden).map((t) => t.id)))
  const [hiddenBrands, setHiddenBrands] = useState(() => new Set(brands.filter((b) => b.hidden).map((b) => b.name)))
  const [query, setQuery] = useState('')
  const { busy, error, run } = useSubmit(onSubmit, onClose)
  const collator = useMemo(() => new Intl.Collator('fr', { sensitivity: 'base' }), [])
  const list = useMemo(() => brands.filter((b) => (counts[b.name] || 0) > 0 && norm(b.name).includes(norm(query)))
    .sort((a, b) => collator.compare(a.name, b.name)), [brands, counts, query, collator])
  const toggle = (set, setter, key) => { const n = new Set(set); n.has(key) ? n.delete(key) : n.add(key); setter(n) }
  const submit = () => run({
    types: types.filter((t) => t.hidden !== hiddenTypes.has(t.id)).map((t) => ({ id: t.id, hidden: hiddenTypes.has(t.id) })),
    brands: brands.filter((b) => b.hidden !== hiddenBrands.has(b.name)).map((b) => ({ name: b.name, hidden: hiddenBrands.has(b.name) })),
  })
  const row = (key, label, hidden, onToggle, extra) => (
    <button key={key} type="button" onClick={onToggle}
      className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm text-left transition-colors',
        hidden ? 'border-border bg-[hsl(var(--muted))] text-muted-foreground' : 'border-[hsl(var(--primary)/0.3)] bg-card text-foreground')}>
      {hidden ? <EyeOff className="w-4 h-4 shrink-0" /> : <Eye className="w-4 h-4 shrink-0 text-primary" />}
      <span className={cn('flex-1 truncate', hidden && 'line-through')}>{label}</span>
      {extra != null && <span className="text-xs text-muted-foreground tabular-nums">{extra}</span>}
    </button>
  )
  return (
    <Modal wide title="Réglages avancés" onClose={onClose} onSubmit={submit} submitLabel="Enregistrer" busy={busy} error={error}
      description="Masquez les types d’appareils ou les marques que vous ne réparez pas. Rien n’est supprimé : les prix sont conservés et réapparaissent si vous les réaffichez.">
      <div>
        <h3 className="text-sm font-semibold mb-2">Types d’appareils</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {types.map((t) => row(t.id, t.name, hiddenTypes.has(t.id), () => toggle(hiddenTypes, setHiddenTypes, t.id)))}
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 className="text-sm font-semibold">Marques</h3>
          <span className="text-xs text-muted-foreground">{hiddenBrands.size} masquée(s)</span>
        </div>
        <div className="relative mb-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher une marque" className="pl-9" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
          {list.map((b) => row(b.name, b.name, hiddenBrands.has(b.name), () => toggle(hiddenBrands, setHiddenBrands, b.name), counts[b.name]))}
        </div>
      </div>
    </Modal>
  )
}
