import { supabase } from './supabase'

const PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export const pushSupported = () =>
  Boolean(PUBLIC_KEY) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const toBytes = (b64: string) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

async function save(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON()
  const { error } = await supabase.rpc('save_push', { p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth })
  if (error) throw error
}

export async function pushEnabled(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false
  const reg = await navigator.serviceWorker.getRegistration()
  return Boolean(await reg?.pushManager.getSubscription())
}

/** Muss direkt aus einem Tipp heraus aufgerufen werden (Vorgabe von iOS). */
export async function enablePush(): Promise<'ok' | 'denied'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'denied'
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(PUBLIC_KEY!) }))
  await save(sub)
  return 'ok'
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await supabase.rpc('drop_push', { p_endpoint: sub.endpoint })
  await sub.unsubscribe()
}

/** Rest der Familie benachrichtigen. Fehler stören das Eintragen nie. */
export async function notifyFamily(logId: string): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession()
    const r = await fetch('/api/notify', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
      body: JSON.stringify({ logId }),
    })
    return r.ok
  } catch { return false }
}
