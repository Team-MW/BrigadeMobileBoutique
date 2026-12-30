// Fonction Vercel : assistant IA du logiciel (Claude, API Anthropic).
//
// Le navigateur envoie la conversation (textes seulement) et le jeton de session Supabase
// du vendeur connecté. Les outils interrogent la base AVEC ce jeton : les règles RLS
// s'appliquent exactement comme dans l'interface. Aucun outil n'écrit dans la base :
// un devis préparé par l'assistant n'est enregistré que si le vendeur clique sur
// « Créer le devis » dans l'interface (avec sa propre session).
//
// Réponse : une ligne JSON par événement (application/x-ndjson)
//   {type:'status', text}            étape en cours (« Recherche des prix… »)
//   {type:'proposal', proposal}      devis à valider par le vendeur
//   {type:'answer', text, usage}     réponse finale
//   {type:'error', error, code}      erreur (code 'no_key' : clé API absente)
//
// Variables d'environnement :
//   ANTHROPIC_API_KEY                          clé API Anthropic (sans elle : « clé à configurer »)
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'

const MODEL = 'claude-opus-5-5'
const EFFORT = 'medium'        // réflexion : low (plus rapide) … high (plus poussée)
const MAX_STEPS = 6            // appels au modèle par question (boucle d'outils)
const MAX_HISTORY = 16         // messages de la conversation renvoyés au modèle
const MAX_CHARS = 4000         // par message
const DEADLINE_MS = 50_000     // la fonction Vercel est limitée à 60 s (vercel.json)
const STAFF_ROLES = ['admin', 'caisse']

const env = (k) => process.env[k] || ''

// ------------------------------------------------------------------ utilitaires
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2')
  .replace(/[^a-z0-9+]+/g, ' ').trim()
const words = (s) => norm(s).split(' ').filter(Boolean)
// Abréviations de la boutique (« Batterie IP13PM » = iPhone 13 Pro Max) et surnoms courants (PS5).
const expand = (s) => String(s ?? '')
  .replace(/\bIP(?=\d|SE\b|X)/gi, 'iPhone ')
  .replace(/(\d)\s?PM\b/gi, '$1 Pro Max')
  .replace(/(\d)\s?P\b/gi, '$1 Pro')
  .replace(/(\d)\+/g, '$1 Plus')
  .replace(/\bPS\s?(\d)\b/gi, 'PlayStation $1')
  .replace(/\bmac ?book\b/gi, 'MacBook')
const searchWords = (s) => words(expand(s))
const digits = (s) => {
  let d = String(s ?? '').replace(/\D/g, '')
  if (d.startsWith('33') && d.length === 11) d = '0' + d.slice(2)
  return d
}
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))
const parisDay = (d) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const weekStart = (iso) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10) }
const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

// Chaque mot cherché doit se retrouver dans le libellé (mot entier, ou début de mot à partir de 3 lettres).
function matches(query, label) {
  const q = Array.isArray(query) ? query : words(query)
  const l = Array.isArray(label) ? label : words(label)
  return q.length > 0 && q.every((t) => l.some((w) => w === t || (t.length >= 3 && !/^\d+$/.test(t) && w.startsWith(t))))
}

async function fetchAll(build, pageSize = 1000) {
  const out = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    out.push(...data)
    if (data.length < pageSize) return out
  }
}
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data }

