// Statistiques du tableau de bord, calculées dans le navigateur à partir du suivi des ventes
// (historique Excel compris). Les dates sont des chaînes AAAA-MM-JJ : aucun calcul de fuseau.

const pad = (n) => String(n).padStart(2, '0')
const toUtc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
const fromUtc = (dt) => dt.toISOString().slice(0, 10)
export const shiftDays = (iso, n) => { const dt = toUtc(iso); dt.setUTCDate(dt.getUTCDate() + n); return fromUtc(dt) }
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const mondayOf = (iso) => shiftDays(iso, -((toUtc(iso).getUTCDay() + 6) % 7))
const fmt = (iso, opts) => toUtc(iso).toLocaleDateString('fr-FR', { timeZone: 'UTC', ...opts })
const short = (iso) => fmt(iso, { day: 'numeric', month: 'short' })

export const PERIODS = [
  { key: 'today', label: "Aujourd'hui" },
  { key: 'week', label: 'Semaine' },
  { key: 'month', label: 'Mois' },
  { key: 'year', label: 'Année' },
  { key: 'all', label: 'Tout' },
]

// Période en cours (jusqu'à aujourd'hui) et période de comparaison de même longueur.
// prevPartial : l'historique commence après le début de la période de comparaison
// (pas de pourcentage d'évolution dans ce cas, il serait trompeur).
export function periodRange(key, today, firstDate) {
  const r = rawRange(key, today, firstDate)
  return { ...r, prevPartial: Boolean(r.prevFrom && firstDate && r.prevFrom < firstDate) }
}

