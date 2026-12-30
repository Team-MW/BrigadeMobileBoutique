// Factures et avoirs : brouillon → émission (numéro définitif F-AAAA-NNNN, inaltérable) → paiement.
// Une facture émise ne se modifie plus : l'administrateur l'annule par un avoir (AV-AAAA-NNNN).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  FileText, Plus, Receipt, Download, Search, Loader2, Wallet, AlertTriangle, PencilLine, FileMinus2, CheckCircle2,
  Send, Trash2, Mail, Link2, Undo2, RefreshCw, CalendarClock, FileSignature,
} from 'lucide-react'
import Header from '@/components/Header'
import { useShop } from '@/context/ShopContext'
import { supabase } from '@/lib/supabase'
import { useIsAdmin } from '@/lib/hooks'
import { useToast } from '@/lib/useToast'
import {
  loadInvoices, loadQuotes, loadTickets, saveInvoice, deleteInvoiceDraft, setInvoicePayment, setInvoiceEmail, createCreditNote,
  ticketToDraft, invoiceState, accountingCsv, downloadText, knownClients, euro, dateFr, monthKey, monthLabel, todayIso,
  PAYMENT_METHODS,
} from '@/lib/documents'
import { invoiceToDoc } from '@/lib/documentPdf'
import DocumentEditor from '@/components/documents/DocumentEditor'
import { PdfFrame, DocActions } from '@/components/documents/DocumentViewer'
import { Modal, Btn, StateBadge, Kpi, Chip, ConfirmDialog, Field, inputCls } from '@/components/documents/ui'
import { cn } from '@/lib/utils'

const FILTERS = [
  ['all', 'Toutes'], ['brouillon', 'Brouillons'], ['a_payer', 'À payer'], ['payee', 'Payées'], ['avoir', 'Avoirs'], ['annulee', 'Annulées'],
]
const inFilter = (inv, f) => {
  if (f === 'all') return true
  const k = invoiceState(inv).key
  if (f === 'a_payer') return k === 'a_payer' || k === 'retard'
  return k === f
}

