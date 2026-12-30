// Grille tarifaire en cache pour les factures, devis et l'assistant.
import { loadPrestations, norm } from './prestations'

let gridPromise = null
export const loadGrid = () => {
  if (!gridPromise) gridPromise = loadPrestations().catch((e) => { gridPromise = null; throw e })
  return gridPromise
}

// « Écran OLED iPhone 13 », « Batterie Samsung Galaxy S21 »
export function deviceLabel(d) {
  if (!d) return ''
  if (!d.brand || d.brand === 'Apple' || norm(d.name).startsWith(norm(d.brand))) return d.name
  return `${d.brand} ${d.name}`
}
