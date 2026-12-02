/**
 * DemoTrackingService — plataforma de rastreamento SIMULADA.
 *
 * Nao chama nenhuma API externa. Nao precisa de servidor Traccar, token, URL
 * nem credencial. Gera aparelhos, posicoes e eventos realistas em memoria.
 *
 * Proposito: colocar o sistema no ar como DEMONSTRACAO para possiveis
 * interessados na gestao, sem depender de plataforma de terceiros.
 *
 * Todo o resto do sistema (cadastro, dinheiro, operacao) funciona exatamente
 * igual. So a origem dos dados de rastreamento e outra.
 *
 * Como funciona:
 * - Gera N aparelhos com IMEI, nomes, status (ativo/inativo/manutencao)
 * - Cada aparelho tem uma posicao que se move aleatoriamente por SP Capital
 * - A cada chamada, posicoes são atualizadas (simulando movimento real)
 * - Eventos (ignicao, ligado/desligado, velocidade) sao gerados aleatoriamente
 * - Comandos sempre retornam sucesso (simulado)
 * - Atualizacao de atributos fica em memoria (nao persiste entre reiniciar)
 *
 * Para usar: configure o tenant com modo_operacao='demo' (ou tipo 'demo'
 * em tenant_integrations). O factory devolve esta implementacao.
 */

import {
  DeviceBruto,
  EventoBruto,
  EventoDaPlataforma,
  GeocercaDaPlataforma,
  GrupoDaPlataforma,
  PlatformaDeRastreamento,
  PosicaoDaPlataforma as PosicaoDoAparelho,
  PosicaoBruta,
  ComandoResultado,
  DispositivoNaPlataforma,
  StatusConexao,
} from './tracking-platform.js'
import { utcIso8601 } from '../http-client.js'

/* Centro aproximado de Sao Paulo -23.5505, -46.6333 */
const SP_LAT = -23.5505
const SP_LNG = -46.6333

function aleatorio(min: number, max: number): number {
  return Math.random() * (max - min) + min
}

function deslocamento(graus: number): number {
  return (Math.random() - 0.5) * 2 * graus
}

/** Data aleatoria nos ultimos 30 dias. */
function dataRecente(): Date {
  return new Date(Date.now() - aleatorio(0, 30 * 24 * 60 * 60 * 1000))
}

function placaAleatoria(): string {
  const letras = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const nums = '0123456789'
  let p = ''
  for (let i = 0; i < 3; i++) p += letras[Math.floor(Math.random() * letras.length)]
  p += '-'
  for (let i = 0; i < 4; i++) p += nums[Math.floor(Math.random() * nums.length)]
  return p
}

function imeiAleatorio(): string {
  let imei = ''
  for (let i = 0; i < 15; i++) imei += Math.floor(Math.random() * 10)
  return imei
}

/** Estado em memoria do demo (resetado quando o processo reinicia). */
interface AparelhoDemo {
  id: string
  nome: string
  imei: string
  placa: string | null
  status: 'ativo' | 'inativo' | 'manutencao'
  lat: number
  lng: number
  ultimaAtualizacao: Date
  ignicao: boolean | null
  bloqueado: boolean | null
  atributos: Record<string, unknown>
}

class MemoriaDemo {
  private aparelhos = new Map<string, AparelhoDemo>()
  private inicializado = false

  inicializar(quantidade = 12): void {
    if (this.inicializado) return
    this.inicializado = true

    const modelos = [
      { nome: 'Rastreador X1', fabricante: 'Teltonika', modelo: 'FMB125' },
      { nome: 'Rastreador Pro', fabricante: 'Queclink', modelo: 'GV300' },
      { nome: 'Unidade Track', fabricante: 'Xexun', modelo: 'TK103' },
      { nome: 'Rastreador Fleet', fabricante: 'CalAmp', modelo: 'LMU-3030' },
    ]

    const veiculos = [
      'Gol 1.6', 'Fiat Uno', 'Ford Ka', 'Hyundai HB20', 'Chevrolet Onix',
      'Volkswagen Voyage', 'Toyota Corolla', 'Honda Civic', 'Nissan Versa',
      'Renault Sandero', 'Fiat Strada', 'Chevrolet S10',
    ]

    for (let i = 0; i < quantidade; i++) {
      const id = String(1000 + i)
      const idx = Math.floor(Math.random() * modelos.length)
      const vIdx = Math.floor(Math.random() * veiculos.length)
      const m = modelos[idx]
      const lat = SP_LAT + deslocamento(0.15)
      const lng = SP_LNG + deslocamento(0.15)

      this.aparelhos.set(id, {
        id,
        nome: `${m.nome} #${i + 1}`,
        imei: imeiAleatorio(),
        placa: placaAleatoria(),
        status: Math.random() > 0.15 ? 'ativo' : Math.random() > 0.5 ? 'inativo' : 'manutencao',
        lat,
        lng,
        ultimaAtualizacao: dataRecente(),
        ignicao: Math.random() > 0.3,
        bloqueado: Math.random() > 0.9 ? true : null,
        atributos: {
          fabricante: m.fabricante,
          modelo: m.modelo,
          tipo_veiculo: vIdx < 10 ? 'carro' : 'caminhao',
          placa: placaAleatoria(),
          motorista: null,
          ultima_manutencao: null,
        },
      })
    }
  }

