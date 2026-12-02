/**
 * Worker da regua de cobranca.
 *
 * Percorre as faturas em aberto, descobre quantos dias cada uma esta do
 * vencimento e executa os passos da regua configurados para aquele dia:
 * notificar por WhatsApp ou e-mail, bloquear o rastreador ou cancelar o
 * cliente.
 *
 * Este arquivo nasceu da quebra de uma unica funcao de 147 linhas com
 * complexidade ciclomatica 36 e 10 niveis de aninhamento — a mais complexa do
 * projeto, e a unica que age sozinha sobre o cliente. O comportamento e o
 * mesmo; o que mudou e que agora cada decisao cabe na cabeca de quem le, e
 * cada parte pode ser lida sem carregar o resto.
 *
 * Ordem de avaliacao das acoes (preservada da versao anterior):
 *   whatsapp  integracao ativa + telefone + acao notificar + mensagem -> enfileira
 *             integracao inativa                                     -> sem_integracao_whatsapp
 *             qualquer outro caso                                    -> simulado
 *   email     integracao ativa + e-mail + acao notificar + mensagem  -> envia
 *             integracao inativa                                     -> sem_integracao_email
 *             qualquer outro caso                                    -> simulado
 *   sms       integracao ativa + telefone + acao notificar + mensagem -> envia
 *             integracao inativa                                     -> sem_integracao_sms
 *             qualquer outro caso                                    -> simulado
 *   sistema   acao bloquear                                          -> desabilita rastreadores
 *             acao cancelar                                          -> marca cliente cancelado
 */
import { prisma } from '../../config/database.js'
import { raw } from '../../config/database.js'
import { comoDataNativa } from '../../config/dialeto.js'
import { sendEmail, isEmailConfigured } from '../../services/email/email-service.js'
import { enviarSms, isSmsConfigured } from '../../services/sms/sms-service.js'
import { hojeComoDia, somarDias, diaDaColunaDate, diferencaEmDias, formatarDia } from '../../core/dates.js'
import { linkDaFatura } from '../../core/url-publica.js'
import { baseDoTenant } from '../../core/dominio-do-tenant.js'
import { tokenPublicoDaFatura } from '../invoices/token-publico.js'
import { logger } from '../../utils/logger.js'

// ────────────────────────────────────────────────────────────
// Tipos
// ────────────────────────────────────────────────────────────

export interface PassoDaRegua {
  id: bigint
  ordem: number
  dias_offset: number
  canal: string
  acao: string
  assunto: string | null
  mensagem: string | null
}

export interface FaturaEmCobranca {
  id: bigint
  valor: unknown
  vencimento: Date
  /**
   * A data a partir da qual a regua conta o atraso: `max(vencimento, criacao)`.
   *
   * NAO e o vencimento cru. Uma fatura nao pode estar "atrasada" antes de
   * existir, e foi por confundir os dois que a regua disparou o aviso de
   * suspensao em massa em 30/08/2026 — ver `processarFatura`.
   */
  base_regua: Date
  client_id: bigint | null
  client_nome: string | null
  client_telefone: string | null
  client_whatsapp: string | null
  client_email: string | null
  // Como o cliente pagaria esta fatura. Sao exatamente os campos que a pagina
  // publica le para montar `meios` — ver `temComoPagar`.
  provider_id: string | null
  link_boleto: string | null
  linha_digitavel: string | null
  qr_code: string | null
  pdf: string | null
  tem_link_de_pagamento: boolean
}

