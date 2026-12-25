import { getDatabase } from './_lib/mongodb.js'
import { verifyAdminToken } from './_lib/auth.js'

interface ApiRequest {
  method?: string
  headers?: Record<string, string | string[] | undefined>
  query?: Record<string, string | string[] | undefined>
  body?: Record<string, unknown>
}

interface ApiResponse {
  status: (code: number) => ApiResponse
  json: (payload: unknown) => void
}

const ALLOWED_TYPES = new Set([
  'pageview',
  'section_view',
  'project_view',
  'creative_view',
  'quote_open',
  'quote_submit',
  'whatsapp_click',
  'email_click',
  'phone_click',
  'social_click',
])

const ALLOWED_DEVICES = new Set(['Desktop', 'Mobile', 'Tablet'])

const BOT_REGEX = /bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit|whatsapp/i

function getHeader(headers: ApiRequest['headers'], name: string): string {
  if (!headers) return ''
  const raw = headers[name] ?? headers[name.toLowerCase()]
  if (Array.isArray(raw)) return raw[0] || ''
  return raw || ''
}

function cleanText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return trimmed.slice(0, maxLen)
}

function parseQueryString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] || ''
  return value || ''
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const db = await getDatabase()
    const collection = db.collection('analytics_events')

    if (req.method === 'POST') {
      const userAgent = getHeader(req.headers, 'user-agent')
      if (BOT_REGEX.test(userAgent)) {
        res.status(200).json({ ok: true, skipped: 'bot' })
        return
      }

      const body = req.body || {}
      const type = cleanText(body.type, 40)
      if (!type || !ALLOWED_TYPES.has(type)) {
        res.status(400).json({ error: 'Invalid analytics event type' })
        return
      }

      const deviceRaw = cleanText(body.device, 20) || 'Desktop'
      const device = ALLOWED_DEVICES.has(deviceRaw) ? deviceRaw : 'Desktop'

      const country = cleanText(getHeader(req.headers, 'x-vercel-ip-country'), 8)
      const rawCity = getHeader(req.headers, 'x-vercel-ip-city')
      let city: string | undefined
      if (rawCity) {
        try {
          city = decodeURIComponent(rawCity).slice(0, 60)
        } catch {
          city = rawCity.slice(0, 60)
        }
      }

      const createdAtRaw = cleanText(body.createdAt, 40)
      const parsedTime = createdAtRaw ? Date.parse(createdAtRaw) : NaN
      const now = Date.now()
      const createdAt =
        Number.isFinite(parsedTime) && Math.abs(now - parsedTime) < 24 * 60 * 60 * 1000
          ? new Date(parsedTime).toISOString()
          : new Date(now).toISOString()

      const eventDoc = {
        id: cleanText(body.id, 80) || `evt-${now}-${Math.random().toString(36).slice(2, 8)}`,
        type,
        label: cleanText(body.label, 140),
        path: cleanText(body.path, 200) || '/',
        referrer: cleanText(body.referrer, 300),
        source: cleanText(body.source, 60) || 'Direto',
        utmSource: cleanText(body.utmSource, 80),
        utmMedium: cleanText(body.utmMedium, 80),
        utmCampaign: cleanText(body.utmCampaign, 120),
        device,
        country: country || cleanText(body.country, 8),
        city: city || cleanText(body.city, 60),
        visitorId: cleanText(body.visitorId, 80) || 'anon',
        sessionId: cleanText(body.sessionId, 80) || 'session',
        createdAt,
      }

      await collection.insertOne(eventDoc)
      res.status(201).json({ ok: true, id: eventDoc.id })
      return
    }

    if (!verifyAdminToken(req)) {
      res.status(401).json({ error: 'Unauthorized: admin session required' })
      return
    }

    if (req.method === 'GET') {
      const daysParam = parseQueryString(req.query?.days) || '30'
      const limitRaw = Number(parseQueryString(req.query?.limit) || '2500')
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 50), 5000) : 2500

      const filter: Record<string, unknown> = {}
      if (daysParam !== 'all') {
        const days = Number(daysParam)
        if (Number.isFinite(days) && days > 0) {
          const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
          filter.createdAt = { $gte: since }
        }
      }

      const events = await collection
        .find(filter, { projection: { _id: 0 } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray()

      res.status(200).json({ ok: true, events, count: events.length })
      return
    }

    if (req.method === 'DELETE') {
      const id = parseQueryString(req.query?.id)
      const clearAll = parseQueryString(req.query?.clear) === '1'

      if (id) {
        await collection.deleteOne({ id })
        res.status(200).json({ ok: true, deletedId: id })
        return
      }

      if (clearAll) {
        const result = await collection.deleteMany({})
        res.status(200).json({ ok: true, deletedCount: result.deletedCount })
        return
      }

      res.status(400).json({ error: 'Provide ?id=<eventId> or ?clear=1' })
      return
    }

    res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'MongoDB analytics error',
    })
  }
}
