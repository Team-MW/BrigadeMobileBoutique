// Formulaire d'une facture (brouillon puis émission) ou d'un devis, avec aperçu PDF en direct.
import { useMemo, useState } from 'react'
import { User, Smartphone, ListOrdered, StickyNote, Wallet, CalendarClock, FileText, FileSignature, Eye, Pencil, Send } from 'lucide-react'
import {
  emptyLine, cleanItems, computeTotals, todayIso, addDays, euro, PAYMENT_METHODS, QUOTE_VALIDITY_DAYS,
  saveInvoice, saveQuote,
} from '@/lib/documents'
import { Modal, Section, Field, inputCls, Btn, ConfirmDialog } from './ui'
import LinesEditor from './LinesEditor'
import PrestationPicker from './PrestationPicker'
import { PdfFrame } from './DocumentViewer'
import { cn } from '@/lib/utils'

// ------------------------------------------------------------------ conversions
function fromRow(kind, row = {}) {
  const items = Array.isArray(row.items) && row.items.length ? row.items.map((l) => ({ ...emptyLine(), ...l })) : [emptyLine()]
  if (kind === 'devis') {
    return {
      id: row.id, number: row.number, created_at: row.created_at,
      client: { name: row.client_name || '', phone: row.client_phone || '', email: row.client_email || '', address: row.client_address || '' },
      device: row.device || '', imei: row.imei || '', items, notes: row.notes || '',
      valid_until: row.valid_until || '',
      qualirepar_bonus: row.qualirepar_bonus ? String(Number(row.qualirepar_bonus)) : '',
    }
  }
  return {
    id: row.id,
    client: { name: row.clientname || '', phone: row.clientphone || '', email: row.client_email || '', address: row.clientaddress || '' },
    device: row.device || '', imei: row.imei || '', items, notes: row.notes || '',
    service_date: row.service_date || '',
    payment_status: row.payment_status || 'payee',
    payment_method: row.payment_method || 'Carte',
    due_date: row.due_date || '',
    quote_id: row.quote_id, transaction_id: row.transaction_id, sale_id: row.sale_id,
    qualirepar_bonus: row.qualirepar_bonus ? String(Number(row.qualirepar_bonus)) : '',
  }
}

const toInvoiceDraft = (f) => ({
  id: f.id, clientname: f.client.name, clientphone: f.client.phone, clientaddress: f.client.address, client_email: f.client.email,
  device: f.device, imei: f.imei, items: f.items, notes: f.notes, service_date: f.service_date,
  payment_status: f.payment_status, payment_method: f.payment_method, due_date: f.due_date,
  quote_id: f.quote_id, transaction_id: f.transaction_id, sale_id: f.sale_id,
  qualirepar_bonus: f.qualirepar_bonus,
})
const toQuoteDraft = (f) => ({
  id: f.id, client_name: f.client.name, client_phone: f.client.phone, client_email: f.client.email, client_address: f.client.address,
  device: f.device, imei: f.imei, items: f.items, notes: f.notes, valid_until: f.valid_until,
  qualirepar_bonus: f.qualirepar_bonus,
})