export interface RunResult {
  total_invoices_avaliadas: number
  total_passos_executados: number
  /**
   * Faturas que TINHAM passo para hoje e nao foram cobradas porque nao ha como
   * paga-las. Ver `temComoPagar`.
   *
   * Sai no resultado, e nao so no log, porque sem ele a rodada mente por
   * omissao: `passos: 4` num dia em que 63 clientes deveriam ter sido avisados
   * se le como "havia pouco a fazer", e nao como "59 ficaram de fora".
   */
  sem_como_pagar: number
  /**
   * O QUE SAIRIA, fatura a fatura — a resposta da SIMULACAO.
   *
   * A tela de Regua promete, no proprio texto de ajuda, que "Simular mostra
   * exatamente o que sairia, sem enviar nem registrar nada". Ate 08/09/2026 o
   * painel descartava esta lista, mostrava so as contagens num aviso de tres
   * segundos e abria por cima o "Log de Execucoes" — que numa simulacao esta
   * VAZIO POR DEFINICAO, porque ela nao registra.
   *
   * Ou seja: a unica protecao que a tela recomenda antes de a cobranca alcancar
   * o cliente nao mostrava nada. Por isso `cliente`, `mensagem` e
   * `sem_integracao` entraram aqui — sem eles a lista diria "passo 3 na fatura
   * 12", que nao e "o que sairia".
   */
  detalhes: Array<{
    invoice_id: number
    dias_offset: number
    step_id: number
    canal: string
    acao: string
    cliente: string
    /** Ja com as variaveis substituidas: e o texto que o cliente leria. */
    mensagem: string
    /** O canal nao tem integracao cadastrada — o passo seria PULADO. */
    sem_integracao: boolean
  }>
}

/** Integracoes do tenant, consultadas uma vez por execucao. */
interface Integracoes {
  whatsapp: boolean
  email: boolean
  sms: boolean
}

interface ResultadoAcao {
  status: string
  /** Texto acrescentado ao log da execucao. */
  detalhe: string
}

/** Contexto fixo durante uma execucao da regua. */
interface ContextoDaExecucao {
  tenantId: bigint
  dryRun: boolean
  hoje: Date
  passos: PassoDaRegua[]
  integracoes: Integracoes
  /** Pares "faturaId:passoId" ja executados — evita repetir cobranca. */
  jaExecutados: Set<string>
  bloquearDispositivos: BloqueadorDeDispositivos
}

type Variaveis = Record<string, string>

// ────────────────────────────────────────────────────────────
// Consultas
// ────────────────────────────────────────────────────────────

/**
 * A SIMULACAO ENXERGA A REGUA DESLIGADA; A RODADA DE VERDADE, NAO.
 *
 * ─── O circulo que isto desfaz ────────────────────────────────────────
 *
 * A tela de Regua instrui, com todas as letras: *"Ela nasce desligada: voce
 * monta os passos, confere no 'Simular', e so entao liga."*
 *
 * E o filtro era `r.ativo = 1` para TODOS os casos — inclusive a simulacao.
 * Com a regua desligada, que e o estado em que se e mandado simular, o worker
 * carregava ZERO passos e a simulacao respondia **"0 passos disparariam"**.
 *
 * Isso nao e so inutil: e falso conforto. "0 passos" se le como "nada
 * aconteceria", quando o que houve foi a conferencia nao ter olhado para nada.
 * Quem seguisse a propria instrucao da tela ligaria a regua com essa
 * tranquilidade — e a primeira rodada alcanca todo o passivo de uma vez.
 *
 * ─── Por que o ramo, e nao tirar o filtro ─────────────────────────────
 *
 * `r.ativo` continua mandando na rodada REAL: ela e o interruptor da cobranca,
 * e desligar a regua tem de parar o disparo no mesmo instante. O que muda e so
 * a PREVIA, que por definicao nao age. Sao duas perguntas diferentes — "isto
 * deve disparar hoje?" e "o que dispararia se estivesse ligada?" — e ate aqui
 * as duas usavam a mesma consulta.
 */
export async function carregarPassosAtivos(
  tenantId: bigint,
  incluirReguaDesligada = false
): Promise<PassoDaRegua[]> {
  // O estado da regua vem como COLUNA e o corte acontece aqui, em JavaScript.
  //
  // A primeira versao montava o `WHERE` interpolando um fragmento SQL no
  // `$queryRaw` — e o template do Prisma trata todo valor interpolado como
  // PARAMETRO: o fragmento virou `$2` e o Postgres respondeu
  // `syntax error at or near "$2"`. A rodada inteira passou a dar 500,
  // inclusive a agendada.
  //
  // Uma consulta so, sem SQL dinamico, e sem duas versoes do mesmo texto para
  // divergirem depois.
  const linhas = await prisma.$queryRaw<Array<PassoDaRegua & { regua_ativa: number }>>`
    SELECT s.id, s.ordem, s.dias_offset, s.canal, s.acao, s.assunto, s.mensagem,
           r.ativo AS regua_ativa
    FROM dunning_steps s
    JOIN dunning_rules r ON r.id = s.dunning_rule_id AND r.tenant_id = s.tenant_id
    WHERE s.tenant_id = ${tenantId} AND s.ativo = 1
    ORDER BY s.ordem
  `
  return linhas.filter((l) => incluirReguaDesligada || Number(l.regua_ativa) === 1)
}

