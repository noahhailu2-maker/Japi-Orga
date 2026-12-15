import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { supabase, type DogEvent, type Duty, type Log, type Message, type Photo, type Task, type Weight } from './supabase'
import { useSession } from './session'
import { addDays, startOfDay } from './time'

const HISTORY_DAYS = 30

type Ctx = {
  loaded: boolean
  tasks: Task[]          // aktive, sortiert
  allTasks: Task[]       // inkl. archivierter (für Verlauf)
  logs: Log[]            // letzte 30 Tage, neueste zuerst
  events: DogEvent[]     // nach Fälligkeit
  weights: Weight[]      // nach Datum
  duties: Duty[]
  photos: (Photo & { url?: string })[]  // neueste zuerst
  saveEvent: (e: Partial<DogEvent> & Pick<DogEvent, 'title' | 'due_at'>) => Promise<void>
  completeEvent: (e: DogEvent) => Promise<void>
  deleteEvent: (id: string) => Promise<void>
  addWeight: (kg: number, measuredOn: string) => Promise<void>
  deleteWeight: (id: string) => Promise<void>
  addDuty: (d: Pick<Duty, 'task_id' | 'member_id' | 'weekdays' | 'label'>) => Promise<void>
  deleteDuty: (id: string) => Promise<void>
  uploadPhoto: (file: File, caption?: string) => Promise<void>
  deletePhoto: (p: Photo) => Promise<void>
  logTask: (taskId: string, extra?: { choice?: string | null; note?: string | null }) => Promise<Log>
  updateLog: (logId: string, patch: { choice?: string | null; note?: string | null }) => Promise<void>
  removeLog: (logId: string) => Promise<void>
  addTask: (t: Pick<Task, 'name' | 'emoji' | 'times_per_day' | 'options'>) => Promise<void>
  updateTask: (id: string, patch: Partial<Pick<Task, 'name' | 'emoji' | 'times_per_day' | 'sort' | 'archived' | 'options'>>) => Promise<void>
  messages: Message[]   // älteste zuerst
  unread: number
  markChatSeen: () => void
  sendMessage: (body: string) => Promise<void>
  deleteMessage: (id: string) => Promise<void>
}