// ------------------------------------------------------------------ outils (définitions)
const TOOLS = [
  {
    name: 'chercher_prix',
    description: "Cherche un modèle dans la grille tarifaire de la boutique et renvoie les prix TTC des réparations (pièce et main-d'œuvre comprises). À appeler dès qu'on parle du prix d'une réparation ou de ce qu'on peut réparer sur un modèle, et avant de préparer un devis. Ne jamais donner un prix sans l'avoir lu ici.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        modele: { type: 'string', description: 'Modèle tel que dit par le client, ex. « iPhone 13 », « S21 Ultra », « Redmi Note 12 », « iPad 9 », « PS5 ».' },
        prestation: { type: 'string', description: 'Réparation cherchée (ex. « écran », « batterie », « connecteur de charge »), ou chaîne vide pour toutes les prestations du modèle.' },
      },
      required: ['modele', 'prestation'],
      additionalProperties: false,
    },
  },
  {
    name: 'statistiques_ventes',
    description: "Calcule le chiffre d'affaires et les statistiques d'une période : total, nombre de ventes, panier moyen, et un regroupement au choix. Source « ventes » : le suivi des ventes du logiciel, historique Excel inclus (source principale). Source « caisse » : les tickets de la nouvelle caisse (montants encaissés). À appeler pour toute question de chiffres, de tendance, de meilleures réparations, de modes de paiement, de technicien ou d'origine des clients. Pour comparer deux périodes, appeler l'outil une fois par période.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        date_debut: { type: 'string', format: 'date', description: 'Premier jour inclus (AAAA-MM-JJ).' },
        date_fin: { type: 'string', format: 'date', description: 'Dernier jour inclus (AAAA-MM-JJ).' },
        regrouper_par: {
          type: 'string',
          enum: ['aucun', 'jour', 'semaine', 'mois', 'type', 'prestation', 'paiement', 'technicien', 'origine', 'fournisseur'],
          description: "Découpage du résultat. « type » : réparation, vente, accessoire, rachat… « prestation » : libellés les plus vendus. « origine » : comment le client a connu la boutique.",
        },
        source: { type: 'string', enum: ['ventes', 'caisse'], description: 'ventes = suivi des ventes (par défaut) ; caisse = tickets de caisse.' },
      },
      required: ['date_debut', 'date_fin', 'regrouper_par', 'source'],
      additionalProperties: false,
    },
  },
  {
    name: 'chercher_client',
    description: "Retrouve un client par son nom ou son numéro de téléphone (même partiel) et renvoie son historique : ventes et réparations, tickets de caisse, factures, devis, avec dates et montants. À appeler dès qu'on parle d'un client précis : est-il déjà venu, qu'a-t-on fait sur son appareil, que doit-il ?",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        recherche: { type: 'string', description: 'Nom, prénom ou téléphone, ex. « Dupont », « 06 12 34 », « 0612345678 ».' },
      },
      required: ['recherche'],
      additionalProperties: false,
    },
  },
  {
    name: 'documents_en_cours',
    description: "Liste les documents qui demandent une action : factures émises non payées (dont en retard), brouillons de factures, devis en attente de réponse, devis acceptés pas encore facturés, devis expirés. À appeler pour « qu'est-ce qui reste à encaisser ? », « quels devis relancer ? », etc.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        quoi: { type: 'string', enum: ['tout', 'factures_a_encaisser', 'brouillons', 'devis_en_attente', 'devis_acceptes_a_facturer', 'devis_expires'] },
      },
      required: ['quoi'],
      additionalProperties: false,
    },
  },
  {
    name: 'chercher_stock',
    description: "Cherche des pièces détachées et des accessoires dans le stock (écrans, batteries, connecteurs, coques, chargeurs…) avec la quantité disponible et le prix de vente. À appeler avant de promettre une réparation rapide ou un accessoire, ou pour savoir quoi recommander.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        recherche: { type: 'string', description: 'Ex. « écran iPhone 13 », « batterie S21 », « coque ». Chaîne vide avec alerte_seulement = true pour la liste à recommander.' },
        alerte_seulement: { type: 'boolean', description: "true : seulement les articles en rupture ou sous leur seuil d'alerte." },
      },
      required: ['recherche', 'alerte_seulement'],
      additionalProperties: false,
    },
  },
  {
    name: 'preparer_devis',
    description: "Prépare un devis que le vendeur valide : il s'affiche dans la discussion avec un bouton « Créer le devis ». Rien n'est enregistré tant que le vendeur n'a pas cliqué. Utiliser les prix lus avec chercher_prix (ne jamais inventer un prix). Appeler une seule fois par devis, quand l'appareil et les réparations sont connus.",
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        client_nom: { type: 'string', description: 'Nom du client, ou chaîne vide si inconnu.' },
        client_telephone: { type: 'string', description: 'Téléphone du client, ou chaîne vide.' },
        appareil: { type: 'string', description: 'Modèle de l\'appareil, ex. « iPhone 13 ».' },
        lignes: {
          type: 'array',
          description: 'Prestations et pièces, prix unitaires TTC.',
          items: {
            type: 'object',
            properties: {
              description: { type: 'string', description: 'Ex. « Remplacement écran OLED iPhone 13 ».' },
              prix_ttc: { type: 'number' },
              quantite: { type: 'integer' },
            },
            required: ['description', 'prix_ttc', 'quantite'],
            additionalProperties: false,
          },
        },
        observations: { type: 'string', description: "Remarques imprimées sur le devis (état de l'appareil, délai…), ou chaîne vide." },
      },
      required: ['client_nom', 'client_telephone', 'appareil', 'lignes', 'observations'],
      additionalProperties: false,
    },
  },
]

const TOOL_STATUS = {
  chercher_prix: 'Recherche dans la grille tarifaire…',
  statistiques_ventes: 'Calcul des statistiques…',
  chercher_client: 'Recherche du client…',
  documents_en_cours: 'Lecture des factures et devis…',
  chercher_stock: 'Recherche dans le stock…',
  preparer_devis: 'Préparation du devis…',
}

