// Vercel-Funktion: schickt nach einem Eintrag eine Push-Nachricht an den Rest der Familie.
// Arbeitet nur mit der Anmeldung des Handys, das eingetragen hat. Kein service_role-Key nötig.
import * as webpush from 'web-push'

const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/

export function buildMessage(p) {
  const time = new Date(p.done_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })
  const of = p.goal > 0 ? `${p.count} von ${p.goal} Mal` : `${p.count} Mal`
  const title = p.kind === 'futter' ? `${p.emoji} ${p.dog} hat ${of} gegessen` : `${p.emoji} ${p.task}: heute ${of}`
  const body = [p.choice, `${time} Uhr`, `von ${p.who}`, p.note].filter(Boolean).join(' · ')
  return { title, body, url: `/?eintrag=${p.log_id}`, tag: p.log_id }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key, VITE_VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT } = process.env
  if (!url || !key || !pub || !priv) return res.status(503).json({ error: 'push_not_configured' })
  const auth = req.headers.authorization ?? ''
  const logId = String(req.body?.logId ?? '')
  if (!auth.startsWith('Bearer ') || !/^[0-9a-f-]{36}$/.test(logId)) return res.status(400).end()

  const rpc = (fn, body) => fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: auth, 'Content-Type': 'application/json', 'Content-Profile': 'japi' },
    body: JSON.stringify(body),
  })
  const r = await rpc('claim_push', { p_log_id: logId })
  if (!r.ok) return res.status(502).json({ error: 'db' })
  const p = await r.json()
  if (!p) return res.status(200).json({ sent: 0 })

  const payload = JSON.stringify(buildMessage(p))
  webpush.setVapidDetails(VAPID_SUBJECT || 'https://japi-orga.vercel.app', pub, priv)
  const results = await Promise.all(p.subs.map(async (s) => {
    if (!PUSH_HOSTS.test(new URL(s.endpoint).hostname)) return false
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: 'high', timeout: 8000 })
      return true
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await rpc('drop_push', { p_endpoint: s.endpoint })
      else console.error('push failed', e.statusCode, e.message)
      return false
    }
  }))
  return res.status(200).json({ sent: results.filter(Boolean).length })
}
