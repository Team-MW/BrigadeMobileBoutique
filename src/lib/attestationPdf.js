import { jsPDF } from 'jspdf'
import { COMPANY } from '@/lib/company'
import {
  NAVY, NAVY_SOFT, YELLOW, INK, MUTED, CARD_BG, BORDER, PAGE_W, PAGE_H, M, CONTENT_W, HEADER_H,
  loadLogo, setColor, drawBrandHeader, drawBrandFooter,
} from '@/lib/pdfBrand'

// ---------- Helpers ----------
export function formatDateFr(isoDate) {
  const d = isoDate ? new Date(`${isoDate}T12:00:00`) : new Date()
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function makeReference(isoDate, type = 'non_reparable') {
  const d = isoDate ? isoDate.replace(/-/g, '') : new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `${type === 'reparable' ? 'AR' : 'ANR'}-${d}-${rand}`
}

// Change le préfixe d'une référence existante quand on passe d'un type d'attestation à l'autre.
export const retypeReference = (ref, type) => String(ref || '').replace(/^A(N)?R-/, type === 'reparable' ? 'AR-' : 'ANR-')

const TITLES = {
  non_reparable: { title: 'ATTESTATION DE NON-RÉPARABILITÉ', subject: 'Attestation de non-réparabilité', file: 'non_reparabilite' },
  reparable: { title: 'ATTESTATION DE RÉPARABILITÉ', subject: 'Attestation de réparabilité', file: 'reparabilite' },
}
const eur = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0).replace(/[\u202f\u00a0]/g, ' ')
export const repairsTotal = (repairs = []) =>
  Math.round(repairs.reduce((s, r) => s + (Number(r.price) || 0) * (Number(r.quantity) || 1), 0) * 100) / 100

const lines = (text) => (text || '').split('\n').map(l => l.trim()).filter(Boolean)

function drawCard(pdf, { x, y, w, h, accent, label, rows }) {
  setColor(pdf, 'fill', CARD_BG)
  pdf.roundedRect(x, y, w, h, 2.5, 2.5, 'F')
  setColor(pdf, 'fill', accent)
  pdf.rect(x, y + 3, 1.4, h - 6, 'F')

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(7.5)
  setColor(pdf, 'text', NAVY_SOFT)
  pdf.text(label, x + 6, y + 8, { charSpace: 0.6 })

  let cy = y + 15
  rows.forEach(row => {
    pdf.setFont(row.mono ? 'courier' : 'helvetica', row.bold ? 'bold' : 'normal')
    pdf.setFontSize(row.size || 10)
    setColor(pdf, 'text', row.muted ? MUTED : INK)
    const wrapped = pdf.splitTextToSize(row.text, w - 12)
    pdf.text(wrapped, x + 6, cy)
    cy += 5.2 * wrapped.length
  })
}

function cardRows(data) {
  const client = [
    { text: data.clientName || '-', bold: true, size: 11.5 },
    ...lines(data.clientAddress).map(t => ({ text: t })),
  ]
  if (data.clientPhone) client.push({ text: `Tél. : ${data.clientPhone}`, muted: true, size: 9 })

  const device = [{ text: data.deviceModel || '-', bold: true, size: 11.5 }]
  if (data.imei) device.push({ text: `IMEI : ${data.imei}`, mono: true, size: 9.5 })
  if (data.serial) device.push({ text: `N° série : ${data.serial}`, mono: true, size: 9.5 })
  if (data.depositDate) device.push({ text: `Déposé le ${formatDateFr(data.depositDate)}`, muted: true, size: 9 })
  return { client, device }
}

