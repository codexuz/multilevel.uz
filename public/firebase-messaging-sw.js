/* global clients */
// Native W3C Push Service Worker for FCM web push messages.
// Listeners MUST be registered synchronously during initial script evaluation so sleeping
// service workers woken by a push event never drop notifications.

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let payload = {}
  if (event.data) {
    try {
      payload = event.data.json()
    } catch {
      payload = { notification: { body: event.data.text() } }
    }
  }

  const n = payload.notification || {}
  const data = payload.data || {}
  const title = n.title || data.title || 'Mockmee'
  const body = n.body || data.body || ''
  const url = data.url || payload.fcmOptions?.link || '/'

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: n.icon || '/favicon.ico',
      badge: '/favicon.ico',
      data: { url }
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl = event.notification?.data?.url
    || event.notification?.data?.FCM_MSG?.data?.url
    || event.notification?.data?.FCM_MSG?.fcmOptions?.link
    || '/'
  const targetUrl = new URL(rawUrl, self.location.origin).href

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url === targetUrl && 'focus' in client) {
          return client.focus()
        }
      }
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) client.navigate(targetUrl)
          return client.focus()
        }
      }
      return clients.openWindow(targetUrl)
    })
  )
})