/**
 * Faixa de vencimentos que pode interessar aos passos configurados.
 *
 * Um passo de offset N age sobre a fatura que venceu ha N dias, entao a busca
 * cobre de (hoje - maiorOffset) a (hoje - menorOffset). Um dia de folga em
 * cada ponta protege contra execucao na virada do dia.
 */
export function janelaDeVencimentos(passos: PassoDaRegua[], hoje = hojeComoDia()): { de: Date; ate: Date } {
  const offsets = passos.map((p) => p.dias_offset)
  return {
    de: somarDias(hoje, -Math.max(...offsets) - 1),
    ate: somarDias(hoje, -Math.min(...offsets) + 1),
  }
}

export async function carregarFaturasNaJanela(tenantId: bigint, janela: { de: Date; ate: Date }): Promise<FaturaEmCobranca[]> {
  // A data-base da regua e `GREATEST(vencimento, criacao)`, e nao o vencimento.
  // A JANELA filtra por ela — senao uma fatura recem-criada com vencimento
  // muito antigo cairia fora da janela (que ate 09/09 olhava so o vencimento) e
  // perderia os avisos gentis que passam a valer a partir da criacao. GREATEST
  // existe nos dois bancos; so a conversao de `created_at` para DATE muda de
  // dialeto (ver `comoDataNativa`). Interpolado por `raw` porque e fragmento de
  // SQL, e nao valor — valor viraria parametro e quebraria a expressao.
  const baseRegua = raw(`GREATEST(i.vencimento, ${comoDataNativa('i.created_at')})`)
  return prisma.$queryRaw<FaturaEmCobranca[]>`
    SELECT i.id, i.valor, i.vencimento, ${baseRegua} AS base_regua, i.client_id,
           c.nome AS client_nome,
           c.telefone AS client_telefone,
           c.whatsapp AS client_whatsapp,
           c.email AS client_email,
           i.provider_id, i.link_boleto, i.linha_digitavel, i.qr_code, i.pdf,
           EXISTS (
             SELECT 1 FROM payment_links pl
             WHERE pl.invoice_id = i.id
               AND pl.tenant_id = i.tenant_id
               AND pl.status = 'ativo'
           ) AS tem_link_de_pagamento
    FROM invoices i
    LEFT JOIN clients c ON c.id = i.client_id AND c.tenant_id = i.tenant_id
    WHERE i.tenant_id = ${tenantId}
      AND i.status IN ('pendente', 'atrasado')
      AND ${baseRegua} BETWEEN ${janela.de} AND ${janela.ate}
  `
}

/**
 * A FATURA PODE SER PAGA POR QUEM RECEBER A MENSAGEM?
 *
 * ─── O defeito que isto corrige, medido em 31/08/2026 ─────────────────
 *
 * A empresa 2 tinha 92 faturas pendentes e **63 sem nenhuma cobranca no
 * gateway** — todas vencendo em 10/09, com a regua programada para o primeiro
 * toque em 07/09. As sete mensagens da regua terminam em `{link}`, e o link
 * leva a pagina publica da fatura. Sem cobranca emitida, aquela pagina abre
 * **sem PIX, sem boleto e sem linha digitavel**: o cliente recebe "pague por
 * aqui", clica, e nao encontra como pagar.
 *
 * O worker de emissao ja descrevia exatamente este cenario no cabecalho dele,
 * como o motivo de existir. O que faltava era a outra metade: **a emissao pode
 * nao alcancar a fatura a tempo, e ha fatura que ela nunca vai alcancar.** Na
 * mesma medicao, duas faturas falhavam todo dia com "Cliente sem CPF/CNPJ" e
 * "CPF/CNPJ invalido" — recusas permanentes, que nenhuma retentativa resolve.
 * Sem esta guarda, esses dois clientes seriam cobrados para sempre por algo que
 * nunca teve como ser pago.
 *
 * ─── Por que a pergunta e feita sobre os campos do PORTAL ─────────────
 *
 * A lista abaixo e a mesma que `fatura-publica.routes.ts` monta em `meios`. E
 * de proposito: a regua promete o que aquela pagina mostra, e uma segunda
 * definicao de "pagavel" divergiria no dia em que um meio novo entrasse so num
 * dos lados — voltando a prometer o que nao existe.
 *
 * `provider_id` conta porque com ele a pagina busca no gateway o boleto e o
 * link de pagamento na hora, mesmo que nada tenha sido gravado aqui.
 */