const DataContext = createContext<Ctx | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const { family } = useSession()
  const familyId = family?.id
  const [allTasks, setAllTasks] = useState<Task[]>([])
  const [logs, setLogs] = useState<Log[]>([])
  const [loaded, setLoaded] = useState(false)
  const pending = useRef<Set<string>>(new Set()) // gelöschte IDs, bis der Server es bestätigt
  const [messages, setMessages] = useState<Message[]>([])
  const [seenAt, setSeenAt] = useState(() => {
    try { return localStorage.getItem('japi-chat-seen') ?? '' } catch { return '' }
  })
  const { me } = useSession()
  const [events, setEvents] = useState<DogEvent[]>([])
  const [weights, setWeights] = useState<Weight[]>([])
  const [duties, setDuties] = useState<Duty[]>([])
  const [photos, setPhotos] = useState<(Photo & { url?: string })[]>([])

  const refresh = useCallback(async () => {
    if (!familyId) return
    const since = addDays(startOfDay(), -(HISTORY_DAYS - 1)).toISOString()
    const [t, l, m, ev, w, du, ph] = await Promise.all([
      supabase.from('tasks').select('*').eq('family_id', familyId).order('sort').order('created_at'),
      supabase.from('logs').select('*').eq('family_id', familyId).gte('done_at', since).order('done_at', { ascending: false }),
      supabase.from('messages').select('*').eq('family_id', familyId).order('created_at', { ascending: false }).limit(200),
      supabase.from('events').select('*').eq('family_id', familyId).order('due_at'),
      supabase.from('weights').select('*').eq('family_id', familyId).order('measured_on'),
      supabase.from('duties').select('*').eq('family_id', familyId).order('created_at'),
      supabase.from('photos').select('*').eq('family_id', familyId).order('created_at', { ascending: false }).limit(120),
    ])
    if (ev.data) setEvents(ev.data)
    if (w.data) setWeights(w.data.map((x) => ({ ...x, kg: Number(x.kg) })))
    if (du.data) setDuties(du.data)
    if (ph.data) {
      const list = ph.data as Photo[]
      const signed = list.length
        ? (await supabase.storage.from('japi-photos').createSignedUrls(list.map((p) => p.path), 60 * 60 * 6)).data ?? []
        : []
      setPhotos(list.map((p) => ({ ...p, url: signed.find((x) => x.path === p.path)?.signedUrl ?? undefined })))
    }
    if (m.data) setMessages(m.data.reverse())
    if (t.data) setAllTasks(t.data)
    if (l.data) setLogs(l.data.filter((x) => !pending.current.has(x.id)))
    setLoaded(true)
  }, [familyId])

  useEffect(() => { void refresh() }, [refresh])

  // Live-Updates von den anderen Handys
  useEffect(() => {
    if (!familyId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 150) }
    const ch = supabase
      .channel(`data:${familyId}`)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'logs', filter: `family_id=eq.${familyId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'tasks', filter: `family_id=eq.${familyId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'messages', filter: `family_id=eq.${familyId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'events', filter: `family_id=eq.${familyId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'weights', filter: `family_id=eq.${familyId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'duties', filter: `family_id=eq.${familyId}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'photos', filter: `family_id=eq.${familyId}` }, soon)
      .subscribe()
    const onVis = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVis)
    // Tageswechsel um Mitternacht
    const midnight = setInterval(() => void refresh(), 5 * 60 * 1000)
    return () => {
      clearTimeout(timer); clearInterval(midnight)
      document.removeEventListener('visibilitychange', onVis)
      void supabase.removeChannel(ch)
    }
  }, [familyId, refresh])

  const value = useMemo<Ctx>(() => ({
    loaded,
    allTasks,
    tasks: allTasks.filter((t) => !t.archived),
    logs,
    async logTask(taskId, extra) {
      const { data, error } = await supabase.rpc('log_task', { p_task_id: taskId, p_choice: extra?.choice ?? null, p_note: extra?.note ?? null })
      if (error) throw error
      const log = data as Log
      setLogs((ls) => (ls.some((l) => l.id === log.id) ? ls : [log, ...ls]))
      return log
    },
    async updateLog(logId, patch) {
      setLogs((ls) => ls.map((l) => (l.id === logId ? { ...l, ...patch } : l)))
      const { error } = await supabase.from('logs').update(patch).eq('id', logId)
      if (error) { void refresh(); throw error }
    },
    async removeLog(logId) {
      pending.current.add(logId)
      setLogs((ls) => ls.filter((l) => l.id !== logId))
      const { error } = await supabase.from('logs').delete().eq('id', logId)
      pending.current.delete(logId)
      if (error) { void refresh(); throw error }
    },
    async addTask({ name, emoji, times_per_day, options }) {
      if (!familyId) return
      const sort = Math.max(0, ...allTasks.map((t) => t.sort)) + 10
      const { error } = await supabase.from('tasks').insert({ family_id: familyId, name, emoji, times_per_day, sort, options, kind: 'custom' })
      if (error) throw error
      await refresh()
    },
    async updateTask(id, patch) {
      setAllTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)))
      const { error } = await supabase.from('tasks').update(patch).eq('id', id)
      if (error) { void refresh(); throw error }
    },
    messages,
    unread: messages.filter((m) => m.created_at > seenAt && m.member_id !== me?.id).length,
    markChatSeen() {
      const last = messages[messages.length - 1]?.created_at ?? new Date().toISOString()
      if (last <= seenAt) return
      setSeenAt(last)
      try { localStorage.setItem('japi-chat-seen', last) } catch { /* egal */ }
    },
    async sendMessage(body) {
      const { data, error } = await supabase.from('messages').insert({ body }).select().single()
      if (error) throw error
      setMessages((ms) => (ms.some((m) => m.id === data.id) ? ms : [...ms, data]))
    },
    async deleteMessage(id) {
      setMessages((ms) => ms.filter((m) => m.id !== id))
      const { error } = await supabase.from('messages').delete().eq('id', id)
      if (error) { void refresh(); throw error }
    },
    events,
    weights,
    duties,
    photos,
    async saveEvent(e) {
      const row = { title: e.title, emoji: e.emoji ?? '📅', due_at: e.due_at, repeat_days: e.repeat_days ?? null, notes: e.notes ?? null }
      const { error } = e.id ? await supabase.from('events').update(row).eq('id', e.id) : await supabase.from('events').insert(row)
      if (error) throw error
      await refresh()
    },
    async completeEvent(e) {
      // Wiederkehrend: nächsten Termin ab heute neu ansetzen, sonst als erledigt markieren
      const { error } = e.repeat_days
        ? await supabase.from('events').update({ due_at: new Date(Math.max(Date.now(), new Date(e.due_at).getTime()) + e.repeat_days * 86400000).toISOString(), done_at: new Date().toISOString() }).eq('id', e.id)
        : await supabase.from('events').update({ done_at: new Date().toISOString() }).eq('id', e.id)
      if (error) throw error
      await refresh()
    },
    async deleteEvent(id) {
      setEvents((xs) => xs.filter((x) => x.id !== id))
      const { error } = await supabase.from('events').delete().eq('id', id)
      if (error) { void refresh(); throw error }
    },
    async addWeight(kg, measuredOn) {
      const { error } = await supabase.from('weights').insert({ kg, measured_on: measuredOn })
      if (error) throw error
      await refresh()
    },
    async deleteWeight(id) {
      setWeights((xs) => xs.filter((x) => x.id !== id))
      const { error } = await supabase.from('weights').delete().eq('id', id)
      if (error) { void refresh(); throw error }
    },
    async addDuty(d) {
      const { error } = await supabase.from('duties').insert(d)
      if (error) throw error
      await refresh()
    },
    async deleteDuty(id) {
      setDuties((xs) => xs.filter((x) => x.id !== id))
      const { error } = await supabase.from('duties').delete().eq('id', id)
      if (error) { void refresh(); throw error }
    },
    async uploadPhoto(file, caption) {
      if (!familyId) return
      const blob = await shrinkImage(file)
      const path = `${familyId}/${crypto.randomUUID()}.jpg`
      const up = await supabase.storage.from('japi-photos').upload(path, blob, { contentType: 'image/jpeg' })
      if (up.error) throw up.error
      const { error } = await supabase.from('photos').insert({ path, caption: caption?.trim() || null })
      if (error) { await supabase.storage.from('japi-photos').remove([path]); throw error }
      await refresh()
    },
    async deletePhoto(p) {
      setPhotos((xs) => xs.filter((x) => x.id !== p.id))
      await supabase.storage.from('japi-photos').remove([p.path])
      const { error } = await supabase.from('photos').delete().eq('id', p.id)
      if (error) { void refresh(); throw error }
    },
  }), [loaded, allTasks, logs, familyId, refresh, messages, seenAt, me?.id, events, weights, duties, photos])

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData outside provider')
  return ctx
}

/** Fotos vor dem Hochladen verkleinern (spart Speicher im kostenlosen Supabase-Plan). */
async function shrinkImage(file: File, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
  if (!bmp) return file
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((res) => canvas.toBlob((b) => res(b ?? file), 'image/jpeg', 0.82))
}
