// Assistant IA : appels à la fonction serveur /api/assistant (la clé API reste côté serveur).
import { supabase } from './supabase'

export const ASSISTANT_STORAGE_KEY = 'brigade-assistant-conversation'

// Ouvre le panneau de l'assistant depuis n'importe quelle page, avec une question déjà posée.
export const openAssistant = (prompt) => window.dispatchEvent(new CustomEvent('assistant:open', { detail: { prompt } }))

export async function assistantStatus() {
  try {
    const res = await fetch('/api/assistant')
    if (!res.ok) return { configured: false, reachable: false }
    return { ...(await res.json()), reachable: true }
  } catch {
    return { configured: false, reachable: false }
  }
}

// Envoie la conversation ; onEvent reçoit chaque étape ({type:'status'|'proposal'|'answer'|'error', …}).
export async function askAssistant({ messages, page, onEvent, signal }) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw Object.assign(new Error('Session expirée : reconnectez-vous.'), { code: 'auth' })
  const res = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ messages, page }),
    signal,
  })
  const type = res.headers.get('content-type') || ''
  if (!type.includes('ndjson')) {
    let body = {}
    try { body = await res.json() } catch { /* réponse vide */ }
    throw Object.assign(new Error(body.error || `Erreur ${res.status}`), { code: body.code })
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const flush = (line) => { if (line.trim()) onEvent(JSON.parse(line)) }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let i
    while ((i = buffer.indexOf('\n')) >= 0) {
      flush(buffer.slice(0, i))
      buffer = buffer.slice(i + 1)
    }
  }
  flush(buffer)
}
