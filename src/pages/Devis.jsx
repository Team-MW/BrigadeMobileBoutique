// Devis : création (numéro D-AAAA-NNNN), signature du client sur l'écran, acceptation ou refus,
// puis « Facturer » qui prépare le brouillon de facture avec les mêmes lignes.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  FileSignature, Plus, Search, Loader2, AlertTriangle, PencilLine, CheckCircle2, XCircle, Copy, Trash2, Receipt,
  PenLine, Hourglass, TrendingUp, RefreshCw, RotateCcw, CalendarClock,
} from 'lucide-react'
import Header from '@/components/Header'
import SignaturePad from '@/components/SignaturePad'
import { useShop } from '@/context/ShopContext'
import { supabase } from '@/lib/supabase'
import { useToast } from '@/lib/useToast'
import {
  loadQuotes, loadInvoices, setQuoteStatus, signQuote, quoteToInvoice, deleteQuote, quoteState, knownClients,
  euro, dateFr, monthKey, monthLabel, todayIso, addDays,
} from '@/lib/documents'
import { quoteToDoc } from '@/lib/documentPdf'
import DocumentEditor from '@/components/documents/DocumentEditor'
import { PdfFrame, DocActions } from '@/components/documents/DocumentViewer'
import { Modal, Btn, StateBadge, Kpi, Chip, ConfirmDialog, Field, inputCls } from '@/components/documents/ui'
import { cn } from '@/lib/utils'

const FILTERS = [['all', 'Tous'], ['en_attente', 'En attente'], ['accepte', 'Acceptés'], ['facture', 'Facturés'], ['refuse', 'Refusés'], ['expire', 'Expirés']]
const inFilter = (q, f) => f === 'all' || quoteState(q).key === f

function SignDialog({ quote, onClose, onSigned, toast }) {
  const [name, setName] = useState(quote.client_name || '')
  const [sig, setSig] = useState(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      onSigned(await signQuote(quote.id, sig, name))
      toast('Devis signé et accepté.')
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open onClose={busy ? undefined : onClose} icon={PenLine} size="md" title={`Signature du devis ${quote.number}`}
      subtitle={`Montant TTC : ${euro(quote.total)} · le client signe avec le doigt ou la souris`}
      footer={(
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Annuler</Btn>
          <Btn variant="success" icon={CheckCircle2} busy={busy} disabled={!sig || !name.trim()} onClick={submit}>Valider « Bon pour accord »</Btn>
        </>
      )}>
      <div className="space-y-4">
        <Field label="Nom du signataire"><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
        <div className="rounded-xl bg-white p-2">
          <SignaturePad value={sig} onChange={setSig} height={190} />
        </div>
        <p className="text-xs text-muted-foreground">En signant, le client accepte le devis et ses prix. La date et l’heure sont enregistrées.</p>
      </div>
    </Modal>
  )
}

