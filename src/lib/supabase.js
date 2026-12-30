import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('CRITICAL: Supabase keys are missing! Check your environment variables.')
}

// Session gardée le temps de l'onglet (comme l'ancien écran de code) : fermer l'onglet reverrouille.
export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', {
  auth: { storage: typeof window !== 'undefined' ? window.sessionStorage : undefined, persistSession: true, autoRefreshToken: true },
})

// L'API renvoie au plus 1000 lignes par requête : lecture par pages de 1000.
// build() doit renvoyer une requête neuve et triée (ex. () => supabase.from('sales').select('*').order('id')).
export async function fetchAll(build, pageSize = 1000) {
  const out = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1)
    if (error) throw error
    out.push(...data)
    if (data.length < pageSize) return out
  }
}
