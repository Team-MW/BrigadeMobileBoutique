// Étiquettes de vente des smartphones en vitrine : formulaire, aperçu PDF en direct, impression.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useShop } from '@/context/ShopContext'
import Header from '@/components/Header'
import { AmountInput } from '@/components/documents/ui'
import { loadLogo } from '@/lib/pdfBrand'
import { parseImei, formatImei, lookupTac, loadDevicesCached, searchDevices, matchDevice, guessBrand } from '@/lib/imei'
import {
  GRADES, FEATURES, CAPACITIES, COLORS, WARRANTIES, LABEL_FORMATS, emptyLabel, labelReady, buildLabelPdf, labelFileName,
  loadMonoLogo, loadLabelFormat, saveLabelFormat, loadRecentLabels, saveRecentLabel, removeRecentLabel, priceText, splitCapacity, colorIn,
} from '@/lib/phoneLabel'
import {
  Tag, Download, Printer, RotateCcw, ScanLine, Smartphone, Euro, History, Loader2, AlertTriangle, Search, X, Repeat, Check,
  BadgeCheck, Sparkles,
} from 'lucide-react'

const inputCls = 'w-full bg-background border border-input rounded-xl px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all'
const chipCls = (on) => `rounded-xl border px-3 py-2 text-sm font-semibold transition-all ${on
  ? 'border-primary bg-[hsl(var(--primary)/0.15)] text-foreground'
  : 'border-border text-muted-foreground hover:text-foreground hover:border-[hsl(var(--primary)/0.5)]'}`
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '')

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-muted-foreground mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground/70 mt-1">{hint}</span>}
    </label>
  )
}

function Section({ icon, title, children, aside }) {
  const Icon = icon
  return (
    <div className="bg-card border border-border/50 rounded-2xl shadow-sm p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
          <Icon className="w-4 h-4 text-primary" /> {title}
        </h2>
        {aside}
      </div>
      {children}
    </div>
  )
}

const TAC_SOURCE = { import: 'base TAC', manuel: 'appris en boutique', historique: 'appris en boutique', 'imei.org': 'imei.org' }

