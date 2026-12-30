import { useState, useEffect, useRef, useMemo } from 'react'
import { useShop } from '@/context/ShopContext'
import Header from '@/components/Header'
import { useNavigate } from 'react-router-dom'
import { invoiceForSale } from '@/lib/documents'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table'
import {
  Plus, Search, Filter, Edit, Trash2, Wrench, ShoppingBag,
  CheckCircle, Clock, AlertCircle, Download, ChevronUp, ChevronDown,
  X, Euro, TrendingUp, FileText, RefreshCw, Smartphone, Printer, Upload, CalendarDays,
  ScanLine, Camera, Image as ImageIcon, Recycle
} from 'lucide-react'
import PatternLock from '@/components/PatternLock'
import MagicImei from '@/components/MagicImei'
import ImeiPhotoDialog from '@/components/ImeiPhotoDialog'
import { imeiHint, lookupTac, onlyDigits } from '@/lib/imei'
import {
  DEFAULT_QR_SETTINGS, QR_STATUSES, loadQrSettings, guessCategory, categoryOf, qrEligibility, clientRemaining,
  attachImeiPhoto, deleteImeiPhotoFile, saleRef,
} from '@/lib/qualirepar'
import { COMPANY } from '@/lib/company'
import { cn } from '@/lib/utils'
import html2canvas from 'html2canvas-pro'
import { jsPDF } from 'jspdf'
import { localToday } from '@/lib/date'

const STATUS_CONFIG = {
  'Terminé': { badge: 'success', icon: CheckCircle, color: 'text-green-400' },
  'En cours': { badge: 'warning', icon: Clock, color: 'text-yellow-400' },
  'En attente': { badge: 'secondary', icon: AlertCircle, color: 'text-gray-400' },
}

