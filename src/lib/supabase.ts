import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', {
  db: { schema: 'japi' }, // eigener Bereich im gemeinsamen Supabase-Projekt
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'japi-auth' },
})

export type DogInfo = { birthday?: string; breed?: string; chip?: string; vet_name?: string; vet_phone?: string; vet_address?: string; insurance?: string; allergies?: string; notes?: string }
export type Family = {
  id: string; name: string; dog_name: string; join_code: string; double_feed_hours: number; nfc_token?: string
  dog_info: DogInfo; food_stock_kg: number | null; food_daily_g: number | null; food_stock_set_at: string | null
}
export type DogEvent = { id: string; family_id: string; title: string; emoji: string; due_at: string; repeat_days: number | null; notes: string | null; done_at: string | null; created_by: string | null; created_at: string }
export type Weight = { id: string; family_id: string; kg: number; measured_on: string; member_id: string | null; created_at: string }
export type Duty = { id: string; family_id: string; task_id: string; member_id: string; weekdays: number[]; label: string | null; created_at: string }
export type Photo = { id: string; family_id: string; path: string; caption: string | null; member_id: string | null; created_at: string }
export type TaskKind = 'futter' | 'gassi' | 'spielen' | 'custom'
export type Task = { id: string; family_id: string; kind: TaskKind; name: string; emoji: string; times_per_day: number; sort: number; archived: boolean; options: string[]; created_at: string }
export type Log = { id: string; family_id: string; task_id: string; member_id: string | null; source: 'app' | 'nfc'; done_at: string; choice: string | null; note: string | null }
export type Message = { id: string; family_id: string; member_id: string | null; body: string; created_at: string }
export type Member = { id: string; family_id: string; user_id: string; display_name: string; emoji: string; created_at: string }

export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  if (msg.includes('push_denied')) return 'Mitteilungen sind blockiert. Erlaube sie in den Handy-Einstellungen für Japi.'
  if (msg.includes('push_dismissed')) return 'Du hast die Frage weggeklickt. Tippe nochmal und wähle „Erlauben“.'
  if (msg.includes('invalid_token')) return 'Dieser Sticker ist nicht mehr gültig.'
  if (msg.includes('invalid_code')) return 'Diesen Code gibt es nicht. Bitte nochmal genau prüfen.'
  if (msg.includes('member_not_found')) return 'Diese Person gibt es in der Familie nicht mehr.'
  if (msg.includes('already_member')) return 'Dieses Handy ist schon in einer Familie.'
  if (/anonymous.*disabled/i.test(msg)) return 'Die anonyme Anmeldung ist im Supabase-Projekt noch nicht eingeschaltet.'
  if (/permission denied|42501/i.test(msg)) return 'Keine Berechtigung in der Datenbank. Bitte Noah Bescheid geben.'
  if (/failed to fetch|network|load failed/i.test(msg)) return 'Keine Verbindung. Bist du online?'
  return 'Das hat nicht geklappt. Bitte nochmal versuchen.'
}
