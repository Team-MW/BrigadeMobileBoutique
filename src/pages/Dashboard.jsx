// Tableau de bord : chiffres réels du suivi des ventes (historique Excel compris),
// comparés à la période précédente de même longueur.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import {
  TrendingUp, TrendingDown, Minus, Wrench, ShoppingBag, CheckCircle, Smartphone,
  Info, Sparkles, ArrowRight, Table2, BarChart3, Clock,
} from 'lucide-react'
import { useShop } from '@/context/ShopContext'
import Header from '@/components/Header'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { euro, todayIso } from '@/lib/documents'
import { openAssistant } from '@/lib/assistant'
import {
  PERIODS, periodRange, summarize, delta, breakdown, byWeekday, monthlySeries,
  modelLabel, serviceLabel, technicianLabel, paymentLabel, originLabel, typeLabel,
} from '@/lib/salesStats'

// Couleurs des graphiques (validées sur le fond sombre #020a1c) : bleu = période en cours,
// bleu foncé = même mois l'année précédente. Le texte garde les couleurs du thème.
const C_CUR = '#338ced'
const C_PREV = '#1757ac'
const C_GRID = '#1e293b'
const C_AXIS = '#94a3b8'

const n0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const euro0 = (v) => `${n0.format(Math.round(v))} €`
const pct = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)} %`

const ASK = [
  'Analyse les ventes de ce mois et compare avec le mois dernier',
  'Quelles réparations rapportent le plus cette année ?',
  'Qu’est-ce qui reste à encaisser ?',
  'Quelles pièces faut-il recommander ?',
]

function Delta({ value, partial, compare }) {
  if (partial) return <p className="mt-2 text-xs text-muted-foreground">Pas de comparaison : historique incomplet</p>
  if (value === null || value === undefined) return compare ? <p className="mt-2 text-xs text-muted-foreground">Rien sur la période de comparaison</p> : null
  const flat = Math.abs(value) < 0.005
  const up = value > 0
  const Icon = flat ? Minus : up ? TrendingUp : TrendingDown
  return (
    <p className="mt-2 flex items-center gap-1 text-xs">
      <span className={`inline-flex items-center gap-1 font-semibold ${flat ? 'text-muted-foreground' : up ? 'text-[#53c556]' : 'text-red-400'}`}>
        <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {flat ? 'Stable' : pct(value)}
      </span>
      <span className="text-muted-foreground">{compare}</span>
    </p>
  )
}

function Kpi({ label, value, hint, children, hero = false }) {
  return (
    <Card className={hero ? 'sm:col-span-2 xl:col-span-1' : ''}>
      <CardContent className="p-5">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <p className={`${hero ? 'text-4xl md:text-5xl' : 'text-2xl'} font-bold text-foreground mt-1 leading-tight`}>{value}</p>
        {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
        {children}
      </CardContent>
    </Card>
  )
}

// Barres horizontales fines : libellé, valeur au bout, détail au survol.
function BarList({ items, value, detail, empty = 'Aucune donnée sur la période.', limit = 6 }) {
  if (!items.length) return <p className="text-sm text-muted-foreground py-6 text-center">{empty}</p>
  const shown = items.slice(0, limit)
  const max = Math.max(...shown.map((i) => Math.abs(value.of(i))), 1)
  return (
    <ul className="space-y-3">
      {shown.map((it) => (
        <li key={it.key} title={detail ? detail(it) : undefined}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-foreground">{it.label}</span>
            <span className="shrink-0 font-semibold text-foreground tabular-nums">{value.format(it)}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-r-[4px] bg-[hsl(var(--muted)/0.6)]">
            <div className="h-full rounded-r-[4px]" style={{ width: `${Math.max(2, (Math.abs(value.of(it)) / max) * 100)}%`, background: C_CUR }} />
          </div>
          {detail && <p className="mt-1 text-[11px] text-muted-foreground">{detail(it)}</p>}
        </li>
      ))}
      {items.length > limit && <li className="text-xs text-muted-foreground">+ {items.length - limit} autre{items.length - limit > 1 ? 's' : ''}</li>}
    </ul>
  )
}

function MonthTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const m = payload[0].payload
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-xl">
      <p className="font-semibold text-foreground mb-1">{m.fullLabel}{m.partial ? ' (en cours)' : ''}</p>
      <p className="flex items-center gap-2 text-foreground"><span className="w-2 h-2 rounded-sm" style={{ background: C_CUR }} />{euro(m.ca)} · {m.count} vente{m.count > 1 ? 's' : ''}</p>
      {m.caPrev != null && <p className="flex items-center gap-2 text-muted-foreground mt-0.5"><span className="w-2 h-2 rounded-sm" style={{ background: C_PREV }} />Un an avant : {euro(m.caPrev)}</p>}
    </div>
  )
}

function DayTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-xl">
      <p className="font-semibold text-foreground">{d.day} : {euro(d.avg)} en moyenne</p>
      <p className="text-muted-foreground">{d.openDays} jour{d.openDays > 1 ? 's' : ''} avec des ventes · {euro(d.total)} au total</p>
    </div>
  )
}

export default function Dashboard() {
  const { sales, updateSale, loading } = useShop()
  const [period, setPeriod] = useState('month')
  const [today] = useState(todayIso)
  const [monthView, setMonthView] = useState('chart')

  const firstDate = useMemo(() => sales.reduce((min, s) => (s.date && (!min || s.date < min) ? s.date : min), ''), [sales])
  const range = useMemo(() => periodRange(period, today, firstDate), [period, today, firstDate])
  const cur = useMemo(() => summarize(sales, range.from, range.to), [sales, range])
  const prev = useMemo(() => (range.prevFrom ? summarize(sales, range.prevFrom, range.prevTo) : null), [sales, range])
  const months = useMemo(() => monthlySeries(sales, today), [sales, today])
  const groups = useMemo(() => ({
    services: breakdown(cur.rows, serviceLabel),
    models: breakdown(cur.rows, (s) => modelLabel(s.phone), { sortBy: 'count' }),
    team: breakdown(cur.rows, technicianLabel),
    payments: breakdown(cur.rows, paymentLabel),
    origins: breakdown(cur.rows, originLabel, { sortBy: 'count' }),
    types: breakdown(cur.rows, typeLabel),
    days: byWeekday(cur.rows),
  }), [cur])
  const pending = useMemo(() => sales.filter((s) => s.status && s.status !== 'Terminé'), [sales])
  const recent = sales.slice(0, 6)

  const cmp = prev && !range.prevPartial
  const unknownPay = groups.payments.find((p) => p.label === 'Non précisé')
  const knownOrigin = groups.origins.reduce((t, o) => t + o.count, 0)
  const marginReliable = cur.count > 0 && cur.costCoverage >= 0.8
  const hasDays = groups.days.some((d) => d.openDays > 0)
  const hasPrevYear = months.some((m) => m.caPrev != null)

  return (
    <div className="flex-1 flex flex-col min-h-screen overflow-y-auto">
      <Header title="Tableau de Bord" subtitle="Vue d'ensemble de votre boutique" />

      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center space-y-4 animate-pulse">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
          <p className="text-muted-foreground font-medium">Récupération des données cloud...</p>
        </div>
      ) : (
        <main className="flex-1 p-4 md:p-6 space-y-6 animate-fade-in">

          {/* Période + dépôt client */}
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1" role="tablist" aria-label="Période">
                {PERIODS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    role="tab"
                    aria-selected={period === p.key}
                    onClick={() => setPeriod(p.key)}
                    className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${period === p.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--accent))]'}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground"><span className="text-foreground font-medium">{range.label}</span>{range.compare && <> · comparé à {range.compare.replace(/^vs /, '')}</>}</p>
            </div>
            <Link
              to="/depot"
              className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-xl font-bold shadow-lg shadow-black/30 transition-transform hover:scale-[1.03] active:scale-95"
            >
              <Smartphone className="w-5 h-5" />
              Nouveau Dépôt Client
            </Link>
          </div>

          {/* Indicateurs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Kpi label="Chiffre d’affaires TTC" value={euro(cur.ca)} hero
              hint={marginReliable ? `Marge brute ${euro(cur.margin)} (${Math.round(cur.marginRate * 100)} %)` : undefined}>
              <Delta value={cmp ? delta(cur.ca, prev.ca) : null} partial={range.prevPartial} compare={cmp ? `${range.compare} (${euro0(prev.ca)})` : range.compare} />
            </Kpi>
            <Kpi label="Ventes" value={n0.format(cur.count)} hint={`dont ${cur.repairs} réparation${cur.repairs > 1 ? 's' : ''}`}>
              <Delta value={cmp ? delta(cur.count, prev.count) : null} partial={range.prevPartial} compare={cmp ? `${range.compare} (${prev.count})` : range.compare} />
            </Kpi>
            <Kpi label="Panier moyen" value={euro(cur.avg)} hint="par vente">
              <Delta value={cmp && prev.count ? delta(cur.avg, prev.avg) : null} partial={range.prevPartial} compare={cmp ? `${range.compare} (${euro0(prev.avg)})` : range.compare} />
            </Kpi>
            <Kpi label="À terminer" value={n0.format(pending.length)} hint="ventes en cours ou en attente (toutes dates)">
              <Link to="/ventes" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                Ouvrir le suivi des ventes <ArrowRight className="w-3 h-3" />
              </Link>
            </Kpi>
          </div>

          {!marginReliable && cur.count > 0 && (
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
              La marge n’est pas affichée : le coût des pièces n’est saisi que sur {cur.withCost} vente{cur.withCost > 1 ? 's' : ''} sur {cur.count}.
              Renseignez-le dans le suivi des ventes pour la voir ici.
            </p>
          )}

          {/* CA par mois + répartition par activité */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Card className="xl:col-span-2">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">Chiffre d’affaires par mois</CardTitle>
                    <CardDescription>12 derniers mois, mois en cours compris</CardDescription>
                  </div>
                  <div className="inline-flex rounded-lg border border-border p-0.5" aria-label="Affichage">
                    <button type="button" onClick={() => setMonthView('chart')} title="Graphique" aria-pressed={monthView === 'chart'}
                      className={`p-1.5 rounded-md ${monthView === 'chart' ? 'bg-[hsl(var(--accent))] text-foreground' : 'text-muted-foreground'}`}><BarChart3 className="w-4 h-4" /></button>
                    <button type="button" onClick={() => setMonthView('table')} title="Tableau" aria-pressed={monthView === 'table'}
                      className={`p-1.5 rounded-md ${monthView === 'table' ? 'bg-[hsl(var(--accent))] text-foreground' : 'text-muted-foreground'}`}><Table2 className="w-4 h-4" /></button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 pt-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: C_CUR }} />Chiffre d’affaires du mois</span>
                  {hasPrevYear && <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: C_PREV }} />Même mois, un an avant</span>}
                </div>
              </CardHeader>
              <CardContent>
                {monthView === 'chart' ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={months} barGap={2} barCategoryGap="22%" margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={C_GRID} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: C_AXIS }} tickLine={false} axisLine={{ stroke: '#334155' }} />
                      <YAxis tick={{ fontSize: 11, fill: C_AXIS }} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => euro0(v)} />
                      <Tooltip content={<MonthTooltip />} cursor={{ fill: '#1e293b', fillOpacity: 0.55 }} />
                      {hasPrevYear && <Bar dataKey="caPrev" name="Un an avant" fill={C_PREV} radius={[4, 4, 0, 0]} maxBarSize={14} />}
                      <Bar dataKey="ca" name="Chiffre d’affaires" fill={C_CUR} radius={[4, 4, 0, 0]} maxBarSize={hasPrevYear ? 14 : 24} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-muted-foreground border-b border-border">
                          <th className="py-2 pr-3 font-medium">Mois</th>
                          <th className="py-2 pr-3 font-medium text-right">CA TTC</th>
                          <th className="py-2 pr-3 font-medium text-right">Ventes</th>
                          <th className="py-2 pr-3 font-medium text-right">Panier moyen</th>
                          <th className="py-2 font-medium text-right">Un an avant</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {[...months].reverse().map((m) => (
                          <tr key={m.key} className="border-b border-[hsl(var(--border)/0.5)]">
                            <td className="py-2 pr-3 text-foreground">{m.fullLabel}{m.partial ? ' (en cours)' : ''}</td>
                            <td className="py-2 pr-3 text-right font-semibold text-foreground">{euro(m.ca)}</td>
                            <td className="py-2 pr-3 text-right text-foreground">{m.count}</td>
                            <td className="py-2 pr-3 text-right text-foreground">{m.count ? euro(m.ca / m.count) : '—'}</td>
                            <td className="py-2 text-right text-muted-foreground">{m.caPrev != null ? euro(m.caPrev) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Par activité</CardTitle>
                <CardDescription>Chiffre d’affaires de la période</CardDescription>
              </CardHeader>
              <CardContent>
                <BarList items={groups.types} limit={7}
                  value={{ of: (i) => i.ca, format: (i) => euro0(i.ca) }}
                  detail={(i) => `${i.count} vente${i.count > 1 ? 's' : ''} · ${Math.round(i.share * 100)} % du CA`} />
              </CardContent>
            </Card>
          </div>

          {/* Prestations, modèles, jours */}
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Prestations qui rapportent le plus</CardTitle>
                <CardDescription>Libellés du suivi des ventes</CardDescription>
              </CardHeader>
              <CardContent>
                <BarList items={groups.services}
                  value={{ of: (i) => i.ca, format: (i) => euro0(i.ca) }}
                  detail={(i) => `${i.count} fois · panier ${euro0(i.ca / i.count)}`} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Modèles les plus traités</CardTitle>
                <CardDescription>Nombre de ventes et réparations</CardDescription>
              </CardHeader>
              <CardContent>
                <BarList items={groups.models} empty="Aucun modèle renseigné sur la période."
                  value={{ of: (i) => i.count, format: (i) => `${i.count}` }}
                  detail={(i) => `${euro0(i.ca)} de CA`} />
              </CardContent>
            </Card>

            <Card className="lg:col-span-2 xl:col-span-1">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Jours les plus forts</CardTitle>
                <CardDescription>CA moyen par jour d’ouverture</CardDescription>
              </CardHeader>
              <CardContent>
                {hasDays ? (
                  <ResponsiveContainer width="100%" height={230}>
                    <BarChart data={groups.days} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={C_GRID} />
                      <XAxis dataKey="day" tick={{ fontSize: 11, fill: C_AXIS }} tickLine={false} axisLine={{ stroke: '#334155' }} />
                      <YAxis tick={{ fontSize: 11, fill: C_AXIS }} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => euro0(v)} />
                      <Tooltip content={<DayTooltip />} cursor={{ fill: '#1e293b', fillOpacity: 0.55 }} />
                      <Bar dataKey="avg" name="CA moyen" fill={C_CUR} radius={[4, 4, 0, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : <p className="text-sm text-muted-foreground py-6 text-center">Aucune vente sur la période.</p>}
              </CardContent>
            </Card>
          </div>

          {/* Équipe, paiements, origine */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Équipe</CardTitle>
                <CardDescription>CA par technicien ou vendeur</CardDescription>
              </CardHeader>
              <CardContent>
                <BarList items={groups.team} empty="Technicien non renseigné sur la période."
                  value={{ of: (i) => i.ca, format: (i) => euro0(i.ca) }}
                  detail={(i) => `${i.count} vente${i.count > 1 ? 's' : ''}`} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Modes de paiement</CardTitle>
                <CardDescription>Part du chiffre d’affaires</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <BarList items={groups.payments} limit={5}
                  value={{ of: (i) => i.ca, format: (i) => `${Math.round(i.share * 100)} %` }}
                  detail={(i) => `${euro0(i.ca)} · ${i.count} vente${i.count > 1 ? 's' : ''}`} />
                {unknownPay && unknownPay.share > 0.15 && (
                  <p className="text-[11px] text-muted-foreground">« Non précisé » : surtout l’historique Excel. Les ventes encaissées en caisse ont toujours leur mode de paiement.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Comment les clients nous connaissent</CardTitle>
                <CardDescription>{cur.count ? `Renseigné sur ${knownOrigin} vente${knownOrigin > 1 ? 's' : ''} sur ${cur.count}` : 'Origine des clients'}</CardDescription>
              </CardHeader>
              <CardContent>
                <BarList items={groups.origins} empty="Origine non renseignée sur la période."
                  value={{ of: (i) => i.count, format: (i) => `${i.count}` }}
                  detail={(i) => `${euro0(i.ca)} de CA`} />
              </CardContent>
            </Card>
          </div>

          {/* Dernières ventes + assistant */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Card className="xl:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Dernières ventes</CardTitle>
                <CardDescription>Les plus récentes du suivi</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1">
                {recent.map((sale) => (
                  <div key={sale.id} className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-8 h-8 shrink-0 rounded-lg flex items-center justify-center ${sale.type === 'Réparation' ? 'bg-violet-600/20' : 'bg-amber-600/20'}`}>
                        {sale.type === 'Réparation' ? <Wrench className="w-4 h-4 text-violet-400" /> : <ShoppingBag className="w-4 h-4 text-amber-400" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{sale.client || 'Client'}</p>
                        <p className="text-xs text-muted-foreground truncate">{[modelLabel(sale.phone), sale.service].filter(Boolean).join(' · ')}</p>
                      </div>
                    </div>
                    <div className="text-right flex flex-col items-end gap-1 shrink-0">
                      <p className="text-sm font-bold text-foreground">{euro(sale.price)}</p>
                      <div className="flex items-center gap-2">
                        {sale.status !== 'Terminé' && (
                          <button type="button" onClick={() => updateSale(sale.id, { status: 'Terminé' })}
                            className="p-1 rounded-md hover:bg-green-500/20 text-green-400 transition-colors" title="Marquer terminé">
                            <CheckCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <Badge variant={sale.status === 'Terminé' ? 'success' : sale.status === 'En cours' ? 'warning' : 'secondary'} className="text-xs">
                          {sale.status === 'En attente' && sale.type === 'Réparation' ? <><Clock className="w-3 h-3 mr-1 inline" />Dépôt</> : sale.status}
                        </Badge>
                      </div>
                    </div>
                  </div>
                ))}
                {!recent.length && <p className="text-sm text-muted-foreground py-6 text-center">Aucune vente pour l’instant.</p>}
              </CardContent>
            </Card>

            <Card className="border-[hsl(var(--primary)/0.35)]">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" /> Demandez à l’assistant</CardTitle>
                <CardDescription>Il lit les ventes, la grille de prix, le stock, les factures et les devis.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {ASK.map((q) => (
                  <button key={q} type="button" onClick={() => openAssistant(q)}
                    className="text-left text-sm rounded-xl border border-border px-3 py-2.5 text-foreground hover:bg-[hsl(var(--accent))] transition-colors">
                    {q}
                  </button>
                ))}
              </CardContent>
            </Card>
          </div>
        </main>
      )}
    </div>
  )
}
