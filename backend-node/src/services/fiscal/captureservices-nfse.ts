/**
 * Emissao de NFS-e pelo CaptureServices.
 *
 * Este arquivo e o adaptador: traduz o pedido do RASTOR para os 17 campos
 * planos que a operacao `eNFSe` espera, e traduz o retorno — uma string — de
 * volta para as colunas de fiscal_notes.
 *
 * ─── O que muda em relacao ao Asaas ──────────────────────────────────
 * O Asaas guarda o cadastro do prestador e devolve um objeto com status,
 * numero e PDF. O CaptureServices nao guarda nada e nao devolve objeto: cada
 * chamada carrega prestador, inscricao municipal e os quatro tributos
 * federais, e a resposta e texto livre.
 *
 * A consequencia pratica esta no status. Emissao bem-sucedida aqui NAO
 * significa nota autorizada: significa que o pedido entrou. Por isso a nota
 * nasce SYNCHRONIZED ("na prefeitura") e so vira AUTHORIZED quando
 * `NFSe_ST` confirmar. Marcar AUTHORIZED na hora seria dizer ao operador que
 * o documento existe antes de a prefeitura ter dito isso.
 *
 * A franquia do pacote nao passa por aqui: quem decide se cabe mais uma nota
 * e `avaliar()` em nfse-service, igual para os dois provedores.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { abrirSessao, invalidarSessao } from './captureservices-gateway.js'
import {
  emitirNfse, emitirNfse2026, agendarNfse, consultarStatus, cancelarNfse,
  type DadosEmissao, type CaptureResposta,
} from './captureservices-client.js'

/** Campos de fiscal_settings que a emissao le. */
export interface ConfigFiscalCapture {
  municipal_service_code: string | null
  municipal_service_id: string | null
  municipal_service_name: string | null
  inscricao_municipal: string | null
  tributacao_rps: string
  aliquota_iss: unknown
  aliquota_pis: unknown
  aliquota_cofins: unknown
  aliquota_csll: unknown
  aliquota_ir: unknown
  aliquota_ibs: unknown
  aliquota_cbs: unknown
  layout_2026: number
  deducoes: unknown
  email_notificacao: string | null
  observacoes: string | null
}

const n = (v: unknown): number => {
  const x = Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}

/**
 * Mapeia o texto de status do provedor para o vocabulario ja usado na tela.
 *
 * O servico nao publica a lista de status, entao o reconhecimento e por
 * palavra. O default deliberado e SYNCHRONIZED — "ainda na prefeitura" — e
 * nao AUTHORIZED: diante de um texto desconhecido, dizer que a nota saiu e o
 * unico erro que faz alguem parar de acompanhar.
 */
export function mapearStatus(texto: string): string {
  const t = texto.trim().toLowerCase()
  if (!t) return 'SYNCHRONIZED'
  if (/cancelamento negad|cancelamento recusad/.test(t)) return 'CANCELLATION_DENIED'
  if (/cancelad|cancelled|canceled/.test(t)) return 'CANCELED'
  if (/cancelando|processando cancel/.test(t)) return 'PROCESSING_CANCELLATION'
  if (/rejeitad|recusad|erro|error|falha|invalid/.test(t)) return 'ERROR'
  if (/autorizad|emitid|aprovad|concluid|sucesso|processad/.test(t)) return 'AUTHORIZED'
  if (/agendad|scheduled/.test(t)) return 'SCHEDULED'
  return 'SYNCHRONIZED'
}

/** Primeiro valor presente entre varias chaves possiveis do retorno. */
function campo(dados: Record<string, unknown> | undefined, ...chaves: string[]): string | null {
  if (!dados) return null
  for (const chave of chaves) {
    for (const [k, v] of Object.entries(dados)) {
      if (k.toLowerCase() === chave.toLowerCase() && v !== null && v !== undefined && String(v).trim()) {
        return String(v).trim()
      }
    }
  }
  return null
}

