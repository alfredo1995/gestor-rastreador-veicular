/**
 * Confere no gateway o status das cobrancas em aberto.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * O webhook e o caminho rapido, e ele SE PERDE: a entrega falha, o endpoint
 * estava fora do ar durante um deploy, o token foi trocado e ninguem avisou o
 * gateway, a empresa esqueceu de cadastrar a URL. Em qualquer desses casos o
 * cliente pagou e a fatura continua "pendente" — e a regua de cobranca segue
 * perseguindo quem ja pagou, que e a pior reclamacao que uma empresa recebe.
 *
 * Este worker e a rede de seguranca. Ele nao substitui o webhook: roda uma vez
 * por dia, enquanto o webhook chega em segundos.
 *
 * ─── A baixa e a MESMA do webhook ─────────────────────────────────────
 *
 * Ate 17/09/2026 este worker so trocava o STATUS, com a justificativa de que
 * gravar `payments` aqui faria o mesmo dinheiro entrar duas vezes quando o
 * webhook chegasse atrasado. O resultado era o oposto do pretendido: a fatura
 * virava paga sem pagamento registrado, sem reativar o cliente suspenso e com
 * a data de HOJE — e o webhook atrasado encontrava a fatura ja paga e nao
 * gravava nada. Justo o caso de webhook perdido, que e a razao deste worker,
 * ficava sem registro do dinheiro.
 *
 * A duplicata nao acontece: a chave unica `(provider, provider_id)` barra a
 * segunda linha e a violacao e tratada como reentrega. Por isso a baixa agora
 * e `aplicarEstadoDoGateway`, a mesma do webhook e do botao "Conferir".
 *
 * O status do gateway e TRADUZIDO antes de comparar: `atrasado` na cobranca e
 * `pendente` na fatura (ver `services/billing/status-da-fatura.ts`). Copiado
 * cru, toda fatura vencida sumia da tela de Faturas as 07:00.
 *
 * ─── E o COMO PAGAR que nasceu faltando ───────────────────────────────
 *
 * Emitir sao TRES idas ao gateway: criar a cobranca, buscar o PIX e buscar a
 * linha digitavel. As duas ultimas sao tolerantes a falha de proposito —
 * derrubar a emissao porque o QR Code nao veio trocaria cobranca incompleta
 * por cobranca nenhuma. O preco disso e que a fatura pode nascer sem PIX e sem
 * linha, e **nada jamais a preencheria**: o cliente abre o portal e nao acha
 * como pagar, para sempre.
 *
 * Nao e hipotese. Em 30/08/2026 aconteceu duas vezes, por dois motivos
 * diferentes: a chave PIX da conta foi criada as 13:05 e tres cobrancas ja
 * emitidas ficaram do lado errado desse minuto; e o WAF do Asaas bloqueou a
 * rajada, deixando a fatura 96 com cobranca criada e nenhum dos dois campos.
 * `sincronizar` passou a preencher (ver `cobrancas.service`), mas ele e um
 * botao — depende de alguem SUSPEITAR de uma fatura especifica, e o sintoma
 * disto e silencio.
 *
 * Este worker ja consulta a cobranca todo dia e ja recebe os dois campos na
 * resposta. Preenche-los aqui e o unico caminho que se conserta sozinho.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { gatewayDaEmpresa } from '../services/billing/registro.js'
import { camposDoMeioDePagamento } from '../modules/cobrancas/cobrancas.service.js'
import { aplicarEstadoDoGateway } from '../modules/cobrancas/baixa-pelo-gateway.js'
import { statusDaFatura } from '../services/billing/status-da-fatura.js'
import { ehBloqueioDeTaxa, esperar, pausaParaChamadas } from '../services/billing/ritmo-do-asaas.js'
import type { CobrancaNoGateway, GatewayDeCobranca } from '../services/billing/porta.js'

/**
 * Status que ainda podem mudar.
 *
 * `pago` e `cancelado` sao finais: reconsultar uma fatura paga gastaria
 * chamada de API todo dia, para sempre, sem chance de mudar nada.
 *
 * `atrasado` continua na lista mesmo sem ser mais gravado: faturas gravadas
 * assim antes de 17/09/2026 precisam ser conferidas para voltar a `pendente`.
 */
const STATUS_EM_ABERTO = ['pendente', 'atrasado']

/**
 * Teto de faturas por empresa numa rodada.
 *
 * Sem teto, uma empresa com dez mil faturas em aberto faria dez mil chamadas
 * ao gateway numa rodada — e o gateway limitaria a taxa, derrubando a
 * conferencia das OUTRAS empresas junto. As mais antigas entram primeiro:
 * sao as que a regua ja esta perseguindo.
 */
const TETO_POR_EMPRESA = 200

