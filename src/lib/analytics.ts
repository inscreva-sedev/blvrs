import { AnalyticsEvent, AnalyticsEventType, AnalyticsPreferences } from '../types'
import { getAdminSession, getAuthHeaders } from './auth'

const EVENTS_KEY = 'blvrs_analytics_events_v1'
const PREFS_KEY = 'blvrs_analytics_prefs_v1'
const VISITOR_ID_KEY = 'blvrs_visitor_id_v1'
const SESSION_ID_KEY = 'blvrs_session_id_v1'
const MAX_LOCAL_EVENTS = 1500

export const EVENT_LABELS: Record<AnalyticsEventType, string> = {
  pageview: 'Visita à Página',
  section_view: 'Secção Vista',
  project_view: 'Projecto Visto',
  creative_view: 'Criativo Visto',
  quote_open: 'Orçamento Aberto',
  quote_submit: 'Orçamento Enviado',
  whatsapp_click: 'Clique WhatsApp',
  email_click: 'Clique E-mail',
  phone_click: 'Clique Telefone',
  social_click: 'Clique Rede Social',
}

export function getAnalyticsPreferences(): AnalyticsPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { enabled: true, ignoreAdmin: true }
    const parsed = JSON.parse(raw) as Partial<AnalyticsPreferences>
    return {
      enabled: parsed.enabled !== false,
      ignoreAdmin: parsed.ignoreAdmin !== false,
    }
  } catch {
    return { enabled: true, ignoreAdmin: true }
  }
}

export function setAnalyticsPreferences(next: AnalyticsPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next))
  } catch {
    // ignore quota errors
  }
}

function getOrCreateId(storage: Storage, key: string, prefix: string): string {
  try {
    const existing = storage.getItem(key)
    if (existing) return existing
    const id = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    storage.setItem(key, id)
    return id
  } catch {
    return `${prefix}-${Date.now().toString(36)}`
  }
}

function detectDevice(): AnalyticsEvent['device'] {
  if (typeof window === 'undefined') return 'Desktop'
  const ua = navigator.userAgent || ''
  const width = window.innerWidth
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (width >= 640 && width < 1024 && /Android/i.test(ua))) {
    return 'Tablet'
  }
  if (/Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || width < 640) {
    return 'Mobile'
  }
  return 'Desktop'
}

function parseSource(referrer: string, utmSource?: string): string {
  if (utmSource) {
    const u = utmSource.toLowerCase()
    if (u.includes('insta')) return 'Instagram'
    if (u.includes('face') || u === 'fb') return 'Facebook'
    if (u.includes('tiktok')) return 'TikTok'
    if (u.includes('linkedin')) return 'LinkedIn'
    if (u.includes('whats') || u === 'wa') return 'WhatsApp'
    if (u.includes('google')) return 'Google'
    if (u.includes('youtube') || u === 'yt') return 'YouTube'
    if (u.includes('email') || u.includes('newsletter')) return 'E-mail'
    return utmSource.slice(0, 40)
  }

  if (!referrer) return 'Direto'
  try {
    const host = new URL(referrer).hostname.toLowerCase()
    if (typeof window !== 'undefined' && host === window.location.hostname.toLowerCase()) {
      return 'Direto'
    }
    if (host.includes('instagram')) return 'Instagram'
    if (host.includes('facebook') || host.includes('fb.com') || host.includes('fb.me')) {
      return 'Facebook'
    }
    if (host.includes('tiktok')) return 'TikTok'
    if (host.includes('linkedin')) return 'LinkedIn'
    if (host.includes('whatsapp') || host.includes('wa.me')) return 'WhatsApp'
    if (host.includes('google')) return 'Google'
    if (host.includes('bing')) return 'Bing'
    if (host.includes('youtube') || host.includes('youtu.be')) return 'YouTube'
    if (host.includes('t.co') || host.includes('twitter') || host.includes('x.com')) return 'X / Twitter'
    return host.replace(/^www\./, '')
  } catch {
    return 'Outro'
  }
}

export function getLocalAnalyticsEvents(): AnalyticsEvent[] {
  try {
    const raw = localStorage.getItem(EVENTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as AnalyticsEvent[]) : []
  } catch {
    return []
  }
}

function saveLocalAnalyticsEvents(events: AnalyticsEvent[]): void {
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(events.slice(0, MAX_LOCAL_EVENTS)))
  } catch {
    // ignore storage quota errors
  }
}

export function deleteLocalAnalyticsEvent(id: string): AnalyticsEvent[] {
  const next = getLocalAnalyticsEvents().filter((e) => e.id !== id)
  saveLocalAnalyticsEvents(next)
  return next
}

export function clearLocalAnalyticsEvents(): void {
  try {
    localStorage.removeItem(EVENTS_KEY)
  } catch {
    // ignore
  }
}

