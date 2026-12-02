/**
 * Worker que drena a fila de sincronizacao.
 *
 * ─── O que ele conserta ───────────────────────────────────────────────
 * Ate 27/08/2026 uma escrita na plataforma que falhasse morria ali: virava uma
 * linha de log e ninguem tentava de novo. Na madrugada daquele mesmo dia a
 * plataforma recusou conexao 211 vezes em 9h — se a regua de cobranca tivesse
 * rodado, a base inteira teria ficado sem bloqueio, com a empresa acreditando
 * que suspendeu quem nao paga.
 *
 * Este worker e a segunda metade da correcao: `fila-de-repique.ts` guarda a
 * intencao, e ele insiste com backoff ate a plataforma aceitar ou ate as
 * tentativas acabarem.
 *
 * ─── Por que ele nasce LIGADO ─────────────────────────────────────────
 * A regra do agendador e clara: ligados sao os que LEEM ou ENTREGAM o que ja
 * foi decidido; desligados sao os que AGEM, e cuja primeira execucao alcanca
 * todo o passivo de uma vez.
 *
 * Ele e do primeiro grupo. Nao decide bloquear ninguem, nao escolhe o que
 * excluir: so termina o que outra parte do sistema ja decidiu e nao conseguiu
 * concluir — exatamente como `fila-whatsapp`, que so envia o que a regua e o
 * NPS enfileiraram.
 *
 * E nao ha passivo para alcancar, porque a trava de somente leitura NAO
 * enfileira (ver `fila-de-repique.ts`): com ela ligada, como esta hoje em
 * producao, a fila nasce e permanece vazia. Este worker sobe inerte.
 *
 * ─── O intervalo ─────────────────────────────────────────────────────
 * Dois minutos. Quem manda no ritmo real e o backoff da propria linha (1, 5,
 * 20, 60 min): o worker so olha se ha algo cuja hora chegou. Um intervalo
 * curto nao gera trafego — gera uma consulta indexada que quase sempre volta
 * vazia — e evita que uma reativacao de cliente que pagou espere meia hora
 * parada depois de a plataforma ja ter voltado.
 */

import { env } from '../config/env.js'
import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { TraccarClientFactory } from '../services/tracking/traccar-client-factory.js'
import { descreverFalha, type HttpClientResult } from '../services/http-client.js'
import {
  OPERACOES, destravarPresas, reservarLote, registrarDesfecho, ehRepetivel,
  type ItemDaFila, type DesfechoDoItem, type ContagemDaRodada,
} from '../modules/sync/fila-de-repique.js'
import { sincronizarCadastrosDoTenant } from './sync-cadastros.js'

/** Itens por empresa por rodada. */
const LOTE = 50

export interface ResultadoDaFilaDePlataforma extends ContagemDaRodada {
  tenant_id: number
  /** Linhas presas em `executando` que voltaram para a fila. */
  destravados: number
  /** Havia item pendente e a empresa nao tem plataforma montavel. */
  sem_integracao: boolean
}

function vazio(tenantId: number): ResultadoDaFilaDePlataforma {
  return { tenant_id: tenantId, concluidos: 0, adiados: 0, desistidos: 0, destravados: 0, sem_integracao: false }
}

/** A carga da linha, ou objeto vazio quando ela nao tem. */
function carga(item: ItemDaFila): Record<string, unknown> {
  if (!item.carga) return {}
  try {
    const v: unknown = JSON.parse(item.carga)
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    // Carga ilegivel nao melhora com retentativa. Vira falha definitiva la em
    // `executar`, com o texto na coluna `erro` para alguem poder olhar.
    return { __ilegivel: true }
  }
}

/** Traduz um resultado HTTP no desfecho que a fila entende. */
function desfechoDoHttp(r: HttpClientResult): DesfechoDoItem {
  if (r.success) return { ok: true }
  return { ok: false, detalhe: descreverFalha(r), definitiva: !ehRepetivel(r) }
}

/**
 * Executa UM item.
 *
 * Cada operacao remonta a chamada a partir de `operacao` + `alvo` + `carga`, e
 * nao de um pedaco de codigo guardado: uma intencao enfileirada ontem continua
 * valendo depois de um deploy que mudou a assinatura da funcao que a originou.
 */
/** As operacoes que falam com a plataforma de rastreamento. */
async function naPlataforma(item: ItemDaFila, c: Record<string, unknown>): Promise<DesfechoDoItem> {
  const svc = await TraccarClientFactory.forTenant(Number(item.tenant_id))
  // Definitiva: a empresa perdeu a integracao entre o enfileiramento e agora.
  // Insistir nao a traz de volta, e quem religar a integracao vai refazer a
  // acao pela tela.
  if (!svc) return { ok: false, detalhe: 'plataforma nao configurada', definitiva: true }

  if (item.operacao === OPERACOES.DEVICE_ATRIBUTOS) {
    return desfechoDoHttp(await svc.safeUpdateDeviceAttrs(item.alvo, c))
  }

  const r = await svc.deleteDevice(item.alvo)
  // 404 e o estado desejado: alguem ja apagou. Insistir cinco vezes para
  // conseguir o que ja esta conseguido terminaria marcando `erro` numa
  // exclusao que deu certo.
  if (r.http_code === 404) return { ok: true }
  return desfechoDoHttp(r)
}

