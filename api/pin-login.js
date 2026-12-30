// Fonction Vercel : connexion par code à 4 chiffres.
// Le code est vérifié côté serveur, puis la fonction ouvre une session Supabase
// sur le compte technique correspondant (caisse ou admin) et renvoie ses jetons.
//
// Variables d'environnement Vercel (toutes « sensitive ») :
//   PIN_CAISSE, PIN_ADMIN                      codes à 4 chiffres
//   CAISSE_EMAIL, CAISSE_PASSWORD              compte technique caisse
//   ADMIN_EMAIL, ADMIN_PASSWORD                compte technique admin
//   SUPABASE_SERVICE_ROLE_KEY                  clé secrète (journal anti-essais)
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
import crypto from 'node:crypto';

const MAX_FAILS_PER_IP = 5;      // par fenêtre
const MAX_FAILS_GLOBAL = 20;     // tous appareils confondus
const WINDOW_MIN = 10;

const env = (k) => process.env[k] || '';
const sameCode = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

async function admin(path, init = {}) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${env('VITE_SUPABASE_URL')}${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function countFails(sinceIso, ip) {
  const filter = `ok=eq.false&created_at=gte.${encodeURIComponent(sinceIso)}${ip ? `&ip=eq.${encodeURIComponent(ip)}` : ''}`;
  const res = await fetch(`${env('VITE_SUPABASE_URL')}/rest/v1/pin_attempts?select=id&${filter}`, {
    method: 'HEAD',
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`, Prefer: 'count=exact' },
  });
  return Number((res.headers.get('content-range') || '*/0').split('/')[1]) || 0;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée' });
  for (const k of ['PIN_CAISSE', 'PIN_ADMIN', 'CAISSE_EMAIL', 'CAISSE_PASSWORD', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'SUPABASE_SERVICE_ROLE_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']) {
    if (!env(k)) return res.status(503).json({ error: `Connexion par code non configurée (${k} manquant)` });
  }

  const pin = String(req.body?.pin || '');
  const wanted = req.body?.role === 'admin' ? 'admin' : null; // écran admin : seul le code admin est accepté
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim() || 'inconnue';

  try {
    const since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString();
    const [ipFails, allFails] = await Promise.all([countFails(since, ip), countFails(since)]);
    if (ipFails >= MAX_FAILS_PER_IP || allFails >= MAX_FAILS_GLOBAL) {
      return res.status(429).json({ error: `Trop de codes erronés. Réessayez dans ${WINDOW_MIN} minutes.` });
    }

    let role = null;
    if (/^\d{4}$/.test(pin)) {
      if (sameCode(pin, env('PIN_ADMIN'))) role = 'admin';
      else if (!wanted && sameCode(pin, env('PIN_CAISSE'))) role = 'caisse';
    }

    await admin('/rest/v1/pin_attempts', { method: 'POST', body: JSON.stringify({ ip, ok: Boolean(role), role }) });

    if (!role) {
      await new Promise((r) => setTimeout(r, 600)); // ralentit les essais en série
      const left = Math.max(0, MAX_FAILS_PER_IP - ipFails - 1);
      return res.status(401).json({ error: left ? `Code incorrect (${left} essai${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''})` : `Code incorrect. Accès bloqué ${WINDOW_MIN} minutes.` });
    }

    const email = role === 'admin' ? env('ADMIN_EMAIL') : env('CAISSE_EMAIL');
    const password = role === 'admin' ? env('ADMIN_PASSWORD') : env('CAISSE_PASSWORD');
    const r = await fetch(`${env('VITE_SUPABASE_URL')}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: env('VITE_SUPABASE_ANON_KEY'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const session = await r.json();
    if (!r.ok) return res.status(502).json({ error: 'Compte technique introuvable : vérifiez la configuration.' });
    return res.status(200).json({ role, access_token: session.access_token, refresh_token: session.refresh_token });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
