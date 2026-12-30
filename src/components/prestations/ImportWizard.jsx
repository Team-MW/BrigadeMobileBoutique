// Import de prix en 3 étapes : Fichier → Correspondance des colonnes → Aperçu.
// Rien n'est écrit avant la confirmation ; l'écriture se fait en une seule transaction (tout ou rien).
import { useMemo, useRef, useState } from 'react'
import { Upload, FileSpreadsheet, Loader2, AlertTriangle, ArrowRight, ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatPrice, norm } from '@/lib/prestations'
import { IMPORT_FIELDS, analyzeImport, guessMapping, readSpreadsheet } from '@/lib/prestationsIO'

const STEPS = ['Fichier', 'Correspondance des colonnes', 'Aperçu']
const NO_ROWS = []
export default function ImportWizard({ data, currentKind, onImport, onClose }) {
  const [step, setStep] = useState(0)
  const [file, setFile] = useState(null)
  const [sheets, setSheets] = useState([])
  const [sheetIdx, setSheetIdx] = useState(0)
  const [mapping, setMapping] = useState({})
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState('added')
  const inputRef = useRef(null)

  const rows = sheets[sheetIdx]?.rows ?? NO_ROWS
  const headers = rows[0] || []

  const load = async (f) => {
    if (!f) return
    setError(''); setReading(true)
    try {
      if (!/\.(csv|txt|xlsx|xls)$/i.test(f.name)) throw new Error('Format non pris en charge : choisissez un fichier CSV, XLSX ou XLS.')
      const s = await readSpreadsheet(f)
      const idx = Math.max(0, s.findIndex((x) => x.rows[0]?.some((h) => /^prix/.test(norm(h)))))
      if (!s[idx]?.rows.length) throw new Error('Le fichier est vide.')
      setFile(f); setSheets(s); setSheetIdx(idx); setMapping(guessMapping(s[idx].rows[0]))
    } catch (e) { setError(e.message); setFile(null); setSheets([]) }
    setReading(false)
  }

  const missing = IMPORT_FIELDS.filter((f) => f.required && !(mapping[f.id] >= 0))
  const result = useMemo(() => (step === 2 ? analyzeImport({ rows, mapping, data, currentKind }) : null), [step, rows, mapping, data, currentKind])
  const toWrite = result ? [...result.added, ...result.modified] : []

  const confirm = async () => {
    setBusy(true); setError('')
    try {
      const res = await onImport(toWrite.map((x) => ({ device_id: x.device.id, repair_type_id: x.column.id, price: x.price })))
      onClose(res)
    } catch (e) { setError(e.message) }
    setBusy(false)
  }

  const lists = result && [
    { id: 'added', label: 'Ajoutés', items: result.added, tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
    { id: 'modified', label: 'Modifiés', items: result.modified, tone: 'text-blue-700 bg-blue-50 border-blue-200' },
    { id: 'errors', label: 'En erreur', items: result.errors, tone: 'text-red-700 bg-red-50 border-red-200' },
    { id: 'unchanged', label: 'Inchangés', items: result.unchanged, tone: 'text-slate-600 bg-slate-50 border-slate-200' },
  ]
  const current = lists?.find((l) => l.id === view)

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
        <div className="px-6 pt-6 pb-4 border-b border-border">
          <DialogTitle>Importer des prix</DialogTitle>
          <DialogDescription className="mt-1">CSV, XLSX ou XLS. Rien n’est enregistré avant votre confirmation.</DialogDescription>
          <ol className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                <span className={cn('w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold',
                  i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-primary text-white' : 'bg-[hsl(var(--muted))] text-muted-foreground')}>{i + 1}</span>
                <span className={cn(i === step ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{s}</span>
                {i < STEPS.length - 1 && <ArrowRight className="w-4 h-4 text-[hsl(var(--muted-foreground)/0.6)]" />}
              </li>
            ))}
          </ol>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 0 && (
            <div className="space-y-4">
              <button type="button" onClick={() => inputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); load(e.dataTransfer.files?.[0]) }}
                className="w-full rounded-2xl border-2 border-dashed border-[hsl(var(--primary)/0.4)] bg-[hsl(var(--accent)/0.4)] hover:bg-[hsl(var(--accent))] py-10 flex flex-col items-center gap-3 text-center">
                {reading ? <Loader2 className="w-8 h-8 text-primary animate-spin" /> : <Upload className="w-8 h-8 text-primary" />}
                <span className="font-semibold">Choisir un fichier ou le déposer ici</span>
                <span className="text-sm text-muted-foreground">Colonnes attendues : Type ; Marque ; Modèle ; Prestation ; Variante ; Prix</span>
              </button>
              <input ref={inputRef} type="file" accept=".csv,.txt,.xlsx,.xls" className="hidden" onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} />
              {file && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
                  <FileSpreadsheet className="w-5 h-5 text-primary" />
                  <span className="font-medium truncate">{file.name}</span>
                  <span className="text-sm text-muted-foreground">{Math.max(0, rows.length - 1)} lignes de données</span>
                  {sheets.length > 1 && (
                    <select value={sheetIdx} onChange={(e) => { const i = Number(e.target.value); setSheetIdx(i); setMapping(guessMapping(sheets[i].rows[0] || [])) }}
                      className="ml-auto h-9 rounded-lg border border-border bg-[hsl(var(--secondary))] px-2 text-sm" aria-label="Feuille">
                      {sheets.map((s, i) => <option key={s.name} value={i}>Feuille : {s.name}</option>)}
                    </select>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <p className="text-sm text-muted-foreground">Indiquez quelle colonne de votre fichier correspond à chaque information. La première ligne du fichier est lue comme l’en-tête.</p>
              <div className="grid sm:grid-cols-2 gap-3">
                {IMPORT_FIELDS.map((f) => (
                  <label key={f.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2">
                    <span className="w-24 shrink-0 text-sm font-semibold">{f.label}{f.required && <span className="text-red-500"> *</span>}</span>
                    <select value={mapping[f.id] ?? -1} onChange={(e) => setMapping({ ...mapping, [f.id]: Number(e.target.value) })}
                      className="flex-1 min-w-0 h-9 rounded-lg border border-border bg-[hsl(var(--secondary))] px-2 text-sm">
                      <option value={-1}>— Aucune —</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h || `Colonne ${i + 1}`}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Sans colonne Type, les prix sont rattachés au type affiché. Sans colonne Marque, le modèle doit être unique.</p>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-[hsl(var(--head))]"><tr>{IMPORT_FIELDS.map((f) => <th key={f.id} className="px-3 py-2 text-left font-semibold">{f.label}</th>)}</tr></thead>
                  <tbody>
                    {rows.slice(1, 6).map((r, i) => (
                      <tr key={i} className="border-t border-[hsl(var(--border)/0.6)]">
                        {IMPORT_FIELDS.map((f) => <td key={f.id} className="px-3 py-1.5 truncate max-w-[180px]">{mapping[f.id] >= 0 ? r[mapping[f.id]] : <span className="text-muted-foreground">—</span>}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 2 && result && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {lists.map((l) => (
                  <button key={l.id} type="button" onClick={() => setView(l.id)}
                    className={cn('rounded-xl border px-3 py-2 text-sm font-semibold', l.tone, view === l.id && 'ring-2 ring-[hsl(var(--primary))]')}>
                    {l.items.length} {l.label.toLowerCase()}
                  </button>
                ))}
                {result.empty > 0 && <span className="rounded-xl border border-border px-3 py-2 text-sm text-muted-foreground">{result.empty} sans prix (ignorées)</span>}
              </div>
              {result.duplicates > 0 && <p className="text-sm text-amber-700">{result.duplicates} case(s) présentes plusieurs fois : la dernière ligne du fichier l’emporte.</p>}
              {result.errors.length > 0 && <p className="text-sm text-red-700 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />Les lignes en erreur ne seront pas importées.</p>}
              <div className="rounded-xl border border-border overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-[hsl(var(--head))]">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold w-16">Ligne</th>
                      {view === 'errors'
                        ? <><th className="px-3 py-2 text-left font-semibold">Contenu</th><th className="px-3 py-2 text-left font-semibold">Problème</th></>
                        : <><th className="px-3 py-2 text-left font-semibold">Modèle</th><th className="px-3 py-2 text-left font-semibold">Prestation</th><th className="px-3 py-2 text-right font-semibold">Prix</th></>}
                    </tr>
                  </thead>
                  <tbody>
                    {current.items.slice(0, 300).map((x) => (
                      <tr key={`${x.line}-${x.key || ''}`} className="border-t border-[hsl(var(--border)/0.6)]">
                        <td className="px-3 py-1.5 text-muted-foreground tabular-nums">{x.line}</td>
                        {view === 'errors'
                          ? <><td className="px-3 py-1.5">{x.label || '—'}</td><td className="px-3 py-1.5 text-red-700">{x.reason}</td></>
                          : <>
                              <td className="px-3 py-1.5"><span className="text-muted-foreground">{x.device.brand}</span> <span className="font-medium">{x.device.name}</span></td>
                              <td className="px-3 py-1.5">{x.column.name}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                                {view === 'modified' && <span className="text-muted-foreground line-through mr-2">{formatPrice(x.old)}</span>}
                                <span className="font-semibold">{formatPrice(x.price)}</span>
                              </td>
                            </>}
                      </tr>
                    ))}
                    {current.items.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">Aucune ligne.</td></tr>}
                  </tbody>
                </table>
                {current.items.length > 300 && <p className="px-3 py-2 text-xs text-muted-foreground border-t border-border">… et {current.items.length - 300} autres.</p>}
              </div>
            </div>
          )}
          {error && <p role="alert" className="mt-4 text-sm text-red-600 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{error}</p>}
        </div>

        <div className="px-6 py-4 border-t border-border flex flex-wrap items-center gap-2 justify-end bg-[hsl(var(--head))]">
          {step === 1 && missing.length > 0 && <span className="mr-auto text-sm text-amber-700">À associer : {missing.map((f) => f.label).join(', ')}</span>}
          <Button type="button" variant="outline" onClick={() => (step === 0 ? onClose() : setStep(step - 1))} disabled={busy}>
            {step === 0 ? 'Annuler' : <><ArrowLeft className="w-4 h-4" /> Retour</>}
          </Button>
          {step < 2 && (
            <Button type="button" onClick={() => setStep(step + 1)} disabled={(step === 0 && !file) || (step === 1 && missing.length > 0)}>
              Suivant <ArrowRight className="w-4 h-4" />
            </Button>
          )}
          {step === 2 && (
            <Button type="button" variant="success" onClick={confirm} disabled={busy || toWrite.length === 0}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Importer {toWrite.length} prix
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
