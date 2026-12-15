// Japi Orga · Edge Function "japi-push" (ohne JWT-Prüfung)
// Wird aufgerufen von: Trigger bei neuer Chat-Nachricht ({ message_id }), neuem Eintrag ({ log_id }) und pg_cron alle 15 Min. ({ cron: true }).
// Liest alles selbst aus der Datenbank, der Aufruf selbst bestimmt keine Inhalte.
// Benötigtes Secret: JAPI_VAPID_PRIVATE_KEY (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY stellt Supabase automatisch bereit).
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const VAPID_PUBLIC_KEY = 'BDsApB7XySxQnK-mt69RHAWdbwIisG42_9T2DzeYpCelAH6l3KFxXR8S9-9jPQlnK23UhtpPypSdSWF5wA_19NY'
const TZ = 'Europe/Berlin'

// ---------------------------------------------------------------- Typen
type Task = { id: string; family_id: string; kind: string; name: string; emoji: string; times_per_day: number; archived: boolean }
type Log = { id: string; family_id: string; task_id: string; member_id: string | null; done_at: string }
type Ev = { id: string; family_id: string; title: string; emoji: string; due_at: string; repeat_days: number | null; done_at: string | null }
type Duty = { family_id: string; task_id: string; member_id: string; weekdays: number[] }
type Member = { id: string; family_id: string; display_name: string; emoji: string }
type Family = { id: string; dog_name: string; food_stock_kg: number | null; food_daily_g: number | null; food_stock_set_at: string | null }
export type Reminder = { key: string; title: string; body: string; url: string; only?: string[] }

// ---------------------------------------------------------------- Zeit in Berlin
export function local(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
      .formatToParts(d).map((x) => [x.type, x.value]),
  )
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: wd }
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })

// ---------------------------------------------------------------- Regeln für Erinnerungen (rein, testbar)
export const RULES = { futterAt: 19 * 60 + 30, gassiGapHours: 6, gassiFrom: 9 * 60, gassiUntil: 21 * 60 + 30, stockDays: 3 }

export function computeReminders(
  now: Date,
  d: { family: Family; tasks: Task[]; logs: Log[]; events: Ev[]; duties: Duty[]; members: Member[] },
): Reminder[] {
  const out: Reminder[] = []
  const t = local(now)
  const dog = d.family.dog_name
  const todayLogs = (taskId: string) => d.logs.filter((l) => l.task_id === taskId && local(new Date(l.done_at)).date === t.date)
  const dutyFor = (taskId: string) => {
    const ids = d.duties.filter((x) => x.task_id === taskId && x.weekdays.includes(t.weekday)).map((x) => x.member_id)
    return ids.length ? ids : undefined
  }
  const name = (id: string | null) => { const m = d.members.find((x) => x.id === id); return m ? `${m.emoji} ${m.display_name}` : 'jemand' }

  for (const task of d.tasks.filter((x) => !x.archived && x.times_per_day > 0)) {
    if (task.kind === 'futter' && t.minutes >= RULES.futterAt) {
      const n = todayLogs(task.id).length
      if (n < task.times_per_day) {
        out.push({
          key: `futter:${task.id}:${t.date}`,
          title: `${task.emoji} ${dog} hat Hunger`,
          body: n === 0 ? `${dog} hat heute noch nichts bekommen.` : `${dog} hat heute erst ${n} von ${task.times_per_day} Mahlzeiten bekommen.`,
          url: '/', only: dutyFor(task.id),
        })
      }
    }
    if (task.kind === 'gassi' && t.minutes >= RULES.gassiFrom && t.minutes <= RULES.gassiUntil) {
      const last = d.logs.filter((l) => l.task_id === task.id).sort((a, b) => b.done_at.localeCompare(a.done_at))[0]
      const gapH = last ? (now.getTime() - new Date(last.done_at).getTime()) / 3600e3 : Infinity
      if (gapH >= RULES.gassiGapHours) {
        // nur einmal pro Lücke; ohne jeden Eintrag höchstens einmal am Tag ab 9 Uhr
        const sinceStartH = (t.minutes - RULES.gassiFrom) / 60
        if (last || sinceStartH >= RULES.gassiGapHours) {
          out.push({
            key: `gassi:${task.id}:${last ? last.id : t.date}`,
            title: `${task.emoji} Zeit für ${task.name}?`,
            body: last && local(new Date(last.done_at)).date === t.date
              ? `Letztes Mal um ${clock(last.done_at)} mit ${name(last.member_id)}. Das ist schon ${Math.floor(gapH)} Std. her.`
              : `Heute war noch niemand mit ${dog} draußen.`,
            url: '/', only: dutyFor(task.id),
          })
        }
      }
    }
  }

  for (const e of d.events.filter((x) => !x.done_at || x.repeat_days)) {
    const due = new Date(e.due_at).getTime(), diff = due - now.getTime()
    if (diff > 30 * 60e3 && diff <= 24 * 3600e3) {
      out.push({ key: `event:${e.id}:${e.due_at}:24h`, title: `${e.emoji} ${local(new Date(e.due_at)).date === t.date ? 'Heute' : 'Morgen'}: ${e.title}`, body: `${e.title} für ${dog} ist am ${new Date(e.due_at).toLocaleString('de-DE', { timeZone: TZ, weekday: 'long', hour: '2-digit', minute: '2-digit' })} Uhr.`, url: '/japi' })
    }
    if (diff <= 30 * 60e3 && diff > -3 * 3600e3) {
      out.push({ key: `event:${e.id}:${e.due_at}:now`, title: `${e.emoji} Jetzt: ${e.title}`, body: `${e.title} für ${dog} um ${clock(e.due_at)} Uhr. In der App abhaken, wenn erledigt.`, url: '/japi' })
    }
  }

  const f = d.family
  if (f.food_stock_kg != null && f.food_daily_g && f.food_stock_set_at && t.minutes >= 10 * 60 && t.minutes <= 20 * 60) {
    const days = (now.getTime() - new Date(f.food_stock_set_at).getTime()) / 86400e3
    const left = Math.max(0, Number(f.food_stock_kg) - (f.food_daily_g / 1000) * days)
    const daysLeft = Math.floor(left / (f.food_daily_g / 1000))
    if (daysLeft <= RULES.stockDays) {
      out.push({ key: `stock:${f.id}:${t.date}`, title: '🛍️ Futter wird knapp', body: daysLeft <= 0 ? `Das Futter für ${dog} ist alle. Bitte nachkaufen!` : `Das Futter reicht nur noch ca. ${daysLeft} ${daysLeft === 1 ? 'Tag' : 'Tage'}.`, url: '/japi' })
    }
  }
  return out
}

