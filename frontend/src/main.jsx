import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import App from './App'
import './styles/cupertino.css'
import { aplicarMarcaDoDominio } from './marca-do-dominio'

// PWA Service Worker - PASSTHROUGH (reativado em 2026-09-30, para o app ser
// INSTALAVEL). O SW desligado (kill switch, 2026-05-09) impedia o Chrome de
// oferecer "Instalar app" no Android, que exige um SW com handler de fetch.
//
// O `public/sw.js` NAO intercepta requisicao nenhuma (sem cache, sem
// respondWith), entao o bug de 09/05 ("Expected JS but got HTML", que vinha de
// cache-first->HTML) e impossivel de repetir. Ainda limpamos os caches legados
// do SW antigo antes de registrar, por defesa em camadas.
if ('serviceWorker' in navigator) {
  if (window.caches?.keys) {
    caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {})
  }
  // No `load` para nao disputar largura de banda com o carregamento inicial.
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

// A aba e o icone saem do DOMINIO, e nao da sessao: no login ainda nao ha
// empresa nenhuma, e e ali que a marca ja precisa estar certa.
aplicarMarcaDoDominio()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* Sem basename: o painel e servido na raiz de painel.rastor.com.br.
        O nginx de producao tem `root .../public` e `location /` — um basename
        faria toda rota nascer sob /rastor e nenhuma casaria. */}
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