export function trackEvent(type: AnalyticsEventType, label?: string): void {
  if (typeof window === 'undefined') return

  const prefs = getAnalyticsPreferences()
  if (!prefs.enabled) return
  if (prefs.ignoreAdmin && getAdminSession()) return

  const params = new URLSearchParams(window.location.search)
  const utmSource = params.get('utm_source') || undefined
  const utmMedium = params.get('utm_medium') || undefined
  const utmCampaign = params.get('utm_campaign') || undefined
  const referrer = document.referrer || undefined

  const event: AnalyticsEvent = {
    id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    label: label ? label.slice(0, 140) : undefined,
    path: `${window.location.pathname}${window.location.hash || ''}`.slice(0, 200) || '/',
    referrer: referrer ? referrer.slice(0, 300) : undefined,
    source: parseSource(referrer || '', utmSource),
    utmSource: utmSource?.slice(0, 80),
    utmMedium: utmMedium?.slice(0, 80),
    utmCampaign: utmCampaign?.slice(0, 120),
    device: detectDevice(),
    visitorId: getOrCreateId(localStorage, VISITOR_ID_KEY, 'v'),
    sessionId: getOrCreateId(sessionStorage, SESSION_ID_KEY, 's'),
    createdAt: new Date().toISOString(),
  }

  const localEvents = getLocalAnalyticsEvents()
  saveLocalAnalyticsEvents([event, ...localEvents])

  // Forward to GA4 if loaded
  const win = window as unknown as { gtag?: (...args: unknown[]) => void }
  if (typeof win.gtag === 'function') {
    if (type === 'pageview') {
      win.gtag('event', 'page_view', { page_path: event.path })
    } else {
      win.gtag('event', type, {
        event_category: 'BLVRS',
        event_label: event.label || event.source,
      })
    }
  }

  // Persist to MongoDB via Vercel API when deployed
  try {
    fetch('/api/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // ignore offline/static preview mode
  }
}

export function loadGa4Script(measurementId?: string): void {
  if (typeof window === 'undefined' || !measurementId) return
  const cleanId = measurementId.trim().toUpperCase()
  if (!/^G-[A-Z0-9]{6,}$/.test(cleanId)) return

  const scriptId = 'blvrs-ga4-script'
  if (document.getElementById(scriptId)) return

  const script = document.createElement('script')
  script.id = scriptId
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(cleanId)}`
  document.head.appendChild(script)

  const win = window as unknown as {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
  }
  win.dataLayer = win.dataLayer || []
  win.gtag = function gtag(...args: unknown[]) {
    win.dataLayer?.push(args)
  }
  win.gtag('js', new Date())
  win.gtag('config', cleanId, { anonymize_ip: true })
}

export async function fetchAnalyticsEvents(
  days: number | 'all'
): Promise<{ events: AnalyticsEvent[]; source: 'mongodb' | 'local' }> {
  try {
    const query = days === 'all' ? 'days=all' : `days=${days}`
    const res = await fetch(`/api/analytics?${query}`, {
      headers: getAuthHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data.events)) {
        return { events: data.events as AnalyticsEvent[], source: 'mongodb' }
      }
    }
  } catch {
    // fallback to localStorage events
  }

  const local = getLocalAnalyticsEvents()
  if (days === 'all') {
    return { events: local, source: 'local' }
  }
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000
  return {
    events: local.filter((e) => Date.parse(e.createdAt) >= cutoff),
    source: 'local',
  }
}

export async function deleteAnalyticsEventRemote(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/analytics?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function clearAnalyticsRemote(): Promise<boolean> {
  try {
    const res = await fetch('/api/analytics?clear=1', {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
    return res.ok
  } catch {
    return false
  }
}

export interface DailyAnalyticsRow {
  dateKey: string
  dateLabel: string
  pageviews: number
  uniqueVisitors: number
  interactions: number
  projectViews: number
  whatsappClicks: number
  quoteOpens: number
  quoteSubmits: number
  conversionRate: number
}

export interface RankedMetric {
  name: string
  count: number
  percent: number
}

export interface AnalyticsSummary {
  pageviews: number
  uniqueVisitors: number
  sessions: number
  projectViews: number
  creativeViews: number
  quoteOpens: number
  quoteSubmits: number
  whatsappClicks: number
  contactClicks: number
  conversionRate: number
  daily: DailyAnalyticsRow[]
  sources: RankedMetric[]
  devices: RankedMetric[]
  topSections: RankedMetric[]
  topProjects: RankedMetric[]
  topLocations: RankedMetric[]
  eventCounts: RankedMetric[]
}

function toRanked(map: Map<string, number>, totalBase?: number, limit = 8): RankedMetric[] {
  const entries = Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, limit)
  const denom =
    totalBase && totalBase > 0
      ? totalBase
      : entries.reduce((sum, [, count]) => sum + count, 0) || 1
  return entries.map(([name, count]) => ({
    name,
    count,
    percent: Math.round((count / denom) * 1000) / 10,
  }))
}

function formatDayKey(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatDayLabel(dayKey: string): string {
  const [, m, d] = dayKey.split('-')
  return m && d ? `${d}/${m}` : dayKey
}

export function summarizeAnalytics(
  events: AnalyticsEvent[],
  daysWindow: number | 'all'
): AnalyticsSummary {
  const visitorSet = new Set<string>()
  const sessionSet = new Set<string>()
  const sourceMap = new Map<string, number>()
  const deviceMap = new Map<string, number>()
  const sectionMap = new Map<string, number>()
  const projectMap = new Map<string, number>()
  const locationMap = new Map<string, number>()
  const typeMap = new Map<string, number>()

  let pageviews = 0
  let projectViews = 0
  let creativeViews = 0
  let quoteOpens = 0
  let quoteSubmits = 0
  let whatsappClicks = 0
  let contactClicks = 0

  const dailyBuckets = new Map<
    string,
    {
      pageviews: number
      visitors: Set<string>
      interactions: number
      projectViews: number
      whatsappClicks: number
      quoteOpens: number
      quoteSubmits: number
    }
  >()

  // Pre-seed empty days for fixed windows (up to 31 days looks best in line charts)
  if (daysWindow !== 'all' && daysWindow <= 31) {
    const today = new Date()
    for (let i = daysWindow - 1; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const key = formatDayKey(d.toISOString())
      dailyBuckets.set(key, {
        pageviews: 0,
        visitors: new Set(),
        interactions: 0,
        projectViews: 0,
        whatsappClicks: 0,
        quoteOpens: 0,
        quoteSubmits: 0,
      })
    }
  }

  for (const evt of events) {
    visitorSet.add(evt.visitorId)
    sessionSet.add(evt.sessionId)
    typeMap.set(EVENT_LABELS[evt.type] || evt.type, (typeMap.get(EVENT_LABELS[evt.type] || evt.type) || 0) + 1)

    const dayKey = formatDayKey(evt.createdAt)
    let bucket = dailyBuckets.get(dayKey)
    if (!bucket) {
      bucket = {
        pageviews: 0,
        visitors: new Set(),
        interactions: 0,
        projectViews: 0,
        whatsappClicks: 0,
        quoteOpens: 0,
        quoteSubmits: 0,
      }
      dailyBuckets.set(dayKey, bucket)
    }

    if (evt.type === 'pageview') {
      pageviews += 1
      bucket.pageviews += 1
      bucket.visitors.add(evt.visitorId)
      sourceMap.set(evt.source || 'Direto', (sourceMap.get(evt.source || 'Direto') || 0) + 1)
      deviceMap.set(evt.device || 'Desktop', (deviceMap.get(evt.device || 'Desktop') || 0) + 1)
      if (evt.city || evt.country) {
        const loc = evt.city && evt.country ? `${evt.city}, ${evt.country}` : evt.city || evt.country || ''
        if (loc) locationMap.set(loc, (locationMap.get(loc) || 0) + 1)
      }
    } else {
      bucket.interactions += 1
      bucket.visitors.add(evt.visitorId)
    }

    if (evt.type === 'section_view' && evt.label) {
      sectionMap.set(evt.label, (sectionMap.get(evt.label) || 0) + 1)
    } else if (evt.type === 'project_view') {
      projectViews += 1
      bucket.projectViews += 1
      if (evt.label) projectMap.set(evt.label, (projectMap.get(evt.label) || 0) + 1)
    } else if (evt.type === 'creative_view') {
      creativeViews += 1
    } else if (evt.type === 'quote_open') {
      quoteOpens += 1
      bucket.quoteOpens += 1
    } else if (evt.type === 'quote_submit') {
      quoteSubmits += 1
      bucket.quoteSubmits += 1
      contactClicks += 1
    } else if (evt.type === 'whatsapp_click') {
      whatsappClicks += 1
      bucket.whatsappClicks += 1
      contactClicks += 1
    } else if (evt.type === 'email_click' || evt.type === 'phone_click') {
      contactClicks += 1
    }
  }

  // If no explicit pageviews exist (e.g., user only triggered interactions), keep uniqueVisitors sensible
  const uniqueVisitors = visitorSet.size
  const sessions = sessionSet.size
  const conversionBase = pageviews > 0 ? pageviews : uniqueVisitors
  const conversionRate =
    conversionBase > 0 ? Math.round((contactClicks / conversionBase) * 1000) / 10 : 0

  const daily: DailyAnalyticsRow[] = Array.from(dailyBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dateKey, b]) => {
      const denom = b.pageviews > 0 ? b.pageviews : b.visitors.size
      const conv = denom > 0 ? Math.round(((b.quoteSubmits + b.whatsappClicks) / denom) * 1000) / 10 : 0
      return {
        dateKey,
        dateLabel: formatDayLabel(dateKey),
        pageviews: b.pageviews,
        uniqueVisitors: b.visitors.size,
        interactions: b.interactions,
        projectViews: b.projectViews,
        whatsappClicks: b.whatsappClicks,
        quoteOpens: b.quoteOpens,
        quoteSubmits: b.quoteSubmits,
        conversionRate: conv,
      }
    })

  // If there were no pageviews for device/source, compute across all events so charts stay useful
  if (pageviews === 0 && events.length > 0) {
    for (const evt of events) {
      sourceMap.set(evt.source || 'Direto', (sourceMap.get(evt.source || 'Direto') || 0) + 1)
      deviceMap.set(evt.device || 'Desktop', (deviceMap.get(evt.device || 'Desktop') || 0) + 1)
    }
  }

  return {
    pageviews,
    uniqueVisitors,
    sessions,
    projectViews,
    creativeViews,
    quoteOpens,
    quoteSubmits,
    whatsappClicks,
    contactClicks,
    conversionRate,
    daily,
    sources: toRanked(sourceMap, undefined, 8),
    devices: toRanked(deviceMap, undefined, 4),
    topSections: toRanked(sectionMap, undefined, 10),
    topProjects: toRanked(projectMap, undefined, 8),
    topLocations: toRanked(locationMap, undefined, 8),
    eventCounts: toRanked(typeMap, undefined, 12),
  }
}

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? '')
  return `"${str.replace(/"/g, '""')}"`
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function buildEventsRows(events: AnalyticsEvent[]): Array<Array<string | number>> {
  const header = [
    'Data',
    'Hora',
    'Evento',
    'Tipo',
    'Detalhe',
    'Origem',
    'UTM Campaign',
    'Dispositivo',
    'Localização',
    'Caminho',
    'Referrer',
    'ID Visitante',
  ]
  const rows = events.map((e) => {
    const dt = new Date(e.createdAt)
    const loc = e.city && e.country ? `${e.city}, ${e.country}` : e.city || e.country || '-'
    return [
      Number.isNaN(dt.getTime()) ? e.createdAt.slice(0, 10) : dt.toLocaleDateString('pt-PT'),
      Number.isNaN(dt.getTime()) ? '' : dt.toLocaleTimeString('pt-PT'),
      EVENT_LABELS[e.type] || e.type,
      e.type,
      e.label || '-',
      e.source || 'Direto',
      e.utmCampaign || '',
      e.device || 'Desktop',
      loc,
      e.path || '/',
      e.referrer || '',
      e.visitorId || '',
    ]
  })
  return [header, ...rows]
}

