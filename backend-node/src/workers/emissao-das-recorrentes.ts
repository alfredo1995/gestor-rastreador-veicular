/**
 * A cobranca das faturas recorrentes — o elo que faltava entre faturar e cobrar.
 *
 * ─── O defeito que isto corrige ───────────────────────────────────────
 *
 * Em 28/08/2026 o faturamento foi ligado e emitiu 96 faturas. Medido logo
 * depois: **1 com cobranca no gateway**, e era a que eu tinha emitido a mao.
 *
 * A causa sao dois caminhos que deveriam terminar igual e nao terminam:
 *
 *   fatura criada pela TELA    -> `invoices.service` chama `tryAsaasCharge`
 *   fatura criada pelo WORKER  -> `prisma.invoices.create` e ponto final
 *
 * O worker grava direto no banco e nunca passa pelo caminho que emite. O
 * resultado nao aparece como erro em lugar nenhum: a fatura existe, a tela
 * mostra, o total bate — e o cliente nao tem como pagar.
 *
 * E a regua torna isso visivel do pior jeito: ela manda "pague por aqui:
 * {link}", e o portal responde "esta cobranca ainda nao tem PIX ou boleto
 * emitido, fale com a empresa". O portal esta certo; quem mente e a promessa.
 *
 * ─── Por que pela PORTA, e nao pelo caminho legado ────────────────────
 *
 * `invoices.service` usa `asaas-gateway.ts`, que emite boleto e **nao busca o
 * PIX**. A porta (`modules/cobrancas`) usa o adaptador novo, que consulta o
 * copia-e-cola e o QR Code depois de criar a cobranca — sao dois endpoints a
 * mais que o `POST /payments` nao devolve.
 *
 * Como o dono pediu PIX, o caminho tem de ser a porta. E `indefinido` em vez de
 * `pix` puro: a pagina do Asaas passa a oferecer PIX **e** boleto, e o
 * adaptador consulta o PIX mesmo assim (ver `buscarPix`). Fechar em `pix`
 * tiraria o boleto de quem prefere boleto.
 *
 * ─── NASCE DESLIGADO, e a razao e dinheiro ───────────────────────────
 *
 * Emitir cobranca CUSTA por documento, e a primeira execucao alcancaria as 96
 * faturas ja abertas de uma vez. E a mesma regra que manteve
 * `faturas-recorrentes` desligado ate o dono decidir: worker que AGE e cujo
 * primeiro disparo alcanca todo o passivo nao se liga sozinho.
 *
 * Ligar e `FATURAS_EMITEM_COBRANCA=true` no `.env` e recriar a api.
 */

import { prisma } from '../config/database.js'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'
import { emitir, gatewayDoTenant } from '../modules/cobrancas/cobrancas.service.js'
import { ehBloqueioDeTaxa, esperar, pausaParaChamadas } from '../services/billing/ritmo-do-asaas.js'
import { motivoQueOGatewayRecusa } from '../core/documento.js'

export interface ResultadoDaEmissao {
  tenant_id: number
  /** Faturas que ganharam cobranca agora. */
  emitidas: number
  /** Ja tinham cobranca — nao sao reemitidas. */
  ja_tinham: number
  /** Tentadas e recusadas pelo gateway, com o motivo agrupado. */
  falhas: Record<string, number>
  /**
   * Nem tentadas: o gateway recusaria por causa do CADASTRO, e nenhuma
   * retentativa conserta isso. Agrupadas pelo motivo, como `falhas`.
   *
   * Separado de `falhas` de proposito. As duas sao "nao saiu", e a acao e
   * oposta: falha se resolve ESPERANDO (a proxima rodada tenta de novo),
   * impedimento se resolve CORRIGINDO — e sem alguem corrigir, ela nao sai
   * nunca. Somar as duas devolveria o silencio que este campo existe para
   * acabar.
   */
  impedidas: Record<string, number>
  /**
   * A rodada parou no meio porque o gateway recusou por limite de taxa.
   *
   * Sai no resultado, e nao so no log, porque muda o significado dos numeros:
   * `emitidas: 6` com este campo ligado quer dizer "6 de muitas, o resto sai
   * amanha", e sem ele quer dizer "so havia 6". Quem le o relatorio precisa
   * distinguir as duas coisas.
   */
  interrompida_por_limite?: boolean
}

