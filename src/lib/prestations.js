// Données de la page « Prestations » (grille tarifaire), dans la base unique partagée avec la caisse.
//   device_types  types d'appareils        brands        marques
//   devices       modèles                  repair_types  prestations = colonnes, propres à chaque type
//   repair_prices un prix par couple modèle + prestation (absent = « À définir », 0 = gratuit)
// La modification est réservée à l'administrateur : la base le vérifie (règles RLS et RPC).
import { supabase, fetchAll } from './supabase'

// Comparaison des noms sans majuscules, accents ni espaces en trop.
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

export const priceKey = (deviceId, typeId) => `${deviceId}|${typeId}`

const unwrap = ({ data, error }) => { if (error) throw error; return data }


export async function loadPrestations() {
  const [types, brands, devices, columns, prices] = await Promise.all([
    supabase.from('device_types').select('*').order('sort').then(unwrap),
    supabase.from('brands').select('*').order('name').then(unwrap),
    fetchAll(() => supabase.from('devices').select('id, kind, brand, name, year, active').eq('active', true).order('id')),
    supabase.from('repair_types').select('id, kind, name, grp, sort, active, default_price').order('sort').order('id').then(unwrap),
    fetchAll(() => supabase.from('repair_prices').select('device_id, repair_type_id, price')
      .not('price', 'is', null).order('device_id').order('repair_type_id')),
  ])
  const priceMap = new Map()
  for (const p of prices) priceMap.set(priceKey(p.device_id, p.repair_type_id), Number(p.price))
  return { types, brands, devices, columns, prices: priceMap }
}

// Libellés d'une colonne : « Écran OLED » au complet, « OLED » sous l'en-tête groupé « Écran ».
export const columnLabel = (col) => col.name
export const columnShortLabel = (col) =>
  col.grp && norm(col.name).startsWith(norm(col.grp) + ' ') ? col.name.slice(col.grp.length + 1) : col.name

// ------------------------------------------------------------------ montants
const fmt0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const fmt2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formatPrice = (v) => `${Number.isInteger(v) ? fmt0.format(v) : fmt2.format(v)} €`
// Pour les fichiers : 120 ou 12,50
export const formatPlain = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ','))

// Saisie dans la grille : montant positif, virgule ou point, 2 décimales au maximum.
// Vide = « À définir » (pas de prix) ; 0 = gratuit.
export function parsePriceInput(raw) {
  const s = String(raw ?? '').replace(/[\s\u00a0\u202f€]/g, '')
  if (s === '') return { ok: true, value: null }
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(s)) return { ok: false, error: 'Montant invalide : un nombre positif, avec 2 décimales au maximum (ex. 89 ou 89,90).' }
  return { ok: true, value: Math.round(Number(s.replace(',', '.')) * 100) / 100 }
}

export const samePrice = (a, b) => (a == null && b == null) || (a != null && b != null && Math.round(a * 100) === Math.round(b * 100))

// ------------------------------------------------------------------ écritures (admin)
function explain(error) {
  const msg = error?.message || String(error)
  // PGRST116 : aucune ligne modifiée (la base a refusé l'écriture sans le dire).
  if (error?.code === '42501' || error?.code === 'PGRST116' || /row-level security|Réservé/i.test(msg)) return 'Modification réservée à l’administrateur.'
  if (error?.code === '23505' || /duplicate key|existe déjà/i.test(msg)) return /existe déjà/.test(msg) ? msg : 'Ce nom existe déjà.'
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Pas de connexion : la modification n’a pas été enregistrée.'
  return msg
}
const fail = (error) => { throw new Error(explain(error)) }

export async function savePrice(deviceId, typeId, value) {
  if (value == null) {
    const { data, error } = await supabase.from('repair_prices').delete()
      .eq('device_id', deviceId).eq('repair_type_id', typeId).select('device_id')
    if (error) fail(error)
    // Sans droit d'écriture, la base ne supprime rien et ne renvoie aucune ligne.
    if (!data?.length) fail({ code: '42501' })
    return
  }
  const { error } = await supabase.from('repair_prices').upsert(
    { device_id: deviceId, repair_type_id: typeId, price: value, estimated: false, source: 'manual', updated_at: new Date().toISOString() },
    { onConflict: 'device_id,repair_type_id' },
  )
  if (error) fail(error)
}

export async function addColumn(kind, name, columns) {
  const clean = name.replace(/\s+/g, ' ').trim()
  if (!clean) throw new Error('Le nom de la colonne est obligatoire.')
  const same = columns.filter((c) => c.kind === kind && norm(c.name) === norm(clean))
  if (same.some((c) => c.active)) throw new Error('Une colonne porte déjà ce nom pour ce type d’appareil.')
  const sort = Math.max(0, ...columns.filter((c) => c.kind === kind && c.active).map((c) => c.sort)) + 1
  if (same.length) {
    // Colonne retirée auparavant : on la rétablit avec ses prix.
    const { data, error } = await supabase.from('repair_types').update({ active: true, sort }).eq('id', same[0].id).select().single()
    if (error) fail(error)
    return { column: data, restored: true }
  }
  const slug = norm(clean).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'col'
  const id = `${kind}_${slug}_${Date.now().toString(36)}`
  const { data, error } = await supabase.from('repair_types').insert({ id, kind, name: clean, grp: null, sort, active: true }).select().single()
  if (error) fail(error)
  return { column: data, restored: false }
}

export async function renameColumn(col, shortName) {
  const clean = shortName.replace(/\s+/g, ' ').trim()
  if (!clean) throw new Error('Le nom de la colonne est obligatoire.')
  const name = col.grp ? `${col.grp} ${clean}` : clean
  const { data, error } = await supabase.from('repair_types').update({ name }).eq('id', col.id).select().single()
  if (error) fail(error)
  return data
}

export async function removeColumn(col) {
  const { error } = await supabase.from('repair_types').update({ active: false }).eq('id', col.id).select().single()
  if (error) fail(error)
}

export async function fillDefaultPrice(col, price) {
  const { data, error } = await supabase.rpc('fill_default_price', { p_type: col.id, p_price: price })
  if (error) fail(error)
  return data
}

export async function addDevice({ kind, brand, name, year, family }) {
  const { data, error } = await supabase.rpc('add_device', { p_kind: kind, p_brand: brand, p_name: name, p_year: year ?? null, p_family: family ?? null })
  if (error) fail(error)
  return data
}

export async function setHidden(table, keyColumn, key, hidden) {
  const { error } = await supabase.from(table).update({ hidden }).eq(keyColumn, key).select().single()
  if (error) fail(error)
}

export async function importPrices(rows) {
  const { data, error } = await supabase.rpc('import_repair_prices', { p: rows })
  if (error) fail(error)
  return data
}

// Famille affichée par la caisse pour un modèle ajouté à la main (regroupement des boutons).
export function deriveFamily(brand, name, kind) {
  const ip = kind === 'phone' && name.match(/^iPhone (\d+)/i)
  if (ip) return `iPhone ${ip[1]}`
  const tok = name.trim().split(/\s+/)
  const cut = (s) => s.replace(/\d.*$/, '')
  if (/\d/.test(tok[0])) return cut(tok[0]) || brand
  if (tok.length === 1) return brand
  const second = cut(tok[1])
  return second && /^\p{L}/u.test(second) ? `${tok[0]} ${second}` : tok[0]
}