export function exportEventsToCsv(events: AnalyticsEvent[]): void {
  const rows = buildEventsRows(events)
  // UTF-8 BOM ensures Excel & Google Sheets open accented Portuguese characters properly
  const csv = '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n')
  triggerDownload(
    csv,
    `blvrs-analytics-acessos-${new Date().toISOString().slice(0, 10)}.csv`,
    'text/csv;charset=utf-8;'
  )
}

export function buildDailyRows(daily: DailyAnalyticsRow[]): Array<Array<string | number>> {
  const header = [
    'Data',
    'Visitas (Pageviews)',
    'Visitantes Únicos',
    'Interacções',
    'Projectos Vistos',
    'Cliques WhatsApp',
    'Orçamentos Abertos',
    'Orçamentos Enviados',
    'Taxa Conversão (%)',
  ]
  const rows = daily.map((d) => [
    d.dateKey,
    d.pageviews,
    d.uniqueVisitors,
    d.interactions,
    d.projectViews,
    d.whatsappClicks,
    d.quoteOpens,
    d.quoteSubmits,
    d.conversionRate.toFixed(1).replace('.', ','),
  ])
  return [header, ...rows]
}

export function exportDailySummaryToCsv(daily: DailyAnalyticsRow[]): void {
  const rows = buildDailyRows(daily)
  const csv = '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n')
  triggerDownload(
    csv,
    `blvrs-analytics-resumo-diario-${new Date().toISOString().slice(0, 10)}.csv`,
    'text/csv;charset=utf-8;'
  )
}

export function buildTsv(rows: Array<Array<string | number>>): string {
  return rows
    .map((r) =>
      r
        .map((cell) => String(cell ?? '').replace(/[\t\r\n]+/g, ' '))
        .join('\t')
    )
    .join('\n')
}
