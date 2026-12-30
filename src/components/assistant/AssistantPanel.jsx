// Assistant IA : bouton flottant sur toutes les pages du personnel + panneau de discussion.
// Les réponses viennent de /api/assistant (Claude) ; les devis proposés ne sont enregistrés
// qu'au clic sur « Créer le devis », avec la session du vendeur.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Sparkles, X, Send, Square, RotateCcw, Copy, Check, Loader2, FileSignature, ExternalLink, KeyRound, AlertTriangle } from 'lucide-react'
import RichText from './RichText'
import { askAssistant, assistantStatus, ASSISTANT_STORAGE_KEY } from '@/lib/assistant'
import { saveQuote, explainError, euro, todayIso, addDays, QUOTE_VALIDITY_DAYS } from '@/lib/documents'

const uid = () => Math.random().toString(36).slice(2, 10)

const SUGGESTIONS = [
  'Combien on a fait ce mois-ci ?',
  'Prix d’un écran pour iPhone 13 ?',
  'Top 10 des réparations en 2026',
  'Qu’est-ce qui reste à encaisser ?',
  'Quelles batteries iPhone sont en rupture ?',
  'Rédige un SMS : la réparation est prête',
]
const PAGE_SUGGESTION = {
  '/devis': 'Prépare un devis écran + batterie iPhone 12 pour M. Martin',
  '/factures': 'Quelles factures sont en retard de paiement ?',
  '/ventes': 'Compare novembre et octobre 2026',
  '/stock': 'Liste les pièces à recommander',
  '/stock-ecran': 'Quels écrans iPhone sont en stock ?',
  '/prestations': 'Quels modèles iPhone n’ont pas de prix batterie ?',
  '/': 'Quel est le meilleur jour de la semaine en 2026 ?',
}