/**
 * Identificador da nota no provedor.
 *
 * Quando o retorno e estruturado, sai de um campo conhecido. Quando e texto
 * solto, so vale como id se for uma unica palavra — uma frase e mensagem, nao
 * protocolo, e gravar frase como id quebraria a consulta de status depois.
 */
export function extrairProtocolo(r: CaptureResposta): string | null {
  const doObjeto = campo(r.dados, 'id', 'sID', 'protocolo', 'protocol', 'idNota', 'nota', 'chave', 'chaveNF')
  if (doObjeto) return doObjeto

  const t = r.texto.trim()
  if (t && t.length <= 100 && !/\s/.test(t)) return t
  return null
}

export interface PedidoCapture {
  tenantId: bigint
  notaId: bigint
  /** CNPJ do contrato fiscal — o documento sob o qual o servico foi vendido. */
  cnpjEmitente: string
  clientId: bigint | null
  valor: number
  descricao: string
  competencia: Date
  config: ConfigFiscalCapture
  /** Quando preenchida e futura, a nota e agendada em vez de emitida agora. */
  agendarPara?: string | null
}

export interface ResultadoCapture {
  ok: boolean
  status?: string
  providerId?: string | null
  mensagem?: string
}

/** Monta o corpo e chama a operacao de emissao apropriada. */
export async function emitirCapture(p: PedidoCapture): Promise<ResultadoCapture> {
  const { config } = p

  const codigoServico = (config.municipal_service_code ?? config.municipal_service_id ?? '').trim()
  if (!codigoServico) {
    return { ok: false, mensagem: 'Código do serviço municipal ausente: o CaptureServices exige sCodigoServico.' }
  }

  const inscricao = (config.inscricao_municipal ?? '').trim()
  if (!inscricao) {
    return { ok: false, mensagem: 'Inscricao municipal ausente: o CaptureServices exige sIM para identificar o prestador.' }
  }

  const tomador = await carregarTomador(p.tenantId, p.clientId)
  if ('erro' in tomador) return { ok: false, mensagem: tomador.erro }

  const r = await abrirSessao(p.tenantId, p.cnpjEmitente)
  if (!r.sessao) return { ok: false, mensagem: r.erro ?? 'Falha ao autenticar no CaptureServices.' }

  const dados: DadosEmissao = {
    acesso: r.sessao.acesso,
    cn: p.cnpjEmitente,
    nome: tomador.nome,
    prestador: p.cnpjEmitente,
    inscricaoMunicipal: inscricao,
    tomador: tomador.documento,
    valor: p.valor,
    codigoServico,
    aliquota: n(config.aliquota_iss),
    valorDeducao: n(config.deducoes),
    tributacaoRps: (config.tributacao_rps ?? 'T').trim() || 'T',
    descricao: p.descricao,
    cofins: n(config.aliquota_cofins),
    pis: n(config.aliquota_pis),
    csll: n(config.aliquota_csll),
    ir: n(config.aliquota_ir),
    email: (config.email_notificacao ?? '').trim() || tomador.email,
    ibs: n(config.aliquota_ibs),
    cbs: n(config.aliquota_cbs),
  }

  const agendada = p.agendarPara ?? null
  const resposta = agendada
    ? await agendarNfse(r.sessao.config, { ...dados, dataAgendamento: agendada })
    : config.layout_2026 === 1
      ? await emitirNfse2026(r.sessao.config, dados)
      : await emitirNfse(r.sessao.config, dados)

  if (!resposta.ok) {
    // Recusa pode ser chave de acesso vencida. Derrubar a sessao faz a proxima
    // tentativa reautenticar em vez de repetir o mesmo erro ate o TTL expirar.
    invalidarSessao(p.tenantId)
    logger.warn({
      evento: 'captureservices_emissao_falhou',
      tenant_id: String(p.tenantId), nota_id: String(p.notaId), erro: resposta.erro,
    }, 'CaptureServices recusou a emissao')
    return { ok: false, mensagem: resposta.erro ?? 'CaptureServices recusou a emissão.' }
  }

  return {
    ok: true,
    // Agendada fica SCHEDULED; emitida agora fica "na prefeitura" ate NFSe_ST
    // confirmar. Nenhuma das duas nasce AUTHORIZED.
    status: agendada ? 'SCHEDULED' : 'SYNCHRONIZED',
    providerId: extrairProtocolo(resposta),
    mensagem: resposta.texto.slice(0, 500),
  }
}

