import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Family, type Member } from './supabase'

type Status = 'loading' | 'noFamily' | 'ready' | 'error' | 'offline'

type Ctx = {
  status: Status
  errorDetail: string
  family: Family | null
  me: Member | null
  members: Member[]
  createFamily: (p: { familyName: string; dogName: string; name: string; emoji: string }) => Promise<void>
  joinFamily: (p: { code: string; name: string; emoji: string }) => Promise<void>
  peopleByCode: (code: string) => Promise<Pick<Member, 'id' | 'display_name' | 'emoji'>[]>
  linkDevice: (code: string, memberId: string) => Promise<void>
  updateProfile: (p: { name: string; emoji: string }) => Promise<void>
  rotateCode: () => Promise<void>
  updateFamily: (p: Partial<Pick<Family, 'name' | 'dog_name' | 'double_feed_hours'>>) => Promise<void>
  leaveFamily: () => Promise<void>
  retry: () => void
}

const SessionContext = createContext<Ctx | null>(null)

async function ensureSignedIn(): Promise<Session> {
  const { data } = await supabase.auth.getSession()
  if (data.session) return data.session
  const res = await supabase.auth.signInAnonymously()
  if (res.error || !res.data.session) throw res.error ?? new Error('no session')
  return res.data.session
}

async function peopleByCode(code: string) {
  await ensureSignedIn()
  const { data, error } = await supabase.rpc('family_by_code', { p_code: code })
  if (error) throw error
  return data as Pick<Member, 'id' | 'display_name' | 'emoji'>[]
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading')
  const [myId, setMyId] = useState<string | null>(null)
  const [family, setFamily] = useState<Family | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const [errorDetail, setErrorDetail] = useState('')

  const fail = useCallback((e: { message?: string; code?: string } | null) => {
    const detail = [e?.code, e?.message].filter(Boolean).join(' · ')
    setErrorDetail(detail)
    setStatus(!navigator.onLine || /failed to fetch|load failed|network/i.test(detail) ? 'offline' : 'error')
  }, [])

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    const uid = data.session?.user.id ?? null
    if (!uid) { setFamily(null); setMembers([]); setStatus('noFamily'); return }

    const { data: memberId, error: idError } = await supabase.rpc('my_member_id')
    if (idError) { fail(idError); return }
    setMyId(memberId)
    if (!memberId) { setFamily(null); setMembers([]); setStatus('noFamily'); return }
    const { data: mine, error } = await supabase.from('members').select('family_id').eq('id', memberId).maybeSingle()
    if (error) { fail(error); return }
    if (!mine) { setFamily(null); setMembers([]); setStatus('noFamily'); return }

    const [fam, mem] = await Promise.all([
      supabase.from('families').select('id,name,dog_name,join_code,double_feed_hours').eq('id', mine.family_id).single(),
      supabase.from('members').select('*').eq('family_id', mine.family_id).order('created_at'),
    ])
    if (fam.error || mem.error) { fail(fam.error ?? mem.error); return }
    setFamily(fam.data)
    setMembers(mem.data)
    setStatus('ready')
  }, [fail])

  useEffect(() => { void load() }, [load, reloadKey])

  // Live: neue Familienmitglieder / Namensänderungen sofort anzeigen
  useEffect(() => {
    if (!family) return
    const ch = supabase
      .channel(`members:${family.id}`)
      .on('postgres_changes', { event: '*', schema: 'japi', table: 'members', filter: `family_id=eq.${family.id}` }, () => {
        void supabase.from('members').select('*').eq('family_id', family.id).order('created_at')
          .then(({ data }) => { if (data) setMembers(data) })
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'japi', table: 'families', filter: `id=eq.${family.id}` }, (p) => {
        setFamily((f) => (f ? { ...f, ...(p.new as Partial<Family>) } : f))
      })
      .subscribe()
    return () => { void supabase.removeChannel(ch) }
  }, [family?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Beim Zurückkehren in die App frisch laden (Handy war im Standby)
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

  const value = useMemo<Ctx>(() => ({
    status,
    errorDetail,
    family,
    me: members.find((m) => m.id === myId) ?? null,
    members,
    async createFamily({ familyName, dogName, name, emoji }) {
      await ensureSignedIn()
      const { error } = await supabase.rpc('create_family', {
        p_family_name: familyName, p_dog_name: dogName, p_display_name: name, p_emoji: emoji,
      })
      if (error) throw error
      await load()
    },
    async joinFamily({ code, name, emoji }) {
      await ensureSignedIn()
      const { error } = await supabase.rpc('join_family', { p_code: code, p_display_name: name, p_emoji: emoji })
      if (error) throw error
      await load()
    },
    peopleByCode,
    async linkDevice(code, memberId) {
      await ensureSignedIn()
      const { error } = await supabase.rpc('link_device', { p_code: code, p_member_id: memberId })
      if (error) throw error
      await load()
    },
    async updateProfile({ name, emoji }) {
      if (!myId) return
      const { error } = await supabase.from('members').update({ display_name: name, emoji }).eq('id', myId)
      if (error) throw error
      await load()
    },
    async rotateCode() {
      const { error } = await supabase.rpc('rotate_join_code')
      if (error) throw error
      await load()
    },
    async updateFamily(patch) {
      if (!family) return
      const { error } = await supabase.from('families').update(patch).eq('id', family.id)
      if (error) throw error
      setFamily({ ...family, ...patch })
    },
    async leaveFamily() {
      if (!myId) return
      const { error } = await supabase.from('members').delete().eq('id', myId)
      if (error) throw error
      await load()
    },
    retry: () => { setStatus('loading'); setReloadKey((k) => k + 1) },
  }), [status, errorDetail, family, members, myId, load])

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession outside provider')
  return ctx
}