function loadStored() {
  try {
    const list = JSON.parse(sessionStorage.getItem(ASSISTANT_STORAGE_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function StatusPill({ status }) {
  if (!status) return <span className="text-[11px] text-muted-foreground">…</span>
  if (status.configured) return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />Prêt</span>
  if (status.reachable) return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300"><span className="w-1.5 h-1.5 rounded-full bg-amber-400" />Clé à configurer</span>
  return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground"><span className="w-1.5 h-1.5 rounded-full bg-slate-500" />Hors ligne</span>
}

function CopyButton({ text }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}
      className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
      title="Copier la réponse"
    >
      {done ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {done ? 'Copié' : 'Copier'}
    </button>
  )
}

function DevisProposal({ proposal, onCreated, onOpen }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const created = proposal.created

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const row = await saveQuote({
        client_name: proposal.client_name,
        client_phone: proposal.client_phone,
        device: proposal.device,
        items: proposal.items,
        notes: proposal.notes,
        valid_until: addDays(todayIso(), QUOTE_VALIDITY_DAYS),
      })
      onCreated({ id: row.id, number: row.number })
    } catch (e) {
      setError(explainError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-2 rounded-xl border border-[hsl(var(--primary)/0.45)] bg-[hsl(var(--primary)/0.08)] p-3 text-sm">
      <div className="flex items-center gap-2 font-bold text-foreground mb-1.5">
        <FileSignature className="w-4 h-4 text-primary" /> Devis proposé
      </div>
      <div className="text-xs text-muted-foreground mb-2">
        {[proposal.client_name || 'Client non renseigné', proposal.client_phone, proposal.device].filter(Boolean).join(' · ')}
      </div>
      <ul className="space-y-1 mb-2">
        {proposal.items.map((l, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span className="min-w-0">{l.quantity > 1 ? `${l.quantity} × ` : ''}{l.description}</span>
            <span className="font-semibold whitespace-nowrap">{euro(l.price * l.quantity)}</span>
          </li>
        ))}
      </ul>
      {proposal.notes && <p className="text-xs text-muted-foreground mb-2">{proposal.notes}</p>}
      <div className="flex items-center justify-between border-t border-[hsl(var(--border))] pt-2">
        <span className="text-xs text-muted-foreground">Total TTC</span>
        <span className="font-extrabold text-foreground">{euro(proposal.total)}</span>
      </div>
      {created ? (
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-emerald-300 inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Devis {created.number || ''} créé</span>
          <button type="button" onClick={() => onOpen(created.id)} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
            Ouvrir <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={create}
          disabled={busy}
          className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-primary-foreground font-bold text-sm py-2 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSignature className="w-4 h-4" />} Créer le devis
        </button>
      )}
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
    </div>
  )
}

function NotConfigured() {
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">
      <p className="font-bold flex items-center gap-2 mb-1"><KeyRound className="w-4 h-4" /> Assistant pas encore activé</p>
      <p className="text-xs leading-relaxed text-amber-100/90">
        Il faut ajouter la clé API Anthropic : variable <code className="px-1 rounded bg-black/30">ANTHROPIC_API_KEY</code> dans les réglages Vercel du logiciel
        (puis redéployer), ou dans <code className="px-1 rounded bg-black/30">.env.testdb.local</code> pour l’essai en local (puis relancer).
      </p>
    </div>
  )
}

export default function AssistantPanel() {
  const location = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState(null)
  const [messages, setMessages] = useState(loadStored)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('')
  const abortRef = useRef(null)
  const listRef = useRef(null)
  const inputRef = useRef(null)
  const sendRef = useRef(null)

  useEffect(() => {
    try { sessionStorage.setItem(ASSISTANT_STORAGE_KEY, JSON.stringify(messages.slice(-40))) } catch { /* stockage plein */ }
  }, [messages])

  // État de la clé vérifié à chaque ouverture (l'administrateur peut l'avoir ajoutée entre-temps).
  useEffect(() => {
    if (!open) return
    let alive = true
    assistantStatus().then((s) => { if (alive) setStatus(s) })
    const t = setTimeout(() => inputRef.current?.focus(), 80)
    return () => { alive = false; clearTimeout(t) }
  }, [open])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, step, open])

  useEffect(() => {
    const onOpen = (e) => {
      setOpen(true)
      if (e.detail?.prompt) setTimeout(() => sendRef.current?.(e.detail.prompt), 0)
    }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('assistant:open', onOpen)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('assistant:open', onOpen); window.removeEventListener('keydown', onKey) }
  }, [])

  const send = useCallback(async (raw) => {
    const text = String(raw || '').trim()
    if (!text || busy) return
    const history = [...messages, { id: uid(), role: 'user', text }]
    setMessages(history)
    setInput('')
    setBusy(true)
    setStep('Réflexion…')
    const controller = new AbortController()
    abortRef.current = controller
    const proposals = []
    const push = (m) => setMessages((prev) => [...prev, { id: uid(), role: 'assistant', ...m }])
    try {
      await askAssistant({
        messages: history.filter((m) => m.text && !m.error).map((m) => ({ role: m.role, content: m.text })),
        page: location.pathname,
        signal: controller.signal,
        onEvent: (ev) => {
          if (ev.type === 'status') setStep(ev.text)
          else if (ev.type === 'proposal') proposals.push(ev.proposal)
          else if (ev.type === 'answer') push({ text: ev.text, proposals: proposals.splice(0) })
          else if (ev.type === 'error') push({ error: ev.error, code: ev.code })
        },
      })
    } catch (e) {
      if (e.name === 'AbortError') push({ error: 'Question arrêtée.', code: 'aborted' })
      else {
        push({ error: e.message || String(e), code: e.code })
        if (e.code === 'no_key') setStatus({ configured: false, reachable: true })
      }
    } finally {
      abortRef.current = null
      setBusy(false)
      setStep('')
    }
  }, [busy, messages, location.pathname])

  useEffect(() => { sendRef.current = send }, [send])

  const reset = () => {
    abortRef.current?.abort()
    setMessages([])
    setInput('')
  }

  const markCreated = (messageId, proposalId, created) => setMessages((prev) => prev.map((m) => (
    m.id === messageId ? { ...m, proposals: m.proposals.map((p) => (p.id === proposalId ? { ...p, created } : p)) } : m
  )))

  const openQuote = (id) => {
    setOpen(false)
    navigate(`/devis?open=${id}`)
  }

  const pageHint = PAGE_SUGGESTION[location.pathname]
  const suggestions = pageHint ? [pageHint, ...SUGGESTIONS.slice(0, 5)] : SUGGESTIONS
  const blocked = status && !status.configured

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed z-40 right-4 bottom-20 md:right-6 md:bottom-6 inline-flex items-center gap-2 rounded-full pl-3.5 pr-4 py-3 font-bold text-sm text-white shadow-xl shadow-black/40 bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600 hover:brightness-110 transition-all"
          title="Assistant IA"
        >
          <Sparkles className="w-5 h-5" />
          <span className="hidden sm:inline">Assistant</span>
        </button>
      )}

      {open && (
        <aside className="fixed z-50 inset-0 md:inset-y-0 md:left-auto md:right-0 md:w-[440px] flex flex-col bg-card border-l border-border shadow-2xl shadow-black/50 animate-fade-in" aria-label="Assistant IA">
          <header className="flex items-center gap-3 px-4 py-3 border-b border-border">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-extrabold text-foreground leading-tight">Assistant IA</p>
              <StatusPill status={status} />
            </div>
            {messages.length > 0 && (
              <button type="button" onClick={reset} className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--accent))]" title="Nouvelle conversation">
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)} className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--accent))]" title="Fermer (Échap)">
              <X className="w-5 h-5" />
            </button>
          </header>

          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {blocked && <NotConfigured />}
            {!messages.length && (
              <div className="space-y-3">
                <div className="text-sm text-muted-foreground leading-relaxed">
                  <p className="text-foreground font-semibold mb-1">Bonjour 👋</p>
                  Prix de la grille, chiffre d’affaires, historique d’un client, factures à encaisser, stock, devis à préparer, messages aux clients :
                  posez votre question comme à un collègue.
                </div>
                <div className="flex flex-col gap-2">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy || blocked}
                      onClick={() => send(s)}
                      className="text-left text-sm rounded-xl border border-border px-3 py-2.5 text-foreground hover:bg-[hsl(var(--accent))] disabled:opacity-50 transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              m.role === 'user' ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary text-primary-foreground px-3.5 py-2 text-sm whitespace-pre-wrap break-words">{m.text}</div>
                </div>
              ) : (
                <div key={m.id} className="flex flex-col items-start">
                  {m.error ? (
                    <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-sm text-red-200 flex gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{m.error}</span>
                    </div>
                  ) : (
                    <div className="max-w-[92%] w-full rounded-2xl rounded-bl-md bg-background border border-border px-3.5 py-2.5 text-foreground">
                      <RichText text={m.text} />
                      {(m.proposals || []).map((p) => (
                        <DevisProposal key={p.id} proposal={p} onCreated={(created) => markCreated(m.id, p.id, created)} onOpen={openQuote} />
                      ))}
                      <div className="mt-1.5 flex justify-end"><CopyButton text={m.text} /></div>
                    </div>
                  )}
                </div>
              )
            ))}

            {busy && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin text-primary" /> {step || 'Réflexion…'}
              </div>
            )}
          </div>

          <footer className="border-t border-border p-3">
            <form
              onSubmit={(e) => { e.preventDefault(); send(input) }}
              className="flex items-end gap-2"
            >
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
                rows={Math.min(5, Math.max(1, input.split('\n').length))}
                placeholder={blocked ? 'Clé API à configurer…' : 'Votre question…'}
                disabled={blocked}
                className="flex-1 resize-none rounded-xl bg-background border border-border px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-[hsl(var(--primary))] disabled:opacity-60"
              />
              {busy ? (
                <button type="button" onClick={() => abortRef.current?.abort()} className="p-3 rounded-xl border border-border text-foreground hover:bg-[hsl(var(--accent))]" title="Arrêter">
                  <Square className="w-4 h-4" />
                </button>
              ) : (
                <button type="submit" disabled={!input.trim() || blocked} className="p-3 rounded-xl bg-primary text-primary-foreground disabled:opacity-40" title="Envoyer (Entrée)">
                  <Send className="w-4 h-4" />
                </button>
              )}
            </form>
            <p className="mt-1.5 text-[10px] text-muted-foreground text-center">L’assistant peut se tromper : vérifiez les montants importants. Il ne modifie rien sans votre clic.</p>
          </footer>
        </aside>
      )}
    </>
  )
}
