import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button, Screen, Spinner } from '../components/ui'
import { Japi } from '../components/Japi'
import { supabase, friendlyError } from '../lib/supabase'
import { vibrate } from '../lib/platform'
import { ago, clock } from '../lib/time'

type Info = {
  dog_name: string
  double_feed_hours: number
  task: { id: string; kind: string; name: string; emoji: string; times_per_day: number; options: string[] }
  members: { id: string; display_name: string; emoji: string; user_id_is_me: boolean }[]
  today: { id: string; member_id: string | null; done_at: string; choice: string | null }[]
}

const MEMBER_KEY = 'japi-nfc-member'
const HOLD_MS = 900

/** Bildschirm hinter dem NFC-Sticker: /n/<sticker-code>/<aufgabe> */
export function NfcPage() {
  const { token = '', taskId = '' } = useParams()
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState('')
  const [memberId, setMemberId] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [choice, setChoice] = useState<string | null>(null)
  const [done, setDone] = useState<{ logId: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError('')
    const { data, error } = await supabase.rpc('nfc_info', { p_token: token, p_task_id: taskId })
    if (error) { setError(/invalid_(token|task)/.test(error.message) ? 'invalid' : friendlyError(error)); return }
    const i = data as Info
    setInfo(i)
    let saved: string | null = null
    try { saved = localStorage.getItem(MEMBER_KEY) } catch { /* egal */ }
    const me = i.members.find((m) => m.user_id_is_me) ?? i.members.find((m) => m.id === saved)
    setMemberId(me?.id ?? null)
    if (!me) setChoosing(true)
  }, [token, taskId])

  useEffect(() => { void load() }, [load])

  const pick = (id: string) => {
    setMemberId(id); setChoosing(false)
    try { localStorage.setItem(MEMBER_KEY, id) } catch { /* egal */ }
  }

  const log = async () => {
    if (!info || !memberId) return
    setBusy(true)
    const { data, error } = await supabase.rpc('nfc_log', { p_token: token, p_task_id: info.task.id, p_member_id: memberId, p_choice: choice })
    setBusy(false)
    if (error) { setError(friendlyError(error)); return }
    vibrate([20, 40, 60])
    setDone({ logId: data as string })
  }

  const undo = async () => {
    if (!done) return
    setBusy(true)
    await supabase.rpc('nfc_undo', { p_token: token, p_log_id: done.logId })
    setBusy(false); setDone(null); void load()
  }

  if (error === 'invalid') {
    return (
      <Screen className="justify-center gap-4 text-center">
        <p className="text-5xl">🏷️</p>
        <h1 className="text-2xl font-bold">Dieser Sticker ist nicht mehr gültig</h1>
        <p className="text-muted">Der Sticker-Code wurde erneuert oder die Aufgabe gelöscht. In den Einstellungen gibt es den neuen Link.</p>
        <Link to="/" className="font-semibold text-accent">Zur App</Link>
      </Screen>
    )
  }
  if (!info) {
    return (
      <Screen className="items-center justify-center gap-4 text-center">
        {error ? <><p className="text-muted">{error}</p><Button variant="secondary" onClick={() => void load()}>Nochmal versuchen</Button></> : <Spinner className="text-muted" />}
      </Screen>
    )
  }

  const me = info.members.find((m) => m.id === memberId)
  const dog = info.dog_name
  const t = info.task

  if (choosing || !me) {
    return (
      <Screen className="pt-8">
        <h1 className="text-[28px] font-bold tracking-tight">Wer bist du?</h1>
        <p className="mt-1 text-[15px] text-muted">Das fragt der Sticker nur einmal auf diesem Handy.</p>
        <div className="mt-6 flex flex-col gap-3">
          {info.members.map((m) => (
            <button key={m.id} onClick={() => pick(m.id)} className="flex items-center gap-4 rounded-3xl border border-line bg-card p-4 text-left text-[19px] font-semibold active:scale-[0.98]">
              <span className="text-3xl">{m.emoji}</span>{m.display_name}
            </button>
          ))}
        </div>
      </Screen>
    )
  }

  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
  const todayLogs = info.today.filter((l) => new Date(l.done_at) >= startOfToday)
  const last = info.today[0]
  const lastWho = last ? info.members.find((m) => m.id === last.member_id) : undefined
  const recentFeed = t.kind === 'futter' && last && info.double_feed_hours > 0 &&
    Date.now() - new Date(last.done_at).getTime() < info.double_feed_hours * 3600e3

  if (done) {
    return (
      <Screen className="items-center justify-center gap-5 text-center">
        <Japi size={120} mood="happy" className="ring-4 ring-accent-soft" />
        <div>
          <p className="text-5xl">✓</p>
          <h1 className="mt-2 text-[28px] font-bold">Eingetragen!</h1>
          <p className="mt-1 text-[17px] text-muted">{t.emoji} {t.name}{choice ? ` · ${choice}` : ''} um {clock(new Date())}. Danke, {me.display_name}!</p>
          {t.kind === 'futter' && t.times_per_day > 0 && <p className="mt-1 text-[17px] font-semibold">{dog} hat heute {todayLogs.length + 1} von {t.times_per_day} Mal gegessen</p>}
        </div>
        <div className="flex w-full flex-col gap-3">
          <Link to="/" className="flex h-14 items-center justify-center rounded-2xl bg-accent text-[17px] font-semibold text-accent-ink">Zur App</Link>
          <Button variant="ghost" loading={busy} onClick={() => void undo()}>Rückgängig</Button>
        </div>
      </Screen>
    )
  }

  return (
    <Screen className="pt-6">
      <div className="flex items-center justify-between">
        <Link to="/" className="text-[15px] font-medium text-muted">Zur App</Link>
        <button onClick={() => setChoosing(true)} className="rounded-full border border-line bg-card px-3 py-1.5 text-[15px]">{me.emoji} {me.display_name}</button>
      </div>

      <div className="mt-4 text-center">
        <p className="text-[60px] leading-none">{t.emoji}</p>
        <h1 className="mt-3 text-[30px] font-bold tracking-tight">{t.name} für {dog}</h1>
        <p className="mt-1 text-[17px] text-muted">
          Heute {todayLogs.length}{t.times_per_day > 0 ? ` von ${t.times_per_day}` : ''}×
          {last ? ` · zuletzt ${clock(last.done_at)}${lastWho ? ` von ${lastWho.emoji} ${lastWho.display_name}` : ''}` : ''}
        </p>
      </div>

      {recentFeed && (
        <div className="mt-6 rounded-3xl bg-danger/10 p-4 text-center text-[17px] text-danger">
          <b>Achtung:</b> {dog} hat schon {ago(last!.done_at)} gegessen{lastWho ? ` (${lastWho.display_name})` : ''}.
        </div>
      )}

      {t.options.length > 0 && (
        <div className="mt-6">
          <p className="mb-2 text-center text-sm font-medium text-muted">Wie viel? (freiwillig)</p>
          <div className="flex flex-wrap justify-center gap-2">
            {t.options.map((o) => (
              <button key={o} onClick={() => setChoice(choice === o ? null : o)} className={`rounded-2xl px-4 py-2.5 text-[16px] font-semibold ${choice === o ? 'bg-accent text-accent-ink' : 'border border-line bg-card'}`}>{o}</button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-auto flex flex-col items-center pb-4 pt-6">
        <HoldButton onDone={() => void log()} busy={busy} label={`${t.name} eintragen`} />
        <p className="mt-4 text-[15px] text-muted">Gedrückt halten zum Eintragen</p>
        {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      </div>
    </Screen>
  )
}

function HoldButton({ onDone, busy, label }: { onDone: () => void; busy: boolean; label: string }) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<number | null>(null)
  const stop = () => { setHolding(false); if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  const start = () => {
    if (busy) return
    setHolding(true); vibrate(10)
    timer.current = window.setTimeout(() => { timer.current = null; setHolding(false); onDone() }, HOLD_MS)
  }
  useEffect(() => stop, [])
  const R = 92, C = 2 * Math.PI * R
  return (
    <button
      aria-label={label}
      onPointerDown={(e) => { e.preventDefault(); start() }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onDone() }}
      onContextMenu={(e) => e.preventDefault()}
      className="relative flex size-[168px] touch-none select-none items-center justify-center rounded-full bg-accent text-accent-ink shadow-xl shadow-accent/30 transition-transform active:scale-95"
      style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
    >
      <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 200 200" width="168" height="168" aria-hidden>
        <circle cx="100" cy="100" r={R} fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="8" />
        <circle cx="100" cy="100" r={R} fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={holding ? 0 : C}
          style={{ transition: holding ? `stroke-dashoffset ${HOLD_MS}ms linear` : 'stroke-dashoffset 150ms ease-out' }} />
      </svg>
      {busy ? <Spinner className="size-8" /> : <span className="text-[22px] font-bold">Halten</span>}
    </button>
  )
}
