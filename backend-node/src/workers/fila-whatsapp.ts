/**
 * Worker da fila de WhatsApp.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 * `whatsapp_queue` e o ponto de chegada de tudo que o sistema quer dizer ao
 * cliente sem que alguem esteja na tela: a regua de cobranca, o convite de NPS
 * depois da OS, a confirmacao D-1 da agenda, o aviso de pagamento recebido.
 * Todos gravam ali e dao a tarefa por concluida.
 *
 * Ate aqui ninguem lia. O unico consumidor era
 * `POST /automations/process-whatsapp-queue` — um clique de admin, um tenant
 * por vez — entao na pratica as mensagens ficavam paradas e as telas diziam
 * "enfileirado" para uma fila que nao andava.
 *
 * ─── O que este modulo garante ────────────────────────────────────────
 * 1. **Uma mensagem nao sai duas vezes.** Antes de enviar, o lote e RESERVADO
 *    gravando `status = 'enviando'` com um `updateMany` que so casa linhas
 *    ainda `pendente`. Quem chegar depois — o proximo tick, ou o admin
 *    clicando no botao — nao encontra mais essas linhas. E o banco decidindo
 *    quem ficou com o lote, nao a ordem de chegada.
 *
 * 2. **Uma falha nao mata a mensagem.** Provedor fora do ar por meio minuto
 *    era o bastante para o processador antigo carimbar `erro` para sempre.
 *    Aqui a falha custa uma tentativa e um adiamento; so depois de
 *    `MAX_TENTATIVAS` a mensagem e dada como perdida — e com o motivo escrito
 *    na linha, nao so no log do container.
 *
 * 3. **Nao se atropela o provedor.** Um intervalo entre envios separa as
 *    mensagens. Trezentas de uma vez e o padrao que faz gateway de WhatsApp
 *    derrubar sessao por suspeita de robo, e quem paga e o numero da empresa.
 *
 * 4. **Uma empresa nunca toca a fila de outra.** Todo filtro carrega
 *    `tenant_id`, e cada empresa envia pela SUA integracao. E o que
 *    `seguranca.filas.test.ts` ja travava para as rotas e que continua valendo
 *    agora que existe um worker rodando sozinho.
 *
 * 5. **O que saiu fica REGISTRADO.** Cada mensagem entregue ao provedor vira
 *    uma linha em `whatsapp_history` com `direcao = 'enviada'`.
 *
 *    Ate 28/08/2026 isso nao acontecia, e o efeito era pior do que parece.
 *    `whatsapp_history` era escrita SO pelo bot, e so com `direcao =
 *    'recebida'`: nada, em lugar nenhum, gravava mensagem ENVIADA. O unico
 *    registro do que a empresa disse ao cliente era a propria fila — e
 *    `retencao-de-dados` APAGA a fila depois do prazo. Passada a janela, nao
 *    sobrava registro nenhum de nada que a empresa mandou.
 *
 *    E o catalogo da LGPD descreve esta tabela como "Registro do que foi
 *    enviado", que era exatamente o que ela nao continha: o dossie de um
 *    titular nunca mostraria as mensagens que ele recebeu da empresa.
 *
 * ─── O que ele nao faz ────────────────────────────────────────────────
 * Nao decide o que enviar nem para quem — isso e de quem enfileira. Nao
 * confirma entrega: o provedor responde "aceitei", nao "o cliente leu". Uma
 * mensagem `enviado` aqui significa que o gateway a recebeu — e e isso que o
 * historico registra, com o mesmo cuidado de vocabulario.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { clienteDoProvedor, type ClienteDeWhatsApp } from '../services/whatsapp/provedor.js'
import { descreverFalha } from '../services/http-client.js'
import { registrarAto } from '../observabilidade/atos.js'

/** Tentativas antes de desistir de uma mensagem. */
export const MAX_TENTATIVAS = 4

/**
 * Espera antes da proxima tentativa, por numero de falhas ja acumuladas.
 * Cresce para nao insistir contra um provedor caido: 1min, 5min, 20min.
 * A ultima posicao nunca e usada como espera (na 4a falha se desiste), mas
 * existe para o indice nao estourar se MAX_TENTATIVAS subir.
 */
const BACKOFF_MINUTOS = [1, 5, 20, 60]

/** Uma linha reservada fica no maximo isto em `enviando` antes de voltar. */
const MINUTOS_ATE_DESTRAVAR = 10

export interface ResultadoDaFila {
  tenant_id: number
  /** Aceitas pelo provedor. */
  enviadas: number
  /** Falharam e voltam para a fila com backoff. */
  adiadas: number
  /** Falharam pela ultima vez: `status = 'erro'`, nao voltam. */
  desistidas: number
  /** Linhas que estavam presas em `enviando` e foram devolvidas a fila. */
  destravadas: number
  /** Empresa tem mensagem pendente mas nenhuma integracao de WhatsApp ativa. */
  sem_integracao: boolean
}

