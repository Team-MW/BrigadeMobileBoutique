// Génération, téléchargement et partage des PDF de documents (hors composants, pour le rafraîchissement à chaud).
import { useEffect, useState } from 'react'
import { buildDocumentPdf, documentFileName } from './documentPdf'

// PDF régénéré à chaque changement (avec un léger délai pendant la saisie).
export function usePdfUrl(doc, delay = 250) {
  const [state, setState] = useState({ url: null, rendering: false, error: '' })
  useEffect(() => {
    if (!doc) return undefined
    let cancelled = false
    let url = null
    const t = setTimeout(async () => {
      setState((s) => ({ ...s, rendering: true }))
      try {
        const pdf = await buildDocumentPdf(doc)
        if (cancelled) return
        url = URL.createObjectURL(pdf.output('blob'))
        setState({ url, rendering: false, error: '' })
      } catch (err) {
        console.error('PDF :', err)
        if (!cancelled) setState((s) => ({ ...s, rendering: false, error: err.message || 'Erreur PDF' }))
      }
    }, delay)
    return () => {
      cancelled = true
      clearTimeout(t)
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1500)
    }
  }, [doc, delay])
  return state
}

export async function downloadDocument(doc) {
  const pdf = await buildDocumentPdf(doc)
  pdf.save(documentFileName(doc))
}

export async function shareDocument(doc) {
  const pdf = await buildDocumentPdf(doc)
  const file = new File([pdf.output('blob')], documentFileName(doc), { type: 'application/pdf' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name.replace(/_/g, ' ').replace(/\.pdf$/, '') })
      return true
    } catch (e) {
      if (e?.name === 'AbortError') return true
    }
  }
  pdf.save(file.name)
  return false
}
