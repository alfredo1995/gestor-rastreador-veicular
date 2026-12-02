/**
 * A fila de repique da sincronizacao — a memoria que a conversa com a
 * plataforma nao tinha.
 *
 * ─── O que estava faltando ────────────────────────────────────────────
 * Toda troca com a plataforma de rastreamento era sem memoria: deu certo,
 * seguiu; deu errado, virou uma linha de `logger.warn` e acabou ali. Nao havia
 * lugar nenhum onde uma intencao do RASTOR ficasse guardada ate a plataforma
 * aceita-la.
 *
 * Para a LEITURA de posicao isso nao custa nada, e por isso passou tanto tempo
 * despercebido: a rodada seguinte e daqui a 120s e reconsulta o estado atual,
 * entao o mapa se conserta sozinho. Foi essa auto-cura que fez a falta parecer
 * inexistente.
 *
 * Para uma ESCRITA, custa tudo. Na madrugada de 27/08/2026 a plataforma
 * recusou conexao 211 vezes em 9h (a apuracao esta no cabecalho de
 * `workers/sync-posicoes.ts`). Se a regua de cobranca tivesse rodado ali, cada
 * `disabled: true` teria falhado, `dunning_executions` guardaria
 * `rastreador_falha`, e ninguem teria bloqueado ninguem — com a empresa
 * acreditando que suspendeu o servico de quem nao paga. Nada tentaria de novo.
 *
 * ─── Por que este desenho, e nao outro ────────────────────────────────
 * E o mesmo de `whatsapp_queue` / `workers/fila-whatsapp.ts`, que ja resolveu
 * este problema para as mensagens: reserva o lote no banco, uma falha custa
 * uma tentativa e um adiamento, e so depois de N tentativas a linha e dada por
 * perdida — com o motivo escrito nela, e nao so no log do container.
 * Um segundo desenho para o mesmo problema divergiria no primeiro ajuste.
 *
 * ─── O QUE NAO ENTRA AQUI: a recusa da trava ──────────────────────────
 * `TRACKING_SOMENTE_LEITURA` esta ligada em producao, e o cliente Traccar
 * recusa todo metodo que nao seja GET. Essa recusa **nao e enfileirada**.
 *
 * Ela nao e a plataforma fora do ar: e o RASTOR decidindo nao escrever na base
 * de um cliente real. Uma tentativa represada nao melhoraria com o tempo —
 * falharia identica para sempre, enchendo a fila de linhas que so sabem
 * falhar. E o desfecho oposto seria pior: se acumulasse, o dia em que alguem
 * desligasse a trava desceria de uma vez todo o passivo represado, centenas de
 * bloqueios decididos semanas antes, sobre clientes reais, sem ninguem
 * esperando. E a armadilha que a v6.8.11 documentou para o worker de faturas,
 * so que sobre o rastreamento que o cliente paga para ver.
 *
 * Trava ligada recusa NA HORA. Ver `ehRepetivel`.
 *
 * ─── O QUE TAMBEM NAO ENTRA: o comando ao rastreador ──────────────────
 * `POST /tracking/command` fica DE FORA desta fila, e nao por esquecimento.
 * `engineStop` corta a alimentacao do motor — e o unico dos tres "bloqueios"
 * do sistema com consequencia fisica. Um comando desses e um ato humano com um
 * momento: alguem decidiu cortar AQUELE carro AGORA, sabendo onde ele estava.
 *
 * Repicar isso vinte minutos depois entregaria o corte num instante que
 * ninguem escolheu, possivelmente com o veiculo em movimento numa rodovia. A
 * falha de um comando tem de voltar para quem o mandou, para ele decidir de
 * novo — e e por isso que `DEVICE_COMANDO` nao existe em `OPERACOES`.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { descreverFalha, type HttpClientResult } from '../../services/http-client.js'

/** Tentativas antes de desistir de um item. */
export const MAX_TENTATIVAS = 5

/**
 * Espera antes da proxima tentativa, por numero de falhas ja acumuladas:
 * 1min, 5min, 20min, 60min. Cresce para nao martelar uma plataforma que ja
 * esta saturada — que foi, medido, a causa das 211 falhas de 27/08: fila de
 * accept cheia, e nao porta fechada. Insistir a cada minuto naquela noite teria
 * somado nossa carga ao problema.
 *
 * A ultima posicao nunca chega a ser usada como espera (na 5a falha se
 * desiste), mas existe para o indice nao estourar se MAX_TENTATIVAS subir.
 */
const BACKOFF_MINUTOS = [1, 5, 20, 60, 60]

/** Uma linha reservada fica no maximo isto em `executando` antes de voltar. */
const MINUTOS_ATE_DESTRAVAR = 15

