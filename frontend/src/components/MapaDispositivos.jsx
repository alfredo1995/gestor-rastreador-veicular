import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ignicaoFrase } from '../utils/formatting'

/**
 * Mapa com os dispositivos selecionados.
 *
 * O que havia antes era um `<iframe>` do Google Maps Embed com a chave VAZIA
 * (`key=`), que o Google recusa — e, por cima dele, uma `<div>` cinza em
 * position:absolute que tapava a area inteira. Duas causas somadas para a
 * mesma tela: o mapa nunca carregava, e mesmo que carregasse ninguem veria.
 *
 * Aqui o mapa e desenhado no navegador com Leaflet e ladrilhos do
 * OpenStreetMap — sem chave, sem conta e sem custo por acesso. O unico
 * requisito e a internet do navegador, que a tela ja precisava para falar com
 * a API.
 *
 * O marcador padrao do Leaflet aponta para imagens por caminho relativo, que
 * o empacotador nao resolve; por isso o pino e desenhado em SVG aqui mesmo,
 * com a cor do estado (ligado/desligado) e a placa dentro do balao.
 */

function pino(cor) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="40" viewBox="0 0 28 40">
      <path d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 26 14 26s14-15.5 14-26C28 6.3 21.7 0 14 0z" fill="${cor}"/>
      <circle cx="14" cy="14" r="5.5" fill="#fff"/>
    </svg>`
  return L.divIcon({
    html: svg,
    className: 'rastor-pino',
    iconSize: [28, 40],
    iconAnchor: [14, 40],
    popupAnchor: [0, -36],
  })
}

const LIGADO = '#34C759'
const DESLIGADO = '#8E8E93'
/**
 * Terceira cor, para o aparelho que nao informa ignicao.
 *
 * Sem ela, o pino cinza dizia "desligado" tanto para o veiculo parado quanto
 * para o que nunca mandou o dado — e no mapa isso e pior que na tabela,
 * porque pino nao tem legenda ao lado. Ver `ignicaoTexto` em utils/ui.
 */
const SEM_INFORMACAO = '#FF9500'

/**
 * Ha quanto tempo o APARELHO reportou esta posicao.
 *
 * Vai no balao porque a velocidade e a ignicao ao lado sao afirmacoes no
 * presente — "12 km/h, ignicao ligada" — e elas valem para o instante do
 * ultimo reporte, nao para agora. Medido em producao em 27/08/2026: 42 dos
 * 400 veiculos nao reportam ha mais de 30 dias, e 12 ha mais de uma semana.
 * Sem a idade ao lado, o balao desses diria que o motor esta ligado.
 *
 * A tabela da tela ja tem coluna de idade; o mapa nao tinha nada, e pino
 * colorido nao carrega legenda.
 */
function idadeDaPosicao(iso) {
  if (!iso) return 'sem data de reporte'
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return 'sem data de reporte'
  const min = Math.max(0, Math.floor((Date.now() - t) / 60000))
  if (min < 1) return 'reportado agora ha pouco'
  if (min < 60) return `reportado ha ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `reportado ha ${h} h`
  const d = Math.floor(h / 24)
  return `reportado ha ${d} dia${d > 1 ? 's' : ''}`
}

function corDaIgnicao(v) {
  if (v === null || v === undefined) return SEM_INFORMACAO
  return v ? LIGADO : DESLIGADO
}

export default function MapaDispositivos({ posicoes, altura = 450 }) {
  const container = useRef(null)
  const mapa = useRef(null)

  useEffect(() => {
    if (!container.current) return

    if (!mapa.current) {
      mapa.current = L.map(container.current, { scrollWheelZoom: true })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(mapa.current)
    }

    const m = mapa.current
    // Redesenha os marcadores a cada mudanca: sao poucos (a tela limita a
    // selecao) e assim nao ha estado de marcador para manter em sincronia.
    m.eachLayer((camada) => { if (camada instanceof L.Marker) m.removeLayer(camada) })

    const pontos = []
    for (const p of posicoes) {
      const lat = Number(p.latitude)
      const lng = Number(p.longitude)
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
      pontos.push([lat, lng])
      L.marker([lat, lng], { icon: pino(corDaIgnicao(p.ignicao)) })
        .addTo(m)
        .bindPopup(
          `<strong>${p.placa || 'Sem placa'}</strong><br>` +
          `${p.veiculo_modelo || ''}<br>` +
          `${p.velocidade ?? 0} km/h · ${ignicaoFrase(p.ignicao)}<br>` +
          `<span style="color:#8E8E93">${idadeDaPosicao(p.data_hora)}</span>`
        )
    }

    if (pontos.length === 1) {
      m.setView(pontos[0], 15)
    } else if (pontos.length > 1) {
      // Enquadra todos, com uma folga para os pinos nao colarem na borda.
      m.fitBounds(L.latLngBounds(pontos), { padding: [40, 40], maxZoom: 16 })
    } else {
      // Sem coordenada valida: mostra o Brasil em vez de um cinza sem
      // explicacao — a mensagem de "nenhuma coordenada" fica na tela de fora.
      m.setView([-15.8, -47.9], 4)
    }

    // O Leaflet mede o container ao criar; dentro de um modal que acabou de
    // abrir, essa medida sai zerada e o mapa aparece cortado ou cinza.
    const t = setTimeout(() => m.invalidateSize(), 60)
    return () => clearTimeout(t)
  }, [posicoes])

  useEffect(() => () => {
    if (mapa.current) {
      mapa.current.remove()
      mapa.current = null
    }
  }, [])

  return <div ref={container} style={{ width: '100%', height: altura }} />
}
