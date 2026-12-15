import { useEffect, useState } from 'react'
import { disablePush, enablePush, getPushPrefs, getPushState, resyncPush, updatePushPrefs, type PushPrefs, type PushState } from '../lib/push'
import { friendlyError } from '../lib/supabase'
import { isIOS } from '../lib/platform'
import { Button, ErrorText, Spinner } from './ui'

function usePushState() {
  const [state, setState] = useState<PushState | null>(null)
  useEffect(() => { void getPushState().then(setState).catch(() => setState('unsupported')) }, [])
  return [state, setState] as const
}

/** Karte auf der Startseite, solange Push noch nicht an ist */
export function PushCard() {
  const [state, setState] = usePushState()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('japi-push-card') === 'hidden' } catch { return false } })
  useEffect(() => { void resyncPush() }, [])
  if (hidden || state !== 'off') return null
  const hide = () => { setHidden(true); try { localStorage.setItem('japi-push-card', 'hidden') } catch { /* egal */ } }
  return (
    <div className="animate-fade relative rounded-3xl border border-accent/40 bg-accent-soft p-4 pr-10">
      <p className="font-semibold">🔔 Mitteilungen bekommen</p>
      <p className="mt-1 text-[15px] leading-snug text-muted">Wenn jemand füttert, abends noch nicht gefüttert wurde, ein Termin ansteht oder jemand im Chat schreibt.</p>
      <div className="mt-3"><ErrorText>{error}</ErrorText></div>
      <Button className="mt-1 h-12" loading={busy} onClick={async () => {
        setBusy(true); setError('')
        try { await enablePush(); setState('on') } catch (e) { setError(friendlyError(e)) } finally { setBusy(false) }
      }}>Einschalten</Button>
      <button onClick={hide} className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full text-muted" aria-label="Hinweis ausblenden">✕</button>
    </div>
  )
}

/** Abschnitt in den Einstellungen */
export function PushSettings() {
  const [state, setState] = usePushState()
  const [prefs, setPrefs] = useState<PushPrefs>({ chat: true, reminders: true, logs: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (state === 'on') void getPushPrefs().then(setPrefs) }, [state])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await fn() } catch (e) { setError(friendlyError(e)) } finally { setBusy(false) }
  }
  const toggle = (k: keyof PushPrefs) => {
    const next = { ...prefs, [k]: !prefs[k] }
    setPrefs(next)
    void run(() => updatePushPrefs(next))
  }

  if (state === null) return <div className="flex justify-center py-4 text-muted"><Spinner /></div>
  return (
    <div className="rounded-3xl border border-line bg-card p-4">
      {state === 'needs-install' && (
        <p className="text-[15px] text-muted">Auf dem iPhone gehen Mitteilungen nur, wenn Japi über <b className="text-ink">Teilen → „Zum Home-Bildschirm“</b> installiert ist und du die App über das Symbol öffnest.</p>
      )}
      {state === 'unsupported' && <p className="text-[15px] text-muted">Dieser Browser kann leider keine Mitteilungen.{isIOS() ? ' Bitte iOS auf Version 16.4 oder neuer aktualisieren.' : ''}</p>}
      {state === 'denied' && (
        <p className="text-[15px] text-muted">Mitteilungen sind blockiert. Erlaube sie in den Handy-Einstellungen bei <b className="text-ink">Japi</b>{isIOS() ? ' (Einstellungen → Mitteilungen → Japi)' : ' (lange auf das App-Symbol drücken → App-Info → Benachrichtigungen)'}.</p>
      )}
      {state === 'off' && (
        <>
          <p className="mb-3 text-[15px] text-muted">Auf diesem Handy sind Mitteilungen aus.</p>
          <Button loading={busy} onClick={() => run(async () => { await enablePush(prefs); setState('on') })}>🔔 Einschalten</Button>
        </>
      )}
      {state === 'on' && (
        <div className="flex flex-col">
          <Toggle label="Gefüttert, Gassi und mehr" hint="Sobald jemand anderes etwas einträgt" on={prefs.logs} onClick={() => toggle('logs')} />
          <Toggle label="Chat-Nachrichten" hint="Wenn jemand aus der Familie schreibt" on={prefs.chat} onClick={() => toggle('chat')} />
          <Toggle label="Erinnerungen" hint="Futter am Abend, lange kein Gassi, Termine, Futter-Vorrat" on={prefs.reminders} onClick={() => toggle('reminders')} />
          <button disabled={busy} onClick={() => run(async () => { await disablePush(); setState('off') })} className="mt-2 self-start text-[15px] font-medium text-muted">Auf diesem Handy ausschalten</button>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

function Toggle({ label, hint, on, onClick }: { label: string; hint: string; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} role="switch" aria-checked={on} className="flex items-center gap-3 py-2.5 text-left">
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-medium">{label}</span>
        <span className="block text-sm text-muted">{hint}</span>
      </span>
      <span className={`relative h-8 w-[52px] shrink-0 rounded-full transition ${on ? 'bg-accent' : 'bg-line'}`}>
        <span className={`absolute top-1 size-6 rounded-full bg-white shadow transition-all ${on ? 'left-[24px]' : 'left-1'}`} />
      </span>
    </button>
  )
}
