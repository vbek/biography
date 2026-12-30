// Lets the app open without a connection. Chats live in IndexedDB, not here.
const CACHE = 'app-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  const {request} = event
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      // Built assets have a hash in their name, so a cached copy is never stale.
      const hashed = request.url.includes('/assets/')
      const cached = await cache.match(request)
      if (hashed && cached) return cached
      try {
        const response = await fetch(request)
        if (response.ok) await cache.put(request, response.clone())
        return response
      } catch (err) {
        if (cached) return cached
        throw err
      }
    })()
  )
})
