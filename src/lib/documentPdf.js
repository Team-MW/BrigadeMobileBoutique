// PDF des factures, avoirs et devis (dessin vectoriel jsPDF, même charte que les attestations).
//
// doc = {
//   type: 'facture' | 'avoir' | 'devis', number, draft,
//   date, serviceDate, dueDate, validUntil,
//   client: { name, phone, email, address }, device, imei,
//   items: [{ description, quantity, price, vat_mode }], notes,
//   payment: { status: 'payee' | 'a_payer', method, paidAt },
//   creditOf: { number, date }, creditReason, quoteNumber, ticketNumber,
//   signature, signedName, signedAt,
// }
import { jsPDF } from 'jspdf'
import { COMPANY } from '@/lib/company'
import {
  NAVY, NAVY_SOFT, YELLOW, INK, MUTED, CARD_BG, BORDER, PAGE_W, PAGE_H, M, CONTENT_W, HEADER_H,
  loadLogo, setColor, drawBrandHeader, drawBrandFooter, fileSafe,
} from '@/lib/pdfBrand'
import { computeTotals, lineTotal, euroPdf, dateFr, dateLongFr } from '@/lib/documents'
import { getQrSettingsCached } from '@/lib/qualirepar'

const TITLES = { facture: 'FACTURE', avoir: 'AVOIR', devis: 'DEVIS' }
const BOTTOM = PAGE_H - 26 // le pied de page commence en dessous
const ORANGE = [234, 88, 12]
const GREEN = [21, 128, 61]
const pdfText = (s) => String(s ?? '').replace(/[\u202f\u00a0]/g, ' ').replace(/[→⇒]/g, '->')

function card(pdf, { x, y, w, label, accent, rows }) {
  // hauteur selon le contenu
  let h = 13
  const prepared = rows.map((r) => {
    pdf.setFont(r.mono ? 'courier' : 'helvetica', r.bold ? 'bold' : 'normal')
    pdf.setFontSize(r.size || 9.5)
    const text = r.label ? `${r.label} : ${pdfText(r.value)}` : pdfText(r.value)
    const lines = pdf.splitTextToSize(text, w - 12)
    h += lines.length * 4.7
    return { ...r, lines }
  })
  h = Math.max(h + 2, 28)
  return {
    h,
    draw: (height = h) => {
      setColor(pdf, 'fill', CARD_BG)
      pdf.roundedRect(x, y, w, height, 2.5, 2.5, 'F')
      setColor(pdf, 'fill', accent)
      pdf.rect(x, y + 3, 1.4, height - 6, 'F')
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(7.5)
      setColor(pdf, 'text', NAVY_SOFT)
      pdf.text(label, x + 6, y + 7.5, { charSpace: 0.6 })
      let cy = y + 13.5
      for (const r of prepared) {
        pdf.setFont(r.mono ? 'courier' : 'helvetica', r.bold ? 'bold' : 'normal')
        pdf.setFontSize(r.size || 9.5)
        setColor(pdf, 'text', r.muted ? MUTED : INK)
        pdf.text(r.lines, x + 6, cy)
        cy += r.lines.length * 4.7
      }
    },
  }
}

