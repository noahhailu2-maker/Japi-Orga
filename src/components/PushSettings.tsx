import { useEffect, useState } from 'react'
import { Button, ErrorText } from './ui'
import { disablePush, enablePush, pushEnabled, pushSupported } from '../lib/push'
import { isIOS, isStandalone } from '../lib/platform'
import { friendlyError } from '../lib/supabase'

export function PushSettings() {
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { void pushEnabled().then(setOn) }, [])

  const toggle = async () => {
    setBusy(true); setError('')
    try {
      if (on) { await disablePush(); setOn(false) }
      else if ((await enablePush()) === 'ok') setOn(true)
      else setError('Mitteilungen sind für Japi gesperrt. Erlaube sie in den Einstellungen deines Handys.')
    } catch (e) { setError(friendlyError(e)) } finally { setBusy(false) }
  }

  const needsInstall = isIOS() && !isStandalone()
  return (
    <div className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-4">
      <p className="text-[15px] leading-snug text-muted">
        {needsInstall
          ? 'Auf dem iPhone geht das nur in der App vom Home-Bildschirm: in Safari auf Teilen, dann „Zum Home-Bildschirm“.'
          : !pushSupported() ? 'Benachrichtigungen sind auf diesem Gerät nicht möglich oder noch nicht eingerichtet.'
          : on ? 'Du bekommst eine Nachricht, sobald jemand anderes etwas einträgt.'
          : 'Bekomme eine Nachricht, sobald jemand anderes füttert oder Gassi geht.'}
      </p>
      {!needsInstall && pushSupported() && on !== null && (
        <Button variant={on ? 'secondary' : 'primary'} className="h-12" loading={busy} onClick={() => void toggle()}>
          {on ? 'Ausschalten' : 'Einschalten'}
        </Button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
