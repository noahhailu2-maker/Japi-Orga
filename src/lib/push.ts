import { supabase } from './supabase'
import { isIOS, isStandalone } from './platform'

export const VAPID_PUBLIC_KEY = 'BDsApB7XySxQnK-mt69RHAWdbwIisG42_9T2DzeYpCelAH6l3KFxXR8S9-9jPQlnK23UhtpPypSdSWF5wA_19NY'

export type PushState =
  | 'unsupported'   // Browser kann kein Push
  | 'needs-install' // iPhone: erst zum Home-Bildschirm hinzufügen
  | 'denied'        // in den Einstellungen blockiert
  | 'off'
  | 'on'

export type PushPrefs = { chat: boolean; reminders: boolean; logs: boolean }

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function registration() {
  return navigator.serviceWorker.ready
}

export async function getPushState(): Promise<PushState> {
  if (!supported()) return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const sub = await (await registration()).pushManager.getSubscription()
  return sub && b64url(sub.options.applicationServerKey) === VAPID_PUBLIC_KEY ? 'on' : 'off'
}

function keyToBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

const b64url = (b: ArrayBuffer | null) =>
  b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : ''

async function save(sub: PushSubscription, prefs: PushPrefs) {
  const json = sub.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint, p_p256dh: json.keys?.p256dh ?? '', p_auth: json.keys?.auth ?? '',
    p_chat: prefs.chat, p_reminders: prefs.reminders, p_logs: prefs.logs,
  })
  if (error) throw error
}

export async function enablePush(prefs: PushPrefs = { chat: true, reminders: true, logs: true }) {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'push_denied' : 'push_dismissed')
  const reg = await registration()
  // Alte Abos gehören zu einem anderen Schlüssel: abmelden und neu anlegen
  const old = await reg.pushManager.getSubscription()
  const same = old && b64url(old.options.applicationServerKey) === VAPID_PUBLIC_KEY
  if (old && !same) await old.unsubscribe()
  const sub = (same ? old : null)
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(VAPID_PUBLIC_KEY) }))
  await save(sub, prefs)
}

export async function updatePushPrefs(prefs: PushPrefs) {
  const sub = await (await registration()).pushManager.getSubscription()
  if (sub) await save(sub, prefs)
}

export async function getPushPrefs(): Promise<PushPrefs> {
  const sub = supported() ? await (await registration()).pushManager.getSubscription() : null
  if (!sub) return { chat: true, reminders: true, logs: true }
  const { data } = await supabase.from('push_subscriptions').select('chat, reminders, logs').eq('endpoint', sub.endpoint).maybeSingle()
  return data ?? { chat: true, reminders: true, logs: true }
}

export async function disablePush() {
  const sub = await (await registration()).pushManager.getSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

/** Nach dem Öffnen: falls das Abo im Browser existiert, aber nach Neuinstallation/Neu-Beitritt fehlt, still neu speichern. */
export async function resyncPush() {
  try {
    if (!supported() || Notification.permission !== 'granted') return
    const sub = await (await registration()).pushManager.getSubscription()
    if (!sub || b64url(sub.options.applicationServerKey) !== VAPID_PUBLIC_KEY) return
    const { data } = await supabase.from('push_subscriptions').select('chat, reminders, logs').eq('endpoint', sub.endpoint).maybeSingle()
    if (!data) await save(sub, { chat: true, reminders: true, logs: true })
  } catch { /* nicht wichtig */ }
}