export async function buildDocumentPdf(doc) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  const logo = await loadLogo()
  const totals = computeTotals(doc.items || [])
  const title = TITLES[doc.type] || 'DOCUMENT'
  const isQuote = doc.type === 'devis'
  const isCredit = doc.type === 'avoir'
  const draft = Boolean(doc.draft)
  const label = `${title.charAt(0)}${title.slice(1).toLowerCase()}`
  // Bonus QualiRépar : payé par l'éco-organisme pour le compte du client (le total TTC ne change pas).
  const bonus = !isCredit && Number(doc.qualireparBonus) > 0 ? Number(doc.qualireparBonus) : 0
  const clientPart = Math.round((totals.total - bonus) * 100) / 100
  const qr = bonus ? await getQrSettingsCached() : null

  pdf.setProperties({
    title: `${label} ${doc.number || '(brouillon)'} - ${doc.client?.name || ''}`.trim(),
    author: COMPANY.legalName,
    subject: label,
    creator: `${COMPANY.legalName} (${COMPANY.tradeName})`,
  })

  // ------------------------------------------------ page 1 : en-tête
  drawBrandHeader(pdf, logo)
  let y = HEADER_H + 17
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(24)
  setColor(pdf, 'text', NAVY)
  pdf.text(title, M, y)

  // Numéro dans un cadre à droite
  const boxW = 74
  const boxX = PAGE_W - M - boxW
  setColor(pdf, 'draw', draft ? ORANGE : NAVY)
  pdf.setLineWidth(0.6)
  pdf.roundedRect(boxX, y - 9, boxW, 13, 2, 2, 'S')
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(7)
  setColor(pdf, 'text', draft ? ORANGE : NAVY_SOFT)
  pdf.text(draft ? 'BROUILLON - SANS VALEUR' : `${title} N°`, boxX + boxW / 2, y - 4.8, { align: 'center', charSpace: 0.4 })
  pdf.setFont('courier', 'bold')
  pdf.setFontSize(12)
  setColor(pdf, 'text', draft ? ORANGE : INK)
  pdf.text(draft ? 'non numérotée' : pdfText(doc.number || ''), boxX + boxW / 2, y + 1.2, { align: 'center' })

  y += 7
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  setColor(pdf, 'text', MUTED)
  const when = doc.date ? dateLongFr(doc.date) : dateLongFr(new Date().toISOString())
  pdf.text(isQuote ? `Établi le ${when}` : `${draft ? 'Préparée' : 'Émise'} le ${when}`, M, y)
  if (isQuote && doc.validUntil) pdf.text(`Valable jusqu'au ${dateLongFr(doc.validUntil)}`, PAGE_W - M, y, { align: 'right' })
  if (!isQuote && !isCredit && doc.payment?.status === 'a_payer' && doc.dueDate) {
    pdf.text(`Échéance : ${dateLongFr(doc.dueDate)}`, PAGE_W - M, y, { align: 'right' })
  }
  y += 3.5
  setColor(pdf, 'draw', BORDER)
  pdf.setLineWidth(0.3)
  pdf.line(M, y, PAGE_W - M, y)
  y += 6

  // ------------------------------------------------ cartes client / détails
  const c = doc.client || {}
  const clientRows = [{ value: c.name || 'Client', bold: true, size: 11.5 }]
  for (const l of String(c.address || '').split('\n').map((s) => s.trim()).filter(Boolean)) clientRows.push({ value: l })
  if (c.phone) clientRows.push({ value: `Tél. : ${c.phone}`, muted: true, size: 9 })
  if (c.email) clientRows.push({ value: c.email, muted: true, size: 9 })

  const details = []
  if (doc.serviceDate && dateFr(doc.serviceDate) !== dateFr(doc.date)) {
    details.push({ label: isQuote ? 'Intervention prévue' : 'Date de la prestation', value: dateLongFr(doc.serviceDate) })
  }
  if (doc.device) details.push({ label: 'Appareil', value: doc.device, bold: true })
  if (doc.imei) details.push({ label: 'IMEI / n° de série', value: doc.imei, mono: true, size: 9 })
  if (isCredit && doc.creditOf?.number) {
    details.push({ label: 'Annule la facture', value: `${doc.creditOf.number}${doc.creditOf.date ? ` du ${dateFr(doc.creditOf.date)}` : ''}`, bold: true })
  }
  if (doc.quoteNumber) details.push({ label: 'Devis', value: doc.quoteNumber })
  if (doc.ticketNumber) details.push({ label: 'Ticket de caisse', value: doc.ticketNumber })
  if (!details.length) details.push({ value: isQuote ? 'Prix TTC, TVA 20 % incluse.' : 'Prix TTC, TVA 20 % incluse.', muted: true, size: 9 })

  const gap = 6
  const cw = (CONTENT_W - gap) / 2
  const left = card(pdf, { x: M, y, w: cw, label: 'CLIENT', accent: NAVY, rows: clientRows })
  const right = card(pdf, { x: M + cw + gap, y, w: cw, label: isQuote ? 'DEVIS' : 'DÉTAILS', accent: YELLOW, rows: details })
  const ch = Math.max(left.h, right.h)
  left.draw(ch)
  right.draw(ch)
  y += ch + 8

  // ------------------------------------------------ tableau des lignes
  const col = { qty: 16, unit: 30, total: 32 }
  const descW = CONTENT_W - col.qty - col.unit - col.total
  const xQty = M + descW
  const xUnit = xQty + col.qty
  const xTotal = xUnit + col.unit
  const hasMarge = (doc.items || []).some((l) => l.vat_mode === 'marge')

  const tableHead = () => {
    setColor(pdf, 'fill', NAVY)
    pdf.roundedRect(M, y, CONTENT_W, 8, 1.5, 1.5, 'F')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(7.5)
    setColor(pdf, 'text', [255, 255, 255])
    pdf.text('DÉSIGNATION', M + 4, y + 5.3, { charSpace: 0.4 })
    pdf.text('QTÉ', xQty + col.qty / 2, y + 5.3, { align: 'center' })
    pdf.text('P.U. TTC', xUnit + col.unit - 3, y + 5.3, { align: 'right' })
    pdf.text('TOTAL TTC', xTotal + col.total - 3, y + 5.3, { align: 'right' })
    y += 8
  }
  const newPage = () => {
    pdf.addPage()
    setColor(pdf, 'fill', NAVY)
    pdf.rect(0, 0, PAGE_W, 14, 'F')
    setColor(pdf, 'fill', YELLOW)
    pdf.rect(0, 14, PAGE_W, 1.2, 'F')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(11)
    setColor(pdf, 'text', [255, 255, 255])
    pdf.text(COMPANY.legalName, M, 9.2)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9)
    pdf.text(`${label} ${doc.number || '(brouillon)'} - suite`, PAGE_W - M, 9.2, { align: 'right' })
    y = 24
  }

  tableHead()
  const items = (doc.items || []).filter((l) => String(l.description || '').trim() || Number(l.price))
  items.forEach((l, i) => {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9.5)
    const desc = `${pdfText(l.description || '-')}${l.vat_mode === 'marge' ? ' (1)' : ''}`
    const lines = pdf.splitTextToSize(desc, descW - 7)
    const rowH = Math.max(8, lines.length * 4.4 + 3.6)
    if (y + rowH > BOTTOM) {
      newPage()
      tableHead()
    }
    if (i % 2 === 1) {
      setColor(pdf, 'fill', CARD_BG)
      pdf.rect(M, y, CONTENT_W, rowH, 'F')
    }
    setColor(pdf, 'text', INK)
    pdf.text(lines, M + 4, y + 5.2)
    const qty = Number(l.quantity ?? 1)
    pdf.text(String(Number.isInteger(qty) ? qty : qty.toFixed(2).replace('.', ',')), xQty + col.qty / 2, y + 5.2, { align: 'center' })
    pdf.text(euroPdf(l.price), xUnit + col.unit - 3, y + 5.2, { align: 'right' })
    pdf.setFont('helvetica', 'bold')
    pdf.text(euroPdf(lineTotal(l)), xTotal + col.total - 3, y + 5.2, { align: 'right' })
    y += rowH
  })
  if (!items.length) {
    pdf.setFont('helvetica', 'italic')
    pdf.setFontSize(9)
    setColor(pdf, 'text', MUTED)
    pdf.text('Aucune ligne.', M + 4, y + 5.5)
    y += 9
  }
  setColor(pdf, 'draw', BORDER)
  pdf.line(M, y, PAGE_W - M, y)
  y += 6

  // ------------------------------------------------ totaux + bloc paiement
  const totalRows = []
  if (totals.total_ht || totals.total_vat || !hasMarge) {
    totalRows.push(['Total HT', euroPdf(totals.total_ht)])
    totalRows.push([`TVA ${20} %`, euroPdf(totals.total_vat)])
  }
  if (hasMarge) totalRows.push(['Biens d\'occasion (1)', euroPdf(totals.total_marge)])
  const totalsH = totalRows.length * 6 + 14 + (bonus ? 14 : 0)
  const paymentLines = []
  if (isQuote) {
    paymentLines.push({ text: 'Devis gratuit.', bold: true })
    if (doc.validUntil) paymentLines.push({ text: `Prix TTC valables jusqu'au ${dateLongFr(doc.validUntil)}.` })
    if (bonus) paymentLines.push({ text: `Bonus réparation QualiRépar de ${euroPdf(bonus)} déduit pour un appareil éligible (hors garantie) : reste à charge ${euroPdf(clientPart)}.` })
    paymentLines.push({ text: 'Délai de réparation communiqué à l\'acceptation du devis.', muted: true })
  } else if (isCredit) {
    if (doc.creditOf?.number) paymentLines.push({ text: `Avoir annulant la facture ${doc.creditOf.number}${doc.creditOf.date ? ` du ${dateFr(doc.creditOf.date)}` : ''}.`, bold: true })
    if (doc.creditReason) paymentLines.push({ text: `Motif : ${doc.creditReason}` })
    paymentLines.push({ text: 'Montant remboursé ou déduit selon le mode de règlement d\'origine.', muted: true })
  } else if (doc.payment?.status === 'a_payer') {
    paymentLines.push({ text: doc.dueDate ? `À régler avant le ${dateLongFr(doc.dueDate)}.` : 'À régler à réception.', bold: true, color: ORANGE })
    if (bonus) paymentLines.push({ text: `Montant à régler par le client : ${euroPdf(clientPart)} (bonus QualiRépar de ${euroPdf(bonus)} réglé par l'éco-organisme).` })
    paymentLines.push({ text: `Règlement : carte, espèces ou virement auprès de ${COMPANY.tradeName}.`, muted: true })
  } else if (!draft) {
    const paid = doc.payment?.paidAt ? dateFr(doc.payment.paidAt) : dateFr(doc.date)
    if (bonus) {
      paymentLines.push({ text: `Part du client réglée le ${paid}${doc.payment?.method ? ` (${doc.payment.method})` : ''} : ${euroPdf(clientPart)}.`, bold: true, color: GREEN })
      paymentLines.push({ text: `Bonus réparation de ${euroPdf(bonus)} réglé par l'éco-organisme au titre du label QualiRépar.` })
    } else {
      paymentLines.push({ text: `Facture acquittée le ${paid}${doc.payment?.method ? ` (${doc.payment.method})` : ''}.`, bold: true, color: GREEN })
    }
  }

  const leftW = CONTENT_W - 82
  pdf.setFontSize(9)
  const payH = paymentLines.reduce((h, p) => h + pdf.splitTextToSize(pdfText(p.text), leftW).length * 4.4, 0)
  if (y + Math.max(totalsH, payH) > BOTTOM) newPage()

  const tx = PAGE_W - M - 78
  let ty = y
  for (const [k, v] of totalRows) {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9.5)
    setColor(pdf, 'text', MUTED)
    pdf.text(k, tx + 3, ty + 4)
    setColor(pdf, 'text', INK)
    pdf.text(v, PAGE_W - M - 3, ty + 4, { align: 'right' })
    ty += 6
  }
  setColor(pdf, 'fill', NAVY)
  pdf.roundedRect(tx, ty + 1, 78, 10, 1.8, 1.8, 'F')
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(10)
  setColor(pdf, 'text', [255, 255, 255])
  pdf.text(isCredit ? 'TOTAL AVOIR TTC' : isQuote ? 'TOTAL DEVIS TTC' : 'TOTAL TTC', tx + 3, ty + 7.6)
  pdf.setFontSize(12)
  pdf.text(euroPdf(totals.total), PAGE_W - M - 3, ty + 7.8, { align: 'right' })
  let tyEnd = ty + 12
  if (bonus) {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(9.5)
    setColor(pdf, 'text', MUTED)
    pdf.text('Bonus réparation QualiRépar', tx + 3, tyEnd + 4)
    setColor(pdf, 'text', INK)
    pdf.text(`-${euroPdf(bonus)}`, PAGE_W - M - 3, tyEnd + 4, { align: 'right' })
    tyEnd += 6
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(10.5)
    const clientLabel = isQuote ? 'Reste à charge du client' : doc.payment?.status === 'a_payer' ? 'À payer par le client' : 'Payé par le client'
    pdf.text(clientLabel, tx + 3, tyEnd + 4.5)
    pdf.text(euroPdf(clientPart), PAGE_W - M - 3, tyEnd + 4.5, { align: 'right' })
    tyEnd += 8
  }

  let py = y + 4
  for (const p of paymentLines) {
    pdf.setFont('helvetica', p.bold ? 'bold' : 'normal')
    pdf.setFontSize(9)
    setColor(pdf, 'text', p.color || (p.muted ? MUTED : INK))
    const lines = pdf.splitTextToSize(pdfText(p.text), leftW)
    pdf.text(lines, M, py)
    py += lines.length * 4.4
  }
  y = Math.max(tyEnd + 4, py + 4)

  // ------------------------------------------------ observations et mentions
  const block = (heading, text, opts = {}) => {
    if (!String(text || '').trim()) return
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(opts.size || 9)
    const lines = pdf.splitTextToSize(pdfText(text.trim()), CONTENT_W)
    const h = lines.length * (opts.size ? opts.size * 0.45 : 4.1) + (heading ? 6 : 1)
    if (y + h > BOTTOM) newPage()
    if (heading) {
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(7.5)
      setColor(pdf, 'text', NAVY_SOFT)
      pdf.text(heading, M, y, { charSpace: 0.6 })
      y += 4.5
    }
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(opts.size || 9)
    setColor(pdf, 'text', opts.muted ? MUTED : INK)
    pdf.text(lines, M, y)
    y += lines.length * (opts.size ? opts.size * 0.45 : 4.1) + 3
  }

  block('OBSERVATIONS', doc.notes)

  const mentions = []
  if (hasMarge) mentions.push('(1) Régime particulier - Biens d\'occasion (article 297 A du CGI) : TVA sur la marge, non mentionnée et non récupérable.')
  if (bonus) {
    const who = qr?.eco_organisme ? `l'éco-organisme ${qr.eco_organisme}` : 'l\'éco-organisme'
    const labelNo = qr?.label_number ? ` (réparateur labellisé QualiRépar n° ${qr.label_number})` : ''
    mentions.push(`Bonus réparation QualiRépar de ${euroPdf(bonus)} déduit du prix payé par le client et versé à ${COMPANY.legalName} par ${who}${labelNo}. TVA calculée sur le prix total de la réparation.`)
  }
  if (!isCredit) mentions.push('Garantie de 3 mois sur les pièces et la main-d\'œuvre des réparations (hors casse, oxydation ou intervention d\'un tiers). Conservez ce document.')
  if (!isQuote && !isCredit && doc.payment?.status === 'a_payer') {
    mentions.push('Clients professionnels : en cas de retard de paiement, pénalités au taux de trois fois l\'intérêt légal et indemnité forfaitaire de 40 € pour frais de recouvrement (art. L441-10 du Code de commerce). Pas d\'escompte pour paiement anticipé.')
  }
  if (mentions.length) block(null, mentions.join('\n'), { size: 7.5, muted: true })

  // ------------------------------------------------ devis : bon pour accord
  if (isQuote) {
    const bh = 40
    if (y + bh + 4 > BOTTOM) newPage()
    y += 2
    const bw = (CONTENT_W - gap) / 2
    setColor(pdf, 'draw', BORDER)
    pdf.setLineWidth(0.3)
    pdf.setLineDashPattern([1.2, 1.2], 0)
    pdf.roundedRect(M, y, bw, bh, 2, 2, 'S')
    pdf.setLineDashPattern([], 0)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    setColor(pdf, 'text', NAVY_SOFT)
    pdf.text('BON POUR ACCORD - CLIENT', M + 4, y + 6, { charSpace: 0.4 })
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7.5)
    setColor(pdf, 'text', MUTED)
    if (doc.signature) {
      try { pdf.addImage(doc.signature, 'PNG', M + 4, y + 9, bw - 8, bh - 19) } catch { /* image illisible */ }
      setColor(pdf, 'text', GREEN)
      pdf.setFont('helvetica', 'bold')
      pdf.text(pdfText(`Accepté${doc.signedName ? ` par ${doc.signedName}` : ''}${doc.signedAt ? ` le ${dateFr(doc.signedAt)}` : ''}`), M + 4, y + bh - 4)
    } else {
      pdf.text('Date, signature et mention « Bon pour accord »', M + 4, y + 11)
    }
    const sx = M + bw + gap
    setColor(pdf, 'draw', NAVY)
    pdf.setLineWidth(0.5)
    pdf.roundedRect(sx, y, bw, bh, 2, 2, 'S')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    setColor(pdf, 'text', NAVY_SOFT)
    pdf.text(`POUR ${COMPANY.legalName}`, sx + 4, y + 6, { charSpace: 0.4 })
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(10)
    setColor(pdf, 'text', INK)
    pdf.text(COMPANY.representative, sx + 4, y + 14)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    setColor(pdf, 'text', MUTED)
    pdf.text(`${COMPANY.tradeName} - ${COMPANY.phone}`, sx + 4, y + 19.5)
    pdf.text(COMPANY.email, sx + 4, y + 24.5)
    y += bh + 4
  }

  // ------------------------------------------------ pieds de page, numéros de page, filigrane
  const pages = pdf.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i)
    drawBrandFooter(pdf, doc.number || (draft ? 'brouillon' : ''))
    if (pages > 1) {
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(7)
      setColor(pdf, 'text', MUTED)
      pdf.text(`Page ${i} / ${pages}`, PAGE_W - M, PAGE_H - 21.5, { align: 'right' })
    }
    if (draft) {
      pdf.saveGraphicsState()
      pdf.setGState(new pdf.GState({ opacity: 0.07 }))
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(90)
      setColor(pdf, 'text', ORANGE)
      pdf.text('BROUILLON', PAGE_W / 2 - 62, PAGE_H / 2 + 40, { angle: 35 })
      pdf.restoreGraphicsState()
    }
  }
  return pdf
}

