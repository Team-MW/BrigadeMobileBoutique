// Suivi des dossiers QualiRépar : bonus à déclarer à l'éco-organisme, en attente de remboursement, remboursés.
// Le dossier naît sur la fiche (Suivi des ventes, case « Bonus réparation QualiRépar »).
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useShop } from '@/context/ShopContext'
import Header from '@/components/Header'
import ImeiPhotoDialog from '@/components/ImeiPhotoDialog'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Recycle, Download, Camera, Image as ImageIcon, AlertTriangle, Search, X, Save, Loader2, Info, FileText, ExternalLink,
} from 'lucide-react'
import {
  DEFAULT_QR_SETTINGS, QR_STATUSES, ECO_ORGANISMES, loadQrSettings, saveQrSettings, categoryOf, qualireparCsv, saleRef,
} from '@/lib/qualirepar'
import { downloadText, euro, invoiceForSale } from '@/lib/documents'
import { useIsAdmin } from '@/lib/hooks'
import { localToday } from '@/lib/date'
import { cn } from '@/lib/utils'

const TABS = [['a_declarer', 'À déclarer'], ['declare', 'Déclarés'], ['rembourse', 'Remboursés'], ['refuse', 'Refusés'], ['tous', 'Tous']]
const inputCls = 'h-9 px-2.5 rounded-lg border border-border bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring'
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '')
const sum = (list) => list.reduce((t, s) => t + (Number(s.qualirepar_bonus) || 0), 0)

// Référence du dossier chez l'éco-organisme, enregistrée en quittant le champ.
function RefInput({ sale, onSave }) {
  const [value, setValue] = useState(sale.qualirepar_ref || '')
  return (
    <input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => value.trim() !== (sale.qualirepar_ref || '') && onSave(value.trim() || null)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      placeholder="N° de dossier"
      className={cn(inputCls, 'w-36 font-mono text-xs')}
      aria-label={`Référence du dossier ${saleRef(sale)}`}
    />
  )
}

