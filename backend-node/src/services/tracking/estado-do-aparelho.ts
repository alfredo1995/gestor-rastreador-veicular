/**
 * O que a plataforma sabe dizer sobre o aparelho AGORA: onde ele esta, se a
 * ignicao esta ligada, se o motor esta cortado e se o rastreamento foi
 * suspenso.
 *
 * ─── Por que um arquivo so, e em `services/` ──────────────────────────
 *
 * As mesmas quatro perguntas sao feitas em dois lugares muito diferentes: o
 * tecnico ao lado do carro, conferindo a instalacao que acabou de fazer, e a
 * operacao no escritorio, olhando um veiculo do cadastro. Se cada tela
 * traduzisse a resposta da plataforma por conta propria, as duas divergiriam
 * no dia em que um protocolo mandasse a ignicao como a string "false" — e a
 * divergencia apareceria como "o painel diz uma coisa e o app diz outra",
 * que e o tipo de defeito que ninguem sabe por onde comecar a investigar.
 *
 * ─── A regra que vale para os quatro ──────────────────────────────────
 *
 * **Tres respostas, e nao duas: sim, nao e NAO SEI.** `attributes` e um mapa
 * aberto, alimentado por dezenas de protocolos, e a maioria dos rastreadores
 * nao manda a maioria dos campos. Transformar ausencia em `false` afirma
 * "esta desligado" / "nao esta bloqueado" a partir de silencio — e foi
 * exatamente esse o defeito que a ignicao teve por meses (`sync.posicao.ts`:
 * 400 posicoes, zero com ignicao, a frota inteira aparecendo desligada com
 * cara de informacao apurada).
 *
 * Nulo aparece na tela como "nao informado" e manda alguem conferir o
 * aparelho; `false` se confunde com quem respondeu de verdade.
 */

import type { TraccarService } from './traccar-service.js'
import { utcIso8601 } from '../http-client.js'

/**
 * `true` / `false` / `null` a partir do que um protocolo qualquer mandou.
 *
 * ─── Por que nao basta `Boolean(v)` ───────────────────────────────────
 * O Traccar normaliza para booleano, e foi so booleano que a APOLLOSAT
 * mandou. Mas um protocolo que mande a string `"false"` faria `Boolean`
 * devolver VERDADEIRO — string nao vazia —, e o carro desligado apareceria
 * ligado. Numero e texto sao tratados pelo que SIGNIFICAM, e o que nao for
 * reconhecido vira `null`, que e a resposta honesta.
 */
export function tresValores(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') {
    // NaN e Infinito nao dizem nada sobre o estado de nada.
    if (!Number.isFinite(v)) return null
    return v !== 0
  }
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase()
    if (t === 'true' || t === '1') return true
    if (t === 'false' || t === '0') return false
  }
  return null
}

/** Os `attributes` de uma posicao ou de um dispositivo, quando existem. */
function atributos(o: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const a = o?.attributes
  return a && typeof a === 'object' ? (a as Record<string, unknown>) : {}
}

/**
 * A ignicao, em 1 / 0 / null — o formato que `last_positions.ignicao` guarda.
 *
 * Vive aqui, e nao mais em `sync.posicao.ts`, porque deixou de ser assunto
 * exclusivo do job de sincronizacao: a conferencia da OS e a tela do veiculo
 * fazem a mesma pergunta, e duas traducoes da mesma resposta divergem.
 * `sync.posicao.ts` continua exportando o nome, para nao quebrar quem importa
 * de la.
 */
export function ignicaoDaPosicao(p: Record<string, unknown>): number | null {
  const v = tresValores(atributos(p).ignition)
  return v === null ? null : (v ? 1 : 0)
}

/**
 * O motor esta cortado?
 *
 * ─── Por que so `blocked`, e nao `out1`/`output` ──────────────────────
 * `blocked` e o atributo DECLARADO do Traccar para isto, e e o que os
 * protocolos que sabem responder preenchem. As saidas digitais genericas
 * (`out1`, `output`) dependem de como o instalador ligou o rele: no mesmo
 * parque, `out1` e o corte de combustivel num aparelho e a sirene em outro.
 * Ler essas saidas diria "motor bloqueado" para um carro cuja sirene esta
 * armada — e um falso bloqueio manda alguem ir a campo destravar um veiculo
 * que nunca esteve travado.
 *
 * Aparelho que nao sabe responder devolve `null`, e a tela diz "nao
 * informado". Isso e uma limitacao do equipamento, nao um defeito da
 * instalacao, e a frase precisa deixar isso claro para nao virar chamado.
 */
