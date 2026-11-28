import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { BackButton, Button, ErrorText, Screen, Spinner } from '../components/ui'
import { ensureSignedIn, useSession } from '../lib/session'
import { formatCode } from '../lib/platform'
import { friendlyError, supabase } from '../lib/supabase'
import { ProfileForm } from './ProfileForm'
import { Header } from './CreateFamily'

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
type Existing = { id: string; display_name: string; emoji: string }

export function JoinFamily() {
  const nav = useNavigate()
  const params = useParams()
  const { joinFamily, rejoinFamily } = useSession()
  const fromLink = clean(params.code ?? '')
  const [code, setCode] = useState(fromLink)
  const [step, setStep] = useState<'code' | 'who' | 'new'>('code')
  const [existing, setExisting] = useState<Existing[]>([])
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const check = async (c: string) => {
    setChecking(true); setError('')
    try {
      await ensureSignedIn()
      const { data, error: e } = await supabase.rpc('family_members_by_code', { p_code: c })
      if (e) throw e
      if (!data || data.length === 0) { setError('Diesen Code gibt es nicht. Bitte nochmal genau prüfen.'); setStep('code'); return }
      setExisting(data)
      setStep('who')
    } catch (err) { setError(friendlyError(err)); setStep('code') }
    finally { setChecking(false) }
  }

  // Link aus QR-Code: Code direkt prüfen
  useEffect(() => { if (fromLink.length === 6) void check(fromLink) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const next = (e: FormEvent) => { e.preventDefault(); if (code.length === 6) void check(code) }

  const back = () => (step === 'code' ? nav('/') : setStep(step === 'new' ? 'who' : 'code'))

  return (
    <Screen>
      <div className="flex h-12 items-center"><BackButton onClick={back} /></div>

      {step === 'code' && (
        <form onSubmit={next} className="flex flex-1 flex-col gap-6">
          <Header title="Familie beitreten" text="Gib den 6-stelligen Code ein. Du findest ihn bei jemandem aus der Familie unter „Familie einladen“." />
          <label className="block">
            <span className="sr-only">Familien-Code</span>
            <input
              value={formatCode(code).trim()}
              onChange={(e) => setCode(clean(e.target.value))}
              placeholder="ABC 123"
              autoFocus={!fromLink}
              autoCapitalize="characters"
              autoComplete="one-time-code"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              className="h-20 w-full rounded-3xl border border-line bg-card text-center font-mono text-4xl font-bold tracking-[0.2em] text-ink uppercase outline-none transition placeholder:text-muted/40 focus:border-accent focus:ring-4 focus:ring-accent/15"
            />
          </label>
          <p className="text-center text-[15px] text-muted">Oder einfach den QR-Code mit der Handy-Kamera scannen.</p>
          <ErrorText>{error}</ErrorText>
          <div className="mt-auto pt-2">
            <Button type="submit" disabled={code.length !== 6} loading={checking}>Weiter</Button>
          </div>
        </form>
      )}

      {step === 'who' && (
        <div className="flex flex-1 flex-col gap-5">
          <Header title="Wer bist du?" text="Warst du schon mal dabei (z. B. auf einem anderen Handy)? Dann tippe auf deinen Namen." />
          {checking ? <Spinner className="mx-auto text-muted" /> : (
            <div className="flex flex-col gap-2">
              {existing.map((m) => (
                <button key={m.id} disabled={!!busyId}
                  onClick={async () => {
                    setBusyId(m.id); setError('')
                    try { await rejoinFamily({ code, memberId: m.id }) }
                    catch (err) { setError(friendlyError(err)); setBusyId(null) }
                  }}
                  className="flex h-16 items-center gap-3 rounded-2xl border border-line bg-card px-4 text-left active:scale-[0.98] disabled:opacity-60">
                  <span className="text-3xl">{m.emoji}</span>
                  <span className="flex-1 text-[18px] font-semibold">Ich bin {m.display_name}</span>
                  {busyId === m.id ? <Spinner className="text-muted" /> : <span className="text-xl text-muted">›</span>}
                </button>
              ))}
            </div>
          )}
          <ErrorText>{error}</ErrorText>
          <div className="mt-auto pt-2">
            <Button variant="secondary" onClick={() => setStep('new')}>Ich bin neu dabei</Button>
          </div>
        </div>
      )}

      {step === 'new' && (
        <div className="flex flex-1 flex-col gap-6">
          <Header title="Und wie heißt du?" text={`Code ${formatCode(code)} · Wähle deinen Namen und ein Zeichen.`} />
          <ProfileForm submitLabel="Beitreten" onSubmit={async ({ name, emoji }) => { await joinFamily({ code, name, emoji }) }} />
        </div>
      )}
    </Screen>
  )
}