export function temComoPagar(inv: FaturaEmCobranca): boolean {
  const preenchido = (v: string | null): boolean => (v ?? '').trim() !== ''
  return preenchido(inv.provider_id)
    || preenchido(inv.link_boleto)
    || preenchido(inv.linha_digitavel)
    || preenchido(inv.qr_code)
    || preenchido(inv.pdf)
    || inv.tem_link_de_pagamento === true
}

async function carregarIntegracoes(tenantId: bigint): Promise<Integracoes> {
  const [wa, email, sms] = await Promise.all([
    prisma.tenant_integrations.findFirst({
      where: { tenant_id: tenantId, tipo: 'whatsapp', status: 'ativo' },
      select: { id: true },
    }),
    isEmailConfigured(tenantId),
    isSmsConfigured(tenantId),
  ])
  return { whatsapp: wa != null, email, sms }
}

// ────────────────────────────────────────────────────────────
// Mensagem
// ────────────────────────────────────────────────────────────

export function renderMessage(template: string, vars: Variaveis): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => {
    const v = vars[k as string]
    return typeof v === 'string' ? v : m
  })
}

/**
 * As variaveis que a mensagem da regua substitui.
 *
 * ─── Por que virou assincrona, e por que `dryRun` importa ─────────────
 * `{link}` passou a exigir o token publico da fatura, que nasce sob demanda —
 * o que significa uma ESCRITA no banco. Como esta funcao e chamada ANTES do
 * `if (!ctx.dryRun)`, a versao ingenua faria a simulacao gravar token em toda
 * fatura que ela apenas examinou. Simulacao que altera dado deixa de ser
 * simulacao, e o operador so descobriria conferindo a tabela.
 *
 * Na simulacao o link sai como um marcador visivel: quem le o resultado
 * precisa ver que ali VAI um link, sem que um seja criado.
 *
 * `base` e o dominio da empresa (`core/dominio-do-tenant.ts`), resolvido uma
 * vez por fatura e nao por mensagem: o mesmo `{link}` serve os tres canais do
 * passo, e a empresa nao troca de dominio no meio de uma rodada.
 */
export async function montarVariaveis(
  inv: FaturaEmCobranca,
  base: string,
  dryRun = false
): Promise<Variaveis> {
  return {
    cliente_nome: inv.client_nome ?? 'Cliente',
    valor: `R$ ${Number(inv.valor ?? 0).toFixed(2).replace('.', ',')}`,
    vencimento: formatarDia(inv.vencimento),
    numero: String(inv.id),
    link: dryRun
      ? '[link da fatura — nao gerado em simulacao]'
      : linkDaFatura(await tokenPublicoDaFatura(inv.id), base),
  }
}

/** Telefone do cliente, so digitos. Prefere o WhatsApp ao fixo. */
function telefoneDe(inv: FaturaEmCobranca): string {
  return (inv.client_whatsapp ?? inv.client_telefone ?? '').replace(/\D/g, '')
}

// ────────────────────────────────────────────────────────────
// Acoes — uma funcao por canal
// ────────────────────────────────────────────────────────────

const NADA_A_FAZER: ResultadoAcao = { status: 'simulado', detalhe: '' }

export type BloqueadorDeDispositivos = (
  tenantId: bigint,
  clientId: bigint | null,
  log: (msg: string) => void,
  /** `false` reativa o rastreamento. Opcional para nao quebrar quem ja injeta. */
  suspender?: boolean
) => Promise<string>

/** Tudo que uma acao precisa saber, num pacote so. */
interface Alvo {
  ctx: ContextoDaExecucao
  inv: FaturaEmCobranca
  passo: PassoDaRegua
  vars: Variaveis
  mensagem: string
}