/**
 * Idas ao gateway por fatura, conforme o que ela precisa.
 *
 * Consultar a cobranca traz o status numa chamada; o copia-e-cola do PIX e a
 * linha digitavel sao dois endpoints a mais (ver `montarCobranca` no adaptador
 * do Asaas). **A fatura que ja tem os dois nao precisa deles**, e essa e a
 * imensa maioria — pedir mesmo assim gastaria o triplo da cota para receber o
 * que ja esta no banco.
 */
const CHAMADAS_SO_STATUS = 1
const CHAMADAS_COM_COMO_PAGAR = 3

/**
 * Pausa por CHAMADA ao gateway.
 *
 * O laco ja era sequencial de proposito, e o comentario dele dizia "o gateway
 * limita requisicoes por minuto". **Sequencial nao basta** — foi o que a
 * emissao descobriu em 30/08, levando HTTP 403 do CloudFront na nona cobranca
 * e derrubando as 82 seguintes.
 *
 * Aqui nunca tinha aparecido porque a conferencia nunca rodou com volume: ate
 * 30/08 havia UMA cobranca no gateway.
 *
 * ─── E a pausa sozinha NAO resolve ───────────────────────────────────
 *
 * Medido no mesmo dia: com 5,4s entre faturas (0,555 req/s, metade do teto
 * publicado), a rodada ainda foi bloqueada na 11a fatura, apos ~30 chamadas em
 * ~54s. O bloqueio e do CloudFront e conta VOLUME numa janela — nao a taxa que
 * a API publica. Por isso a pausa vem acompanhada das outras duas medidas:
 * gastar uma chamada em vez de tres onde da, e encerrar a rodada no primeiro
 * bloqueio em vez de bater no muro nas restantes.
 *
 * Por CHAMADA, e nao por fatura, porque agora as voltas custam diferente.
 */
export const PAUSA_POR_CHAMADA_MS = pausaParaChamadas(1)

export interface ResultadoDaConferencia {
  tenant_id: number
  conferidas: number
  mudaram: number
  /**
   * Faturas que estavam sem PIX ou sem linha digitavel e ganharam agora.
   *
   * Conta separado de `mudaram` porque sao coisas diferentes: `mudaram` e
   * dinheiro que se moveu sem o webhook avisar, e `completadas` e cobranca
   * que existia sem o cliente ter como pagar. Somar as duas esconderia a
   * segunda dentro da primeira.
   */
  completadas: number
  erros: number
  /**
   * A rodada parou no meio porque o gateway bloqueou por excesso.
   *
   * Sai no resultado, e nao so no log, pelo mesmo motivo da emissao: muda o
   * significado dos numeros. `conferidas: 10` com este campo ligado quer dizer
   * "10 de 92, o resto amanha"; sem ele, quer dizer "so havia 10".
   */
  interrompida_por_limite?: boolean
}

export async function conferirCobrancasDoTenant(
  tenantId: bigint,
  /**
   * Parametro, e nao constante lida aqui dentro, pelo mesmo motivo da emissao:
   * teste que espera segundos por fatura vira teste que ninguem roda. O padrao
   * e o que vale em producao.
   */
  pausaMs: number = PAUSA_POR_CHAMADA_MS
): Promise<ResultadoDaConferencia> {
  const base: ResultadoDaConferencia = {
    tenant_id: Number(tenantId), conferidas: 0, mudaram: 0, completadas: 0, erros: 0,
  }

  const tenant = await prisma.tenants.findUnique({
    where: { id: tenantId },
    select: { integ_billing_tipo: true },
  })
  const r = await gatewayDaEmpresa(tenantId, tenant?.integ_billing_tipo ?? null)

  // Empresa sem gateway nao tem o que conferir. Nao e erro, e ausencia — e
  // registrar como erro encheria o log de ruido todo dia.
  if (!r.gateway || !r.registro?.capacidades.consulta) return base

  const faturas = await prisma.invoices.findMany({
    where: {
      tenant_id: tenantId,
      status: { in: STATUS_EM_ABERTO },
      provider_id: { not: null },
    },
    orderBy: { vencimento: 'asc' },
    take: TETO_POR_EMPRESA,
    select: {
      id: true, provider_id: true, status: true, valor: true, provider: true, client_id: true,
      // O que a fatura JA tem de "como pagar". Sem isto nao da para saber se
      // ha algo faltando, e a alternativa seria reescrever os seis campos
      // todo dia em toda fatura em aberto.
      qr_code: true, linha_digitavel: true, link_boleto: true,
    },
  })

  for (const [i, fatura] of faturas.entries()) {
    // Sequencial de proposito: cada volta e uma ou tres chamadas HTTP ao
    // gateway. Em paralelo, duzentas de uma vez batem no limite dele — e a
    // punicao e bloqueio temporario da conta inteira, nao da chamada.
    const passo = await conferirUma(tenantId, r.gateway, fatura)
    somar(base, passo)

    if (passo.bloqueado) {
      base.interrompida_por_limite = true
      logger.warn(
        { evento: 'conferencia_interrompida', tenant_id: Number(tenantId), conferidas: base.conferidas },
        'gateway bloqueou por excesso: rodada encerrada, o resto sai na proxima'
      )
      break
    }

    // A pausa e proporcional ao que a volta CUSTOU: fatura que ja tem PIX e
    // linha gasta uma requisicao, e esperar por tres seria pagar um preco que
    // nao foi cobrado. Nunca depois da ultima — ali so somaria tempo a rodada.
    if (i < faturas.length - 1) await esperar(pausaMs * passo.chamadas)
  }

  return base
}