/**
 * Quantas emitir por rodada.
 *
 * Cada emissao sao tres idas ao gateway (criar, buscar PIX, buscar boleto), e
 * o Asaas limita requisicoes por minuto. Com teto, uma empresa com 400 faturas
 * atrasadas nao derruba a rodada das outras — o resto sai na proxima. Sem teto,
 * a primeira empresa da fila consumiria a cota de todas.
 */
const MAXIMO_POR_RODADA = 50

/**
 * Pausa entre uma cobranca e a seguinte.
 *
 * ─── O defeito que isto corrige, medido em 30/08/2026 ────────────────
 *
 * O laco abaixo ja era sequencial de proposito, com o comentario "o gateway
 * limita requisicoes por minuto". **Sequencial nao bastava.** Cada emissao sao
 * ate quatro idas ao Asaas (garantir pagador, criar cobranca, buscar PIX,
 * buscar linha digitavel), e sem pausa elas saem tao rapido quanto a rede
 * permite.
 *
 * Emitindo em producao, a nona cobranca levou **HTTP 403 do CloudFront** — o
 * WAF do Asaas, e nao a API: `Request blocked`. As 82 restantes falharam
 * todas. O bloqueio se soltou sozinho em menos de um minuto, o que confirma
 * que era limite de taxa e nao credencial.
 *
 * O detalhe que engana: o erro NAO se parece com excesso. Vem em HTML, sem o
 * corpo `{errors:[...]}` que o Asaas usa, e quem le "403" pensa em permissao —
 * vai conferir a chave, que esta certa.
 *
 * ─── De onde sai o numero, e como conferir ───────────────────────────
 *
 * NAO e chute. O Asaas publica o limite no cabecalho de toda resposta:
 *
 *     ratelimit-limit: 10
 *     ratelimit-remaining: 9
 *     ratelimit-reset: 9
 *
 * Dez requisicoes a cada ~9 segundos, ou seja ~1 por segundo. Como cada
 * emissao sao ate QUATRO chamadas, uma cobranca a cada 5s fica em ~0,8 req/s
 * — abaixo do teto com folga.
 *
 * A primeira tentativa usou 1,5s, e foi bloqueada de novo: 4 chamadas em 1,5s
 * sao 2,7 req/s, quase o triplo do permitido. O erro foi meu, e a licao e que
 * o limite estava publicado o tempo todo — bastava ler o cabecalho em vez de
 * procurar o valor por tentativa e erro.
 *
 * Para reconferir num dia futuro: qualquer `GET /finance/balance` devolve
 * esses tres cabecalhos.
 *
 * ─── Por que a pausa e CALCULADA, e nao escolhida ────────────────────
 *
 * Duas tentativas com numero escolhido a dedo foram bloqueadas: 1,5s e depois
 * 5s. A segunda falhou porque eu contei 4 chamadas por emissao, e sao ate
 * CINCO — procurar o pagador, cria-lo quando nao existe, criar a cobranca,
 * buscar o PIX e buscar a linha digitavel. Cinco em 5s da 1,0 req/s contra um
 * teto de 1,11: margem de 10%, que qualquer variacao de rede estoura.
 *
 * Agora o intervalo SAI da conta, com folga declarada. Mudar quantas chamadas
 * uma emissao faz muda a pausa junto, em vez de deixar um numero antigo
 * mentindo — que foi exatamente o que aconteceu.
 */

/** Idas ao gateway por cobranca emitida. Ver `cobrancas.service.emitir`. */
const CHAMADAS_POR_EMISSAO = 5

// O limite e da CONTA no gateway, e nao deste worker: a conferencia diaria
// fala com o mesmo Asaas, pelo mesmo IP. A conta mora em `ritmo-do-asaas.ts`
// para os dois nao envelhecerem separados — ver o cabecalho de la.
export const PAUSA_ENTRE_COBRANCAS_MS = pausaParaChamadas(CHAMADAS_POR_EMISSAO)