export function documentFileName(doc) {
  const kind = { facture: 'Facture', avoir: 'Avoir', devis: 'Devis' }[doc.type] || 'Document'
  return `${kind}_${fileSafe(doc.number || 'brouillon')}_${fileSafe(doc.client?.name || 'client')}.pdf`
}

// ------------------------------------------------------------------ conversions depuis la base
export function invoiceToDoc(inv, { invoices = [], quotes = [], tickets = [] } = {}) {
  const original = inv.credit_of ? invoices.find((i) => i.id === inv.credit_of) : null
  return {
    type: inv.kind === 'avoir' ? 'avoir' : 'facture',
    number: inv.number,
    draft: inv.status === 'brouillon',
    date: inv.issued_at || inv.createdat,
    serviceDate: inv.service_date,
    dueDate: inv.due_date,
    client: { name: inv.clientname, phone: inv.clientphone, email: inv.client_email, address: inv.clientaddress },
    device: inv.device,
    imei: inv.imei,
    items: Array.isArray(inv.items) ? inv.items : [],
    notes: inv.notes,
    payment: { status: inv.payment_status, method: inv.payment_method, paidAt: inv.paid_at },
    creditOf: original ? { number: original.number, date: original.issued_at || original.createdat } : null,
    creditReason: inv.credit_reason,
    qualireparBonus: Number(inv.qualirepar_bonus) || 0,
    quoteNumber: inv.quote_id ? quotes.find((q) => q.id === inv.quote_id)?.number : null,
    ticketNumber: inv.transaction_id ? tickets.find((t) => t.id === inv.transaction_id)?.ticket_number : null,
  }
}

export function quoteToDoc(q) {
  return {
    type: 'devis',
    number: q.number,
    draft: false,
    date: q.created_at,
    validUntil: q.valid_until,
    client: { name: q.client_name, phone: q.client_phone, email: q.client_email, address: q.client_address },
    device: q.device,
    imei: q.imei,
    items: Array.isArray(q.items) ? q.items : [],
    notes: q.notes,
    signature: q.signature,
    signedName: q.signed_name,
    signedAt: q.signed_at,
    qualireparBonus: Number(q.qualirepar_bonus) || 0,
  }
}