/**
 * O que uma fatura conferida acrescenta ao placar da rodada.
 *
 * `completou` soma junto com o status, e nao no lugar dele: uma fatura pode ter
 * mudado de status E estar sem meio de pagamento na mesma volta.
 */
function somar(base: ResultadoDaConferencia, passo: PassoDaConferencia): void {
  base.conferidas++
  if (passo.status === 'mudou') base.mudaram++
  if (passo.status === 'erro') base.erros++
  if (passo.completou) base.completadas++
}

interface FaturaConferida {
  id: bigint
  provider_id: string | null
  status: string
  valor: unknown
  client_id: bigint | null
  /** Gateway que emitiu a cobranca — o pagamento e registrado em nome dele. */
  provider: string | null
  qr_code: string | null
  linha_digitavel: string | null
  link_boleto: string | null
}

/**
 * O gateway trouxe algo de "como pagar" que a fatura ainda nao tem?
 *
 * So o que FALTA conta. Um `update` incondicional gravaria os mesmos valores
 * todo dia em toda fatura em aberto — carimbando `updated_at` sem nada ter
 * mudado, o que faz a coluna deixar de responder "quando esta fatura mexeu
 * pela ultima vez", que e a pergunta que se faz dela numa reclamacao.
 */
function faltaAlgumMeio(fatura: FaturaConferida, c: CobrancaNoGateway): boolean {
  return (
    (!fatura.qr_code && !!c.pix?.copiaECola) ||
    (!fatura.linha_digitavel && !!c.linhaDigitavel) ||
    (!fatura.link_boleto && !!c.linkBoleto)
  )
}

/**
 * A fatura ja sabe como ser paga?
 *
 * PIX e linha digitavel, e nao o link do boleto: o link vem na resposta da
 * propria cobranca, sem chamada extra. Sao estes dois que custam uma
 * requisicao cada, e so eles decidem se vale gasta-las.
 */
function jaSabeComoPagar(fatura: FaturaConferida): boolean {
  return !!fatura.qr_code && !!fatura.linha_digitavel
}

interface PassoDaConferencia {
  status: 'igual' | 'mudou' | 'erro'
  completou: boolean
  /** Quantas requisicoes esta volta custou — a pausa seguinte sai daqui. */
  chamadas: number
  /** O gateway bloqueou por excesso: insistir so alimenta o bloqueio. */
  bloqueado: boolean
}

async function conferirUma(
  tenantId: bigint,
  gateway: GatewayDeCobranca,
  fatura: FaturaConferida
): Promise<PassoDaConferencia> {
  if (!fatura.provider_id) {
    return { status: 'igual', completou: false, chamadas: 0, bloqueado: false }
  }

  // Pede o "como pagar" so quando falta. No caso comum — a fatura ja tem os
  // dois — isto e UMA requisicao em vez de tres, e e o que decide se a rodada
  // alcanca 92 faturas ou para na decima.
  const comoPagar = !jaSabeComoPagar(fatura)
  const r = await gateway.consultarCobranca(fatura.provider_id, { comoPagar })
  const chamadas = comoPagar ? CHAMADAS_COM_COMO_PAGAR : CHAMADAS_SO_STATUS

  if (!r.ok) {
    // A falha da consulta e UMA chamada, tenha ou nao pedido o resto: as
    // seguintes nem chegaram a sair.
    return {
      status: 'erro', completou: false, chamadas: CHAMADAS_SO_STATUS,
      bloqueado: ehBloqueioDeTaxa(String(r.erro ?? '')),
    }
  }

  // Compara o que a FATURA guardaria, e nao o status cru da cobranca: sem a
  // traducao, `atrasado` (gateway) diferente de `pendente` (fatura) contaria
  // como mudanca todo dia, em toda fatura vencida.
  const mudouStatus = statusDaFatura(r.dados.status) !== fatura.status
  const completar = faltaAlgumMeio(fatura, r.dados)

  // Nada a fazer: nem o status mudou, nem falta meio de pagamento. Sair aqui e
  // o caso comum — 200 faturas em aberto nao viram 200 escritas por dia.
  if (!mudouStatus && !completar) {
    return { status: 'igual', completou: false, chamadas, bloqueado: false }
  }

  // UMA escrita, mesmo quando as duas coisas mudaram: duas deixariam a fatura,
  // por um instante, paga e sem como pagar. O meio de pagamento vai como
  // `extras` da baixa, que grava tudo junto.
  await aplicarEstadoDoGateway(
    tenantId,
    fatura,
    fatura.provider ?? gateway.chave,
    {
      chargeId: fatura.provider_id,
      status: r.dados.status,
      valorPago: r.dados.status === 'pago' ? r.dados.valor : null,
      // A data que o GATEWAY informou. Ate 17/09/2026 era `new Date()`: um
      // pagamento de dia 30 recuperado no dia 1 entrava como receita do mes
      // seguinte.
      pagoEm: r.dados.pagoEm,
    },
    completar ? camposDoMeioDePagamento(r.dados) : {}
  )

  registrarNoLog(fatura, r.dados, { mudouStatus, completar })
  return {
    status: mudouStatus ? 'mudou' : 'igual',
    completou: completar, chamadas, bloqueado: false,
  }
}

