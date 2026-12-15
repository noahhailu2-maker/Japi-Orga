import { useCallback, useEffect, useState } from 'react'
import { Button, ErrorText, Spinner } from '../components/ui'
import { useSession } from '../lib/session'
import { friendlyError, type Member } from '../lib/supabase'
import { Header } from './CreateFamily'

type Person = Pick<Member, 'id' | 'display_name' | 'emoji'>

/** „Wer bist du?“: verbindet dieses Gerät (oder Safari nach dem NFC-Scan) mit einer vorhandenen Person. */
export function LinkDevice({ code, onNew, onWrongCode }: { code: string; onNew: () => void; onWrongCode: () => void }) {
  const { peopleByCode, linkDevice } = useSession()
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(() => {
    setError('')
    peopleByCode(code).then(setPeople).catch((e) => setError(friendlyError(e)))
  }, [code, peopleByCode])
  useEffect(load, [load])

  const pick = async (p: Person) => {
    setBusy(p.id); setError('')
    try { await linkDevice(code, p.id) } catch (e) { setError(friendlyError(e)); setBusy('') }
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <Header title="Wer bist du?" text="Tippe auf deinen Namen. Das musst du auf diesem Handy nur einmal machen." />
      <ErrorText>{error}</ErrorText>
      {!people && !error && <div className="flex justify-center py-8 text-muted"><Spinner /></div>}
      {people && (
        <div className="flex flex-col gap-3">
          {people.map((p) => (
            <Button key={p.id} variant="secondary" className="justify-start" loading={busy === p.id} disabled={!!busy} onClick={() => void pick(p)}>
              <span className="text-2xl">{p.emoji}</span> {p.display_name}
            </Button>
          ))}
          <Button variant="ghost" onClick={onNew}>Ich bin neu hier</Button>
        </div>
      )}
      {error && <Button variant="secondary" onClick={onWrongCode}>Code eingeben</Button>}
    </div>
  )
}

