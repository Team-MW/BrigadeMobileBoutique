import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import { cn } from './utils'

// Messages éphémères en bas de l'écran.
export function useToast() {
  const [toast, setToast] = useState(null)
  const timer = useRef(null)
  const show = useCallback((message, tone = 'ok') => {
    clearTimeout(timer.current)
    setToast({ message, tone, id: Date.now() })
    timer.current = setTimeout(() => setToast(null), tone === 'error' ? 6000 : 3500)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  const node = toast && (
    <div key={toast.id} className="fixed z-[80] bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 max-w-[92vw] animate-fade-in">
      <div className={cn('flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold shadow-2xl border',
        toast.tone === 'error' ? 'bg-red-950 text-red-100 border-red-800' : 'bg-emerald-950 text-emerald-100 border-emerald-800')}>
        {toast.tone === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
        <span>{toast.message}</span>
      </div>
    </div>
  )
  return { show, node }
}
