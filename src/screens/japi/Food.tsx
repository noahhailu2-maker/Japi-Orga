import { useState, type FormEvent } from 'react'
import { Button, ErrorText, Sheet, TextField } from '../../components/ui'
import { useSession } from '../../lib/session'
import { friendlyError, type Family } from '../../lib/supabase'
import { fmtDate } from '../../lib/time'

/** Rest in kg und Tage, die das Futter noch reicht (null = nicht eingerichtet) */
export function foodLeft(f: Family | null) {
  if (!f || f.food_stock_kg == null || !f.food_daily_g || !f.food_stock_set_at) return null
  const days = (Date.now() - new Date(f.food_stock_set_at).getTime()) / 86400000
  const kg = Math.max(0, Number(f.food_stock_kg) - (f.food_daily_g / 1000) * days)
  return { kg, days: Math.floor(kg / (f.food_daily_g / 1000)) }
}

export function FoodSection() {
  const { family } = useSession()
  const [open, setOpen] = useState(false)
  const left = foodLeft(family)
  const low = left && left.days < 5
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Futter-Vorrat</h2>
        <button onClick={() => setOpen(true)} className="text-[15px] font-semibold text-accent">{left ? 'Ändern' : 'Einrichten'}</button>
      </div>
      <button onClick={() => setOpen(true)} className={`flex w-full items-center gap-4 rounded-3xl border p-4 text-left ${low ? 'border-danger/40 bg-danger/10' : 'border-line bg-card'}`}>
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-bg text-2xl">🛍️</span>
        {left ? (
          <span className="min-w-0 flex-1">
            <span className={`block text-[19px] font-bold ${low ? 'text-danger' : ''}`}>
              {left.days <= 0 ? 'Futter ist alle!' : `Reicht noch ca. ${left.days} ${left.days === 1 ? 'Tag' : 'Tage'}`}
            </span>
            <span className="block text-[14px] text-muted">
              ca. {left.kg.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg übrig · {family!.food_daily_g} g pro Tag
            </span>
          </span>
        ) : (
          <span className="flex-1 text-[15px] text-muted">Trag ein, wie viel Futter da ist. Die App sagt rechtzeitig Bescheid, wenn es knapp wird.</span>
        )}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Futter-Vorrat">
        {open && <FoodForm onClose={() => setOpen(false)} />}
      </Sheet>
    </section>
  )
}

function FoodForm({ onClose }: { onClose: () => void }) {
  const { family, updateFamily } = useSession()
  const left = foodLeft(family)
  const [kg, setKg] = useState(left ? left.kg.toFixed(1).replace('.', ',') : '')
  const [daily, setDaily] = useState(family?.food_daily_g ? String(family.food_daily_g) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const kgNum = Number(kg.replace(',', '.'))
  const dailyNum = Math.round(Number(daily))
  const valid = kgNum >= 0 && kg !== '' && dailyNum > 0 && dailyNum < 3000

  const save = async (stock: number) => {
    setBusy(true)
    try {
      await updateFamily({ food_stock_kg: Math.round(stock * 100) / 100, food_daily_g: dailyNum, food_stock_set_at: new Date().toISOString() })
      onClose()
    } catch (err) { setError(friendlyError(err)); setBusy(false) }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); if (valid) void save(kgNum) }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
      <TextField label="Wie viel Futter ist gerade da? (kg)" inputMode="decimal" placeholder="z. B. 12" value={kg} onChange={(e) => setKg(e.target.value)} />
      <TextField label="Wie viel isst sie pro Tag? (Gramm)" inputMode="numeric" placeholder="z. B. 300" value={daily} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ''))} />
      {family?.food_stock_set_at && <p className="text-sm text-muted">Zuletzt eingetragen am {fmtDate(family.food_stock_set_at)}.</p>}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" loading={busy} disabled={!valid}>Speichern</Button>
      {left && dailyNum > 0 && (
        <div className="flex gap-2">
          {[12, 15].map((n) => (
            <Button key={n} type="button" variant="secondary" disabled={busy} onClick={() => void save(left.kg + n)}>+ {n} kg Sack</Button>
          ))}
        </div>
      )}
    </form>
  )
}
