// Import / export de la grille « Prestations » : CSV, XLSX et XLS.
// Format d'échange (une ligne par prix) : Type ; Marque ; Modèle ; Prestation ; Variante ; Prix
// La variante (OLED, OLED +, LCD, Original) désigne la colonne écran.
import { columnShortLabel, formatPlain, norm, priceKey } from './prestations'

export const IMPORT_FIELDS = [
  { id: 'type', label: 'Type', required: false, hint: 'Smartphone, Tablette… (sinon : le type affiché)' },
  { id: 'brand', label: 'Marque', required: false, hint: 'conseillé' },
  { id: 'model', label: 'Modèle', required: true },
  { id: 'presta', label: 'Prestation', required: true },
  { id: 'variant', label: 'Variante', required: false, hint: 'OLED, OLED +, LCD, Original' },
  { id: 'price', label: 'Prix', required: true },
]
const HEADER_GUESS = {
  type: /^(type|categorie|appareil)/, brand: /^(marque|brand|fabricant)/, model: /^(modele|model|appareil|nom)/,
  presta: /^(prestation|reparation|service|intervention)/, variant: /^(variante|qualite|option)/, price: /^(prix|tarif|montant|price)/,
}

export function guessMapping(headers) {
  const used = new Set()
  const map = {}
  for (const f of IMPORT_FIELDS) {
    const i = headers.findIndex((h, idx) => !used.has(idx) && HEADER_GUESS[f.id].test(norm(h)))
    map[f.id] = i
    if (i >= 0) used.add(i)
  }
  return map
}

// ------------------------------------------------------------------ lecture
function decodeText(buffer) {
  const utf8 = new TextDecoder('utf-8').decode(buffer)
  // Fichier enregistré par Excel en Windows-1252 : les accents ressortent en caractères de remplacement.
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buffer) : utf8
}

export function parseCsvText(text) {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] || ''
  const count = (ch) => firstLine.split(ch).length - 1
  const sep = [';', ',', '\t'].sort((a, b) => count(b) - count(a))[0]
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''))
}

// Renvoie [{ name, rows: string[][] }] (une entrée par feuille).
export async function readSpreadsheet(file) {
  const buffer = await file.arrayBuffer()
  if (/\.(csv|txt)$/i.test(file.name)) return [{ name: file.name, rows: parseCsvText(decodeText(buffer)) }]
  const XLSX = await import('xlsx')
  const wb = XLSX.read(buffer, { type: 'array' })
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' })
      .map((r) => r.map((c) => String(c ?? '')))
      .filter((r) => r.some((c) => c.trim() !== '')),
  }))
}

// Import plus tolérant que la saisie : « 89,90 € », « 1 200 ».
export function parseImportPrice(raw) {
  const s = String(raw ?? '').replace(/[\s\u00a0\u202f€]/g, '')
  if (s === '') return { empty: true }
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(s)) return { error: `prix « ${String(raw).trim()} » invalide` }
  return { value: Math.round(Number(s.replace(',', '.')) * 100) / 100 }
}

// ------------------------------------------------------------------ aperçu de l'import
const TYPE_WORDS = {
  phone: ['smartphone', 'smartphones', 'telephone', 'telephones', 'mobile', 'phone', 'portable'],
  tablet: ['tablette', 'tablettes', 'tablet', 'ipad'],
  computer: ['ordinateur', 'ordinateurs', 'pc', 'laptop', 'portable pc', 'mac', 'macbook'],
  watch: ['montre', 'montres', 'watch', 'montre connectee'],
  console: ['console', 'consoles'],
}

// Retrouve un modèle : nom exact, nom sans la marque, avec ou sans « 5G ».
function buildMatcher(devices) {
  const strip = (brand, name) => { const b = norm(brand), n = norm(name); return n.startsWith(b + ' ') ? n.slice(b.length + 1) : n }
  const index = new Map()
  const add = (k, d) => { if (!index.has(k)) index.set(k, []); if (!index.get(k).includes(d)) index.get(k).push(d) }
  for (const d of devices) {
    add(`${d.kind}|${norm(d.brand)}|${norm(d.name)}`, d)
    add(`${d.kind}|${norm(d.brand)}|${strip(d.brand, d.name)}`, d)
    add(`${d.kind}|*|${norm(d.name)}`, d)
  }
  return (kind, brand, model) => {
    const tries = [model, model.replace(/ 5G$/i, ''), `${model} 5G`]
    for (const m of tries) {
      const keys = brand ? [`${kind}|${norm(brand)}|${norm(m)}`, `${kind}|${norm(brand)}|${strip(brand, m)}`] : [`${kind}|*|${norm(m)}`]
      for (const k of keys) {
        const found = index.get(k)
        if (found?.length === 1) return { device: found[0] }
        if (found?.length > 1) return { error: 'modèle ambigu : précisez la marque' }
      }
    }
    return { error: 'modèle introuvable' }
  }
}

