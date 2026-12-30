import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Smartphone, CheckCircle, ArrowRight, User, Phone, CreditCard, Euro } from 'lucide-react'
import PatternLock from '@/components/PatternLock'
import { cn } from '@/lib/utils'

const PANNES = [
  'Écran cassé',
  'Batterie HS',
  'Ne charge plus',
  'Caméra Arrière',
  'Caméra Avant',
  'Son / Micro',
  'Boutons',
  'Oxydation (Eau)',
  'Autre / Diagnostic',
]

const MODELS = [
  'IP17PM', 'IP17P', 'IP17',
  'IP16PM', 'IP16P', 'IP16+', 'IP16',
  'IP15PM', 'IP15P', 'IP15+', 'IP15',
  'IP14PM', 'IP14P', 'IP14+', 'IP14',
  'IP13PM', 'IP13P', 'IP13 mini', 'IP13',
  'IP12PM', 'IP12P', 'IP12 mini', 'IP12',
  'IP11PM', 'IP11P', 'IP11',
  'IPXR', 'IPXS Max', 'IPXS', 'IPX',
  'IP8+', 'IP8', 'IP7+', 'IP7',
  'IP6S', 'IP6', 'AirPods Pro', 'AirPods', 'iPad Air', 'iPad Pro'
]

const EMPTY_FORM = {
  client: '',
  clientPhone: '',
  phone: '',
  service: '',
  secondaryService: '',
  email: '',
  paymentPreference: 'Espèces',
  price: '',
  acompte: '',
  notes: '',
  imei: '',
  unlockCode: '',
}

const PAYMENTS = [
  'Espèces',
  'Carte Bancaire',
  'Virement',
]