function rawRange(key, today, firstDate) {
  const [y, m, d] = today.split('-').map(Number)
  if (key === 'today') {
    const prev = shiftDays(today, -7)
    return { from: today, to: today, prevFrom: prev, prevTo: prev, label: capital(fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })), compare: `vs ${fmt(prev, { weekday: 'short', day: 'numeric', month: 'short' })}` }
  }
  if (key === 'week') {
    const from = mondayOf(today)
    const span = Math.round((toUtc(today) - toUtc(from)) / 86_400_000)
    const prevFrom = shiftDays(from, -7)
    const label = span ? `Du ${short(from)} au ${short(today)}` : capital(fmt(today, { weekday: 'long', day: 'numeric', month: 'long' }))
    const compare = span ? `vs ${short(prevFrom)} – ${short(shiftDays(prevFrom, span))}` : `vs ${fmt(prevFrom, { weekday: 'short', day: 'numeric', month: 'short' })}`
    return { from, to: today, prevFrom, prevTo: shiftDays(prevFrom, span), label, compare }
  }
  if (key === 'month') {
    const py = m === 1 ? y - 1 : y
    const pm = m === 1 ? 12 : m - 1
    const prevFrom = `${py}-${pad(pm)}-01`
    const prevTo = `${py}-${pad(pm)}-${pad(Math.min(d, daysInMonth(py, pm)))}`
    return { from: `${y}-${pad(m)}-01`, to: today, prevFrom, prevTo, label: capital(fmt(today, { month: 'long', year: 'numeric' })) + ` (au ${d})`, compare: `vs ${short(prevFrom)} – ${short(prevTo)}` }
  }
  if (key === 'year') {
    const prevTo = `${y - 1}-${pad(m)}-${pad(Math.min(d, daysInMonth(y - 1, m)))}`
    return { from: `${y}-01-01`, to: today, prevFrom: `${y - 1}-01-01`, prevTo, label: `${y} (au ${short(today)})`, compare: `vs ${y - 1} à la même date` }
  }
  return { from: firstDate || '0000-01-01', to: today, prevFrom: null, prevTo: null, label: firstDate ? `Depuis le ${fmt(firstDate, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Toutes les ventes', compare: null }
}

const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const price = (s) => Number(s.price) || 0
const inRange = (s, from, to) => s.date && s.date >= from && s.date <= to

export function summarize(sales, from, to) {
  const rows = sales.filter((s) => inRange(s, from, to))
  const ca = rows.reduce((t, s) => t + price(s), 0)
  const withCost = rows.filter((s) => Number(s.cost) > 0)
  const cost = withCost.reduce((t, s) => t + Number(s.cost), 0)
  const caWithCost = withCost.reduce((t, s) => t + price(s), 0)
  return {
    rows,
    ca,
    count: rows.length,
    avg: rows.length ? ca / rows.length : 0,
    repairs: rows.filter((s) => s.type === 'Réparation').length,
    costCoverage: rows.length ? withCost.length / rows.length : 0,
    withCost: withCost.length,
    margin: caWithCost - cost,
    marginRate: caWithCost > 0 ? (caWithCost - cost) / caWithCost : 0,
  }
}

// Variation en % (null quand la période de comparaison est vide).
export const delta = (cur, prev) => (prev > 0 ? (cur - prev) / prev : null)

// Regroupe des ventes : [{ key, label, ca, count, share }], du plus gros CA au plus petit.
export function breakdown(rows, labelOf, { sortBy = 'ca' } = {}) {
  const map = new Map()
  let total = 0
  for (const s of rows) {
    const label = labelOf(s)
    if (!label) continue
    const key = label.toLowerCase()
    const g = map.get(key) || { key, label, ca: 0, count: 0 }
    g.ca += price(s)
    g.count++
    map.set(key, g)
    total += price(s)
  }
  return [...map.values()]
    .map((g) => ({ ...g, share: total ? g.ca / total : 0 }))
    .sort((a, b) => b[sortBy] - a[sortBy] || b.ca - a.ca)
}

const SPECIAL = { iphone: 'iPhone', ipad: 'iPad', ipod: 'iPod', imac: 'iMac', macbook: 'MacBook', airpods: 'AirPods', se: 'SE', xr: 'XR', xs: 'XS', ps4: 'PS4', ps5: 'PS5' }
const titleWord = (w) => SPECIAL[w] || (/\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))

// « IPHONE 13 », « Iphone 13 » et « iphone 13 » deviennent « iPhone 13 ».
export function modelLabel(raw) {
  const t = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!t || /^non pr[ée]cis[ée]e?$/i.test(t) || t === '-') return null
  return t.toLowerCase().split(' ').map(titleWord).join(' ')
}
export const serviceLabel = (s) => String(s.service || '').replace(/\s+/g, ' ').trim().toUpperCase() || null
export const technicianLabel = (s) => { const t = String(s.technician || '').replace(/\s+/g, ' ').trim(); return t ? capital(t.toLowerCase()) : null }
export const paymentLabel = (s) => String(s.paymentMethod || s.paymentmethod || '').trim() || 'Non précisé'
export const originLabel = (s) => String(s.client_origin || '').trim() || null
export const typeLabel = (s) => String(s.type || '').trim() || 'Autre'

// CA moyen par jour d'ouverture, du lundi au dimanche (un jour compte s'il a au moins une vente).
export function byWeekday(rows) {
  const days = new Map()
  for (const s of rows) days.set(s.date, (days.get(s.date) || 0) + price(s))
  const acc = Array.from({ length: 7 }, (_, i) => ({ day: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'][i], total: 0, openDays: 0 }))
  for (const [date, ca] of days) {
    const i = (toUtc(date).getUTCDay() + 6) % 7
    acc[i].total += ca
    acc[i].openDays++
  }
  return acc.map((a) => ({ ...a, avg: a.openDays ? a.total / a.openDays : 0 }))
}

// Les 12 derniers mois (mois en cours compris) avec le même mois un an plus tôt.
export function monthlySeries(sales, today, months = 12) {
  const [y, m] = today.split('-').map(Number)
  const keyOf = (yy, mm) => `${yy}-${pad(mm)}`
  const totals = new Map()
  for (const s of sales) {
    if (!s.date) continue
    const k = s.date.slice(0, 7)
    const t = totals.get(k) || { ca: 0, count: 0 }
    t.ca += price(s)
    t.count++
    totals.set(k, t)
  }
  const out = []
  for (let i = months - 1; i >= 0; i--) {
    const idx = y * 12 + (m - 1) - i
    const yy = Math.floor(idx / 12)
    const mm = (idx % 12) + 1
    const cur = totals.get(keyOf(yy, mm))
    const prev = totals.get(keyOf(yy - 1, mm))
    const name = fmt(`${yy}-${pad(mm)}-01`, { month: 'short' }).replace('.', '')
    out.push({
      key: keyOf(yy, mm),
      label: capital(name),
      fullLabel: capital(fmt(`${yy}-${pad(mm)}-01`, { month: 'long', year: 'numeric' })),
      ca: cur ? Math.round(cur.ca * 100) / 100 : 0,
      count: cur ? cur.count : 0,
      caPrev: prev ? Math.round(prev.ca * 100) / 100 : null,
      partial: i === 0,
    })
  }
  return out
}
