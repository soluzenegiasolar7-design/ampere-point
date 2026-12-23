// Service worker do Ampere Point: deixa o app instalável e abre rápido.
// Não guarda nada da API (outro domínio): batidas e dados sempre vêm do servidor.
const CACHE = 'ampere-point-v2'
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png?v=2', './icon-512.png?v=2']

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', e => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return

  // Páginas: sempre tenta a versão nova; sem internet, abre a última que funcionou.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); return res })
        .catch(() => caches.match('./index.html')),
    )
    return
  }

  // Arquivos com hash no nome (assets/) não mudam: guarda e reaproveita.
  if (url.pathname.includes('/assets/')) {
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)) }
        return res
      })),
    )
  }
})