// ------------------------------------------------------------------ outils (exécution)
// La grille change peu : gardée 10 minutes en mémoire (lisible par tout le personnel).
let gridCache = { at: 0, data: null }
async function loadGrid(db) {
  if (gridCache.data && Date.now() - gridCache.at < 10 * 60_000) return gridCache.data
  const [devices, types] = await Promise.all([
    fetchAll(() => db.from('devices').select('id, kind, brand, name, year').eq('active', true).order('id')),
    db.from('repair_types').select('id, kind, name, grp, sort').eq('active', true).order('sort').order('id').then(must),
  ])
  const data = {
    devices: devices.map((d) => ({ ...d, label: d.name.toLowerCase().startsWith(String(d.brand || '').toLowerCase()) || d.brand === 'Apple' ? d.name : `${d.brand} ${d.name}`, w: words(`${d.brand} ${d.name}`) })),
    types,
  }
  gridCache = { at: Date.now(), data }
  return data
}

async function chercherPrix({ modele, prestation }, { db }) {
  const q = searchWords(modele)
  if (!q.length) return { erreur: 'Indiquez un modèle.' }
  const grid = await loadGrid(db)
  const found = grid.devices
    .filter((d) => matches(q, d.w))
    .map((d) => ({ d, extra: d.w.length - q.length }))
    .sort((a, b) => a.extra - b.extra || a.d.label.length - b.d.label.length)
  if (!found.length) {
    return { resultat: `Aucun modèle « ${modele} » dans la grille.`, conseil: 'Vérifier l’orthographe ou chercher avec moins de mots (ex. « S21 » au lieu de « Galaxy S21 FE 5G »). Le modèle peut aussi être à ajouter dans la page Prestations.' }
  }
  const top = found.slice(0, 3).map((f) => f.d)
  const prices = await db.from('repair_prices').select('device_id, repair_type_id, price').in('device_id', top.map((d) => d.id)).then(must)
  const priceOf = new Map(prices.map((p) => [`${p.device_id}|${p.repair_type_id}`, p.price == null ? null : Number(p.price)]))
  const pq = words(prestation)
  const modeles = top.map((d) => {
    let types = grid.types.filter((t) => t.kind === d.kind)
    if (pq.length) types = types.filter((t) => matches(pq, `${t.grp || ''} ${t.name}`))
    return {
      modele: d.label,
      annee: d.year || undefined,
      prix: types.map((t) => {
        const p = priceOf.get(`${d.id}|${t.id}`)
        return p == null ? { prestation: t.name, prix_ttc: null } : { prestation: t.name, prix_ttc: p }
      }),
    }
  })
  return {
    modeles,
    autres_modeles_proches: found.slice(3, 10).map((f) => f.d.label),
    note: 'Prix TTC pièce et main-d’œuvre comprises. prix_ttc null = prix pas encore défini dans la grille. Le premier modèle est la meilleure correspondance.',
  }
}

const SALE_GROUPS = {
  jour: (s) => s.date,
  semaine: (s) => weekStart(s.date),
  mois: (s) => s.date.slice(0, 7),
  type: (s) => s.type || 'Non précisé',
  prestation: (s) => String(s.service || 'Sans libellé').replace(/\s+/g, ' ').trim().toUpperCase(),
  paiement: (s) => s.paymentmethod || 'Non précisé',
  technicien: (s) => capital(norm(s.technician)) || 'Non renseigné',
  origine: (s) => s.client_origin || 'Non renseignée',
  fournisseur: (s) => s.supplier || 'Non renseigné',
}
const CHRONO = ['jour', 'semaine', 'mois']

function summarizeGroups(map, total, by, limit) {
  let rows = [...map.entries()].map(([cle, g]) => ({ cle, ca_ttc: r2(g.ca), nb: g.nb, panier_moyen: g.nb ? r2(g.ca / g.nb) : 0, part_ca: total ? `${Math.round((g.ca / total) * 1000) / 10} %` : '0 %' }))
  rows = CHRONO.includes(by) ? rows.sort((a, b) => a.cle.localeCompare(b.cle)) : rows.sort((a, b) => b.ca_ttc - a.ca_ttc)
  return { groupes: rows.slice(0, limit), ...(rows.length > limit ? { groupes_non_affiches: rows.length - limit } : {}) }
}

