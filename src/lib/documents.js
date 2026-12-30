// Factures, avoirs et devis : calculs, lecture et écriture.
// Les règles (numéros continus, facture émise inaltérable, avoir réservé à l'administrateur…) sont
// appliquées par la base (migration 20261228200000_factures_devis.sql du dépôt caisse) ; ce module
// fait les mêmes calculs pour l'affichage et explique les refus en français.
import { supabase, fetchAll } from './supabase'

export const VAT_RATE = 20
export const PAYMENT_METHODS = ['Carte', 'Espèces', 'Carte + espèces', 'Virement', 'Chèque', 'Autre']
export const QUOTE_VALIDITY_DAYS = 30

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100

// ------------------------------------------------------------------ dates et montants
export const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
export const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE')
}
const asDate = (v) => (v ? new Date(String(v).length === 10 ? `${v}T12:00:00` : v) : null)
export const dateFr = (v) => (v ? asDate(v).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : '')
export const dateLongFr = (v) => (v ? asDate(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }) : '')
export const monthKey = (v) => (v ? asDate(v).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 7) : '')
export const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number)
  const s = new Date(y, m - 1, 15).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const eurFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
export const euro = (n) => eurFmt.format(Number(n) || 0)
// Pour les PDF : les polices de base ne connaissent pas les espaces fines insécables.
export const euroPdf = (n) => euro(n).replace(/[\u202f\u00a0]/g, ' ')

// Saisie d'un montant : « 12,50 », « 12.5 », « 1 200 », « -10 ». Vide = 0. null si illisible.
export function parseAmount(raw) {
  const s = String(raw ?? '').replace(/[\s\u202f\u00a0€]/g, '').replace(',', '.')
  if (!s) return 0
  return /^-?\d{1,7}(\.\d{1,2})?$/.test(s) ? Number(s) : null
}

// ------------------------------------------------------------------ lignes et totaux
export const emptyLine = (patch = {}) => ({ description: '', quantity: 1, price: 0, vat_mode: 'normal', ...patch })

const qtyOf = (l) => (l.quantity === '' || l.quantity == null || Number.isNaN(Number(l.quantity)) ? 1 : Number(l.quantity))
export const lineTotal = (l) => r2(qtyOf(l) * (Number(l.price) || 0))

// Même calcul que la fonction doc_totals de la base (TVA arrondie ligne par ligne).
export function computeTotals(items = []) {
  let total = 0
  let ht = 0
  let vat = 0
  let marge = 0
  for (const l of items) {
    const ttc = lineTotal(l)
    total += ttc
    if (l.vat_mode === 'marge') {
      marge += ttc
    } else {
      const lineHt = r2(ttc / (1 + (Number(l.vat_rate) || VAT_RATE) / 100))
      ht += lineHt
      vat += r2(ttc - lineHt)
    }
  }
  return { total: r2(total), total_ht: r2(ht), total_vat: r2(vat), total_marge: r2(marge) }
}

// Lignes propres à enregistrer : sans ligne vide, montants en nombres.
export const cleanItems = (items) => items
  .filter((l) => String(l.description || '').trim() || Number(l.price))
  .map((l) => ({
    description: String(l.description || '').trim(),
    quantity: qtyOf(l),
    price: r2(l.price),
    vat_mode: l.vat_mode === 'marge' ? 'marge' : 'normal',
    ...(l.ref ? { ref: l.ref } : {}),
  }))

// ------------------------------------------------------------------ statuts
export function invoiceState(inv) {
  if (inv.kind === 'avoir') return { key: 'avoir', label: 'Avoir', tone: 'violet' }
  if (inv.status === 'brouillon') return { key: 'brouillon', label: 'Brouillon', tone: 'slate' }
  if (inv.status === 'annulee') return { key: 'annulee', label: 'Annulée (avoir)', tone: 'red' }
  if (inv.payment_status === 'a_payer') {
    const late = inv.due_date && inv.due_date < todayIso()
    return late ? { key: 'retard', label: 'En retard', tone: 'orange' } : { key: 'a_payer', label: 'À payer', tone: 'amber' }
  }
  return { key: 'payee', label: 'Payée', tone: 'green' }
}