export interface OpcoesDaFila {
  /** Quantas mensagens por rodada, por empresa. */
  lote?: number
  /** Pausa entre um envio e o proximo, em ms. */
  intervaloMs?: number
  /** Trocado nos testes para nao falar com a rede. */
  enviar?: EnviadorDeMensagem
  /** Trocado nos testes para nao dormir de verdade. */
  dormir?: (ms: number) => Promise<void>
}

/** Assinatura minima do envio, para o teste poder substituir. */
export type EnviadorDeMensagem = (
  servico: ClienteDeWhatsApp,
  numero: string,
  texto: string
) => Promise<{ ok: boolean; detalhe?: string }>

const enviarPeloProvedor: EnviadorDeMensagem = async (servico, numero, texto) => {
  const r = await servico.sendText(numero, texto)
  if (r.success) return { ok: true }
  // `descreverFalha` em vez de so o codigo: num 4xx o provedor explica no
  // CORPO da resposta, e antes isso era descartado. A linha da fila guardava
  // `erro: 'HTTP 400'` e quem investigasse dias depois nao tinha o motivo.
  return { ok: false, detalhe: descreverFalha(r) }
}

const dormirDeVerdade = (ms: number): Promise<void> =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve()

function vazio(tenantId: number): ResultadoDaFila {
  return { tenant_id: tenantId, enviadas: 0, adiadas: 0, desistidas: 0, destravadas: 0, sem_integracao: false }
}

/**
 * Monta o cliente de WhatsApp da empresa a partir da integracao ativa.
 * Devolve null quando ela nao tem nenhuma — caso normal, nao erro: a maioria
 * das empresas ainda nao conectou o numero.
 *
 * Exportado porque as rotas de `/whatsapp` precisam do mesmo cliente. Duas
 * montagens do mesmo servico divergiriam no primeiro campo novo.
 *
 * QUAL provedor e decidido em `services/whatsapp/provedor.ts`, a partir de
 * `config_extra.provedor`. A busca continua por `tipo: 'whatsapp'` de
 * proposito: e o mesmo filtro que o vigia usa para saber se a empresa tem
 * canal ativo, e trocar o `tipo` por provedor faria a verificacao dele parar
 * de enxergar as empresas novas — sem avisar.
 */
export async function servicoDeWhatsAppDoTenant(tenantId: bigint): Promise<ClienteDeWhatsApp | null> {
  const integracao = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'whatsapp', status: 'ativo' },
  })
  if (!integracao) return null

  return clienteDoProvedor(integracao)
}

/**
 * Devolve para `pendente` o que ficou preso em `enviando`.
 *
 * Isso so acontece quando o processo morre entre a reserva e a gravacao do
 * resultado — deploy no meio de uma rodada, container reiniciado, OOM. Sem
 * esta varredura essas mensagens ficariam invisiveis para sempre: nao estao
 * pendentes, nao foram enviadas, ninguem as busca.
 *
 * A janela e generosa de proposito. Devolver cedo demais e pior do que
 * devolver tarde: se o envio original ainda estiver em voo, a mensagem sai
 * duas vezes para o cliente.
 */
async function destravarPresas(tenantId: bigint): Promise<number> {
  const limite = new Date(Date.now() - MINUTOS_ATE_DESTRAVAR * 60_000)
  const r = await prisma.whatsapp_queue.updateMany({
    where: { tenant_id: tenantId, status: 'enviando', updated_at: { lt: limite } },
    data: { status: 'pendente', updated_at: new Date() },
  })
  if (r.count > 0) {
    logger.warn({ tenant_id: Number(tenantId), quantidade: r.count }, 'fila whatsapp: mensagens presas devolvidas a fila')
  }
  return r.count
}

/**
 * Reserva ate `lote` mensagens da empresa e devolve as linhas reservadas.
 *
 * O `updateMany` filtra por `status: 'pendente'` de novo — apesar de os ids
 * terem acabado de vir de uma busca por pendentes. E de proposito: entre a
 * busca e a reserva, outro processo pode ter levado as mesmas linhas. O
 * `count` devolvido diz quantas realmente ficaram com esta rodada; se outro
 * chegou primeiro, o count vem menor e a leitura seguinte so traz o que e
 * nosso, porque busca por `id in (...) AND status = 'enviando'` gravado agora.
 */