// ---------- Génération ----------
export async function buildAttestationPdf(data) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  const logo = await loadLogo()
  const rep = (data.representative || COMPANY.representative).trim()
  const city = data.city || COMPANY.city

  const kind = TITLES[data.type] ? data.type : 'non_reparable'
  const T = TITLES[kind]
  const repairs = (data.repairs || []).filter((r) => String(r.description || '').trim() || Number(r.price))
  pdf.setProperties({
    title: `${T.subject} - ${data.clientName || ''}`.trim(),
    author: COMPANY.legalName,
    subject: T.subject,
    creator: `${COMPANY.legalName} (${COMPANY.tradeName})`,
  })

  // ---- Bandeau d'en-tête ----
  drawBrandHeader(pdf, logo)
  const headerH = HEADER_H

  // ---- Titre ----
  let y = headerH + 18
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(19)
  setColor(pdf, 'text', NAVY)
  pdf.text(T.title, M, y)

  y += 7
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8.5)
  setColor(pdf, 'text', MUTED)
  pdf.text(`Réf. ${data.reference}`, M, y)
  pdf.text(`Établie le ${formatDateFr(data.date)}`, PAGE_W - M, y, { align: 'right' })

  y += 3.5
  setColor(pdf, 'draw', BORDER)
  pdf.setLineWidth(0.3)
  pdf.line(M, y, PAGE_W - M, y)

  // ---- Cartes Client / Appareil ----
  y += 7
  const { client, device } = cardRows(data)
  const rowsHeight = (rows, w) => rows.reduce((h, r) => {
    pdf.setFontSize(r.size || 10)
    return h + 5.2 * pdf.splitTextToSize(r.text, w - 12).length
  }, 0)
  const gap = 6
  const cardW = (CONTENT_W - gap) / 2
  const cardH = Math.max(34, 15 + Math.max(rowsHeight(client, cardW), rowsHeight(device, cardW)))
  drawCard(pdf, { x: M, y, w: cardW, h: cardH, accent: NAVY, label: 'CLIENT', rows: client })
  drawCard(pdf, { x: M + cardW + gap, y, w: cardW, h: cardH, accent: YELLOW, label: 'APPAREIL CONCERNÉ', rows: device })
  y += cardH + 9

  // ---- Constat technique (optionnel) ----
  if (data.diagnosis && data.diagnosis.trim()) {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(7.5)
    setColor(pdf, 'text', NAVY_SOFT)
    pdf.text(kind === 'reparable' ? 'DOMMAGES CONSTATÉS' : 'CONSTAT TECHNIQUE', M, y, { charSpace: 0.6 })
    y += 3
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(10)
    const diag = pdf.splitTextToSize(data.diagnosis.trim(), CONTENT_W - 10)
    const boxH = diag.length * 5 + 7
    setColor(pdf, 'draw', BORDER)
    pdf.setLineWidth(0.3)
    pdf.roundedRect(M, y, CONTENT_W, boxH, 2, 2, 'S')
    setColor(pdf, 'text', INK)
    pdf.text(diag, M + 5, y + 6.2)
    y += boxH + 9
  }

  // ---- Réparations nécessaires et coût (attestation de réparabilité) ----
  const total = repairsTotal(repairs)
  if (kind === 'reparable' && repairs.length) {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(7.5)
    setColor(pdf, 'text', NAVY_SOFT)
    pdf.text('REMISE EN ÉTAT NÉCESSAIRE', M, y, { charSpace: 0.6 })
    y += 3
    setColor(pdf, 'fill', NAVY)
    pdf.roundedRect(M, y, CONTENT_W, 7.5, 1.5, 1.5, 'F')
    pdf.setFontSize(7.5)
    setColor(pdf, 'text', [255, 255, 255])
    pdf.text('DÉSIGNATION', M + 4, y + 5)
    pdf.text('QTÉ', PAGE_W - M - 52, y + 5, { align: 'center' })
    pdf.text('MONTANT TTC', PAGE_W - M - 4, y + 5, { align: 'right' })
    y += 7.5
    repairs.forEach((r, i) => {
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(9.5)
      const desc = pdf.splitTextToSize(String(r.description || '-'), CONTENT_W - 75)
      const rowH = Math.max(7.5, desc.length * 4.4 + 3.2)
      if (i % 2 === 1) {
        setColor(pdf, 'fill', CARD_BG)
        pdf.rect(M, y, CONTENT_W, rowH, 'F')
      }
      setColor(pdf, 'text', INK)
      pdf.text(desc, M + 4, y + 5)
      pdf.text(String(Number(r.quantity) || 1), PAGE_W - M - 52, y + 5, { align: 'center' })
      pdf.setFont('helvetica', 'bold')
      pdf.text(eur((Number(r.price) || 0) * (Number(r.quantity) || 1)), PAGE_W - M - 4, y + 5, { align: 'right' })
      y += rowH
    })
    setColor(pdf, 'fill', NAVY)
    pdf.roundedRect(PAGE_W - M - 80, y + 2, 80, 9, 1.5, 1.5, 'F')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(9.5)
    setColor(pdf, 'text', [255, 255, 255])
    pdf.text('COÛT TOTAL TTC', PAGE_W - M - 77, y + 8)
    pdf.setFontSize(11)
    pdf.text(eur(total), PAGE_W - M - 3, y + 8.2, { align: 'right' })
    y += 18
  }

  // ---- Corps ----
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(10.5)
  setColor(pdf, 'text', INK)
  let para1 = `Je soussigné, ${rep}, représentant de ${COMPANY.legalName}, atteste, après examen de l'appareil mentionné ci-dessus, que celui-ci est non réparable.`
  let para2 = 'La présente attestation est établie à la demande du client pour servir et valoir ce que de droit.'
  if (kind === 'reparable') {
    para1 = `Je soussigné, ${rep}, représentant de ${COMPANY.legalName}, atteste, après examen de l'appareil mentionné ci-dessus, que celui-ci est réparable`
      + (repairs.length ? ` et que le coût de sa remise en état (pièces et main-d'œuvre) s'élève à ${eur(total)} TTC, selon le détail ci-dessus.` : '.')
      + (data.repairDelay ? ` Durée d'immobilisation estimée : ${data.repairDelay}.` : '')
    para2 = 'La présente attestation est établie à la demande du client pour servir et valoir ce que de droit, notamment auprès de son assureur. Les prix indiqués sont valables 30 jours.'
  }
  const p1 = pdf.splitTextToSize(para1, CONTENT_W)
  pdf.text(p1, M, y, { lineHeightFactor: 1.5 })
  y += p1.length * 5.6 + 4
  const p2 = pdf.splitTextToSize(para2, CONTENT_W)
  pdf.text(p2, M, y, { lineHeightFactor: 1.5 })
  y += p2.length * 5.6 + 10

  pdf.text(`Fait à ${city}, le ${formatDateFr(data.date)}.`, M, y)
  y += 12

  // ---- Signature + cachet ----
  // Bloc signature + cachet : sur une nouvelle page s'il ne tient plus sous le texte.
  let blockTop = y
  if (blockTop > PAGE_H - 30 - 44) {
    pdf.addPage()
    blockTop = 24
  }
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(10.5)
  setColor(pdf, 'text', INK)
  pdf.text(rep.toUpperCase(), M, blockTop)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  setColor(pdf, 'text', MUTED)
  pdf.text('Signature :', M, blockTop + 6)

  const sigBox = { x: M, y: blockTop + 9, w: 72, h: 30 }
  setColor(pdf, 'draw', BORDER)
  pdf.setLineWidth(0.3)
  pdf.setLineDashPattern([1.2, 1.2], 0)
  pdf.roundedRect(sigBox.x, sigBox.y, sigBox.w, sigBox.h, 2, 2, 'S')
  pdf.setLineDashPattern([], 0)
  if (data.signature) {
    pdf.addImage(data.signature, 'PNG', sigBox.x + 2, sigBox.y + 2, sigBox.w - 4, sigBox.h - 4)
  }

  // Cachet entreprise
  const st = { w: 78, h: 38 }
  st.x = PAGE_W - M - st.w
  st.y = blockTop + 1
  setColor(pdf, 'draw', NAVY)
  pdf.setLineWidth(0.7)
  pdf.roundedRect(st.x, st.y, st.w, st.h, 2.5, 2.5, 'S')
  pdf.setLineWidth(0.2)
  pdf.roundedRect(st.x + 1.3, st.y + 1.3, st.w - 2.6, st.h - 2.6, 1.8, 1.8, 'S')
  const cx = st.x + st.w / 2
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(14)
  setColor(pdf, 'text', NAVY)
  pdf.text(COMPANY.legalName, cx, st.y + 9, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7)
  pdf.text(COMPANY.tagline, cx, st.y + 14, { align: 'center' })
  pdf.setFontSize(8)
  pdf.text(`${COMPANY.street}, ${COMPANY.zipCity}`, cx, st.y + 19.5, { align: 'center' })
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(9)
  pdf.text(COMPANY.phone, cx, st.y + 24.5, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7.5)
  pdf.text(COMPANY.email, cx, st.y + 29, { align: 'center' })
  pdf.text(`SIRET : ${COMPANY.siret}`, cx, st.y + 33.5, { align: 'center' })

  // ---- Pied de page (chaque page) ----
  for (let i = 1; i <= pdf.getNumberOfPages(); i++) {
    pdf.setPage(i)
    drawBrandFooter(pdf, data.reference)
  }

  return pdf
}

export function attestationFileName(data) {
  const name = (data.clientName || 'client')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
  return `Attestation_${(TITLES[data.type] || TITLES.non_reparable).file}_${name || 'client'}.pdf`
}
