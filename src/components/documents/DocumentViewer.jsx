// Aperçu PDF en direct + actions (télécharger, imprimer, partager).
import { useState } from 'react'
import { Download, Printer, Share2, Loader2 } from 'lucide-react'
import { usePdfUrl, downloadDocument, shareDocument } from '@/lib/documentActions'
import { Btn } from './ui'

export function PdfFrame({ doc, iframeRef, className }) {
  const { url, rendering, error } = usePdfUrl(doc)
  return (
    <div className={`relative rounded-2xl overflow-hidden border border-border bg-slate-200 shadow-xl ${className || ''}`} style={{ aspectRatio: '210 / 297' }}>
      {url && <iframe ref={iframeRef} src={`${url}#toolbar=0&navpanes=0&view=FitH`} title="Aperçu du document" className="w-full h-full bg-white" />}
      {(rendering || !url) && !error && (
        <div className="absolute top-3 right-3 bg-black/60 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin" /> {url ? 'Mise à jour…' : 'Préparation…'}
        </div>
      )}
      {error && <div className="absolute inset-0 flex items-center justify-center p-6 text-sm text-red-700 text-center">Aperçu impossible : {error}</div>}
    </div>
  )
}

export function DocActions({ doc, iframeRef, disabled, children }) {
  const [busy, setBusy] = useState('')
  const canShare = typeof navigator !== 'undefined' && Boolean(navigator.canShare)
  const run = (key, fn) => async () => {
    setBusy(key)
    try { await fn() } finally { setBusy('') }
  }
  const print = () => {
    try {
      iframeRef?.current?.contentWindow?.focus()
      iframeRef?.current?.contentWindow?.print()
    } catch {
      downloadDocument(doc)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Btn variant="primary" icon={Download} busy={busy === 'dl'} disabled={disabled} onClick={run('dl', () => downloadDocument(doc))}>Télécharger</Btn>
      <Btn icon={Printer} disabled={disabled} onClick={print}>Imprimer</Btn>
      {canShare && <Btn icon={Share2} busy={busy === 'share'} disabled={disabled} onClick={run('share', () => shareDocument(doc))}>Envoyer</Btn>}
      {children}
    </div>
  )
}