/**
 * As operacoes que a fila conhece.
 *
 * Lista fechada, e nao string livre. `service_orders.tipo_servico` e texto
 * livre e isso ja custou caro — uma OS de `desinstalacao` casava com "instala"
 * e ativava a placa. Aqui, uma operacao que ninguem sabe executar seria uma
 * linha eternamente pendente, invisivel, com cara de fila funcionando.
 */
export const OPERACOES = {
  /** `disabled: true|false` no aparelho. Suspensao/reativacao do rastreamento. */
  DEVICE_ATRIBUTOS: 'saida.device_atributos',
  /** Remover o aparelho da plataforma. */
  DEVICE_EXCLUIR: 'saida.device_excluir',
  /**
   * Reler os cadastros da empresa. A rodada diaria falhou, e sem isto a
   * proxima e so daqui a 24h — um dia inteiro de cadastro desatualizado por
   * causa de um timeout de dez segundos.
   *
   * Os EVENTOS nao tem entrada aqui, e nao e esquecimento: a leitura deles
   * roda a cada 15 min e guarda marca d'agua, entao uma rodada que falha e
   * refeita pela seguinte, da mesma janela, sozinha. Uma linha na fila nao
   * anteciparia nada — o worker rodaria de qualquer forma — e so acrescentaria
   * uma segunda coisa capaz de disparar a mesma leitura.
   */
  CADASTROS: 'entrada.cadastros',
} as const

export type Operacao = (typeof OPERACOES)[keyof typeof OPERACOES]

const OPERACOES_CONHECIDAS = new Set<string>(Object.values(OPERACOES))

/** Alvo das operacoes que valem para a empresa inteira. Ver o delta. */
export const SEM_ALVO = '-'

export interface PedidoDeEnfileiramento {
  tenantId: number | bigint
  operacao: Operacao
  /** Id do aparelho na plataforma. Omitido nas operacoes de entrada. */
  alvo?: string
  /** O que dizer a plataforma. Vira JSON na coluna `carga`. */
  carga?: Record<string, unknown>
  /** Quem pediu: 'regua', 'tela:veiculos', 'worker:sync-cadastros'. */
  origem?: string
}

/**
 * Uma falha merece nova tentativa?
 *
 * ─── A pergunta que separa as duas familias ───────────────────────────
 * "Isto pode dar certo mais tarde, sem ninguem mexer em nada?"
 *
 * Timeout, conexao recusada e 5xx: sim — o outro lado esta ocupado ou caido, e
 * amanha nao esta. 429 tambem, e ai o backoff e literalmente o que o servidor
 * esta pedindo.
 *
 * 400, 401, 403, 404, 422: nao. Aparelho apagado do outro lado, credencial
 * trocada, corpo malformado. Repetir cem vezes produz cem vezes o mesmo erro,
 * e a unica consequencia real e o log e a fila crescendo. Pior: uma
 * credencial errada repetida vira, do ponto de vista da plataforma,
 * indistinguivel de quem testa senha — e algumas bloqueiam por isso.
 *
 * ─── A trava e caso a parte, e vem ANTES do codigo HTTP ───────────────
 * A recusa por `TRACKING_SOMENTE_LEITURA` chega com `http_code: 0`, que e a
 * mesma cara de um timeout — e sem esta guarda seria classificada como
 * repetivel. O motivo de nao repicar esta no cabecalho deste arquivo.
 */
export function ehRepetivel(r: HttpClientResult): boolean {
  if (r.success) return false

  // A trava e decisao nossa, nao indisponibilidade do outro lado. Casa pelo
  // NOME da variavel, que e o que `traccar-service.ts` escreve na mensagem;
  // ela existe para ser reconhecida aqui e em `dunning.bloqueio.ts`.
  if (String(r.error ?? '').includes('TRACKING_SOMENTE_LEITURA')) return false

  // A requisicao nem chegou: DNS, TLS, timeout, conexao recusada.
  if (r.http_code === 0) return true

  // Pedido bom, servidor indisponivel.
  if (r.http_code >= 500) return true

  // "Estou ocupado" e "demorei demais" — os dois pedem exatamente uma nova
  // tentativa mais tarde.
  if (r.http_code === 408 || r.http_code === 429) return true

  return false
}