const SERVICES = [
  'Remplacement écran',
  'Remplacement batterie',
  'Réparation connecteur de charge',
  'Caméra arrière',
  'Caméra avant',
  'Réparation micro/haut-parleur',
  'Déverrouillage téléphone',
  'Remplacement vitre arrière',
  'Diagnostic général',
  'Coque protection',
  'Verre trempé',
  'Chargeur',
  'Écouteurs',
  'Autre',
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

const PAYMENT_METHODS = ['Espèces', 'Carte', 'Virement', 'Chèque', 'Espèces + Carte', 'Multi-paiement']
const TYPES = ['Réparation', 'Vente']
const STATUSES = ['Terminé', 'En cours', 'En attente']

const emptyForm = {
  date: '',
  client: '',
  phone: '',
  type: 'Réparation',
  service: '',
  price: '',
  cost: '',
  acompte: '',
  paymentMethod: 'Espèces',
  status: 'En attente',
  clientPhone: '',
  notes: '',
  imei: '',
  unlockCode: '',
  qualirepar: false,
  qualirepar_category: '',
  qualirepar_bonus: '',
}

const isRepair = (s) => s.type === 'Réparation'
const isOpen = (s) => s.status !== 'Terminé'
const TYPE_TABS = [['reparations', 'Réparations'], ['ventes', 'Ventes'], ['tout', 'Tout']]
const euroFr = (n) => `${(Number(n) || 0).toFixed(2).replace('.', ',')} €`

// Onglets compacts (type de fiche, avancement).
function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-secondary/50 p-1">
      {options.map(([key, label, count]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={cn(
            'h-8 px-2.5 sm:px-3 rounded-md text-sm font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap',
            value === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {label}
          {count !== undefined && (
            <span className={cn('text-[11px] font-bold rounded-full px-1.5', value === key ? 'bg-[hsl(var(--primary)/0.2)] text-primary' : 'bg-secondary')}>{count}</span>
          )}
        </button>
      ))}
    </div>
  )
}

export default function Ventes() {
  const { sales, fetchData, addSale, updateSale, deleteSale, loading, isWorking } = useShop()
  const [search, setSearch] = useState(() => {
    return localStorage.getItem('sales_search_filter') || '';
  });

  useEffect(() => {
    // Clear the filter from storage immediately to prevent it from persisting on reload
    localStorage.removeItem('sales_search_filter');
  }, []);
  const [typeTab, setTypeTab] = useState(() => localStorage.getItem('ventes_type_tab') || 'tout')
  const [statusTab, setStatusTab] = useState(() => localStorage.getItem('ventes_status_tab') || 'tous')
  const [filterMonth, setFilterMonth] = useState('all')
  const [magicOpen, setMagicOpen] = useState(false)
  const [photoSale, setPhotoSale] = useState(null)
  const [qrSettings, setQrSettings] = useState(DEFAULT_QR_SETTINGS)
  const [qrWarranty, setQrWarranty] = useState(false)
  const [pendingPhoto, setPendingPhoto] = useState(null)
  const [imeiModel, setImeiModel] = useState(null)

  useEffect(() => {
    let alive = true
    loadQrSettings().then((v) => { if (alive) setQrSettings(v) }).catch(() => {})
    return () => { alive = false }
  }, [])

  const chooseTypeTab = (k) => { setTypeTab(k); localStorage.setItem('ventes_type_tab', k) }
  const chooseStatusTab = (k) => { setStatusTab(k); localStorage.setItem('ventes_status_tab', k) }

  const availableMonths = useMemo(() => {
    const months = new Set()
    sales.forEach(s => {
      if (s.date) {
        months.add(s.date.substring(0, 7))
      }
    })
    return Array.from(months).sort().reverse()
  }, [sales])

  const formatMonth = (yyyy_mm) => {
    if (!yyyy_mm) return ''
    try {
      const [y, m] = yyyy_mm.split('-')
      const date = new Date(y, m - 1, 1)
      const formatted = date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
      return formatted.charAt(0).toUpperCase() + formatted.slice(1)
    } catch (e) {
      return yyyy_mm
    }
  }
  const [sortField, setSortField] = useState('date')
  const [sortDir, setSortDir] = useState('desc')
  const navigate = useNavigate()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingSale, setEditingSale] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [formErrors, setFormErrors] = useState({})
  const [customService, setCustomService] = useState('')
  const [unlockType, setUnlockType] = useState('code') // 'code' | 'schema'
  const [viewPattern, setViewPattern] = useState(null)
  const fileInputRef = useRef(null)

  const generateReceiptPDF = async (sale) => {
    const container = document.createElement('div')
    container.style.position = 'absolute'
    container.style.left = '-9999px'
    container.style.top = '-9999px'
    
    // Fallback to form state if sale object is incomplete
    const activeSale = (sale && typeof sale === 'object' && sale.client) ? sale : { ...form, service: form.service === 'Autre' ? customService : form.service }
    
    const clientPhone = activeSale.clientphone || activeSale.clientPhone || ''
    const unlockCode = activeSale.unlock_code || activeSale.unlockCode || ''
    const formattedDate = new Date(activeSale.date || localToday()).toLocaleDateString('fr-FR')
    const receiptNo = activeSale.id ? saleRef(activeSale) : 'PROVISOIRE'
    const totalTTC = parseFloat(activeSale.price || 0).toFixed(2)
    const acompteVal = parseFloat(activeSale.acompte || 0)
    const bonusVal = activeSale.qualirepar ? (parseFloat(activeSale.qualirepar_bonus) || 0) : 0
    const resteVal = parseFloat(activeSale.price || 0) - acompteVal - bonusVal
    const bonusHTML = bonusVal > 0 ? `
        <div style="display: flex; justify-content: space-between; margin: 2px 0;">
          <span>Bonus réparation QualiRépar :</span>
          <span>-${bonusVal.toFixed(2)} €</span>
        </div>` : ''

    let paymentStatusHTML = ''
    if (resteVal <= 0) {
      paymentStatusHTML = `${bonusHTML}
        <div style="text-align: center; margin-top: 6px; padding: 6px; background-color: #d1e7dd; border: 1px solid #badbcc; border-radius: 4px; font-weight: bold; color: #0f5132; font-size: 10px;">
          RÈGLEMENT TOTAL EFFECTUÉ
        </div>
      `
    } else if (acompteVal > 0) {
      paymentStatusHTML = `${bonusHTML}
        <div style="display: flex; justify-content: space-between; margin: 2px 0;">
          <span>Acompte déposé :</span>
          <span>-${acompteVal.toFixed(2)} €</span>
        </div>
        <div style="display: flex; justify-content: space-between; margin: 4px 0 0 0; font-size: 11px; font-weight: 900; border-top: 1px dashed #000; padding-top: 4px;">
          <span>RESTE À PAYER :</span>
          <span>${resteVal.toFixed(2)} €</span>
        </div>
      `
    } else {
      paymentStatusHTML = `${bonusHTML}
        <div style="display: flex; justify-content: space-between; margin: 4px 0 0 0; font-size: 11px; font-weight: 900; border-top: 1px dashed #000; padding-top: 4px;">
          <span>RESTE À PAYER :</span>
          <span>${resteVal.toFixed(2)} €</span>
        </div>
      `
    }

    container.innerHTML = `
      <div style="width: 280px; padding: 15px; background: white; color: black; font-family: 'Inter', sans-serif; font-size: 11px; line-height: 1.4;">
        <div style="text-align: center; margin-bottom: 12px;">
          <h1 style="font-size: 15px; font-weight: 900; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">BRIGADE MOBILE</h1>
          <p style="font-size: 8px; color: #4b5563; margin: 2px 0 0 0;">65 route de Blagnac, 31200 Toulouse</p>
          <p style="font-size: 8px; color: #4b5563; margin: 1px 0 0 0;">Tél: ${COMPANY.phone}</p>
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 8px 0;"></div>
        
        <div style="text-align: center; margin-bottom: 8px;">
          <h2 style="font-size: 10px; font-weight: 900; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">
            FICHE ${activeSale.type === 'Vente' ? 'VENTE' : 'RÉPARATION'}
          </h2>
          <p style="font-size: 9px; font-weight: bold; margin: 2px 0 0 0; font-family: monospace;">
            N°: ${receiptNo}
          </p>
          <p style="font-size: 8px; color: #4b5563; margin: 1px 0 0 0;">
            Date de dépôt: ${formattedDate}
          </p>
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 8px 0;"></div>
        
        <div style="margin-bottom: 8px;">
          <p style="margin: 2px 0;"><strong>Client:</strong> ${activeSale.client || 'Client'}</p>
          ${clientPhone ? `<p style="margin: 2px 0;"><strong>Tél:</strong> ${clientPhone}</p>` : ''}
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 8px 0;"></div>
        
        <div style="margin-bottom: 8px;">
          <p style="margin: 2px 0;"><strong>Appareil:</strong> ${activeSale.phone || 'Non spécifié'}</p>
          ${activeSale.imei ? `<p style="margin: 2px 0; font-family: monospace;"><strong>IMEI:</strong> ${activeSale.imei}</p>` : ''}
          ${unlockCode ? `<p style="margin: 2px 0;"><strong>Déverrouillage:</strong> ${unlockCode}</p>` : ''}
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 8px 0;"></div>
        
        <div style="margin-bottom: 12px;">
          <p style="font-weight: bold; margin: 3px 0;">Service :</p>
          <p style="margin: 2px 0; padding-left: 5px;">${activeSale.service}</p>
          ${activeSale.notes ? `<p style="font-size: 9px; color: #4b5563; font-style: italic; margin: 4px 0; padding-left: 5px;">Notes: ${activeSale.notes}</p>` : ''}
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 8px 0;"></div>
        
        <div style="margin-bottom: 12px;">
          <div style="display: flex; justify-content: space-between; margin: 2px 0;">
            <span>Total TTC :</span>
            <strong>${totalTTC} €</strong>
          </div>
          ${paymentStatusHTML}
        </div>
        
        <div style="border-top: 1px dashed #000; margin: 8px 0;"></div>
        
        <div style="text-align: center; font-size: 8px; color: #4b5563; margin-top: 12px; line-height: 1.3;">
          <p style="margin: 1px 0; font-weight: bold;">Merci de votre confiance !</p>
          <p style="margin: 1px 0;">Garantie 3 mois hors casse et oxydation.</p>
        </div>
      </div>
    `
    
    document.body.appendChild(container)
    
    try {
      const canvas = await html2canvas(container.firstElementChild, {
        scale: 3,
        backgroundColor: '#ffffff',
        logging: false
      })
      
      const imgData = canvas.toDataURL('image/png')
      const pdfWidth = 80
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width
      
      const pdf = new jsPDF('p', 'mm', [pdfWidth, pdfHeight])
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight)
      pdf.save(`fiche_vente_${receiptNo}.pdf`)
    } catch (err) {
      console.error('Error generating receipt PDF:', err)
    } finally {
      document.body.removeChild(container)
    }
  }

  // ─── Filter & Sort ───────────────────────────────────────────────
  const inTypeTab = (s) => typeTab === 'tout' || (typeTab === 'reparations' ? isRepair(s) : !isRepair(s))
  const typeScoped = sales.filter(inTypeTab)
  const statusCounts = {
    en_cours: typeScoped.filter(isOpen).length,
    termines: typeScoped.filter(s => !isOpen(s)).length,
    tous: typeScoped.length,
  }
  const q = search.trim().toLowerCase()
  const qDigits = /^[\d\s.+-]+$/.test(q) ? onlyDigits(q) : ''
  const filtered = sales
    .filter(s => {
      // Nom, téléphone, n° de fiche (BM-…), IMEI, modèle, prestation…
      const matchSearch = !q || [
        s.client, s.phone, s.service, s.status, s.type, s.clientPhone, s.paymentMethod, s.email,
        s.imei, saleRef(s), s.notes, s.qualirepar ? 'qualirepar' : '',
      ].some(v => String(v || '').toLowerCase().includes(q))
        || (qDigits.length >= 4 && [s.clientPhone, s.imei].some(v => onlyDigits(v).includes(qDigits)))
      const matchStatus = statusTab === 'tous' || (statusTab === 'en_cours' ? isOpen(s) : !isOpen(s))
      const matchType = inTypeTab(s)
      const matchMonth = filterMonth === 'all'
        || (filterMonth === 'today' ? s.date === localToday() : (s.date && s.date.startsWith(filterMonth)))
      return matchSearch && matchStatus && matchType && matchMonth
    })
    .sort((a, b) => {
      let aVal = a[sortField]
      let bVal = b[sortField]
      
      if (sortField === 'date') {
        const dA = new Date(aVal || 0).getTime() || 0
        const dB = new Date(bVal || 0).getTime() || 0
        return sortDir === 'asc' ? dA - dB : dB - dA
      }

      if (typeof aVal === 'string') {
        return sortDir === 'asc' ? (aVal || '').localeCompare(bVal || '') : (bVal || '').localeCompare(aVal || '')
      }
      return sortDir === 'asc' ? (aVal || 0) - (bVal || 0) : (bVal || 0) - (aVal || 0)
    })

  const totalFiltered = filtered.reduce((sum, s) => sum + (parseFloat(s.price) || 0), 0)
  const profitFiltered = filtered.reduce((sum, s) => sum + (parseFloat(s.profit) || 0), 0)

  // ─── Sort handler ─────────────────────────────────────────────────
  const handleSort = (field) => {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('desc') }
  }

  const SortIcon = ({ field }) => {
    if (sortField !== field) return <ChevronUp className="w-3 h-3 opacity-30" />
    return sortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
  }

  // ─── Form handlers ────────────────────────────────────────────────
  // prefill : champs déjà connus (ex. modèle et IMEI trouvés par Magic IMEI).
  const openAdd = (prefill = {}) => {
    setForm({ ...emptyForm, date: localToday(), ...prefill })
    setEditingSale(null)
    setFormErrors({})
    setCustomService('')
    setUnlockType('code')
    setQrWarranty(false)
    setPendingPhoto(null)
    setImeiModel(null)
    setDialogOpen(true)
  }

  const createFromImei = (prefill) => {
    setMagicOpen(false)
    openAdd({ type: 'Réparation', ...prefill })
  }

  const openEdit = (sale) => {
    setForm({ 
      ...sale, 
      price: String(sale.price), 
      cost: String(sale.cost),
      acompte: sale.acompte !== null && sale.acompte !== undefined ? String(sale.acompte) : ''
    })
    setEditingSale(sale.id)
    setFormErrors({})
    setCustomService(SERVICES.includes(sale.service) ? '' : sale.service)
    setUnlockType(sale.unlockCode && sale.unlockCode.startsWith('Schéma:') ? 'schema' : 'code')
    setQrWarranty(Boolean(sale.qualirepar)) // déjà confirmé à la création du dossier
    setPendingPhoto(null)
    setImeiModel(null)
    setDialogOpen(true)
  }

  // QualiRépar : catégorie devinée d'après le modèle, bonus pris dans le barème.
  const qrActive = form.type === 'Réparation' && Boolean(form.qualirepar)
  const qrCheck = qrEligibility({ settings: qrSettings, categoryId: form.qualirepar_category, price: form.price, outOfWarranty: qrWarranty })
  const toggleQr = (on) => {
    if (!on) { setForm(prev => ({ ...prev, qualirepar: false })); return }
    const cat = form.qualirepar_category || guessCategory(form.phone) || 'telephone'
    setForm(prev => ({ ...prev, qualirepar: true, qualirepar_category: cat, qualirepar_bonus: categoryOf(qrSettings, cat)?.bonus ?? '' }))
    if (formErrors.qualirepar) setFormErrors(prev => ({ ...prev, qualirepar: '' }))
  }
  const chooseQrCategory = (cat) => {
    setForm(prev => ({ ...prev, qualirepar_category: cat, qualirepar_bonus: categoryOf(qrSettings, cat)?.bonus ?? '' }))
  }

  // IMEI saisi : clé vérifiée, chiffres remis au propre, modèle proposé si le code TAC est connu.
  const imeiCheck = imeiHint(form.imei)
  const onImeiBlur = async () => {
    const h = imeiHint(form.imei)
    if (!h?.ok || !h.tac) { setImeiModel(null); return }
    if (h.imei !== form.imei) handleChange('imei', h.imei)
    try {
      setImeiModel(await lookupTac(h.tac))
    } catch {
      setImeiModel(null)
    }
  }

  const validateForm = () => {
    const errors = {}
    if (!form.client.trim()) errors.client = 'Nom du client requis'
    if (!form.phone.trim()) errors.phone = 'Modèle de téléphone requis'
    const service = form.service === 'Autre' ? customService : form.service
    if (!service.trim()) errors.service = 'Service requis'
    if (form.price === '' || isNaN(form.price)) errors.price = 'Prix valide requis'
    if (qrActive && !qrCheck.ok) {
      errors.qualirepar = `Bonus QualiRépar impossible : ${qrCheck.checks.find(c => !c.ok).label.toLowerCase()}.`
    }
    return errors
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const errors = validateForm()
    if (Object.keys(errors).length > 0) { setFormErrors(errors); return }
    
    const finalService = form.service === 'Autre' ? customService : form.service
    const saleData = {
      ...form,
      service: finalService,
      imei: form.imei,
      unlockCode: form.unlockCode,
      qualirepar: qrActive,
      qualirepar_category: qrActive ? form.qualirepar_category : null,
      qualirepar_bonus: qrActive ? qrCheck.bonus : null,
    }
    // Statut du dossier et photo se gèrent ailleurs (page QualiRépar, bouton photo) : ne pas renvoyer
    // une valeur lue à l'ouverture du formulaire, qui écraserait un changement fait entre-temps.
    for (const key of ['qualirepar_status', 'qualirepar_ref', 'qualirepar_declared_at', 'qualirepar_paid_at', 'imei_photo_path']) {
      delete saleData[key]
    }

    // Photo de l'IMEI choisie dans le formulaire : envoyée une fois la fiche enregistrée.
    const sendPhoto = async (sale) => {
      if (!pendingPhoto || !sale?.id) return
      try {
        await attachImeiPhoto(sale, pendingPhoto)
        fetchData({ silent: true })
      } catch (err) {
        alert(`Fiche enregistrée, mais la photo n'a pas pu être envoyée : ${err.message}`)
      }
    }

    if (editingSale) {
      const ok = await updateSale(editingSale, saleData)
      if (ok) {
        setDialogOpen(false)
        await sendPhoto({ id: editingSale, imei_photo_path: form.imei_photo_path })
      }
    } else {
      const result = await addSale(saleData)
      if (result) {
        setDialogOpen(false)
        await sendPhoto(result)
        generateReceiptPDF(result)
      } else {
        alert("Erreur lors de l'enregistrement de la vente. Veuillez vérifier votre connexion.")
      }
    }
  }

  const handleDelete = async (id) => {
    const photo = sales.find(s => s.id === id)?.imei_photo_path
    const ok = await deleteSale(id)
    if (ok && photo) deleteImeiPhotoFile(photo).catch(() => {})
    setConfirmDeleteId(null)
  }

  const handleChange = (field, value) => {
    setForm(prev => ({ ...prev, [field]: value }))
    if (formErrors[field]) setFormErrors(prev => ({ ...prev, [field]: '' }))
  }

  // Facture de la vente : ouvre celle qui existe, sinon prépare un brouillon (à vérifier puis émettre).
  const handleGenerateInvoice = async (sale) => {
    try {
      const id = await invoiceForSale(sale)
      navigate(`/factures?open=${id}`)
    } catch (err) {
      window.alert(`Facture impossible : ${err.message}`)
    }
  }

  // ─── Import Excel ──────────────────────────────────────────────────
  const handleImportExcel = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    try {
      const XLSX = await import('xlsx')
      const reader = new FileReader()
      reader.onload = async (evt) => {
        try {
          const dataBuffer = new Uint8Array(evt.target.result)
          const wb = XLSX.read(dataBuffer, { type: 'array' })
          const wsname = wb.SheetNames[0]
          const ws = wb.Sheets[wsname]
        
        // Find the actual header row (sometimes row 1 is TOTAL)
        const rowsArrays = XLSX.utils.sheet_to_json(ws, { header: 1 })
        let headerRowIndex = 0
        for (let i = 0; i < Math.min(10, rowsArrays.length); i++) {
          const rowText = rowsArrays[i].join(' ')
          if (rowText.includes('Date') || rowText.includes('Type de vente') || rowText.includes('Client')) {
            headerRowIndex = i
            break
          }
        }
        
        const data = XLSX.utils.sheet_to_json(ws, { range: headerRowIndex, defval: "" })
        
        let importedCount = 0
        for (const row of data) {
          // Skip total rows or empty rows
          if (row['__EMPTY'] === 'TOTAL' || row['TOTAL']) continue
          
          const rawDate = row['Date'] || ''
          const client = row['Nom client'] || row['Client'] || ''
          const phone = row['Produit / Service'] || row['Modèle du téléphone'] || row['Appareil'] || ''
          const service = row['Descriptif'] || row['Service'] || ''
          const type = row['Type de vente'] || row['Type'] || 'Réparation'

          if (!phone && !service && !client) continue // Skip invalid rows
          
          let parsedDate = new Date()
          if (rawDate) {
            const parts = String(rawDate).split('/')
            if (parts.length === 3) {
              parsedDate = new Date(`${parts[2]}-${parts[1]}-${parts[0]}`)
            }
          }

          const parsePrice = (val) => {
            if (!val) return 0
            if (typeof val === 'number') return val
            return parseFloat(String(val).replace(',', '.')) || 0
          }

          let status = row['Statut'] || 'En attente'
          if (status === 'Payé') status = 'Terminé'

          const saleData = {
            date: parsedDate.toISOString().split('T')[0],
            client: client || 'Client Anonyme',
            clientPhone: row['Téléphone client'] || row['Contact (Tel)'] || '',
            imei: row['IMEI'] || '',
            phone: phone || 'Inconnu',
            type: type,
            service: service || phone || 'Non spécifié',
            price: parsePrice(row['Prix unitaire (TTC)'] || row['Total (€)']),
            acompte: parsePrice(row['Acompte (€)']),
            cost: parsePrice(row['Prix d’achat / coût pièce'] || row['Coût (€)']),
            paymentMethod: row['Mode de paiement'] || row['Paiement'] || 'Espèces',
            status: status,
            notes: 'Importé depuis Excel'
          }
          await addSale(saleData)
          importedCount++
        }
        alert(`${importedCount} ventes/réparations importées avec succès !`)
        fetchData()
      } catch (error) {
        console.error("Erreur lors de l'import :", error)
        alert("Erreur lors de l'import du fichier Excel.")
      }
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
    reader.readAsArrayBuffer(file)
    } catch (err) {
      console.error("Erreur lors du chargement de la librairie excel :", err)
      alert("Erreur lors du chargement du module d'import.")
    }
  }

  // ─── Export Excel ───────────────────────────────────────────────────
  const exportExcel = async () => {
    try {
      const XLSX = await import('xlsx')
      const headers = ['ID', 'Date', 'Client', 'Contact (Tel)', 'IMEI', 'Appareil', 'Type', 'Service', 'Total (€)', 'Acompte (€)', 'Coût (€)', 'Bénéfice (€)', 'Paiement', 'Statut']
    const rows = filtered.map(s => [
      s.id,
      new Date(s.date).toLocaleDateString('fr-FR'),
      s.client,
      s.clientPhone || '-',
      s.imei || '-',
      s.phone,
      s.type,
      s.service,
      (parseFloat(s.price) || 0).toFixed(2),
      (parseFloat(s.acompte) || 0).toFixed(2),
      (parseFloat(s.cost) || 0).toFixed(2),
      (parseFloat(s.profit) || 0).toFixed(2),
      s.paymentMethod,
      s.status
    ])

    const wsData = [headers, ...rows]
    const ws = XLSX.utils.aoa_to_sheet(wsData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Suivi")
    XLSX.writeFile(wb, `suivi_ventes_brigade_${new Date().toLocaleDateString('fr-FR').replace(/\//g, '-')}.xlsx`)
    } catch (err) {
      console.error("Erreur lors de l'export excel :", err)
      alert("Erreur lors de l'export.")
    }
  }

  return (
    <div className="flex-1 flex flex-col min-h-screen relative overflow-hidden">
      {/* Global Loading Overlay */}
      {isWorking && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/40 backdrop-blur-[2px] transition-all duration-300">
          <div className="bg-card/80 p-6 rounded-2xl border border-border/50 shadow-2xl flex flex-col items-center gap-4 animate-in fade-in zoom-in duration-300">
            <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
            <p className="text-sm font-bold tracking-tight animate-pulse">Traitement en cours...</p>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-h-screen overflow-y-auto">
      <Header title="Suivi des Ventes" subtitle={`${sales.length} transactions enregistrées`} />


      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center space-y-4 animate-pulse">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
          <p className="text-muted-foreground font-medium">Chargement des données Supabase...</p>
        </div>
      ) : (
        <main className="flex-1 p-6 space-y-5 animate-fade-in">
        
        {/* Summary Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Total ventes', value: sales.length, color: 'text-blue-400' },
            { label: 'Terminées', value: sales.filter(s => s.status === 'Terminé').length, color: 'text-green-400' },
            { label: 'En cours', value: sales.filter(s => s.status === 'En cours').length, color: 'text-yellow-400' },
            { label: 'En attente', value: sales.filter(s => s.status === 'En attente').length, color: 'text-gray-400' },
          ].map(({ label, value, color }) => (
            <Card key={label} className="p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className={`text-2xl font-bold ${color}`}>{value}</p>
            </Card>
          ))}
        </div>

        {/* Onglets + actions principales */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented options={TYPE_TABS} value={typeTab} onChange={chooseTypeTab} />
            <Segmented
              options={[['en_cours', 'En cours', statusCounts.en_cours], ['termines', 'Terminés', statusCounts.termines], ['tous', 'Tous', statusCounts.tous]]}
              value={statusTab}
              onChange={chooseStatusTab}
            />
          </div>
          <div className="flex gap-2 lg:ml-auto">
            <Button
              variant="outline"
              onClick={() => setMagicOpen(true)}
              className="h-10 gap-2 border-[hsl(var(--primary)/0.5)] text-primary hover:bg-[hsl(var(--primary)/0.1)]"
              title="Retrouver le modèle d'un appareil à partir de son IMEI"
            >
              <ScanLine className="w-4 h-4" />
              Magic IMEI
            </Button>
            <Button onClick={() => openAdd()} className="h-10 gap-2">
              <Plus className="w-4 h-4" />
              Nouveau ticket
            </Button>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
          {/* Search */}
          <div className="relative flex-1 sm:min-w-[260px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Nom, téléphone, n° de fiche, IMEI, modèle…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2">
                <X className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" />
              </button>
            )}
          </div>

          {/* Today quick filter */}
          <Button
            variant="outline"
            onClick={() => setFilterMonth(filterMonth === 'today' ? 'all' : 'today')}
            className={`gap-2 h-10 px-4 rounded-lg font-bold transition-all ${filterMonth === 'today' ? 'bg-primary text-primary-foreground border-primary hover:bg-primary/90' : 'bg-secondary/50 border-border hover:bg-secondary'}`}
          >
            <CalendarDays className="w-4 h-4" />
            Aujourd'hui
            {filterMonth === 'today' && (
              <span className="ml-1 text-[11px] font-black bg-primary-foreground/20 rounded-full px-2 py-0.5">
                {sales.filter(s => s.date === localToday()).length}
              </span>
            )}
          </Button>

          {/* Month Filter */}
          <select 
            className="h-10 px-3 rounded-lg border border-border bg-background text-sm min-w-[150px]"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
          >
            <option value="all">Tous les mois</option>
            <option value="today">Aujourd'hui</option>
            {availableMonths.map(m => (
              <option key={m} value={m}>{formatMonth(m)}</option>
            ))}
          </select>

          {/* Refresh Button instead of filters */}
          <Button 
            variant="outline" 
            onClick={fetchData} 
            className="gap-2 h-10 px-4 rounded-lg bg-secondary/50 border-border hover:bg-secondary transition-all font-bold"
            disabled={loading}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </Button>

          {/* Actions */}
          <div className="flex gap-2">
            <input 
              type="file" 
              accept=".xlsx, .xls, .csv" 
              className="hidden" 
              ref={fileInputRef} 
              onChange={handleImportExcel} 
            />
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} className="h-10">
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">Import Excel</span>
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel} className="h-10">
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Export Excel</span>
            </Button>
          </div>
        </div>

        {/* Results Info */}
        {(search || statusTab !== 'tous' || typeTab !== 'tout' || filterMonth !== 'all') && (
          <div className="flex items-center justify-between text-sm text-muted-foreground bg-card border border-border rounded-lg px-4 py-2">
            <span>{filtered.length} résultat(s)</span>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1"><Euro className="w-3.5 h-3.5" />{totalFiltered.toFixed(2)} € CA</span>
              <span className="flex items-center gap-1 text-green-400"><TrendingUp className="w-3.5 h-3.5" />{profitFiltered.toFixed(2)} € bénéfice</span>
            </div>
          </div>
        )}

        {/* Table */}
        <Card>
          <CardContent className="p-0">
            <Table className="[&_td]:px-2 [&_th]:px-2">
              <TableHeader>
                <TableRow>
                  {[
                    { field: 'date', label: 'Date / fiche' },
                    { field: 'client', label: 'Client' },
                    { field: 'phone', label: 'Appareil' },
                    { field: 'service', label: 'Prestation' },
                    { field: 'price', label: 'Prix' },
                    { field: 'status', label: 'Statut' },
                  ].map(({ field, label }) => (
                    <TableHead
                      key={field}
                      className="cursor-pointer select-none hover:text-foreground group"
                      onClick={() => handleSort(field)}
                    >
                      <span className="flex items-center gap-1">
                        {label}
                        <SortIcon field={field} />
                      </span>
                    </TableHead>
                  ))}
                  <TableHead>Encaissement</TableHead>
                  <TableHead>Photo IMEI</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-12 text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <Search className="w-8 h-8 opacity-30" />
                        <p>Aucune fiche trouvée</p>
                        <button onClick={() => openAdd()} className="text-primary text-sm underline">
                          Créer un ticket
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map(sale => {
                    const rest = clientRemaining(sale)
                    const qr = sale.qualirepar ? QR_STATUSES[sale.qualirepar_status] || QR_STATUSES.a_declarer : null
                    return (
                      <TableRow key={sale.id} className="group">
                        <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                          <div>{new Date(sale.date).toLocaleDateString('fr-FR')}</div>
                          <div className="text-[10px] font-mono">{saleRef(sale)}</div>
                        </TableCell>
                        <TableCell className="font-medium text-foreground max-w-[165px]">
                          <div>{sale.client}</div>
                          {sale.clientPhone && <a href={`tel:${onlyDigits(sale.clientPhone)}`} className="block text-[11px] font-semibold text-blue-400 hover:underline">{sale.clientPhone}</a>}
                          {sale.email && <div className="text-[10px] text-muted-foreground font-normal">{sale.email}</div>}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground max-w-[150px]">
                          <div>{sale.phone}</div>
                          {sale.imei && <div className="text-[10px] text-primary/70 font-mono">IMEI: {sale.imei}</div>}
                          {sale.unlockCode && (
                            sale.unlockCode.startsWith('Schéma:') ? (
                              <button
                                onClick={() => setViewPattern(sale.unlockCode)}
                                className="mt-1 px-2 py-0.5 rounded-md bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 font-bold text-[10px] flex items-center gap-1.5 transition-all border border-orange-500/20 shadow-sm"
                              >
                                <Smartphone className="w-3 h-3 text-orange-400" />
                                Voir Schéma
                              </button>
                            ) : (
                              <div className="text-[10px] text-orange-400 font-bold">CODE: {sale.unlockCode}</div>
                            )
                          )}
                        </TableCell>
                        <TableCell className="text-sm max-w-[170px]">
                          <div className="truncate" title={sale.service}>{sale.service}</div>
                          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            {sale.type === 'Réparation'
                              ? <Wrench className="w-3 h-3 text-violet-400" />
                              : <ShoppingBag className="w-3 h-3 text-amber-400" />
                            }
                            {sale.type}
                          </div>
                          {qr && (
                            <span
                              className={cn('mt-1 inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap', qr.cls)}
                              title="Dossier bonus réparation QualiRépar"
                            >
                              <Recycle className="w-3 h-3" /> QualiRépar · {qr.label}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="font-semibold text-foreground whitespace-nowrap">
                          <div>{parseFloat(sale.price).toFixed(2)} €</div>
                          {sale.qualirepar && (
                            <div className="text-[10px] font-medium text-blue-300">dont bonus −{euroFr(sale.qualirepar_bonus)}</div>
                          )}
                          <div className="text-[11px] font-semibold text-green-400" title="Bénéfice">+{parseFloat(sale.profit).toFixed(2)} €</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_CONFIG[sale.status]?.badge || 'secondary'}>
                            {sale.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {!isOpen(sale) ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400"><CheckCircle className="w-3.5 h-3.5" /> Encaissé</span>
                          ) : rest > 0 ? (
                            <>
                              <span className="inline-flex rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-[11px] font-bold text-orange-300">
                                À encaisser
                              </span>
                              <div className="text-sm font-bold text-foreground mt-0.5">{euroFr(rest)}</div>
                            </>
                          ) : (
                            <span className="text-xs font-semibold text-emerald-400">Réglé d’avance</span>
                          )}
                          {sale.paymentMethod && <div className="text-[10px] text-muted-foreground mt-0.5">{sale.paymentMethod}</div>}
                        </TableCell>
                        <TableCell>
                          {sale.imei_photo_path ? (
                            <button
                              onClick={() => setPhotoSale(sale)}
                              className="p-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition-all"
                              title="Voir la photo de l'IMEI"
                            >
                              <ImageIcon className="w-4 h-4" />
                            </button>
                          ) : sale.qualirepar ? (
                            <button
                              onClick={() => setPhotoSale(sale)}
                              className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/40 transition-all"
                              title="Photo de l'IMEI manquante : justificatif du dossier QualiRépar"
                            >
                              <Camera className="w-4 h-4" />
                            </button>
                          ) : isRepair(sale) ? (
                            <button
                              onClick={() => setPhotoSale(sale)}
                              className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-all"
                              title="Ajouter une photo de l'IMEI"
                            >
                              <Camera className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 [&>button]:p-1.5">
                            {sale.status !== 'Terminé' && (
                              <button
                                onClick={() => updateSale(sale.id, { status: 'Terminé' })}
                                className="p-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-white transition-all duration-200 border border-emerald-500/20 shadow-sm"
                                title="Clôturer la vente"
                              >
                                <CheckCircle className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              onClick={() => handleGenerateInvoice(sale)}
                              className="p-2 rounded-lg bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground transition-all duration-200 border border-primary/20 shadow-sm"
                              title="Facture (ouvre ou prépare la facture de cette vente)"
                            >
                              <FileText className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => generateReceiptPDF(sale)}
                              className="p-2 rounded-lg bg-orange-500/10 hover:bg-orange-500 text-orange-400 hover:text-white transition-all duration-200 border border-orange-500/20 shadow-sm"
                              title="Télécharger Fiche Vente (Ticket)"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => openEdit(sale)}
                              className="p-2 rounded-lg bg-blue-500/10 hover:bg-blue-500 text-blue-400 hover:text-white transition-all duration-200 border border-blue-500/20 shadow-sm"
                              title="Modifier"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(sale.id)}
                              className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500 text-red-400 hover:text-white transition-all duration-200 border border-red-500/20 shadow-sm"
                              title="Supprimer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Total Row */}
        {filtered.length > 0 && (
          <div className="flex items-center justify-end gap-6 text-sm px-4 py-3 bg-card border border-border rounded-lg">
            <span className="text-muted-foreground">{filtered.length} transaction(s)</span>
            <span className="text-foreground font-medium">
              CA : <span className="text-blue-400 font-bold">{totalFiltered.toFixed(2)} €</span>
            </span>
            <span className="text-foreground font-medium">
              Bénéfice : <span className="text-green-400 font-bold">{profitFiltered.toFixed(2)} €</span>
            </span>
          </div>
        )}
      </main>
    )}

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {editingSale ? <Edit className="w-5 h-5 text-primary" /> : <Plus className="w-5 h-5 text-primary" />}
              {editingSale ? 'Modifier la vente' : 'Nouvelle vente / réparation'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            {/* Row 1 */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="date">Date *</Label>
                <Input id="date" type="date" value={form.date} onChange={e => handleChange('date', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="type">Type *</Label>
                <select
                  id="type"
                  value={form.type}
                  onChange={e => handleChange('type', e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-border bg-secondary text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>

            {/* Row 2 */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="client">Nom du client *</Label>
                <Input
                  id="client"
                  placeholder="Ex: Ahmed Benali"
                  value={form.client}
                  onChange={e => handleChange('client', e.target.value)}
                  className={formErrors.client ? 'border-red-500' : ''}
                />
                {formErrors.client && <p className="text-xs text-red-400">{formErrors.client}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="clientPhone">Numéro de téléphone client</Label>
                <Input
                  id="clientPhone"
                  placeholder="Ex: 06 00 00 00 00"
                  value={form.clientPhone || ''}
                  onChange={e => handleChange('clientPhone', e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email">Email client</Label>
              <Input
                id="email"
                type="email"
                placeholder="Ex: client@exemple.com"
                value={form.email || ''}
                onChange={e => handleChange('email', e.target.value)}
              />
            </div>

            {/* Price Selection / Device Info */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="phone">Modèle téléphone *</Label>
                <Input
                  id="phone"
                  placeholder="Ex: iPhone 13"
                  list="ventes-models"
                  value={form.phone}
                  onChange={e => handleChange('phone', e.target.value)}
                  className={formErrors.phone ? 'border-red-500' : ''}
                />
                <datalist id="ventes-models">
                  {MODELS.map(m => <option key={m} value={m} />)}
                </datalist>
                {formErrors.phone && <p className="text-xs text-red-400">{formErrors.phone}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="imei">IMEI</Label>
                <Input
                  id="imei"
                  placeholder="N° IMEI (*#06#)"
                  inputMode="numeric"
                  value={form.imei || ''}
                  onChange={e => { handleChange('imei', e.target.value); setImeiModel(null) }}
                  onBlur={onImeiBlur}
                  className={cn('font-mono', imeiCheck && !imeiCheck.ok && 'border-orange-500')}
                />
                {imeiCheck && (
                  <p className={cn('text-[11px]', imeiCheck.ok ? 'text-emerald-400' : 'text-orange-400')}>{imeiCheck.message}</p>
                )}
              </div>
            </div>

            {imeiModel && imeiModel.model.toLowerCase() !== String(form.phone || '').trim().toLowerCase() && (
              <div className="flex items-center gap-3 rounded-lg border border-[hsl(var(--primary)/0.4)] bg-[hsl(var(--primary)/0.08)] px-3 py-2 text-sm">
                <ScanLine className="w-4 h-4 text-primary shrink-0" />
                <span className="flex-1">IMEI reconnu : <b>{imeiModel.brand} {imeiModel.model}</b></span>
                <Button type="button" size="sm" variant="outline" onClick={() => handleChange('phone', imeiModel.model)}>
                  Utiliser ce modèle
                </Button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Type de code</Label>
                <div className="flex bg-secondary rounded-lg p-1 border border-border h-10 items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockType('code');
                      handleChange('unlockCode', '');
                    }}
                    className={cn(
                      "flex-1 h-full rounded-md text-xs font-bold transition-all",
                      unlockType === 'code' ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Code
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockType('schema');
                      handleChange('unlockCode', '');
                    }}
                    className={cn(
                      "flex-1 h-full rounded-md text-xs font-bold transition-all",
                      unlockType === 'schema' ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Schéma
                  </button>
                </div>
              </div>
              <div className="space-y-1.5 flex flex-col justify-end">
                {unlockType === 'code' ? (
                  <>
                    <Label htmlFor="unlockCode">Code Déverrouillage</Label>
                    <Input
                      id="unlockCode"
                      placeholder="Code ou Schéma"
                      value={form.unlockCode || ''}
                      onChange={e => handleChange('unlockCode', e.target.value)}
                    />
                  </>
                ) : (
                  <span className="text-[10px] text-muted-foreground font-medium mb-1.5">
                    Schéma sélectionné. Dessinez le schéma ci-dessous.
                  </span>
                )}
              </div>
            </div>

            {unlockType === 'schema' && (
              <div className="p-4 bg-secondary/30 rounded-2xl border border-border/40 flex flex-col items-center w-full animate-in fade-in duration-200">
                <Label className="text-xs font-semibold mb-2 self-start">Dessinez le schéma de déverrouillage</Label>
                <PatternLock
                  value={form.unlockCode}
                  onChange={val => handleChange('unlockCode', val)}
                  mode="edit"
                />
              </div>
            )}

            {/* Service */}
            <div className="space-y-1.5">
              <Label htmlFor="service">Service *</Label>
              <select
                id="service"
                value={form.service}
                onChange={e => handleChange('service', e.target.value)}
                className={`w-full h-10 px-3 rounded-lg border bg-secondary text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${formErrors.service ? 'border-red-500' : 'border-border'}`}
              >
                <option value="">-- Choisir un service --</option>
                {SERVICES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              {form.service === 'Autre' && (
                <Input
                  placeholder="Précisez le service"
                  value={customService}
                  onChange={e => setCustomService(e.target.value)}
                  className="mt-2"
                />
              )}
              {formErrors.service && <p className="text-xs text-red-400">{formErrors.service}</p>}
            </div>

            {/* Prices */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="price">Prix de vente (€) *</Label>
                <Input
                  id="price"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={form.price}
                  onChange={e => handleChange('price', e.target.value)}
                  className={formErrors.price ? 'border-red-500' : ''}
                />
                {formErrors.price && <p className="text-xs text-red-400">{formErrors.price}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost">Coût / Prix achat (€)</Label>
                <Input
                  id="cost"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={form.cost}
                  onChange={e => handleChange('cost', e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="acompte">Acompte (€)</Label>
                <Input
                  id="acompte"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={form.acompte}
                  onChange={e => handleChange('acompte', e.target.value)}
                />
              </div>
              <div className="space-y-1.5 flex flex-col justify-end">
                <div className="p-2.5 rounded-lg bg-blue-900/20 border border-blue-800/30 text-xs flex justify-between items-center">
                  <span className="text-muted-foreground">{qrActive ? 'Reste à payer (client) :' : 'Reste :'}</span>
                  <span className="font-bold text-blue-400">
                    {((parseFloat(form.price) || 0) - (parseFloat(form.acompte) || 0) - (qrActive ? qrCheck.bonus : 0)).toFixed(2)} €
                  </span>
                </div>
              </div>
            </div>

            {/* Bonus réparation QualiRépar */}
            {form.type === 'Réparation' && (
              <div className={cn('rounded-xl border p-4 space-y-3', qrActive ? 'border-blue-500/40 bg-blue-500/5' : 'border-border')}>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <Recycle className="w-4 h-4 text-blue-400" /> Bonus réparation QualiRépar
                  </span>
                  <input
                    type="checkbox"
                    checked={qrActive}
                    onChange={e => toggleQr(e.target.checked)}
                    className="w-5 h-5 accent-blue-500"
                    aria-label="Appliquer le bonus QualiRépar"
                  />
                </label>
                {!qrActive ? (
                  <p className="text-xs text-muted-foreground">
                    Appareil hors garantie : le client paie {categoryOf(qrSettings, 'telephone')?.bonus ?? 25} € de moins (téléphone ou tablette),
                    l’éco-organisme rembourse la boutique.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="qr-cat" className="text-xs">Catégorie d’appareil</Label>
                        <select
                          id="qr-cat"
                          value={form.qualirepar_category || ''}
                          onChange={e => chooseQrCategory(e.target.value)}
                          className="w-full h-10 px-3 rounded-lg border border-border bg-secondary text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        >
                          {qrSettings.categories.map(c => (
                            <option key={c.id} value={c.id}>{c.label} ({c.bonus} €)</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-col justify-end">
                        <div className="p-2.5 rounded-lg bg-blue-900/20 border border-blue-800/30 text-xs flex justify-between items-center">
                          <span className="text-muted-foreground">Bonus déduit :</span>
                          <span className="font-bold text-blue-300">−{euroFr(qrCheck.bonus)}</span>
                        </div>
                      </div>
                    </div>
                    <ul className="space-y-1.5 text-xs">
                      {qrCheck.checks.map(c => (
                        <li key={c.key} className={cn('flex items-center gap-2', c.ok ? 'text-emerald-400' : 'text-orange-300')}>
                          {c.key === 'warranty' ? (
                            <input
                              type="checkbox"
                              checked={qrWarranty}
                              onChange={e => { setQrWarranty(e.target.checked); if (formErrors.qualirepar) setFormErrors(prev => ({ ...prev, qualirepar: '' })) }}
                              className="w-3.5 h-3.5 accent-emerald-500"
                              aria-label={c.label}
                            />
                          ) : c.ok ? <CheckCircle className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                          {c.label}
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {form.imei_photo_path && !pendingPhoto ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-400"><ImageIcon className="w-3.5 h-3.5" /> Photo de l’IMEI enregistrée</span>
                      ) : (
                        <label className={cn('inline-flex items-center gap-1.5 cursor-pointer rounded-lg border px-2.5 py-1.5 font-semibold', pendingPhoto ? 'border-emerald-500/40 text-emerald-400' : 'border-red-500/40 text-red-300')}>
                          <Camera className="w-3.5 h-3.5" />
                          {pendingPhoto ? `Photo prête : ${pendingPhoto.name || 'photo'}` : 'Ajouter la photo de l’IMEI (justificatif)'}
                          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => setPendingPhoto(e.target.files?.[0] || null)} />
                        </label>
                      )}
                      {qrSettings.label_number && <span className="text-muted-foreground">Label n° {qrSettings.label_number}</span>}
                    </div>
                  </>
                )}
                {formErrors.qualirepar && <p className="text-xs text-red-400">{formErrors.qualirepar}</p>}
              </div>
            )}

            {/* Profit Preview */}
            {form.price && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-900/20 border border-emerald-800/30 text-sm">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <span className="text-muted-foreground">Bénéfice estimé :</span>
                <span className="font-bold text-emerald-400">
                  {((parseFloat(form.price) || 0) - (parseFloat(form.cost) || 0)).toFixed(2)} €
                </span>
              </div>
            )}

            {/* Row 3 */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="paymentMethod">Mode de paiement</Label>
                <select
                  id="paymentMethod"
                  value={form.paymentMethod}
                  onChange={e => handleChange('paymentMethod', e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-border bg-secondary text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {PAYMENT_METHODS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="status">Statut</Label>
                <select
                  id="status"
                  value={form.status}
                  onChange={e => handleChange('status', e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-border bg-secondary text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes (optionnel)</Label>
              <textarea
                id="notes"
                placeholder="Notes supplémentaires..."
                value={form.notes}
                onChange={e => handleChange('notes', e.target.value)}
                rows={2}
                className="w-full px-3 py-2 rounded-lg border border-border bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none transition-all"
              />
            </div>

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" className="gap-2">
                {editingSale ? <><Edit className="w-4 h-4" /> Modifier</> : <><Plus className="w-4 h-4" /> Enregistrer</>}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {magicOpen && <MagicImei onClose={() => setMagicOpen(false)} onCreate={createFromImei} />}
      {photoSale && (
        <ImeiPhotoDialog
          sale={photoSale}
          onClose={() => setPhotoSale(null)}
          onChanged={() => fetchData({ silent: true })}
        />
      )}

      {/* View Pattern Modal */}
      <Dialog open={!!viewPattern} onOpenChange={() => setViewPattern(null)}>
        <DialogContent className="max-w-xs p-6 flex flex-col items-center gap-4">
          <DialogHeader className="w-full">
            <DialogTitle className="flex items-center gap-2 text-orange-400">
              <Smartphone className="w-5 h-5 text-orange-400" />
              Schéma Déverrouillage
            </DialogTitle>
          </DialogHeader>
          {viewPattern && (
            <PatternLock
              value={viewPattern}
              mode="view"
            />
          )}
          <Button onClick={() => setViewPattern(null)} className="w-full mt-2">
            Fermer
          </Button>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <Dialog open={!!confirmDeleteId} onOpenChange={() => setConfirmDeleteId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-400">
              <Trash2 className="w-5 h-5" />
              Confirmer la suppression
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            Êtes-vous sûr de vouloir supprimer cette vente ? Cette action est irréversible.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmDeleteId(null)}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={() => handleDelete(confirmDeleteId)} className="gap-2">
              <Trash2 className="w-4 h-4" />
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  )
}