async function acaoWhatsApp({ ctx, inv, passo, vars, mensagem }: Alvo): Promise<ResultadoAcao> {
  if (!ctx.integracoes.whatsapp) return { status: 'sem_integracao_whatsapp', detalhe: '' }

  const numero = telefoneDe(inv)
  if (passo.acao !== 'notificar' || !numero || !mensagem) return NADA_A_FAZER

  await prisma.whatsapp_queue.create({
    data: {
      tenant_id: ctx.tenantId,
      numero,
      cliente_nome: vars.cliente_nome!,
      texto: mensagem,
      invoice_id: inv.id,
      status: 'pendente',
      created_at: new Date(),
    },
  })
  return { status: 'enfileirado_whatsapp', detalhe: ` · enfileirado em whatsapp_queue para ${numero}` }
}

async function acaoEmail({ ctx, inv, passo, vars, mensagem }: Alvo): Promise<ResultadoAcao> {
  if (!ctx.integracoes.email) return { status: 'sem_integracao_email', detalhe: '' }
  if (passo.acao !== 'notificar' || !inv.client_email || !mensagem) return NADA_A_FAZER

  const assunto = passo.assunto?.trim()
    ? renderMessage(passo.assunto, vars)
    : `Fatura #${inv.id} - ${vars.valor}`

  const envio = await sendEmail(ctx.tenantId, inv.client_email, assunto, mensagem)
  return envio.success
    ? { status: 'email_enviado', detalhe: ` · enviado para ${inv.client_email} (msgId ${envio.messageId ?? '-'})` }
    : { status: 'email_falha', detalhe: ` · falha SMTP: ${envio.error ?? 'desconhecido'}` }
}

/**
 * SMS sai na hora, como o e-mail — o gateway e uma chamada HTTP sincrona,
 * nao ha fila a alimentar como no WhatsApp. O texto passa por normalizarTexto
 * dentro de enviarSms: sem acento e no maximo 160 caracteres, entao mensagem
 * de regua escrita para WhatsApp chega truncada aqui de proposito.
 */
async function acaoSms({ ctx, inv, passo, vars, mensagem }: Alvo): Promise<ResultadoAcao> {
  if (!ctx.integracoes.sms) return { status: 'sem_integracao_sms', detalhe: '' }

  const numero = telefoneDe(inv)
  if (passo.acao !== 'notificar' || !numero || !mensagem) return NADA_A_FAZER

  const envio = await enviarSms(ctx.tenantId, numero, mensagem, {
    clientId: inv.client_id,
    invoiceId: inv.id,
    clienteNome: vars.cliente_nome ?? null,
  })
  return envio.success
    ? { status: 'sms_enviado', detalhe: ` · enviado para ${envio.numero} (id ${envio.id ?? '-'})` }
    : { status: 'sms_falha', detalhe: ` · falha no gateway: ${envio.error ?? 'desconhecido'}` }
}

async function acaoSistema({ ctx, inv, passo }: Alvo): Promise<ResultadoAcao> {
  // `desbloquear` era oferecido na tela e caia em NADA_A_FAZER aqui embaixo: o
  // passo aparecia executado no log e o cliente que pagou continuava sem ver o
  // proprio veiculo. Suspender sem reativar e pior do que nao suspender.
  if (passo.acao === 'bloquear' || passo.acao === 'desbloquear') {
    let detalhe = ''
    const status = await ctx.bloquearDispositivos(
      ctx.tenantId, inv.client_id,
      (msg) => { detalhe += ` · ${msg}` },
      passo.acao === 'bloquear'
    )
    return { status, detalhe }
  }

  if (passo.acao === 'cancelar') {
    if (!inv.client_id) return { status: 'simulado_cancelar', detalhe: '' }
    // `updateMany` com a empresa, e nao `update` por id: a fatura pode ser
    // legado com `client_id` de OUTRA empresa (ver invoices.service.ts), e a
    // regua de uma empresa nao pode cancelar o cliente de outra.
    const cancelados = await prisma.clients.updateMany({
      where: { id: inv.client_id, tenant_id: ctx.tenantId },
      data: { status: 'cancelado', updated_at: new Date() },
    })
    if (cancelados.count === 0) return { status: 'simulado_cancelar', detalhe: ' · cliente nao pertence a empresa' }
    return { status: 'cliente_cancelado', detalhe: ` · client_id=${inv.client_id} -> status=cancelado` }
  }

  return NADA_A_FAZER
}

