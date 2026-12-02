/**
 * O QUE O SISTEMA FEZ PARA FORA — um registro por ato, num lugar so.
 *
 * ─── O incidente que isto existe para nao repetir (01/09/2026) ────────
 * Entre 30/08 e 01/09 o RASTOR emitiu 32 cobrancas reais no Asaas e disparou
 * 24 e-mails para clientes de uma empresa de verdade, sobre um preco que um
 * script de simulacao tinha inventado. Ninguem percebeu por TRES DIAS, e quem
 * percebeu foi a propria empresa — que, sem reconhecer o proprio sistema,
 * avisou a base de que aquela cobranca era golpe.
 *
 * A pergunta "o que este sistema fez para fora ontem?" nao tinha onde ser
 * respondida. Nao por falta de dado, e sim porque o dado estava espalhado e
 * era volatil:
 *
 *   `trilha_de_auditoria`  so HTTP — worker nao faz requisicao, nao entra
 *   `job_runs`             se o job rodou, com o numero agregado
 *   `logger.info(...)`     morre no primeiro `docker compose down -v`
 *   `vigia`                so estado QUEBRADO; cobrar preco errado nao e
 *                          estado quebrado, e ato certo sobre dado errado
 *
 * ─── A regra desta tabela: aponta, nunca copia ────────────────────────
 * Guarda o TIPO do ato, para quem (por id), quanto em dinheiro, quem ordenou
 * e se deu certo. Nunca o conteudo. `resumo` diz o CANAL ("e-mail + whatsapp"),
 * jamais o endereco ou o texto.
 *
 * Isso nao e economia de espaco: e o que impede esta tabela de virar uma
 * segunda copia do cadastro, que sobreviveria ao titular que a LGPD mandou
 * eliminar — exatamente o motivo pelo qual a trilha de auditoria guarda nome
 * de campo e nunca valor.
 *
 * O custo, dito na cara: para ver o TEXTO do que saiu, vai-se a tabela do
 * modulo (`whatsapp_history`, `payments`, `dunning_executions`). O que so
 * existe aqui e a LINHA DO TEMPO cruzada.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { tryGet } from '../core/auth-context.js'

/**
 * O que um ato diz sobre si.
 *
 * `alcanca_o_cliente` e o eixo que decide o que doi: cobrar e mandar e-mail
 * chegam na pessoa e nao se desfazem com um UPDATE. Criar fatura, nao.
 */
export interface DefinicaoDeAto {
  /** Como quem le o resumo reconhece o ato. Vira texto de tela e de alerta. */
  rotulo: string
  /** Chega no cliente final? E o que separa o irreversivel do reversivel. */
  alcanca_o_cliente: boolean
  /** Move dinheiro? Decide se `valor` faz sentido. */
  dinheiro: boolean
}

/**
 * O catalogo FECHADO dos atos.
 *
 * Fechado de proposito: com texto livre, a contagem por tipo passaria a
 * depender de quem digitou, e "cobranca_emitida" conviveria com
 * "cobrancaEmitida" sem ninguem notar — o resumo diario diria dois numeros
 * menores no lugar de um certo.
 */
export const ATOS = {
  cobranca_emitida: {
    rotulo: 'cobranca emitida no gateway',
    alcanca_o_cliente: true,
    dinheiro: true,
  },
  cobranca_cancelada: {
    rotulo: 'cobranca cancelada no gateway',
    // Cancelar nao avisa o cliente; ele so nao consegue mais pagar aquele
    // link. Doi menos que emitir, e por isso nao conta como alcance.
    alcanca_o_cliente: false,
    dinheiro: true,
  },
  fatura_criada: {
    rotulo: 'fatura criada',
    // A fatura sozinha nao sai do sistema. Ela vira alcance quando a emissao
    // a pega — e foi essa a distancia de dois dias entre as 96 faturas de
    // 28/08 e as 32 cobrancas que chegaram aos clientes.
    alcanca_o_cliente: false,
    dinheiro: true,
  },
  mensagem_ao_cliente: {
    rotulo: 'mensagem entregue ao cliente',
    alcanca_o_cliente: true,
    dinheiro: false,
  },
  rastreamento_bloqueado: {
    rotulo: 'rastreamento suspenso',
    alcanca_o_cliente: true,
    dinheiro: false,
  },
  rastreamento_reativado: {
    rotulo: 'rastreamento reativado',
    alcanca_o_cliente: true,
    dinheiro: false,
  },
  contrato_enviado: {
    rotulo: 'contrato enviado para assinatura',
    alcanca_o_cliente: true,
    dinheiro: false,
  },
  placa_ativada_comercialmente: {
    rotulo: 'placa ativada comercialmente pelo gestor',
    // Nao alcanca o cliente sozinha (nao envia nada), mas e DINHEIRO: e o
    // marco da clausula 12.2 — a partir daqui a placa entra na proxima fatura.
    // Fica auditavel porque foi ela que faltou quando a DRIVE foi ativada por
    // SQL na mao e ninguem soube (28/09/2026).
    alcanca_o_cliente: false,
    dinheiro: true,
  },
} as const satisfies Record<string, DefinicaoDeAto>

