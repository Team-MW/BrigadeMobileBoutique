// Charte commune des documents PDF (attestations, factures, avoirs, devis) :
// bandeau marine avec logo, filet jaune, pied de page légal.
import { COMPANY } from '@/lib/company'

// Palette (alignée sur le logo : bleu ciel + jaune, sur fond marine)
export const NAVY = [22, 50, 92]
export const NAVY_SOFT = [71, 95, 133]
export const SKY = [125, 211, 252]
export const YELLOW = [250, 204, 21]
export const INK = [30, 41, 59]
export const MUTED = [100, 116, 139]
export const CARD_BG = [244, 247, 251]
export const BORDER = [226, 232, 240]

export const PAGE_W = 210
export const PAGE_H = 297
export const M = 18 // marge latérale
export const CONTENT_W = PAGE_W - M * 2
export const HEADER_H = 46

// ---------- Logo (recadré + coins arrondis, mis en cache) ----------
let logoPromise = null
export function loadLogo() {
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

export const setColor = (pdf, kind, rgb) => {
  if (kind === 'text') pdf.setTextColor(...rgb)
  else if (kind === 'fill') pdf.setFillColor(...rgb)
  else pdf.setDrawColor(...rgb)
}

// Bandeau d'en-tête : logo, raison sociale, adresse, contact, SIRET.
export function drawBrandHeader(pdf, logo) {
  setColor(pdf, 'fill', NAVY)
  pdf.rect(0, 0, PAGE_W, HEADER_H, 'F')
  setColor(pdf, 'fill', YELLOW)
  pdf.rect(0, HEADER_H, PAGE_W, 2.2, 'F')
  setColor(pdf, 'fill', SKY)
  pdf.rect(0, HEADER_H + 2.2, PAGE_W, 0.8, 'F')

  let textX = M
  if (logo) {
    const lh = 28
    const lw = lh * logo.ratio
    pdf.addImage(logo.data, 'JPEG', M, (HEADER_H - lh) / 2, lw, lh)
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
}

// Pied de page légal (sur chaque page), avec une référence en fin de seconde ligne.
export function drawBrandFooter(pdf, reference) {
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
    `${COMPANY.rcs} ${COMPANY.siren} · TVA intracom. ${COMPANY.vat} · NAF ${COMPANY.naf}${reference ? ` · Réf. ${reference}` : ''}`,
    PAGE_W / 2, fy + 5, { align: 'center' }
  )
}

// Nom de fichier sans accents ni espaces.
export const fileSafe = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
