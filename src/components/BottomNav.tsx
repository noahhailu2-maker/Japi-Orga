import { NavLink } from 'react-router-dom'
import { useData } from '../lib/data'

const items = [
  { to: '/', label: 'Heute', icon: <path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" /> },
  { to: '/verlauf', label: 'Verlauf', icon: <><path d="M4 19V9M10 19V5M16 19v-7M22 19H2" /></> },
  { to: '/chat', label: 'Chat', icon: <path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z" /> },
  { to: '/japi', label: 'Japi', icon: <><circle cx="12" cy="13" r="5" /><path d="M5 9c-1.5-3 0-5 1.5-5S9 6 8.5 8M19 9c1.5-3 0-5-1.5-5S15 6 15.5 8" /></> },
]

export function BottomNav({ dogName }: { dogName: string }) {
  const { unread } = useData()
  return (
    <>
    {/* Platzhalter, damit der letzte Inhalt nicht unter der Leiste verschwindet */}
    <div aria-hidden className="h-20 shrink-0" />
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/92 backdrop-blur safe-bottom" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 6px)' }}>
      <ul className="mx-auto flex max-w-md">
        {items.map((it) => (
          <li key={it.to} className="flex-1">
            <NavLink to={it.to} end className={({ isActive }) => `relative flex flex-col items-center gap-0.5 pt-2 pb-1 text-[11px] font-semibold ${isActive ? 'text-accent' : 'text-muted'}`}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{it.icon}</svg>
              {it.label === 'Japi' ? dogName : it.label}
              {it.to === '/chat' && unread > 0 && (
                <span className="absolute right-[calc(50%-20px)] top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-accent-ink">{unread}</span>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
    </>
  )
}