/**
 * Tira da rodada as faturas que o gateway recusaria pelo CADASTRO do cliente.
 *
 * ─── O defeito, medido em producao em 31/08/2026 ──────────────────────
 *
 * Oito das 68 faturas sem cobranca tinham cliente com documento que o Asaas
 * recusa — seis com o campo vazio, duas com o digito verificador errado. A
 * recusa dele e PERMANENTE: nenhuma retentativa conserta um CPF que nao fecha.
 *
 * E a fila e ordenada por vencimento. As posicoes **1, 2, 3, 4 e 6** eram
 * justamente essas — ou seja, **toda rodada diaria COMECAVA gastando
 * requisicoes em faturas que nao podiam sair**, contra um gateway que corta por
 * volume (`ehBloqueioDeTaxa`). Conforme as boas iam sendo emitidas e deixando a
 * fila, a fatia desperdicada crescia; no fim restariam as oito e a rodada seria
 * 100% perdida, todo dia, para sempre.
 *
 * Nada acusava: cada tentativa virava uma linha em `falhas`, agrupada com as
 * recusas temporarias, e a fatura continuava na fila para amanha.
 *
 * ─── A guarda contra o falso positivo ─────────────────────────────────
 *
 * Cliente que JA TEM `provider_customer_id` nao e barrado, mesmo com documento
 * ruim. `garantirPagador` devolve o id gravado e nao cria pagador nenhum — o
 * documento nem chega ao gateway. Barrar ali impediria a cobranca de um cliente
 * que o gateway aceita, que e o oposto do trabalho desta funcao.
 */
async function separarAsQueNaoPodemSair(
  tenantId: number,
  pendentes: Array<{ id: bigint; client_id: bigint | null }>,
  r: ResultadoDaEmissao
): Promise<Array<{ id: bigint }>> {
  const ids = pendentes.map((f) => f.client_id).filter((x): x is bigint => x !== null)
  if (!ids.length) return pendentes

  const clientes = await prisma.clients.findMany({
    where: { id: { in: ids }, tenant_id: BigInt(tenantId) },
    select: { id: true, cpf_cnpj: true, provider_customer_id: true },
  })
  const porId = new Map(clientes.map((c) => [c.id.toString(), c]))

  const podem: Array<{ id: bigint }> = []
  const barradas: Array<{ fatura: string; motivo: string }> = []

  for (const f of pendentes) {
    const c = f.client_id ? porId.get(f.client_id.toString()) : undefined
    // Pagador ja existe no gateway: o documento nao sera reenviado.
    const motivo = c && !c.provider_customer_id ? motivoQueOGatewayRecusa(c.cpf_cnpj) : null
    if (!motivo) {
      podem.push(f)
      continue
    }
    r.impedidas[motivo] = (r.impedidas[motivo] ?? 0) + 1
    barradas.push({ fatura: f.id.toString(), motivo })
  }

  if (barradas.length) {
    // Os IDS saem no log, e nao so a contagem: "3 impedidas" manda alguem
    // procurar quais, e e justamente a lista que resolve o problema.
    logger.warn(
      { evento: 'emissao_impedida_pelo_cadastro', tenant_id: tenantId, faturas: barradas },
      'faturas fora da rodada: o gateway recusaria pelo cadastro do cliente, e retentativa nao resolve'
    )
  }
  return podem
}

/**
 * Anota a falha e decide se a rodada continua.
 *
 * ─── Por que o bloqueio de taxa ENCERRA ──────────────────────────────
 *
 * Em 30/08/2026, ao ser bloqueado na nona cobranca, o laco continuou e tentou
 * as outras 82 — todas recusadas. Nao so a fila foi queimada: cada tentativa a
 * mais e uma batida no WAF de um terceiro, e o bloqueio se mostrou CUMULATIVO
 * (a segunda rajada foi barrada mais cedo que a primeira).
 *
 * Continuar depois de um 403 e acelerar exatamente quando era preciso
 * desacelerar. Sair deixa o resto para a proxima rodada, que e o comportamento
 * que o teto por rodada ja pressupoe.
 */
function registrarFalha(
  r: ResultadoDaEmissao,
  tenantId: number,
  e: unknown
): 'siga' | 'pare' {
  const motivo = e instanceof Error ? e.message : String(e)
  r.falhas[motivo] = (r.falhas[motivo] ?? 0) + 1

  if (!ehBloqueioDeTaxa(motivo)) return 'siga'

  r.interrompida_por_limite = true
  logger.warn(
    { evento: 'emissao_interrompida', tenant_id: tenantId, emitidas: r.emitidas, motivo },
    'gateway recusou por limite de requisicoes: rodada encerrada, o resto sai na proxima'
  )
  return 'pare'
}