  getTodos(): AparelhoDemo[] {
    this.inicializar()
    return [...this.aparelhos.values()]
  }

  getPorId(id: string): AparelhoDemo | undefined {
    this.inicializar()
    return this.aparelhos.get(id)
  }

  /** Move cada aparelho ativo um pouco (simulando deslocamento real). */
  atualizarPosicoes(): void {
    for (const a of this.aparelhos.values()) {
      if (a.status !== 'ativo') continue
      a.lat += deslocamento(0.002)
      a.lng += deslocamento(0.002)
      a.ignicao = Math.random() > 0.4
      a.bloqueado = Math.random() > 0.95 ? true : a.bloqueado
      a.ultimaAtualizacao = new Date()
    }
  }
}

const memoria = new MemoriaDemo()

export class DemoTrackingService implements PlatformaDeRastreamento {
  readonly nome = 'Demo (simulado)'
  private chavePlataforma: string | null = null

  constructor(private readonly config: { url?: string; token?: string; usuario?: string }) {
    this.chavePlataforma = config.token ?? config.usuario ?? config.url ?? null
  }

  async testarConexao(): Promise<StatusConexao> {
    this.atualizarPosicoes()
    return {
      connected: true,
      message: 'Plataforma demo conectada (simulado, sem rede externa).',
      plataforma: 'Demo',
    }
  }

  async listarDispositivos(): Promise<DispositivoNaPlataforma[]> {
    this.atualizarPosicoes()
    return memoria.getTodos().map((a) => ({
      id: a.id,
      nome: a.nome,
      imei: a.imei,
      status: a.status,
      atributos: { ...a.atributos, placa: a.placa, ignicao: a.ignicao, bloqueado: a.bloqueado },
    }))
  }

  async buscarDispositivo(id: string): Promise<DispositivoNaPlataforma | null> {
    const a = memoria.getPorId(id)
    if (!a) return null
    return {
      id: a.id,
      nome: a.nome,
      imei: a.imei,
      status: a.status,
      atributos: { ...a.atributos, placa: a.placa, ignicao: a.ignicao, bloqueado: a.bloqueado },
    }
  }

  async ultimaPosicao(deviceId: string): Promise<PosicaoDoAparelho | null> {
    const a = memoria.getPorId(deviceId)
    if (!a) return null
    return this.posicaoDoAparelho(a)
  }

  async posicoes(deviceIds?: string[]): Promise<PosicaoDoAparelho[]> {
    const todos = memoria.getTodos()
    const alvos = deviceIds && deviceIds.length
      ? todos.filter((a) => deviceIds.includes(a.id))
      : todos
    return alvos.map((a) => this.posicaoDoAparelho(a))
  }

  async eventos(deviceIds: string[], de: Date, ate: Date): Promise<EventoDaPlataforma[]> {
    if (deviceIds.length === 0) return []
    const eventos: EventoDaPlataforma[] = []
    const tipos = ['ignitionOn', 'ignitionOff', 'deviceOnline', 'deviceOffline', 'deviceOverspeed', 'alarm']

    for (const deviceId of deviceIds) {
      const a = memoria.getPorId(deviceId)
      if (!a) continue
      const qtd = Math.floor(Math.random() * 3)
      for (let i = 0; i < qtd; i++) {
        const tipo = tipos[Math.floor(Math.random() * tipos.length)]
        const msOffset = Math.floor(Math.random() * (ate.getTime() - de.getTime()))
        eventos.push({
          id: `${deviceId}-${Date.now()}-${i}`,
          deviceId,
          tipo,
          descricao: tipo,
          dataHora: new Date(de.getTime() + msOffset),
          bruto: { deviceId, type: tipo, serverTime: utcIso8601(new Date(de.getTime() + msOffset)), attributes: {} },
        })
      }
    }
    return eventos.sort((a, b) => b.dataHora.getTime() - a.dataHora.getTime())
  }