/**
 * O que aconteceu, dito no log.
 *
 * Separado do ato porque sao dois eventos DIFERENTES e uma fatura pode
 * disparar os dois na mesma volta — status que mudou sem o webhook avisar, e
 * cobranca que existia sem o cliente ter como pagar. Juntar num evento so
 * faria a contagem de webhooks perdidos incluir quem nunca perdeu webhook
 * nenhum, e e por essa contagem que se decide investigar o gateway.
 *
 * Os dois sao `warn`, e nao `info`: nenhum dos dois e rotina. Um por semana e
 * normal; dez por dia e defeito do lado do gateway.
 */
function registrarNoLog(
  fatura: FaturaConferida,
  dados: CobrancaNoGateway,
  o: { mudouStatus: boolean; completar: boolean }
): void {
  if (o.completar) {
    logger.warn(
      {
        evento: 'cobranca_sem_meio_completada', invoice_id: Number(fatura.id),
        charge_id: fatura.provider_id,
        ganhou_pix: !fatura.qr_code && !!dados.pix?.copiaECola,
        ganhou_linha: !fatura.linha_digitavel && !!dados.linhaDigitavel,
      },
      'cobranca estava sem PIX ou sem linha digitavel — preenchida pela conferencia'
    )
  }

  if (o.mudouStatus) {
    logger.warn(
      {
        evento: 'cobranca_divergente', invoice_id: Number(fatura.id),
        charge_id: fatura.provider_id, de: fatura.status, para: statusDaFatura(dados.status),
      },
      'status corrigido por conferencia — o webhook nao trouxe esta mudanca'
    )
  }
}

/**
 * Confere as cobrancas de todas as empresas que tem gateway escolhido.
 *
 * So elas: percorrer quem nunca configurou gateway seria varredura sem
 * resposta possivel.
 */
export async function conferirCobrancasDeTodosOsTenants(): Promise<ResultadoDaConferencia[]> {
  const empresas = await prisma.tenants.findMany({
    where: { status: 'ativo', integ_billing_tipo: { not: null } },
    select: { id: true },
  })

  const resultados: ResultadoDaConferencia[] = []
  for (const e of empresas) {
    try {
      resultados.push(await conferirCobrancasDoTenant(e.id))
    } catch (erro) {
      // Uma empresa com credencial vencida nao pode impedir a conferencia das
      // outras — que e exatamente o que um `Promise.all` faria.
      logger.error(
        { evento: 'conferencia_falhou', tenant_id: Number(e.id), erro: (erro as Error).message },
        'conferencia de cobrancas falhou para esta empresa'
      )
      resultados.push({ tenant_id: Number(e.id), conferidas: 0, mudaram: 0, completadas: 0, erros: 1 })
    }
  }
  return resultados
}

/** Resumo para o registro de execucoes do agendador. */
export function somarConferencia(rs: ResultadoDaConferencia[]) {
  return {
    empresas: rs.length,
    conferidas: rs.reduce((a, r) => a + r.conferidas, 0),
    mudaram: rs.reduce((a, r) => a + r.mudaram, 0),
    completadas: rs.reduce((a, r) => a + r.completadas, 0),
    erros: rs.reduce((a, r) => a + r.erros, 0),
    // Quantas empresas ficaram pela metade. Sem isto, o registro de execucoes
    // mostraria "conferidas: 10" como rodada completa, e a diferenca entre
    // "so havia 10" e "10 de 92" e justamente o que faz alguem investigar.
    interrompidas: rs.filter((r) => r.interrompida_por_limite).length,
  }
}