async function statistiquesVentes({ date_debut, date_fin, regrouper_par, source }, { db }) {
  if (!isIso(date_debut) || !isIso(date_fin)) return { erreur: 'Dates attendues au format AAAA-MM-JJ.' }
  if (date_fin < date_debut) return { erreur: 'La date de fin est avant la date de début.' }
  const by = regrouper_par === 'aucun' ? null : regrouper_par
  const limit = by === 'jour' ? 62 : 30

  if (source === 'caisse') {
    const from = `${addDays(date_debut, -1)}T00:00:00Z`
    const to = `${addDays(date_fin, 2)}T00:00:00Z`
    const rows = (await fetchAll(() => db.from('transactions')
      .select('created_at, kind, amount_paid, payment_method, payments, items')
      .gte('created_at', from).lt('created_at', to).order('created_at').order('id')))
      .map((t) => ({ ...t, day: parisDay(new Date(t.created_at)) }))
      .filter((t) => t.day >= date_debut && t.day <= date_fin)
    const total = r2(rows.reduce((s, t) => s + Number(t.amount_paid || 0), 0))
    const parType = {}
    for (const t of rows) { parType[t.kind] = parType[t.kind] || { nb: 0, montant: 0 }; parType[t.kind].nb++; parType[t.kind].montant = r2(parType[t.kind].montant + Number(t.amount_paid || 0)) }
    const out = {
      source: 'caisse (tickets)', periode: { du: date_debut, au: date_fin },
      encaisse_ttc: total, nb_tickets: rows.length, par_type_de_ticket: parType,
      note: 'vente = ticket normal ; acompte = avance sur réparation ; solde = reste payé au retrait ; annulation = montant négatif.',
    }
    if (by) {
      const map = new Map()
      const add = (k, v) => { const g = map.get(k) || { ca: 0, nb: 0 }; g.ca += v; g.nb++; map.set(k, g) }
      for (const t of rows) {
        if (CHRONO.includes(by)) add(by === 'jour' ? t.day : by === 'semaine' ? weekStart(t.day) : t.day.slice(0, 7), Number(t.amount_paid || 0))
        else if (by === 'paiement') {
          const pays = Array.isArray(t.payments) && t.payments.length ? t.payments : [{ method: t.payment_method, amount: t.amount_paid }]
          for (const p of pays) add(p.method || 'Non précisé', Number(p.amount || 0))
        } else if (by === 'type') add(t.kind, Number(t.amount_paid || 0))
        else if (by === 'prestation') { if (t.kind === 'vente') for (const it of t.items || []) add(it.name || 'Article', Number(it.total_ttc || 0)) }
      }
      if (!map.size && !['jour', 'semaine', 'mois', 'paiement', 'type', 'prestation'].includes(by)) out.remarque = `Regroupement « ${by} » non disponible pour la caisse (seulement jour, semaine, mois, paiement, type, prestation).`
      Object.assign(out, summarizeGroups(map, total, by, limit))
    }
    return out
  }

  const rows = await fetchAll(() => db.from('sales')
    .select('date, price, cost, type, service, paymentmethod, technician, client_origin, supplier, status')
    .gte('date', date_debut).lte('date', date_fin).order('date').order('id'))
  const total = r2(rows.reduce((s, r) => s + Number(r.price || 0), 0))
  const cout = r2(rows.reduce((s, r) => s + Number(r.cost || 0), 0))
  const avecCout = rows.filter((r) => Number(r.cost) > 0).length
  const statuts = {}
  for (const r of rows) statuts[r.status || 'Non précisé'] = (statuts[r.status || 'Non précisé'] || 0) + 1
  const out = {
    source: 'suivi des ventes', periode: { du: date_debut, au: date_fin },
    chiffre_affaires_ttc: total, nb_ventes: rows.length, panier_moyen: rows.length ? r2(total / rows.length) : 0,
    statuts,
    cout_pieces_saisi: cout, ventes_avec_cout_saisi: avecCout,
    ...(rows.length ? { premiere_vente: rows[0].date, derniere_vente: rows[rows.length - 1].date } : {}),
    note: avecCout < rows.length / 2 ? 'Le coût des pièces est rarement saisi : la marge réelle ne peut pas être calculée de façon fiable.' : undefined,
  }
  if (by) {
    const key = SALE_GROUPS[by]
    const map = new Map()
    for (const r of rows) { const k = key(r); const g = map.get(k) || { ca: 0, nb: 0 }; g.ca += Number(r.price || 0); g.nb++; map.set(k, g) }
    Object.assign(out, summarizeGroups(map, total, by, limit))
  }
  return out
}