/**
 * Emite a cobranca das faturas que ainda nao tem.
 *
 * So faturas PENDENTES e com cliente: fatura paga nao precisa de boleto, e sem
 * cliente nao ha pagador a cadastrar no gateway.
 *
 * Nao lanca: a falha de uma fatura nao pode impedir as outras, e o motivo e
 * agrupado em vez de somem no log — "12 falharam" sem o porque manda alguem
 * abrir 12 registros para descobrir que e o mesmo motivo.
 */
export async function emitirCobrancasPendentes(
  tenantId: number,
  // A pausa entra por parametro SO para o teste poder medir o mecanismo sem
  // levar 5s por cobranca. Producao nunca informa, e usa o valor real — que
  // tem afirmacao propria em `emissao-das-recorrentes.pausa.test.ts`.
  pausaMs: number = PAUSA_ENTRE_COBRANCAS_MS
): Promise<ResultadoDaEmissao> {
  const r: ResultadoDaEmissao = { tenant_id: tenantId, emitidas: 0, ja_tinham: 0, falhas: {}, impedidas: {} }

  // Sem gateway configurado nao ha o que tentar, e tentar produziria uma falha
  // por fatura dizendo a mesma coisa.
  const gateway = await gatewayDoTenant(BigInt(tenantId))
  if (!gateway) {
    logger.info({ tenant_id: tenantId }, 'sem gateway de cobranca: nada a emitir')
    return r
  }

  const pendentes = await prisma.invoices.findMany({
    where: {
      tenant_id: BigInt(tenantId),
      status: 'pendente',
      client_id: { not: null },
      OR: [{ provider_id: null }, { provider_id: '' }],
    },
    select: { id: true, client_id: true },
    orderBy: { vencimento: 'asc' },
    take: MAXIMO_POR_RODADA,
  })

  const aTentar = await separarAsQueNaoPodemSair(tenantId, pendentes, r)

  let primeira = true
  for (const f of aTentar) {
    try {
      // Sequencial E com pausa. Sequencial sozinho nao evitou o bloqueio do
      // WAF do Asaas em 30/08/2026 — ver `PAUSA_ENTRE_COBRANCAS_MS`.
      // A pausa vem ANTES da segunda em diante: emitir UMA cobranca (o caso do
      // clique na tela) nao deve esperar 1,5s por nada.
      if (!primeira) {
        await esperar(pausaMs)
      }
      primeira = false
      await emitir(BigInt(tenantId), f.id, { meio: 'indefinido' })
      r.emitidas++
    } catch (e) {
      if (registrarFalha(r, tenantId, e) === 'pare') break
    }
  }

  if (r.emitidas || Object.keys(r.falhas).length || Object.keys(r.impedidas).length) {
    logger.info({ evento: 'cobrancas_emitidas', ...r }, 'emissao das faturas recorrentes')
  }
  return r
}

/** Todas as empresas com gateway; sem ele a rodada nao tem o que fazer. */
export async function emitirCobrancasDeTodosOsTenants(): Promise<ResultadoDaEmissao[]> {
  if (!env.FATURAS_EMITEM_COBRANCA) return []

  const empresas = await prisma.tenants.findMany({
    where: { status: 'ativo' },
    select: { id: true },
  })

  const saidas: ResultadoDaEmissao[] = []
  for (const t of empresas) {
    saidas.push(await emitirCobrancasPendentes(Number(t.id)))
  }
  return saidas
}

export function somarEmissoes(
  rs: ResultadoDaEmissao[]
): { empresas: number; emitidas: number; falhas: number; impedidas: number } {
  const somar = (pegar: (r: ResultadoDaEmissao) => Record<string, number>) =>
    rs.reduce((a, r) => a + Object.values(pegar(r)).reduce((x, y) => x + y, 0), 0)

  return {
    empresas: rs.length,
    emitidas: rs.reduce((a, r) => a + r.emitidas, 0),
    falhas: somar((r) => r.falhas),
    // Sai no resumo da rodada em coluna PROPRIA: somada a `falhas`, a
    // diferenca que decide a acao — esperar ou corrigir — sumiria.
    impedidas: somar((r) => r.impedidas),
  }
}