  async enviarComando(deviceId: string, comando: string, parametros: Record<string, unknown> = {}): Promise<ComandoResultado> {
    const a = memoria.getPorId(deviceId)
    if (!a) {
      return { success: false, http_code: 404, data: '', error: 'Aparelho nao encontrado na plataforma demo.' }
    }
    if (comando === 'engineStop') a.bloqueado = true
    if (comando === 'engineResume') a.bloqueado = false
    if (comando === 'rebootDevice') a.ultimaAtualizacao = new Date()
    return { success: true, http_code: 200, data: { id: deviceId, comando, status: 'enviado', timestamp: new Date().toISOString(), ...parametros } }
  }

  async atualizarAtributos(deviceId: string, atributos: Record<string, unknown>): Promise<ComandoResultado> {
    const a = memoria.getPorId(deviceId)
    if (!a) {
      return { success: false, http_code: 404, data: '', error: 'Aparelho nao encontrado na plataforma demo.' }
    }
    a.atributos = { ...a.atributos, ...atributos }
    if (atributos.disabled !== undefined) a.bloqueado = atributos.disabled === true
    if (atributos.ignicao !== undefined) a.ignicao = atributos.ignicao === true
    return { success: true, http_code: 200, data: { id: deviceId, atributos: a.atributos } }
  }

  async listarGeocercas(): Promise<GeocercaDaPlataforma[]> {
    return [
      {
        id_externo: 'demo-cerca-1', nome: 'Matriz SP', descricao: 'Sede da empresa (simulado)',
        tipo: 'circle',
        coordenadas: JSON.stringify({ latitude: SP_LAT, longitude: SP_LNG, raio: 500 }),
        area_plataforma: 785398, raio: 500, cor: '#007AFF',
      },
      {
        id_externo: 'demo-cerca-2', nome: 'Filial Zona Sul', descricao: null,
        tipo: 'circle',
        coordenadas: JSON.stringify({ latitude: SP_LAT - 0.05, longitude: SP_LNG + 0.05, raio: 300 }),
        area_plataforma: 282743, raio: 300, cor: '#FF9500',
      },
    ]
  }

  async listarGrupos(): Promise<GrupoDaPlataforma[]> {
    return memoria.getTodos().map((a, i) => ({
      id: i + 1,
      nome: `Cliente Demo ${i + 1}`,
      dispositivo: a.nome,
      status: a.status,
    }))
  }

  async vincularUsuarioDispositivo(userId: string, deviceId: string): Promise<ComandoResultado> {
    const a = memoria.getPorId(deviceId)
    if (!a) {
      return { success: false, http_code: 404, data: '', error: 'Aparelho nao encontrado.' }
    }
    return { success: true, http_code: 200, data: { userId, deviceId, vinculado: true } }
  }

  private posicaoDoAparelho(a: AparelhoDemo): PosicaoDoAparelho {
    return {
      deviceId: a.id, latitude: a.lat, longitude: a.lng,
      velocidade: a.status === 'ativo' ? Math.round(aleatorio(0, 90)) : 0,
      curso: Math.round(aleatorio(0, 359)),
      endereco: 'Sao Paulo, SP (simulado)',
      precisao_m: Math.round(aleatorio(5, 25)),
      dataHora: a.ultimaAtualizacao,
      bruto: { deviceId: a.id, latitude: a.lat, longitude: a.lng, speed: a.status === 'ativo' ? aleatorio(0, 90) : 0, course: aleatorio(0, 359), address: 'Sao Paulo, SP (simulado)', accuracy: aleatorio(5, 25), deviceTime: utcIso8601(a.ultimaAtualizacao), attributes: { ignition: a.ignicao, blocked: a.bloqueado } },
    }
  }
}

export { memoria as demoMemoria }