// ------------------------------------------------------------------ choix d'un ticket de caisse
function TicketPicker({ open, invoices, onClose, onPick }) {
  const [tickets, setTickets] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    if (!open) return undefined
    let alive = true
    loadTickets().then((t) => { if (alive) setTickets(t) }).catch((e) => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [open])
  const invoiced = useMemo(() => new Set(invoices.filter((i) => i.transaction_id && i.kind !== 'avoir' && i.status !== 'annulee').map((i) => i.transaction_id)), [invoices])
  const list = (tickets || []).filter((t) => {
    const s = q.trim().toLowerCase()
    if (!s) return true
    return [t.ticket_number, t.customer_name, t.customer_phone, ...(t.items || []).map((i) => i.name)].some((v) => String(v || '').toLowerCase().includes(s))
  })
  return (
    <Modal open={open} onClose={onClose} icon={Receipt} size="md" title="Facture depuis un ticket de caisse" subtitle="Les lignes et le total du ticket sont repris ; complétez le nom du client.">
      {error && <p className="text-sm text-red-300">{error}</p>}
      {!tickets && !error && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Chargement des tickets…</p>}
      {tickets && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} className={cn(inputCls, 'pl-9')} placeholder="N° de ticket, client, article…" />
          </div>
          {!list.length && <p className="text-sm text-muted-foreground">Aucun ticket sur les 4 derniers mois.</p>}
          <ul className="divide-y divide-[hsl(var(--border))] rounded-xl border border-border overflow-hidden">
            {list.map((t) => {
              const done = invoiced.has(t.id)
              return (
                <li key={t.id}>
                  <button type="button" disabled={done} onClick={() => onPick(t)} className="w-full text-left px-3.5 py-3 hover:bg-accent disabled:opacity-50 disabled:hover:bg-transparent flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-foreground">
                        {t.ticket_number} <span className="font-normal text-muted-foreground">· {dateFr(t.created_at)}{t.customer_name ? ` · ${t.customer_name}` : ''}</span>
                      </span>
                      <span className="block text-[11px] text-muted-foreground truncate">{(t.items || []).map((i) => i.name).join(', ')}</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-bold tabular-nums text-foreground">{euro(t.total_ttc)}</span>
                      <span className="block text-[11px] text-muted-foreground">{done ? 'déjà facturé' : t.payment_method}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Modal>
  )
}

// ------------------------------------------------------------------ fiche d'une facture
function InvoiceViewer({ invoice, invoices, quotes, isAdmin, onClose, onEdit, onChanged, toast }) {
  const iframeRef = useRef(null)
  const [ticketNumber, setTicketNumber] = useState(null)
  const [dialog, setDialog] = useState(null) // 'issue' | 'delete' | 'credit' | 'pay'
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')
  const [method, setMethod] = useState('Carte')
  const [email, setEmail] = useState(invoice.client_email || '')

  useEffect(() => {
    if (!invoice.transaction_id) return undefined
    let alive = true
    supabase.from('transactions').select('ticket_number').eq('id', invoice.transaction_id).maybeSingle()
      .then(({ data }) => { if (alive) setTicketNumber(data?.ticket_number || null) })
    return () => { alive = false }
  }, [invoice.transaction_id])

  const doc = useMemo(() => ({ ...invoiceToDoc(invoice, { invoices, quotes }), ticketNumber }), [invoice, invoices, quotes, ticketNumber])
  const state = invoiceState(invoice)
  const credit = invoices.find((i) => i.credit_of === invoice.id)
  const original = invoice.credit_of ? invoices.find((i) => i.id === invoice.credit_of) : null
  const quote = invoice.quote_id ? quotes.find((q) => q.id === invoice.quote_id) : null
  const issued = invoice.status !== 'brouillon'

  const act = async (fn, okMessage) => {
    setBusy(true)
    try {
      const row = await fn()
      toast(okMessage)
      setDialog(null)
      onChanged(row)
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const title = invoice.number ? `${invoice.kind === 'avoir' ? 'Avoir' : 'Facture'} ${invoice.number}` : 'Brouillon de facture'

  return (
    <Modal open onClose={onClose} size="xl" icon={invoice.kind === 'avoir' ? FileMinus2 : FileText} title={title}
      subtitle={`${invoice.clientname || 'Client à renseigner'} · ${euro(invoice.total)}`}>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-5">
        <div className="order-2 lg:order-1 min-w-0">
          <PdfFrame doc={doc} iframeRef={iframeRef} />
        </div>
        <div className="order-1 lg:order-2 space-y-4">
          <div className="rounded-2xl border border-border bg-background p-4 space-y-3">
            <div className="flex items-center gap-2">
              <StateBadge state={state} />
              <span className="ml-auto text-xs text-muted-foreground">{issued ? `Émise le ${dateFr(invoice.issued_at || invoice.createdat)}` : `Créée le ${dateFr(invoice.createdat)}`}</span>
            </div>
            <dl className="text-sm space-y-1.5">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Client</dt><dd className="text-right font-semibold text-foreground">{invoice.clientname || '—'}</dd></div>
              {invoice.device && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Appareil</dt><dd className="text-right text-foreground">{invoice.device}</dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Total TTC</dt><dd className="text-right font-extrabold text-foreground tabular-nums">{euro(invoice.total)}</dd></div>
              {invoice.kind !== 'avoir' && issued && (
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Paiement</dt>
                  <dd className="text-right text-foreground">{invoice.payment_status === 'a_payer'
                    ? `À payer${invoice.due_date ? ` avant le ${dateFr(invoice.due_date)}` : ''}`
                    : `Payée${invoice.paid_at ? ` le ${dateFr(invoice.paid_at)}` : ''}${invoice.payment_method ? ` · ${invoice.payment_method}` : ''}`}</dd>
                </div>
              )}
            </dl>
            {(quote || ticketNumber || credit || original) && (
              <div className="pt-2 border-t border-border space-y-1 text-xs text-muted-foreground">
                {quote && <p className="flex items-center gap-1.5"><FileSignature className="w-3.5 h-3.5" /> Issue du devis {quote.number}</p>}
                {ticketNumber && <p className="flex items-center gap-1.5"><Receipt className="w-3.5 h-3.5" /> Ticket de caisse {ticketNumber} (déjà compté dans la caisse)</p>}
                {credit && <p className="flex items-center gap-1.5 text-red-300"><Undo2 className="w-3.5 h-3.5" /> Annulée par l’avoir {credit.number} du {dateFr(credit.issued_at)}</p>}
                {original && <p className="flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5" /> Annule la facture {original.number}{invoice.credit_reason ? ` · ${invoice.credit_reason}` : ''}</p>}
              </div>
            )}
          </div>

          <DocActions doc={doc} iframeRef={iframeRef} />

          {!issued && (
            <div className="flex flex-wrap gap-2">
              <Btn icon={PencilLine} onClick={() => onEdit(invoice)}>Modifier</Btn>
              <Btn variant="success" icon={Send} onClick={() => setDialog('issue')}>Émettre</Btn>
              <Btn variant="ghost" icon={Trash2} className="hover:text-red-300" onClick={() => setDialog('delete')}>Supprimer</Btn>
            </div>
          )}

          {issued && invoice.kind !== 'avoir' && invoice.status !== 'annulee' && (
            <div className="space-y-3">
              {invoice.payment_status === 'a_payer' && (
                <Btn variant="success" icon={CheckCircle2} className="w-full" onClick={() => setDialog('pay')}>Marquer comme payée</Btn>
              )}
              <div className="rounded-2xl border border-border p-3 space-y-2">
                <Field label="E-mail du client (pour l’envoi)">
                  <div className="flex gap-2">
                    <input value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} inputMode="email" placeholder="client@exemple.fr" />
                    <Btn icon={Mail} disabled={busy || email === (invoice.client_email || '')} onClick={() => act(() => setInvoiceEmail(invoice.id, email.trim()), 'E-mail enregistré.')}>OK</Btn>
                  </div>
                </Field>
              </div>
              <Btn variant="ghost" icon={FileMinus2} className="w-full hover:text-red-300" disabled={!isAdmin}
                title={isAdmin ? '' : 'Réservé à l’administrateur'} onClick={() => setDialog('credit')}>
                Annuler par un avoir{isAdmin ? '' : ' (administrateur)'}
              </Btn>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog open={dialog === 'issue'} title="Émettre la facture ?" confirmLabel="Émettre" variant="success" busy={busy}
        onClose={() => setDialog(null)} onConfirm={() => act(() => saveInvoice(invoice, { issue: true }), 'Facture émise.')}>
        <p>Elle reçoit son <b>numéro définitif</b> et ne pourra plus être modifiée ni supprimée.</p>
        <p className="text-muted-foreground">Total : <b className="text-foreground">{euro(invoice.total)}</b></p>
      </ConfirmDialog>

      <ConfirmDialog open={dialog === 'delete'} title="Supprimer ce brouillon ?" confirmLabel="Supprimer" variant="danger" busy={busy}
        onClose={() => setDialog(null)} onConfirm={() => act(async () => { await deleteInvoiceDraft(invoice.id); return null }, 'Brouillon supprimé.')}>
        <p>Le brouillon n’a pas de numéro : sa suppression ne laisse pas de trou dans la numérotation.</p>
        {quote && <p className="text-muted-foreground">Le devis {quote.number} redeviendra « accepté ».</p>}
      </ConfirmDialog>

      <ConfirmDialog open={dialog === 'pay'} title="Encaisser la facture" confirmLabel="Marquer payée" variant="success" busy={busy}
        onClose={() => setDialog(null)} onConfirm={() => act(() => setInvoicePayment(invoice.id, { payment_status: 'payee', payment_method: method }), 'Facture marquée payée.')}>
        <p>Montant : <b>{euro(invoice.total)}</b></p>
        <Field label="Mode de paiement">
          <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
        <p className="text-xs text-muted-foreground">Si le client paie à la caisse, encaissez-le aussi sur la caisse (ticket) : la facture ne crée pas de ticket.</p>
      </ConfirmDialog>

      <ConfirmDialog open={dialog === 'credit'} title={`Avoir sur la facture ${invoice.number}`} confirmLabel="Créer l’avoir" variant="danger" busy={busy}
        onClose={() => setDialog(null)} onConfirm={() => act(async () => { await createCreditNote(invoice.id, reason.trim()); return null }, 'Avoir créé : la facture est annulée.')}>
        <p>Un avoir de <b>{euro(-invoice.total)}</b> va annuler cette facture. C’est définitif.</p>
        <Field label="Motif (imprimé sur l’avoir)">
          <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} placeholder="Ex : erreur de prix, réparation annulée…" />
        </Field>
        <p className="text-xs text-muted-foreground">Pour corriger une facture : faites l’avoir, puis une nouvelle facture juste.</p>
      </ConfirmDialog>
    </Modal>
  )
}

// ------------------------------------------------------------------ page
export default function Factures() {
  const { sales } = useShop()
  const isAdmin = useIsAdmin()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { show: toast, node: toastNode } = useToast()
  const [invoices, setInvoices] = useState(null)
  const [quotes, setQuotes] = useState([])
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [month, setMonth] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null) // { initial }
  const [ticketPicker, setTicketPicker] = useState(false)
  const [today] = useState(todayIso)
  const openId = params.get('open')

  const reload = useCallback(async () => {
    try {
      const [inv, quo] = await Promise.all([loadInvoices(), loadQuotes().catch(() => [])])
      setInvoices(inv)
      setQuotes(quo)
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([loadInvoices(), loadQuotes().catch(() => [])])
      .then(([inv, quo]) => { if (alive) { setInvoices(inv); setQuotes(quo) } })
      .catch((e) => { if (alive) setError(e.message) })
    const ch = supabase.channel('factures-page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => { reload() })
      .subscribe()
    return () => { alive = false; supabase.removeChannel(ch) }
  }, [reload])

  const all = useMemo(() => invoices || [], [invoices])
  const months = useMemo(() => [...new Set(all.map((i) => monthKey(i.issued_at || i.createdat)).filter(Boolean))].sort().reverse(), [all])
  const clients = useMemo(() => knownClients({ invoices: all, quotes, sales }), [all, quotes, sales])

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all
      .filter((i) => inFilter(i, filter))
      .filter((i) => !month || monthKey(i.issued_at || i.createdat) === month)
      .filter((i) => !s || [i.number, i.clientname, i.clientphone, i.client_email, i.device, i.imei, ...(i.items || []).map((l) => l.description || l.name)]
        .some((v) => String(v || '').toLowerCase().includes(s)))
      .sort((a, b) => ((a.status === 'brouillon') === (b.status === 'brouillon')
        ? String(b.issued_at || b.createdat).localeCompare(String(a.issued_at || a.createdat))
        : a.status === 'brouillon' ? -1 : 1))
  }, [all, filter, month, q])

  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, all.filter((i) => inFilter(i, k)).length])), [all])

  const kpi = useMemo(() => {
    const cur = month || today.slice(0, 7)
    const issuedInMonth = all.filter((i) => i.status !== 'brouillon' && monthKey(i.issued_at || i.createdat) === cur)
    const ca = issuedInMonth.reduce((s, i) => s + Number(i.total || 0), 0)
    const ht = issuedInMonth.reduce((s, i) => s + Number(i.total_ht || 0) + Number(i.total_marge || 0), 0)
    const unpaid = all.filter((i) => ['a_payer', 'retard'].includes(invoiceState(i).key))
    const late = unpaid.filter((i) => invoiceState(i).key === 'retard')
    return {
      cur,
      ca, ht,
      count: issuedInMonth.filter((i) => i.kind !== 'avoir').length,
      credits: issuedInMonth.filter((i) => i.kind === 'avoir'),
      unpaid: unpaid.reduce((s, i) => s + Number(i.total || 0), 0),
      unpaidCount: unpaid.length,
      lateCount: late.length,
      drafts: all.filter((i) => i.status === 'brouillon').length,
    }
  }, [all, month, today])

  const opened = openId ? all.find((i) => i.id === openId) : null
  // Lien ?open= vers une facture tout juste créée : recharger une fois la liste.
  const reloadedFor = useRef('')
  useEffect(() => {
    if (!openId || !invoices || invoices.some((x) => x.id === openId) || reloadedFor.current === openId) return
    reloadedFor.current = openId
    reload()
  }, [openId, invoices, reload])
  const open = (id) => setParams(id ? { open: id } : {}, { replace: !id })

  const exportCsv = () => {
    const rows = month ? all.filter((i) => monthKey(i.issued_at || i.createdat) === month) : all
    if (!rows.some((i) => i.status !== 'brouillon')) { toast('Aucune facture émise sur cette période.', 'error'); return }
    downloadText(accountingCsv(rows), `factures-${month || 'toutes'}.csv`)
    toast('Export comptable téléchargé (CSV, Excel).')
  }

  const onSaved = (row, { issued }) => {
    setEditing(null)
    toast(issued ? `Facture ${row.number} émise.` : 'Brouillon enregistré.')
    setInvoices((prev) => [row, ...(prev || []).filter((i) => i.id !== row.id)])
    open(row.id)
  }

  return (
    <div className="flex flex-col min-h-screen">
      <Header title="Factures" subtitle="Factures, avoirs et export comptable" />
      <div className="p-4 md:p-6 space-y-5 max-w-[1500px] w-full mx-auto">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi icon={FileText} label={`Facturé · ${monthLabel(kpi.cur)}`} value={euro(kpi.ca)} hint={`${kpi.count} facture${kpi.count > 1 ? 's' : ''} · ${euro(kpi.ht)} HT`} />
          <Kpi icon={Wallet} label="À encaisser" value={euro(kpi.unpaid)} tone={kpi.lateCount ? 'orange' : kpi.unpaidCount ? 'amber' : 'default'}
            hint={kpi.unpaidCount ? `${kpi.unpaidCount} facture${kpi.unpaidCount > 1 ? 's' : ''}${kpi.lateCount ? `, dont ${kpi.lateCount} en retard` : ''}` : 'Rien en attente'} />
          <Kpi icon={PencilLine} label="Brouillons" value={kpi.drafts} hint={kpi.drafts ? 'À émettre ou supprimer' : 'Aucun'} tone={kpi.drafts ? 'blue' : 'default'} />
          <Kpi icon={FileMinus2} label={`Avoirs · ${monthLabel(kpi.cur)}`} value={euro(kpi.credits.reduce((s, i) => s + Number(i.total || 0), 0))} hint={`${kpi.credits.length} avoir${kpi.credits.length > 1 ? 's' : ''}`} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Btn variant="primary" icon={Plus} onClick={() => setEditing({ initial: {} })}>Nouvelle facture</Btn>
          <Btn icon={Receipt} onClick={() => setTicketPicker(true)}>Depuis un ticket de caisse</Btn>
          <Btn icon={FileSignature} onClick={() => navigate('/devis')}>Devis</Btn>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select value={month} onChange={(e) => setMonth(e.target.value)} className={cn(inputCls, 'w-auto py-2')}>
              <option value="">Tous les mois</option>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <Btn icon={Download} onClick={exportCsv}>Export comptable</Btn>
            <Btn variant="ghost" icon={RefreshCw} onClick={reload} aria-label="Actualiser" />
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1 -mb-1">
            {FILTERS.map(([k, label]) => <Chip key={k} active={filter === k} count={counts[k]} onClick={() => setFilter(k)}>{label}</Chip>)}
          </div>
          <div className="relative md:ml-auto md:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} className={cn(inputCls, 'pl-9 py-2')} placeholder="N°, client, téléphone, appareil…" />
          </div>
        </div>

        {error && <div className="rounded-xl border border-red-800 bg-red-950/50 p-4 text-sm text-red-200 flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> {error}</div>}
        {!invoices && !error && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Chargement des factures…</p>}

        {invoices && (
          <div className="bg-card border border-border rounded-2xl overflow-hidden">
            <table className="w-full text-sm hidden md:table">
              <thead>
                <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
                  <th className="px-4 py-3">N°</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Détail</th><th className="px-4 py-3 text-right">Total TTC</th><th className="px-4 py-3">État</th>
                </tr>
              </thead>
              <tbody>
                {list.map((i) => (
                  <tr key={i.id} onClick={() => open(i.id)} className="border-b border-border last:border-0 hover:bg-accent cursor-pointer">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-foreground whitespace-nowrap">{i.number || <span className="text-sky-300">Brouillon</span>}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{dateFr(i.issued_at || i.createdat)}</td>
                    <td className="px-4 py-3 font-semibold text-foreground">{i.clientname || '—'}</td>
                    <td className="px-4 py-3 text-muted-foreground max-w-[360px] truncate">{i.device ? `${i.device} · ` : ''}{(i.items || []).map((l) => l.description || l.name).filter(Boolean).join(', ')}</td>
                    <td className={cn('px-4 py-3 text-right font-bold tabular-nums', Number(i.total) < 0 ? 'text-violet-300' : 'text-foreground', i.status === 'annulee' && 'line-through opacity-60')}>{euro(i.total)}</td>
                    <td className="px-4 py-3"><StateBadge state={invoiceState(i)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="md:hidden divide-y divide-[hsl(var(--border))]">
              {list.map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => open(i.id)} className="w-full text-left p-4 hover:bg-accent">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-foreground">{i.number || 'Brouillon'}</span>
                      <StateBadge state={invoiceState(i)} />
                      <span className={cn('ml-auto font-bold tabular-nums', i.status === 'annulee' && 'line-through opacity-60')}>{euro(i.total)}</span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-foreground">{i.clientname || '—'}</p>
                    <p className="text-xs text-muted-foreground truncate">{dateFr(i.issued_at || i.createdat)} · {(i.items || []).map((l) => l.description || l.name).filter(Boolean).join(', ')}</p>
                  </button>
                </li>
              ))}
            </ul>
            {!list.length && (
              <div className="p-10 text-center text-sm text-muted-foreground">
                <CalendarClock className="w-8 h-8 mx-auto mb-2 opacity-40" />
                Aucune facture{filter !== 'all' || month || q ? ' pour ces critères' : ''}.
              </div>
            )}
          </div>
        )}
      </div>

      {editing && (
        <DocumentEditor kind="facture" initial={editing.initial} clients={clients} onClose={() => setEditing(null)} onSaved={onSaved} />
      )}
      {opened && !editing && (
        <InvoiceViewer
          key={opened.id + opened.status + opened.payment_status + (opened.client_email || '')}
          invoice={opened}
          invoices={all}
          quotes={quotes}
          isAdmin={isAdmin}
          toast={toast}
          onClose={() => open(null)}
          onEdit={(inv) => setEditing({ initial: inv })}
          onChanged={(row) => {
            if (row) setInvoices((prev) => (prev || []).map((i) => (i.id === row.id ? row : i)))
            else open(null)
            reload()
          }}
        />
      )}
      <TicketPicker
        open={ticketPicker}
        invoices={all}
        onClose={() => setTicketPicker(false)}
        onPick={(t) => { setTicketPicker(false); setEditing({ initial: ticketToDraft(t) }) }}
      />
      {toastNode}
    </div>
  )
}
