// RASTOR Service Worker - PASSTHROUGH (v4, 30/09/2026)
//
// Existe SO para o app ser INSTALAVEL: o Chrome no Android so oferece
// "Instalar app" (e dispara `beforeinstallprompt`) quando ha um service worker
// com handler de `fetch`. Este handler NAO intercepta nada — nao faz cache e
// nunca chama `respondWith`, entao o navegador serve cada requisicao direto da
// rede, como se nao houvesse SW.
//
// POR QUE ISSO E SEGURO (o kill switch de 09/05/2026 nao volta):
// aquele bug era cache-first devolvendo o index.html para um <script> —
// "Failed to load module script. Expected JS but got HTML". Sem cache e sem
// `respondWith`, e impossivel repetir. O sw.js anterior (kill switch v3) esta
// no historico do git.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => { /* passthrough: nunca chama respondWith */ })