export default function ClientForm() {
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [countdown, setCountdown] = useState(10)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [acceptedMarketing, setAcceptedMarketing] = useState(false)
  const [savedRef, setSavedRef] = useState(null)
  const [unlockType, setUnlockType] = useState('code') // 'code' | 'schema'
  
  
  const [form, setForm] = useState(EMPTY_FORM)

  const [errors, setErrors] = useState({})

  // Met à jour un champ et efface son message d'erreur dès que le client corrige
  const update = (field, value) => {
    setForm(prev => ({ ...prev, [field]: value }))
    if (errors[field]) setErrors(prev => ({ ...prev, [field]: undefined }))
  }

  const validate = () => {
    const e = {}
    const phoneDigits = form.clientPhone.replace(/\D/g, '')
    if (!form.client.trim()) e.client = 'Votre nom est requis'
    if (!form.clientPhone.trim()) e.clientPhone = 'Votre numéro est requis'
    else if (phoneDigits.length < 10 || phoneDigits.length > 13) e.clientPhone = 'Numéro invalide (ex : 06 12 34 56 78)'
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Adresse email invalide'
    if (!form.phone.trim()) e.phone = 'Le modèle est requis'
    if (!form.service) e.service = 'Choisissez le type de panne'
    else if (form.service === 'Autre / Diagnostic' && !form.secondaryService.trim()) e.secondaryService = 'Décrivez le problème en quelques mots'
    if (!acceptedTerms) e.acceptedTerms = 'Veuillez accepter les conditions de réparation'
    return e
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (loading) return
    const errors = validate()
    if (Object.keys(errors).length > 0) {
      setErrors(errors)
      // Amène le client directement au premier champ à corriger
      const first = ['client', 'clientPhone', 'email', 'phone', 'service', 'secondaryService', 'acceptedTerms'].find(k => errors[k])
      const el = document.getElementById(first === 'service' ? 'pannes' : first === 'acceptedTerms' ? 'terms' : first)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (el && el.tagName !== 'DIV') setTimeout(() => el.focus({ preventScroll: true }), 300)
      return
    }

    setLoading(true)

    const finalService = form.service === 'Autre / Diagnostic' ? form.secondaryService : form.service
    
    // Page publique : la demande passe par la fonction submit_depot de la base,
    // qui ne peut qu'ajouter un dépôt (aucune lecture des autres données).
    const { data: result, error } = await supabase.rpc('submit_depot', {
      p: {
        client: form.client.trim(),
        clientphone: form.clientPhone.trim(),
        email: form.email.trim(),
        phone: form.phone,
        service: finalService || 'Diagnostic à faire',
        price: parseFloat(form.price) || 0,
        acompte: parseFloat(form.acompte) || 0,
        paymentmethod: form.paymentPreference,
        imei: form.imei,
        unlock_code: form.unlockCode,
        notes: [
          form.notes,
          `Dépôt via formulaire client — SMS promotionnels : ${acceptedMarketing ? 'oui' : 'non'}`,
        ].filter(Boolean).join('\n'),
      },
    })
    if (error) console.error('submit_depot', error)

    setLoading(false)
    if (result) {
      setSavedRef(result.id ? String(result.id).split('-')[0].toUpperCase() : null)
      window.scrollTo({ top: 0 })
      setCountdown(10)
      setSubmitted(true)
    } else {
      alert("Erreur lors de l'enregistrement. Veuillez réessayer ou contacter le magasin.")
    }
  }

  const reset = () => {
    setForm(EMPTY_FORM)
    setErrors({})
    setAcceptedTerms(false)
    setAcceptedMarketing(false)
    setSavedRef(null)
    setSubmitted(false)
    setUnlockType('code')
  }

  useEffect(() => {
    let timer;
    let interval;
    if (submitted) {
      interval = setInterval(() => {
        setCountdown(prev => (prev > 0 ? prev - 1 : 0));
      }, 1000);
      timer = setTimeout(() => {
        reset();
      }, 10000);
    }
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [submitted]);

  if (submitted) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-8 animate-fade-in">
          <div className="w-24 h-24 bg-green-50 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle className="w-12 h-12 text-green-500" />
          </div>
          <div className="space-y-3">
            <h2 className="text-3xl font-extrabold text-gray-900 tracking-tight">Merci !</h2>
            <p className="text-lg text-gray-500">Votre demande a été enregistrée. Un technicien va s'occuper de vous.</p>
          </div>
          {savedRef && (
            <div className="rounded-3xl border border-gray-100 bg-gray-50 p-5 space-y-1">
              <p className="text-xs font-bold uppercase tracking-widest text-gray-400">Votre numéro de dépôt</p>
              <p className="text-3xl font-black font-mono tracking-wider text-gray-900">#{savedRef}</p>
              <p className="text-xs text-gray-500">Donnez ce numéro au comptoir pour suivre votre réparation.</p>
            </div>
          )}
          <Button 
            onClick={reset} 
            size="lg" 
            className="w-full h-16 rounded-3xl text-xl font-extrabold bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white shadow-xl shadow-green-200 border-none transition-all active:scale-[0.98] animate-pulse-slow"
          >
            Retour au formulaire ({countdown}s)
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#F9FAFB] flex flex-col items-center">
      
      {/* Header */}
      <div className="w-full bg-white border-b border-gray-100 py-6 px-4 flex flex-col items-center sticky top-0 z-10 shadow-sm">
        <img src="/logo.png" alt="Logo" className="h-12 object-contain mb-2" />
        <h1 className="text-xl font-bold text-gray-900 uppercase tracking-wider">Interface Client</h1>
      </div>

      <div className="w-full max-w-xl p-4 sm:p-8 space-y-8 animate-fade-in">
        
        <div className="space-y-2 text-center sm:text-left">
          <h2 className="text-2xl font-black text-gray-900">Demande de Réparation</h2>
          <p className="text-gray-500 font-medium">Remplissez ce formulaire pour déposer votre téléphone.</p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-8 pb-12">
          
          {/* Section 1: Vous */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-blue-600 uppercase tracking-widest pl-1">
              <User className="w-4 h-4" /> Vos Coordonnées
            </div>
            <Card className="border-0 shadow-sm rounded-3xl overflow-hidden bg-white">
              <CardContent className="p-6 space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="client" className="text-sm font-bold text-gray-700">Nom & Prénom</Label>
                  <Input
                    id="client"
                    placeholder="Jean Dupont"
                    value={form.client}
                    onChange={e => update('client', e.target.value)}
                    className={`h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500 ${errors.client ? 'border-red-500' : ''}`}
                  />
                  {errors.client ? <p className="text-xs text-red-500 font-bold">{errors.client}</p> : <p className="text-[10px] text-gray-400">Indiquez votre nom complet pour vous identifier.</p>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="clientPhone" className="text-sm font-bold text-gray-700">Numéro de téléphone</Label>
                  <Input
                    id="clientPhone"
                    type="tel"
                    placeholder="06 00 00 00 00"
                    value={form.clientPhone}
                    onChange={e => update('clientPhone', e.target.value)}
                    className={`h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500 ${errors.clientPhone ? 'border-red-500' : ''}`}
                  />
                  {errors.clientPhone ? <p className="text-xs text-red-500 font-bold">{errors.clientPhone}</p> : <p className="text-[10px] text-gray-400">Important : nous vous appellerons sur ce numéro.</p>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email" className="text-sm font-bold text-gray-700">Adresse Email (Optionnel)</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="exemple@mail.com"
                    value={form.email}
                    onChange={e => update('email', e.target.value)}
                    className={`h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500 ${errors.email ? 'border-red-500' : ''}`}
                  />
                  {errors.email ? <p className="text-xs text-red-500 font-bold">{errors.email}</p> : <p className="text-[10px] text-gray-400">Pour recevoir votre facture par mail.</p>}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Section 2: Téléphone */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-blue-600 uppercase tracking-widest pl-1">
              <Smartphone className="w-4 h-4" /> Votre Appareil
            </div>
            <Card className="border-0 shadow-sm rounded-3xl overflow-hidden bg-white">
              <CardContent className="p-6 space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="phone" className="text-sm font-bold text-gray-700">Modèle du téléphone / tablette</Label>
                  <Input
                    id="phone"
                    placeholder="Ex: iPhone 13 Pro, Samsung S22..."
                    list="phone-models"
                    value={form.phone}
                    onChange={e => update('phone', e.target.value)}
                    className={`h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500 ${errors.phone ? 'border-red-500' : ''}`}
                  />
                  <datalist id="phone-models">
                    {MODELS.map(m => <option key={m} value={m} />)}
                  </datalist>
                  {errors.phone ? <p className="text-xs text-red-500 font-bold">{errors.phone}</p> : <p className="text-[10px] text-gray-400">Si vous ne savez pas, écrivez "Inconnu".</p>}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="imei" className="text-sm font-bold text-gray-700">N° IMEI (Optionnel)</Label>
                    <Input
                      id="imei"
                      placeholder="Tapez *#06#"
                      value={form.imei}
                      onChange={e => update('imei', e.target.value)}
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-bold text-gray-700">Type de code</Label>
                    <div className="flex bg-gray-50 rounded-2xl p-1 border border-gray-100 h-14 items-center">
                      <button
                        type="button"
                        onClick={() => {
                          setUnlockType('code');
                          setForm(prev => ({ ...prev, unlockCode: '' }));
                        }}
                        className={cn(
                          "flex-1 h-full rounded-xl text-xs font-bold transition-all",
                          unlockType === 'code' ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-900"
                        )}
                      >
                        Code
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUnlockType('schema');
                          setForm(prev => ({ ...prev, unlockCode: '' }));
                        }}
                        className={cn(
                          "flex-1 h-full rounded-xl text-xs font-bold transition-all",
                          unlockType === 'schema' ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-900"
                        )}
                      >
                        Schéma
                      </button>
                    </div>
                  </div>
                </div>

                {unlockType === 'code' ? (
                  <div className="space-y-2 animate-fade-in">
                    <Label htmlFor="unlockCode" className="text-sm font-bold text-gray-700">Code Déverrouillage</Label>
                    <Input
                      id="unlockCode"
                      autoComplete="off"
                      placeholder="Ex : 1234"
                      value={form.unlockCode}
                      onChange={e => update('unlockCode', e.target.value)}
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500"
                    />
                  </div>
                ) : (
                  <div className="space-y-2 p-4 bg-gray-50 rounded-3xl border border-gray-100 flex flex-col items-center animate-fade-in w-full">
                    <Label className="text-sm font-bold text-gray-700 mb-1 self-start">Dessinez votre schéma</Label>
                    <PatternLock
                      value={form.unlockCode}
                      onChange={val => update('unlockCode', val)}
                      mode="edit"
                    />
                  </div>
                )}
                <div className="space-y-4">
                  <Label className="text-sm font-bold text-gray-700">Type de panne</Label>
                  <p className="text-[10px] text-gray-400 mb-2">Sélectionnez le problème principal :</p>
                  <div id="pannes" className="grid grid-cols-2 gap-2">
                    {PANNES.map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => update('service', p)}
                        className={`py-4 px-3 rounded-2xl border text-sm font-bold transition-all ${
                          form.service === p 
                            ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200' 
                            : 'bg-white border-gray-100 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                  {form.service === 'Autre / Diagnostic' && (
                    <div className="mt-4 animate-fade-in">
                      <Label htmlFor="secondaryService" className="text-sm font-bold text-gray-700">Détaillez le problème *</Label>
                      <textarea
                        id="secondaryService"
                        placeholder="Décrivez précisément la panne..."
                        value={form.secondaryService}
                        onChange={e => update('secondaryService', e.target.value)}
                        className={`w-full mt-2 p-4 rounded-2xl bg-gray-50 border text-gray-900 focus:ring-blue-500 min-h-[100px] resize-none ${errors.secondaryService ? 'border-red-500' : 'border-gray-100'}`}
                      />
                      {errors.secondaryService && <p className="text-xs text-red-500 font-bold mt-1">{errors.secondaryService}</p>}
                    </div>
                  )}
                  {errors.service && <p className="text-xs text-red-500 font-bold text-center mt-2">{errors.service}</p>}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Section 3: Paiement */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-blue-600 uppercase tracking-widest pl-1">
              <CreditCard className="w-4 h-4" /> Paiement souhaité
            </div>
            <div className="flex gap-2">
              {PAYMENTS.map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => update('paymentPreference', p)}
                  className={`flex-1 py-4 px-2 rounded-2xl border text-xs font-bold transition-all ${
                    form.paymentPreference === p 
                      ? 'bg-gray-900 border-gray-900 text-white shadow-xl shadow-gray-200' 
                      : 'bg-white border-gray-100 text-gray-500 hover:bg-gray-50'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

            <details className="group">
            <summary className="flex items-center gap-2 text-xs font-bold text-gray-400 uppercase tracking-widest pl-1 cursor-pointer select-none list-none">
              <Euro className="w-4 h-4" /> Réservé au magasin (tarif & acompte)
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
            </summary>
            <Card className="border-0 shadow-sm rounded-3xl overflow-hidden bg-white mt-4">
              <CardContent className="p-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="price" className="text-sm font-bold text-gray-700">Prix Réparation (€)</Label>
                    <Input
                      id="price"
                      type="number"
                      placeholder="0.00"
                      value={form.price}
                      onChange={e => update('price', e.target.value)}
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="acompte" className="text-sm font-bold text-gray-700">Acompte versé (€)</Label>
                    <Input
                      id="acompte"
                      type="number"
                      placeholder="0.00"
                      value={form.acompte}
                      onChange={e => update('acompte', e.target.value)}
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 text-lg text-gray-900 focus:ring-blue-500"
                    />
                  </div>
                </div>
                {((parseFloat(form.price) || 0) > 0) && (
                  <div className="mt-4 p-4 rounded-2xl bg-blue-50 border border-blue-100 flex justify-between items-center">
                    <span className="text-sm font-bold text-blue-800">Reste à payer :</span>
                    <span className="text-xl font-black text-blue-900">
                      {Math.max(0, (parseFloat(form.price) || 0) - (parseFloat(form.acompte) || 0)).toFixed(2)} €
                    </span>
                  </div>
                )}
                <p className="text-[10px] text-gray-400 font-medium mt-3">Indiquez le montant total et l'acompte si déjà réglé.</p>
              </CardContent>
            </Card>
            </details>

          <div className="pt-4 space-y-6">
            <div className={`p-6 rounded-3xl border-2 transition-all ${acceptedTerms ? 'bg-blue-50 border-blue-200' : 'bg-white border-gray-100 shadow-sm'}`}>
              <div className="flex items-start gap-4">
                <div className="pt-1">
                  <input
                    id="terms"
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={e => { setAcceptedTerms(e.target.checked); setErrors(prev => ({ ...prev, acceptedTerms: undefined })) }}
                    className="w-6 h-6 rounded-lg text-blue-600 focus:ring-blue-500 border-gray-300 cursor-pointer"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="terms" className="text-sm font-bold text-gray-900 cursor-pointer">
                    J'accepte les conditions de réparation *
                  </Label>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    J'accepte les conditions de réparation de Brigade Mobile et que mon numéro soit utilisé pour le suivi de ma réparation.
                    <span className="block mt-1 font-medium text-blue-600">
                      Mes données personnelles sont protégées et ne seront jamais vendues à des tiers.
                    </span>
                  </p>
                  {errors.acceptedTerms && <p className="text-xs text-red-500 font-bold animate-bounce mt-2">{errors.acceptedTerms}</p>}
                </div>
              </div>
            </div>

 <label htmlFor="marketing" className="flex items-start gap-4 px-6 cursor-pointer">
              <input
                id="marketing"
                type="checkbox"
                checked={acceptedMarketing}
                onChange={e => setAcceptedMarketing(e.target.checked)}
                className="w-5 h-5 mt-0.5 rounded-lg text-blue-600 border-gray-300 cursor-pointer"
              />
              <span className="text-[12px] text-gray-500 leading-relaxed">
                <span className="font-bold text-gray-700">Optionnel :</span> je souhaite recevoir occasionnellement des offres promotionnelles par SMS.
              </span>
            </label>

            <Button 
              type="submit" 
              className={`w-full h-18 py-5 rounded-3xl text-xl font-black transition-all active:scale-[0.97] ${
                acceptedTerms 
                  ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xl shadow-blue-200' 
                  : 'bg-blue-600/60 text-white'
              }`}
              disabled={loading}
            >
              {loading ? 'Traitement en cours...' : 'Déposer mon appareil'}
            </Button>
            
            <p className="text-center text-[10px] text-gray-400 uppercase font-bold tracking-widest px-8">
              Service de maintenance certifié par Brigade Mobile
            </p>
          </div>

        </form>
      </div>
    </div>
  )
}
