import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowUpDown,
  BarChart3,
  Check,
  ClipboardCopy,
  Database,
  Download,
  Eye,
  Filter,
  Globe,
  HardDrive,
  Laptop,
  MapPin,
  MessageCircle,
  RefreshCw,
  Search,
  Sheet,
  Smartphone,
  Tablet,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react'
import {
  AnalyticsEvent,
  AnalyticsEventType,
  AnalyticsPreferences,
  SiteConfig,
} from '../types'
import {
  EVENT_LABELS,
  buildDailyRows,
  buildEventsRows,
  buildTsv,
  clearAnalyticsRemote,
  clearLocalAnalyticsEvents,
  deleteAnalyticsEventRemote,
  deleteLocalAnalyticsEvent,
  exportDailySummaryToCsv,
  exportEventsToCsv,
  fetchAnalyticsEvents,
  getAnalyticsPreferences,
  setAnalyticsPreferences,
  summarizeAnalytics,
} from '../lib/analytics'

interface AnalyticsPanelProps {
  config: SiteConfig
  onUpdateConfig: (next: SiteConfig) => void
  onNotify: (msg: string) => void
}

type DaysRange = 7 | 30 | 90 | 'all'
type SheetTab = 'events' | 'daily'
type SortKey = 'createdAt' | 'type' | 'label' | 'source' | 'device' | 'location'

const DEVICE_COLORS: Record<string, string> = {
  Mobile: '#F36B21',
  Desktop: '#38BDF8',
  Tablet: '#A78BFA',
}