async function executar(item: ItemDaFila): Promise<DesfechoDoItem> {
  const c = carga(item)
  if (c.__ilegivel) return { ok: false, detalhe: 'carga ilegivel (JSON invalido)', definitiva: true }

  switch (item.operacao) {
    case OPERACOES.DEVICE_ATRIBUTOS:
    case OPERACOES.DEVICE_EXCLUIR:
      return naPlataforma(item, c)

    case OPERACOES.CADASTROS: {
      // A empresa pode ter desligado a sincronizacao automatica entre o
      // enfileiramento e agora. Ela SOBRESCREVE cadastro local com o que a
      // plataforma informa, e ligar isso e uma declaracao explicita ("a
      // plataforma e a fonte da verdade destes campos"). Um repique nao pode
      // reintroduzir pelas costas o que alguem acabou de desligar.
      if (!env.WORKER_SYNC_CADASTROS) {
        return { ok: false, detalhe: 'sincronizacao de cadastros foi desligada', definitiva: true }
      }
      const r = await sincronizarCadastrosDoTenant(Number(item.tenant_id))
      if (r.sem_integracao) return { ok: false, detalhe: 'plataforma nao configurada', definitiva: true }
      // Aqui o erro chega como texto (a funcao nao devolve HttpClientResult) e
      // nao da para separar timeout de credencial errada. Tratado como
      // repetivel: o custo de insistir a toa e uma consulta que falha de novo,
      // e o de desistir cedo e um dia inteiro de cadastro parado.
      return r.erro ? { ok: false, detalhe: r.erro } : { ok: true }
    }

    default:
      // Operacao que ninguem sabe executar. Definitiva de proposito: deixa-la
      // pendente criaria uma linha eterna que, por causa da dedupe, ainda
      // bloquearia toda intencao nova para o mesmo alvo.
      return { ok: false, detalhe: `operacao desconhecida: ${item.operacao}`, definitiva: true }
  }
}

/** Drena a fila de UMA empresa. */
export async function drenarFilaDoTenant(tenantId: number): Promise<ResultadoDaFilaDePlataforma> {
  const id = BigInt(tenantId)
  const resultado = vazio(tenantId)
  resultado.destravados = await destravarPresas(id)

  const itens = await reservarLote(id, LOTE)
  if (itens.length === 0) return resultado

  for (const item of itens) {
    let desfecho: DesfechoDoItem
    try {
      desfecho = await executar(item)
    } catch (e) {
      desfecho = { ok: false, detalhe: e instanceof Error ? e.message : String(e) }
    }
    await registrarDesfecho(item, desfecho, resultado)
  }
  return resultado
}

/**
 * Percorre as empresas que TEM item na fila.
 *
 * Consulta a fila, e nao a lista de empresas: quase sempre nao ha nada, e
 * varrer todo tenant a cada dois minutos para descobrir isso seria pagar uma
 * consulta por empresa para receber zero.
 */
export async function drenarFilaDeTodosOsTenants(): Promise<ResultadoDaFilaDePlataforma[]> {
  const agora = new Date()
  const comItem = await prisma.fila_de_sincronizacao.findMany({
    where: {
      OR: [
        { status: 'executando' },
        { status: 'pendente', proxima_tentativa: null },
        { status: 'pendente', proxima_tentativa: { lte: agora } },
      ],
    },
    select: { tenant_id: true },
    distinct: ['tenant_id'],
  })

  const resultados: ResultadoDaFilaDePlataforma[] = []
  for (const e of comItem) {
    // Sequencial: cada empresa fala com uma plataforma externa, e a fila so
    // existe porque essas plataformas ficam fora do ar. Disparar todas juntas
    // contra servidores ja saturados e o oposto do que este worker quer.
    const r = await drenarFilaDoTenant(Number(e.tenant_id))
    if (r.desistidos > 0) {
      logger.warn(
        { tenant_id: r.tenant_id, desistidos: r.desistidos },
        'fila de sincronizacao: itens dados por perdidos'
      )
    }
    resultados.push(r)
  }
  return resultados
}

/** Soma para o log e para a tela de status dos workers. */
export function somarFilaDePlataforma(rs: ResultadoDaFilaDePlataforma[]) {
  return {
    empresas: rs.length,
    concluidos: rs.reduce((a, r) => a + r.concluidos, 0),
    adiados: rs.reduce((a, r) => a + r.adiados, 0),
    desistidos: rs.reduce((a, r) => a + r.desistidos, 0),
    destravados: rs.reduce((a, r) => a + r.destravados, 0),
  }
}
