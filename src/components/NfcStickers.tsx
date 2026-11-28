import { useState } from 'react'
import { useSession } from '../lib/session'
import { useData } from '../lib/data'
import { friendlyError, supabase } from '../lib/supabase'
import { isIOS } from '../lib/platform'
import { Button, ErrorText, Sheet } from './ui'

type NDEFReaderLike = { write: (msg: { records: { recordType: string; data: string }[] }) => Promise<void> }
const canWriteNfc = () => typeof window !== 'undefined' && 'NDEFReader' in window

/** Abschnitt in den Einstellungen: Links für die NFC-Sticker */
export function NfcStickers() {
  const { family } = useSession()
  const { tasks } = useData()
  const [token, setToken] = useState(family?.nfc_token)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [help, setHelp] = useState(false)
  const [rotate, setRotate] = useState(false)
  const [busy, setBusy] = useState(false)

  if (!token) {
    return <p className="rounded-3xl border border-line bg-card p-4 text-[15px] text-muted">Für NFC-Sticker muss Noah noch ein Datenbank-Update ausführen.</p>
  }
  const url = (taskId: string) => `${window.location.origin}/n/${token}/${taskId}`

  const copy = async (taskId: string, name: string) => {
    setError('')
    try { await navigator.clipboard.writeText(url(taskId)); setMsg(`Link für „${name}“ kopiert`) }
    catch { setMsg(url(taskId)) }
  }
  const write = async (taskId: string, name: string) => {
    setError(''); setMsg(`Halte jetzt den Sticker an die Rückseite des Handys …`)
    try {
      const r = new (window as unknown as { NDEFReader: new () => NDEFReaderLike }).NDEFReader()
      await r.write({ records: [{ recordType: 'url', data: url(taskId) }] })
      setMsg(`✓ Sticker für „${name}“ ist fertig`)
    } catch (e) { setMsg(''); setError(e instanceof Error && e.name === 'NotAllowedError' ? 'NFC ist nicht erlaubt. Bitte NFC in den Handy-Einstellungen einschalten.' : 'Das Schreiben hat nicht geklappt. Nochmal versuchen.') }
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-line rounded-3xl border border-line bg-card">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-center gap-2 py-2 pl-4 pr-2">
            <span className="text-2xl">{t.emoji}</span>
            <span className="min-w-0 flex-1 truncate text-[17px] font-medium">{t.name}</span>
            {canWriteNfc() && <button onClick={() => void write(t.id, t.name)} className="rounded-xl bg-accent-soft px-3 py-2 text-sm font-semibold text-accent">Schreiben</button>}
            <button onClick={() => void copy(t.id, t.name)} className="rounded-xl px-3 py-2 text-sm font-semibold text-accent active:bg-line">Link kopieren</button>
          </li>
        ))}
      </ul>
      {msg && <p className="animate-fade break-all rounded-2xl bg-accent-soft px-4 py-3 text-[15px]">{msg}</p>}
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-4 px-1 text-[15px] font-medium">
        <button onClick={() => setHelp(true)} className="text-accent">So geht’s</button>
        <button onClick={() => setRotate(true)} className="text-muted">Sticker-Code erneuern</button>
      </div>

      <Sheet open={help} onClose={() => setHelp(false)} title="NFC-Sticker einrichten">
        <ol className="flex list-decimal flex-col gap-3 pb-4 pl-5 text-[16px] leading-snug">
          <li>NFC-Sticker kaufen, am besten <b>NTAG215</b> oder <b>NTAG213</b> (z. B. 10 Stück für ca. 8 €).</li>
          {canWriteNfc()
            ? <li>Hier bei der Aufgabe auf <b>Schreiben</b> tippen und den Sticker an die Rückseite des Handys halten. Fertig.</li>
            : <>
                <li>Kostenlose App <b>„NFC Tools“</b> installieren{isIOS() ? ' (App Store)' : ''}.</li>
                <li>Hier bei der Aufgabe auf <b>Link kopieren</b> tippen.</li>
                <li>In NFC Tools: <b>Schreiben → Datensatz hinzufügen → URL</b>, Link einfügen, dann <b>Schreiben</b> und den Sticker ans Handy halten.</li>
              </>}
          <li>Sticker aufkleben: <b>🍖 Futter</b> an den Kühlschrank oder Futtereimer, <b>🦮 Gassi</b> an die Haustür oder Leine.</li>
          <li>Handy an den Sticker halten, Mitteilung antippen, großen Knopf kurz gedrückt halten. Eingetragen!</li>
        </ol>
        <p className="pb-4 text-sm text-muted">iPhone: NFC funktioniert ab iPhone XS ohne extra App, das Handy muss entsperrt sein. Beim ersten Mal fragt der Sticker „Wer bist du?“.</p>
      </Sheet>

      <Sheet open={rotate} onClose={() => setRotate(false)} title="Sticker-Code erneuern?">
        <div className="flex flex-col gap-4 pb-2">
          <p className="text-[17px]">Alle bisherigen Sticker funktionieren danach nicht mehr und müssen neu beschrieben werden. Nur nötig, wenn ein Sticker in fremde Hände gekommen ist.</p>
          <Button variant="danger" loading={busy} onClick={async () => {
            setBusy(true)
            const { data, error } = await supabase.rpc('rotate_nfc_token')
            setBusy(false)
            if (error) { setError(friendlyError(error)); return }
            setToken(data as string); setRotate(false); setMsg('Neuer Code. Bitte alle Sticker neu beschreiben.')
          }}>Erneuern</Button>
          <Button variant="secondary" onClick={() => setRotate(false)}>Abbrechen</Button>
        </div>
      </Sheet>
    </div>
  )
}