// ------------------------------------------------------------------ champ client avec suggestions
function ClientName({ value, onChange, onPick, clients }) {
  const [focus, setFocus] = useState(false)
  const q = value.trim().toLowerCase()
  const list = q.length >= 2
    ? clients.filter((c) => c.name.toLowerCase().includes(q) || String(c.phone).replace(/\s/g, '').includes(q.replace(/\s/g, ''))).slice(0, 6)
    : []
  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setTimeout(() => setFocus(false), 150)}
        className={inputCls}
        placeholder="Nom et prénom, ou société"
        autoComplete="off"
      />
      {focus && list.length > 0 && !(list.length === 1 && list[0].name === value) && (
        <ul className="absolute z-20 mt-1 w-full rounded-xl border border-border bg-card shadow-2xl overflow-hidden">
          {list.map((c) => (
            <li key={`${c.name}|${c.phone}`}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(c); setFocus(false) }} className="w-full text-left px-3.5 py-2 hover:bg-accent">
                <span className="block text-sm font-semibold text-foreground">{c.name}</span>
                <span className="block text-[11px] text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(' · ') || 'Client connu'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ éditeur
export default function DocumentEditor({ kind, initial, clients = [], onClose, onSaved }) {
  const isQuote = kind === 'devis'
  const [today] = useState(todayIso)
  const [form, setForm] = useState(() => {
    const f = fromRow(kind, initial)
    if (isQuote && !f.valid_until) f.valid_until = addDays(today, QUOTE_VALIDITY_DAYS)
    return f
  })
  const [picker, setPicker] = useState(false)
  const [confirmIssue, setConfirmIssue] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [mobileView, setMobileView] = useState('form')

  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const setClient = (patch) => setForm((f) => ({ ...f, client: { ...f.client, ...patch } }))

  const lines = cleanItems(form.items)
  const totals = computeTotals(lines)
  const bonus = Number(form.qualirepar_bonus) > 0 ? Number(form.qualirepar_bonus) : 0
  const bonusError = bonus > 0 && bonus >= totals.total ? 'Le bonus QualiRépar doit être inférieur au total.' : ''
  const canIssue = form.client.name.trim() && lines.length > 0 && totals.total >= 0 && !bonusError

  // Aperçu : objet stable tant que le formulaire ne change pas.
  const previewDoc = useMemo(() => ({
    type: isQuote ? 'devis' : 'facture',
    number: isQuote ? form.number : null,
    draft: !isQuote,
    date: isQuote ? (form.created_at || today) : today,
    serviceDate: form.service_date,
    dueDate: form.due_date,
    validUntil: form.valid_until,
    client: form.client,
    device: form.device,
    imei: form.imei,
    items: cleanItems(form.items),
    notes: form.notes,
    payment: { status: form.payment_status, method: form.payment_method },
    qualireparBonus: Number(form.qualirepar_bonus) > 0 ? Number(form.qualirepar_bonus) : 0,
  }), [form, isQuote, today])

  const save = async (issue = false) => {
    setError('')
    setBusy(issue ? 'issue' : 'save')
    try {
      const row = isQuote ? await saveQuote(toQuoteDraft(form)) : await saveInvoice(toInvoiceDraft(form), { issue })
      onSaved(row, { issued: issue })
    } catch (e) {
      setError(e.message)
      setConfirmIssue(false)
    } finally {
      setBusy('')
    }
  }

  const title = isQuote
    ? (form.id ? `Devis ${form.number || ''}` : 'Nouveau devis')
    : (form.id ? 'Brouillon de facture' : 'Nouvelle facture')

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      size="xl"
      icon={isQuote ? FileSignature : FileText}
      title={title}
      subtitle={isQuote ? `Valable ${QUOTE_VALIDITY_DAYS} jours, prix TTC` : 'Le numéro définitif est attribué à l’émission'}
      footer={(
        <>
          {error && <p className="mr-auto text-sm font-semibold text-red-300">{error}</p>}
          <span className="mr-auto hidden md:inline text-sm text-muted-foreground">
            {!error && <>Total : <b className="text-foreground tabular-nums">{euro(totals.total)}</b>{bonus > 0 && <> · client : <b className="text-foreground tabular-nums">{euro(totals.total - bonus)}</b></>}</>}
          </span>
          <Btn variant="ghost" onClick={onClose} disabled={Boolean(busy)}>Annuler</Btn>
          {isQuote ? (
            <Btn variant="primary" icon={FileSignature} busy={busy === 'save'} disabled={!form.client.name.trim() || !lines.length} onClick={() => save(false)}>
              {form.id ? 'Enregistrer' : 'Créer le devis'}
            </Btn>
          ) : (
            <>
              <Btn icon={Pencil} busy={busy === 'save'} disabled={Boolean(busy)} onClick={() => save(false)}>Enregistrer le brouillon</Btn>
              <Btn variant="success" icon={Send} disabled={!canIssue || Boolean(busy)} onClick={() => setConfirmIssue(true)}>Émettre la facture</Btn>
            </>
          )}
        </>
      )}
    >
      <div className="md:hidden mb-3 grid grid-cols-2 gap-1 rounded-xl bg-background p-1 border border-border">
        {[['form', 'Saisie', Pencil], ['preview', 'Aperçu PDF', Eye]].map(([k, label, Icon]) => (
          <button key={k} type="button" onClick={() => setMobileView(k)} className={cn('flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-bold', mobileView === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5">
        <div className={cn('space-y-4 min-w-0', mobileView !== 'form' && 'hidden md:block')}>
          <Section icon={User} title="Client">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Nom *">
                <ClientName
                  value={form.client.name}
                  clients={clients}
                  onChange={(name) => setClient({ name })}
                  onPick={(c) => setClient({ name: c.name, phone: c.phone || form.client.phone, email: c.email || form.client.email, address: c.address || form.client.address })}
                />
              </Field>
              <Field label="Téléphone">
                <input value={form.client.phone} onChange={(e) => setClient({ phone: e.target.value })} className={inputCls} inputMode="tel" placeholder="06 00 00 00 00" />
              </Field>
              <Field label="E-mail">
                <input value={form.client.email} onChange={(e) => setClient({ email: e.target.value })} className={inputCls} inputMode="email" placeholder="client@exemple.fr" />
              </Field>
              <Field label="Adresse" hint="Obligatoire pour un client professionnel">
                <textarea rows={2} value={form.client.address} onChange={(e) => setClient({ address: e.target.value })} className={inputCls} placeholder={'12 rue Exemple\n31000 Toulouse'} />
              </Field>
            </div>
          </Section>

          <Section icon={Smartphone} title="Appareil">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Modèle">
                <input value={form.device} onChange={(e) => set({ device: e.target.value })} className={inputCls} placeholder="Ex : iPhone 13 128 Go" />
              </Field>
              <Field label="IMEI / n° de série">
                <input value={form.imei} onChange={(e) => set({ imei: e.target.value })} className={cn(inputCls, 'font-mono')} placeholder="Facultatif" />
              </Field>
              <Field label="Bonus réparation QualiRépar (€)" hint={bonusError || 'Déduit de ce que paie le client ; la TVA reste sur le prix total.'}>
                <input type="number" min="0" step="1" value={form.qualirepar_bonus} onChange={(e) => set({ qualirepar_bonus: e.target.value })}
                  className={cn(inputCls, bonusError && 'border-red-500')} placeholder="Aucun" />
              </Field>
            </div>
          </Section>

          <Section icon={ListOrdered} title="Prestations et articles">
            <LinesEditor items={form.items} onChange={(items) => set({ items })} onPickFromGrid={() => setPicker(true)} />
          </Section>

          {isQuote ? (
            <Section icon={CalendarClock} title="Validité">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Valable jusqu’au">
                  <input type="date" value={form.valid_until} onChange={(e) => set({ valid_until: e.target.value })} className={inputCls} />
                </Field>
              </div>
            </Section>
          ) : (
            <Section icon={Wallet} title="Paiement">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-background p-1 border border-border">
                {[['payee', 'Payée'], ['a_payer', 'À payer']].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => set({ payment_status: k })}
                    className={cn('rounded-lg py-2 text-sm font-bold', form.payment_status === k ? (k === 'payee' ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-slate-950') : 'text-muted-foreground')}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {form.payment_status === 'payee' ? (
                  <Field label="Mode de paiement">
                    <select value={form.payment_method} onChange={(e) => set({ payment_method: e.target.value })} className={inputCls}>
                      {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                  </Field>
                ) : (
                  <Field label="À régler avant le" hint="Vide = à réception">
                    <input type="date" value={form.due_date} min={today} onChange={(e) => set({ due_date: e.target.value })} className={inputCls} />
                  </Field>
                )}
                <Field label="Date de la prestation" hint="Si différente de la date de la facture">
                  <input type="date" value={form.service_date} max={today} onChange={(e) => set({ service_date: e.target.value })} className={inputCls} />
                </Field>
              </div>
            </Section>
          )}

          <Section icon={StickyNote} title="Observations">
            <textarea rows={3} value={form.notes} onChange={(e) => set({ notes: e.target.value })} className={inputCls}
              placeholder={isQuote ? 'Ex : pièce de qualité origine, délai 48 h après acceptation.' : 'Ex : appareil restitué testé, garantie 3 mois.'} />
          </Section>
        </div>

        <div className={cn('min-w-0', mobileView !== 'preview' && 'hidden md:block')}>
          <div className="xl:sticky xl:top-0 space-y-2">
            <p className="text-xs text-muted-foreground">{isQuote ? 'Aperçu du devis' : 'Aperçu (brouillon, sans valeur tant qu’il n’est pas émis)'}</p>
            <PdfFrame doc={previewDoc} />
          </div>
        </div>
      </div>

      <PrestationPicker open={picker} onClose={() => setPicker(false)} onPick={(line, deviceName) => setForm((f) => {
        const items = f.items.filter((l) => String(l.description || '').trim() || Number(l.price))
        return { ...f, items: [...items, line], device: f.device || deviceName }
      })} />

      <ConfirmDialog
        open={confirmIssue}
        title="Émettre la facture ?"
        confirmLabel="Émettre"
        variant="success"
        busy={busy === 'issue'}
        onClose={() => setConfirmIssue(false)}
        onConfirm={() => save(true)}
      >
        <p>La facture reçoit son <b>numéro définitif</b> et ne pourra plus être modifiée ni supprimée.</p>
        <p className="text-muted-foreground">Client : <b className="text-foreground">{form.client.name}</b> · Total : <b className="text-foreground">{euro(totals.total)}</b> · {form.payment_status === 'payee' ? `payée (${form.payment_method})` : 'à payer'}</p>
        <p className="text-muted-foreground text-xs">En cas d’erreur, l’administrateur pourra l’annuler par un avoir.</p>
      </ConfirmDialog>
    </Modal>
  )
}