export default function Etiquettes() {
  const { sales } = useShop()
  const [label, setLabel] = useState(emptyLabel)
  const [format, setFormat] = useState(loadLabelFormat)
  const [recent, setRecent] = useState(loadRecentLabels)
  const [logos, setLogos] = useState(null)
  const [devices, setDevices] = useState([])
  const [tac, setTac] = useState(null) // { imei, status: found | unknown | error, row }
  const [modelFocus, setModelFocus] = useState(false)
  const [rachatQuery, setRachatQuery] = useState('')
  const [preview, setPreview] = useState({ url: null, hidden: [], error: '' })
  const iframeRef = useRef(null)

  const set = (field) => (e) => setLabel((l) => ({ ...l, [field]: e.target.value }))
  const patch = (p) => setLabel((l) => ({ ...l, ...p }))
  const toggleFeature = (id) => setLabel((l) => ({
    ...l, features: l.features.includes(id) ? l.features.filter((f) => f !== id) : [...l.features, id],
  }))

  // Logos (noir et blanc pour le thermique, couleur pour la carte) et catalogue des modèles.
  useEffect(() => {
    let alive = true
    Promise.all([loadMonoLogo(), loadLogo()]).then(([mono, color]) => {
      if (alive) setLogos({ mono: mono || undefined, color: color ? { ...color, format: 'JPEG' } : undefined })
    })
    loadDevicesCached().then((d) => { if (alive) setDevices(d) }).catch(() => {})
    return () => { alive = false }
  }, [])

  // Aperçu PDF régénéré à chaque changement (avec un léger délai pendant la saisie).
  useEffect(() => {
    if (!logos) return undefined
    let cancelled = false
    let url = null
    const t = setTimeout(() => {
      try {
        const { pdf, hidden } = buildLabelPdf(label, format, logos)
        if (cancelled) return
        url = URL.createObjectURL(pdf.output('blob'))
        setPreview({ url, hidden, error: '' })
      } catch (err) {
        console.error('Étiquette :', err)
        if (!cancelled) setPreview((p) => ({ ...p, error: err.message || 'Erreur PDF' }))
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1500)
    }
  }, [label, format, logos])

  // IMEI : modèle retrouvé par son code TAC (8 premiers chiffres), comme dans Magic IMEI.
  const parsed = useMemo(() => parseImei(label.imei), [label.imei])
  useEffect(() => {
    if (!parsed.ok) return undefined
    let alive = true
    const t = setTimeout(async () => {
      try {
        const row = await lookupTac(parsed.tac)
        if (!alive) return
        setTac(row ? { imei: parsed.imei, status: 'found', row } : { imei: parsed.imei, status: 'unknown' })
        // Champs encore vides : on les remplit avec le modèle reconnu.
        if (row) setLabel((l) => (l.model.trim() ? l : { ...l, brand: row.brand || l.brand, model: row.model || '' }))
      } catch {
        if (alive) setTac({ imei: parsed.imei, status: 'error' })
      }
    }, 300)
    return () => { alive = false; clearTimeout(t) }
  }, [parsed])
  const tacNow = parsed.ok && tac?.imei === parsed.imei ? tac : null
  const tacOther = tacNow?.status === 'found' && tacNow.row.model && tacNow.row.model !== label.model.trim()

  const brands = useMemo(() => [...new Set(devices.map((d) => d.brand))].sort((a, b) => a.localeCompare(b)), [devices])
  const suggestions = useMemo(() => {
    const q = label.model.trim()
    if (!modelFocus || !q) return []
    const list = searchDevices(devices, q, brands.includes(label.brand.trim()) ? label.brand.trim() : '').slice(0, 7)
    return list.some((d) => d.name === q) ? [] : list
  }, [devices, brands, label.model, label.brand, modelFocus])

  // Téléphones rachetés (fiches « Rachat ») : on reprend le modèle, la capacité et l'IMEI.
  const rachats = useMemo(() => {
    const q = rachatQuery.trim().toLowerCase()
    return sales
      .filter((s) => s.type === 'Rachat')
      .filter((s) => !q || [s.phone, s.imei, s.client].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 6)
  }, [sales, rachatQuery])
  const fromRachat = (s) => {
    const { model, capacity } = splitCapacity(s.phone)
    const color = colorIn(model)
    const bare = color ? model.replace(new RegExp(color, 'i'), ' ').replace(/\s+/g, ' ').trim() : model
    const d = matchDevice(devices, bare)
    setLabel((l) => ({
      ...l,
      brand: d?.brand || guessBrand(devices, bare) || l.brand,
      model: d?.name || bare,
      capacity: capacity || l.capacity,
      color: color || l.color,
      imei: s.imei ? String(s.imei).replace(/\D/g, '') : l.imei,
    }))
    setRachatQuery('')
  }

  const ready = labelReady(label)
  const f = LABEL_FORMATS[format]
  const keep = () => setRecent(saveRecentLabel(label))
  const download = () => {
    const { pdf } = buildLabelPdf(label, format, logos || {})
    pdf.save(labelFileName(label))
    keep()
  }
  const print = () => {
    keep()
    try {
      iframeRef.current?.contentWindow?.focus()
      iframeRef.current?.contentWindow?.print()
    } catch {
      if (preview.url) window.open(preview.url, '_blank')
    }
  }
  const pickFormat = (id) => { setFormat(id); saveLabelFormat(id) }
  const reset = () => {
    if (label.model.trim() && !window.confirm('Effacer le formulaire pour une nouvelle étiquette ?')) return
    setLabel(emptyLabel())
    setTac(null)
  }

  return (
    <div className="flex flex-col min-h-screen">
      <Header title="Étiquettes" subtitle="Étiquette de vente des smartphones en vitrine" />

      <div className="p-4 md:p-6 grid grid-cols-1 xl:grid-cols-5 gap-6 max-w-[1500px] w-full mx-auto">
        {/* ---------- Formulaire ---------- */}
        <div className="xl:col-span-3 space-y-5">
          <div className="rounded-2xl p-5 bg-gradient-to-br from-[#16325c] to-[#1f4a85] text-white shadow-lg relative overflow-hidden">
            <div className="absolute -right-6 -top-6 w-28 h-28 rounded-full bg-yellow-400/20 blur-2xl" />
            <div className="flex items-center gap-4 relative">
              <img src="/logo.png" alt="" className="w-14 h-14 rounded-xl object-cover bg-slate-700" />
              <div>
                <p className="text-lg font-extrabold flex items-center gap-2"><Tag className="w-5 h-5 text-yellow-300" /> Étiquette de vente</p>
                <p className="text-xs text-sky-200">Prix en gros, modèle, caractéristiques, grade et logo. L'aperçu se met à jour en direct.</p>
              </div>
            </div>
          </div>

          <Section icon={ScanLine} title="Identifier le téléphone">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="IMEI (facultatif)" hint="Composez *#06# sur le téléphone. Le modèle est retrouvé tout seul.">
                <input
                  value={label.imei}
                  onChange={set('imei')}
                  inputMode="numeric"
                  className={`${inputCls} font-mono`}
                  placeholder="15 chiffres"
                />
              </Field>
              <div className="text-sm md:pt-6 space-y-2">
                {!label.imei.trim() && <p className="text-xs text-muted-foreground">Sans IMEI, remplissez simplement le modèle ci-dessous.</p>}
                {label.imei.trim() && !parsed.ok && label.imei.replace(/\D/g, '').length >= 14 && (
                  <p className="text-xs text-amber-500 font-semibold flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> {parsed.error}</p>
                )}
                {parsed.ok && !tacNow && <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Recherche du modèle…</p>}
                {tacNow?.status === 'found' && (
                  <p className="text-xs text-emerald-500 font-semibold flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" /> {tacNow.row.brand} {tacNow.row.model}
                    <span className="font-normal text-muted-foreground">({TAC_SOURCE[tacNow.row.source] || tacNow.row.source})</span>
                  </p>
                )}
                {tacOther && (
                  <button type="button" onClick={() => patch({ brand: tacNow.row.brand || label.brand, model: tacNow.row.model })} className={chipCls(false)}>
                    Utiliser « {tacNow.row.model} »
                  </button>
                )}
                {tacNow?.status === 'unknown' && <p className="text-xs text-muted-foreground">Modèle inconnu pour ce code : saisissez-le ci-dessous.</p>}
                {tacNow?.status === 'error' && <p className="text-xs text-amber-500">Recherche impossible pour l'instant (connexion ?).</p>}
                {parsed.ok && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                    <input type="checkbox" checked={label.showImei} onChange={(e) => patch({ showImei: e.target.checked })} />
                    Imprimer l'IMEI ({formatImei(parsed.imei)}) sur l'étiquette
                  </label>
                )}
              </div>
            </div>

            {sales.some((s) => s.type === 'Rachat') && (
              <div className="pt-1 space-y-2">
                <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5"><Repeat className="w-3.5 h-3.5" /> Ou reprendre un téléphone racheté</p>
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input value={rachatQuery} onChange={(e) => setRachatQuery(e.target.value)} className={`${inputCls} pl-9`} placeholder="Modèle, IMEI ou nom du vendeur…" />
                </div>
                <ul className="divide-y divide-border/50 rounded-xl border border-border/50 overflow-hidden">
                  {rachats.map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => fromRachat(s)} className="w-full text-left px-3.5 py-2 hover:bg-[hsl(var(--primary)/0.06)] transition-colors">
                        <p className="text-sm font-bold text-foreground">{s.phone || 'Modèle non précisé'}</p>
                        <p className="text-[11px] text-muted-foreground">Racheté le {dateFr(s.date)}{s.imei ? ` · IMEI ${s.imei}` : ''}{s.client ? ` · ${s.client}` : ''}</p>
                      </button>
                    </li>
                  ))}
                  {!rachats.length && <li className="px-3.5 py-2 text-xs text-muted-foreground">Aucun rachat trouvé.</li>}
                </ul>
              </div>
            )}
          </Section>

          <Section icon={Smartphone} title="Téléphone">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field label="Marque">
                <input value={label.brand} onChange={set('brand')} list="etiquette-marques" className={inputCls} placeholder="Apple, Samsung…" />
                <datalist id="etiquette-marques">{brands.map((b) => <option key={b} value={b} />)}</datalist>
              </Field>
              <div className="md:col-span-2 relative">
                <Field label="Modèle *">
                  <input
                    value={label.model}
                    onChange={set('model')}
                    onFocus={() => setModelFocus(true)}
                    onBlur={() => setModelFocus(false)}
                    className={inputCls}
                    placeholder="Ex : iPhone 13"
                    autoComplete="off"
                  />
                </Field>
                {suggestions.length > 0 && (
                  <ul className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-border bg-card shadow-xl overflow-hidden">
                    {suggestions.map((d) => (
                      <li key={d.id}>
                        <button
                          type="button"
                          onMouseDown={(e) => { e.preventDefault(); patch({ brand: d.brand, model: d.name }); setModelFocus(false) }}
                          className="w-full text-left px-3.5 py-2 text-sm hover:bg-[hsl(var(--primary)/0.08)]"
                        >
                          <span className="font-semibold text-foreground">{d.name}</span>
                          <span className="text-muted-foreground"> · {d.brand}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <Field label="Capacité">
              <div className="flex flex-wrap gap-2">
                {CAPACITIES.map((c) => (
                  <button key={c} type="button" onClick={() => patch({ capacity: label.capacity === c ? '' : c })} className={chipCls(label.capacity === c)}>{c}</button>
                ))}
              </div>
            </Field>
            <Field label="Couleur">
              <input value={label.color} onChange={set('color')} list="etiquette-couleurs" className={inputCls} placeholder="Ex : Bleu, Minuit, Titane naturel…" />
              <datalist id="etiquette-couleurs">{COLORS.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
          </Section>

          <Section icon={BadgeCheck} title="État et grade">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {GRADES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => patch({ grade: g.id })}
                  className={`text-left rounded-xl border p-3 transition-all ${label.grade === g.id ? 'border-primary bg-[hsl(var(--primary)/0.15)]' : 'border-border hover:border-[hsl(var(--primary)/0.5)]'}`}
                >
                  <span className={`inline-flex items-center justify-center min-w-9 h-9 px-1.5 rounded-lg text-sm font-black ${label.grade === g.id ? 'bg-primary text-primary-foreground' : 'bg-secondary text-foreground'}`}>{g.short}</span>
                  <span className="block text-sm font-bold text-foreground mt-2">{g.label}</span>
                  <span className="block text-[11px] text-muted-foreground leading-snug">{g.detail}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field label="Santé de la batterie" hint={label.features.includes('batterie_neuve') ? 'Batterie neuve cochée : le pourcentage n’est pas imprimé.' : 'Réglages > Batterie (iPhone).'}>
                <div className="relative">
                  <input
                    value={label.battery}
                    onChange={(e) => patch({ battery: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
                    inputMode="numeric"
                    disabled={label.features.includes('batterie_neuve')}
                    className={`${inputCls} pr-9 disabled:opacity-50`}
                    placeholder="Ex : 89"
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                </div>
              </Field>
              <div className="md:col-span-2">
                <span className="block text-xs font-semibold text-muted-foreground mb-1.5">Points forts</span>
                <div className="flex flex-wrap gap-2">
                  {FEATURES.map((ft) => (
                    <button key={ft.id} type="button" onClick={() => toggleFeature(ft.id)} className={`${chipCls(label.features.includes(ft.id))} inline-flex items-center gap-1.5`}>
                      {label.features.includes(ft.id) && <Check className="w-3.5 h-3.5 text-primary" />} {ft.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <Field label="Autres points forts" hint="Une ligne par point fort (ex : Boîte d'origine).">
              <textarea value={label.extra} onChange={set('extra')} rows={2} className={inputCls} placeholder={"Boîte d'origine\nFacture fournie"} />
            </Field>
          </Section>

          <Section icon={Euro} title="Prix et garantie">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="Prix de vente TTC *">
                <AmountInput value={label.price} onChange={(v) => patch({ price: v })} placeholder="Ex : 349" className="text-lg font-bold" />
              </Field>
              <Field label="Garantie">
                <div className="flex flex-wrap gap-2">
                  {WARRANTIES.map((w) => (
                    <button key={w || 'aucune'} type="button" onClick={() => patch({ warranty: w })} className={chipCls(label.warranty === w)}>
                      {w ? `${w} mois` : 'Aucune'}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          </Section>
        </div>

        {/* ---------- Aperçu ---------- */}
        <div className="xl:col-span-2">
          <div className="xl:sticky xl:top-20 space-y-4">
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-card border border-border p-1">
              {Object.entries(LABEL_FORMATS).map(([id, fm]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => pickFormat(id)}
                  className={`rounded-xl px-2 py-2 text-xs font-bold transition-all ${format === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {fm.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground -mt-2 text-center">{f.hint}</p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={print}
                disabled={!ready || !preview.url}
                className="inline-flex items-center gap-2 bg-primary text-primary-foreground font-bold text-sm py-2.5 px-4 rounded-xl hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Printer className="w-4 h-4" /> Imprimer
              </button>
              <button
                onClick={download}
                disabled={!ready || !logos}
                className="inline-flex items-center gap-2 bg-card border border-border text-foreground font-semibold text-sm py-2.5 px-4 rounded-xl hover:bg-accent transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className="w-4 h-4" /> PDF
              </button>
              <button onClick={reset} className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground font-semibold text-sm py-2.5 px-3 rounded-xl transition-all">
                <RotateCcw className="w-4 h-4" /> Nouvelle
              </button>
              {ready && <span className="ml-auto text-sm font-black text-foreground tabular-nums">{priceText(label.price)}</span>}
            </div>

            {!ready && <p className="text-xs text-amber-500 font-semibold">Renseignez au minimum le modèle et le prix.</p>}
            {preview.hidden.length > 0 && (
              <p className="text-xs text-amber-500 font-semibold flex gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Pas assez de place sur ce format : {preview.hidden.map((t) => `« ${t} »`).join(', ')} {preview.hidden.length > 1 ? 'ne sont pas imprimés' : "n'est pas imprimé"}.
                  Retirez un point fort ou choisissez la carte A6.
                </span>
              </p>
            )}

            <div
              className="relative mx-auto w-full rounded-2xl overflow-hidden border border-border/50 bg-slate-200 shadow-xl"
              style={{ aspectRatio: `${f.w} / ${f.h}`, maxWidth: f.color ? 420 : 340 }}
            >
              {preview.url && (
                <iframe ref={iframeRef} src={`${preview.url}#toolbar=0&navpanes=0&view=Fit`} title="Aperçu de l'étiquette" className="w-full h-full bg-white" />
              )}
              {!preview.url && !preview.error && (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-600 gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Préparation…</div>
              )}
              {preview.error && <div className="absolute inset-0 flex items-center justify-center p-6 text-sm text-red-700 text-center">Aperçu impossible : {preview.error}</div>}
            </div>
            <p className="text-[11px] text-muted-foreground text-center">
              À l'impression, choisissez le format de papier {f.w} × {f.h} mm (ou « taille réelle »), sans marges.
            </p>

            {recent.length > 0 && (
              <div className="bg-card border border-border/50 rounded-2xl p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2"><History className="w-4 h-4 text-primary" /> Dernières étiquettes</h3>
                <ul className="divide-y divide-border/50">
                  {recent.map((r) => (
                    <li key={r.savedAt} className="flex items-center gap-2 py-2">
                      <button type="button" onClick={() => setLabel({ ...emptyLabel(), ...r })} className="flex-1 min-w-0 text-left group" title="Reprendre cette étiquette">
                        <p className="text-sm font-bold text-foreground truncate group-hover:text-primary">
                          {r.model} {r.capacity && <span className="font-normal text-muted-foreground">· {r.capacity}</span>}
                        </p>
                        <p className="text-[11px] text-muted-foreground">Grade {r.grade} · {priceText(r.price) || '—'} · {dateFr(r.savedAt)}</p>
                      </button>
                      <button type="button" onClick={() => setRecent(removeRecentLabel(r.savedAt))} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent" title="Retirer de la liste">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!recent.length && (
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 justify-center"><Sparkles className="w-3.5 h-3.5" /> Les étiquettes imprimées restent dans ce navigateur pour les réimprimer.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