export function bloqueioDaPosicao(p: Record<string, unknown>): boolean | null {
  return tresValores(atributos(p).blocked)
}

/**
 * O endereco chega da plataforma com entidade HTML CRUA.
 *
 * Medido contra a base da APOLLOSAT em 29/09/2026: o geocodificador do fork
 * Prorrac devolve `Rua Conde D&#39;eu, Rancharia, 19600-000, Sao Paulo, BR`.
 * Essa string vai para a tela do tecnico e para o app, que a desenham como
 * TEXTO — nao como HTML —, entao o `&#39;` aparece literal no meio do nome da
 * rua. Nao quebra nada; so faz o sistema parecer mal-acabado exatamente na
 * linha que alguem le em voz alta para o cliente no telefone.
 *
 * Decodifica so o conjunto nomeado basico e as formas numericas. NAO usa uma
 * tabela completa de entidades nem interpreta HTML de verdade: isto e um
 * endereco, e transformar a funcao num decodificador generico abriria espaco
 * para o texto da plataforma virar marcacao dentro do nosso.
 */
export function decodificarEntidades(texto: string): string {
  const nomeadas: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  }
  return texto.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (inteiro, corpo: string) => {
    const c = corpo.toLowerCase()
    if (c.startsWith('#')) {
      const n = c.startsWith('#x') ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10)
      // Fora da faixa util nao vira caractere: o que nao for legivel fica como
      // veio, para nunca produzir algo que ninguem escreveu.
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : inteiro
    }
    return nomeadas[c] ?? inteiro
  })
}

export interface LocalizacaoDoAparelho {
  latitude: number
  longitude: number
  /** O endereco que a plataforma resolveu, quando ela tem geocodificador. */
  endereco: string | null
  /** O raio de erro que o proprio aparelho declarou. */
  precisao_m: number | null
  velocidade_kmh: number | null
  /** Rumo em graus, 0 = norte. */
  curso: number | null
}

/**
 * Onde o aparelho disse que estava.
 *
 * `null` quando a posicao nao traz coordenada utilizavel — e ha protocolo que
 * reporta evento sem fixacao de GPS. Devolver `{0, 0}` seria pior: zero/zero e
 * um ponto no Atlantico, e o mapa mostraria o carro no meio do oceano com a
 * mesma confianca de uma posicao boa.
 */
export function localizacaoDaPosicao(
  p: Record<string, unknown> | null | undefined
): LocalizacaoDoAparelho | null {
  if (!p) return null
  const lat = Number(p.latitude)
  const lon = Number(p.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat === 0 && lon === 0) return null

  const precisao = Number(p.accuracy)
  const velocidade = Number(p.speed)
  const curso = Number(p.course)

  return {
    latitude: lat,
    longitude: lon,
    endereco: p.address ? decodificarEntidades(String(p.address)) : null,
    precisao_m: Number.isFinite(precisao) && precisao > 0 ? Math.round(precisao) : null,
    // A plataforma manda em NOS; o painel inteiro mostra km/h (mesma conversao
    // de `sync.posicao.ts`, e o mesmo motivo: ninguem le velocidade em nos).
    velocidade_kmh: Number.isFinite(velocidade) ? Math.round(velocidade * 1.852) : null,
    curso: Number.isFinite(curso) ? Math.round(curso) : null,
  }
}

export interface SuspensaoDoRastreamento {
  /** `null` quando nao deu para ler o dispositivo na plataforma. */
  suspenso: boolean | null
  /**
   * ONDE o estado foi encontrado. Nao e detalhe tecnico inutil — ver abaixo.
   */
  origem: 'nativo' | 'atributo' | null
}

/**
 * O rastreamento deste aparelho foi suspenso?
 *
 * ─── Por que dois lugares, e por que a origem sai na resposta ─────────
 *
 * Esta e a suspensao da REGUA DE COBRANCA — a acao `bloquear`, que corta o
 * rastreamento de quem nao pagou. Ela nao para carro nenhum; quem para o
 * carro e `bloqueioDaPosicao`, acima.
 *
 * `dunning.bloqueio.ts` grava esse estado com
 * `safeUpdateDeviceAttrs(alvo, { disabled: true })`, e essa funcao mescla o
 * valor dentro de **`attributes`** — nao no campo `disabled` NATIVO do
 * dispositivo. Medido contra um Traccar 6.16 em 29/09/2026: depois do PUT, o
 * dispositivo volta com `attributes.disabled: true` e `disabled: false`.
 *
 * Por isso os dois lugares sao lidos, e por isso `origem` viaja junto: se a
 * resposta vier so do atributo, quem le a tela precisa poder saber que a
 * plataforma pode nao estar honrando a suspensao — e nao descobrir isso pelo
 * cliente inadimplente continuando a ver o carro no mapa.
 */
