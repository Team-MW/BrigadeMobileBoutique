// Lien entre les pages Stock / Pièces du logiciel et la table `articles` de la base unique (caisse).
//
// Les pages gardent leur format habituel { id, name, category, quantity, price } :
// - kind 'stock'  : accessoires, câbles, coques… (articles hors catégorie 'pieces')
// - kind 'pieces' : pièces détachées (category 'pieces') ; name = code modèle, category = qualité
// Les quantités passent par la fonction set_stock_qty : chaque changement est tracé dans stock_movements.
import { supabase } from '@/lib/supabase'

const ARTICLE_CATEGORIES = {
  cables: 'Câbles', chargeurs: 'Chargeurs', ecouteurs: 'Écouteurs', protections: 'Protections écran',
  coques: 'Coques', accessoires: 'Accessoires', parfums: 'Parfums', impressions: 'Impressions', divers: 'Divers',
}

// Qualités de pièce : libellé en base <-> code utilisé par la page Pièces.
const PART_TO_CODE = {
  'Écran Original': 'ORIGINAL', 'Écran LCD': 'LCD', 'Écran OLED': 'OLED', 'Écran OLED +': 'OLED +',
  Batterie: 'Batt', 'Batterie +': 'Batt +', 'Connecteur de charge': 'Conn Charge',
}
const CODE_TO_PART = Object.fromEntries(Object.entries(PART_TO_CODE).map(([k, v]) => [v, k]))

const toCategoryId = (value) => {
  const v = String(value || '').trim().toLowerCase()
  if (!v) return 'divers'
  const hit = Object.entries(ARTICLE_CATEGORIES).find(([id, label]) => id === v || label.toLowerCase() === v)
  return hit ? hit[0] : v
}

function toRow(kind, a) {
  if (kind === 'pieces') {
    return {
      id: a.id,
      name: a.model_code || a.name,
      category: PART_TO_CODE[a.part_type] || a.part_type || 'ORIGINAL',
      quantity: a.stock_qty ?? 0,
      price: Number(a.price_ttc) || 0,
      created_at: a.created_at,
    }
  }
  return {
    id: a.id,
    name: a.name,
    category: a.category,
    quantity: a.stock_qty ?? 0,
    price: Number(a.price_ttc) || 0,
    created_at: a.created_at,
  }
}

export async function listStock(kind) {
  let q = supabase.from('articles').select('*').eq('active', true).order('created_at', { ascending: true })
  q = kind === 'pieces' ? q.eq('category', 'pieces') : q.neq('category', 'pieces')
  const { data, error } = await q.range(0, 4999)
  return { data: data ? data.map((a) => toRow(kind, a)) : null, error }
}

async function setQuantity(id, quantity) {
  const qty = Math.max(0, Math.round(Number(quantity) || 0))
  const { error } = await supabase.rpc('set_stock_qty', { p_article: id, p_qty: qty, p_reason: 'inventaire (logiciel)' })
  return { error }
}

// Met à jour un ou plusieurs champs { name?, category?, quantity?, price? }.
export async function updateStock(kind, id, fields, current = {}) {
  const patch = {}
  if ('price' in fields) patch.price_ttc = Math.max(0, Number(fields.price) || 0)
  if (kind === 'pieces') {
    const model = 'name' in fields ? fields.name : current.name
    const code = 'category' in fields ? fields.category : current.category
    if ('name' in fields || 'category' in fields) {
      const part = CODE_TO_PART[code] || code
      Object.assign(patch, { model_code: model, part_type: part, name: `${part} ${model}`.trim() })
    }
  } else {
    if ('name' in fields) patch.name = fields.name
    if ('category' in fields) patch.category = toCategoryId(fields.category)
  }
  if (Object.keys(patch).length) {
    patch.updated_at = new Date().toISOString()
    const { error } = await supabase.from('articles').update(patch).eq('id', id)
    if (error) return { error }
  }
  if ('quantity' in fields) return setQuantity(id, fields.quantity)
  return { error: null }
}

export async function insertStock(kind, { name, category, quantity = 0, price = 0 }) {
  const row = kind === 'pieces'
    ? (() => {
        const part = CODE_TO_PART[category] || category || 'Pièce'
        return { name: `${part} ${name}`.trim(), category: 'pieces', part_type: part, model_code: name }
      })()
    : { name: name || 'Nouvel article', category: toCategoryId(category) }
  const { data, error } = await supabase
    .from('articles')
    .insert([{ ...row, price_ttc: Math.max(0, Number(price) || 0), track_stock: true, stock_qty: 0 }])
    .select()
  if (error || !data?.[0]) return { data: null, error }
  if (Number(quantity) > 0) {
    const r = await setQuantity(data[0].id, quantity)
    if (r.error) return { data: null, error: r.error }
    data[0].stock_qty = Math.round(Number(quantity))
  }
  return { data: [toRow(kind, data[0])], error: null }
}

// Suppression = article désactivé (l'historique des ventes et du stock reste intact).
export async function removeStock(id) {
  const { error } = await supabase.from('articles').update({ active: false, updated_at: new Date().toISOString() }).eq('id', id)
  return { error }
}