/** Despacha para a acao do canal do passo. */
async function executarAcao(alvo: Alvo): Promise<ResultadoAcao> {
  switch (alvo.passo.canal) {
    case 'whatsapp': return acaoWhatsApp(alvo)
    case 'email': return acaoEmail(alvo)
    case 'sms': return acaoSms(alvo)
    case 'sistema': return acaoSistema(alvo)
    default: return NADA_A_FAZER
  }
}

// ────────────────────────────────────────────────────────────
// Orquestracao
// ────────────────────────────────────────────────────────────

/**
 * Passos ja executados, carregados de uma vez para as faturas da janela.
 *
 * Antes havia um COUNT por passo por fatura — com 200 faturas na janela isso
 * eram centenas de idas ao banco numa rotina que roda periodicamente. Uma
 * consulta resolve, e a checagem vira busca em memoria.
 *
 * Um passo so pode rodar uma vez por fatura: e o que impede cobrar o cliente
 * duas vezes pelo mesmo motivo.
 */
async function carregarJaExecutados(tenantId: bigint, faturas: FaturaEmCobranca[]): Promise<Set<string>> {
  if (faturas.length === 0) return new Set()
  const rows = await prisma.dunning_executions.findMany({
    where: { tenant_id: tenantId, invoice_id: { in: faturas.map((f) => f.id) } },
    select: { invoice_id: true, dunning_step_id: true },
  })
  return new Set(rows.map((r) => `${r.invoice_id}:${r.dunning_step_id}`))
}

const chaveExecucao = (invoiceId: bigint, stepId: bigint): string => `${invoiceId}:${stepId}`

function descreverExecucao(inv: FaturaEmCobranca, passo: PassoDaRegua, vars: Variaveis): string {
  return `Cliente: ${vars.cliente_nome} · Fatura #${inv.id} · ${vars.valor}`
    + ` · venc ${vars.vencimento} · canal ${passo.canal} · acao ${passo.acao}`
}

/**
 * Aplica a uma fatura os passos configurados para o seu dia de atraso.
 *
 * Devolve tambem se a fatura foi RECUSADA por nao ter como ser paga — quem
 * chama precisa contar isso, senao a rodada relata "poucos passos" quando o
 * certo e "muitos clientes ficaram de fora".
 */