export function suspensaoDoDispositivo(
  dev: Record<string, unknown> | null | undefined
): SuspensaoDoRastreamento {
  if (!dev) return { suspenso: null, origem: null }

  const nativo = tresValores(dev.disabled)
  const porAtributo = tresValores(atributos(dev).disabled)

  // Suspenso se QUALQUER um dos dois disser que sim: sao dois mecanismos
  // possiveis, e considerar so um deixaria de fora justamente o que a regua
  // deste sistema escreve.
  if (porAtributo === true) return { suspenso: true, origem: 'atributo' }
  if (nativo === true) return { suspenso: true, origem: 'nativo' }
  if (nativo === false || porAtributo === false) return { suspenso: false, origem: 'nativo' }
  return { suspenso: null, origem: null }
}

/**
 * Le o dispositivo na plataforma so para saber da suspensao.
 *
 * Nao lanca: plataforma fora do ar e um "nao sei" sobre a suspensao, e nao um
 * erro da conferencia inteira. O tecnico esta perguntando se o aparelho fala —
 * derrubar a resposta toda porque o cadastro do dispositivo nao respondeu
 * trocaria uma informacao a menos por nenhuma informacao.
 */
export async function lerSuspensao(
  svc: TraccarService,
  idNaPlataforma: string
): Promise<SuspensaoDoRastreamento> {
  try {
    const r = await svc.getDevice(idNaPlataforma)
    if (!r.success || !r.data || typeof r.data !== 'object') {
      return { suspenso: null, origem: null }
    }
    return suspensaoDoDispositivo(r.data as Record<string, unknown>)
  } catch {
    return { suspenso: null, origem: null }
  }
}

/**
 * A posicao mais recente de uma resposta do Traccar.
 *
 * A API devolve um ARRAY, e nao a ultima: pedindo uma janela de 24h vem tudo
 * o que houver nela, e a ordem nao e contratual. Pegar `data[0]` funcionaria
 * hoje e mentiria no dia em que a plataforma mudasse a ordenacao — e mentiria
 * para MENOS, mostrando posicao velha como se fosse a atual.
 *
 * `deviceTime` e a hora do APARELHO, que e a que responde "quando ele falou".
 * `fixTime` e do GPS e `serverTime` e da chegada; os dois entram so como
 * reserva, porque ha protocolo que nao manda `deviceTime`.
 */
export function posicaoMaisRecente(
  lista: Array<Record<string, unknown>>
): { quando: Date; bruta: Record<string, unknown> } | null {
  let melhor: { quando: Date; bruta: Record<string, unknown> } | null = null

  for (const p of lista) {
    const carimbo = p.deviceTime ?? p.fixTime ?? p.serverTime
    if (!carimbo) continue
    const quando = new Date(utcIso8601(String(carimbo)))
    if (Number.isNaN(quando.getTime())) continue
    if (!melhor || quando > melhor.quando) melhor = { quando, bruta: p }
  }

  return melhor
}

/** Minutos inteiros entre duas datas, nunca negativo. */
export function minutosDesde(quando: Date, agora: Date): number {
  return Math.max(0, Math.floor((agora.getTime() - quando.getTime()) / 60_000))
}

/** "ha 3 min" / "ha 2 h 10 min" — o tecnico le isso de relance, no sol. */
export function idadeEmTexto(minutos: number): string {
  if (minutos < 1) return 'agora mesmo'
  if (minutos < 60) return `ha ${minutos} min`
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m === 0 ? `ha ${h} h` : `ha ${h} h ${m} min`
}

/**
 * Quantos minutos de silencio ainda contam como "transmitindo".
 *
 * Quinze, e nao um ou dois. Rastreador parado com a ignicao desligada espaca
 * o envio de proposito — e economia de bateria e de pacote de dados, nao
 * defeito. Um limite apertado transformaria o comportamento NORMAL de um
 * aparelho recem-instalado num alarme vermelho, e o tecnico aprenderia em uma
 * semana a ignorar este teste.
 *
 * A idade medida sai SEMPRE na mensagem, com ou sem verde: quem esta olhando
 * para o carro sabe se dois minutos de silencio fazem sentido ali, e este
 * numero nao sabe.
 */
export const JANELA_DE_VIDA_MIN = 15