const EVENT_BADGE_CLASSES: Record<AnalyticsEventType, string> = {
  pageview: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
  section_view: 'bg-white/10 text-[#D4D4D4] border-white/15',
  project_view: 'bg-purple-500/15 text-purple-300 border-purple-500/25',
  creative_view: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
  quote_open: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
  quote_submit: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  whatsapp_click: 'bg-[#F36B21]/20 text-[#F36B21] border-[#F36B21]/30',
  email_click: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25',
  phone_click: 'bg-teal-500/15 text-teal-300 border-teal-500/25',
  social_click: 'bg-pink-500/15 text-pink-300 border-pink-500/25',
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  config,
  onUpdateConfig,
  onNotify,
}) => {
  const [days, setDays] = useState<DaysRange>(30)
  const [events, setEvents] = useState<AnalyticsEvent[]>([])
  const [dataSource, setDataSource] = useState<'mongodb' | 'local'>('local')
  const [loading, setLoading] = useState(false)
  const [prefs, setPrefs] = useState<AnalyticsPreferences>(() => getAnalyticsPreferences())

  // Spreadsheet view state
  const [sheetTab, setSheetTab] = useState<SheetTab>('events')
  const [searchQuery, setSearchQuery] = useState('')
  const [filterType, setFilterType] = useState<string>('all')
  const [filterSource, setFilterSource] = useState<string>('all')
  const [filterDevice, setFilterDevice] = useState<string>('all')
  const [sortKey, setSortKey] = useState<SortKey>('createdAt')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [visibleRows, setVisibleRows] = useState(30)
  const [confirmClear, setConfirmClear] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Chart hover state
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null)

  // Optional GA4 ID input
  const [ga4Input, setGa4Input] = useState(config.ga4MeasurementId || '')

  useEffect(() => {
    setGa4Input(config.ga4MeasurementId || '')
  }, [config.ga4MeasurementId])

  const loadData = useCallback(async (range: DaysRange) => {
    setLoading(true)
    try {
      const result = await fetchAnalyticsEvents(range)
      setEvents(result.events)
      setDataSource(result.source)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData(days)
  }, [days, loadData])

  const summary = useMemo(() => summarizeAnalytics(events, days), [events, days])

  const availableSources = useMemo(() => {
    const set = new Set<string>()
    events.forEach((e) => set.add(e.source || 'Direto'))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [events])

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const matched = events.filter((e) => {
      if (filterType !== 'all' && e.type !== filterType) return false
      if (filterSource !== 'all' && (e.source || 'Direto') !== filterSource) return false
      if (filterDevice !== 'all' && e.device !== filterDevice) return false
      if (q) {
        const hay = `${EVENT_LABELS[e.type] || ''} ${e.label || ''} ${e.source || ''} ${
          e.city || ''
        } ${e.country || ''} ${e.utmCampaign || ''} ${e.path || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const sorted = [...matched].sort((a, b) => {
      let cmp = 0
      switch (sortKey) {
        case 'createdAt':
          cmp = a.createdAt.localeCompare(b.createdAt)
          break
        case 'type':
          cmp = (EVENT_LABELS[a.type] || a.type).localeCompare(EVENT_LABELS[b.type] || b.type)
          break
        case 'label':
          cmp = (a.label || '').localeCompare(b.label || '')
          break
        case 'source':
          cmp = (a.source || '').localeCompare(b.source || '')
          break
        case 'device':
          cmp = (a.device || '').localeCompare(b.device || '')
          break
        case 'location': {
          const la = `${a.city || ''} ${a.country || ''}`.trim()
          const lb = `${b.city || ''} ${b.country || ''}`.trim()
          cmp = la.localeCompare(lb)
          break
        }
      }
      return sortDir === 'asc' ? cmp : -cmp
    })

    return sorted
  }, [events, filterType, filterSource, filterDevice, searchQuery, sortKey, sortDir])

  const displayedEvents = filteredEvents.slice(0, visibleRows)

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'createdAt' ? 'desc' : 'asc')
    }
  }

  const handleTogglePref = (field: keyof AnalyticsPreferences) => {
    const next = { ...prefs, [field]: !prefs[field] }
    setPrefs(next)
    setAnalyticsPreferences(next)
    onNotify(
      field === 'enabled'
        ? next.enabled
          ? 'Monitorização de acessos activada.'
          : 'Monitorização de acessos pausada.'
        : next.ignoreAdmin
        ? 'As suas visitas como Admin serão ignoradas.'
        : 'As suas visitas como Admin voltaram a ser contabilizadas.'
    )
  }

  const handleDeleteRow = async (id: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== id))
    deleteLocalAnalyticsEvent(id)
    if (dataSource === 'mongodb') {
      await deleteAnalyticsEventRemote(id)
    }
    onNotify('Registo removido da planilha.')
  }

  const handleClearAll = async () => {
    setEvents([])
    clearLocalAnalyticsEvents()
    if (dataSource === 'mongodb') {
      await clearAnalyticsRemote()
    }
    setConfirmClear(false)
    onNotify('Todos os registos de analytics foram limpos.')
  }

  const handleCopyTsv = async (mode: 'events' | 'daily') => {
    const rows =
      mode === 'events' ? buildEventsRows(filteredEvents) : buildDailyRows(summary.daily)
    const tsv = buildTsv(rows)
    try {
      await navigator.clipboard.writeText(tsv)
      setCopiedKey(mode)
      setTimeout(() => setCopiedKey((c) => (c === mode ? null : c)), 2500)
      onNotify(
        mode === 'events'
          ? 'Registos copiados — cole (Ctrl+V) no Google Sheets ou Excel.'
          : 'Resumo diário copiado — cole (Ctrl+V) no Google Sheets ou Excel.'
      )
    } catch {
      onNotify('Não foi possível copiar automaticamente. Use a exportação CSV.')
    }
  }

  const handleSaveGa4 = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = ga4Input.trim().toUpperCase()
    if (clean && !/^G-[A-Z0-9]{6,}$/.test(clean)) {
      onNotify('Formato inválido. Use o formato G-XXXXXXXXXX.')
      return
    }
    onUpdateConfig({ ...config, ga4MeasurementId: clean || undefined })
    onNotify(clean ? `Google Analytics 4 (${clean}) guardado.` : 'ID do Google Analytics 4 removido.')
  }

  // Daily chart geometry
  const dailyData = summary.daily
  const chartW = 720
  const chartH = 220
  const padL = 36
  const padR = 16
  const padT = 18
  const padB = 34
  const plotW = chartW - padL - padR
  const plotH = chartH - padT - padB
  const maxVal = Math.max(
    4,
    ...dailyData.map((d) => Math.max(d.pageviews, d.uniqueVisitors))
  )
  const xStep = dailyData.length > 1 ? plotW / (dailyData.length - 1) : 0
  const getX = (idx: number) =>
    dailyData.length <= 1 ? padL + plotW / 2 : padL + idx * xStep
  const getY = (val: number) => padT + plotH - (val / maxVal) * plotH

  const pvLinePath = dailyData
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(d.pageviews).toFixed(1)}`)
    .join(' ')
  const pvAreaPath =
    dailyData.length > 0
      ? `${pvLinePath} L ${getX(dailyData.length - 1).toFixed(1)} ${(padT + plotH).toFixed(
          1
        )} L ${getX(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : ''
  const uvLinePath = dailyData
    .map(
      (d, i) =>
        `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(d.uniqueVisitors).toFixed(1)}`
    )
    .join(' ')

  const xLabelInterval = Math.max(1, Math.ceil(dailyData.length / 8))

  // Donut chart geometry
  const deviceTotal = summary.devices.reduce((s, d) => s + d.count, 0) || 1
  const radius = 56
  const circumference = 2 * Math.PI * radius
  let cumulativeOffset = 0

  // Daily totals row for spreadsheet footer
  const dailyTotals = useMemo(() => {
    const t = summary.daily.reduce(
      (acc, d) => ({
        pageviews: acc.pageviews + d.pageviews,
        uniqueVisitors: acc.uniqueVisitors + d.uniqueVisitors,
        interactions: acc.interactions + d.interactions,
        projectViews: acc.projectViews + d.projectViews,
        whatsappClicks: acc.whatsappClicks + d.whatsappClicks,
        quoteOpens: acc.quoteOpens + d.quoteOpens,
        quoteSubmits: acc.quoteSubmits + d.quoteSubmits,
      }),
      {
        pageviews: 0,
        uniqueVisitors: 0,
        interactions: 0,
        projectViews: 0,
        whatsappClicks: 0,
        quoteOpens: 0,
        quoteSubmits: 0,
      }
    )
    const base = t.pageviews > 0 ? t.pageviews : t.uniqueVisitors
    const rate = base > 0 ? Math.round(((t.quoteSubmits + t.whatsappClicks) / base) * 1000) / 10 : 0
    return { ...t, conversionRate: rate }
  }, [summary.daily])

  // Conversion funnel
  const funnelSteps = [
    {
      label: 'Visitas ao Site',
      count: summary.pageviews,
      color: 'bg-sky-500',
    },
    {
      label: 'Portefólio / Projectos Vistos',
      count: summary.projectViews,
      color: 'bg-purple-500',
    },
    {
      label: 'Abriram Orçamento',
      count: summary.quoteOpens,
      color: 'bg-amber-500',
    },
    {
      label: 'Pedidos / WhatsApp',
      count: summary.quoteSubmits + summary.whatsappClicks,
      color: 'bg-[#F36B21]',
    },
  ]
  const funnelMax = Math.max(1, ...funnelSteps.map((s) => s.count))

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#171717] p-4">
        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 7, label: '7 dias' },
            { id: 30, label: '30 dias' },
            { id: 90, label: '90 dias' },
            { id: 'all', label: 'Todo período' },
          ] as Array<{ id: DaysRange; label: string }>).map((opt) => (
            <button
              key={String(opt.id)}
              type="button"
              onClick={() => setDays(opt.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                days === opt.id
                  ? 'bg-[#F36B21] text-white'
                  : 'bg-[#0B0B0B] text-[#A6A6A6] hover:text-white border border-white/10'
              }`}
            >
              {opt.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => loadData(days)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0B0B0B] px-3 py-1.5 text-xs font-semibold text-white hover:border-[#F36B21] transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${
              dataSource === 'mongodb'
                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/15 text-amber-300'
            }`}
          >
            {dataSource === 'mongodb' ? (
              <Database className="h-3 w-3" />
            ) : (
              <HardDrive className="h-3 w-3" />
            )}
            <span>{dataSource === 'mongodb' ? 'MongoDB Atlas (Tempo Real)' : 'Dados Locais (Preview)'}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleTogglePref('enabled')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
              prefs.enabled
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-white/15 bg-[#0B0B0B] text-[#A6A6A6]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${prefs.enabled ? 'bg-emerald-400' : 'bg-white/30'}`}
            />
            <span>Tracking {prefs.enabled ? 'Activo' : 'Pausado'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleTogglePref('ignoreAdmin')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
              prefs.ignoreAdmin
                ? 'border-[#F36B21]/40 bg-[#F36B21]/10 text-[#F36B21]'
                : 'border-white/15 bg-[#0B0B0B] text-[#A6A6A6]'
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>{prefs.ignoreAdmin ? 'Ignorando Admin' : 'Contar Admin'}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {[
          {
            label: 'Visitas (Pageviews)',
            value: summary.pageviews,
            sub: `${summary.sessions} sessões registadas`,
            icon: <Activity className="h-4 w-4 text-sky-400" />,
          },
          {
            label: 'Visitantes Únicos',
            value: summary.uniqueVisitors,
            sub: `${summary.sources[0]?.name || 'Direto'} é a principal origem`,
            icon: <Users className="h-4 w-4 text-emerald-400" />,
          },
          {
            label: 'Projectos & Criativos',
            value: summary.projectViews + summary.creativeViews,
            sub: `${summary.projectViews} projectos • ${summary.creativeViews} artes`,
            icon: <BarChart3 className="h-4 w-4 text-purple-400" />,
          },
          {
            label: 'Cliques WhatsApp',
            value: summary.whatsappClicks,
            sub: `${summary.contactClicks} interacções de contacto`,
            icon: <MessageCircle className="h-4 w-4 text-[#F36B21]" />,
          },
          {
            label: 'Taxa de Conversão',
            value: `${summary.conversionRate.toFixed(1)}%`,
            sub: `${summary.quoteSubmits} orçamentos enviados`,
            icon: <TrendingUp className="h-4 w-4 text-amber-400" />,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-white/10 bg-[#171717] p-5 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#A6A6A6]">{kpi.label}</p>
              {kpi.icon}
            </div>
            <p className="mt-2 font-display text-3xl font-extrabold text-white">{kpi.value}</p>
            <p className="mt-1 text-[11px] text-[#A6A6A6] truncate">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Row 1: Daily Line/Area Chart + Devices Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-xl border border-white/10 bg-[#171717] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                Evolução de Acessos
              </h2>
              <p className="text-[11px] text-[#A6A6A6]">
                Visitas totais e visitantes únicos por dia
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-[#E5E5E5]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F36B21]" />
                Visitas
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#E5E5E5]">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                Visitantes únicos
              </span>
            </div>
          </div>

          {dailyData.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center rounded-lg border border-dashed border-white/10 text-xs text-[#A6A6A6]">
              Ainda sem dados de visitas no período seleccionado.
            </div>
          ) : (
            <div className="relative">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-auto overflow-visible"
                onMouseLeave={() => setHoveredDayIdx(null)}
              >
                <defs>
                  <linearGradient id="blvrsPvGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F36B21" stopOpacity="0.38" />
                    <stop offset="100%" stopColor="#F36B21" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padT + plotH - t * plotH
                  const val = Math.round(t * maxVal)
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={chartW - padR}
                        y1={y}
                        y2={y}
                        stroke="rgba(255,255,255,0.08)"
                        strokeDasharray={t === 0 ? undefined : '4 4'}
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="#777"
                        fontSize="10"
                      >
                        {val}
                      </text>
                    </g>
                  )
                })}

                {/* Area & Lines */}
                {pvAreaPath && <path d={pvAreaPath} fill="url(#blvrsPvGrad)" />}
                {pvLinePath && (
                  <path
                    d={pvLinePath}
                    fill="none"
                    stroke="#F36B21"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {uvLinePath && (
                  <path
                    d={uvLinePath}
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2"
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* X-axis labels */}
                {dailyData.map((d, idx) => {
                  const showLabel =
                    idx === 0 || idx === dailyData.length - 1 || idx % xLabelInterval === 0
                  if (!showLabel) return null
                  return (
                    <text
                      key={d.dateKey}
                      x={getX(idx)}
                      y={chartH - 10}
                      textAnchor="middle"
                      fill="#888"
                      fontSize="10"
                    >
                      {d.dateLabel}
                    </text>
                  )
                })}

                {/* Hover Guide & Dots */}
                {hoveredDayIdx !== null && dailyData[hoveredDayIdx] && (
                  <g>
                    <line
                      x1={getX(hoveredDayIdx)}
                      x2={getX(hoveredDayIdx)}
                      y1={padT}
                      y2={padT + plotH}
                      stroke="rgba(255,255,255,0.25)"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={getX(hoveredDayIdx)}
                      cy={getY(dailyData[hoveredDayIdx].pageviews)}
                      r="5"
                      fill="#F36B21"
                      stroke="#0B0B0B"
                      strokeWidth="2"
                    />
                    <circle
                      cx={getX(hoveredDayIdx)}
                      cy={getY(dailyData[hoveredDayIdx].uniqueVisitors)}
                      r="4"
                      fill="#38BDF8"
                      stroke="#0B0B0B"
                      strokeWidth="2"
                    />
                  </g>
                )}

                {/* Invisible hover zones */}
                {dailyData.map((d, idx) => {
                  const colW = dailyData.length > 1 ? Math.max(12, xStep) : plotW
                  return (
                    <rect
                      key={`hit-${d.dateKey}`}
                      x={getX(idx) - colW / 2}
                      y={padT}
                      width={colW}
                      height={plotH}
                      fill="transparent"
                      onMouseEnter={() => setHoveredDayIdx(idx)}
                    />
                  )
                })}
              </svg>

              {hoveredDayIdx !== null && dailyData[hoveredDayIdx] && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0B0B0B] px-3.5 py-2 text-[11px]">
                  <span className="font-bold text-white">
                    {dailyData[hoveredDayIdx].dateKey}
                  </span>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-[#F36B21] font-semibold">
                      {dailyData[hoveredDayIdx].pageviews} visitas
                    </span>
                    <span className="text-sky-400 font-semibold">
                      {dailyData[hoveredDayIdx].uniqueVisitors} únicos
                    </span>
                    <span className="text-[#D4D4D4]">
                      {dailyData[hoveredDayIdx].interactions} interacções
                    </span>
                    <span className="text-emerald-400">
                      {dailyData[hoveredDayIdx].whatsappClicks +
                        dailyData[hoveredDayIdx].quoteSubmits}{' '}
                      conversões
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Devices Donut */}
        <div className="lg:col-span-4 rounded-xl border border-white/10 bg-[#171717] p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Dispositivos
            </h2>
            <p className="text-[11px] text-[#A6A6A6]">Distribuição de acesso por ecrã</p>
          </div>

          {summary.devices.length === 0 ? (
            <div className="h-[180px] flex items-center justify-center rounded-lg border border-dashed border-white/10 text-xs text-[#A6A6A6]">
              Sem registos ainda.
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <div className="relative h-40 w-40">
                <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
                  <circle
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="18"
                  />
                  {summary.devices.map((d) => {
                    const segLen = (d.count / deviceTotal) * circumference
                    const dashOffset = -cumulativeOffset
                    cumulativeOffset += segLen
                    return (
                      <circle
                        key={d.name}
                        cx="75"
                        cy="75"
                        r={radius}
                        fill="none"
                        stroke={DEVICE_COLORS[d.name] || '#F36B21'}
                        strokeWidth="18"
                        strokeDasharray={`${segLen} ${circumference - segLen}`}
                        strokeDashoffset={dashOffset}
                      />
                    )
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-display text-2xl font-extrabold text-white">
                    {summary.pageviews || deviceTotal}
                  </span>
                  <span className="text-[10px] text-[#A6A6A6] uppercase tracking-wider">
                    Acessos
                  </span>
                </div>
              </div>

              <div className="w-full space-y-2">
                {summary.devices.map((d) => (
                  <div
                    key={d.name}
                    className="flex items-center justify-between rounded-lg bg-[#0B0B0B] px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2 text-[#E5E5E5]">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: DEVICE_COLORS[d.name] || '#F36B21' }}
                      />
                      {d.name === 'Mobile' && <Smartphone className="h-3.5 w-3.5 text-[#A6A6A6]" />}
                      {d.name === 'Desktop' && <Laptop className="h-3.5 w-3.5 text-[#A6A6A6]" />}
                      {d.name === 'Tablet' && <Tablet className="h-3.5 w-3.5 text-[#A6A6A6]" />}
                      <span className="font-semibold">{d.name}</span>
                    </span>
                    <span className="text-[#A6A6A6]">
                      <strong className="text-white">{d.count}</strong> ({d.percent}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Charts Row 2: Sources + Funnel + Top Sections/Projects */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Traffic Sources */}
        <div className="rounded-xl border border-white/10 bg-[#171717] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                Origens de Tráfego
              </h3>
              <p className="text-[11px] text-[#A6A6A6]">De onde vêm os visitantes</p>
            </div>
            <Globe className="h-4 w-4 text-[#F36B21]" />
          </div>

          {summary.sources.length === 0 ? (
            <p className="text-xs text-[#A6A6A6] py-6 text-center">Sem dados ainda.</p>
          ) : (
            <div className="space-y-3">
              {summary.sources.map((src) => (
                <div key={src.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white truncate">{src.name}</span>
                    <span className="text-[#A6A6A6] shrink-0">
                      {src.count} ({src.percent}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#0B0B0B] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#F36B21] transition-all duration-500"
                      style={{ width: `${Math.max(4, src.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Conversion Funnel */}
        <div className="rounded-xl border border-white/10 bg-[#171717] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                Funil de Conversão
              </h3>
              <p className="text-[11px] text-[#A6A6A6]">Da visita até ao pedido comercial</p>
            </div>
            <TrendingUp className="h-4 w-4 text-[#F36B21]" />
          </div>

          <div className="space-y-3">
            {funnelSteps.map((step) => {
              const pct = Math.round((step.count / funnelMax) * 100)
              return (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#E5E5E5]">{step.label}</span>
                    <span className="font-bold text-white">{step.count}</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#0B0B0B] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${step.color}`}
                      style={{ width: `${step.count > 0 ? Math.max(6, pct) : 0}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>

          {summary.topLocations.length > 0 && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#A6A6A6] flex items-center gap-1.5">
                <MapPin className="h-3 w-3 text-[#F36B21]" />
                Principais Localizações
              </p>
              <div className="flex flex-wrap gap-1.5">
                {summary.topLocations.slice(0, 5).map((loc) => (
                  <span
                    key={loc.name}
                    className="rounded-full bg-[#0B0B0B] border border-white/10 px-2.5 py-0.5 text-[10px] text-[#E5E5E5]"
                  >
                    {loc.name}: <strong>{loc.count}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Top Sections & Portfolio */}
        <div className="rounded-xl border border-white/10 bg-[#171717] p-5 space-y-4">
          <div>
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Interesse por Secção & Projecto
            </h3>
            <p className="text-[11px] text-[#A6A6A6]">O que mais chama atenção no site</p>
          </div>

          <div className="space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#F36B21]">
              Secções mais vistas
            </p>
            {summary.topSections.length === 0 ? (
              <p className="text-xs text-[#A6A6A6]">Sem leituras de secções ainda.</p>
            ) : (
              <div className="space-y-1.5">
                {summary.topSections.slice(0, 5).map((s) => (
                  <div key={s.name} className="flex items-center justify-between text-xs">
                    <span className="text-[#E5E5E5] truncate pr-2">{s.name}</span>
                    <span className="font-bold text-white shrink-0">{s.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-white/10 space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#F36B21]">
              Projectos mais clicados
            </p>
            {summary.topProjects.length === 0 ? (
              <p className="text-xs text-[#A6A6A6]">Sem cliques em projectos ainda.</p>
            ) : (
              <div className="space-y-1.5">
                {summary.topProjects.slice(0, 5).map((p) => (
                  <div key={p.name} className="flex items-center justify-between text-xs">
                    <span className="text-[#E5E5E5] truncate pr-2">{p.name}</span>
                    <span className="font-bold text-white shrink-0">{p.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SPREADSHEET CONTROL VIEW (PLANILHA INTERACTIVA) */}
      <div className="rounded-xl border border-white/10 bg-[#171717] overflow-hidden">
        <div className="p-5 border-b border-white/10 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F36B21]/15 text-[#F36B21]">
                <Sheet className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                  Planilha de Controlo & Exportação
                </h2>
                <p className="text-[11px] text-[#A6A6A6]">
                  Filtre, ordene, limpe registos de teste ou exporte para Excel / Google Sheets.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyTsv(sheetTab)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0B0B0B] px-3 py-2 text-xs font-semibold text-white hover:border-[#F36B21] transition-colors cursor-pointer"
              >
                {copiedKey === sheetTab ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <ClipboardCopy className="h-3.5 w-3.5 text-[#F36B21]" />
                )}
                <span>
                  {copiedKey === sheetTab ? 'Copiado!' : 'Copiar p/ Google Sheets'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (sheetTab === 'events') {
                    exportEventsToCsv(filteredEvents)
                    onNotify('Planilha de acessos exportada em CSV (Excel/Sheets).')
                  } else {
                    exportDailySummaryToCsv(summary.daily)
                    onNotify('Resumo diário exportado em CSV (Excel/Sheets).')
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-bold text-[#0B0B0B] hover:bg-[#F36B21] hover:text-white transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {sheetTab === 'events' ? 'Exportar CSV (Excel)' : 'Exportar Resumo (CSV)'}
                </span>
              </button>
            </div>
          </div>

          {/* Sub-tabs & Filter Controls */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSheetTab('events')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                  sheetTab === 'events'
                    ? 'bg-[#F36B21] text-white'
                    : 'bg-[#0B0B0B] text-[#A6A6A6] border border-white/10 hover:text-white'
                }`}
              >
                Registo Detalhado ({filteredEvents.length})
              </button>
              <button
                type="button"
                onClick={() => setSheetTab('daily')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                  sheetTab === 'daily'
                    ? 'bg-[#F36B21] text-white'
                    : 'bg-[#0B0B0B] text-[#A6A6A6] border border-white/10 hover:text-white'
                }`}
              >
                Resumo Diário ({summary.daily.length} dias)
              </button>
            </div>

            {sheetTab === 'events' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 rounded-md border border-white/15 bg-[#0B0B0B] px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 text-[#A6A6A6]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Pesquisar..."
                    className="w-36 bg-transparent text-xs text-white focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1.5 text-[#A6A6A6]">
                  <Filter className="h-3.5 w-3.5 hidden sm:block" />
                  <select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value)}
                    className="rounded-md border border-white/15 bg-[#0B0B0B] px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="all">Todos eventos</option>
                    {(Object.keys(EVENT_LABELS) as AnalyticsEventType[]).map((t) => (
                      <option key={t} value={t}>
                        {EVENT_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <select
                  value={filterSource}
                  onChange={(e) => setFilterSource(e.target.value)}
                  className="rounded-md border border-white/15 bg-[#0B0B0B] px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="all">Todas origens</option>
                  {availableSources.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>

                <select
                  value={filterDevice}
                  onChange={(e) => setFilterDevice(e.target.value)}
                  className="rounded-md border border-white/15 bg-[#0B0B0B] px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="all">Todos dispositivos</option>
                  <option value="Mobile">Mobile</option>
                  <option value="Desktop">Desktop</option>
                  <option value="Tablet">Tablet</option>
                </select>

                {events.length > 0 &&
                  (!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#0B0B0B] px-2.5 py-1.5 text-xs text-[#A6A6A6] hover:border-red-400 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Limpar</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleClearAll}
                        className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="rounded-md border border-white/15 px-2.5 py-1.5 text-xs text-white cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>

        {/* Spreadsheet Table Body */}
        {sheetTab === 'events' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#0B0B0B] text-[11px] uppercase tracking-wider text-[#A6A6A6]">
                <tr>
                  {(
                    [
                      { key: 'createdAt', label: 'Data / Hora' },
                      { key: 'type', label: 'Evento' },
                      { key: 'label', label: 'Detalhe' },
                      { key: 'source', label: 'Origem' },
                      { key: 'device', label: 'Dispositivo' },
                      { key: 'location', label: 'Localização' },
                    ] as Array<{ key: SortKey; label: string }>
                  ).map((col) => (
                    <th
                      key={col.key}
                      onClick={() => handleSort(col.key)}
                      className="border-b border-r border-white/10 px-3.5 py-2.5 font-semibold cursor-pointer hover:text-white select-none whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {col.label}
                        <ArrowUpDown className="h-3 w-3 opacity-50" />
                      </span>
                    </th>
                  ))}
                  <th className="border-b border-white/10 px-3.5 py-2.5 text-right font-semibold whitespace-nowrap">
                    Acção
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayedEvents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#A6A6A6]">
                      Nenhum registo encontrado com os filtros actuais.
                    </td>
                  </tr>
                ) : (
                  displayedEvents.map((evt, idx) => {
                    const dt = new Date(evt.createdAt)
                    const loc =
                      evt.city && evt.country
                        ? `${evt.city}, ${evt.country}`
                        : evt.city || evt.country || '—'
                    return (
                      <tr
                        key={evt.id}
                        className={`border-b border-white/5 hover:bg-white/5 transition-colors ${
                          idx % 2 === 1 ? 'bg-white/[0.015]' : ''
                        }`}
                      >
                        <td className="border-r border-white/5 px-3.5 py-2.5 whitespace-nowrap text-[#D4D4D4] tabular-nums">
                          {Number.isNaN(dt.getTime())
                            ? evt.createdAt
                            : dt.toLocaleString('pt-PT', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                        </td>
                        <td className="border-r border-white/5 px-3.5 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              EVENT_BADGE_CLASSES[evt.type] || 'bg-white/10 text-white'
                            }`}
                          >
                            {EVENT_LABELS[evt.type] || evt.type}
                          </span>
                        </td>
                        <td className="border-r border-white/5 px-3.5 py-2.5 text-white max-w-[260px] truncate">
                          {evt.label || '—'}
                          {evt.utmCampaign && (
                            <span className="ml-1.5 text-[10px] text-[#F36B21]">
                              #{evt.utmCampaign}
                            </span>
                          )}
                        </td>
                        <td className="border-r border-white/5 px-3.5 py-2.5 whitespace-nowrap text-[#D4D4D4]">
                          {evt.source || 'Direto'}
                        </td>
                        <td className="border-r border-white/5 px-3.5 py-2.5 whitespace-nowrap text-[#D4D4D4]">
                          {evt.device}
                        </td>
                        <td className="border-r border-white/5 px-3.5 py-2.5 whitespace-nowrap text-[#A6A6A6]">
                          {loc}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(evt.id)}
                            title="Remover registo"
                            className="inline-flex items-center justify-center rounded p-1 text-[#A6A6A6] hover:bg-red-500/15 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>

            {filteredEvents.length > visibleRows && (
              <div className="flex items-center justify-center p-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setVisibleRows((v) => v + 50)}
                  className="rounded-md border border-white/15 bg-[#0B0B0B] px-4 py-2 text-xs font-semibold text-white hover:border-[#F36B21] cursor-pointer"
                >
                  Mostrar mais ({filteredEvents.length - visibleRows} restantes)
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#0B0B0B] text-[11px] uppercase tracking-wider text-[#A6A6A6]">
                <tr>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5">Data</th>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5 text-right">
                    Visitas
                  </th>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5 text-right">
                    Únicos
                  </th>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5 text-right">
                    Interacções
                  </th>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5 text-right">
                    Projectos
                  </th>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5 text-right">
                    WhatsApp
                  </th>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5 text-right">
                    Orç. Abertos
                  </th>
                  <th className="border-b border-r border-white/10 px-3.5 py-2.5 text-right">
                    Orç. Enviados
                  </th>
                  <th className="border-b border-white/10 px-3.5 py-2.5 text-right">Conv. (%)</th>
                </tr>
              </thead>
              <tbody>
                {[...summary.daily].reverse().map((row, idx) => (
                  <tr
                    key={row.dateKey}
                    className={`border-b border-white/5 hover:bg-white/5 ${
                      idx % 2 === 1 ? 'bg-white/[0.015]' : ''
                    }`}
                  >
                    <td className="border-r border-white/5 px-3.5 py-2 font-semibold text-white whitespace-nowrap tabular-nums">
                      {row.dateKey}
                    </td>
                    <td className="border-r border-white/5 px-3.5 py-2 text-right tabular-nums text-[#F36B21] font-semibold">
                      {row.pageviews}
                    </td>
                    <td className="border-r border-white/5 px-3.5 py-2 text-right tabular-nums text-sky-300">
                      {row.uniqueVisitors}
                    </td>
                    <td className="border-r border-white/5 px-3.5 py-2 text-right tabular-nums text-[#D4D4D4]">
                      {row.interactions}
                    </td>
                    <td className="border-r border-white/5 px-3.5 py-2 text-right tabular-nums text-[#D4D4D4]">
                      {row.projectViews}
                    </td>
                    <td className="border-r border-white/5 px-3.5 py-2 text-right tabular-nums text-[#D4D4D4]">
                      {row.whatsappClicks}
                    </td>
                    <td className="border-r border-white/5 px-3.5 py-2 text-right tabular-nums text-[#D4D4D4]">
                      {row.quoteOpens}
                    </td>
                    <td className="border-r border-white/5 px-3.5 py-2 text-right tabular-nums text-emerald-300 font-semibold">
                      {row.quoteSubmits}
                    </td>
                    <td className="px-3.5 py-2 text-right tabular-nums text-white">
                      {row.conversionRate.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#0B0B0B] font-bold text-white border-t border-white/15">
                <tr>
                  <td className="border-r border-white/10 px-3.5 py-2.5 uppercase text-[10px] tracking-wider text-[#F36B21]">
                    Total do Período
                  </td>
                  <td className="border-r border-white/10 px-3.5 py-2.5 text-right tabular-nums">
                    {dailyTotals.pageviews}
                  </td>
                  <td className="border-r border-white/10 px-3.5 py-2.5 text-right tabular-nums text-sky-300">
                    {summary.uniqueVisitors}
                  </td>
                  <td className="border-r border-white/10 px-3.5 py-2.5 text-right tabular-nums">
                    {dailyTotals.interactions}
                  </td>
                  <td className="border-r border-white/10 px-3.5 py-2.5 text-right tabular-nums">
                    {dailyTotals.projectViews}
                  </td>
                  <td className="border-r border-white/10 px-3.5 py-2.5 text-right tabular-nums">
                    {dailyTotals.whatsappClicks}
                  </td>
                  <td className="border-r border-white/10 px-3.5 py-2.5 text-right tabular-nums">
                    {dailyTotals.quoteOpens}
                  </td>
                  <td className="border-r border-white/10 px-3.5 py-2.5 text-right tabular-nums text-emerald-300">
                    {dailyTotals.quoteSubmits}
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-[#F36B21]">
                    {dailyTotals.conversionRate.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Optional Google Analytics 4 Integration */}
      <form
        onSubmit={handleSaveGa4}
        className="rounded-xl border border-white/10 bg-[#171717] p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
      >
        <div className="flex-1 space-y-1.5">
          <label className="block font-display text-xs font-bold uppercase tracking-wider text-white">
            Google Analytics 4 (Opcional)
          </label>
          <p className="text-[11px] text-[#A6A6A6]">
            Os acessos já são guardados directamente no MongoDB Atlas acima. Se quiser também enviar
            os mesmos eventos para o Google Analytics, cole o seu Measurement ID aqui.
          </p>
          <input
            type="text"
            value={ga4Input}
            onChange={(e) => setGa4Input(e.target.value)}
            placeholder="Ex: G-XXXXXXXXXX"
            className="mt-1 w-full max-w-xs rounded-md border border-white/15 bg-[#0B0B0B] px-3 py-2 text-xs text-white focus:border-[#F36B21] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="rounded-md bg-[#F36B21] px-4 py-2 text-xs font-bold text-white hover:bg-[#dc5b14] transition-colors cursor-pointer shrink-0"
        >
          Guardar ID GA4
        </button>
      </form>
    </div>
  )
}
