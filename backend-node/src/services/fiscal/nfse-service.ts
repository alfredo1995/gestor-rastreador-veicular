import { prisma } from '../../config/database.js'
import { servicoAsaas, resolverCustomer } from '../billing/asaas-gateway.js'
import type { AsaasService, AsaasInvoice } from '../billing/asaas-service.js'
import { logger } from '../../utils/logger.js'
import { carregarConfigCapture } from './captureservices-gateway.js'
import {
  emitirCapture, sincronizarCapture, cancelarCapture, type ConfigFiscalCapture,
} from './captureservices-nfse.js'

/**
 * Nota fiscal de servico (NFS-e).
 *
 * ─── Por que este arquivo existe separado do gate de cobranca ──────────
 * Emitir nota nao e consequencia de faturar. E um servico OPCIONAL, vendido
 * por CNPJ num pacote com franquia mensal. Quem nao contratou fatura como
 * sempre fez e nunca encosta neste caminho — e a recusa, quando vem, precisa
 * dizer POR QUE (nao contratou? franquia estourou? falta dado da prefeitura?),
 * senao vira "erro ao emitir" e alguem abre chamado.
 *
 * Por isso a decisao de emitir e separada da emissao em si: `avaliar()`
 * responde se pode e o que falta, sem tocar na rede; `emitir()` so e chamado
 * depois que a resposta foi sim.
 *
 * ─── Tres portas, nesta ordem ─────────────────────────────────────────
 *   1. CONTRATO   — o pacote foi contratado para este CNPJ e esta vigente?
 *   2. FRANQUIA   — cabe no incluso? se nao, o pacote admite excedente?
 *   3. CONFIGURACAO — ha servico municipal e credencial do provedor?
 *
 * A ordem importa para a mensagem: quem nao contratou nao precisa ouvir que
 * falta configurar aliquota.
 *
 * ─── Dois provedores, uma franquia ────────────────────────────────────
 * A nota pode sair pelo Asaas ou pelo CaptureServices (portalenfse.com.br),
 * escolhido em fiscal_settings.provider. Tudo que decide SE a nota pode sair
 * — contrato, franquia, excedente — e igual nos dois: o provedor troca o
 * transporte, nao a regra comercial. Por isso `avaliar()` nao sabe qual
 * provedor esta ativo, e so `emitir()`/`sincronizar()`/`cancelar()` despacham.
 */

/** Status do provedor em que a nota consumiu uma emissao. ERROR nao consome. */
const STATUS_QUE_CONSOMEM = ['pendente', 'SCHEDULED', 'SYNCHRONIZED', 'AUTHORIZED', 'PROCESSING_CANCELLATION', 'CANCELED', 'CANCELLATION_DENIED']

export type MotivoRecusa =
  | 'sem_contrato'
  | 'contrato_vencido'
  | 'franquia_esgotada'
  | 'sem_configuracao'
  | 'sem_provedor'

export type Provedor = 'asaas' | 'captureservices'

/** Provedor gravado na configuracao. Valor desconhecido cai no padrao historico. */
export function provedorDe(valor: string | null | undefined): Provedor {
  return (valor ?? '').trim().toLowerCase() === 'captureservices' ? 'captureservices' : 'asaas'
}

export const NOME_PROVEDOR: Record<Provedor, string> = {
  asaas: 'Asaas',
  captureservices: 'CaptureServices',
}

export interface Avaliacao {
  pode: boolean
  motivo?: MotivoRecusa
  mensagem?: string
  contrato?: { id: bigint; cnpj: string; inicio: Date; fim: Date | null }
  pacote?: { id: bigint; nome: string; notas_incluidas: number; valor_excedente: number | null }
  /** Notas ja emitidas no periodo corrente. */
  uso: number
  /** A proxima nota entraria como excedente (fora da franquia). */
  proximaExcedente: boolean
}