/**
 * Poe um pedido na fila, ou ATUALIZA o que ja estiver vivo para o mesmo alvo.
 *
 * ─── Por que atualizar, e nao acrescentar ─────────────────────────────
 * O caso concreto: a regua manda bloquear um cliente e a plataforma esta fora;
 * uma hora depois o cliente paga e a reativacao pede `disabled: false`. Com
 * duas linhas na fila, a ORDEM DE DRENAGEM decide o desfecho — e se o bloqueio
 * for aplicado por ultimo, quem pagou fica sem rastreamento com o sistema
 * achando que reativou. Que e o pior desfecho possivel de uma cobranca, porque
 * acontece DEPOIS de a empresa receber.
 *
 * Uma linha so, sempre com a ultima intencao, nao tem esse desfecho. A dedupe
 * e garantida pelo indice unico parcial do banco, e nao por esta funcao: duas
 * chamadas simultaneas passariam as duas pelo `findFirst`.
 *
 * ─── As tentativas voltam a zero ──────────────────────────────────────
 * Intencao nova merece as tentativas de uma intencao nova. Herdar o contador
 * da anterior faria a reativacao de um cliente que pagou nascer com quatro
 * falhas nas costas — e desistir na primeira.
 *
 * Nao lanca: quem chama esta sempre num caminho que ja falhou. Uma fila que
 * derruba o chamador ao registrar a falha dele seria pior do que fila nenhuma.
 */
/**
 * Troca a carga da linha viva pela intencao nova.
 *
 * As tentativas voltam a ZERO e o adiamento e cancelado: intencao nova merece
 * as tentativas de uma intencao nova. Herdar o contador faria a reativacao de
 * um cliente que pagou nascer com quatro falhas nas costas — e desistir na
 * primeira.
 */
async function substituirIntencao(
  id: bigint, carga: string | null, origem: string | undefined, agora: Date
): Promise<bigint> {
  await prisma.fila_de_sincronizacao.update({
    where: { id },
    data: {
      carga,
      // Sem origem informada, a anterior FICA. Sobrescrever com null apagaria
      // a unica pista de quem pediu aquilo — e uma fila com 400 linhas iguais
      // sem origem nao diz se veio de uma cobranca ou de alguem clicando.
      ...(origem === undefined ? {} : { origem }),
      status: 'pendente', tentativas: 0, erro: null, proxima_tentativa: null, updated_at: agora,
    },
  })
  return id
}

