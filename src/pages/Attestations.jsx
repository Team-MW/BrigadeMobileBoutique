import { useEffect, useMemo, useRef, useState } from 'react'
import { useShop } from '@/context/ShopContext'
import Header from '@/components/Header'
import SignaturePad from '@/components/SignaturePad'
import { COMPANY } from '@/lib/company'
import { buildAttestationPdf, attestationFileName, makeReference } from '@/lib/attestationPdf'
import { FileX, Download, Printer, RotateCcw, Search, User, Smartphone, PenLine, Loader2, ClipboardList } from 'lucide-react'

const today = () => new Date().toISOString().split('T')[0]

const emptyForm = () => ({
  clientName: '',
  clientAddress: '',
  clientPhone: '',
  deviceModel: '',
  imei: '',
  serial: '',
  depositDate: '',
  diagnosis: '',
  representative: COMPANY.representative,
  city: COMPANY.city,
  date: today(),
  reference: makeReference(today()),
  signature: null,
})

const inputCls = 'w-full bg-background border border-input rounded-xl px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all'

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-muted-foreground mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground/70 mt-1">{hint}</span>}
    </label>
  )
}

function Section({ icon, title, children }) {
  const Icon = icon
  return (
    <div className="bg-card border border-border/50 rounded-2xl shadow-sm p-5 space-y-4">
      <h2 className="text-sm font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
        <Icon className="w-4 h-4 text-primary" /> {title}
      </h2>
      {children}
    </div>
  )
}

