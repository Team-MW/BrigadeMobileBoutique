import React, { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { supabase } from './lib/supabase'
import { ShopProvider } from './context/ShopContext'
import Sidebar from './components/Sidebar'
import LockScreen from './components/LockScreen'
import Dashboard from './pages/Dashboard'
import Ventes from './pages/Ventes'
import Factures from './pages/Factures'
import Devis from './pages/Devis'
import ClientForm from './pages/ClientForm'
import Debug from './pages/Debug'
import Prestations from './pages/Prestations'
import Organisation from './pages/Organisation'
import Stock from './pages/Stock'
import StockEcran from './pages/StockEcran'
import DemandesMobile from './pages/DemandesMobile'
import DemandesFormulaire from './pages/DemandesFormulaire'
import Stagiaires from './pages/Stagiaires'
import Attestations from './pages/Attestations'
import QualiRepar from './pages/QualiRepar'
import Etiquettes from './pages/Etiquettes'
import AssistantPanel from './components/assistant/AssistantPanel'
import './index.css'

function useStaffSession() {
  const [state, setState] = useState({ ready: false, session: null })
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setState({ ready: true, session: data.session }))
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => setState({ ready: true, session }))
    return () => sub.subscription.unsubscribe()
  }, [])
  return state
}

// Espace du personnel : connexion par code vérifiée côté serveur (/api/pin-login),
// puis session Supabase. Sans session, aucune donnée n'est lisible (règles de la base).
function StaffApp() {
  const { ready, session } = useStaffSession()
  if (!ready) return <div className="min-h-screen bg-slate-950" />
  if (!session) return <LockScreen />

  return (
    <ShopProvider>
      <div className="flex min-h-screen bg-background pb-16 md:pb-0">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/ventes" element={<Ventes />} />
            <Route path="/demandes-mobile" element={<DemandesMobile />} />
            <Route path="/demandes-formulaire" element={<DemandesFormulaire />} />
            <Route path="/factures" element={<Factures />} />
            <Route path="/devis" element={<Devis />} />
            <Route path="/attestations" element={<Attestations />} />
            <Route path="/qualirepar" element={<QualiRepar />} />
            <Route path="/prestations" element={<Prestations />} />
            <Route path="/tarifs" element={<Navigate to="/prestations" replace />} />
            <Route path="/organisation" element={<Organisation />} />
            <Route path="/stock" element={<Stock />} />
            <Route path="/stock-ecran" element={<StockEcran />} />
            <Route path="/etiquettes" element={<Etiquettes />} />
            <Route path="/stagiaires" element={<Stagiaires />} />
            <Route path="/debug" element={<Debug />} />
          </Routes>
        </div>
        <AssistantPanel />
      </div>
    </ShopProvider>
  )
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Formulaire de dépôt client : public, sans code */}
        <Route path="/depot" element={
          <div className="flex min-h-screen bg-background pb-16 md:pb-0">
            <div className="flex-1 flex flex-col min-w-0"><ClientForm /></div>
          </div>
        } />
        <Route path="*" element={<StaffApp />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