function QuoteViewer({ quote, invoices, onClose, onEdit, onDuplicate, onChanged, toast }) {
  const navigate = useNavigate()
  const iframeRef = useRef(null)
  const [dialog, setDialog] = useState(null) // 'sign' | 'delete' | 'invoice'
  const [busy, setBusy] = useState('')
  const doc = useMemo(() => quoteToDoc(quote), [quote])
  const state = quoteState(quote)
  const locked = quote.status === 'facture'
  const invoice = quote.invoice_id ? invoices.find((i) => i.id === quote.invoice_id) : null

  const run = async (key, fn, ok) => {
    setBusy(key)
    try {
      const row = await fn()
      if (ok) toast(ok)
      setDialog(null)
      onChanged(row)
      return row
    } catch (e) {
      toast(e.message, 'error')
      return null
    } finally {
      setBusy('')
    }
  }

  const toInvoice = async () => {
    setBusy('invoice')
    try {
      const id = await quoteToInvoice(quote.id)
      navigate(`/factures?open=${id}`)
    } catch (e) {
      toast(e.message, 'error')
      setBusy('')
    }
  }

  return (
    <Modal open onClose={onClose} size="xl" icon={FileSignature} title={`Devis ${quote.number}`} subtitle={`${quote.client_name || 'Client'} · ${euro(quote.total)}`}>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-5">
        <div className="order-2 lg:order-1 min-w-0"><PdfFrame doc={doc} iframeRef={iframeRef} /></div>
        <div className="order-1 lg:order-2 space-y-4">
          <div className="rounded-2xl border border-border bg-background p-4 space-y-3">
            <div className="flex items-center gap-2">
              <StateBadge state={state} />
              <span className="ml-auto text-xs text-muted-foreground">Créé le {dateFr(quote.created_at)}</span>
            </div>
            <dl className="text-sm space-y-1.5">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Client</dt><dd className="text-right font-semibold text-foreground">{quote.client_name}</dd></div>
              {quote.client_phone && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Téléphone</dt><dd className="text-right text-foreground">{quote.client_phone}</dd></div>}
              {quote.device && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Appareil</dt><dd className="text-right text-foreground">{quote.device}</dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Total TTC</dt><dd className="text-right font-extrabold text-foreground tabular-nums">{euro(quote.total)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Valable jusqu’au</dt><dd className="text-right text-foreground">{dateFr(quote.valid_until)}</dd></div>
              {quote.signed_at && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Signé</dt><dd className="text-right text-emerald-300">{quote.signed_name ? `${quote.signed_name}, ` : ''}le {dateFr(quote.signed_at)}</dd></div>}
              {invoice && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Facture</dt><dd className="text-right text-sky-300">{invoice.number || 'brouillon'}</dd></div>}
            </dl>
          </div>

          <DocActions doc={doc} iframeRef={iframeRef} />

          {!locked && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Btn variant="success" icon={PenLine} onClick={() => setDialog('sign')}>Faire signer</Btn>
                <Btn variant="primary" icon={Receipt} disabled={quote.status === 'refuse'} onClick={() => setDialog('invoice')}>Facturer</Btn>
              </div>
              <div className="flex flex-wrap gap-2">
                {quote.status !== 'accepte' && <Btn size="sm" icon={CheckCircle2} busy={busy === 'ok'} onClick={() => run('ok', () => setQuoteStatus(quote.id, 'accepte'), 'Devis accepté.')}>Accepté</Btn>}
                {quote.status !== 'refuse' && <Btn size="sm" icon={XCircle} busy={busy === 'ko'} onClick={() => run('ko', () => setQuoteStatus(quote.id, 'refuse'), 'Devis marqué refusé.')}>Refusé</Btn>}
                {quote.status !== 'en_attente' && <Btn size="sm" icon={RotateCcw} busy={busy === 'wait'} onClick={() => run('wait', () => setQuoteStatus(quote.id, 'en_attente'), 'Devis remis en attente.')}>En attente</Btn>}
                <Btn size="sm" icon={PencilLine} onClick={() => onEdit(quote)}>Modifier</Btn>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {locked && invoice && <Btn icon={Receipt} onClick={() => navigate(`/factures?open=${invoice.id}`)}>Voir la facture</Btn>}
            <Btn variant="ghost" size="sm" icon={Copy} onClick={() => onDuplicate(quote)}>Dupliquer</Btn>
            {!locked && <Btn variant="ghost" size="sm" icon={Trash2} className="hover:text-red-300" onClick={() => setDialog('delete')}>Supprimer</Btn>}
          </div>
        </div>
      </div>

      {dialog === 'sign' && <SignDialog quote={quote} toast={toast} onClose={() => setDialog(null)} onSigned={(row) => { setDialog(null); onChanged(row) }} />}

      <ConfirmDialog open={dialog === 'invoice'} title="Facturer ce devis ?" confirmLabel="Préparer la facture" busy={busy === 'invoice'}
        onClose={() => setDialog(null)} onConfirm={toInvoice}>
        <p>Un <b>brouillon de facture</b> est créé avec les mêmes lignes ({euro(quote.total)}). Vous pourrez le vérifier avant de l’émettre.</p>
        <p className="text-muted-foreground text-xs">Le devis passe à « Facturé » et ne pourra plus être modifié.</p>
      </ConfirmDialog>

      <ConfirmDialog open={dialog === 'delete'} title="Supprimer ce devis ?" confirmLabel="Supprimer" variant="danger" busy={busy === 'del'}
        onClose={() => setDialog(null)} onConfirm={() => run('del', async () => { await deleteQuote(quote.id); return null }, 'Devis supprimé.')}>
        <p>Le devis {quote.number} sera supprimé. Son numéro ne sera pas réutilisé.</p>
      </ConfirmDialog>
    </Modal>
  )
}

export default function Devis() {
  const { sales } = useShop()
  const [params, setParams] = useSearchParams()
  const { show: toast, node: toastNode } = useToast()
  const [quotes, setQuotes] = useState(null)
  const [invoices, setInvoices] = useState([])
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null)
  const [today] = useState(todayIso)
  const openId = params.get('open')

  const reload = useCallback(async () => {
    try {
      const [quo, inv] = await Promise.all([loadQuotes(), loadInvoices().catch(() => [])])
      setQuotes(quo)
      setInvoices(inv)
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([loadQuotes(), loadInvoices().catch(() => [])])
      .then(([quo, inv]) => { if (alive) { setQuotes(quo); setInvoices(inv) } })
      .catch((e) => { if (alive) setError(e.message) })
    const ch = supabase.channel('devis-page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotes' }, () => { reload() })
      .subscribe()
    return () => { alive = false; supabase.removeChannel(ch) }
  }, [reload])

  // Lien ?open= vers un devis tout juste créé (ex. depuis l'assistant) : recharger une fois la liste.
  const reloadedFor = useRef('')
  useEffect(() => {
    if (!openId || !quotes || quotes.some((x) => x.id === openId) || reloadedFor.current === openId) return
    reloadedFor.current = openId
    reload()
  }, [openId, quotes, reload])

  const all = useMemo(() => quotes || [], [quotes])
  const clients = useMemo(() => knownClients({ invoices, quotes: all, sales }), [invoices, all, sales])
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, all.filter((x) => inFilter(x, k)).length])), [all])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all
      .filter((x) => inFilter(x, filter))
      .filter((x) => !s || [x.number, x.client_name, x.client_phone, x.client_email, x.device, x.imei, ...(x.items || []).map((l) => l.description)]
        .some((v) => String(v || '').toLowerCase().includes(s)))
  }, [all, filter, q])

  const kpi = useMemo(() => {
    const cur = today.slice(0, 7)
    const since = addDays(today, -90)
    const pending = all.filter((x) => quoteState(x).key === 'en_attente')
    const decided = all.filter((x) => String(x.created_at).slice(0, 10) >= since && ['accepte', 'facture', 'refuse'].includes(x.status))
    const won = decided.filter((x) => x.status !== 'refuse')
    const month = all.filter((x) => monthKey(x.created_at) === cur)
    return {
      cur,
      pending: pending.reduce((s, x) => s + Number(x.total || 0), 0), pendingCount: pending.length,
      rate: decided.length ? Math.round((won.length / decided.length) * 100) : null, decided: decided.length,
      month: month.reduce((s, x) => s + Number(x.total || 0), 0), monthCount: month.length,
      toInvoice: all.filter((x) => x.status === 'accepte'),
    }
  }, [all, today])

  const opened = openId ? all.find((x) => x.id === openId) : null
  const open = (id) => setParams(id ? { open: id } : {}, { replace: !id })

  const onSaved = (row) => {
    setEditing(null)
    toast(`Devis ${row.number} enregistré.`)
    setQuotes((prev) => [row, ...(prev || []).filter((x) => x.id !== row.id)])
    open(row.id)
  }

  return (
    <div className="flex flex-col min-h-screen">
      <Header title="Devis" subtitle="Devis gratuits, signature du client, puis facture" />
      <div className="p-4 md:p-6 space-y-5 max-w-[1500px] w-full mx-auto">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi icon={Hourglass} label="En attente de réponse" value={euro(kpi.pending)} tone={kpi.pendingCount ? 'amber' : 'default'} hint={`${kpi.pendingCount} devis`} />
          <Kpi icon={TrendingUp} label="Taux d’acceptation (90 j)" value={kpi.rate == null ? '—' : `${kpi.rate} %`} tone="green" hint={kpi.decided ? `sur ${kpi.decided} devis tranchés` : 'Pas encore de réponse'} />
          <Kpi icon={FileSignature} label={`Devis · ${monthLabel(kpi.cur)}`} value={euro(kpi.month)} hint={`${kpi.monthCount} devis`} />
          <Kpi icon={Receipt} label="Acceptés à facturer" value={kpi.toInvoice.length} tone={kpi.toInvoice.length ? 'blue' : 'default'} hint={euro(kpi.toInvoice.reduce((s, x) => s + Number(x.total || 0), 0))} />
        </div>

        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <Btn variant="primary" icon={Plus} onClick={() => setEditing({ initial: {} })}>Nouveau devis</Btn>
          <div className="flex gap-1.5 overflow-x-auto pb-1 -mb-1">
            {FILTERS.map(([k, label]) => <Chip key={k} active={filter === k} count={counts[k]} onClick={() => setFilter(k)}>{label}</Chip>)}
          </div>
          <div className="relative md:ml-auto md:w-80 flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} className={cn(inputCls, 'pl-9 py-2')} placeholder="N°, client, appareil…" />
            </div>
            <Btn variant="ghost" icon={RefreshCw} onClick={reload} aria-label="Actualiser" />
          </div>
        </div>

        {error && <div className="rounded-xl border border-red-800 bg-red-950/50 p-4 text-sm text-red-200 flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> {error}</div>}
        {!quotes && !error && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Chargement des devis…</p>}

        {quotes && (
          <div className="bg-card border border-border rounded-2xl overflow-hidden">
            <table className="w-full text-sm hidden md:table">
              <thead>
                <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
                  <th className="px-4 py-3">N°</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Détail</th><th className="px-4 py-3 text-right">Total TTC</th><th className="px-4 py-3">Validité</th><th className="px-4 py-3">État</th>
                </tr>
              </thead>
              <tbody>
                {list.map((x) => (
                  <tr key={x.id} onClick={() => open(x.id)} className="border-b border-border last:border-0 hover:bg-accent cursor-pointer">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-foreground whitespace-nowrap">{x.number}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{dateFr(x.created_at)}</td>
                    <td className="px-4 py-3 font-semibold text-foreground">{x.client_name}{x.signature && <PenLine className="inline w-3.5 h-3.5 ml-1.5 text-emerald-300" />}</td>
                    <td className="px-4 py-3 text-muted-foreground max-w-[360px] truncate">{x.device ? `${x.device} · ` : ''}{(x.items || []).map((l) => l.description).filter(Boolean).join(', ')}</td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-foreground">{euro(x.total)}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{dateFr(x.valid_until)}</td>
                    <td className="px-4 py-3"><StateBadge state={quoteState(x)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="md:hidden divide-y divide-[hsl(var(--border))]">
              {list.map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => open(x.id)} className="w-full text-left p-4 hover:bg-accent">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-foreground">{x.number}</span>
                      <StateBadge state={quoteState(x)} />
                      <span className="ml-auto font-bold tabular-nums">{euro(x.total)}</span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-foreground">{x.client_name}</p>
                    <p className="text-xs text-muted-foreground truncate">{dateFr(x.created_at)} · {(x.items || []).map((l) => l.description).filter(Boolean).join(', ')}</p>
                  </button>
                </li>
              ))}
            </ul>
            {!list.length && (
              <div className="p-10 text-center text-sm text-muted-foreground">
                <CalendarClock className="w-8 h-8 mx-auto mb-2 opacity-40" />
                {all.length ? 'Aucun devis pour ces critères.' : 'Aucun devis pour l’instant. Créez le premier avec « Nouveau devis ».'}
              </div>
            )}
          </div>
        )}
      </div>

      {editing && <DocumentEditor kind="devis" initial={editing.initial} clients={clients} onClose={() => setEditing(null)} onSaved={onSaved} />}
      {opened && !editing && (
        <QuoteViewer
          key={opened.id + opened.status + (opened.signed_at || '') + opened.updated_at}
          quote={opened}
          invoices={invoices}
          toast={toast}
          onClose={() => open(null)}
          onEdit={(row) => setEditing({ initial: row })}
          onDuplicate={(row) => setEditing({ initial: { ...row, id: undefined, number: undefined, created_at: undefined, valid_until: undefined } })}
          onChanged={(row) => {
            if (row) setQuotes((prev) => (prev || []).map((x) => (x.id === row.id ? row : x)))
            else open(null)
            reload()
          }}
        />
      )}
      {toastNode}
    </div>
  )
}