async function processarFatura(
  ctx: ContextoDaExecucao,
  inv: FaturaEmCobranca
): Promise<{ executados: RunResult['detalhes']; semComoPagar: boolean }> {
  // O ATRASO CONTA DA DATA-BASE, e nao do vencimento cru.
  //
  // ─── O incidente que isto trava (28-30/08/2026) ──────────────────────
  // Em 28/08 o faturamento emitiu 96 faturas com vencimento 18 dias no
  // passado (decisao do dono de "emitir vencido"). A regua, contando pelo
  // vencimento, tratou-as como atrasadas ha 18 dias — e em 30/08 o passo
  // D+20, "ultimo aviso antes da suspensao", casou para as 96 de uma vez,
  // como PRIMEIRO e unico contato com clientes que nunca tinham recebido a
  // fatura. Foi o disparo em massa de cobranca indevida que fez o dono
  // desligar a cobranca. O proprio changelog da v6.8.36 previu o efeito por
  // escrito, e a regua foi ligada assim mesmo.
  //
  // `base_regua` = `max(vencimento, criacao)`: uma fatura nao pode estar
  // atrasada antes de existir. Fatura criada hoje vencendo no passado comeca
  // em D0 e recebe os avisos na ordem gentil; nunca salta para a ameaca de
  // suspensao. Para a fatura normal (criada ate o vencimento) a base E o
  // vencimento, e nada muda. `diaDaColunaDate` normaliza para dia civil, como
  // era feito com o vencimento — ver core/dates.ts.
  const diasOff = diferencaEmDias(diaDaColunaDate(inv.base_regua), ctx.hoje)
  const doDia = ctx.passos.filter(
    (p) => p.dias_offset === diasOff && !ctx.jaExecutados.has(chaveExecucao(inv.id, p.id))
  )
  if (doDia.length === 0) return { executados: [], semComoPagar: false }

  // ─── A guarda ────────────────────────────────────────────────────────
  //
  // Vale para TODOS os passos, e nao so para os que interpolam `{link}`.
  // Cobrar por algo que a empresa nunca tornou pagavel e injusto em qualquer
  // canal, e o passo de BLOQUEIO e o caso extremo: suspender o rastreamento de
  // quem nunca recebeu um boleto seria o pior desfecho que este arquivo pode
  // produzir. Fosse a condicao "a mensagem cita {link}", a suspensao passaria
  // — ela nao cita.
  //
  // A recusa vem ANTES de `montarVariaveis` de proposito: aquela funcao GRAVA
  // o token publico da fatura sob demanda, e criar porta de entrada para uma
  // cobranca que nao vai sair e abrir acesso que ninguem pediu.
  //
  // ─── Por que NAO se grava em `dunning_executions` ──────────────────
  //
  // Gravar marcaria o par (fatura, passo) como ja executado, e
  // `carregarJaExecutados` impede repeticao — o passo nunca mais sairia,
  // nem depois de a cobranca ser emitida. A recusa e de HOJE, e nao para
  // sempre: amanha a emissao pode ter alcancado a fatura, e ai o passo
  // daquele dia sai normalmente.
  //
  // O preco, dito na cara: o passo de HOJE se perde para esta fatura, porque
  // a regua casa o offset EXATO e nao dispara retroativamente. Perder um
  // "vence em breve" e melhor que enviar uma promessa que nao se cumpre.
  if (!temComoPagar(inv)) return { executados: [], semComoPagar: true }

  const vars = await montarVariaveis(inv, await baseDoTenant(ctx.tenantId), ctx.dryRun)
  const executados: RunResult['detalhes'] = []

  for (const passo of doDia) {
    // Sequencial de proposito: cada passo pode disparar mensagem ao cliente
    // ou bloquear rastreador, e paralelizar isso multiplicaria a carga sobre
    // WhatsApp, SMTP e a plataforma de rastreamento de uma vez so.
    if (!ctx.dryRun) await aplicarPasso(ctx, inv, passo, vars)

    executados.push({
      invoice_id: Number(inv.id),
      dias_offset: diasOff,
      step_id: Number(passo.id),
      canal: passo.canal,
      acao: passo.acao,
      cliente: inv.client_nome ?? 'Cliente',
      mensagem: passo.mensagem ? renderMessage(passo.mensagem, vars) : '',
      // `sistema` nao depende de integracao: a acao acontece aqui dentro.
      sem_integracao: passo.canal !== 'sistema'
        && !ctx.integracoes[passo.canal as 'whatsapp' | 'email' | 'sms'],
    })
  }
  return { executados, semComoPagar: false }
}

/**
 * O QUE SAIU DAQUI PARA O CLIENTE — e por canal.
 *
 * So estes tres status significam que uma mensagem foi mesmo despachada. Os
 * outros sao "nao tinha integracao", "nao tinha telefone", "simulado" ou
 * falha — e registrar esses como notificacao enviada faria a tela mentir na
 * direcao mais cara: dizendo que o cliente foi avisado quando nao foi.
 */
const CANAL_DO_ENVIO: Record<string, string> = {
  enfileirado_whatsapp: 'whatsapp',
  email_enviado: 'email',
  sms_enviado: 'sms',
}

/**
 * A NOTIFICACAO, que ate 18/09/2026 nunca nascia.
 *
 * `notifications` estava VAZIA em producao e a tela de Notificacoes nunca teve
 * o que mostrar — os quatro desencontros de campo dela foram corrigidos em
 * 25/08, e ainda assim ela continuou vazia, porque o que faltava nao era a
 * tela: era **alguem criar a linha**.
 *
 * A regua e quem fala com o cliente por conta propria, entao e daqui que o
 * registro sai. Nao substitui `dunning_executions` (que conta o que a REGUA
 * fez, passo a passo, inclusive o que nao fez e por que) nem
 * `whatsapp_queue`/`whatsapp_history` (que contam o que o CANAL fez). Isto
 * responde outra pergunta, que e a da tela: o que este cliente recebeu.
 *
 * Nao lanca: um registro que falha nao pode impedir a cobranca de seguir. A
 * execucao ja foi gravada quando isto roda.
 */
