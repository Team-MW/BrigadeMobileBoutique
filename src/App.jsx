import React, { useState } from 'react'
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import { ShopProvider } from './context/ShopContext'
import Sidebar from './components/Sidebar'
import LockScreen from './components/LockScreen'
import Dashboard from './pages/Dashboard'
import Ventes from './pages/Ventes'
import Factures from './pages/Factures'
import ClientForm from './pages/ClientForm'
import Debug from './pages/Debug'
import GrilleTarifaire from './pages/GrilleTarifaire'
import Organisation from './pages/Organisation'
import Stock from './pages/Stock'
import StockEcran from './pages/StockEcran'
import DemandesMobile from './pages/DemandesMobile'
import DemandesFormulaire from './pages/DemandesFormulaire'
import Stagiaires from './pages/Stagiaires'
import Attestations from './pages/Attestations'
import './index.css'

function Layout({ children }) {
  const location = useLocation()
  const isClientMode = location.pathname === '/depot'
  const [unlocked, setUnlocked] = useState(() => {
    return sessionStorage.getItem('site_unlocked') === 'true'
  })

  // Client deposit form is fully open without code prompts
  if (isClientMode) {
    return (
      <div className="flex min-h-screen bg-background pb-16 md:pb-0">
        <div className="flex-1 flex flex-col min-w-0">
          {children}
        </div>
      </div>
    )
  }

  // Admin lock screen gate
  if (!unlocked) {
    return (
      <LockScreen onUnlock={() => {
        sessionStorage.setItem('site_unlocked', 'true')
        setUnlocked(true)
      }} />
    )
  }

  return (
    <div className="flex min-h-screen bg-background pb-16 md:pb-0">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        {children}
      </div>
    </div>
  )
}

function App() {
  return (
    <ShopProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/ventes" element={<Ventes />} />
            <Route path="/demandes-mobile" element={<DemandesMobile />} />
            <Route path="/demandes-formulaire" element={<DemandesFormulaire />} />
            <Route path="/factures" element={<Factures />} />
            <Route path="/attestations" element={<Attestations />} />
            <Route path="/depot" element={<ClientForm />} />
            <Route path="/tarifs" element={<GrilleTarifaire />} />
            <Route path="/organisation" element={<Organisation />} />
            <Route path="/stock" element={<Stock />} />
            <Route path="/stock-ecran" element={<StockEcran />} />
            <Route path="/stagiaires" element={<Stagiaires />} />
            <Route path="/debug" element={<Debug />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </ShopProvider>
  )
}

export default App
