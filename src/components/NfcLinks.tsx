import { useState } from 'react'
import { useData } from '../lib/data'
import { useSession } from '../lib/session'

export function NfcLinks() {
  const { tasks } = useData()
  const { family } = useSession()
  const [copied, setCopied] = useState('')
  if (!family) return null
  const copy = async (kind: string) => {
    await navigator.clipboard.writeText(`${window.location.origin}/nfc/${kind}?code=${family.join_code}`)
    setCopied(kind); setTimeout(() => setCopied(''), 2000)
  }
  return (
    <div className="rounded-3xl border border-line bg-card">
      <p className="p-4 pb-2 text-[15px] leading-snug text-muted">
        Link kopieren und mit der App „NFC Tools“ als URL auf den Sticker schreiben. Im Link steckt euer Familien-Code.
      </p>
      <ul className="divide-y divide-line">
        {tasks.filter((t) => t.kind !== 'custom').map((t) => (
          <li key={t.id}>
            <button onClick={() => void copy(t.kind)} className="flex h-14 w-full items-center gap-3 px-4 text-left text-[17px] font-medium">
              <span className="text-2xl">{t.emoji}</span> {t.name}
              <span className="ml-auto text-[15px] text-accent">{copied === t.kind ? 'Kopiert ✓' : 'Link kopieren'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
