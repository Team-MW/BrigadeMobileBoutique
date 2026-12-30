// Page « Prestations » : grille tarifaire (lignes = modèles, colonnes = prestations), prix TTC en euros.
// Les prix sont ceux de la caisse (même base) : une modification ici est aussitôt utilisée à l'encaissement.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Smartphone, Tablet, Laptop, Watch, Gamepad2, Search, X, Plus, SlidersHorizontal, ChevronDown, Download, Upload,
  FileSpreadsheet, FileDown, Loader2, Lock, Check, AlertTriangle, LayoutGrid, BookOpen, RotateCcw,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useIsAdmin, useMediaQuery } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import {
  loadPrestations, norm, priceKey, parsePriceInput, samePrice, savePrice, addColumn, renameColumn, removeColumn,
  fillDefaultPrice, addDevice, setHidden, importPrices, deriveFamily,
} from '@/lib/prestations'
import { exportCsv, exportXlsx, downloadTemplate, fileStamp, slug } from '@/lib/prestationsIO'
import PriceGrid from '@/components/prestations/PriceGrid'
import BrandPicker from '@/components/prestations/BrandPicker'
import ConsultationCards from '@/components/prestations/ConsultationCards'
import ImportWizard from '@/components/prestations/ImportWizard'
import {
  AddModelDialog, AddColumnDialog, RenameColumnDialog, DefaultPriceDialog, RemoveColumnDialog, AdvancedSettingsDialog,
} from '@/components/prestations/dialogs'

const ICONS = { smartphone: Smartphone, tablet: Tablet, laptop: Laptop, watch: Watch, 'gamepad-2': Gamepad2 }
const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

function IoMenu({ isAdmin, onExportCsv, onExportXlsx, onTemplate, onImport }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const item = 'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm text-left hover:bg-[hsl(var(--accent))] disabled:opacity-50 disabled:hover:bg-transparent'
  const run = (fn) => () => { setOpen(false); fn() }
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className="h-10 inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold hover:border-[hsl(var(--primary)/0.5)] shadow-sm">
        <FileSpreadsheet className="w-4 h-4 text-primary" /> Importer / Exporter <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-72 rounded-2xl border border-border bg-card p-1.5 shadow-xl">
          <button role="menuitem" className={item} onClick={run(onExportCsv)}><Download className="w-4 h-4" /> Exporter la vue en CSV</button>
          <button role="menuitem" className={item} onClick={run(onExportXlsx)}><Download className="w-4 h-4" /> Exporter la vue en Excel (XLSX)</button>
          <button role="menuitem" className={item} onClick={run(onTemplate)}><FileDown className="w-4 h-4" /> Télécharger le modèle d’import (CSV)</button>
          <div className="my-1 h-px bg-[hsl(var(--border))]" />
          <button role="menuitem" className={item} onClick={run(onImport)} disabled={!isAdmin}>
            <Upload className="w-4 h-4" /> Importer un fichier (CSV, XLSX, XLS)
            {!isAdmin && <Lock className="w-3.5 h-3.5 ml-auto" />}
          </button>
        </div>
      )}
    </div>
  )
}