export type TipoDeAto = keyof typeof ATOS

/** Os que chegam na pessoa. E a lista que o resumo diario destaca. */
export function atosQueAlcancamOCliente(): TipoDeAto[] {
  return (Object.keys(ATOS) as TipoDeAto[]).filter((a) => ATOS[a].alcanca_o_cliente)
}

export interface AtoParaRegistrar {
  tenantId: bigint | number
  ato: TipoDeAto
  /** A tabela do alvo e o id dentro dela. */
  entidade?: string | null
  registroId?: string | number | bigint | null
  /** Quem sofreu o ato. A pergunta mais cara e "o que fizemos com ESTE cliente". */
  clienteId?: bigint | number | null
  valor?: number | null
  ok: boolean
  /**
   * Frase curta. NUNCA conteudo, NUNCA destino.
   *
   * "e-mail + whatsapp" sim; "para joao@empresa.com" nao — isso poria e-mail
   * de cliente numa tabela que a eliminacao de titular nao alcanca.
   */
  resumo?: string | null
  /**
   * O nome do worker, para quando NAO houver pessoa na linha.
   *
   * Ver `quemOrdenou`: se houver sessao, ela ganha. Este campo e o fallback,
   * e nao a resposta.
   */
  porConta: string
}

/** Cabe em `atos_do_sistema.resumo` — VarChar(200). */
const MAX_RESUMO = 200

/**
 * Quem mandou fazer.
 *
 * ─── Por que sai do contexto, e nao de um parametro ───────────────────
 * `emitir()` e chamada dos DOIS lados: pela rodada diaria e pelo botao da
 * tela. Ela nao tem como saber qual foi — e essa era justamente a diferenca
 * invisivel no incidente: as 32 cobrancas sairam de um agendador, sem ninguem
 * ter pedido naquele dia.
 *
 * O contexto de autenticacao (`AsyncLocalStorage`, montado em
 * `middleware/auth.ts`) responde isso sem obrigar cada chamador a repassar o
 * usuario por cinco camadas. Sem sessao, e worker.
 *
 * O risco desta escolha, e por isso ha teste que passa pela ROTA de verdade:
 * se o contexto nao atravessasse, um clique humano seria gravado como worker
 * — atribuicao errada e SILENCIOSA, que e pior que campo vazio.
 */
function quemOrdenou(porConta: string): { ordenante: string; usuario_id: bigint | null } {
  const sessao = tryGet()
  if (sessao) {
    return { ordenante: 'usuario', usuario_id: BigInt(sessao.userId) }
  }
  return { ordenante: `worker:${porConta}`, usuario_id: null }
}

function paraTexto(v: string | number | bigint | null | undefined): string | null {
  if (v === null || v === undefined) return null
  return String(v).slice(0, 40)
}

/**
 * Grava um ato. NUNCA lanca.
 *
 * O ato JA ACONTECEU quando esta funcao roda: a cobranca esta no gateway, o
 * e-mail saiu, o rastreamento foi cortado. Deixar o registro derrubar a
 * operacao faria o sistema desfazer — ou pior, repetir — trabalho que deu
 * certo, so porque a anotacao nao coube. Mesma regra de `registrarExecucao` e
 * do gravador da trilha de auditoria.
 *
 * A falha vai para o log em `error`, e nao em `warn`: um ato externo que
 * aconteceu e nao ficou registrado e exatamente o buraco que esta tabela
 * existe para fechar.
 */
export async function registrarAto(a: AtoParaRegistrar): Promise<void> {
  try {
    const { ordenante, usuario_id } = quemOrdenou(a.porConta)
    await prisma.atos_do_sistema.create({
      data: {
        tenant_id: BigInt(a.tenantId),
        ato: a.ato,
        entidade: a.entidade ?? null,
        registro_id: paraTexto(a.registroId),
        cliente_id:
          a.clienteId === null || a.clienteId === undefined ? null : BigInt(a.clienteId),
        valor: a.valor ?? null,
        ordenante,
        usuario_id,
        ok: a.ok,
        resumo: a.resumo ? a.resumo.slice(0, MAX_RESUMO) : null,
        criado_em: new Date(),
      },
    })
  } catch (e) {
    logger.error(
      { evento: 'ato_nao_registrado', ato: a.ato, tenant_id: Number(a.tenantId), err: e },
      'ato externo aconteceu e NAO ficou registrado'
    )
  }
}