export default function Attestations() {
  const { sales } = useShop()
  const [form, setForm] = useState(emptyForm)
  const [pdfUrl, setPdfUrl] = useState(null)
  const [rendering, setRendering] = useState(false)
  const [saleQuery, setSaleQuery] = useState('')
  const iframeRef = useRef(null)

  const set = (field) => (e) => setForm(prev => ({ ...prev, [field]: e.target.value }))

  // Aperçu PDF en direct (régénéré avec un léger délai)
  useEffect(() => {
    let cancelled = false
    let url = null
    const t = setTimeout(async () => {
      setRendering(true)
      try {
        const pdf = await buildAttestationPdf(form)
        if (cancelled) return
        url = URL.createObjectURL(pdf.output('blob'))
        setPdfUrl(url)
      } catch (err) {
        console.error('Erreur génération attestation:', err)
      } finally {
        if (!cancelled) setRendering(false)
      }
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(t)
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }, [form])

  // Recherche dans les ventes / réparations pour pré-remplir
  const saleMatches = useMemo(() => {
    const q = saleQuery.trim().toLowerCase()
    if (q.length < 2) return []
    return sales
      .filter(s => [s.client, s.clientPhone, s.phone, s.imei].some(v => (v || '').toLowerCase().includes(q)))
      .slice(0, 6)
  }, [saleQuery, sales])

  const fillFromSale = (s) => {
    setForm(prev => ({
      ...prev,
      clientName: s.client || '',
      clientPhone: s.clientPhone || '',
      deviceModel: s.phone || '',
      imei: s.imei || '',
      depositDate: s.date || '',
    }))
    setSaleQuery('')
  }

  const canExport = form.clientName.trim() && form.deviceModel.trim()

  const handleDownload = async () => {
    const pdf = await buildAttestationPdf(form)
    pdf.save(attestationFileName(form))
  }

  const handlePrint = () => {
    try {
      iframeRef.current?.contentWindow?.focus()
      iframeRef.current?.contentWindow?.print()
    } catch {
      if (pdfUrl) window.open(pdfUrl, '_blank')
    }
  }

  const handleReset = () => {
    if (!window.confirm('Réinitialiser le formulaire ?')) return
    setForm(emptyForm())
  }

  return (
    <div className="flex flex-col min-h-screen">
      <Header title="Attestations" subtitle="Attestation de non-réparabilité" />

      <div className="p-4 md:p-6 grid grid-cols-1 xl:grid-cols-5 gap-6 max-w-[1500px] w-full mx-auto">
        {/* ---------- Formulaire ---------- */}
        <div className="xl:col-span-2 space-y-5">
          <div className="rounded-2xl p-5 bg-gradient-to-br from-[#16325c] to-[#1f4a85] text-white shadow-lg relative overflow-hidden">
            <div className="absolute -right-6 -top-6 w-28 h-28 rounded-full bg-yellow-400/20 blur-2xl" />
            <div className="flex items-center gap-4 relative">
              <img src="/logo.png" alt="" className="w-14 h-14 rounded-xl object-cover bg-slate-700" />
              <div>
                <p className="text-lg font-extrabold flex items-center gap-2">
                  <FileX className="w-5 h-5 text-yellow-300" /> Non-réparabilité
                </p>
                <p className="text-xs text-sky-200">Remplissez le formulaire, l'aperçu se met à jour en direct.</p>
              </div>
            </div>
          </div>

          <Section icon={ClipboardList} title="Pré-remplir depuis une vente">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={saleQuery}
                onChange={e => setSaleQuery(e.target.value)}
                className={`${inputCls} pl-9`}
                placeholder="Nom, téléphone, modèle ou IMEI…"
              />
            </div>
            {saleMatches.length > 0 && (
              <ul className="divide-y divide-border/50 rounded-xl border border-border/50 overflow-hidden">
                {saleMatches.map(s => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => fillFromSale(s)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-primary/5 transition-colors"
                    >
                      <p className="text-sm font-bold text-foreground">{s.client || 'Client'} <span className="font-normal text-muted-foreground">· {s.phone}</span></p>
                      <p className="text-[11px] text-muted-foreground">{s.service} · {s.date}{s.imei ? ` · IMEI ${s.imei}` : ''}</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {saleQuery.trim().length >= 2 && saleMatches.length === 0 && (
              <p className="text-xs text-muted-foreground">Aucune vente trouvée.</p>
            )}
          </Section>

          <Section icon={User} title="Client">
            <Field label="Nom et prénom *">
              <input value={form.clientName} onChange={set('clientName')} className={inputCls} placeholder="Ex : Adrien Planes" />
            </Field>
            <Field label="Adresse" hint="Une ligne par retour à la ligne">
              <textarea value={form.clientAddress} onChange={set('clientAddress')} rows={2} className={inputCls} placeholder={'33 chemin de Garric\n31200 Toulouse'} />
            </Field>
            <Field label="Téléphone">
              <input value={form.clientPhone} onChange={set('clientPhone')} className={inputCls} placeholder="06 00 00 00 00" />
            </Field>
          </Section>

          <Section icon={Smartphone} title="Appareil">
            <Field label="Modèle / capacité *">
              <input value={form.deviceModel} onChange={set('deviceModel')} className={inputCls} placeholder="Ex : iPhone 13 - 128 Go" />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="IMEI">
                <input value={form.imei} onChange={set('imei')} inputMode="numeric" className={`${inputCls} font-mono`} placeholder="15 chiffres" />
              </Field>
              <Field label="N° de série">
                <input value={form.serial} onChange={set('serial')} className={`${inputCls} font-mono`} placeholder="Optionnel" />
              </Field>
            </div>
            <Field label="Date de dépôt">
              <input type="date" value={form.depositDate} onChange={set('depositDate')} className={inputCls} />
            </Field>
            <Field label="Constat technique" hint="Optionnel — apparaît dans un encadré sur l'attestation">
              <textarea value={form.diagnosis} onChange={set('diagnosis')} rows={3} className={inputCls} placeholder="Ex : Carte mère endommagée suite à une oxydation, composants non remplaçables." />
            </Field>
          </Section>

          <Section icon={PenLine} title="Signature">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Signataire">
                <input value={form.representative} onChange={set('representative')} className={inputCls} />
              </Field>
              <Field label="Fait à">
                <input value={form.city} onChange={set('city')} className={inputCls} />
              </Field>
              <Field label="Date">
                <input type="date" value={form.date} onChange={set('date')} className={inputCls} />
              </Field>
            </div>
            <SignaturePad
              value={form.signature}
              onChange={sig => setForm(prev => ({ ...prev, signature: sig }))}
            />
          </Section>
        </div>

        {/* ---------- Aperçu ---------- */}
        <div className="xl:col-span-3">
          <div className="xl:sticky xl:top-20 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleDownload}
                disabled={!canExport}
                className="inline-flex items-center gap-2 bg-primary text-primary-foreground font-bold text-sm py-2.5 px-4 rounded-xl hover:bg-primary/90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className="w-4 h-4" /> Télécharger le PDF
              </button>
              <button
                onClick={handlePrint}
                disabled={!canExport || !pdfUrl}
                className="inline-flex items-center gap-2 bg-card border border-border text-foreground font-semibold text-sm py-2.5 px-4 rounded-xl hover:bg-accent transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Printer className="w-4 h-4" /> Imprimer
              </button>
              <button
                onClick={handleReset}
                className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground font-semibold text-sm py-2.5 px-3 rounded-xl transition-all"
              >
                <RotateCcw className="w-4 h-4" /> Nouveau
              </button>
              <span className="ml-auto text-[11px] font-mono text-muted-foreground">{form.reference}</span>
            </div>
            {!canExport && (
              <p className="text-xs text-amber-600 font-semibold">Renseignez au minimum le nom du client et le modèle de l'appareil.</p>
            )}

            <div className="relative rounded-2xl overflow-hidden border border-border/50 bg-slate-200 shadow-xl" style={{ aspectRatio: '210 / 297' }}>
              {pdfUrl && (
                <iframe
                  ref={iframeRef}
                  src={`${pdfUrl}#toolbar=0&navpanes=0&view=FitH`}
                  title="Aperçu de l'attestation"
                  className="w-full h-full bg-white"
                />
              )}
              {rendering && (
                <div className="absolute top-3 right-3 bg-black/60 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" /> Mise à jour…
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