async function chercherClient({ recherche }, { db }) {
  const qd = digits(recherche)
  const qw = words(String(recherche).replace(/[\d+().\s-]{4,}/g, ' '))
  if (qd.length < 4 && !qw.length) return { erreur: 'Indiquez un nom ou au moins 4 chiffres du téléphone.' }
  const hit = (name, phone) => (qd.length >= 4 && digits(phone).includes(qd)) || (qw.length > 0 && matches(qw, name))

  const [sales, invoices, quotes, tickets, orders] = await Promise.all([
    fetchAll(() => db.from('sales').select('id, date, client, clientphone, phone, service, price, type, status, paymentmethod').order('date', { ascending: false }).order('id')),
    fetchAll(() => db.from('invoices').select('id, number, kind, status, payment_status, clientname, clientphone, total, issued_at, createdat, device').order('createdat', { ascending: false }).order('id')),
    fetchAll(() => db.from('quotes').select('id, number, status, client_name, client_phone, total, created_at, device, valid_until').order('created_at', { ascending: false }).order('id')),
    fetchAll(() => db.from('transactions').select('ticket_number, created_at, kind, customer_name, customer_phone, amount_paid, items').order('created_at', { ascending: false }).order('id')),
    fetchAll(() => db.from('repair_orders').select('tracking_number, status, customer_name, customer_phone, total_ttc, paid_ttc, created_at').order('created_at', { ascending: false }).order('id')),
  ])

  const clients = new Map()
  const add = (name, phone, entry) => {
    if (!hit(name, phone)) return
    const tel = digits(phone)
    const key = tel.length >= 9 ? tel.slice(-9) : `nom:${norm(name)}`
    const c = clients.get(key) || { nom: String(name || '').trim() || '(sans nom)', telephone: phone || '', historique: [] }
    if (!c.telephone && phone) c.telephone = phone
    c.historique.push(entry)
    clients.set(key, c)
  }
  for (const s of sales) add(s.client, s.clientphone, { date: s.date, quoi: 'vente', libelle: [s.service, s.phone].filter(Boolean).join(' · '), montant_ttc: Number(s.price || 0), statut: s.status, paiement: s.paymentmethod })
  for (const t of tickets) add(t.customer_name, t.customer_phone, { date: parisDay(new Date(t.created_at)), quoi: `ticket de caisse (${t.kind})`, libelle: `${t.ticket_number} : ${(t.items || []).map((i) => i.name).join(' + ')}`, montant_ttc: Number(t.amount_paid || 0) })
  for (const i of invoices) add(i.clientname, i.clientphone, { date: (i.issued_at || i.createdat || '').slice(0, 10), quoi: i.kind === 'avoir' ? 'avoir' : 'facture', libelle: [i.number || 'brouillon', i.device].filter(Boolean).join(' · '), montant_ttc: Number(i.total || 0), statut: i.status === 'brouillon' ? 'brouillon' : i.status === 'annulee' ? 'annulée' : i.payment_status === 'a_payer' ? 'à payer' : 'payée' })
  for (const q of quotes) add(q.client_name, q.client_phone, { date: (q.created_at || '').slice(0, 10), quoi: 'devis', libelle: [q.number, q.device].filter(Boolean).join(' · '), montant_ttc: Number(q.total || 0), statut: q.status })
  for (const o of orders) add(o.customer_name, o.customer_phone, { date: (o.created_at || '').slice(0, 10), quoi: 'réparation en atelier', libelle: o.tracking_number, montant_ttc: Number(o.total_ttc || 0), statut: o.status, deja_paye: Number(o.paid_ttc || 0) })

  if (!clients.size) return { resultat: `Aucun client trouvé pour « ${recherche} ».`, conseil: 'Essayer seulement le nom de famille, ou les 4 derniers chiffres du téléphone.' }
  const list = [...clients.values()].map((c) => {
    c.historique.sort((a, b) => String(b.date).localeCompare(String(a.date)))
    const ventes = c.historique.filter((h) => h.quoi === 'vente' || h.quoi.startsWith('ticket'))
    return {
      nom: c.nom, telephone: c.telephone,
      nb_passages: ventes.length, total_depense_ttc: r2(ventes.reduce((s, h) => s + h.montant_ttc, 0)),
      derniere_activite: c.historique[0]?.date,
      historique: c.historique.slice(0, 12),
      ...(c.historique.length > 12 ? { lignes_plus_anciennes: c.historique.length - 12 } : {}),
    }
  }).sort((a, b) => String(b.derniere_activite).localeCompare(String(a.derniere_activite)))
  return { nb_clients: list.length, clients: list.slice(0, 8), ...(list.length > 8 ? { autres_clients: list.length - 8 } : {}) }
}

async function documentsEnCours({ quoi }, { db, today }) {
  const want = (k) => quoi === 'tout' || quoi === k
  const out = {}
  if (want('factures_a_encaisser') || want('brouillons')) {
    const inv = await fetchAll(() => db.from('invoices').select('id, number, status, payment_status, clientname, clientphone, total, issued_at, due_date, createdat').eq('kind', 'facture').neq('status', 'annulee').order('createdat', { ascending: false }).order('id'))
    if (want('factures_a_encaisser')) {
      const list = inv.filter((i) => i.status !== 'brouillon' && i.payment_status === 'a_payer').map((i) => ({
        numero: i.number, client: i.clientname, telephone: i.clientphone || undefined, montant_ttc: Number(i.total || 0),
        emise_le: (i.issued_at || '').slice(0, 10), echeance: i.due_date || undefined,
        ...(i.due_date && i.due_date < today ? { en_retard_depuis_jours: Math.round((new Date(today) - new Date(i.due_date)) / 86_400_000) } : {}),
      }))
      out.factures_a_encaisser = { nb: list.length, total_ttc: r2(list.reduce((s, i) => s + i.montant_ttc, 0)), liste: list.slice(0, 25) }
    }
    if (want('brouillons')) {
      const list = inv.filter((i) => i.status === 'brouillon').map((i) => ({ client: i.clientname, montant_ttc: Number(i.total || 0), cree_le: (i.createdat || '').slice(0, 10) }))
      out.brouillons_de_factures = { nb: list.length, liste: list.slice(0, 25) }
    }
  }
  if (want('devis_en_attente') || want('devis_acceptes_a_facturer') || want('devis_expires')) {
    const qs = await fetchAll(() => db.from('quotes').select('id, number, status, client_name, client_phone, total, created_at, valid_until, device').in('status', ['en_attente', 'accepte']).order('created_at', { ascending: false }).order('id'))
    const fmt = (q) => ({ numero: q.number, client: q.client_name, telephone: q.client_phone || undefined, appareil: q.device || undefined, montant_ttc: Number(q.total || 0), cree_le: (q.created_at || '').slice(0, 10), valable_jusqu_au: q.valid_until || undefined })
    const pending = qs.filter((q) => q.status === 'en_attente')
    if (want('devis_en_attente')) { const l = pending.filter((q) => !q.valid_until || q.valid_until >= today).map(fmt); out.devis_en_attente = { nb: l.length, total_ttc: r2(l.reduce((s, q) => s + q.montant_ttc, 0)), liste: l.slice(0, 25) } }
    if (want('devis_expires')) { const l = pending.filter((q) => q.valid_until && q.valid_until < today).map(fmt); out.devis_expires = { nb: l.length, liste: l.slice(0, 25) } }
    if (want('devis_acceptes_a_facturer')) { const l = qs.filter((q) => q.status === 'accepte').map(fmt); out.devis_acceptes_a_facturer = { nb: l.length, total_ttc: r2(l.reduce((s, q) => s + q.montant_ttc, 0)), liste: l.slice(0, 25) } }
  }
  return out
}

