import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

/**
 * O ENDEREÇO DESENHADO: um mapa pequeno, com um pino e nada mais.
 *
 * Pedido do dono em 06/10/2026 — ver o ponto de instalação no mapa, na ficha
 * do ponto e dentro da ordem de serviço, do mesmo jeito que a tela de posições
 * já mostra o veículo.
 *
 * ─── De onde vem a coordenada ─────────────────────────────────────────
 *
 * Do CADASTRO, não deste componente. O endereço é convertido em latitude e
 * longitude UMA vez, no servidor, quando o ponto é salvo
 * (`services/geocodificacao.ts`). Aqui só se desenha o que já está gravado —
 * e é por isso que este mapa não faz nenhuma chamada de rede além dos
 * ladrilhos: geocodificar no navegador exigiria abrir mais um destino na CSP
 * do painel, que é justamente o que impede um script injetado de levar o token
 * embora.
 *
 * ─── Sem coordenada, sem mapa ─────────────────────────────────────────
 *
 * Ponto sem endereço, endereço que o geocodificador não reconheceu e cadastro
 * anterior a 06/10/2026 ficam sem latitude. Nesse caso o componente mostra o
 * endereço por escrito e diz que não há mapa — em vez de cravar um pino em
 * (0, 0), que cai no Golfo da Guiné e parece informação.
 */

/** O mesmo pino da tela de posições, em SVG: o do Leaflet aponta para imagens
 *  por caminho relativo, que o empacotador não resolve. */
function pino(cor) {
  return L.divIcon({
    html: `
      <svg xmlns="http://www.w3.org/2000/svg" width="26" height="38" viewBox="0 0 28 40">
        <path d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 26 14 26s14-15.5 14-26C28 6.3 21.7 0 14 0z" fill="${cor}"/>
        <circle cx="14" cy="14" r="5.5" fill="#fff"/>
      </svg>`,
    className: 'rastor-pino',
    iconSize: [26, 38],
    iconAnchor: [13, 38],
    popupAnchor: [0, -34],
  })
}

export default function MapaDoEndereco({
  latitude, longitude, titulo, endereco, altura = 200, cor = '#FF9500',
}) {
  const caixa = useRef(null)
  const mapa = useRef(null)

  const lat = Number(latitude)
  const lon = Number(longitude)
  const temCoordenada = Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)

  useEffect(() => {
    if (!temCoordenada || !caixa.current) return
    if (!mapa.current) {
      mapa.current = L.map(caixa.current, {
        // Mapa de LEITURA: a rolagem da página passa por cima dele sem dar
        // zoom, que no celular é o que faz a pessoa "perder" a tela. Arrastar
        // e aproximar continuam, pelos botões e pelo toque com dois dedos.
        scrollWheelZoom: false,
        zoomControl: true,
        attributionControl: true,
      })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(mapa.current)
    }
    mapa.current.setView([lat, lon], 16)
    if (mapa.current._pino) mapa.current.removeLayer(mapa.current._pino)
    mapa.current._pino = L.marker([lat, lon], { icon: pino(cor) }).addTo(mapa.current)
    if (titulo) mapa.current._pino.bindPopup(`<strong>${titulo}</strong>${endereco ? `<br>${endereco}` : ''}`)
    // O mapa nasce dentro de um modal que pode abrir depois do primeiro
    // desenho; sem este `invalidateSize` ele fica com meia tela cinza.
    setTimeout(() => mapa.current && mapa.current.invalidateSize(), 150)
  }, [lat, lon, temCoordenada, titulo, endereco, cor])

  useEffect(() => () => {
    if (mapa.current) { mapa.current.remove(); mapa.current = null }
  }, [])

  if (!temCoordenada) {
    return (
      <div style={{
        height: altura, borderRadius: 10, border: '1px dashed var(--color-separator)',
        background: 'var(--color-surface-secondary)', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 6, padding: 12, textAlign: 'center',
      }}>
        <span style={{ fontSize: 22 }}>🗺️</span>
        <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', maxWidth: 320 }}>
          {endereco
            ? 'Sem mapa para este endereço — ele não foi reconhecido, ou foi cadastrado antes do mapa existir. Salve o cadastro de novo para tentar outra vez.'
            : 'Sem endereço cadastrado.'}
        </span>
      </div>
    )
  }

  return (
    <div ref={caixa} style={{
      height: altura, borderRadius: 10, overflow: 'hidden',
      border: '1px solid var(--color-separator)',
    }} />
  )
}
