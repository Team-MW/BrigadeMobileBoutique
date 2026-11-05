// Date du jour au format YYYY-MM-DD en heure locale (toISOString() est en UTC : entre minuit et 1-2h il donnerait la veille)
export function localToday(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