// Barème (lecture pour tous, modification par l'administrateur).
function Bareme({ settings, onSaved, isAdmin }) {
  const [draft, setDraft] = useState(settings)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings)
  const setCat = (id, patch) => setDraft((d) => ({ ...d, categories: d.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
  const save = async () => {
    setBusy(true)
    setMsg('')
    try {
      onSaved(await saveQrSettings(draft))
      setMsg('Barème enregistré.')
    } catch (e) {
      setMsg(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-foreground">Barème des bonus</h2>
          <p className="text-xs text-muted-foreground">Grille officielle du {dateFr(draft.grid_date) || '—'} (label-qualirepar.fr). Seuil : montant TTC minimal de la réparation.</p>
        </div>
        {isAdmin && dirty && (
          <Button onClick={save} disabled={busy} className="gap-2 h-9">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Enregistrer
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block text-xs text-muted-foreground">N° de label QualiRépar de la boutique
          <input value={draft.label_number} disabled={!isAdmin} onChange={(e) => setDraft((d) => ({ ...d, label_number: e.target.value }))}
            placeholder={isAdmin ? 'À renseigner' : '—'} className={cn(inputCls, 'mt-1 w-full')} />
        </label>
        <label className="block text-xs text-muted-foreground">Éco-organisme
          <select value={draft.eco_organisme} disabled={!isAdmin} onChange={(e) => setDraft((d) => ({ ...d, eco_organisme: e.target.value }))} className={cn(inputCls, 'mt-1 w-full')}>
            <option value="">À choisir</option>
            {ECO_ORGANISMES.map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground border-b border-border">
              <th className="py-2 pr-3 font-semibold">Appareil</th>
              <th className="py-2 pr-3 font-semibold">Bonus</th>
              <th className="py-2 font-semibold">Seuil</th>
            </tr>
          </thead>
          <tbody>
            {draft.categories.map((c) => (
              <tr key={c.id} className="border-b border-border/60">
                <td className="py-1.5 pr-3 text-foreground">{c.label}</td>
                <td className="py-1.5 pr-3">
                  {isAdmin ? (
                    <input type="number" min="1" step="1" value={c.bonus} onChange={(e) => setCat(c.id, { bonus: Number(e.target.value) || 0 })} className={cn(inputCls, 'w-20')} aria-label={`Bonus ${c.label}`} />
                  ) : <b className="text-blue-300">{c.bonus} €</b>}
                </td>
                <td className="py-1.5">
                  {isAdmin ? (
                    <input type="number" min="0" step="1" value={c.min_invoice ?? ''} placeholder="—" onChange={(e) => setCat(c.id, { min_invoice: e.target.value === '' ? null : Number(e.target.value) })} className={cn(inputCls, 'w-24')} aria-label={`Seuil ${c.label}`} />
                  ) : <span className="text-muted-foreground">{c.min_invoice ? `${c.min_invoice} €` : '—'}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      {!isAdmin && <p className="text-[11px] text-muted-foreground">Modification réservée à l’administrateur.</p>}
    </Card>
  )
}

export default function QualiRepar() {
  const { sales, updateSale, loading, fetchData } = useShop()
  const isAdmin = useIsAdmin()
  const navigate = useNavigate()
  const [settings, setSettings] = useState(DEFAULT_QR_SETTINGS)
  const [settingsKey, setSettingsKey] = useState(0)
  const [tab, setTab] = useState('a_declarer')
  const [search, setSearch] = useState('')
  const [photoSale, setPhotoSale] = useState(null)
  const [year] = useState(() => localToday().slice(0, 4))

  useEffect(() => {
    let alive = true
    loadQrSettings().then((v) => { if (alive) { setSettings(v); setSettingsKey((k) => k + 1) } }).catch(() => {})
    return () => { alive = false }
  }, [])

  const dossiers = useMemo(() => sales.filter((s) => s.qualirepar), [sales])
  const byStatus = useMemo(() => {
    const g = { a_declarer: [], declare: [], rembourse: [], refuse: [] }
    for (const s of dossiers) (g[s.qualirepar_status] || g.a_declarer).push(s)
    return g
  }, [dossiers])
  const paidThisYear = byStatus.rembourse.filter((s) => String(s.qualirepar_paid_at || '').startsWith(year))
  const missingPhoto = dossiers.filter((s) => !s.imei_photo_path && s.qualirepar_status !== 'refuse')
  const missingImei = dossiers.filter((s) => !String(s.imei || '').trim() && s.qualirepar_status !== 'refuse')

  const q = search.trim().toLowerCase()
  const list = (tab === 'tous' ? dossiers : byStatus[tab] || [])
    .filter((s) => !q || [s.client, s.clientPhone, s.phone, s.imei, s.qualirepar_ref, saleRef(s), s.service].some((v) => String(v || '').toLowerCase().includes(q)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))

  const setStatus = (sale, status) => updateSale(sale.id, { qualirepar_status: status })
  const setRef = (sale, ref) => updateSale(sale.id, { qualirepar_ref: ref })
  const openInvoice = async (sale) => {
    try {
      navigate(`/factures?open=${await invoiceForSale(sale)}`)
    } catch (e) {
      window.alert(`Facture impossible : ${e.message}`)
    }
  }
  const exportCsv = () => downloadText(qualireparCsv(list, settings), `qualirepar_${tab}_${localToday()}.csv`)

  const kpis = [
    { key: 'a_declarer', label: 'À déclarer', count: byStatus.a_declarer.length, amount: sum(byStatus.a_declarer), cls: 'text-blue-300' },
    { key: 'declare', label: 'Déclarés, en attente', count: byStatus.declare.length, amount: sum(byStatus.declare), cls: 'text-amber-300' },
    { key: 'rembourse', label: `Remboursés en ${year}`, count: paidThisYear.length, amount: sum(paidThisYear), cls: 'text-emerald-300' },
    { key: 'refuse', label: 'Refusés', count: byStatus.refuse.length, amount: sum(byStatus.refuse), cls: 'text-red-300' },
  ]

  return (
    <div className="flex-1 flex flex-col min-h-screen overflow-y-auto">
      <Header title="QualiRépar" subtitle="Bonus réparation : dossiers à déclarer et remboursements de l’éco-organisme" />
      <main className="flex-1 p-4 md:p-6 space-y-5 animate-fade-in">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpis.map((k) => (
            <button key={k.key} type="button" onClick={() => setTab(k.key)} className="text-left">
              <Card className={cn('p-4 transition-all hover:border-[hsl(var(--primary)/0.5)]', tab === k.key && 'border-[hsl(var(--primary)/0.6)]')}>
                <p className="text-xs text-muted-foreground">{k.label}</p>
                <p className={cn('text-2xl font-bold tabular-nums', k.cls)}>{euro(k.amount)}</p>
                <p className="text-xs text-muted-foreground">{k.count} dossier{k.count > 1 ? 's' : ''}</p>
              </Card>
            </button>
          ))}
        </div>

        {(missingPhoto.length > 0 || missingImei.length > 0) && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
            <p>
              Justificatifs manquants :
              {missingPhoto.length > 0 && <> <b>{missingPhoto.length}</b> dossier{missingPhoto.length > 1 ? 's' : ''} sans photo de l’IMEI</>}
              {missingPhoto.length > 0 && missingImei.length > 0 && ','}
              {missingImei.length > 0 && <> <b>{missingImei.length}</b> sans IMEI ni n° de série</>}.
            </p>
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-border bg-secondary/50 p-1">
            {TABS.map(([k, label]) => {
              const n = k === 'tous' ? dossiers.length : byStatus[k].length
              return (
                <button key={k} type="button" onClick={() => setTab(k)}
                  className={cn('h-8 px-3 rounded-md text-sm font-semibold flex items-center gap-1.5', tab === k ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                  {label}<span className="text-[11px] font-bold rounded-full px-1.5 bg-secondary">{n}</span>
                </button>
              )
            })}
          </div>
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Client, IMEI, n° de dossier…" className={cn(inputCls, 'w-full h-10 pl-9')} />
            {search && <button type="button" onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2" aria-label="Effacer"><X className="w-3.5 h-3.5 text-muted-foreground" /></button>}
          </div>
          <Button variant="outline" onClick={exportCsv} disabled={!list.length} className="h-10 gap-2 lg:ml-auto">
            <Download className="w-4 h-4" /> Export CSV ({list.length})
          </Button>
        </div>

        <Card className="p-0 overflow-x-auto">
          {loading ? (
            <p className="p-8 text-center text-muted-foreground">Chargement…</p>
          ) : list.length === 0 ? (
            <div className="p-10 text-center space-y-2 text-muted-foreground">
              <Recycle className="w-8 h-8 mx-auto opacity-40" />
              <p>{dossiers.length ? 'Aucun dossier dans cet onglet.' : 'Aucun dossier QualiRépar pour l’instant.'}</p>
              {dossiers.length > 0 && tab !== 'tous' && (
                <Button variant="outline" onClick={() => setTab('tous')} className="h-8 text-xs">Voir tous les dossiers ({dossiers.length})</Button>
              )}
              {!dossiers.length && <p className="text-xs">Cochez « Bonus réparation QualiRépar » sur une fiche de réparation (Suivi des ventes).</p>}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border">
                  {['Date / fiche', 'Client', 'Appareil', 'Réparation', 'Bonus', 'Photo IMEI', 'Statut', 'Dossier', ''].map((h) => (
                    <th key={h} className="px-3 py-3 font-semibold whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id} className="border-b border-border/60 align-top">
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                      <div>{dateFr(s.date)}</div>
                      <div className="text-[10px] font-mono">{saleRef(s)}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-foreground">{s.client}</div>
                      {s.clientPhone && <div className="text-[11px] text-blue-400">{s.clientPhone}</div>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-foreground">{s.phone}</div>
                      <div className={cn('text-[10px] font-mono', s.imei ? 'text-muted-foreground' : 'text-red-300')}>{s.imei ? `IMEI ${s.imei}` : 'IMEI manquant'}</div>
                      <div className="text-[10px] text-muted-foreground">{categoryOf(settings, s.qualirepar_category)?.label || s.qualirepar_category}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="max-w-[180px] truncate" title={s.service}>{s.service}</div>
                      <div className="text-[11px] text-muted-foreground">{euro(s.price)} TTC · client {euro((Number(s.price) || 0) - (Number(s.qualirepar_bonus) || 0))}</div>
                    </td>
                    <td className="px-3 py-2.5 font-bold text-blue-300 whitespace-nowrap">{euro(s.qualirepar_bonus)}</td>
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={() => setPhotoSale(s)}
                        className={cn('p-2 rounded-lg border transition-all', s.imei_photo_path ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-red-500/10 text-red-400 border-red-500/40')}
                        title={s.imei_photo_path ? 'Voir la photo de l’IMEI' : 'Photo de l’IMEI manquante'}>
                        {s.imei_photo_path ? <ImageIcon className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <select value={s.qualirepar_status || 'a_declarer'} onChange={(e) => setStatus(s, e.target.value)}
                        className={cn(inputCls, 'h-8 text-xs font-bold border', QR_STATUSES[s.qualirepar_status || 'a_declarer'].cls)} aria-label={`Statut du dossier ${saleRef(s)}`}>
                        {Object.entries(QR_STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                      </select>
                      {s.qualirepar_declared_at && <div className="text-[10px] text-muted-foreground mt-1">déclaré le {dateFr(s.qualirepar_declared_at)}</div>}
                      {s.qualirepar_paid_at && <div className="text-[10px] text-emerald-400">remboursé le {dateFr(s.qualirepar_paid_at)}</div>}
                    </td>
                    <td className="px-3 py-2.5"><RefInput key={`${s.id}-${s.qualirepar_ref || ''}`} sale={s} onSave={(ref) => setRef(s, ref)} /></td>
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={() => openInvoice(s)} className="p-2 rounded-lg bg-[hsl(var(--primary)/0.1)] text-primary border border-[hsl(var(--primary)/0.3)]" title="Facture (justificatif du dossier)">
                        <FileText className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5">
          <Card className="p-5 space-y-3">
            <h2 className="font-bold text-foreground flex items-center gap-2"><Info className="w-4 h-4 text-blue-400" /> Déroulé d’un dossier</h2>
            <ol className="space-y-2 text-sm text-muted-foreground list-decimal pl-5">
              <li>Sur la fiche de réparation, cocher <b className="text-foreground">Bonus réparation QualiRépar</b> : le client paie le prix moins le bonus.</li>
              <li>Photographier l’IMEI (bouton rouge <Camera className="inline w-3.5 h-3.5 text-red-400" />) et vérifier l’IMEI saisi.</li>
              <li>Émettre la facture : elle indique le bonus déduit et le reste payé par le client.</li>
              <li>Déclarer la réparation sur la plateforme de l’éco-organisme, noter ici le n° de dossier, passer en <b className="text-amber-300">Déclaré</b>.</li>
              <li>À réception du virement, passer en <b className="text-emerald-300">Remboursé</b>.</li>
            </ol>
            <a href="https://www.label-qualirepar.fr/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
              Conditions et barème officiel <ExternalLink className="w-3 h-3" />
            </a>
          </Card>
          <Bareme key={settingsKey} settings={settings} isAdmin={isAdmin} onSaved={(v) => { setSettings(v); setSettingsKey((k) => k + 1) }} />
        </div>
      </main>

      {photoSale && <ImeiPhotoDialog sale={photoSale} onClose={() => setPhotoSale(null)} onChanged={() => fetchData({ silent: true })} />}
    </div>
  )
}
