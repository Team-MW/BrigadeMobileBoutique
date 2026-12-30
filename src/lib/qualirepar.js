// Bonus réparation QualiRépar : barème, éligibilité, suivi des dossiers et photos de l'IMEI.
// Le bonus est déduit de ce que paie le client ; l'éco-organisme le rembourse ensuite à la boutique.
// Le prix de la réparation (et la TVA) reste le prix complet : le bonus n'est pas une remise.
import { supabase } from './supabase'

// Grille officielle du 2 avril 2026 (label-qualirepar.fr), copiée dans settings 'qualirepar' par la migration.
export const DEFAULT_QR_SETTINGS = {
  label_number: '',
  eco_organisme: '',
  grid_date: '2026-04-02',
  categories: [
    { id: 'telephone', label: 'Téléphone portable', bonus: 25, min_invoice: null },
    { id: 'tablette', label: 'Tablette', bonus: 25, min_invoice: null },
    { id: 'ordinateur_portable', label: 'Ordinateur portable', bonus: 50, min_invoice: 150 },
    { id: 'ordinateur_fixe', label: 'Ordinateur fixe / tout-en-un', bonus: 50, min_invoice: 150 },
    { id: 'moniteur', label: 'Écran d’ordinateur', bonus: 30, min_invoice: 100 },
    { id: 'console', label: 'Console de jeux', bonus: 20, min_invoice: null },
    { id: 'enceinte', label: 'Enceinte', bonus: 20, min_invoice: null },
    { id: 'appareil_photo', label: 'Appareil photo', bonus: 20, min_invoice: null },
    { id: 'drone', label: 'Drone', bonus: 20, min_invoice: null },
    { id: 'imprimante', label: 'Imprimante / scanner', bonus: 35, min_invoice: 150 },
    { id: 'telephone_fixe', label: 'Téléphone fixe', bonus: 15, min_invoice: null },
    { id: 'televiseur', label: 'Téléviseur', bonus: 60, min_invoice: null },
  ],
}

export const ECO_ORGANISMES = ['ecosystem', 'Ecologic']