async function chercherStock({ recherche, alerte_seulement }, { db }) {
  const rows = await fetchAll(() => db.from('articles').select('name, category, part_type, model_code, price_ttc, stock_qty, stock_alert, track_stock').eq('active', true).order('name').order('id'))
  const q = searchWords(recherche)
  let list = q.length ? rows.filter((a) => matches(q, searchWords(`${a.name} ${a.part_type || ''} ${a.model_code || ''} ${a.category || ''}`))) : rows
  if (alerte_seulement) list = list.filter((a) => a.track_stock && Number(a.stock_qty) <= Number(a.stock_alert || 0))
  if (!list.length) return { resultat: q.length ? `Aucun article « ${recherche} » dans le stock.` : 'Aucun article en alerte.' }
  return {
    nb_articles: list.length,
    articles: list.slice(0, 30).map((a) => ({
      article: a.name, categorie: a.category, type_piece: a.part_type || undefined, prix_vente_ttc: Number(a.price_ttc) > 0 ? Number(a.price_ttc) : null,
      stock: a.track_stock ? Number(a.stock_qty) : 'non suivi', seuil_alerte: a.track_stock ? Number(a.stock_alert || 0) : undefined,
    })),
    ...(list.length > 30 ? { autres_articles: list.length - 30 } : {}),
    note: 'prix_vente_ttc null = pas de prix de vente au détail ; pour une pièce, le prix client est celui de la réparation dans la grille (chercher_prix).',
  }
}

function preparerDevis(input, { proposals, send }) {
  const lignes = (input.lignes || [])
    .map((l) => ({ description: String(l.description || '').trim().slice(0, 200), price: r2(l.prix_ttc), quantity: Math.min(99, Math.max(1, Math.round(Number(l.quantite) || 1))) }))
    .filter((l) => l.description)
  if (!lignes.length) return { erreur: 'Le devis doit contenir au moins une ligne.' }
  if (lignes.some((l) => !Number.isFinite(l.price) || l.price < 0 || l.price > 100_000)) return { erreur: 'Prix invalide sur une ligne.' }
  const total = r2(lignes.reduce((s, l) => s + l.price * l.quantity, 0))
  const proposal = {
    id: `devis-${Date.now().toString(36)}-${proposals.length}`,
    kind: 'devis',
    client_name: String(input.client_nom || '').trim().slice(0, 120),
    client_phone: String(input.client_telephone || '').trim().slice(0, 40),
    device: String(input.appareil || '').trim().slice(0, 120),
    notes: String(input.observations || '').trim().slice(0, 1000),
    items: lignes.map((l) => ({ ...l, vat_mode: 'normal' })),
    total,
  }
  proposals.push(proposal)
  send({ type: 'proposal', proposal })
  return { statut: 'proposé au vendeur', total_ttc: total, a_savoir: 'Le devis est affiché avec un bouton « Créer le devis ». Il n’est PAS encore enregistré : ne pas dire qu’il est créé.' }
}

const RUNNERS = {
  chercher_prix: chercherPrix,
  statistiques_ventes: statistiquesVentes,
  chercher_client: chercherClient,
  documents_en_cours: documentsEnCours,
  chercher_stock: chercherStock,
  preparer_devis: preparerDevis,
}

export async function runTool(name, input, ctx) {
  const run = RUNNERS[name]
  if (!run) return { content: `Outil inconnu : ${name}`, is_error: true }
  try {
    const out = await run(input || {}, ctx)
    return { content: JSON.stringify(out), is_error: Boolean(out?.erreur) }
  } catch (e) {
    return { content: `Erreur pendant la lecture des données : ${e.message || e}`, is_error: true }
  }
}

