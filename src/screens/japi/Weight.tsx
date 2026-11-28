import { useState, type FormEvent } from 'react'
import { Button, ErrorText, Sheet, TextField } from '../../components/ui'
import { useData } from '../../lib/data'
import { friendlyError } from '../../lib/supabase'
import { fmtDate, toLocalInput } from '../../lib/time'

export function WeightSection() {
  const { weights, deleteWeight } = useData()
  const [adding, setAdding] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const last = weights[weights.length - 1]
  const prev = weights[weights.length - 2]
  const diff = last && prev ? last.kg - prev.kg : null

  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Gewicht</h2>
        <button onClick={() => setAdding(true)} className="text-[15px] font-semibold text-accent">+ Wiegen</button>
      </div>
      <div className="rounded-3xl border border-line bg-card p-4">
        {!last ? (
          <p className="py-2 text-center text-[15px] text-muted">Noch nicht gewogen. Trag das erste Gewicht ein.</p>
        ) : (
          <>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums">{last.kg.toLocaleString('de-DE')} kg</span>
              {diff !== null && diff !== 0 && (
                <span className={`text-[15px] font-semibold ${diff > 0 ? 'text-accent' : 'text-muted'}`}>{diff > 0 ? '+' : ''}{diff.toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg</span>
              )}
              <span className="ml-auto text-sm text-muted">{fmtDate(last.measured_on)}</span>
            </div>
            {weights.length > 1 && <WeightChart points={weights.map((w) => ({ x: new Date(w.measured_on).getTime(), y: w.kg }))} />}
            <button onClick={() => setShowAll(!showAll)} className="mt-2 text-[14px] font-medium text-accent">{showAll ? 'Weniger' : `Alle ${weights.length} Messungen`}</button>
            {showAll && (
              <ul className="mt-2 divide-y divide-line">
                {[...weights].reverse().map((w) => (
                  <li key={w.id} className="flex items-center py-2 text-[15px]">
                    <span className="flex-1 text-muted">{fmtDate(w.measured_on)}</span>
                    <span className="font-semibold tabular-nums">{w.kg.toLocaleString('de-DE')} kg</span>
                    <button onClick={() => void deleteWeight(w.id)} className="ml-2 flex size-8 items-center justify-center rounded-full text-muted active:bg-line" aria-label="Messung löschen">✕</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Gewicht eintragen">
        {adding && <WeightForm onClose={() => setAdding(false)} />}
      </Sheet>
    </section>
  )
}

function WeightForm({ onClose }: { onClose: () => void }) {
  const { addWeight } = useData()
  const [kg, setKg] = useState('')
  const [day, setDay] = useState(toLocalInput(new Date()).slice(0, 10))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const value = Number(kg.replace(',', '.'))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!(value > 0)) return
    setBusy(true)
    try { await addWeight(value, day); onClose() } catch (err) { setError(friendlyError(err)); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
      <TextField label="Gewicht in kg" inputMode="decimal" autoFocus placeholder="z. B. 18,4" value={kg} onChange={(e) => setKg(e.target.value)} />
      <TextField label="Datum" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
      <ErrorText>{error}</ErrorText>
      <Button type="submit" loading={busy} disabled={!(value > 0 && value < 150)}>Speichern</Button>
    </form>
  )
}

function WeightChart({ points }: { points: { x: number; y: number }[] }) {
  const W = 320, H = 90, P = 6
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) - 0.5, y1 = Math.max(...ys) + 0.5
  const sx = (x: number) => P + ((x - x0) / Math.max(1, x1 - x0)) * (W - 2 * P)
  const sy = (y: number) => H - P - ((y - y0) / Math.max(0.1, y1 - y0)) * (H - 2 * P)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-24 w-full" preserveAspectRatio="none" aria-label="Gewichtsverlauf">
      <path d={`${d} L${sx(x1)} ${H} L${sx(x0)} ${H} Z`} fill="var(--accent)" opacity=".12" />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {points.map((p, i) => <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r="3" fill="var(--accent)" />)}
    </svg>
  )
}