export function quoteState(q) {
  if (q.status === 'facture') return { key: 'facture', label: 'Facturé', tone: 'blue' }
  if (q.status === 'accepte') return { key: 'accepte', label: 'Accepté', tone: 'green' }
  if (q.status === 'refuse') return { key: 'refuse', label: 'Refusé', tone: 'red' }
  if (q.valid_until && q.valid_until < todayIso()) return { key: 'expire', label: 'Expiré', tone: 'orange' }
  return { key: 'en_attente', label: 'En attente', tone: 'amber' }
}

// ------------------------------------------------------------------ erreurs
export function explainError(error) {
  const msg = error?.message || String(error || '')
  if (error?.code === '42501' || /row-level security|réservés? à l/i.test(msg)) {
    return /réservé/i.test(msg) ? msg : 'Action réservée à l’administrateur.'
  }
  if (error?.code === '23505') {
    if (/invoices_tx_once/.test(msg)) return 'Une facture existe déjà pour ce ticket de caisse.'
    if (/invoices_sale_once/.test(msg)) return 'Une facture existe déjà pour cette vente.'
    return 'Ce document existe déjà.'
  }
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Pas de connexion : rien n’a été enregistré.'
  return msg || 'Erreur inconnue.'
}
const must = ({ data, error }) => {
  if (error) throw new Error(explainError(error))
  return data
}

// ------------------------------------------------------------------ factures
export const loadInvoices = () =>
  fetchAll(() => supabase.from('invoices').select('*').order('createdat', { ascending: false }).order('id'))

// Bonus QualiRépar déduit (montant positif) ou rien.
const bonusOrNull = (v) => (Number(v) > 0 ? Math.round(Number(v) * 100) / 100 : null)

// Champs modifiables d'un brouillon (le reste est calculé par la base).
const invoiceRow = (d) => ({
  clientname: d.clientname?.trim() || '',
  clientphone: d.clientphone?.trim() || '',
  clientaddress: d.clientaddress?.trim() || '',
  client_email: d.client_email?.trim() || null,
  device: d.device?.trim() || null,
  imei: d.imei?.trim() || '',
  items: cleanItems(d.items || []),
  notes: d.notes?.trim() || '',
  service_date: d.service_date || null,
  payment_status: d.payment_status === 'a_payer' ? 'a_payer' : 'payee',
  payment_method: d.payment_status === 'a_payer' ? null : (d.payment_method || null),
  due_date: d.payment_status === 'a_payer' ? (d.due_date || null) : null,
  qualirepar_bonus: bonusOrNull(d.qualirepar_bonus),
  ...(d.quote_id ? { quote_id: d.quote_id } : {}),
  ...(d.transaction_id ? { transaction_id: d.transaction_id } : {}),
  ...(d.sale_id ? { sale_id: d.sale_id } : {}),
})

// Enregistre un brouillon (création ou mise à jour) ; issue = true l'émet dans la foulée.
export async function saveInvoice(draft, { issue = false } = {}) {
  const row = { ...invoiceRow(draft), status: issue ? 'emise' : 'brouillon' }
  const q = draft.id
    ? supabase.from('invoices').update(row).eq('id', draft.id).eq('status', 'brouillon')
    : supabase.from('invoices').insert(row)
  const data = must(await q.select().maybeSingle())
  if (!data) throw new Error('Cette facture a déjà été émise : elle ne peut plus être modifiée.')
  return data
}

export async function deleteInvoiceDraft(id) {
  const data = must(await supabase.from('invoices').delete().eq('id', id).eq('status', 'brouillon').select('id'))
  if (!data.length) throw new Error('Seul un brouillon peut être supprimé.')
}

export async function setInvoicePayment(id, { payment_status, payment_method, due_date }) {
  const patch = payment_status === 'a_payer'
    ? { payment_status, due_date: due_date || null }
    : { payment_status: 'payee', payment_method: payment_method || null, paid_at: new Date().toISOString() }
  return must(await supabase.from('invoices').update(patch).eq('id', id).select().single())
}

export async function setInvoiceEmail(id, client_email) {
  return must(await supabase.from('invoices').update({ client_email: client_email || null }).eq('id', id).select().single())
}

export const createCreditNote = async (id, reason) =>
  must(await supabase.rpc('create_credit_note', { p_invoice: id, p_reason: reason || null }))

