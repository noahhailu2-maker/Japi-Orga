import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, ErrorText, Screen, Spinner } from '../components/ui'
import { Japi } from '../components/Japi'
import { useData } from '../lib/data'
import { useSession } from '../lib/session'
import { friendlyError, type Log } from '../lib/supabase'
import { vibrate } from '../lib/platform'
import { ago, clock, startOfDay } from '../lib/time'

/** Ziel der NFC-Sticker: /nfc/futter, /nfc/gassi … Trägt erst nach einem Tipp ein, nie beim bloßen Öffnen. */
export function Nfc() {
  const { kind } = useParams()
  const nav = useNavigate()
  const { family, members } = useSession()
  const { tasks, logs, loaded, logTask, removeLog } = useData()
  const [done, setDone] = useState<Log | null>(null)
  const [anyway, setAnyway] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState('')

  if (!family) return null
  if (!loaded) return <Screen><div className="flex flex-1 items-center justify-center text-muted"><Spinner /></div></Screen>
  const task = tasks.find((t) => t.kind === kind)
  if (!task) {
    return (
      <Screen>
        <div className="flex flex-1 flex-col justify-center gap-6 text-center">
          <p className="text-[17px]">Diese Aufgabe gibt es gerade nicht. Vielleicht ist sie ausgeblendet.</p>
          <Button onClick={() => nav('/')}>Zur App</Button>
        </div>
      </Screen>
    )
  }

  const mine = logs.filter((l) => l.task_id === task.id)
  const count = mine.filter((l) => new Date(l.done_at).getTime() >= startOfDay().getTime()).length
  const of = task.times_per_day > 0 ? `${count} von ${task.times_per_day} Mal` : `${count} Mal`
  const last = mine[0]
  const who = last && members.find((m) => m.id === last.member_id)
  const tooSoon = task.kind === 'futter' && last && Date.now() - new Date(last.done_at).getTime() < family.double_feed_hours * 3600_000

  const log = async (choice: string | null) => {
    if (lock.current) return
    lock.current = true
    setBusy(true); setError('')
    try { setDone(await logTask(task.id, { choice }, 'nfc')); vibrate(20) }
    catch (e) { setError(friendlyError(e)) }
    finally { setBusy(false); lock.current = false }
  }
  const undo = async () => {
    try { await removeLog(done!.id); setDone(null); setAnyway(false) } catch (e) { setError(friendlyError(e)) }
  }

  return (
    <Screen>
      <main className="flex flex-1 flex-col justify-center gap-6 py-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <Japi size={96} mood={done ? 'happy' : 'idle'} />
          <h1 className="text-[28px] font-bold leading-tight tracking-tight">
            {done ? 'Eingetragen' : `${task.emoji} ${task.name}`}
          </h1>
          <p className="text-[17px] text-muted">
            {task.kind === 'futter' ? `${family.dog_name} hat heute ${of} gegessen` : `Heute ${of}`}
            {done?.choice ? ` · ${done.choice}` : ''}
          </p>
        </div>
        <ErrorText>{error}</ErrorText>

        {done ? (
          <div className="flex flex-col gap-3">
            <Button onClick={() => nav('/')}>Fertig</Button>
            <Button variant="ghost" onClick={() => void undo()}>Rückgängig</Button>
          </div>
        ) : tooSoon && !anyway ? (
          <div className="flex flex-col gap-3">
            <p className="rounded-3xl bg-accent-soft p-5 text-center text-[17px] leading-snug">
              <b>{who ? `${who.emoji} ${who.display_name}` : 'Jemand'}</b> hat um <b>{clock(last.done_at)}</b> gefüttert ({ago(last.done_at)}).
            </p>
            <Button onClick={() => nav('/')}>Doch nicht füttern</Button>
            <Button variant="secondary" onClick={() => setAnyway(true)}>Trotzdem eintragen</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {task.options.map((o, i) => (
              <Button key={o} variant={i === 0 ? 'primary' : 'secondary'} disabled={busy} onClick={() => void log(o)}>{o}</Button>
            ))}
            <Button variant={task.options.length ? 'ghost' : 'primary'} disabled={busy} onClick={() => void log(null)}>
              {task.options.length ? 'Ohne Angabe eintragen' : 'Eintragen'}
            </Button>
          </div>
        )}
      </main>
    </Screen>
  )
}