// ---------------------------------------------------------------- Versand
type Sub = { id: string; family_id: string; member_id: string; endpoint: string; p256dh: string; auth: string; chat: boolean; reminders: boolean; logs: boolean }

// deno-lint-ignore no-explicit-any
async function send(db: any, subs: Sub[], payload: { title: string; body: string; url: string; tag: string }) {
  let ok = 0
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 6 * 3600, urgency: 'high' })
      ok++
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id) // Gerät abgemeldet
      else console.error('push failed', code, (e as Error).message)
    }
  }))
  return ok
}

// deno-lint-ignore no-explicit-any
async function claim(db: any, key: string) {
  const { error } = await db.from('push_sent').insert({ key })
  if (error && error.code !== '23505') console.error('claim', error.message)
  return !error
}

// deno-lint-ignore no-explicit-any
async function handleMessage(db: any, messageId: string) {
  const { data: msg } = await db.from('messages').select('id, family_id, member_id, body').eq('id', messageId).maybeSingle()
  if (!msg || !(await claim(db, `msg:${msg.id}`))) return 0
  const [{ data: who }, { data: subs }] = await Promise.all([
    db.from('members').select('display_name, emoji').eq('id', msg.member_id).maybeSingle(),
    db.from('push_subscriptions').select('*').eq('family_id', msg.family_id).eq('chat', true),
  ])
  const to = (subs ?? []).filter((s: Sub) => s.member_id !== msg.member_id)
  const body = msg.body.length > 140 ? msg.body.slice(0, 137) + '…' : msg.body
  return send(db, to, { title: who ? `${who.emoji} ${who.display_name}` : 'Familien-Chat', body, url: '/chat', tag: 'chat' })
}

export function logMessage(x: {
  log: { id: string; done_at: string; choice: string | null; note: string | null }; count: number
  task: Pick<Task, 'kind' | 'name' | 'emoji' | 'times_per_day'>; dog: string; who: string
}) {
  const of = x.task.times_per_day > 0 ? `${x.count} von ${x.task.times_per_day} Mal` : `${x.count} Mal`
  return {
    title: x.task.kind === 'futter' ? `${x.task.emoji} ${x.dog} hat ${of} gegessen` : `${x.task.emoji} ${x.task.name}: heute ${of}`,
    body: [x.log.choice, `${clock(x.log.done_at)} Uhr`, `von ${x.who}`, x.log.note].filter(Boolean).join(' · '),
    url: `/?eintrag=${x.log.id}`, tag: `log:${x.log.id}`,
  }
}

