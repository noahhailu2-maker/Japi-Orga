import { useMemo, useState } from 'react'
import { Screen } from '../components/ui'
import { BottomNav } from '../components/BottomNav'
import { useSession } from '../lib/session'
import { LogEditSheet } from '../components/LogSheets'
import { LogRow } from '../components/LogRow'
import { useData } from '../lib/data'
import type { Log } from '../lib/supabase'
import { addDays, dayLabel, isoWeekday, startOfDay, WEEKDAYS } from '../lib/time'

export function History() {
  const { logs, allTasks } = useData()
  const { family } = useSession()
  const [open, setOpen] = useState<Log | null>(null)
  const [tab, setTab] = useState<'tage' | 'statistik'>('tage')

  const days = useMemo(() => {
    const map = new Map<number, Log[]>()
    for (const l of logs) {
      const k = startOfDay(new Date(l.done_at)).getTime()
      map.set(k, [...(map.get(k) ?? []), l])
    }
    return [...map.entries()].sort((a, b) => b[0] - a[0])
  }, [logs])


  return (
    <Screen className="pb-28">
      <h1 className="pt-6 text-[28px] font-bold tracking-tight">Verlauf</h1>
      <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-line/60 p-1" role="tablist">
        {(['tage', 'statistik'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`h-10 rounded-xl text-[15px] font-semibold ${tab === t ? 'bg-card shadow-sm' : 'text-muted'}`}>
            {t === 'tage' ? 'Tage' : 'Statistik'}
          </button>
        ))}
      </div>

      {tab === 'statistik' ? <Stats /> : (
      <div className="mt-6 flex flex-col gap-6 pb-8">
        <p className="-mt-2 text-[15px] text-muted">Die letzten 30 Tage. Tippe auf einen Eintrag, um eine Notiz zu ergänzen oder ihn zu löschen.</p>
        {days.length === 0 && <p className="py-8 text-center text-muted">Noch keine Einträge.</p>}
        {days.map(([day, items]) => {
          const counts = allTasks
            .map((t) => ({ t, n: items.filter((l) => l.task_id === t.id).length }))
            .filter((x) => x.n > 0)
          return (
            <section key={day}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-bold">{dayLabel(new Date(day))}</h2>
                <p className="truncate text-sm text-muted">{counts.map(({ t, n }) => `${t.emoji} ${n}×`).join('  ')}</p>
              </div>
              <ul className="divide-y divide-line rounded-3xl border border-line bg-card px-4">
                {items.map((l) => <LogRow key={l.id} log={l} onOpen={() => setOpen(l)} />)}
              </ul>
            </section>
          )
        })}
      </div>
      )}

      <LogEditSheet log={open} onClose={() => setOpen(null)} />
      {family && <BottomNav dogName={family.dog_name} />}
    </Screen>
  )
}

function Stats() {
  const { logs, tasks } = useData()
  const { members } = useSession()
  const [range, setRange] = useState<7 | 30>(7)
  const since = addDays(startOfDay(), -(range - 1)).getTime()
  const inRange = logs.filter((l) => new Date(l.done_at).getTime() >= since)
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfDay(), i - 6))

  return (
    <div className="mt-6 flex flex-col gap-6 pb-8">
      <div className="flex gap-2">
        {([7, 30] as const).map((r) => (
          <button key={r} onClick={() => setRange(r)} className={`rounded-full px-4 py-2 text-[15px] font-semibold ${range === r ? 'bg-accent text-accent-ink' : 'border border-line bg-card text-muted'}`}>
            {r === 7 ? 'Diese Woche' : '30 Tage'}
          </button>
        ))}
      </div>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold uppercase tracking-wide text-muted">Aufgaben</h2>
        <ul className="divide-y divide-line rounded-3xl border border-line bg-card px-4">
          {tasks.map((t) => {
            const n = inRange.filter((l) => l.task_id === t.id).length
            const goal = t.times_per_day * range
            return (
              <li key={t.id} className="py-3">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{t.emoji}</span>
                  <span className="flex-1 text-[16px] font-semibold">{t.name}</span>
                  <span className="tabular-nums text-[16px] font-bold">{n}×</span>
                  {goal > 0 && <span className="w-14 text-right text-sm text-muted">von {goal}</span>}
                </div>
                {goal > 0 && (
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (n / goal) * 100)}%` }} />
                  </div>
                )}
                {range === 7 && (
                  <div className="mt-2 grid grid-cols-7 gap-1 text-center">
                    {days.map((d) => {
                      const c = logs.filter((l) => l.task_id === t.id && startOfDay(new Date(l.done_at)).getTime() === d.getTime()).length
                      const full = t.times_per_day > 0 ? c >= t.times_per_day : c > 0
                      return (
                        <div key={d.getTime()}>
                          <div className={`mx-auto flex size-8 items-center justify-center rounded-lg text-[13px] font-bold ${full ? 'bg-accent text-accent-ink' : c > 0 ? 'bg-accent-soft text-accent' : 'bg-bg text-muted'}`}>{c || ''}</div>
                          <div className="mt-0.5 text-[11px] text-muted">{WEEKDAYS[isoWeekday(d) - 1]}</div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold uppercase tracking-wide text-muted">Wer hat wie viel gemacht?</h2>
        <ul className="divide-y divide-line rounded-3xl border border-line bg-card px-4">
          {members
            .map((m) => ({ m, n: inRange.filter((l) => l.member_id === m.id).length }))
            .sort((a, b) => b.n - a.n)
            .map(({ m, n }) => (
              <li key={m.id} className="flex items-center gap-3 py-3">
                <span className="text-2xl">{m.emoji}</span>
                <span className="flex-1 text-[16px] font-semibold">{m.display_name}</span>
                <span className="text-sm text-muted">
                  {tasks.map((t) => ({ t, c: inRange.filter((l) => l.member_id === m.id && l.task_id === t.id).length })).filter((x) => x.c).map(({ t, c }) => `${t.emoji}${c}`).join('  ')}
                </span>
                <span className="w-10 text-right tabular-nums text-[16px] font-bold">{n}</span>
              </li>
            ))}
        </ul>
      </section>
    </div>
  )
}
