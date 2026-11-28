import { useEffect, useRef, useState } from 'react'
import { Button, ErrorText, Sheet, Spinner, TextField } from '../../components/ui'
import { useData } from '../../lib/data'
import { useSession } from '../../lib/session'
import { friendlyError, type Photo } from '../../lib/supabase'
import { fmtDate } from '../../lib/time'

type P = Photo & { url?: string }

export function PhotosSection() {
  const { photos, uploadPhoto } = useData()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<File | null>(null)
  const [caption, setCaption] = useState('')
  const [view, setView] = useState<P | null>(null)
  const [showAll, setShowAll] = useState(false)
  const list = showAll ? photos : photos.slice(0, 9)

  const upload = async () => {
    if (!pending) return
    setBusy(true); setError('')
    try { await uploadPhoto(pending, caption.trim() || undefined); setPending(null); setCaption('') }
    catch (e) { setError(friendlyError(e)) }
    finally { setBusy(false) }
  }

  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Fotoalbum</h2>
        <button onClick={() => input.current?.click()} className="text-[15px] font-semibold text-accent">+ Foto</button>
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setPending(f); e.target.value = '' }} />
      {photos.length === 0 ? (
        <button onClick={() => input.current?.click()} className="w-full rounded-3xl border border-dashed border-line p-6 text-center text-[15px] text-muted">
          📷 Noch keine Fotos. Das erste Bild hinzufügen.
        </button>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1.5 overflow-hidden rounded-3xl">
            {list.map((p) => (
              <button key={p.id} onClick={() => setView(p)} className="aspect-square bg-line" aria-label={p.caption ?? 'Foto ansehen'}>
                {p.url && <img src={p.url} alt="" loading="lazy" className="size-full object-cover" />}
              </button>
            ))}
          </div>
          {photos.length > 9 && (
            <button onClick={() => setShowAll(!showAll)} className="mt-2 px-1 text-[14px] font-medium text-accent">{showAll ? 'Weniger' : `Alle ${photos.length} Fotos`}</button>
          )}
        </>
      )}

      <Sheet open={!!pending} onClose={() => !busy && setPending(null)} title="Foto hinzufügen">
        {pending && (
          <div className="flex flex-col gap-4 pb-2">
            <Preview file={pending} />
            <TextField label="Beschreibung (freiwillig)" placeholder="z. B. Erster Schnee ❄️" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={200} />
            <ErrorText>{error}</ErrorText>
            <Button onClick={() => void upload()} loading={busy}>Hochladen</Button>
          </div>
        )}
      </Sheet>
      <PhotoViewer photo={view} onClose={() => setView(null)} />
    </section>
  )
}

function PhotoViewer({ photo, onClose }: { photo: P | null; onClose: () => void }) {
  const { deletePhoto } = useData()
  const { members } = useSession()
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  if (!photo) return null
  const who = members.find((m) => m.id === photo.member_id)
  const close = () => { setSure(false); onClose() }
  return (
    <div className="animate-fade fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Foto">
      <div className="flex items-center justify-between p-3 safe-top">
        <button onClick={close} className="flex h-11 items-center rounded-full bg-white/15 px-4 text-[16px] font-semibold text-white">Schließen</button>
        <button
          onClick={async () => {
            if (!sure) { setSure(true); return }
            setBusy(true)
            try { await deletePhoto(photo); close() } finally { setBusy(false) }
          }}
          className="flex h-11 items-center rounded-full bg-white/15 px-4 text-[16px] font-semibold text-white"
        >
          {busy ? <Spinner /> : sure ? 'Wirklich löschen?' : 'Löschen'}
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center" onClick={close}>
        {photo.url ? <img src={photo.url} alt={photo.caption ?? ''} className="max-h-full max-w-full object-contain" /> : <Spinner className="text-white" />}
      </div>
      <div className="p-4 text-white safe-bottom">
        {photo.caption && <p className="text-[17px] font-medium">{photo.caption}</p>}
        <p className="text-sm text-white/70">{who ? `${who.emoji} ${who.display_name} · ` : ''}{fmtDate(photo.created_at)}</p>
      </div>
    </div>
  )
}

function Preview({ file }: { file: File }) {
  const [src, setSrc] = useState('')
  useEffect(() => { const u = URL.createObjectURL(file); setSrc(u); return () => URL.revokeObjectURL(u) }, [file])
  return src ? <img src={src} alt="" className="max-h-72 w-full rounded-2xl object-cover" /> : null
}
