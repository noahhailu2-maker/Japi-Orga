self.addEventListener('push', (e) => {
  const d = e.data?.json() ?? {}
  e.waitUntil(self.registration.showNotification(d.title ?? 'Japi', {
    body: d.body, tag: d.tag, icon: '/pwa-192.png', badge: '/pwa-192.png', data: { url: d.url ?? '/' },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url ?? '/', self.location.origin).href
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const w of wins) {
      try { await w.focus(); await w.navigate(url); return } catch { /* nächstes Fenster */ }
    }
    await self.clients.openWindow(url)
  })())
})