async function reservarLote(tenantId: bigint, lote: number) {
  const agora = new Date()
  const candidatas = await prisma.whatsapp_queue.findMany({
    where: {
      tenant_id: tenantId,
      status: 'pendente',
      OR: [{ proxima_tentativa: null }, { proxima_tentativa: { lte: agora } }],
    },
    orderBy: { created_at: 'asc' },
    take: lote,
    select: { id: true },
  })
  if (candidatas.length === 0) return []

  const ids = candidatas.map((c) => c.id)
  await prisma.whatsapp_queue.updateMany({
    where: { id: { in: ids }, tenant_id: tenantId, status: 'pendente' },
    data: { status: 'enviando', updated_at: agora },
  })

  return prisma.whatsapp_queue.findMany({
    where: { id: { in: ids }, tenant_id: tenantId, status: 'enviando' },
    orderBy: { created_at: 'asc' },
  })
}

/** Uma tentativa de envio, sem deixar excecao escapar. */
async function tentarEnviar(
  enviar: EnviadorDeMensagem,
  servico: ClienteDeWhatsApp,
  numero: string,
  texto: string
): Promise<{ ok: boolean; detalhe: string }> {
  try {
    const r = await enviar(servico, numero, texto)
    return { ok: r.ok, detalhe: r.detalhe ?? '' }
  } catch (e) {
    return { ok: false, detalhe: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * A mensagem que SAIU, no registro permanente.
 *
 * ─── Por que nao basta a fila ────────────────────────────────────────
 *
 * `whatsapp_queue` e fila de trabalho, e `retencao-de-dados` a apaga depois de
 * `retencao_mensagens_dias`. Se ela fosse o unico registro, passada a janela a
 * empresa nao teria como responder "o que voces me mandaram?" — nem ao cliente,
 * nem a um juiz, nem ao proprio titular pedindo o dossie da LGPD.
 *
 * ─── Nao derruba a rodada ────────────────────────────────────────────
 *
 * A mensagem JA foi entregue ao provedor quando esta funcao roda. Deixar uma
 * falha de gravacao do historico reverter isso faria a fila reenviar algo que
 * o cliente ja recebeu — e mensagem duplicada e pior que registro faltando.
 * Falhar aqui vira `warn`, com o id da linha para reconstituir depois.
 */
async function registrarNoHistorico(
  m: { id: bigint; tenant_id: bigint; numero: string | null; texto: string | null },
  agora: Date
): Promise<void> {
  try {
    await prisma.whatsapp_history.create({
      data: {
        tenant_id: m.tenant_id,
        numero: m.numero,
        direcao: 'enviada',
        // A fila guarda o corpo em `texto`; o historico, em `mensagem`. Sao
        // duas tabelas com vocabulario diferente, e a traducao acontece AQUI,
        // uma vez: `mensagem` e a coluna que o bot ja usa para o lado recebido,
        // e as duas direcoes precisam ser lidas do mesmo lugar — senao quem
        // monta o dossie do titular teria de conhecer as duas.
        mensagem: m.texto,
        status: 'enviado',
        created_at: agora,
      },
    })
  } catch (e) {
    logger.warn(
      {
        evento: 'historico_de_whatsapp_falhou',
        fila_id: String(m.id),
        tenant_id: String(m.tenant_id),
        erro: e instanceof Error ? e.message : String(e),
      },
      'mensagem enviada, mas nao registrada no historico'
    )
  }
}

/**
 * Grava o desfecho de uma mensagem e contabiliza no resultado da rodada.
 *
 * A linha sai de `enviando` aqui — em qualquer caminho. E o que garante que
 * nenhuma mensagem fique reservada por engano: ou virou `enviado`, ou voltou
 * para `pendente` com hora marcada, ou virou `erro` com o motivo escrito.
 */
async function registrarDesfecho(
  m: { id: bigint; tentativas: number; tenant_id: bigint; numero: string | null; texto: string | null },
  desfecho: { ok: boolean; detalhe: string },
  resultado: ResultadoDaFila
): Promise<void> {
  const tentativa = m.tentativas + 1
  const agora = new Date()

  if (desfecho.ok) {
    await prisma.whatsapp_queue.update({
      where: { id: m.id },
      data: { status: 'enviado', enviado_em: agora, updated_at: agora, tentativas: tentativa, erro: null },
    })
    await registrarNoHistorico(m, agora)

    /**
     * ─── O ato, ao lado do historico e nao no lugar dele ────────────────
     * `whatsapp_history` guarda O QUE foi dito, e e o que responde ao cliente
     * e ao dossie da LGPD. O livro-razao guarda que a empresa FALOU com
     * alguem hoje, na mesma linha do tempo das cobrancas e dos bloqueios —
     * que e a pergunta do dia seguinte a um disparo em massa.
     *
     * `clienteId` fica nulo, e nao por esquecimento: `whatsapp_queue` nao tem
     * coluna de cliente (so `numero` e `cliente_nome`), e o numero NAO entra
     * aqui — poria telefone de pessoa numa tabela que a eliminacao de titular
     * nao alcanca. Quem precisa do destinatario vai ao historico.
     */
    await registrarAto({
      tenantId: m.tenant_id,
      ato: 'mensagem_ao_cliente',
      entidade: 'whatsapp_queue',
      registroId: m.id,
      ok: true,
      resumo: 'whatsapp entregue ao provedor',
      porConta: 'fila-whatsapp',
    })
    resultado.enviadas++
    return
  }

  const desiste = tentativa >= MAX_TENTATIVAS
  const espera = BACKOFF_MINUTOS[Math.min(tentativa - 1, BACKOFF_MINUTOS.length - 1)] ?? 60
  await prisma.whatsapp_queue.update({
    where: { id: m.id },
    data: {
      status: desiste ? 'erro' : 'pendente',
      tentativas: tentativa,
      erro: desfecho.detalhe.slice(0, 1000) || 'falha sem detalhe',
      proxima_tentativa: desiste ? null : new Date(agora.getTime() + espera * 60_000),
      updated_at: agora,
    },
  })
  if (desiste) resultado.desistidas++
  else resultado.adiadas++
}

/** Processa a fila de UMA empresa. */
export async function processarFilaDoTenant(
  tenantId: number,
  opcoes: OpcoesDaFila = {}
): Promise<ResultadoDaFila> {
  const id = BigInt(tenantId)
  const intervaloMs = opcoes.intervaloMs ?? 1200
  const enviar = opcoes.enviar ?? enviarPeloProvedor
  const dormir = opcoes.dormir ?? dormirDeVerdade

  const resultado = vazio(tenantId)
  resultado.destravadas = await destravarPresas(id)

  // Sem integracao nao se reserva nada: reservar e falhar consumiria as
  // tentativas de mensagens que nunca chegaram a ser oferecidas ao provedor.
  const servico = await servicoDeWhatsAppDoTenant(id)
  if (!servico) {
    const pendentes = await prisma.whatsapp_queue.count({ where: { tenant_id: id, status: 'pendente' } })
    resultado.sem_integracao = pendentes > 0
    return resultado
  }

  const mensagens = await reservarLote(id, opcoes.lote ?? 25)

  let primeira = true
  for (const m of mensagens) {
    // Sequencial de proposito: o intervalo entre envios so existe se as
    // mensagens forem uma depois da outra. Ver a nota 3 no topo do arquivo.
    if (!primeira) await dormir(intervaloMs)
    primeira = false

    const desfecho = await tentarEnviar(enviar, servico, m.numero, m.texto)
    await registrarDesfecho(m, desfecho, resultado)
  }

  return resultado
}

/**
 * Percorre todas as empresas com mensagem esperando.
 *
 * A lista sai da propria fila, nao da tabela de empresas: quem nao tem
 * mensagem parada nao custa nem uma consulta de integracao. Numa instalacao
 * com dezenas de tenants e um punhado ativo, isso e a diferenca entre o tick
 * ser barato e ser um varredor.
 */
export async function processarFilaDeTodosOsTenants(
  opcoes: OpcoesDaFila = {}
): Promise<ResultadoDaFila[]> {
  const comFila = await prisma.whatsapp_queue.groupBy({
    by: ['tenant_id'],
    where: { status: { in: ['pendente', 'enviando'] } },
    _count: { _all: true },
  })

  const resultados: ResultadoDaFila[] = []
  for (const linha of comFila) {
    try {
      // Sequencial: empresas concorrentes disputariam a mesma conexao de banco
      // e o mesmo limite de requisicoes de saida, sem ganho real de tempo.
      resultados.push(await processarFilaDoTenant(Number(linha.tenant_id), opcoes))
    } catch (e) {
      logger.error({ err: e, tenant_id: Number(linha.tenant_id) }, 'fila whatsapp: rodada da empresa falhou')
    }
  }
  return resultados
}

/** Soma de varias empresas, para o log e para a tela de status. */
export function somarResultados(rs: ResultadoDaFila[]) {
  return {
    empresas: rs.length,
    enviadas: rs.reduce((a, r) => a + r.enviadas, 0),
    adiadas: rs.reduce((a, r) => a + r.adiadas, 0),
    desistidas: rs.reduce((a, r) => a + r.desistidas, 0),
    destravadas: rs.reduce((a, r) => a + r.destravadas, 0),
    sem_integracao: rs.filter((r) => r.sem_integracao).map((r) => r.tenant_id),
  }
}