// ------------------------------------------------------------------ devis
export const loadQuotes = () =>
  fetchAll(() => supabase.from('quotes').select('*').order('created_at', { ascending: false }).order('id'))

const quoteRow = (d) => ({
  client_name: d.client_name?.trim() || '',
  client_phone: d.client_phone?.trim() || null,
  client_email: d.client_email?.trim() || null,
  client_address: d.client_address?.trim() || null,
  device: d.device?.trim() || null,
  imei: d.imei?.trim() || null,
  items: cleanItems(d.items || []),
  notes: d.notes?.trim() || null,
  valid_until: d.valid_until || null,
  qualirepar_bonus: bonusOrNull(d.qualirepar_bonus),
})

export async function saveQuote(draft) {
  const row = quoteRow(draft)
  const q = draft.id
    ? supabase.from('quotes').update(row).eq('id', draft.id)
    : supabase.from('quotes').insert(row)
  return must(await q.select().single())
}

export const setQuoteStatus = async (id, status) =>
  must(await supabase.from('quotes').update({ status }).eq('id', id).select().single())

export const signQuote = async (id, signature, signedName) =>
  must(await supabase.from('quotes').update({ signature, signed_name: signedName?.trim() || null, status: 'accepte' })
    .eq('id', id).select().single())

// Renvoie l'identifiant du brouillon de facture (la fonction de la base renvoie la ligne complète).
export async function quoteToInvoice(id) {
  const data = must(await supabase.rpc('quote_to_invoice', { p_quote: id }))
  return typeof data === 'string' ? data : data?.id
}

export async function deleteQuote(id) {
  must(await supabase.from('quotes').delete().eq('id', id))
}

// ------------------------------------------------------------------ tickets de caisse
const PAY_LABELS = { 'Carte Bancaire': 'Carte', CB: 'Carte', Cash: 'Espèces' }

export async function loadTickets(days = 120) {
  const since = new Date(Date.now() - days * 864e5).toISOString()
  const rows = must(await supabase.from('transactions')
    .select('id, number, ticket_number, created_at, kind, items, discount_ttc, total_ttc, payment_method, customer_name, customer_phone, customer_email, cancels_id')
    .gte('created_at', since).order('number', { ascending: false }).limit(500))
  const cancelled = new Set(rows.filter((t) => t.cancels_id).map((t) => t.cancels_id))
  return rows.filter((t) => ['vente', 'solde'].includes(t.kind) && !cancelled.has(t.id))
}

// Brouillon de facture à partir d'un ticket : mêmes lignes, remises en lignes négatives, même total.
export function ticketToDraft(tx) {
  const items = []
  for (const it of tx.items || []) {
    items.push(emptyLine({ description: it.name, quantity: Number(it.quantity) || 1, price: Number(it.unit_price_ttc) || 0 }))
    if (Number(it.discount_ttc) > 0) items.push(emptyLine({ description: `Remise ${it.name}`, quantity: 1, price: -Number(it.discount_ttc) }))
  }
  if (Number(tx.discount_ttc) > 0) items.push(emptyLine({ description: 'Remise', quantity: 1, price: -Number(tx.discount_ttc) }))
  const gap = r2(Number(tx.total_ttc) - computeTotals(items).total)
  if (gap) items.push(emptyLine({ description: 'Ajustement (ticket de caisse)', quantity: 1, price: gap }))
  return {
    clientname: tx.customer_name || '',
    clientphone: tx.customer_phone || '',
    client_email: tx.customer_email || '',
    items,
    notes: `Facture du ticket de caisse ${tx.ticket_number} du ${dateFr(tx.created_at)}.`,
    service_date: new Date(tx.created_at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }),
    payment_status: 'payee',
    payment_method: PAY_LABELS[tx.payment_method] || tx.payment_method || 'Carte',
    transaction_id: tx.id,
  }
}

// ------------------------------------------------------------------ ventes du suivi
const SALE_PAY = { 'Espèces + Carte': 'Carte + espèces', 'Multi-paiement': 'Autre', 'Non précisé': null }

