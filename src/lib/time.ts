export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }

export const clock = (iso: string | Date) =>
  new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

export function ago(iso: string, now = Date.now()) {
  const min = Math.round((now - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'gerade eben'
  if (min < 60) return `vor ${min} Min.`
  const h = Math.floor(min / 60)
  if (h < 24) return `vor ${h} Std.`
  return `vor ${Math.floor(h / 24)} Tg.`
}

export function dayLabel(d: Date) {
  const today = startOfDay()
  const diff = Math.round((today.getTime() - startOfDay(d).getTime()) / 86400000)
  if (diff === 0) return 'Heute'
  if (diff === 1) return 'Gestern'
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
}

export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })

export function dueLabel(iso: string) {
  const days = Math.round((startOfDay(new Date(iso)).getTime() - startOfDay().getTime()) / 86400000)
  if (new Date(iso).getTime() < Date.now() && days <= 0) return days === 0 ? 'heute, schon vorbei' : `überfällig seit ${-days} ${-days === 1 ? 'Tag' : 'Tagen'}`
  if (days === 0) return 'heute'
  if (days === 1) return 'morgen'
  return `in ${days} Tagen`
}

/** ISO-Wochentag 1 = Montag … 7 = Sonntag */
export const isoWeekday = (d = new Date()) => ((d.getDay() + 6) % 7) + 1
export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
export function weekdaysLabel(days: number[]) {
  const s = [...days].sort()
  if (s.length === 7) return 'Jeden Tag'
  if (s.join() === '1,2,3,4,5') return 'Mo–Fr'
  if (s.join() === '6,7') return 'Wochenende'
  return s.map((d) => WEEKDAYS[d - 1]).join(', ')
}

/** Für <input type="datetime-local"> */
export const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

export function ageLabel(birthday?: string) {
  if (!birthday) return ''
  const b = new Date(birthday), n = new Date()
  let months = (n.getFullYear() - b.getFullYear()) * 12 + n.getMonth() - b.getMonth()
  if (n.getDate() < b.getDate()) months--
  if (months < 0) return ''
  if (months < 24) return `${months} ${months === 1 ? 'Monat' : 'Monate'}`
  return `${Math.floor(months / 12)} Jahre`
}
