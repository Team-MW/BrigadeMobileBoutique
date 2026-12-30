// Étiquette de vente d'un smartphone en vitrine : logo, modèle, caractéristiques, grade et prix en gros caractères.
// Formats : étiquette 62 × 100 mm et ticket 80 mm en noir pur (imprimantes thermiques), carte A6 en couleur.
// Imports relatifs avec extension : le module se contrôle aussi sous Node (rendu PDF sans navigateur).
import { jsPDF } from 'jspdf'
import { COMPANY } from './company.js'

export const GRADES = [
  { id: 'neuf', short: 'NEUF', label: 'Neuf', detail: 'Jamais utilisé' },
  { id: 'A+', short: 'A+', label: 'Comme neuf', detail: 'Aucune trace visible' },
  { id: 'A', short: 'A', label: 'Très bon état', detail: 'Micro-rayures invisibles à 20 cm' },
  { id: 'B', short: 'B', label: 'Bon état', detail: "Légères traces d'usage" },
  { id: 'C', short: 'C', label: 'État correct', detail: "Traces d'usage visibles" },
]

export const FEATURES = [
  { id: 'debloque', label: 'Débloqué tout opérateur' },
  { id: 'teste', label: 'Testé et contrôlé en boutique' },
  { id: 'batterie_neuve', label: 'Batterie neuve' },
  { id: 'chargeur', label: 'Chargeur offert' },
  { id: 'protection', label: "Protection d'écran offerte" },
  { id: 'coque', label: 'Coque offerte' },
]

export const CAPACITIES = ['16 Go', '32 Go', '64 Go', '128 Go', '256 Go', '512 Go', '1 To', '2 To']
export const COLORS = ['Noir', 'Blanc', 'Bleu', 'Rouge', 'Vert', 'Violet', 'Rose', 'Jaune', 'Gris', 'Argent', 'Or', 'Graphite',
  'Minuit', 'Lumière stellaire', 'Titane naturel', 'Titane noir', 'Titane blanc', 'Titane bleu', 'Titane désert']
export const WARRANTIES = ['', '3', '6', '12', '24'] // '' = pas de garantie imprimée

export const LABEL_FORMATS = {
  etiquette62: {
    label: 'Étiquette 62 × 100 mm', hint: "Imprimante d'étiquettes (rouleau de 62 mm), noir et blanc",
    w: 62, h: 100, scale: 1, margin: 3.5, logoWidth: 0.56, color: false,
  },
  ticket80: {
    label: 'Ticket 80 mm', hint: 'Imprimante de tickets de caisse, noir et blanc',
    w: 80, h: 129, scale: 80 / 62, margin: 4.5, logoWidth: 0.56, color: false,
  },
  carteA6: {
    label: 'Carte A6 couleur', hint: 'Imprimante classique, 105 × 148 mm',
    w: 105, h: 148, scale: 1.42, margin: 7, headerH: 31, color: true,
  },
}
export const DEFAULT_FORMAT = 'etiquette62'

export const emptyLabel = () => ({
  brand: '', model: '', capacity: '128 Go', color: '', battery: '', grade: 'A', price: '', warranty: '12',
  features: ['debloque', 'teste'], extra: '', imei: '', showImei: false,
})

const onlyDigits = (s) => String(s ?? '').replace(/\D/g, '')

// Les polices standard du PDF ne connaissent que le jeu Windows-1252 : le reste (emoji, symboles) est retiré.
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
export const pdfSafe = (t) => Array.from(String(t ?? '').normalize('NFC'))
  .map((c) => (c === '\u202f' || c === '\u00a0' ? ' ' : c))
  .filter((c) => c.charCodeAt(0) < 256 || CP1252_EXTRA.includes(c))
  .join('')
  .replace(/\s+/g, ' ')
  .trim()