export const QR_STATUSES = {
  a_declarer: { label: 'À déclarer', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/40' },
  declare: { label: 'Déclaré', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
  rembourse: { label: 'Remboursé', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' },
  refuse: { label: 'Refusé', cls: 'bg-red-500/15 text-red-300 border-red-500/40' },
}

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))

function normalizeSettings(value) {
  const v = value && typeof value === 'object' ? value : {}
  const cats = Array.isArray(v.categories) && v.categories.length ? v.categories : DEFAULT_QR_SETTINGS.categories
  return {
    ...DEFAULT_QR_SETTINGS,
    ...v,
    categories: cats
      .filter((c) => c && c.id && c.label)
      .map((c) => ({ id: String(c.id), label: String(c.label), bonus: num(c.bonus) || 0, min_invoice: num(c.min_invoice) })),
  }
}

export async function loadQrSettings() {
  const { data, error } = await supabase.from('settings').select('value').eq('key', 'qualirepar').maybeSingle()
  if (error) throw error
  return normalizeSettings(data?.value)
}

// Pour les PDF : n° de label et éco-organisme, lus une fois par session.
let cached = null
export const getQrSettingsCached = () => {
  if (!cached) cached = loadQrSettings().catch(() => { cached = null; return normalizeSettings(null) })
  return cached
}

// Réservé à l'administrateur (RLS de settings).
export async function saveQrSettings(settings) {
  const value = normalizeSettings(settings)
  const { data, error } = await supabase.from('settings').upsert({ key: 'qualirepar', value }, { onConflict: 'key' }).select('value')
  if (error) throw error
  if (!data?.length) throw new Error('Barème réservé à l’administrateur.')
  cached = null
  return normalizeSettings(data[0].value)
}

export const categoryOf = (settings, id) => settings?.categories.find((c) => c.id === id) || null

// Catégorie probable d'après le modèle saisi ; null pour un appareil hors barème (montre, écouteurs…).
export function guessCategory(model) {
  const m = String(model || '').toLowerCase()
  if (!m.trim()) return 'telephone'
  if (/watch|montre|airpods|[eé]couteur|buds|casque/.test(m)) return null
  if (/ipad|\btab\b|tablette|galaxy tab|matepad|\bpad\b|surface pro/.test(m)) return 'tablette'
  if (/macbook|laptop|ordinateur portable|thinkpad|zenbook|vivobook|ideapad|chromebook|surface laptop/.test(m)) return 'ordinateur_portable'
  if (/imac|mac mini|pc fixe|tout-en-un|all-in-one/.test(m)) return 'ordinateur_fixe'
  if (/ps[2-5]\b|playstation|xbox|switch|steam deck|console|ayaneo|rog ally/.test(m)) return 'console'
  return 'telephone'
}

// Points à vérifier avant d'appliquer le bonus. ok = tout est bon.
export function qrEligibility({ settings, categoryId, price, outOfWarranty }) {
  const cat = categoryOf(settings, categoryId)
  const p = Number(price) || 0
  const checks = [
    { key: 'category', ok: Boolean(cat), label: cat ? `${cat.label} : bonus de ${cat.bonus} €` : 'Appareil couvert par le barème' },
    { key: 'warranty', ok: Boolean(outOfWarranty), label: 'Appareil hors garantie (légale et commerciale)' },
    { key: 'amount', ok: Boolean(cat) && p > cat.bonus, label: cat ? `Réparation supérieure au bonus (${cat.bonus} €)` : 'Réparation supérieure au bonus' },
  ]
  if (cat?.min_invoice) checks.push({ key: 'min', ok: p >= cat.min_invoice, label: `Réparation d’au moins ${cat.min_invoice} € TTC` })
  return { ok: checks.every((c) => c.ok), checks, bonus: cat?.bonus || 0 }
}

// Ce que le client doit encore payer : prix - acompte - bonus QualiRépar.
export function clientRemaining(sale) {
  const bonus = sale?.qualirepar ? Number(sale.qualirepar_bonus) || 0 : 0
  return Math.round(((Number(sale?.price) || 0) - (Number(sale?.acompte) || 0) - bonus) * 100) / 100
}

// ------------------------------------------------------------------ photos de l'IMEI (stockage privé)
const BUCKET = 'imei-photos'

// Réduit la photo (1600 px, JPEG) : quelques centaines de Ko au lieu de plusieurs Mo.
export async function compressImage(file, maxSide = 1600, quality = 0.82) {
  if (!file?.type?.startsWith('image/')) throw new Error('Choisissez une photo.')
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) {
    if (file.size > 3 * 1024 * 1024) throw new Error('Photo illisible ou trop lourde (3 Mo au plus).')
    return file
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Photo illisible.'))), 'image/jpeg', quality))
}

// Envoie la photo puis l'attache à la vente ; l'ancienne photo est supprimée.
export async function attachImeiPhoto(sale, file) {
  const blob = await compressImage(file)
  const path = `${sale.id}/${Date.now()}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw new Error(`Envoi de la photo impossible : ${error.message}`)
  const { error: e2 } = await supabase.from('sales').update({ imei_photo_path: path }).eq('id', sale.id)
  if (e2) {
    await supabase.storage.from(BUCKET).remove([path])
    throw new Error(`Photo non enregistrée : ${e2.message}`)
  }
  if (sale.imei_photo_path && sale.imei_photo_path !== path) await supabase.storage.from(BUCKET).remove([sale.imei_photo_path])
  return path
}

export async function removeImeiPhoto(sale) {
  if (!sale?.imei_photo_path) return
  const { error } = await supabase.from('sales').update({ imei_photo_path: null }).eq('id', sale.id)
  if (error) throw new Error(error.message)
  await supabase.storage.from(BUCKET).remove([sale.imei_photo_path])
}

// Fichier seul (la fiche a déjà été supprimée).
export async function deleteImeiPhotoFile(path) {
  if (path) await supabase.storage.from(BUCKET).remove([path])
}

export async function imeiPhotoUrl(path) {
  if (!path) return null
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600)
  if (error) throw new Error(error.message)
  return data.signedUrl
}

// ------------------------------------------------------------------ export des dossiers
const csvCell = (v) => {
  const s = v == null ? '' : String(v)
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const euroCsv = (n) => (Number(n) || 0).toFixed(2).replace('.', ',')
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '')

export function qualireparCsv(sales, settings) {
  const head = ['Date', 'N° fiche', 'Client', 'Téléphone client', 'Appareil', 'IMEI / n° de série', 'Catégorie', 'Réparation',
    'Prix TTC', 'Bonus', 'Payé par le client', 'Statut', 'Référence dossier', 'Déclaré le', 'Remboursé le', 'Photo IMEI']
  const rows = sales.map((s) => [
    dateFr(s.date), saleRef(s), s.client, s.clientPhone || s.clientphone || '', s.phone, s.imei || '',
    categoryOf(settings, s.qualirepar_category)?.label || s.qualirepar_category || '', s.service,
    euroCsv(s.price), euroCsv(s.qualirepar_bonus), euroCsv((Number(s.price) || 0) - (Number(s.qualirepar_bonus) || 0)),
    QR_STATUSES[s.qualirepar_status]?.label || '', s.qualirepar_ref || '', dateFr(s.qualirepar_declared_at), dateFr(s.qualirepar_paid_at),
    s.imei_photo_path ? 'oui' : 'non',
  ])
  return `\ufeff${[head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')}`
}

// N° de fiche lisible, le même que sur le ticket imprimé (BM-1A2B3C4D).
export const saleRef = (sale) => {
  const id = String(sale?.id || '')
  return id.includes('-') ? `BM-${id.split('-')[0].toUpperCase()}` : id
}