/** Rele a nota no provedor (NFSe_ST) e devolve o que mudou. */
export async function sincronizarCapture(
  tenantId: bigint, cnpjEmitente: string, providerId: string
): Promise<ResultadoCapture & { numero?: string | null; codigoVerificacao?: string | null; pdfUrl?: string | null; xmlUrl?: string | null }> {
  const r = await abrirSessao(tenantId, cnpjEmitente)
  if (!r.sessao) return { ok: false, mensagem: r.erro ?? 'Falha ao autenticar no CaptureServices.' }

  const resposta = await consultarStatus(r.sessao.config, r.sessao.acesso, r.sessao.teamId, providerId)
  if (!resposta.ok) {
    invalidarSessao(tenantId)
    return { ok: false, mensagem: resposta.erro ?? 'Falha ao consultar o status da nota.' }
  }

  const textoStatus = campo(resposta.dados, 'status', 'situacao', 'situation') ?? resposta.texto

  return {
    ok: true,
    status: mapearStatus(textoStatus),
    mensagem: resposta.texto.slice(0, 500),
    numero: campo(resposta.dados, 'numero', 'number', 'numeroNFSe', 'nf'),
    codigoVerificacao: campo(resposta.dados, 'codigoVerificacao', 'validationCode', 'verificacao'),
    pdfUrl: campo(resposta.dados, 'pdf', 'pdfUrl', 'linkPdf', 'urlPdf'),
    xmlUrl: campo(resposta.dados, 'xml', 'xmlUrl', 'linkXml', 'urlXml'),
  }
}

/** Pede o cancelamento (NFSe_C). O provedor processa de forma assincrona. */
export async function cancelarCapture(
  tenantId: bigint, cnpjEmitente: string, providerId: string
): Promise<ResultadoCapture> {
  const r = await abrirSessao(tenantId, cnpjEmitente)
  if (!r.sessao) return { ok: false, mensagem: r.erro ?? 'Falha ao autenticar no CaptureServices.' }

  const resposta = await cancelarNfse(r.sessao.config, r.sessao.acesso, r.sessao.teamId, providerId)
  if (!resposta.ok) {
    invalidarSessao(tenantId)
    return { ok: false, mensagem: resposta.erro ?? 'CaptureServices recusou o cancelamento.' }
  }

  const status = mapearStatus(resposta.texto)
  return {
    ok: true,
    // Confirmacao imediata e rara: o normal e o pedido entrar e a prefeitura
    // decidir depois.
    status: status === 'CANCELED' ? 'CANCELED' : 'PROCESSING_CANCELLATION',
    mensagem: resposta.texto.slice(0, 500),
  }
}

/**
 * Dados do tomador. Sem CPF/CNPJ a prefeitura nao aceita a nota, entao a
 * recusa acontece aqui — antes de gastar uma emissao do pacote.
 */
async function carregarTomador(
  tenantId: bigint, clientId: bigint | null
): Promise<{ nome: string; documento: string; email: string } | { erro: string }> {
  if (!clientId) {
    return { erro: 'Nota do CaptureServices precisa de um cliente: informe client_id ou uma fatura com cliente.' }
  }

  const cliente = await prisma.clients.findFirst({
    where: { id: clientId, tenant_id: tenantId },
    select: { nome: true, cpf_cnpj: true, email: true },
  })
  if (!cliente) return { erro: 'Cliente da nota nao encontrado nesta empresa.' }

  const documento = (cliente.cpf_cnpj ?? '').replace(/\D/g, '')
  if (documento.length !== 11 && documento.length !== 14) {
    return { erro: `Cliente ${cliente.nome} esta sem CPF/CNPJ valido: a prefeitura exige o documento do tomador.` }
  }

  return { nome: cliente.nome, documento, email: (cliente.email ?? '').trim() }
}