export default function Prestations() {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [tab, setTab] = useState('grille')
  // Choix de l'utilisateur ; les valeurs affichées (kind, brand, year) en sont déduites plus bas.
  const [kindSel, setKindSel] = useState('phone')
  const [brandSel, setBrandSel] = useState('all')
  const [yearSel, setYearSel] = useState('all')
  const [search, setSearch] = useState('')
  const [cellState, setCellState] = useState(() => new Map())
  const [pending, setPending] = useState(0)
  const [savedFlash, setSavedFlash] = useState(false)
  const flashTimer = useRef(0)
  const [toasts, setToasts] = useState([])
  const [dialog, setDialog] = useState(null)
  const isAdmin = useIsAdmin()
  const isMobile = useMediaQuery('(max-width: 767px)')

  const toast = useCallback((text, kind = 'info') => {
    const id = Math.random().toString(36).slice(2)
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000)
  }, [])

  const applyLoad = useCallback((promise) => promise.then(
    (d) => { setData(d); setLoadError('') },
    (e) => setLoadError(e.message || String(e)),
  ), [])
  const reload = useCallback(() => applyLoad(loadPrestations()), [applyLoad])
  useEffect(() => { applyLoad(loadPrestations()) }, [applyLoad])

  // ------------------------------------------------------------ vues dérivées
  const types = useMemo(() => data?.types || [], [data])
  const visibleTypes = useMemo(() => types.filter((t) => !t.hidden), [types])
  // Un type, une marque ou une année absents de la vue retombent sur la valeur par défaut.
  const kind = visibleTypes.some((t) => t.id === kindSel) ? kindSel : (visibleTypes[0]?.id ?? kindSel)
  const typeName = types.find((t) => t.id === kind)?.name || ''

  const hiddenBrands = useMemo(() => new Set((data?.brands || []).filter((b) => b.hidden).map((b) => b.name)), [data])
  const ofKind = useMemo(() => (data?.devices || []).filter((d) => d.kind === kind && !hiddenBrands.has(d.brand)), [data, kind, hiddenBrands])
  const brandCounts = useMemo(() => { const c = {}; for (const d of ofKind) c[d.brand] = (c[d.brand] || 0) + 1; return c }, [ofKind])
  const brandsForKind = useMemo(() => (data?.brands || []).filter((b) => brandCounts[b.name] > 0), [data, brandCounts])
  const brand = brandSel !== 'all' && brandCounts[brandSel] ? brandSel : 'all'

  const ofBrand = useMemo(() => (brand === 'all' ? ofKind : ofKind.filter((d) => d.brand === brand)), [ofKind, brand])
  const years = useMemo(() => [...new Set(ofBrand.map((d) => d.year).filter(Boolean))].sort((a, b) => b - a), [ofBrand])
  const year = yearSel !== 'all' && years.includes(Number(yearSel)) ? yearSel : 'all'

  const kindColumns = useMemo(() => (data?.columns || []).filter((c) => c.kind === kind && c.active).sort((a, b) => a.sort - b.sort), [data, kind])

  // Recherche : les mots qui désignent une prestation filtrent les colonnes, les autres filtrent les modèles.
  const { rowWords, colWords } = useMemo(() => {
    const words = norm(search).split(' ').filter(Boolean)
    const colW = words.filter((w) => w.length >= 3 && kindColumns.some((c) => norm(c.name).includes(w)))
    return { colWords: colW, rowWords: words.filter((w) => !colW.includes(w)) }
  }, [search, kindColumns])
  const columns = useMemo(() => (colWords.length ? kindColumns.filter((c) => colWords.some((w) => norm(c.name).includes(w))) : kindColumns), [kindColumns, colWords])

  const rows = useMemo(() => {
    const list = ofBrand.filter((d) => {
      if (year !== 'all' && d.year !== Number(year)) return false
      if (!rowWords.length) return true
      const hay = norm(`${d.brand} ${d.name} ${d.year || ''}`)
      return rowWords.every((w) => hay.includes(w))
    })
    return list.sort((a, b) => (a.year == null) - (b.year == null) || (b.year || 0) - (a.year || 0) || collator.compare(a.name, b.name))
  }, [ofBrand, year, rowWords])

  const resetKey = `${kind}|${brand}|${year}|${search}|${tab}`
  const editable = isAdmin && tab === 'grille'

  // ------------------------------------------------------------ saisie d'un prix
  const flash = (key, state) => {
    setCellState((m) => new Map(m).set(key, state))
    if (state !== 'saving') setTimeout(() => setCellState((m) => { if (m.get(key) !== state) return m; const n = new Map(m); n.delete(key); return n }), state === 'ok' ? 1200 : 2500)
  }

  const commit = (device, column, raw) => {
    const parsed = parsePriceInput(raw)
    if (!parsed.ok) { toast(parsed.error, 'error'); return false }
    const key = priceKey(device.id, column.id)
    const before = data.prices.get(key) ?? null
    if (samePrice(before, parsed.value)) return true
    const apply = (v) => setData((d) => { const prices = new Map(d.prices); if (v == null) prices.delete(key); else prices.set(key, v); return { ...d, prices } })
    apply(parsed.value)
    flash(key, 'saving')
    setPending((n) => n + 1)
    savePrice(device.id, column.id, parsed.value)
      .then(() => {
        flash(key, 'ok')
        setSavedFlash(true)
        clearTimeout(flashTimer.current)
        flashTimer.current = setTimeout(() => setSavedFlash(false), 2500)
      })
      .catch((e) => {
        apply(before)
        flash(key, 'error')
        toast(`${device.name} · ${column.name} : ${e.message} L’ancienne valeur est remise.`, 'error')
      })
      .finally(() => setPending((n) => n - 1))
    return true
  }

  // ------------------------------------------------------------ actions
  const countPrices = (col) => { let n = 0; for (const d of data.devices) if (d.kind === col.kind && data.prices.has(priceKey(d.id, col.id))) n++; return n }

  const onColumnAction = (action, col) => {
    if (action === 'remove' && countPrices(col) === 0) {
      removeColumn(col).then(() => { toast(`Colonne « ${col.name} » retirée.`, 'success'); reload() }).catch((e) => toast(e.message, 'error'))
      return
    }
    setDialog({ type: action, col })
  }

  const exportCtx = () => ({ devices: rows, columns, prices: data.prices, typeName })
  const exportName = (ext) => `prestations-${slug(typeName)}${brand !== 'all' ? `-${slug(brand)}` : ''}${year !== 'all' ? `-${year}` : ''}-${fileStamp()}.${ext}`

  const exists = (b, n) => data.devices.some((d) => norm(d.brand) === norm(b) && norm(d.name) === norm(n))

  // ------------------------------------------------------------ rendu
  if (loadError) {
    return (
      <div className="prestations-theme flex-1 min-h-screen bg-background text-foreground p-8">
        <div className="max-w-lg mx-auto mt-16 rounded-2xl bg-card border border-border shadow-sm p-6 text-center space-y-4">
          <AlertTriangle className="w-8 h-8 text-red-500 mx-auto" />
          <p className="font-semibold">Impossible de charger la grille.</p>
          <p className="text-sm text-muted-foreground">{loadError}</p>
          <button onClick={reload} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-primary text-white font-semibold"><RotateCcw className="w-4 h-4" /> Réessayer</button>
        </div>
      </div>
    )
  }

  return (
    <div className="prestations-theme flex-1 min-h-screen bg-background text-foreground">
      <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-4 sm:space-y-5">
        {/* 1. Titre et actions */}
        <header className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Prestations</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Prix de réparation TTC, partagés avec la caisse.</p>
          </div>
          <IoMenu isAdmin={isAdmin}
            onExportCsv={() => { exportCsv(exportCtx(), exportName('csv')); toast('Export CSV téléchargé.', 'success') }}
            onExportXlsx={() => exportXlsx(exportCtx(), exportName('xlsx')).then(() => toast('Export Excel téléchargé.', 'success')).catch((e) => toast(e.message, 'error'))}
            onTemplate={downloadTemplate}
            onImport={() => setDialog({ type: 'import' })} />
          <button type="button" onClick={() => (isAdmin ? setDialog({ type: 'settings' }) : toast('Réglages réservés à l’administrateur.', 'error'))}
            className="h-10 inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold hover:border-[hsl(var(--primary)/0.5)] shadow-sm">
            <SlidersHorizontal className="w-4 h-4 text-primary" /> Réglages avancés
          </button>
        </header>

        {/* 2. Onglets */}
        <div className="flex flex-wrap items-center gap-3">
          <div role="tablist" className="inline-flex rounded-xl bg-card border border-border p-1 shadow-sm">
            {[['grille', 'Grille', LayoutGrid], ['consultation', 'Consultation', BookOpen]].map(([id, label, Icon]) => (
              <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)}
                className={cn('h-9 px-4 rounded-lg text-sm font-semibold inline-flex items-center gap-2 transition-colors',
                  tab === id ? 'bg-primary text-white shadow' : 'text-muted-foreground hover:text-[hsl(var(--foreground))]')}>
                <Icon className="w-4 h-4" />{label}
              </button>
            ))}
          </div>
          <div className="text-sm" aria-live="polite">
            {pending > 0 && <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Enregistrement…</span>}
            {pending === 0 && savedFlash && <span className="inline-flex items-center gap-1.5 text-emerald-600 font-medium"><Check className="w-4 h-4" /> Enregistré</span>}
          </div>
          {tab === 'consultation' && <span className="text-sm text-muted-foreground">Lecture seule : pour retrouver vite un prix devant un client.</span>}
        </div>

        {tab === 'grille' && !isAdmin && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <Lock className="w-4 h-4 shrink-0" />
            <span className="flex-1 min-w-[200px]">Lecture seule : les prix se modifient avec le code administrateur.</span>
            <button type="button" onClick={() => supabase.auth.signOut()} className="h-9 px-3 rounded-lg bg-amber-900 text-white font-semibold">Changer de code</button>
          </div>
        )}

        {/* 3. Filtres */}
        <section aria-label="Filtres" className="rounded-2xl bg-card border border-border shadow-sm p-3 sm:p-4 space-y-3">
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {visibleTypes.map((t) => {
              const Icon = ICONS[t.icon] || Smartphone
              const n = (data?.devices || []).filter((d) => d.kind === t.id && !hiddenBrands.has(d.brand)).length
              return (
                <button key={t.id} type="button" onClick={() => { setKindSel(t.id); setBrandSel('all'); setYearSel('all') }} aria-pressed={kind === t.id}
                  className={cn('shrink-0 h-10 inline-flex items-center gap-2 rounded-xl px-4 text-sm font-semibold border transition-colors',
                    kind === t.id ? 'bg-primary border-[hsl(var(--primary))] text-white shadow' : 'bg-card border-border text-foreground hover:border-[hsl(var(--primary)/0.5)]')}>
                  <Icon className="w-4 h-4" />{t.name}
                  <span className={cn('text-xs tabular-nums', kind === t.id ? 'text-white/80' : 'text-muted-foreground')}>{n}</span>
                </button>
              )
            })}
          </div>
          <div className="grid gap-2 sm:gap-3 sm:grid-cols-[230px_190px_1fr]">
            <BrandPicker brands={brandsForKind} counts={brandCounts} value={brand} onChange={(b) => { setBrandSel(b); setYearSel('all') }} />
            <select value={year} onChange={(e) => setYearSel(e.target.value)} aria-label="Année"
              className="h-10 rounded-xl border border-border bg-card px-3 text-sm font-medium hover:border-[hsl(var(--primary)/0.5)]">
              <option value="all">Toutes les années</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un appareil ou une prestation…"
                aria-label="Rechercher un appareil ou une prestation" autoFocus={tab === 'consultation'}
                className="w-full h-10 rounded-xl border border-border bg-[hsl(var(--secondary))] pl-9 pr-9 text-sm outline-none focus:ring-2 focus:ring-[hsl(var(--primary))] focus:bg-[hsl(var(--card))]" />
              {search && (
                <button type="button" onClick={() => setSearch('')} aria-label="Effacer la recherche"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground hover:bg-[hsl(var(--accent))]">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
          {colWords.length > 0 && (
            <p className="text-xs text-muted-foreground">Colonnes affichées : <span className="font-semibold text-foreground">{columns.map((c) => c.name).join(', ')}</span></p>
          )}
        </section>

        {/* 4. Tableau */}
        {!data ? (
          <div className="rounded-2xl bg-card border border-border shadow-sm py-24 flex flex-col items-center gap-3 text-muted-foreground">
            <Loader2 className="w-7 h-7 animate-spin text-primary" /> Chargement des modèles et des prix…
          </div>
        ) : tab === 'consultation' && isMobile ? (
          <ConsultationCards key={resetKey} rows={rows} columns={columns} prices={data.prices} showBrand={brand === 'all'} />
        ) : (
          <section aria-label="Grille des prix" className="rounded-2xl bg-card border border-border shadow-sm">
            <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-border text-sm">
              <span className="font-semibold">{rows.length} modèle{rows.length > 1 ? 's' : ''}</span>
              {rows.length !== ofKind.length && <span className="text-muted-foreground">sur {ofKind.length}</span>}
              <span className="text-muted-foreground">· {columns.length} prestation{columns.length > 1 ? 's' : ''}</span>
              {editable && <span className="ml-auto text-xs text-muted-foreground hidden md:inline">Clic pour saisir · Entrée : case du dessous · Tab : case de droite · Échap : annuler · vide = « À définir »</span>}
            </div>
            {kindColumns.length === 0 ? (
              <div className="py-16 text-center text-sm text-muted-foreground space-y-3">
                <p>Aucune prestation pour ce type d’appareil.</p>
                {isAdmin && <button type="button" onClick={() => setDialog({ type: 'addColumn' })} className="h-10 px-4 rounded-xl bg-primary text-white font-semibold">Ajouter une colonne</button>}
              </div>
            ) : (
              <PriceGrid key={resetKey} rows={rows} columns={columns} prices={data.prices} editable={editable} readOnly={tab === 'consultation'}
                showBrand={brand === 'all'} cellState={cellState} onCommit={commit} onColumnAction={onColumnAction}
                onAddColumn={() => setDialog({ type: 'addColumn' })} height="max(420px, calc(100vh - 400px))" compact={isMobile} />
            )}
          </section>
        )}
        {data && tab === 'grille' && isAdmin && (
          <button type="button" onClick={() => setDialog({ type: 'addModel' })}
            className="h-11 inline-flex items-center gap-2 rounded-xl border-2 border-dashed border-[hsl(var(--primary)/0.4)] bg-card px-5 text-sm font-semibold text-primary hover:bg-[hsl(var(--accent))]">
            <Plus className="w-4 h-4" /> Ajouter un modèle
          </button>
        )}
      </div>

      {/* Notifications */}
      <div className="fixed bottom-20 md:bottom-6 right-4 z-[60] flex flex-col gap-2 max-w-[min(420px,calc(100vw-2rem))]">
        {toasts.map((t) => (
          <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
            className={cn('rounded-xl px-4 py-3 text-sm font-medium shadow-lg border flex gap-2',
              t.kind === 'error' ? 'bg-red-600 text-white border-red-700' : t.kind === 'success' ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-slate-900 text-white border-slate-900')}>
            {t.kind === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> : <Check className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>

      {/* Fenêtres */}
      {dialog?.type === 'addModel' && (
        <AddModelDialog types={visibleTypes} brands={data.brands} defaultKind={kind} defaultBrand={brand !== 'all' ? brand : ''} exists={exists}
          onClose={() => setDialog(null)}
          onSubmit={async (f) => {
            const dev = await addDevice({ ...f, family: deriveFamily(f.brand, f.name, f.kind) })
            toast(`${dev.brand} ${dev.name} ajouté.`, 'success')
            setKindSel(dev.kind); setBrandSel('all'); setYearSel('all'); setSearch(dev.name)
            await reload()
          }} />
      )}
      {dialog?.type === 'addColumn' && (
        <AddColumnDialog typeName={typeName} onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const { column, restored } = await addColumn(kind, name, data.columns)
            toast(restored ? `Colonne « ${column.name} » rétablie avec ses prix.` : `Colonne « ${column.name} » ajoutée.`, 'success')
            await reload()
          }} />
      )}
      {dialog?.type === 'rename' && (
        <RenameColumnDialog column={dialog.col} onClose={() => setDialog(null)}
          onSubmit={async (name) => { const col = await renameColumn(dialog.col, name); toast(`Colonne renommée en « ${col.name} ».`, 'success'); await reload() }} />
      )}
      {dialog?.type === 'default' && (
        <DefaultPriceDialog column={dialog.col} typeName={typeName}
          emptyCount={data.devices.filter((d) => d.kind === dialog.col.kind).length - countPrices(dialog.col)}
          onClose={() => setDialog(null)}
          onSubmit={async (price) => { const n = await fillDefaultPrice(dialog.col, price); toast(`${n} case(s) vide(s) remplie(s).`, 'success'); await reload() }} />
      )}
      {dialog?.type === 'remove' && (
        <RemoveColumnDialog column={dialog.col} priceCount={countPrices(dialog.col)} onClose={() => setDialog(null)}
          onSubmit={async () => { await removeColumn(dialog.col); toast(`Colonne « ${dialog.col.name} » retirée. Ses prix sont conservés.`, 'success'); await reload() }} />
      )}
      {dialog?.type === 'settings' && (
        <AdvancedSettingsDialog types={types} brands={data.brands}
          counts={(data.devices || []).reduce((c, d) => { c[d.brand] = (c[d.brand] || 0) + 1; return c }, {})}
          onClose={() => setDialog(null)}
          onSubmit={async ({ types: t, brands: b }) => {
            for (const x of t) await setHidden('device_types', 'id', x.id, x.hidden)
            for (const x of b) await setHidden('brands', 'name', x.name, x.hidden)
            if (t.length || b.length) toast('Réglages enregistrés.', 'success')
            await reload()
          }} />
      )}
      {dialog?.type === 'import' && (
        <ImportWizard data={data} currentKind={kind} onImport={importPrices}
          onClose={(res) => {
            setDialog(null)
            if (res) { toast(`Import terminé : ${res.added} prix ajoutés, ${res.updated} modifiés.`, 'success'); reload() }
          }} />
      )}
    </div>
  )
}
