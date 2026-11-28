import { useState, type FormEvent } from 'react'
import { Button, ErrorText, Sheet, TextField } from '../../components/ui'
import { useData } from '../../lib/data'
import { friendlyError, type DogEvent } from '../../lib/supabase'
import { dueLabel, fmtDate, fmtDateTime, toLocalInput } from '../../lib/time'

const PRESETS = [
  { title: 'Tierarzt', emoji: '🩺', repeat: null },
  { title: 'Impfung', emoji: '💉', repeat: 365 },
  { title: 'Wurmkur', emoji: '💊', repeat: 90 },
  { title: 'Floh- & Zeckenschutz', emoji: '🪲', repeat: 30 },
  { title: 'Krallen schneiden', emoji: '✂️', repeat: 42 },
  { title: 'Hundeschule', emoji: '🎓', repeat: 7 },
]
const EMOJIS = ['📅', '🩺', '💉', '💊', '🪲', '✂️', '🎓', '🛁', '🐕', '🏥', '🧳', '🎂']

export const activeEvents = (events: DogEvent[]) => events.filter((e) => !e.done_at || e.repeat_days)
export const isUrgent = (e: DogEvent) => new Date(e.due_at).getTime() - Date.now() < 3 * 86400000

export function EventRow({ e, onOpen }: { e: DogEvent; onOpen: () => void }) {
  const urgent = isUrgent(e)
  const overdue = new Date(e.due_at).getTime() < Date.now()
  return (
    <button onClick={onOpen} className="flex w-full items-center gap-3 py-3 text-left">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-bg text-2xl">{e.emoji}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-semibold">{e.title}</span>
        <span className="block truncate text-[14px] text-muted">{fmtDateTime(e.due_at)}{e.repeat_days ? ` · alle ${e.repeat_days} Tage` : ''}</span>
      </span>
      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[13px] font-semibold ${overdue ? 'bg-danger/15 text-danger' : urgent ? 'bg-accent-soft text-accent' : 'bg-bg text-muted'}`}>
        {dueLabel(e.due_at)}
      </span>
    </button>
  )
}

export function EventsSection() {
  const { events } = useData()
  const [open, setOpen] = useState<DogEvent | 'new' | null>(null)
  const active = activeEvents(events)
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Termine</h2>
        <button onClick={() => setOpen('new')} className="text-[15px] font-semibold text-accent">+ Neu</button>
      </div>
      <div className="rounded-3xl border border-line bg-card px-4">
        {active.length === 0 ? (
          <p className="py-5 text-center text-[15px] text-muted">Noch keine Termine. Tierarzt, Impfung, Wurmkur …</p>
        ) : (
          <ul className="divide-y divide-line">{active.map((e) => <li key={e.id}><EventRow e={e} onOpen={() => setOpen(e)} /></li>)}</ul>
        )}
      </div>
      <EventSheet event={open} onClose={() => setOpen(null)} />
    </section>
  )
}

export function EventSheet({ event, onClose }: { event: DogEvent | 'new' | null; onClose: () => void }) {
  return (
    <Sheet open={!!event} onClose={onClose} title={event === 'new' ? 'Neuer Termin' : 'Termin'}>
      {event && <EventForm key={event === 'new' ? 'new' : event.id} event={event === 'new' ? null : event} onClose={onClose} />}
    </Sheet>
  )
}

function EventForm({ event, onClose }: { event: DogEvent | null; onClose: () => void }) {
  const { saveEvent, completeEvent, deleteEvent } = useData()
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(10, 0, 0, 0)
  const [title, setTitle] = useState(event?.title ?? '')
  const [emoji, setEmoji] = useState(event?.emoji ?? '📅')
  const [due, setDue] = useState(toLocalInput(event ? new Date(event.due_at) : tomorrow))
  const [repeat, setRepeat] = useState<string>(event?.repeat_days ? String(event.repeat_days) : '')
  const [notes, setNotes] = useState(event?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !due) return
    setBusy(true); setError('')
    try {
      await saveEvent({ id: event?.id, title: title.trim(), emoji, due_at: new Date(due).toISOString(), repeat_days: repeat ? Number(repeat) : null, notes: notes.trim() || null })
      onClose()
    } catch (err) { setError(friendlyError(err)); setBusy(false) }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
      {!event && (
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button key={p.title} type="button" onClick={() => { setTitle(p.title); setEmoji(p.emoji); setRepeat(p.repeat ? String(p.repeat) : '') }}
              className={`rounded-full border px-3 py-1.5 text-[14px] font-medium ${title === p.title ? 'border-accent bg-accent-soft' : 'border-line bg-card'}`}>
              {p.emoji} {p.title}
            </button>
          ))}
        </div>
      )}
      <TextField label="Was?" value={title} maxLength={80} placeholder="z. B. Tierarzt Dr. Müller" onChange={(e) => setTitle(e.target.value)} />
      <div className="grid grid-cols-6 gap-1.5">
        {EMOJIS.map((x) => (
          <button key={x} type="button" onClick={() => setEmoji(x)} className={`flex aspect-square items-center justify-center rounded-xl text-2xl ${emoji === x ? 'bg-accent-soft ring-2 ring-accent' : 'border border-line bg-card'}`}>{x}</button>
        ))}
      </div>
      <TextField label="Wann?" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
      <label className="block">
        <span className="mb-2 block text-sm font-medium text-muted">Wiederholen</span>
        <select value={repeat} onChange={(e) => setRepeat(e.target.value)} className="h-14 w-full rounded-2xl border border-line bg-card px-4 text-[17px] outline-none focus:border-accent">
          <option value="">Einmalig</option>
          <option value="7">Jede Woche</option>
          <option value="14">Alle 2 Wochen</option>
          <option value="30">Jeden Monat</option>
          <option value="42">Alle 6 Wochen</option>
          <option value="90">Alle 3 Monate</option>
          <option value="180">Alle 6 Monate</option>
          <option value="365">Jedes Jahr</option>
          {repeat && !['7', '14', '30', '42', '90', '180', '365'].includes(repeat) && <option value={repeat}>Alle {repeat} Tage</option>}
        </select>
      </label>
      <TextField label="Notiz (optional)" value={notes} maxLength={500} placeholder="z. B. Impfpass mitnehmen" onChange={(e) => setNotes(e.target.value)} />
      {event?.done_at && <p className="text-sm text-muted">Zuletzt erledigt am {fmtDate(event.done_at)}</p>}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" loading={busy} disabled={!title.trim()}>Speichern</Button>
      {event && (
        <>
          <Button type="button" variant="secondary" onClick={async () => { await completeEvent(event); onClose() }}>
            ✓ Erledigt{event.repeat_days ? ' (nächsten Termin planen)' : ''}
          </Button>
          <Button type="button" variant="ghost" className="h-11 text-[15px]" onClick={() => { void deleteEvent(event.id); onClose() }}>Termin löschen</Button>
        </>
      )}
    </form>
  )
}
