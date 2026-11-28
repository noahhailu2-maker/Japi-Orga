import { useState, type FormEvent } from 'react'
import { Button, ErrorText, Sheet, TextField } from '../../components/ui'
import { useSession } from '../../lib/session'
import { friendlyError, type DogInfo } from '../../lib/supabase'
import { ageLabel, fmtDate } from '../../lib/time'

const FIELDS: { key: keyof DogInfo; label: string; placeholder?: string; type?: string; inputMode?: 'tel' | 'text' }[] = [
  { key: 'birthday', label: 'Geburtstag', type: 'date' },
  { key: 'breed', label: 'Rasse', placeholder: 'z. B. Labrador, braun' },
  { key: 'chip', label: 'Chipnummer', placeholder: '15 Ziffern' },
  { key: 'vet_name', label: 'Tierarzt', placeholder: 'Name der Praxis' },
  { key: 'vet_phone', label: 'Telefon Tierarzt', inputMode: 'tel', placeholder: '0…' },
  { key: 'vet_address', label: 'Adresse Tierarzt' },
  { key: 'insurance', label: 'Versicherung', placeholder: 'Haftpflicht / OP-Versicherung, Nummer' },
  { key: 'allergies', label: 'Allergien / Medikamente' },
  { key: 'notes', label: 'Sonstiges', placeholder: 'z. B. Angst vor Böllern' },
]

export function EmergencySection() {
  const { family } = useSession()
  const [edit, setEdit] = useState(false)
  const info = family?.dog_info ?? {}
  const rows = FIELDS.filter((f) => info[f.key])
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Notfall-Karte</h2>
        <button onClick={() => setEdit(true)} className="text-[15px] font-semibold text-accent">Bearbeiten</button>
      </div>
      <div className="rounded-3xl border border-line bg-card p-4">
        {info.vet_phone && (
          <a href={`tel:${info.vet_phone.replace(/[^\d+]/g, '')}`} className="mb-3 flex h-14 items-center justify-center gap-2 rounded-2xl bg-danger text-[17px] font-semibold text-white active:brightness-95">
            📞 Tierarzt anrufen
          </a>
        )}
        {rows.length === 0 ? (
          <p className="py-2 text-center text-[15px] text-muted">Tierarzt, Chipnummer, Versicherung … alles an einem Ort, falls es schnell gehen muss.</p>
        ) : (
          <dl className="divide-y divide-line">
            {rows.map((f) => (
              <div key={f.key} className="flex gap-3 py-2.5 text-[15px]">
                <dt className="w-32 shrink-0 text-muted">{f.label}</dt>
                <dd className="min-w-0 flex-1 break-words font-medium">
                  {f.key === 'birthday' ? `${fmtDate(info.birthday!)} (${ageLabel(info.birthday)})` : info[f.key]}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <Sheet open={edit} onClose={() => setEdit(false)} title="Notfall-Karte">
        {edit && <EmergencyForm onClose={() => setEdit(false)} />}
      </Sheet>
    </section>
  )
}

function EmergencyForm({ onClose }: { onClose: () => void }) {
  const { family, updateFamily } = useSession()
  const [draft, setDraft] = useState<DogInfo>(family?.dog_info ?? {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const clean = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, (v ?? '').trim()]).filter(([, v]) => v)) as DogInfo
    try { await updateFamily({ dog_info: clean }); onClose() } catch (err) { setError(friendlyError(err)); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
      {FIELDS.map((f) => (
        <TextField key={f.key} label={f.label} type={f.type ?? 'text'} inputMode={f.inputMode} placeholder={f.placeholder}
          value={draft[f.key] ?? ''} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} maxLength={300} />
      ))}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" loading={busy}>Speichern</Button>
    </form>
  )
}
