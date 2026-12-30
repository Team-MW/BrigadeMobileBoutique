// IMEI : contrôle de la clé (Luhn), code TAC et reconnaissance du modèle (« Magic IMEI »).
// Le TAC (8 premiers chiffres) désigne un modèle précis. La table imei_tacs apprend toute seule :
// quand un vendeur choisit le modèle d'un IMEI inconnu, le TAC est mémorisé pour la fois suivante.
import { supabase, fetchAll } from './supabase'

export const onlyDigits = (s) => String(s ?? '').replace(/\D/g, '')

// Clé de contrôle à ajouter à 14 chiffres.
export function luhnCheckDigit(body) {
  let sum = 0
  for (let i = 0; i < body.length; i += 1) {
    let d = Number(body[body.length - 1 - i])
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return String((10 - (sum % 10)) % 10)
}

export function luhnOk(digits) {
  return digits.length > 1 && luhnCheckDigit(digits.slice(0, -1)) === digits.slice(-1)
}

// Lit ce que le vendeur a tapé ou collé. 15 chiffres : IMEI complet (clé vérifiée).
// 14 chiffres : IMEI sans sa clé (on la calcule). 16 chiffres : IMEISV (on garde les 14 premiers).
export function parseImei(raw) {
  const digits = onlyDigits(raw)
  if (!digits) return { ok: false, digits, error: 'Saisissez les 15 chiffres de l’IMEI.' }
  if (digits.length === 14 || digits.length === 16) {
    const body = digits.slice(0, 14)
    const imei = body + luhnCheckDigit(body)
    return { ok: true, imei, tac: imei.slice(0, 8), completed: true }
  }
  if (digits.length < 14) return { ok: false, digits, error: `Il manque ${15 - digits.length} chiffre${15 - digits.length > 1 ? 's' : ''} (un IMEI en compte 15).` }
  if (digits.length > 16) return { ok: false, digits, error: 'Trop de chiffres : un IMEI en compte 15.' }
  if (!luhnOk(digits)) return { ok: false, digits, error: 'Clé de contrôle incorrecte : un chiffre est sans doute mal recopié.' }
  return { ok: true, imei: digits, tac: digits.slice(0, 8) }
}

// 35 685890 040235 6 : TAC (2 + 6), numéro de série, clé.
export const formatImei = (imei) => {
  const d = onlyDigits(imei)
  return d.length === 15 ? `${d.slice(0, 2)} ${d.slice(2, 8)} ${d.slice(8, 14)} ${d.slice(14)}` : d
}

// Contrôle discret pour un champ IMEI facultatif : null si vide, sinon { ok, message }.
export function imeiHint(raw) {
  const digits = onlyDigits(raw)
  if (!digits) return null
  if (/[a-z]/i.test(String(raw)) && digits.length < 14) return { ok: true, message: 'N° de série (pas un IMEI) : enregistré tel quel.' }
  const p = parseImei(raw)
  if (!p.ok) return { ok: false, message: p.error }
  return { ok: true, message: p.completed ? `IMEI complété avec sa clé : ${p.imei}` : 'IMEI valide', imei: p.imei, tac: p.tac }
}

// ------------------------------------------------------------------ base TAC
export async function lookupTac(tac) {
  const { data, error } = await supabase.from('imei_tacs').select('tac, brand, model, device_id, source, created_at').eq('tac', tac).maybeSingle()
  if (error) throw error
  return data
}

export async function learnTac({ tac, brand, model, deviceId = null, source = 'manuel' }) {
  const row = { tac, brand: brand?.trim() || 'Autre', model: model.trim(), device_id: deviceId, source, updated_at: new Date().toISOString() }
  const { error } = await supabase.from('imei_tacs').upsert(row, { onConflict: 'tac' })
  if (error) throw error
}

// Fiches déjà enregistrées : le même appareil (même IMEI) et le même modèle (même TAC, autre IMEI).
export async function imeiHistory(imei, tac) {
  const { data, error } = await supabase
    .from('sales')
    .select('id, date, client, clientphone, email, phone, imei, service, status')
    .like('imei', `${tac}%`)
    .order('date', { ascending: false })
    .limit(30)
  if (error) throw error
  const rows = data || []
  return {
    same: rows.filter((r) => onlyDigits(r.imei).slice(0, 14) === imei.slice(0, 14)),
    sameModel: rows.filter((r) => onlyDigits(r.imei).slice(0, 14) !== imei.slice(0, 14) && String(r.phone || '').trim()),
  }
}

// ------------------------------------------------------------------ catalogue des appareils
export const loadDevices = () => fetchAll(() => supabase
  .from('devices')
  .select('id, kind, brand, family, name, year')
  .eq('active', true)
  .order('brand')
  .order('sort')
  .order('id'))

// Catalogue gardé en mémoire le temps de la session (1 300 modèles).
let devicesPromise = null
export const loadDevicesCached = () => {
  if (!devicesPromise) devicesPromise = loadDevices().catch((e) => { devicesPromise = null; throw e })
  return devicesPromise
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Abréviations de la boutique : IP13PM -> iphone 13 pro max, IPXR -> iphone xr, IP16+ -> iphone 16 plus.
function expand(text) {
  return norm(text)
    .replace(/\bip(\d{1,2}|x|xr|xs|se)\s*(pm|p|\+|plus|mini|max)?\b/g, (_, n, v) => {
      const variant = { pm: ' pro max', p: ' pro', '+': ' plus', plus: ' plus', mini: ' mini', max: ' max' }[v] || ''
      return `iphone ${n}${variant}`
    })
    .replace(/\+/g, ' plus ')
}
const tokens = (s) => expand(s).split(/[^a-z0-9]+/).filter(Boolean)
const OPTIONAL = new Set(['galaxy', 'apple', 'samsung', 'xiaomi', 'google', 'huawei', '5g', '4g', 'gen'])

// Modèle du catalogue qui correspond à un texte libre (« IPHONE 12 BLANC 64GB » -> iPhone 12) :
// tous les mots du nom doivent figurer dans le texte ; on garde le nom le plus précis.
export function matchDevice(devices, text) {
  const t = new Set(tokens(text))
  if (!t.size) return null
  let best = null
  let bestLen = 0
  for (const d of devices) {
    const words = tokens(d.name).filter((w) => !OPTIONAL.has(w) || t.has(w))
    if (!words.length || !words.every((w) => t.has(w))) continue
    if (words.length > bestLen) { best = d; bestLen = words.length }
  }
  return best
}

// Marque d'un modèle saisi librement : nom de marque ou de gamme du catalogue (Redmi -> Xiaomi, Galaxy -> Samsung).
export function guessBrand(devices, text) {
  const t = new Set(tokens(text))
  for (const d of devices) {
    const keys = [tokens(d.brand)[0], tokens(d.family || '')[0]].filter((k) => k && k.length > 2)
    if (keys.some((k) => t.has(k))) return d.brand
  }
  return ''
}

// Marques les plus réparées en boutique d'abord, puis les modèles les plus récents.
const BRAND_RANK = ['Apple', 'Samsung', 'Xiaomi', 'Google', 'Huawei', 'Oppo', 'Honor', 'OnePlus', 'Motorola', 'Realme', 'Sony', 'Nokia']
const rank = (b) => { const i = BRAND_RANK.indexOf(b); return i < 0 ? BRAND_RANK.length : i }
const KIND_RANK = { phone: 0, tablet: 1 }
const kindRank = (k) => KIND_RANK[k] ?? 2
const byPopularity = (a, b) => rank(a.brand) - rank(b.brand) || kindRank(a.kind) - kindRank(b.kind)
  || (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name)

// Recherche par mots dans le catalogue (« 13 pro », « s22 ultra », « ipad air »).
export function searchDevices(devices, query, brand = '') {
  const q = tokens(query)
  const pool = brand ? devices.filter((d) => d.brand === brand) : devices
  return pool
    .filter((d) => {
      if (!q.length) return true
      const words = tokens(`${d.brand} ${d.family || ''} ${d.name}`)
      return q.every((w) => words.some((x) => x.startsWith(w))) // « a » trouve A15, pas Note
    })
    .sort(byPopularity)
    .slice(0, 40)
}
