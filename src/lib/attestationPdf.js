import { jsPDF } from 'jspdf'
import { COMPANY } from '@/lib/company'

// Palette (alignée sur le logo : bleu ciel + jaune, sur fond marine)
const NAVY = [22, 50, 92]
const NAVY_SOFT = [71, 95, 133]
const SKY = [125, 211, 252]
const YELLOW = [250, 204, 21]
const INK = [30, 41, 59]
const MUTED = [100, 116, 139]
const CARD_BG = [244, 247, 251]
const BORDER = [226, 232, 240]

const PAGE_W = 210
const PAGE_H = 297
const M = 18 // marge latérale
const CONTENT_W = PAGE_W - M * 2

// ---------- Logo (recadré + coins arrondis, mis en cache) ----------
let logoPromise = null
function loadLogo() {
  if (logoPromise) return logoPromise
  logoPromise = new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      // Zone utile du logo source (1024x1024) : on retire le grand fond gris
      const sx = 80, sy = 235, sw = 820, sh = 515
      const outW = 600
      const outH = Math.round((outW * sh) / sw)
      const canvas = document.createElement('canvas')
      canvas.width = outW
      canvas.height = outH
      const ctx = canvas.getContext('2d')
      // Fond = couleur du bandeau, pour exporter en JPEG (PDF léger) avec coins arrondis
      ctx.fillStyle = `rgb(${NAVY.join(',')})`
      ctx.fillRect(0, 0, outW, outH)
      const r = 48
      ctx.beginPath()
      ctx.moveTo(r, 0)
      ctx.arcTo(outW, 0, outW, outH, r)
      ctx.arcTo(outW, outH, 0, outH, r)
      ctx.arcTo(0, outH, 0, 0, r)
      ctx.arcTo(0, 0, outW, 0, r)
      ctx.closePath()
      ctx.clip()
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH)
      resolve({ data: canvas.toDataURL('image/jpeg', 0.9), ratio: outW / outH })
    }
    img.onerror = () => resolve(null)
    img.src = '/logo.png'
  })
  return logoPromise
}

// ---------- Helpers ----------
export function formatDateFr(isoDate) {
  const d = isoDate ? new Date(`${isoDate}T12:00:00`) : new Date()
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function makeReference(isoDate) {
  const d = isoDate ? isoDate.replace(/-/g, '') : new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `ANR-${d}-${rand}`
}

const setColor = (pdf, kind, rgb) => {
  if (kind === 'text') pdf.setTextColor(...rgb)
  else if (kind === 'fill') pdf.setFillColor(...rgb)
  else pdf.setDrawColor(...rgb)
}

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

  pdf.setProperties({
    title: `Attestation de non-réparabilité - ${data.clientName || ''}`.trim(),
    author: COMPANY.legalName,
    subject: 'Attestation de non-réparabilité',
    creator: `${COMPANY.legalName} (${COMPANY.tradeName})`,
  })

  // ---- Bandeau d'en-tête ----
  const headerH = 46
  setColor(pdf, 'fill', NAVY)
  pdf.rect(0, 0, PAGE_W, headerH, 'F')
  setColor(pdf, 'fill', YELLOW)
  pdf.rect(0, headerH, PAGE_W, 2.2, 'F')
  setColor(pdf, 'fill', SKY)
  pdf.rect(0, headerH + 2.2, PAGE_W, 0.8, 'F')

  let textX = M
  if (logo) {
    const lh = 28
    const lw = lh * logo.ratio
    pdf.addImage(logo.data, 'JPEG', M, (headerH - lh) / 2, lw, lh)
    textX = M + lw + 7
  }

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(22)
  setColor(pdf, 'text', [255, 255, 255])
  pdf.text(COMPANY.legalName, textX, 17)

  pdf.setFontSize(8.5)
  setColor(pdf, 'text', SKY)
  pdf.text(COMPANY.tagline.toUpperCase(), textX, 23, { charSpace: 0.3 })

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8.5)
  setColor(pdf, 'text', [226, 232, 240])
  pdf.text(`${COMPANY.street}, ${COMPANY.zipCity}`, textX, 30)
  pdf.text(`${COMPANY.phone}  ·  ${COMPANY.email}`, textX, 35)
  pdf.text(`SIRET : ${COMPANY.siret}`, textX, 40)

  // ---- Titre ----
  let y = headerH + 18
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(19)
  setColor(pdf, 'text', NAVY)
  pdf.text('ATTESTATION DE NON-RÉPARABILITÉ', M, y)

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
    pdf.text('CONSTAT TECHNIQUE', M, y, { charSpace: 0.6 })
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

  // ---- Corps ----
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(10.5)
  setColor(pdf, 'text', INK)
  const para1 = `Je soussigné, ${rep}, représentant de ${COMPANY.legalName}, atteste, après examen de l'appareil mentionné ci-dessus, que celui-ci est non réparable.`
  const para2 = 'La présente attestation est établie à la demande du client pour servir et valoir ce que de droit.'
  const p1 = pdf.splitTextToSize(para1, CONTENT_W)
  pdf.text(p1, M, y, { lineHeightFactor: 1.5 })
  y += p1.length * 5.6 + 4
  const p2 = pdf.splitTextToSize(para2, CONTENT_W)
  pdf.text(p2, M, y, { lineHeightFactor: 1.5 })
  y += p2.length * 5.6 + 10

  pdf.text(`Fait à ${city}, le ${formatDateFr(data.date)}.`, M, y)
  y += 12

  // ---- Signature + cachet ----
  const blockTop = Math.min(y, PAGE_H - 30 - 44)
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

  // ---- Pied de page ----
  const fy = PAGE_H - 16
  setColor(pdf, 'fill', YELLOW)
  pdf.rect(M, fy - 4, 18, 0.9, 'F')
  setColor(pdf, 'draw', BORDER)
  pdf.setLineWidth(0.3)
  pdf.line(M + 20, fy - 3.55, PAGE_W - M, fy - 3.55)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7)
  setColor(pdf, 'text', MUTED)
  pdf.text(
    `${COMPANY.legalName} (${COMPANY.tradeName}) · ${COMPANY.legalForm} · ${COMPANY.street}, ${COMPANY.zipCity} · SIRET ${COMPANY.siret}`,
    PAGE_W / 2, fy + 1, { align: 'center' }
  )
  pdf.text(
    `${COMPANY.rcs} ${COMPANY.siren} · TVA intracom. ${COMPANY.vat} · NAF ${COMPANY.naf} · Réf. ${data.reference}`,
    PAGE_W / 2, fy + 5, { align: 'center' }
  )

  return pdf
}

export function attestationFileName(data) {
  const name = (data.clientName || 'client')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
  return `Attestation_non_reparabilite_${name || 'client'}.pdf`
}