// deno-lint-ignore no-explicit-any
async function handleLog(db: any, logId: string) {
  const { data: log } = await db.from('logs').select('*').eq('id', logId).maybeSingle()
  if (!log || Date.now() - new Date(log.done_at).getTime() > 10 * 60e3 || !(await claim(db, `log:${log.id}`))) return 0
  const since = new Date(new Date(log.done_at).getTime() - 26 * 3600e3).toISOString()
  const [{ data: task }, { data: fam }, { data: who }, { data: recent }, { data: subs }] = await Promise.all([
    db.from('tasks').select('kind, name, emoji, times_per_day').eq('id', log.task_id).single(),
    db.from('families').select('dog_name').eq('id', log.family_id).single(),
    db.from('members').select('display_name').eq('id', log.member_id).maybeSingle(),
    db.from('logs').select('done_at').eq('task_id', log.task_id).gte('done_at', since).lte('done_at', log.done_at),
    db.from('push_subscriptions').select('*').eq('family_id', log.family_id).eq('logs', true),
  ])
  if (!task || !fam) return 0
  const today = local(new Date(log.done_at)).date
  const count = (recent ?? []).filter((l: { done_at: string }) => local(new Date(l.done_at)).date === today).length
  const to = (subs ?? []).filter((s: Sub) => s.member_id !== log.member_id)
  return send(db, to, logMessage({ log, count, task, dog: fam.dog_name, who: who?.display_name ?? 'jemandem' }))
}

// deno-lint-ignore no-explicit-any
async function handleCron(db: any) {
  const now = new Date()
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('reminders', true)
  const families = [...new Set((subs ?? []).map((s: Sub) => s.family_id))] as string[]
  let sent = 0
  for (const fid of families) {
    const since = new Date(now.getTime() - 48 * 3600e3).toISOString()
    const [fam, tasks, logs, events, duties, members] = await Promise.all([
      db.from('families').select('id, dog_name, food_stock_kg, food_daily_g, food_stock_set_at').eq('id', fid).single(),
      db.from('tasks').select('*').eq('family_id', fid),
      db.from('logs').select('id, family_id, task_id, member_id, done_at').eq('family_id', fid).gte('done_at', since),
      db.from('events').select('*').eq('family_id', fid),
      db.from('duties').select('*').eq('family_id', fid),
      db.from('members').select('id, family_id, display_name, emoji').eq('family_id', fid),
    ])
    if (!fam.data) continue
    const reminders = computeReminders(now, { family: fam.data, tasks: tasks.data ?? [], logs: logs.data ?? [], events: events.data ?? [], duties: duties.data ?? [], members: members.data ?? [] })
    for (const r of reminders) {
      if (!(await claim(db, r.key))) continue
      let to = (subs as Sub[]).filter((s) => s.family_id === fid)
      if (r.only) { const only = to.filter((s) => r.only!.includes(s.member_id)); if (only.length) to = only }
      sent += await send(db, to, { title: r.title, body: r.body, url: r.url, tag: r.key.split(':').slice(0, 2).join(':') })
    }
  }
  if (now.getUTCHours() === 3 && now.getUTCMinutes() < 15) {
    await db.from('push_sent').delete().lt('sent_at', new Date(now.getTime() - 60 * 86400e3).toISOString())
  }
  return sent
}

if (import.meta.main) {
  webpush.setVapidDetails('https://japi-orga.vercel.app', VAPID_PUBLIC_KEY, Deno.env.get('JAPI_VAPID_PRIVATE_KEY') ?? '')
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false }, db: { schema: 'japi' } })
  Deno.serve(async (req) => {
    if (req.method !== 'POST') return new Response('ok')
    try {
      const body = await req.json().catch(() => ({}))
      const sent = typeof body.message_id === 'string' ? await handleMessage(db, body.message_id) : typeof body.log_id === 'string' ? await handleLog(db, body.log_id) : body.cron ? await handleCron(db) : 0
      return Response.json({ sent })
    } catch (e) {
      console.error(e)
      return Response.json({ error: 'failed' }, { status: 500 })
    }
  })
}
