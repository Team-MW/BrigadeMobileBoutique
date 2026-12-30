import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export function useMediaQuery(query) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

// Rôle de la session : 'admin' ou 'caisse' (app_metadata.role, posé côté serveur).
export function useRole() {
  const [role, setRole] = useState(null)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setRole(data.session?.user?.app_metadata?.role ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setRole(s?.user?.app_metadata?.role ?? null))
    return () => sub.subscription.unsubscribe()
  }, [])
  return role
}

export const useIsAdmin = () => useRole() === 'admin'