// « 349 € », « 1 099 € », « 89,90 € » (espaces ordinaires : les polices du PDF n'ont pas l'espace fine).
export function priceText(value) {
  const n = Number(String(value ?? '').replace(/[\s\u202f\u00a0€]/g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return ''
  const [int, dec] = n.toFixed(2).split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return dec === '00' ? `${grouped} €` : `${grouped},${dec} €`
}

export const labelReady = (l) => Boolean(l.model.trim() && priceText(l.price))

// Points forts imprimés, dans cet ordre : batterie, garantie (en gras), cases cochées, lignes libres.
export function labelLines(l) {
  const lines = []
  const pct = Math.round(Number(String(l.battery).replace(',', '.')))
  if (l.features.includes('batterie_neuve')) lines.push({ text: 'Batterie neuve' })
  else if (pct > 0 && pct <= 100) lines.push({ text: `Batterie ${pct} %` })
  if (l.warranty) lines.push({ text: `Garantie ${l.warranty} mois`, bold: true })
  for (const f of FEATURES) if (f.id !== 'batterie_neuve' && l.features.includes(f.id)) lines.push({ text: f.label })
  for (const t of String(l.extra || '').split('\n')) if (pdfSafe(t)) lines.push({ text: pdfSafe(t) })
  return lines
}

export function labelFileName(l) {
  const slug = `${l.model} ${l.capacity}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()
  return `etiquette-${slug || 'telephone'}.pdf`
}

// « Iphone 15 128GO » -> { model: 'Iphone 15', capacity: '128 Go' } (fiches de rachat saisies à la main).
export function splitCapacity(text) {
  const m = String(text || '').match(/\b(\d{2,4})\s*(go|gb|g|to|tb)\b/i)
  if (!m) return { model: String(text || '').trim(), capacity: '' }
  const unit = /^t/i.test(m[2]) ? 'To' : 'Go'
  const capacity = `${Number(m[1])} ${unit}`
  return {
    model: String(text).replace(m[0], ' ').replace(/\s+/g, ' ').trim(),
    capacity: CAPACITIES.includes(capacity) ? capacity : '',
  }
}

// Couleur citée dans un texte libre (« IPHONE 12 BLANC 64GB » -> Blanc), la plus longue d'abord (Titane noir avant Noir).
export function colorIn(text) {
  const t = ` ${String(text || '').toLowerCase()} `
  return [...COLORS].sort((a, b) => b.length - a.length).find((c) => t.includes(` ${c.toLowerCase()} `)) || ''
}

// ---------- mémoire du navigateur : format choisi et dernières étiquettes (pour réimprimer)
const FORMAT_KEY = 'bm.etiquettes.format'
const RECENT_KEY = 'bm.etiquettes.recentes'
const readJson = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
const writeJson = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* navigation privée ou stockage plein */ }
}
export const loadLabelFormat = () => {
  const f = readJson(FORMAT_KEY, DEFAULT_FORMAT)
  return LABEL_FORMATS[f] ? f : DEFAULT_FORMAT
}
export const saveLabelFormat = (f) => writeJson(FORMAT_KEY, f)
export const loadRecentLabels = () => {
  const list = readJson(RECENT_KEY, [])
  return Array.isArray(list) ? list.filter((r) => r && typeof r.model === 'string' && r.savedAt) : []
}
const sameLabel = (a, b) => ['brand', 'model', 'capacity', 'color', 'grade', 'price', 'imei']
  .every((k) => String(a[k] ?? '') === String(b[k] ?? ''))
export function saveRecentLabel(label) {
  const entry = { ...emptyLabel(), ...label, savedAt: new Date().toISOString() }
  const list = [entry, ...loadRecentLabels().filter((r) => !sameLabel(r, label))].slice(0, 12)
  writeJson(RECENT_KEY, list)
  return list
}
export function removeRecentLabel(savedAt) {
  const list = loadRecentLabels().filter((r) => r.savedAt !== savedAt)
  writeJson(RECENT_KEY, list)
  return list
}

// Logo noir et blanc (public/logo-etiquette.png, tiré de logo.png par scripts/logo-etiquette.mjs).
let monoLogo = null
export function loadMonoLogo() {
  if (!monoLogo) {
    monoLogo = fetch('/logo-etiquette.png')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        const view = new DataView(buf)
        return { data: new Uint8Array(buf), ratio: view.getUint32(16) / view.getUint32(20), format: 'PNG' }
      })
      .catch(() => { monoLogo = null; return null })
  }
  return monoLogo
}

const PT = 0.3528 // millimètres par point
const BLACK = [0, 0, 0]
const WHITE = [255, 255, 255]
const NAVY = [22, 50, 92]
const YELLOW = [250, 204, 21]
const INK = [30, 41, 59]
const MUTED = [100, 116, 139]
const GREEN = [22, 163, 74]
const GRADE_COLORS = { neuf: GREEN, 'A+': GREEN, A: [2, 132, 199], B: [217, 119, 6], C: [234, 88, 12] }

// Niveaux de mise en page, du plus aéré au plus serré : on garde le premier où tous les points forts tiennent.
const DENSITY = [
  { logo: 1, model: 17, list: 8.6, lead: 1.5, gap: 1, grade: 12, price: 17 },
  { logo: 0.86, model: 16, list: 8.2, lead: 1.44, gap: 0.85, grade: 12, price: 16.5 },
  { logo: 0.74, model: 15, list: 7.7, lead: 1.38, gap: 0.7, grade: 11, price: 16 },
  { logo: 0.62, model: 14, list: 7.2, lead: 1.32, gap: 0.55, grade: 10, price: 15 },
]

const capH = (size) => size * PT * 0.72 // du haut des majuscules à la ligne de base

// Nom du modèle : une ligne si elle reste assez grande, sinon deux lignes équilibrées
// (« Redmi Note 13 / Pro+ 5G » plutôt que « Redmi Note 13 Pro+ / 5G »).
function fitModel(pdf, text, max, min, width) {
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(max)
  const at = (t) => pdf.getTextWidth(t) // largeur à la taille max ; elle varie comme la taille
  const sizeFor = (w) => Math.min(max, (max * width) / Math.max(w, 0.01))
  const one = sizeFor(at(text))
  const words = text.split(' ')
  let two = 0
  let split = null
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ')
    const b = words.slice(i).join(' ')
    const size = sizeFor(Math.max(at(a), at(b)))
    if (size > two) { two = size; split = [a, b] }
  }
  if (one >= max * 0.8 || !split || two <= one) return { size: Math.max(min, Math.floor(one * 2) / 2), lines: [text] }
  return { size: Math.max(min, Math.floor(two * 2) / 2), lines: split }
}

// Positions verticales de chaque bloc pour un niveau de densité (rien n'est dessiné ici).
function layout(pdf, f, k, { hasLogo, logoRatio, brand, model, sub, footerLines }) {
  const s = f.scale
  const m = f.margin
  const W = f.w - 2 * m
  const L = { k }
  let y
  if (f.color) {
    L.headerH = f.headerH * (0.45 + 0.55 * k.logo)
    y = L.headerH + 1.2 + 3.2 * s * k.gap
  } else {
    y = m
    if (hasLogo) {
      L.logoW = W * f.logoWidth * k.logo
      L.logoH = L.logoW / logoRatio
      L.logoY = y
      y += L.logoH + 2 * s * k.gap
    } else {
      L.nameY = y
      y += 12 * s * PT * 1.25 + 0.5 * s
    }
    L.ruleY = y
    y += 2.8 * s * k.gap
  }
  if (brand) { L.brandY = y; y += 7.2 * s * PT * 1.25 }
  L.model = fitModel(pdf, model, k.model * s, 10.5 * s, W)
  L.modelY = y
  y += L.model.lines.length * L.model.size * PT * 1.12
  if (sub) { L.subY = y + 0.4 * s; y = L.subY + 9.5 * s * PT * 1.25 }
  y += 1.8 * s * k.gap
  L.box = k.grade * s
  L.gradeY = y
  y += L.box + 2.8 * s * k.gap
  L.listTop = y
  L.fs = k.list * s
  L.lh = L.fs * PT * k.lead
  L.footSize = (f.color ? 5.4 : 6.2) * s
  L.footLine = L.footSize * PT * 1.3
  L.priceH = k.price * s
  L.priceTop = f.h - m - footerLines * L.footLine - 1.6 * s - L.priceH
  L.room = L.priceTop - 0.8 * s - L.listTop
  L.fit = Math.max(0, Math.floor(L.room / L.lh + 1e-6))
  return L
}

// logos = { mono: { data, ratio, format }, color: { data, ratio, format } } ; sans logo, le nom de la boutique.
// Renvoie le PDF et les points forts qui n'ont pas trouvé de place (à signaler à l'écran).
export function buildLabelPdf(label, formatId = DEFAULT_FORMAT, logos = {}) {
  const f = LABEL_FORMATS[formatId] || LABEL_FORMATS[DEFAULT_FORMAT]
  const pdf = new jsPDF({ unit: 'mm', format: [f.w, f.h], orientation: 'portrait', compress: true })
  pdf.setProperties({ title: `Étiquette ${pdfSafe(label.model)}`.trim(), creator: COMPANY.tradeName })
  const s = f.scale
  const m = f.margin
  const W = f.w - 2 * m
  const colored = f.color
  const ink = colored ? INK : BLACK
  const strong = colored ? NAVY : BLACK
  const soft = colored ? MUTED : BLACK
  const logo = colored ? logos.color : logos.mono

  const font = (style, size) => { pdf.setFont('helvetica', style); pdf.setFontSize(size) }
  const color = (c) => pdf.setTextColor(...c)
  const fill = (c) => pdf.setFillColor(...c)
  const spaced = (t, cs) => pdf.getTextWidth(t) + cs * Math.max(0, t.length - 1)
  const centered = (t, top, size, style, c, cs = 0) => {
    font(style, size)
    color(c)
    pdf.text(t, (f.w - spaced(t, cs)) / 2, top + capH(size), cs ? { charSpace: cs } : undefined)
  }

  const brand = pdfSafe(label.brand).toUpperCase()
  const modelName = pdfSafe(label.model)
  const sub = [label.capacity, pdfSafe(label.color)].filter(Boolean).join(' · ')
  const imei = onlyDigits(label.imei)
  const footer = [
    label.showImei && imei ? `IMEI ${imei}` : '',
    colored ? `${COMPANY.street}, ${COMPANY.zipCity} · ${COMPANY.phone}` : `${COMPANY.tradeName} · ${COMPANY.phone}`,
  ].filter(Boolean)
  const lines = labelLines(label)

  const input = {
    hasLogo: Boolean(logo), logoRatio: logo?.ratio || 1, brand, model: modelName || 'Modèle du téléphone', sub,
    footerLines: footer.length,
  }
  let L
  for (const k of DENSITY) {
    L = layout(pdf, f, k, input)
    if (L.fit >= lines.length) break
  }
  const shown = lines.slice(0, L.fit)
  const hidden = lines.slice(L.fit).map((l) => l.text)
  // Place libre partagée au-dessus et au-dessous du bloc modèle / grade / points forts.
  const dy = Math.max(0, L.room - shown.length * L.lh) / 2
  for (const key of ['brandY', 'modelY', 'subY', 'gradeY', 'listTop']) if (L[key] !== undefined) L[key] += dy

  // ---------- en-tête : logo
  if (colored) {
    fill(NAVY)
    pdf.rect(0, 0, f.w, L.headerH, 'F')
    fill(YELLOW)
    pdf.rect(0, L.headerH, f.w, 1.2, 'F')
    if (logo) {
      const lh = L.headerH - 7
      const lw = lh * logo.ratio
      pdf.addImage(logo.data, logo.format || 'JPEG', (f.w - lw) / 2, 3.5, lw, lh)
    } else centered(COMPANY.tradeName.toUpperCase(), L.headerH / 2 - 3, 18, 'bold', WHITE, 1)
  } else {
    if (logo) pdf.addImage(logo.data, logo.format || 'PNG', (f.w - L.logoW) / 2, L.logoY, L.logoW, L.logoH)
    else centered(COMPANY.tradeName.toUpperCase(), L.nameY, 12 * s, 'bold', BLACK, 0.8 * s)
    pdf.setDrawColor(...BLACK)
    pdf.setLineWidth(0.35 * s)
    pdf.line(m, L.ruleY, f.w - m, L.ruleY)
  }

  // ---------- marque, modèle, capacité et couleur
  if (brand) centered(brand, L.brandY, 7.2 * s, 'bold', soft, 0.7 * s)
  font('bold', L.model.size)
  color(modelName ? strong : MUTED)
  L.model.lines.forEach((line, i) => {
    pdf.text(line, f.w / 2, L.modelY + capH(L.model.size) + i * L.model.size * PT * 1.12, { align: 'center' })
  })
  if (sub) centered(sub, L.subY, 9.5 * s, 'normal', ink)

  // ---------- grade
  const g = GRADES.find((x) => x.id === label.grade) || GRADES[2]
  const box = L.box
  fill(colored ? GRADE_COLORS[g.id] : BLACK)
  pdf.roundedRect(m, L.gradeY, box, box, 1.6 * s, 1.6 * s, 'F')
  const gSize = (g.short.length > 2 ? 8.6 : 19) * s * (box / (12 * s))
  font('bold', gSize)
  color(WHITE)
  pdf.text(g.short, m + box / 2, L.gradeY + box / 2 + capH(gSize) / 2, { align: 'center' })
  const gx = m + box + 2.8 * s
  const gw = f.w - m - gx
  const t = L.gradeY + (box - 12 * s) / 2 // bloc de texte centré sur la case
  font('bold', 6.2 * s)
  color(soft)
  pdf.text('GRADE', gx, t + 0.2 * s + capH(6.2 * s), { charSpace: 0.6 * s })
  font('bold', 10.5 * s)
  color(strong)
  pdf.text(pdf.splitTextToSize(g.label, gw)[0], gx, t + 2.9 * s + capH(10.5 * s))
  font('normal', 7 * s)
  color(ink)
  pdf.splitTextToSize(g.detail, gw).slice(0, 2).forEach((line, i) => {
    pdf.text(line, gx, t + 7.6 * s + capH(7 * s) + i * 7 * s * PT * 1.15)
  })

  // ---------- points forts (coches)
  let y = L.listTop
  const tick = colored ? GREEN : BLACK
  const r = L.fs / (8.6 * s) // coche à l'échelle du texte
  for (const line of shown) {
    const base = y + (L.lh + capH(L.fs)) / 2
    pdf.setDrawColor(...tick)
    pdf.setLineWidth(0.5 * s * r)
    pdf.setLineCap('round')
    pdf.setLineJoin('round')
    pdf.lines([[0.9 * s * r, 0.9 * s * r], [1.9 * s * r, -2.3 * s * r]], m + 0.3 * s, base - 1.05 * s * r)
    font(line.bold ? 'bold' : 'normal', L.fs)
    color(line.bold ? strong : ink)
    pdf.text(pdf.splitTextToSize(line.text, W - 4.8 * s)[0], m + 4.8 * s, base)
    y += L.lh
  }

  // ---------- prix en gros
  const { priceTop, priceH } = L
  fill(colored ? NAVY : BLACK)
  pdf.roundedRect(m, priceTop, W, priceH, 2 * s, 2 * s, 'F')
  const tag = 'PRIX TTC'
  const tagCs = 0.7 * s
  font('bold', 6.2 * s)
  color(WHITE)
  pdf.text(tag, (f.w - spaced(tag, tagCs)) / 2, priceTop + 2.2 * s + capH(6.2 * s), { charSpace: tagCs })
  const price = priceText(label.price) || '-- €'
  let big = Math.min(34 * s, (priceH - 7.6 * s) / (PT * 0.72)) // 1,2 mm sous « PRIX TTC » au plus serré
  font('bold', big)
  while (big > 14 * s && pdf.getTextWidth(price) > W - 6 * s) { big -= 0.5; pdf.setFontSize(big) }
  color(colored ? YELLOW : WHITE)
  pdf.text(price, f.w / 2, priceTop + priceH - 2.6 * s, { align: 'center' })

  // ---------- pied
  let fy = f.h - m - footer.length * L.footLine
  for (const line of footer) {
    font('normal', L.footSize)
    color(soft)
    pdf.text(pdf.splitTextToSize(line, W)[0], f.w / 2, fy + capH(L.footSize), { align: 'center' })
    fy += L.footLine
  }
  return { pdf, hidden }
}