async function registrarNotificacao(
  { ctx, inv, passo, vars, mensagem }: Alvo, acao: ResultadoAcao
): Promise<void> {
  const canal = CANAL_DO_ENVIO[acao.status]
  if (!canal) return

  const destinatario = canal === 'email' ? inv.client_email : inv.client_telefone

  try {
    await prisma.notifications.create({
      data: {
        tenant_id: ctx.tenantId,
        client_id: inv.client_id,
        tipo: 'cobranca',
        // `canal` repete o meio porque o dashboard filtra por ele — ver a rota
        // de criacao manual, que faz o mesmo.
        canal,
        assunto: passo.assunto ? renderMessage(passo.assunto, vars) : null,
        mensagem,
        destinatario,
        // `enviado` conta como NAO LIDA na tela; `lido` e o que o botao grava.
        status: 'enviado',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
  } catch (err) {
    logger.warn({ err, invoiceId: String(inv.id) }, 'regua: notificacao nao registrada')
  }
}

/** Executa a acao do passo e registra o que aconteceu. */
async function aplicarPasso(
  ctx: ContextoDaExecucao, inv: FaturaEmCobranca, passo: PassoDaRegua, vars: Variaveis
): Promise<void> {
  const mensagem = passo.mensagem ? renderMessage(passo.mensagem, vars) : ''
  const acao = await executarAcao({ ctx, inv, passo, vars, mensagem })
  await prisma.dunning_executions.create({
    data: {
      tenant_id: ctx.tenantId,
      invoice_id: inv.id,
      dunning_step_id: passo.id,
      executado_em: new Date(),
      status: acao.status,
      detalhes: descreverExecucao(inv, passo, vars) + acao.detalhe,
    },
  })
  await registrarNotificacao({ ctx, inv, passo, vars, mensagem }, acao)
}

export async function runWorker(
  tenantId: bigint,
  dryRun: boolean,
  bloquearDispositivos: BloqueadorDeDispositivos
): Promise<RunResult> {
  const result: RunResult = {
    total_invoices_avaliadas: 0, total_passos_executados: 0, sem_como_pagar: 0, detalhes: [],
  }

  // Na simulacao, a regua desligada tambem entra — ver `carregarPassosAtivos`.
  const passos = await carregarPassosAtivos(tenantId, dryRun)
  if (passos.length === 0) return result

  const hoje = hojeComoDia()
  const faturas = await carregarFaturasNaJanela(tenantId, janelaDeVencimentos(passos, hoje))
  result.total_invoices_avaliadas = faturas.length
  if (faturas.length === 0) return result

  const [integracoes, jaExecutados] = await Promise.all([
    carregarIntegracoes(tenantId),
    carregarJaExecutados(tenantId, faturas),
  ])
  const ctx: ContextoDaExecucao = {
    tenantId, dryRun, hoje, passos, integracoes, jaExecutados, bloquearDispositivos,
  }

  for (const inv of faturas) {
    // Sequencial: ver a nota em processarFatura sobre carga nas integracoes.
    const { executados, semComoPagar } = await processarFatura(ctx, inv)
    result.detalhes.push(...executados)
    result.total_passos_executados += executados.length
    if (semComoPagar) result.sem_como_pagar++
  }

  // Em `warn`, e nao `info`: e um cliente que deveria ter sido avisado hoje e
  // nao foi. O vigia acusa o estado de forma duravel (`cobranca_sem_como_pagar`),
  // mas quem le o log da rodada precisa ver o numero ali, ao lado dos passos que
  // sairam — senao a rodada parece pequena em vez de parecer incompleta.
  if (result.sem_como_pagar > 0) {
    logger.warn(
      {
        evento: 'regua_pulou_sem_como_pagar',
        tenant_id: Number(tenantId),
        faturas: result.sem_como_pagar,
        dry_run: dryRun,
      },
      'regua nao cobrou faturas sem PIX, boleto ou linha digitavel: a mensagem prometeria um pagamento que a pagina nao oferece'
    )
  }

  return result
}
