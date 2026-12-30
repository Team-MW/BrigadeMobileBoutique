// Magic IMEI : retrouve le modèle d'un appareil à partir de son IMEI (écran cassé, téléphone verrouillé…)
// puis ouvre une fiche pré-remplie. Un modèle choisi à la main est mémorisé pour son code TAC.
import { useEffect, useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  ScanLine, Loader2, CheckCircle2, AlertTriangle, History, Search, Smartphone, RotateCcw, Sparkles, Pencil,
} from 'lucide-react'
import {
  parseImei, formatImei, lookupTac, learnTac, imeiHistory, loadDevicesCached, matchDevice, searchDevices, guessBrand,
} from '@/lib/imei'
import { cn } from '@/lib/utils'

const fieldCls = 'w-full h-10 px-3 rounded-lg border border-border bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring'
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '')

export default function MagicImei({ onClose, onCreate }) {
  const [raw, setRaw] = useState('')
  const [phase, setPhase] = useState('input') // input | loading | result
  const [error, setError] = useState('')
  const [parsed, setParsed] = useState(null)
  const [found, setFound] = useState(null)
  const [history, setHistory] = useState({ same: [], sameModel: [] })
  const [devices, setDevices] = useState([])
  const [correcting, setCorrecting] = useState(false)
  const [brand, setBrand] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(null)
  const [freeModel, setFreeModel] = useState('')
  const [fromHistory, setFromHistory] = useState(false)
  const [reuseClient, setReuseClient] = useState(true)
  const [saving, setSaving] = useState(false)

  // Échap ferme la fenêtre (sauf pendant l'enregistrement).
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  const brands = useMemo(() => [...new Set(devices.map((d) => d.brand))].sort((a, b) => a.localeCompare(b)), [devices])
  const results = useMemo(() => searchDevices(devices, query, brand), [devices, query, brand])
  // Modèle déjà saisi sur une fiche : du même appareil d'abord, sinon d'un appareil du même modèle (même TAC).
  const suggestion = useMemo(() => {
    const seen = history.same.find((r) => String(r.phone || '').trim() && !/^(non pr[ée]cis[ée]|inconnu)$/i.test(r.phone.trim()))
      || history.sameModel[0]
    if (!seen) return null
    return { sale: seen, device: matchDevice(devices, seen.phone) }
  }, [history, devices])

  const choosing = !found || correcting
  const last = history.same[0]

  const identify = async () => {
    const p = parseImei(raw)
    if (!p.ok) { setError(p.error); return }
    setError('')
    setPhase('loading')
    try {
      const [tacRow, hist] = await Promise.all([lookupTac(p.tac), imeiHistory(p.imei, p.tac)])
      if (!tacRow) setDevices(await loadDevicesCached())
      setParsed(p)
      setFound(tacRow)
      setHistory(hist)
      setReuseClient(hist.same.length > 0)
      setPhase('result')
    } catch (e) {
      setError(/fetch|network/i.test(e.message || '') ? 'Pas de connexion : réessayez.' : `Recherche impossible : ${e.message}`)
      setPhase('input')
    }
  }

  const restart = () => {
    setRaw(''); setPhase('input'); setError(''); setParsed(null); setFound(null); setHistory({ same: [], sameModel: [] })
    setCorrecting(false); setBrand(''); setQuery(''); setPicked(null); setFreeModel(''); setFromHistory(false)
  }

  const startCorrecting = async () => {
    setCorrecting(true)
    if (!devices.length) setDevices(await loadDevicesCached().catch(() => []))
  }

  const pick = (d, viaHistory = false) => {
    setPicked(d); setFreeModel(''); setFromHistory(viaHistory)
    if (d) setBrand(d.brand)
  }

  const model = choosing ? (picked?.name || freeModel.trim()) : found.model
  const create = async () => {
    if (!model) { setError('Choisissez le modèle dans la liste, ou saisissez-le.'); return }
    setSaving(true)
    setError('')
    if (choosing) {
      try {
        await learnTac({
          tac: parsed.tac,
          brand: picked?.brand || brand || guessBrand(devices, model) || 'Autre',
          model,
          deviceId: picked?.id || null,
          source: fromHistory ? 'historique' : 'manuel',
        })
      } catch (e) {
        console.warn('TAC non mémorisé :', e.message) // la fiche reste créable
      }
    }
    onCreate({
      phone: model,
      imei: parsed.imei,
      ...(reuseClient && last ? { client: last.client || '', clientPhone: last.clientphone || '', email: last.email || '' } : {}),
    })
  }

  return (
    <Dialog open onOpenChange={() => !saving && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-lg bg-[hsl(var(--primary)/0.15)] flex items-center justify-center">
              <ScanLine className="w-5 h-5 text-primary" />
            </span>
            Magic IMEI : identifier un appareil
          </DialogTitle>
        </DialogHeader>

        {phase !== 'result' ? (
          <form onSubmit={(e) => { e.preventDefault(); identify() }} className="space-y-4">
            <p className="text-sm text-muted-foreground leading-relaxed">
              Écran cassé ou téléphone verrouillé ? Saisissez l’IMEI pour retrouver le modèle et ouvrir une fiche pré-remplie.
              Il est gravé sur le tiroir SIM ou au dos, écrit sur la boîte, ou s’affiche en tapant <b className="text-foreground">*#06#</b>.
            </p>
            <div className="space-y-1.5">
              <label htmlFor="magic-imei" className="text-sm font-medium">IMEI <span className="text-muted-foreground font-normal">(15 chiffres · *#06#)</span></label>
              <input
                id="magic-imei"
                autoFocus
                inputMode="numeric"
                autoComplete="off"
                value={raw}
                onChange={(e) => { setRaw(e.target.value); setError('') }}
                placeholder="Ex. 490154203237518"
                className={cn(fieldCls, 'h-12 text-lg font-mono tracking-wider', error && 'border-red-500')}
              />
              {error && <p className="text-sm text-red-400 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
              <Button type="submit" className="gap-2" disabled={phase === 'loading'}>
                {phase === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Identifier
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4" /> IMEI valide
              </span>
              <span className="font-mono text-foreground">{formatImei(parsed.imei)}</span>
              {parsed.completed && <span className="text-xs text-muted-foreground">(clé de contrôle ajoutée)</span>}
            </div>

            {found && !correcting ? (
              <div className="rounded-xl border border-[hsl(var(--primary)/0.4)] bg-[hsl(var(--primary)/0.08)] p-4 flex items-start gap-3">
                <Smartphone className="w-8 h-8 text-primary shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">{found.brand}</p>
                  <p className="text-xl font-bold text-foreground">{found.model}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Reconnu par son code TAC {parsed.tac}
                    {found.source === 'import' ? ' (base TAC)' : ` · mémorisé le ${dateFr(found.created_at)}`}
                  </p>
                </div>
                <button type="button" onClick={startCorrecting} className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                  <Pencil className="w-3.5 h-3.5" /> Corriger
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {!found && (
                  <p className="text-sm text-muted-foreground">
                    Modèle encore inconnu pour ce code TAC ({parsed.tac}). Choisissez-le une fois : le logiciel le reconnaîtra tout seul la prochaine fois.
                  </p>
                )}
                {suggestion && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-center gap-3">
                    <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
                    <p className="flex-1 text-sm">
                      Déjà vu sur une fiche du {dateFr(suggestion.sale.date)} : <b>« {suggestion.sale.phone} »</b>
                      {suggestion.device && suggestion.device.name.toLowerCase() !== String(suggestion.sale.phone).toLowerCase() && <> (catalogue : {suggestion.device.name})</>}
                    </p>
                    <Button type="button" size="sm" variant="outline"
                      onClick={() => (suggestion.device ? pick(suggestion.device, true) : (setPicked(null), setFreeModel(suggestion.sale.phone), setFromHistory(true)))}>
                      C’est ce modèle
                    </Button>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-2">
                  <select value={brand} onChange={(e) => { setBrand(e.target.value); setPicked(null) }} className={fieldCls} aria-label="Marque">
                    <option value="">Toutes marques</option>
                    {brands.map((b) => <option key={b}>{b}</option>)}
                  </select>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Modèle : 13 pro, s22, redmi note…" className={cn(fieldCls, 'pl-9')} aria-label="Rechercher un modèle" />
                  </div>
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                  {results.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">Aucun modèle trouvé dans le catalogue.</p>
                  ) : results.map((d) => (
                    <button key={d.id} type="button" onClick={() => pick(d)}
                      className={cn('w-full text-left px-3 py-2 text-sm hover:bg-accent flex items-center justify-between gap-2', picked?.id === d.id && 'bg-[hsl(var(--primary)/0.15)]')}>
                      <span><span className="text-muted-foreground">{d.brand}</span> <b className="text-foreground">{d.name}</b></span>
                      {picked?.id === d.id ? <CheckCircle2 className="w-4 h-4 text-primary" /> : d.year ? <span className="text-xs text-muted-foreground">{d.year}</span> : null}
                    </button>
                  ))}
                </div>
                <input value={freeModel} onChange={(e) => { setFreeModel(e.target.value); setPicked(null); setFromHistory(false) }}
                  placeholder="Absent du catalogue ? Saisissez le modèle" className={fieldCls} aria-label="Modèle saisi à la main" />
              </div>
            )}

            {last && (
              <div className="rounded-xl border border-border bg-secondary/40 p-3 space-y-2">
                <p className="text-sm flex items-start gap-2">
                  <History className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                  <span>
                    Cet appareil est déjà venu ({history.same.length} fiche{history.same.length > 1 ? 's' : ''}). Dernière le {dateFr(last.date)} :
                    {' '}<b>{last.service || 'prestation'}</b>{last.client ? <> pour <b>{last.client}</b></> : null}{last.clientphone ? ` (${last.clientphone})` : ''}.
                  </span>
                </p>
                {last.client && (
                  <label className="flex items-center gap-2 text-sm cursor-pointer pl-6">
                    <input type="checkbox" checked={reuseClient} onChange={(e) => setReuseClient(e.target.checked)} className="accent-[hsl(var(--primary))]" />
                    Reprendre ce client sur la nouvelle fiche
                  </label>
                )}
              </div>
            )}

            {error && <p className="text-sm text-red-400 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</p>}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={onClose} disabled={saving} className="sm:mr-auto">Annuler</Button>
              <Button type="button" variant="outline" onClick={restart} className="gap-2" disabled={saving}>
                <RotateCcw className="w-4 h-4" /> Autre IMEI
              </Button>
              <Button type="button" onClick={create} disabled={saving || !model} className="gap-2">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Créer la fiche pré-remplie
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