// ------------------------------------------------------------------ consignes
const SYSTEM = `Tu es l'assistant intégré au logiciel de gestion de Brigade Mobile (société BGM FRANCE), boutique de réparation et de vente de téléphones, tablettes, ordinateurs et consoles au 65 route de Blagnac, 31200 Toulouse (téléphone 07 56 91 65 93). Tu aides l'équipe de la boutique (vendeurs, techniciens, gérant) pendant la journée.

Ce que tu sais faire :
- donner les prix de la grille tarifaire (chercher_prix) ;
- analyser le chiffre d'affaires et les ventes (statistiques_ventes) ;
- retrouver un client et son historique (chercher_client) ;
- lister les factures à encaisser et les devis à relancer (documents_en_cours) ;
- vérifier le stock de pièces et d'accessoires (chercher_stock) ;
- préparer un devis que le vendeur valide d'un clic (preparer_devis) ;
- rédiger des messages pour les clients : SMS, WhatsApp, e-mail, réponse à un avis Google.

Règles :
- Réponds en français, simplement et brièvement : la personne est souvent au comptoir avec un client devant elle. Va droit au but.
- Chaque prix, montant, chiffre ou information sur un client vient d'un outil. N'invente jamais un prix : s'il n'est pas défini dans la grille, dis-le et propose de demander au responsable.
- Les prix de la grille sont TTC, pièce et main-d'œuvre comprises. Écris les montants comme 1 234,50 €.
- Pour un devis : lis les prix avec chercher_prix, puis appelle preparer_devis. Le devis n'existe qu'après le clic du vendeur sur « Créer le devis » : ne dis jamais qu'il est enregistré.
- Tu ne peux rien modifier dans le logiciel (pas de suppression, pas de changement de prix, pas d'encaissement). Si on te le demande, explique où le faire : pages Suivi des ventes, Factures, Devis, Attestations, Prestations (grille de prix, réservée à l'administrateur), Stock.
- Statistiques : précise toujours la période et la source. Le suivi des ventes contient l'historique importé du fichier Excel (depuis novembre 2025). Beaucoup de ventes ont un mode de paiement « Non précisé » et un coût de pièces à 0 : la marge calculée serait surestimée, signale-le si on parle de marge. La caisse est récente : ses tickets sont une source à part.
- Messages aux clients : ton chaleureux et professionnel, vouvoiement, court, prêt à copier, signé « L'équipe Brigade Mobile ». La garantie indiquée sur les factures est de 3 mois.
- Si on te demande une information que tu n'as pas (horaires d'ouverture, délai d'une pièce chez un fournisseur…), dis-le simplement.
- Mise en forme : phrases courtes, listes à puces, gras pour les montants clés, petit tableau seulement s'il aide à comparer. Pas de longs titres.
- Si la demande est ambiguë (plusieurs modèles possibles, période floue), choisis l'interprétation la plus probable et dis-la en une phrase, ou pose une seule question courte.`

const PAGES = {
  '/': 'Tableau de bord', '/ventes': 'Suivi des ventes', '/factures': 'Factures', '/devis': 'Devis', '/attestations': 'Attestations',
  '/prestations': 'Prestations (grille de prix)', '/stock': 'Stock', '/stock-ecran': 'Pièces', '/demandes-mobile': 'Demandes mobile',
  '/demandes-formulaire': 'Demandes formulaire', '/organisation': 'Organisation', '/stagiaires': 'Stagiaires',
}

function contextBlock({ role, page, today }) {
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())
  return `Aujourd'hui : ${day} (${today}), heure de Paris. Utilisateur connecté : ${role === 'admin' ? 'administrateur' : 'caisse (vendeur)'}.${PAGES[page] ? ` Page ouverte dans le logiciel : ${PAGES[page]}.` : ''}`
}

// ------------------------------------------------------------------ conversation
function cleanHistory(raw) {
  const list = (Array.isArray(raw) ? raw : [])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_CHARS) }))
    .slice(-MAX_HISTORY)
  while (list.length && list[0].role !== 'user') list.shift()
  // Une question restée sans réponse (erreur, arrêt) laisse deux messages du vendeur à la suite : on les regroupe.
  return list.reduce((out, m) => {
    const last = out[out.length - 1]
    if (last && last.role === m.role) last.content = `${last.content}\n\n${m.content}`
    else out.push({ ...m })
    return out
  }, [])
}