// Aperçu d'un import : classe chaque ligne du fichier en ajoutée, modifiée, inchangée ou en erreur.
// rows : lignes du fichier (la première est l'en-tête) ; mapping : n° de colonne de chaque champ.
export function analyzeImport({ rows, mapping, data, currentKind }) {
  const { types, devices, columns, prices } = data
  const matchDevice = buildMatcher(devices)
  const kindOf = (raw) => {
    const n = norm(raw)
    if (!n) return currentKind
    const t = types.find((x) => norm(x.name) === n || x.id === n)
    if (t) return t.id
    return Object.entries(TYPE_WORDS).find(([, words]) => words.includes(n))?.[0] || null
  }
  const cell = (r, f) => (mapping[f] >= 0 ? String(r[mapping[f]] ?? '').trim() : '')
  const out = { added: [], modified: [], unchanged: [], errors: [], empty: 0, duplicates: 0 }
  const seen = new Map()
  rows.slice(1).forEach((r, i) => {
    const line = i + 2
    const kind = kindOf(cell(r, 'type'))
    if (!kind) return out.errors.push({ line, reason: `type « ${cell(r, 'type')} » inconnu` })
    const model = cell(r, 'model'), presta = cell(r, 'presta'), variant = cell(r, 'variant')
    if (!model) return out.errors.push({ line, reason: 'modèle manquant' })
    const price = parseImportPrice(cell(r, 'price'))
    if (price.empty) { out.empty++; return }
    if (price.error) return out.errors.push({ line, reason: price.error, label: model })
    const m = matchDevice(kind, cell(r, 'brand'), model)
    if (m.error) return out.errors.push({ line, reason: m.error, label: [cell(r, 'brand'), model].filter(Boolean).join(' ') })
    const cols = columns.filter((c) => c.kind === kind && c.active)
    let col
    if (variant) col = cols.find((c) => c.grp && norm(c.grp) === norm(presta) && norm(columnShortLabel(c)) === norm(variant))
      || cols.find((c) => norm(c.name) === norm(`${presta} ${variant}`))
    else col = cols.find((c) => norm(c.name) === norm(presta))
    if (!col) {
      const isGroup = !variant && cols.some((c) => c.grp && norm(c.grp) === norm(presta))
      return out.errors.push({ line, label: `${m.device.name} · ${[presta, variant].filter(Boolean).join(' ')}`,
        reason: isGroup ? 'variante manquante (OLED, OLED +, LCD ou Original)' : 'prestation introuvable pour ce type' })
    }
    const key = priceKey(m.device.id, col.id)
    if (seen.has(key)) {
      out.duplicates++
      for (const list of [out.added, out.modified, out.unchanged]) { const j = list.findIndex((x) => x.key === key); if (j >= 0) list.splice(j, 1) }
    }
    seen.set(key, line)
    const old = prices.get(key)
    const item = { key, line, device: m.device, column: col, price: price.value, old }
    if (old == null) out.added.push(item)
    else if (Math.round(old * 100) !== Math.round(price.value * 100)) out.modified.push(item)
    else out.unchanged.push(item)
  })
  return out
}

// ------------------------------------------------------------------ écriture
function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const csvCell = (v) => {
  const s = String(v ?? '')
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
// Point-virgule + BOM UTF-8 : s'ouvre directement dans Excel en français.
export function downloadCsv(rows, filename) {
  const text = '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n'
  download(new Blob([text], { type: 'text/csv;charset=utf-8' }), filename)
}

export const EXCHANGE_HEADER = ['Type', 'Marque', 'Modèle', 'Prestation', 'Variante', 'Prix']

// Une ligne par prix (format d'échange, réimportable).
export function exchangeRows({ devices, columns, prices, typeName, numeric = false }) {
  const out = []
  for (const d of devices) {
    for (const c of columns) {
      const v = prices.get(`${d.id}|${c.id}`)
      if (v == null) continue
      out.push([typeName, d.brand, d.name, c.grp || c.name, c.grp ? columnShortLabel(c) : '', numeric ? v : formatPlain(v)])
    }
  }
  return out
}

export function exportCsv(ctx, filename) {
  downloadCsv([EXCHANGE_HEADER, ...exchangeRows(ctx)], filename)
}

export async function exportXlsx(ctx, filename) {
  const XLSX = await import('xlsx')
  const wide = [
    ['Marque', 'Modèle', 'Année', ...ctx.columns.map((c) => c.name)],
    ...ctx.devices.map((d) => [d.brand, d.name, d.year ?? '', ...ctx.columns.map((c) => ctx.prices.get(`${d.id}|${c.id}`) ?? '')]),
  ]
  const wb = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet(wide)
  sheet['!cols'] = [{ wch: 12 }, { wch: 30 }, { wch: 7 }, ...ctx.columns.map(() => ({ wch: 14 }))]
  XLSX.utils.book_append_sheet(wb, sheet, 'Grille')
  const long = XLSX.utils.aoa_to_sheet([EXCHANGE_HEADER, ...exchangeRows({ ...ctx, numeric: true })])
  long['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 30 }, { wch: 22 }, { wch: 10 }, { wch: 8 }]
  XLSX.utils.book_append_sheet(wb, long, 'Format import')
  XLSX.writeFile(wb, filename)
}

export function downloadTemplate() {
  downloadCsv([
    EXCHANGE_HEADER,
    ['Smartphone', 'Apple', 'iPhone 16 Pro Max', 'Écran', 'OLED', '230'],
    ['Smartphone', 'Apple', 'iPhone 16 Pro Max', 'Écran', 'Original', '450'],
    ['Smartphone', 'Apple', 'iPhone 16 Pro Max', 'Batterie', '', '90'],
    ['Tablette', 'Apple', 'iPad Air M2', 'Écran', 'LCD', '189,90'],
  ], 'modele-import-prestations.csv')
}

export const fileStamp = () => new Date().toISOString().slice(0, 10)
export const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