// Brouillon de facture à partir d'une vente du « Suivi des ventes ».
export function saleToDraft(sale) {
  const label = [sale.service, sale.phone].filter(Boolean).join(' ')
  const paid = sale.status === 'Terminé'
  const acompte = Number(sale.acompte) || 0
  return {
    clientname: sale.client && !/^client( comptoir| anonyme)?$/i.test(sale.client.trim()) ? sale.client.trim() : '',
    clientphone: sale.clientPhone || '',
    client_email: sale.email || '',
    device: sale.phone || '',
    imei: sale.imei || '',
    items: [emptyLine({ description: label || 'Prestation', price: Number(sale.price) || 0 })],
    notes: acompte > 0 && !paid ? `Acompte déjà versé : ${euro(acompte)}.` : '',
    service_date: sale.date ? String(sale.date).slice(0, 10) : null,
    payment_status: paid ? 'payee' : 'a_payer',
    payment_method: (sale.paymentMethod in SALE_PAY ? SALE_PAY[sale.paymentMethod] : sale.paymentMethod) || 'Carte',
    sale_id: sale.id,
    qualirepar_bonus: sale.qualirepar ? Number(sale.qualirepar_bonus) || null : null,
  }
}

// Une seule facture par vente : renvoie celle qui existe, sinon crée le brouillon. Renvoie son identifiant.
export async function invoiceForSale(sale) {
  const found = must(await supabase.from('invoices').select('id').eq('sale_id', sale.id).eq('kind', 'facture').neq('status', 'annulee').limit(1))
  if (found.length) return found[0].id
  return (await saveInvoice(saleToDraft(sale))).id
}

// ------------------------------------------------------------------ export comptable
const csvCell = (v) => {
  const s = v == null ? '' : String(v)
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const num = (n) => (Number(n) || 0).toFixed(2).replace('.', ',')

export function accountingCsv(invoices) {
  const byId = new Map(invoices.map((i) => [i.id, i]))
  const head = ['Numéro', 'Type', 'Date', 'Client', 'Total HT', 'TVA 20 %', 'Biens d’occasion (marge)', 'Total TTC',
    'Bonus QualiRépar (à recevoir de l’éco-organisme)', 'Paiement', 'Mode de paiement', 'Payée le', 'Facture annulée par / annule',
    'Ticket de caisse lié']
  const rows = invoices
    .filter((i) => i.status !== 'brouillon')
    .sort((a, b) => String(a.number).localeCompare(String(b.number)))
    .map((i) => [
      i.number, i.kind === 'avoir' ? 'Avoir' : 'Facture', dateFr(i.issued_at || i.createdat), i.clientname,
      num(i.total_ht), num(i.total_vat), num(i.total_marge), num(i.total), i.qualirepar_bonus ? num(i.qualirepar_bonus) : '',
      i.kind === 'avoir' ? '' : (i.payment_status === 'a_payer' ? 'À payer' : 'Payée'), i.payment_method || '', dateFr(i.paid_at),
      i.kind === 'avoir' ? (byId.get(i.credit_of)?.number || '') : (invoices.find((a) => a.credit_of === i.id)?.number || ''),
      i.transaction_id ? 'oui (déjà dans la caisse)' : '',
    ])
  return `\ufeff${[head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')}`
}

export function downloadText(text, name, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ------------------------------------------------------------------ fiche client (suggestions)
// Clients connus d'après les factures, devis et ventes : nom → coordonnées les plus récentes.
export function knownClients({ invoices = [], quotes = [], sales = [] }) {
  const map = new Map()
  const add = (name, phone, email, address, at) => {
    const n = String(name || '').trim()
    if (!n || /^client( comptoir| anonyme)?$/i.test(n)) return
    const key = `${n.toLowerCase()}|${String(phone || '').replace(/\D/g, '')}`
    const prev = map.get(key)
    if (prev && prev.at >= at) return
    map.set(key, { name: n, phone: phone || '', email: email || '', address: address || '', at: at || '' })
  }
  for (const i of invoices) add(i.clientname, i.clientphone, i.client_email, i.clientaddress, i.createdat)
  for (const q of quotes) add(q.client_name, q.client_phone, q.client_email, q.client_address, q.created_at)
  for (const s of sales) add(s.client, s.clientPhone, s.email, '', s.date)
  return [...map.values()].sort((a, b) => String(b.at).localeCompare(String(a.at)))
}