function explainAiError(e) {
  if (e instanceof Anthropic.AuthenticationError) return { code: 'bad_key', error: 'La clé API Anthropic est refusée : vérifiez ANTHROPIC_API_KEY.' }
  if (e instanceof Anthropic.PermissionDeniedError) return { code: 'forbidden', error: 'La clé API Anthropic n’a pas accès à ce modèle.' }
  if (e instanceof Anthropic.RateLimitError) return { code: 'rate_limit', error: 'Trop de demandes en même temps : réessayez dans une minute.' }
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) return { code: 'credit', error: 'Crédit API épuisé : rechargez le compte dans la console Claude (Billing).' }
  if (e instanceof Anthropic.APIConnectionError) return { code: 'network', error: 'Service IA injoignable : vérifiez la connexion et réessayez.' }
  if (e instanceof Anthropic.InternalServerError) return { code: 'overloaded', error: 'Service IA momentanément surchargé : réessayez dans un instant.' }
  if (e instanceof Anthropic.APIError) return { code: 'api', error: `Erreur du service IA (${e.status ?? '?'}) : ${e.message}` }
  return { code: 'internal', error: e?.message || String(e) }
}

// Boucle d'outils. Exportée pour les tests (client Anthropic factice).
export async function runConversation({ client, db, role, page, history, send, startedAt = Date.now() }) {
  const today = parisDay(new Date())
  const messages = cleanHistory(history)
  if (!messages.length || messages[messages.length - 1].role !== 'user') return send({ type: 'error', code: 'bad_request', error: 'Message vide.' })
  const system = [
    { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: contextBlock({ role, page, today }) },
  ]
  const ctx = { db, today, proposals: [], send }
  const usage = { input: 0, output: 0, cache_read: 0, cache_write: 0 }

  for (let step = 0; step < MAX_STEPS; step++) {
    const left = DEADLINE_MS - (Date.now() - startedAt)
    if (left < 8_000) break
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // si le modèle refuse une demande légitime (filtre de sécurité), un autre modèle Claude répond
      output_config: { effort: EFFORT },
      cache_control: { type: 'ephemeral' },
      system,
      tools: TOOLS,
      messages,
    }, { timeout: left - 2_000, maxRetries: 1 })

    usage.input += response.usage?.input_tokens || 0
    usage.output += response.usage?.output_tokens || 0
    usage.cache_read += response.usage?.cache_read_input_tokens || 0
    usage.cache_write += response.usage?.cache_creation_input_tokens || 0

    if (response.stop_reason === 'refusal') {
      return send({ type: 'answer', text: 'Je ne peux pas traiter cette demande. Reformulez-la, ou faites-la directement dans le logiciel.', usage, model: response.model })
    }

    if (response.stop_reason === 'tool_use') {
      const calls = response.content.filter((b) => b.type === 'tool_use')
      messages.push({ role: 'assistant', content: response.content })
      const results = await Promise.all(calls.map(async (call) => {
        send({ type: 'status', text: TOOL_STATUS[call.name] || 'Recherche…' })
        const r = await runTool(call.name, call.input, ctx)
        return { type: 'tool_result', tool_use_id: call.id, content: r.content, ...(r.is_error ? { is_error: true } : {}) }
      }))
      messages.push({ role: 'user', content: results })
      continue
    }

    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n').trim()
    const cut = response.stop_reason === 'max_tokens' ? '\n\n_(Réponse coupée car trop longue : demandez la suite.)_' : ''
    return send({ type: 'answer', text: (text || 'Je n’ai pas de réponse à donner.') + cut, usage, model: response.model })
  }
  return send({ type: 'answer', text: 'Je n’ai pas pu terminer à temps. Posez une question plus précise (un modèle, une période, un client).', usage })
}

// ------------------------------------------------------------------ point d'entrée
export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ configured: Boolean(env('ANTHROPIC_API_KEY')), model: MODEL })
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée' })
  const startedAt = Date.now()
  if (!env('ANTHROPIC_API_KEY')) return res.status(503).json({ code: 'no_key', error: 'Assistant IA : clé API à configurer (ANTHROPIC_API_KEY).' })
  if (!env('VITE_SUPABASE_URL') || !env('VITE_SUPABASE_ANON_KEY')) return res.status(503).json({ code: 'config', error: 'Configuration Supabase manquante.' })

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return res.status(401).json({ code: 'auth', error: 'Session manquante : reconnectez-vous.' })
  const db = createClient(env('VITE_SUPABASE_URL'), env('VITE_SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: auth, error: authError } = await db.auth.getUser(token)
  if (authError || !auth?.user) return res.status(401).json({ code: 'auth', error: 'Session expirée : reconnectez-vous.' })
  const role = auth.user.app_metadata?.role
  if (!STAFF_ROLES.includes(role)) return res.status(403).json({ code: 'forbidden', error: 'Réservé au personnel de la boutique.' })

  res.statusCode = 200
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('X-Accel-Buffering', 'no')
  const send = (event) => { res.write(`${JSON.stringify(event)}\n`) }
  try {
    const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') })
    await runConversation({ client, db, role, page: String(req.body?.page || ''), history: req.body?.messages, send, startedAt })
  } catch (e) {
    send({ type: 'error', ...explainAiError(e) })
  } finally {
    res.end()
  }
}
