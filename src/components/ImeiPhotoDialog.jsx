// Photo de l'IMEI ou du n° de série d'une fiche (justificatif d'un dossier QualiRépar) : voir, prendre, remplacer.
// Stockage privé : l'image s'affiche par un lien signé valable une heure.
import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Camera, Loader2, Trash2, AlertTriangle, ExternalLink } from 'lucide-react'
import { attachImeiPhoto, removeImeiPhoto, imeiPhotoUrl, saleRef } from '@/lib/qualirepar'

export default function ImeiPhotoDialog({ sale, onClose, onChanged }) {
  const [path, setPath] = useState(sale.imei_photo_path || null)
  const [url, setUrl] = useState(null)
  const [busy, setBusy] = useState(path ? 'load' : '')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    if (!path) return undefined
    let alive = true
    imeiPhotoUrl(path)
      .then((u) => { if (alive) { setUrl(u); setBusy('') } })
      .catch((e) => { if (alive) { setError(`Photo illisible : ${e.message}`); setBusy('') } })
    return () => { alive = false }
  }, [path])

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError('')
    setBusy('upload')
    try {
      const newPath = await attachImeiPhoto({ ...sale, imei_photo_path: path }, file)
      setUrl(null)
      setPath(newPath)
      setBusy('load')
      onChanged?.(newPath)
    } catch (err) {
      setError(err.message)
      setBusy('')
    }
  }

  const remove = async () => {
    setBusy('delete')
    setError('')
    try {
      await removeImeiPhoto({ ...sale, imei_photo_path: path })
      setPath(null)
      setUrl(null)
      setConfirmDelete(false)
      onChanged?.(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Dialog open onOpenChange={() => !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-primary" /> Photo de l’IMEI
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            {saleRef(sale)} · {sale.client} · {sale.phone}{sale.imei ? ` · IMEI ${sale.imei}` : ''}
          </p>
        </DialogHeader>

        <div className="rounded-xl border border-border bg-secondary/40 min-h-[220px] flex items-center justify-center overflow-hidden">
          {busy === 'load' || busy === 'upload' ? (
            <span className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> {busy === 'upload' ? 'Envoi de la photo…' : 'Chargement…'}</span>
          ) : url ? (
            <a href={url} target="_blank" rel="noreferrer" title="Ouvrir en grand" className="block relative group">
              <img src={url} alt={`IMEI de la fiche ${saleRef(sale)}`} className="max-h-[50vh] w-auto object-contain" />
              <ExternalLink className="absolute top-2 right-2 w-4 h-4 text-white opacity-0 group-hover:opacity-100 drop-shadow" />
            </a>
          ) : (
            <div className="text-center p-6 space-y-2">
              <Camera className="w-10 h-10 mx-auto text-red-400" />
              <p className="text-sm font-semibold">Aucune photo</p>
              <p className="text-xs text-muted-foreground max-w-[260px]">
                Photographiez l’IMEI (écran *#06#, tiroir SIM ou étiquette) : c’est le justificatif du dossier QualiRépar.
              </p>
            </div>
          )}
        </div>

        {error && <p className="mt-3 text-sm text-red-400 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</p>}

        <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
        <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          {path && !confirmDelete && (
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(true)} disabled={Boolean(busy)} className="gap-2 sm:mr-auto text-red-400">
              <Trash2 className="w-4 h-4" /> Supprimer
            </Button>
          )}
          {confirmDelete && (
            <Button type="button" onClick={remove} disabled={Boolean(busy)} className="gap-2 sm:mr-auto bg-red-600 hover:bg-red-700 text-white">
              {busy === 'delete' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Confirmer la suppression
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose} disabled={Boolean(busy)}>Fermer</Button>
          <Button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="gap-2">
            <Camera className="w-4 h-4" /> {path ? 'Remplacer' : 'Prendre la photo'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