/** Periodo de contagem da franquia: mes do PEDIDO, no formato YYYY-MM. */
export function periodoAtual(agora = new Date()): string {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`
}

/**
 * O CONTRATO DE NF-e VEM DO SISTEMA NOVO — `tenant_assinaturas`.
 *
 * ─── O defeito que isto corrige ───────────────────────────────────────
 *
 * A v6.5.0 generalizou `fiscal_packages`/`fiscal_contracts` em
 * `catalogo_pacotes`/`tenant_assinaturas` e MIGROU o contrato existente — as
 * duas tabelas antigas ficaram com ZERO linhas. Esta funcao continuou lendo as
 * antigas, e por isso:
 *
 *   "Plano e modulos" da APOLLOSAT .... NF-e CONTRATADO, R$ 49,90
 *   emitir uma nota .................. "nao contratada para esta empresa"
 *
 * Duas respostas contraditorias sobre o MESMO fato, e a errada era a que
 * decidia. E o motivo de `fiscal_notes` estar em ZERO no sistema inteiro: nao
 * era falta de uso, era impossibilidade — ninguem conseguia emitir.
 *
 * Achado em 14/09/2026, ao responder "onde se habilitam os modulos".
 *
 * ─── O que muda de semantica, e nao so de tabela ──────────────────────
 *
 * O legado exigia `package_id`; o novo aceita `pacote_id` NULO, que significa
 * AVULSO — paga por nota, sem franquia. Traduzir isso como franquia zero e
 * mais nada faria toda empresa avulsa cair em `franquia_esgotada` na primeira
 * nota, que e o oposto do que ela contratou. Por isso o avulso vira franquia 0
 * COM excedente admitido: cada nota sai, e cada uma e cobrada.
 *
 * `valor_negociado` da assinatura NAO entra aqui: ele e o preco da
 * MENSALIDADE, e esta funcao so decide se PODE emitir e quantas cabem na
 * franquia. Misturar os dois faria desconto virar franquia.
 */
export async function contratoVigente(tenantId: bigint, _agora = new Date()) {
  const assinatura = await prisma.tenant_assinaturas.findFirst({
    where: { tenant_id: tenantId, modulo: 'nfe', status: 'ativo' },
    orderBy: { id: 'desc' },
  })
  if (!assinatura) return null

  const pacote = assinatura.pacote_id
    ? await prisma.catalogo_pacotes.findUnique({ where: { id: assinatura.pacote_id } })
    : null

  // O CNPJ sai do CADASTRO da empresa, e nao mais de uma copia congelada no
  // contrato. `tenant_assinaturas` e generica (serve aos seis modulos) e nao
  // carrega CNPJ — e congelar o do dia da venda nunca foi defensavel para a
  // nota em si: quem valida a NFS-e e a prefeitura, contra o CNPJ ATUAL do
  // emitente. Nenhum valor se perde na troca: `fiscal_contracts` esta vazia.
  const empresa = await prisma.tenants.findUnique({
    where: { id: tenantId },
    select: { cnpj: true },
  })

  const contrato = {
    id: assinatura.id,
    cnpj: empresa?.cnpj ?? '',
    inicio: assinatura.inicio,
    fim: assinatura.fim,
  }

  if (!pacote) {
    // Avulso: sem franquia, e cada nota entra como excedente. `valor_excedente`
    // precisa ser um NUMERO (e nao null) porque e ele que diz "admite
    // excedente" — com null, a primeira nota seria recusada.
    return {
      contrato,
      pacote: {
        id: assinatura.id,
        nome: 'NF-e avulsa',
        notas_incluidas: 0,
        valor_excedente: await valorAvulsoDeNfe(),
      },
    }
  }

  return {
    contrato,
    pacote: {
      id: pacote.id,
      nome: pacote.nome,
      // `franquia` no catalogo novo e o que `notas_incluidas` era no legado.
      notas_incluidas: pacote.franquia,
      valor_excedente: pacote.valor_excedente === null ? null : Number(pacote.valor_excedente),
    },
  }
}

/**
 * Quanto custa a nota de quem esta no avulso.
 *
 * Sai do pacote avulso do catalogo (`valor_avulso`), que e onde o preco por
 * nota e mantido. Nao achando, devolve 0 — que ainda ADMITE a emissao, porque
 * o que a empresa contratou foi "pagar por nota". Recusar por nao saber o
 * preco puniria o cliente por uma lacuna de cadastro nossa.
 */
async function valorAvulsoDeNfe(): Promise<number> {
  const avulso = await prisma.catalogo_pacotes.findFirst({
    where: { modulo: 'nfe', status: 'ativo', valor_avulso: { not: null } },
    orderBy: { id: 'asc' },
    select: { valor_avulso: true },
  })
  return avulso?.valor_avulso === null || avulso?.valor_avulso === undefined
    ? 0
    : Number(avulso.valor_avulso)
}

export async function usoDoPeriodo(tenantId: bigint, periodo = periodoAtual()): Promise<number> {
  return prisma.fiscal_notes.count({
    where: { tenant_id: tenantId, periodo, status: { in: STATUS_QUE_CONSOMEM } },
  })
}

/**
 * Responde se a empresa pode emitir agora, e o que falta quando nao pode.
 * Nao faz chamada externa: e consulta de estado, usada tanto pela tela de
 * status quanto como porteira antes de cada emissao.
 */
export async function avaliar(tenantId: bigint, agora = new Date()): Promise<Avaliacao> {
  const vigente = await contratoVigente(tenantId, agora)
  if (!vigente || !vigente.pacote) {
    return {
      pode: false,
      motivo: 'sem_contrato',
      mensagem: 'Emissão de nota fiscal não contratada para esta empresa.',
      uso: 0,
      proximaExcedente: false,
    }
  }

  const { contrato, pacote } = vigente
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
  const inicio = new Date(contrato.inicio)
  const fim = contrato.fim ? new Date(contrato.fim) : null
  const dados = {
    contrato: { id: contrato.id, cnpj: contrato.cnpj, inicio: contrato.inicio, fim: contrato.fim },
    pacote: {
      id: pacote.id,
      nome: pacote.nome,
      notas_incluidas: pacote.notas_incluidas,
      valor_excedente: pacote.valor_excedente === null ? null : Number(pacote.valor_excedente),
    },
  }

  if (hoje < new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate())) {
    return {
      ...dados, pode: false, motivo: 'contrato_vencido', uso: 0, proximaExcedente: false,
      mensagem: `Contrato do pacote ${pacote.nome} comeca em ${contrato.inicio.toISOString().slice(0, 10)}.`,
    }
  }
  if (fim && hoje > new Date(fim.getFullYear(), fim.getMonth(), fim.getDate())) {
    return {
      ...dados, pode: false, motivo: 'contrato_vencido', uso: 0, proximaExcedente: false,
      mensagem: `Contrato do pacote ${pacote.nome} encerrou em ${fim.toISOString().slice(0, 10)}.`,
    }
  }

  const uso = await usoDoPeriodo(tenantId, periodoAtual(agora))
  const estourou = uso >= pacote.notas_incluidas
  const admiteExcedente = pacote.valor_excedente !== null

  if (estourou && !admiteExcedente) {
    return {
      ...dados, pode: false, motivo: 'franquia_esgotada', uso, proximaExcedente: false,
      mensagem: `Franquia do pacote ${pacote.nome} esgotada (${uso}/${pacote.notas_incluidas} neste mês). Este pacote não admite excedente.`,
    }
  }

  const config = await prisma.fiscal_settings.findUnique({ where: { tenant_id: tenantId } })
  if (!config || (!config.municipal_service_id && !config.municipal_service_code) || !config.municipal_service_name) {
    return {
      ...dados, pode: false, motivo: 'sem_configuracao', uso, proximaExcedente: estourou,
      mensagem: 'Dados fiscais incompletos: informe o serviço municipal (id ou código) e o nome do serviço.',
    }
  }

  // O CaptureServices manda o prestador em cada chamada, entao a inscricao
  // municipal e obrigatoria antes da primeira emissao — descobrir isso na hora
  // de emitir custaria uma nota recusada.
  if (provedorDe(config.provider) === 'captureservices') {
    if (!config.municipal_service_code && !config.municipal_service_id) {
      return {
        ...dados, pode: false, motivo: 'sem_configuracao', uso, proximaExcedente: estourou,
        mensagem: 'O CaptureServices exige o código do serviço municipal.',
      }
    }
    if (!(config.inscricao_municipal ?? '').trim()) {
      return {
        ...dados, pode: false, motivo: 'sem_configuracao', uso, proximaExcedente: estourou,
        mensagem: 'Informe a inscricao municipal do emitente: o CaptureServices a exige em toda emissão.',
      }
    }
  }

  return { ...dados, pode: true, uso, proximaExcedente: estourou }
}

export interface PedidoDeNota {
  tenantId: bigint
  /** Fatura do RASTOR. Quando ela ja tem cobranca no Asaas, a nota amarra nela. */
  invoiceId?: bigint | null
  clientId?: bigint | null
  valor?: number
  descricaoServico?: string
  observacoes?: string
}

export interface ResultadoEmissao {
  emitida: boolean
  notaId?: bigint
  status?: string
  motivo?: MotivoRecusa
  mensagem?: string
  excedente?: boolean
}

/**
 * Pede a nota ao provedor e guarda o resultado.
 *
 * A linha em fiscal_notes nasce ANTES da chamada externa, como no gate de SMS:
 * se a rede cair no meio, o pedido nao pode sumir sem rastro — do lado da
 * prefeitura a nota pode ter saido, e alguem precisa conseguir descobrir isso
 * depois em vez de emitir a segunda.
 */
export async function emitir(pedido: PedidoDeNota, agora = new Date()): Promise<ResultadoEmissao> {
  const { tenantId } = pedido

  const avaliacao = await avaliar(tenantId, agora)
  if (!avaliacao.pode) {
    return { emitida: false, motivo: avaliacao.motivo, mensagem: avaliacao.mensagem }
  }

  const config = await prisma.fiscal_settings.findUniqueOrThrow({ where: { tenant_id: tenantId } })
  const provedor = provedorDe(config.provider)

  // Credencial do provedor primeiro: e problema de CONFIGURACAO, e vem com
  // `motivo` que a tela usa para mandar o operador ao lugar certo. Cobrar o
  // valor antes disso responderia "informe o valor" a quem, na verdade, ainda
  // nao tem por onde emitir.
  const asaas = provedor === 'asaas' ? await servicoAsaas(tenantId) : null
  if (provedor === 'asaas' && !asaas) {
    return {
      emitida: false,
      motivo: 'sem_provedor',
      mensagem: 'Integração Asaas não configurada: sem ela não ha por onde emitir a nota.',
    }
  }
  if (provedor === 'captureservices' && !(await carregarConfigCapture(tenantId))) {
    return {
      emitida: false,
      motivo: 'sem_provedor',
      mensagem: 'Integração CaptureServices não configurada: informe usuário e senha do portal em Integrações.',
    }
  }

  const { valor, clientId, invoiceId, chargeId } = await dadosDaFatura(pedido)
  if (valor <= 0) {
    return { emitida: false, mensagem: 'Valor da nota precisa ser maior que zero.' }
  }

  const competencia = new Date(agora)
  competencia.setDate(competencia.getDate() + (config.dias_para_emitir ?? 0))

  const descricao = pedido.descricaoServico?.trim()
    || config.descricao_servico?.trim()
    || config.municipal_service_name
    || 'Prestacao de servico'

  const nota = await prisma.fiscal_notes.create({
    data: {
      tenant_id: tenantId,
      client_id: clientId,
      invoice_id: invoiceId,
      provider: provedor,
      status: 'pendente',
      valor,
      deducoes: config.deducoes ?? 0,
      descricao_servico: descricao,
      competencia,
      excedente: avaliacao.proximaExcedente ? 1 : 0,
      periodo: periodoAtual(agora),
      created_at: agora,
      updated_at: agora,
    },
  })

  const comum = { notaId: nota.id, excedente: avaliacao.proximaExcedente }

  if (provedor === 'captureservices') {
    const r = await emitirCapture({
      tenantId,
      notaId: nota.id,
      cnpjEmitente: (avaliacao.contrato?.cnpj ?? '').replace(/\D/g, ''),
      clientId,
      valor,
      descricao,
      competencia,
      config: config as unknown as ConfigFiscalCapture,
      // dias_para_emitir > 0 vira agendamento no provedor: e o equivalente do
      // effectiveDate futuro que o Asaas aceita no proprio corpo da nota.
      agendarPara: (config.dias_para_emitir ?? 0) > 0 ? competencia.toISOString().slice(0, 10) : null,
    })

    if (!r.ok) {
      await marcarErro(nota.id, r.mensagem ?? 'Falha na emissao.')
      logger.warn({ evento: 'nfse_falha', provedor, tenant_id: String(tenantId), nota_id: String(nota.id), erro: r.mensagem }, 'falha ao emitir nota fiscal')
      return { emitida: false, ...comum, mensagem: r.mensagem }
    }

    await prisma.fiscal_notes.update({
      where: { id: nota.id },
      data: {
        provider_id: r.providerId ?? null,
        status: r.status ?? 'SYNCHRONIZED',
        status_descricao: r.mensagem ?? null,
        updated_at: new Date(),
      },
    })
    return { emitida: true, ...comum, status: r.status ?? 'SYNCHRONIZED' }
  }

  const corpo = await montarCorpo({ asaas: asaas!, tenantId, clientId, chargeId, valor, descricao, competencia, config, observacoes: pedido.observacoes })
  if ('erro' in corpo) {
    await marcarErro(nota.id, corpo.erro)
    return { emitida: false, ...comum, mensagem: corpo.erro }
  }

  const r = await asaas!.createInvoice(corpo.body)
  if (!r.success || !r.data?.id) {
    const msg = r.error ?? `HTTP ${r.http_code}`
    await marcarErro(nota.id, msg)
    logger.warn({ evento: 'nfse_falha', provedor, tenant_id: String(tenantId), nota_id: String(nota.id), erro: msg }, 'falha ao emitir nota fiscal')
    return { emitida: false, ...comum, mensagem: msg }
  }

  await gravarRetorno(nota.id, r.data)
  return { emitida: true, ...comum, status: r.data.status ?? 'SCHEDULED' }
}

/**
 * De onde saem valor, cliente e cobranca. Amarrar a nota a cobranca do Asaas
 * (`payment`) e melhor do que amarrar ao cliente: a nota aparece junto do
 * pagamento no extrato e o Asaas cuida de nao emitir para cobranca cancelada.
 */
async function dadosDaFatura(pedido: PedidoDeNota) {
  let valor = pedido.valor ?? 0
  let clientId = pedido.clientId ?? null
  let chargeId: string | null = null
  const invoiceId = pedido.invoiceId ?? null

  if (invoiceId) {
    const fatura = await prisma.invoices.findFirst({
      where: { id: invoiceId, tenant_id: pedido.tenantId },
      select: { valor: true, client_id: true, provider: true, provider_id: true },
    })
    if (fatura) {
      if (!valor) valor = Number(fatura.valor)
      if (!clientId) clientId = fatura.client_id
      if (fatura.provider === 'asaas' && fatura.provider_id) chargeId = fatura.provider_id
    }
  }

  return { valor, clientId, invoiceId, chargeId }
}

interface ArgsCorpo {
  asaas: AsaasService
  tenantId: bigint
  clientId: bigint | null
  chargeId: string | null
  valor: number
  descricao: string
  competencia: Date
  config: { municipal_service_id: string | null; municipal_service_code: string | null; municipal_service_name: string | null; aliquota_iss: unknown; iss_retido: number; deducoes: unknown; observacoes: string | null }
  observacoes?: string
}

async function montarCorpo(a: ArgsCorpo): Promise<{ body: Record<string, unknown> } | { erro: string }> {
  const body: Record<string, unknown> = {
    serviceDescription: a.descricao,
    observations: a.observacoes ?? a.config.observacoes ?? '',
    value: a.valor,
    deductions: Number(a.config.deducoes ?? 0),
    effectiveDate: a.competencia.toISOString().slice(0, 10),
    municipalServiceName: a.config.municipal_service_name,
    taxes: {
      retainIss: a.config.iss_retido === 1,
      iss: Number(a.config.aliquota_iss ?? 0),
      pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0,
    },
  }

  // A prefeitura que publica lista exige o id dela; a que nao publica, o
  // codigo digitado. Mandar os dois nao ajuda e pode conflitar.
  if (a.config.municipal_service_id) body.municipalServiceId = a.config.municipal_service_id
  else if (a.config.municipal_service_code) body.municipalServiceCode = a.config.municipal_service_code

  if (a.chargeId) {
    body.payment = a.chargeId
    return { body }
  }

  if (!a.clientId) return { erro: 'Nota avulsa precisa de um cliente: informe client_id ou uma fatura com cliente.' }

  const customer = await resolverCustomer(a.asaas, a.tenantId, a.clientId)
  if (!customer.customerId) {
    return { erro: customer.error ?? 'Nao foi possivel identificar o cliente no gateway.' }
  }
  body.customer = customer.customerId
  return { body }
}

async function marcarErro(notaId: bigint, erro: string): Promise<void> {
  await prisma.fiscal_notes.update({
    where: { id: notaId },
    data: { status: 'ERROR', erro, updated_at: new Date() },
  })
}

async function gravarRetorno(notaId: bigint, nf: AsaasInvoice): Promise<void> {
  await prisma.fiscal_notes.update({
    where: { id: notaId },
    data: {
      provider_id: nf.id ?? null,
      status: nf.status ?? 'SCHEDULED',
      status_descricao: nf.statusDescription ?? null,
      numero: nf.number ?? null,
      rps_serie: nf.rpsSerie ?? null,
      rps_numero: nf.rpsNumber ?? null,
      codigo_verificacao: nf.validationCode ?? null,
      pdf_url: nf.pdfUrl ?? null,
      xml_url: nf.xmlUrl ?? null,
      erro: nf.status === 'ERROR' ? (nf.statusDescription ?? 'Recusada pela prefeitura') : null,
      updated_at: new Date(),
    },
  })
}

/**
 * CNPJ do emitente. O CaptureServices identifica a equipe por ele.
 *
 * Saia do `fiscal_contracts` ate 14/09/2026, com o argumento de que "a nota sai
 * sob o que foi contratado". O argumento caiu junto com a tabela, que esta
 * vazia desde a migracao da v6.5.0 — e ele nunca foi bom para a NOTA: quem
 * valida a NFS-e e a prefeitura, contra o CNPJ ATUAL do emitente. Emitir sob um
 * CNPJ antigo produziria nota recusada, ou pior, aceita no lugar errado.
 */
async function cnpjDoContrato(tenantId: bigint): Promise<string | null> {
  const empresa = await prisma.tenants.findUnique({
    where: { id: tenantId },
    select: { cnpj: true },
  })
  const cnpj = (empresa?.cnpj ?? '').replace(/\D/g, '')
  return cnpj || null
}

/** Relê a nota no provedor e atualiza o que mudou (numero, PDF, status). */
export async function sincronizar(tenantId: bigint, notaId: bigint): Promise<{ sincronizada: boolean; status?: string; mensagem?: string }> {
  const nota = await prisma.fiscal_notes.findFirst({ where: { id: notaId, tenant_id: tenantId } })
  if (!nota) return { sincronizada: false, mensagem: 'Nota não encontrada.' }
  if (!nota.provider_id) return { sincronizada: false, status: nota.status, mensagem: 'Nota sem id no provedor: não chegou a ser criada.' }

  // A nota carrega o provedor que a emitiu: trocar o provedor da empresa nao
  // pode fazer as notas antigas serem consultadas no lugar errado.
  if (provedorDe(nota.provider) === 'captureservices') {
    const cnpj = await cnpjDoContrato(tenantId)
    if (!cnpj) return { sincronizada: false, status: nota.status, mensagem: 'Sem contrato fiscal ativo: não ha CNPJ emitente para consultar.' }

    const r = await sincronizarCapture(tenantId, cnpj, nota.provider_id)
    if (!r.ok) return { sincronizada: false, status: nota.status, mensagem: r.mensagem }

    await prisma.fiscal_notes.update({
      where: { id: nota.id },
      data: {
        status: r.status ?? nota.status,
        status_descricao: r.mensagem ?? null,
        ...(r.numero ? { numero: r.numero } : {}),
        ...(r.codigoVerificacao ? { codigo_verificacao: r.codigoVerificacao } : {}),
        ...(r.pdfUrl ? { pdf_url: r.pdfUrl } : {}),
        ...(r.xmlUrl ? { xml_url: r.xmlUrl } : {}),
        erro: r.status === 'ERROR' ? (r.mensagem ?? 'Recusada pela prefeitura') : null,
        updated_at: new Date(),
      },
    })
    return { sincronizada: true, status: r.status ?? nota.status }
  }

  const asaas = await servicoAsaas(tenantId)
  if (!asaas) return { sincronizada: false, mensagem: 'Integração Asaas não configurada.' }

  const r = await asaas.getInvoice(nota.provider_id)
  if (!r.success || !r.data) return { sincronizada: false, mensagem: r.error ?? `HTTP ${r.http_code}` }

  await gravarRetorno(nota.id, r.data)
  return { sincronizada: true, status: r.data.status ?? nota.status }
}

export async function cancelar(tenantId: bigint, notaId: bigint, motivo: string): Promise<{ cancelada: boolean; status?: string; mensagem?: string }> {
  const nota = await prisma.fiscal_notes.findFirst({ where: { id: notaId, tenant_id: tenantId } })
  if (!nota) return { cancelada: false, mensagem: 'Nota não encontrada.' }
  if (!nota.provider_id) return { cancelada: false, mensagem: 'Nota sem id no provedor: não ha o que cancelar.' }

  if (provedorDe(nota.provider) === 'captureservices') {
    const cnpj = await cnpjDoContrato(tenantId)
    if (!cnpj) return { cancelada: false, mensagem: 'Sem contrato fiscal ativo: não ha CNPJ emitente para cancelar.' }

    const r = await cancelarCapture(tenantId, cnpj, nota.provider_id)
    if (!r.ok) return { cancelada: false, mensagem: r.mensagem }

    await prisma.fiscal_notes.update({
      where: { id: nota.id },
      data: {
        status: r.status ?? 'PROCESSING_CANCELLATION',
        status_descricao: r.mensagem ?? null,
        motivo_cancelamento: motivo,
        cancelada_em: new Date(),
        updated_at: new Date(),
      },
    })
    // Mesma regra do Asaas: cancelar NAO devolve a nota para a franquia.
    return { cancelada: true, status: r.status ?? 'PROCESSING_CANCELLATION' }
  }

  const asaas = await servicoAsaas(tenantId)
  if (!asaas) return { cancelada: false, mensagem: 'Integração Asaas não configurada.' }

  const r = await asaas.cancelInvoice(nota.provider_id)
  if (!r.success) return { cancelada: false, mensagem: r.error ?? `HTTP ${r.http_code}` }

  await prisma.fiscal_notes.update({
    where: { id: nota.id },
    data: {
      status: r.data?.status ?? 'PROCESSING_CANCELLATION',
      status_descricao: r.data?.statusDescription ?? null,
      motivo_cancelamento: motivo,
      cancelada_em: new Date(),
      updated_at: new Date(),
    },
  })

  // A nota cancelada CONTINUA consumindo a franquia: a emissao aconteceu, a
  // prefeitura processou, e o custo do pacote foi gasto. Devolver o credito
  // aqui abriria a porta para emitir e cancelar sem limite.
  return { cancelada: true, status: r.data?.status ?? 'PROCESSING_CANCELLATION' }
}

/** Antecipa a emissao de uma nota agendada para data futura. */
export async function autorizar(tenantId: bigint, notaId: bigint): Promise<{ autorizada: boolean; status?: string; mensagem?: string }> {
  const nota = await prisma.fiscal_notes.findFirst({ where: { id: notaId, tenant_id: tenantId } })
  if (!nota) return { autorizada: false, mensagem: 'Nota não encontrada.' }
  if (!nota.provider_id) return { autorizada: false, mensagem: 'Nota sem id no provedor.' }

  const asaas = await servicoAsaas(tenantId)
  if (!asaas) return { autorizada: false, mensagem: 'Integração Asaas não configurada.' }

  const r = await asaas.authorizeInvoice(nota.provider_id)
  if (!r.success) return { autorizada: false, mensagem: r.error ?? `HTTP ${r.http_code}` }

  await gravarRetorno(nota.id, r.data ?? {})
  return { autorizada: true, status: r.data?.status ?? 'AUTHORIZED' }
}

/**
 * Aplica um evento INVOICE_* do webhook. Identifica a nota pelo id do
 * provedor, entao vale mesmo para nota emitida fora do RASTOR — nesse caso
 * nao ha o que atualizar e o evento e ignorado sem erro.
 */
export async function aplicarEventoWebhook(nf: AsaasInvoice): Promise<{ atualizada: boolean }> {
  if (!nf.id) return { atualizada: false }
  const nota = await prisma.fiscal_notes.findFirst({ where: { provider: 'asaas', provider_id: nf.id } })
  if (!nota) return { atualizada: false }
  await gravarRetorno(nota.id, nf)
  return { atualizada: true }
}