async function criarIntencao(
  tenantId: bigint, operacao: string, alvo: string,
  carga: string | null, origem: string | null, agora: Date
): Promise<bigint> {
  const linha = await prisma.fila_de_sincronizacao.create({
    data: {
      tenant_id: tenantId, operacao, alvo, carga, origem,
      status: 'pendente', tentativas: 0, created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  return linha.id
}

export async function enfileirar(p: PedidoDeEnfileiramento): Promise<bigint | null> {
  if (!OPERACOES_CONHECIDAS.has(p.operacao)) {
    logger.error({ operacao: p.operacao }, 'fila de sincronizacao: operacao desconhecida, nao enfileirada')
    return null
  }

  const tenantId = BigInt(p.tenantId)
  const alvo = p.alvo ?? SEM_ALVO
  const agora = new Date()
  const carga = p.carga ? JSON.stringify(p.carga) : null

  try {
    const viva = await prisma.fila_de_sincronizacao.findFirst({
      where: { tenant_id: tenantId, operacao: p.operacao, alvo, status: { in: ['pendente', 'executando'] } },
      select: { id: true },
    })

    return viva
      ? await substituirIntencao(viva.id, carga, p.origem, agora)
      : await criarIntencao(tenantId, p.operacao, alvo, carga, p.origem ?? null, agora)
  } catch (e) {
    // Inclui a colisao do indice unico quando duas chamadas correm juntas: a
    // que perdeu nao precisa fazer nada, porque a que ganhou ja gravou a mesma
    // intencao.
    logger.warn(
      { err: e, tenant_id: Number(tenantId), operacao: p.operacao, alvo },
      'fila de sincronizacao: nao foi possivel enfileirar'
    )
    return null
  }
}

/**
 * Enfileira SE a falha justificar. O atalho que os chamadores usam.
 *
 * Devolve o resultado recebido, sem tocar nele: quem chama continua decidindo
 * o que dizer ao usuario. A fila e consequencia da falha, nunca substituta da
 * resposta — trocar "falhou" por "vai tentar depois" na tela faria o operador
 * acreditar que a suspensao aconteceu.
 */
export async function enfileirarSeRepetivel(
  r: HttpClientResult,
  p: PedidoDeEnfileiramento
): Promise<HttpClientResult> {
  if (ehRepetivel(r)) {
    await enfileirar(p)
    logger.warn(
      { tenant_id: Number(p.tenantId), operacao: p.operacao, alvo: p.alvo ?? SEM_ALVO, motivo: descreverFalha(r) },
      'fila de sincronizacao: escrita adiada para nova tentativa'
    )
  }
  return r
}

/**
 * Devolve para `pendente` o que ficou preso em `executando`.
 *
 * So acontece quando o processo morre entre a reserva e a gravacao do
 * resultado — deploy no meio da rodada, container reiniciado, OOM. Sem esta
 * varredura essas linhas ficariam invisiveis para sempre: nao estao pendentes,
 * nao terminaram, ninguem as busca. E, por causa do indice de dedupe, elas
 * ainda BLOQUEARIAM qualquer intencao nova para o mesmo alvo.
 *
 * A janela e generosa de proposito: devolver cedo demais e pior, porque a
 * chamada original pode ainda estar em voo e a operacao sairia duas vezes.
 */
export async function destravarPresas(tenantId: bigint): Promise<number> {
  const limite = new Date(Date.now() - MINUTOS_ATE_DESTRAVAR * 60_000)
  const r = await prisma.fila_de_sincronizacao.updateMany({
    where: { tenant_id: tenantId, status: 'executando', updated_at: { lt: limite } },
    data: { status: 'pendente', updated_at: new Date() },
  })
  if (r.count > 0) {
    logger.warn(
      { tenant_id: Number(tenantId), quantidade: r.count },
      'fila de sincronizacao: itens presos devolvidos a fila'
    )
  }
  return r.count
}

export interface ItemDaFila {
  id: bigint
  tenant_id: bigint
  operacao: string
  alvo: string
  carga: string | null
  tentativas: number
}

/**
 * Reserva ate `lote` itens da empresa e devolve as linhas reservadas.
 *
 * O `updateMany` filtra por `status: 'pendente'` de novo, apesar de os ids
 * terem acabado de vir de uma busca por pendentes: entre a busca e a reserva
 * outro processo pode ter levado as mesmas linhas. E o banco decidindo quem
 * ficou com o lote, e nao a ordem de chegada.
 */
export async function reservarLote(tenantId: bigint, lote: number): Promise<ItemDaFila[]> {
  const agora = new Date()
  const candidatos = await prisma.fila_de_sincronizacao.findMany({
    where: {
      tenant_id: tenantId,
      status: 'pendente',
      OR: [{ proxima_tentativa: null }, { proxima_tentativa: { lte: agora } }],
    },
    orderBy: { created_at: 'asc' },
    take: lote,
    select: { id: true },
  })
  if (candidatos.length === 0) return []

  const ids = candidatos.map((c) => c.id)
  await prisma.fila_de_sincronizacao.updateMany({
    where: { id: { in: ids }, tenant_id: tenantId, status: 'pendente' },
    data: { status: 'executando', updated_at: agora },
  })

  const linhas = await prisma.fila_de_sincronizacao.findMany({
    where: { id: { in: ids }, tenant_id: tenantId, status: 'executando' },
    orderBy: { created_at: 'asc' },
    select: { id: true, tenant_id: true, operacao: true, alvo: true, carga: true, tentativas: true },
  })
  return linhas as ItemDaFila[]
}

export interface DesfechoDoItem {
  ok: boolean
  /** Motivo da falha, com o texto que a plataforma deu. */
  detalhe?: string
  /**
   * Falha definitiva: nao adianta tentar de novo. Encerra o item sem gastar as
   * tentativas restantes — aparelho apagado do outro lado nao volta a existir
   * porque insistimos.
   */
  definitiva?: boolean
}

export interface ContagemDaRodada {
  concluidos: number
  adiados: number
  desistidos: number
}

/**
 * Fecha um item, em qualquer caminho.
 *
 * A linha SAI de `executando` aqui, sempre: ou virou `concluido`, ou voltou
 * para `pendente` com hora marcada, ou virou `erro` com o motivo escrito. E o
 * que garante que nenhum item fique reservado por engano — e, por causa da
 * dedupe, travando as intencoes seguintes do mesmo alvo.
 */
export async function registrarDesfecho(
  item: { id: bigint; tentativas: number },
  desfecho: DesfechoDoItem,
  contagem: ContagemDaRodada
): Promise<void> {
  const tentativa = item.tentativas + 1
  const agora = new Date()

  if (desfecho.ok) {
    await prisma.fila_de_sincronizacao.update({
      where: { id: item.id },
      data: { status: 'concluido', concluido_em: agora, updated_at: agora, tentativas: tentativa, erro: null },
    })
    contagem.concluidos++
    return
  }

  const desiste = desfecho.definitiva === true || tentativa >= MAX_TENTATIVAS
  const espera = BACKOFF_MINUTOS[Math.min(tentativa - 1, BACKOFF_MINUTOS.length - 1)] ?? 60

  await prisma.fila_de_sincronizacao.update({
    where: { id: item.id },
    data: {
      status: desiste ? 'erro' : 'pendente',
      tentativas: tentativa,
      erro: (desfecho.detalhe ?? 'falha sem detalhe').slice(0, 1000),
      proxima_tentativa: desiste ? null : new Date(agora.getTime() + espera * 60_000),
      updated_at: agora,
    },
  })
  if (desiste) contagem.desistidos++
  else contagem.adiados++
}
