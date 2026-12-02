/**
 * CaptureServices (Webviewer / portalenfse.com.br) — webservice ASMX de NFS-e.
 *
 * Contrato: SOAP 1.1 sobre https://portalenfse.com.br/captureservices.asmx,
 * namespace http://tempuri.org/. Toda operacao recebe e devolve string, e o
 * retorno vem embrulhado num no `<OperacaoResult>`.
 *
 * ─── O que este arquivo assume, e por que ────────────────────────────
 * O WSDL declara TUDO como string: nao ha tipo, nao ha enum, nao ha erro
 * estruturado. Uma recusa da prefeitura e uma string dentro de um HTTP 200.
 * Por isso `interpretar()` existe: sem ele, toda falha de emissao viraria
 * "sucesso" com um texto de erro guardado como se fosse protocolo.
 *
 * O servico tambem nao promete um formato de resposta. Na pratica devolve
 * JSON, XML ou texto solto conforme a operacao, entao a leitura e tolerante:
 * tenta JSON, tenta XML, e cai para o texto cru. O que NAO se faz e adivinhar
 * sucesso — na duvida, o texto volta inteiro para quem chamou decidir.
 */

import { httpRequest } from '../http-client.js'
import { logger } from '../../utils/logger.js'

export const CAPTURE_ENDPOINT_PADRAO = 'https://portalenfse.com.br/captureservices.asmx'
const NAMESPACE = 'http://tempuri.org/'

export interface CaptureConfig {
  endpoint?: string
  usuario: string
  senha: string
  /** Timeout por chamada. Emissao sincrona com prefeitura e lenta. */
  timeoutSec?: number
  verifyTls?: boolean
}

export interface CaptureResposta {
  ok: boolean
  /** Conteudo do no OperacaoResult, ja desembrulhado. */
  texto: string
  /** Quando o retorno era JSON ou XML reconhecivel. */
  dados?: Record<string, unknown>
  erro?: string
  httpCode: number
}

/** Escapa texto para dentro de um no XML (equivale ao SecurityElement.Escape do exemplo C#). */
export function escaparXml(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function desescaparXml(valor: string): string {
  return valor
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&')
}

/**
 * Monta o envelope SOAP 1.1. A ordem dos parametros e preservada: o ASMX
 * classico casa os nos por posicao quando o nome nao bate, e trocar a ordem
 * silenciosamente troca o valor de um campo pelo de outro.
 */
export function montarEnvelope(operacao: string, parametros: Record<string, string>): string {
  const corpo = Object.entries(parametros)
    .map(([chave, valor]) => `<${chave}>${escaparXml(valor ?? '')}</${chave}>`)
    .join('')

  return `<?xml version="1.0" encoding="utf-8"?>` +
    `<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` +
    ` xmlns:xsd="http://www.w3.org/2001/XMLSchema"` +
    ` xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">` +
    `<soap:Body><${operacao} xmlns="${NAMESPACE}">${corpo}</${operacao}></soap:Body>` +
    `</soap:Envelope>`
}

/** Extrai o conteudo de `<OperacaoResult>`, ignorando prefixo de namespace. */
export function extrairResultado(xml: string, operacao: string): string | null {
  const alvo = `${operacao}Result`
  const re = new RegExp(`<(?:[\\w.-]+:)?${alvo}[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${alvo}>`, 'i')
  const m = re.exec(xml)
  if (!m) return null

  const cru = m[1] ?? ''
  // CDATA passa direto; o resto vem escapado pelo servidor.
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(cru)
  return cdata ? (cdata[1] ?? '') : desescaparXml(cru).trim()
}

/** Extrai `<faultstring>` de um SOAP Fault, quando a falha veio pelo protocolo. */
function extrairFault(xml: string): string | null {
  const m = /<(?:[\w.-]+:)?(?:faultstring|Text)[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?(?:faultstring|Text)>/i.exec(xml)
  return m?.[1] ? desescaparXml(m[1]).trim() : null
}

/**
 * Decide se a string de retorno e sucesso ou recusa.
 *
 * O servico nao tem codigo de erro: sinaliza falha escrevendo. Reconhecer isso
 * por palavra e fragil, mas a alternativa — tratar toda resposta como sucesso —
 * grava recusa da prefeitura como se fosse nota emitida, que e pior. Na duvida
 * o texto volta inteiro e o chamador decide.
 */
const MARCAS_DE_ERRO = [
  'erro', 'error', 'falha', 'fail', 'invalid', 'invalido', 'inválido',
  'nao autorizado', 'não autorizado', 'unauthorized', 'negad', 'recusad',
  'rejeitad', 'reject', 'exception', 'nao encontrado', 'não encontrado',
]

export function pareceErro(texto: string): boolean {
  const t = texto.trim().toLowerCase()
  if (!t) return true
  // "0" e "false" sozinhos sao a forma curta de recusa deste servico.
  if (t === '0' || t === 'false' || t === 'null') return true
  return MARCAS_DE_ERRO.some((marca) => t.includes(marca))
}

function interpretar(texto: string): { dados?: Record<string, unknown> } {
  const t = texto.trim()
  if (!t) return {}

  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const j = JSON.parse(t) as unknown
      if (j && typeof j === 'object') {
        return { dados: Array.isArray(j) ? { lista: j } : (j as Record<string, unknown>) }
      }
    } catch { /* nao era JSON: segue */ }
  }

  if (t.startsWith('<')) {
    const dados: Record<string, unknown> = {}
    const re = /<([\w.-]+)>([^<]*)<\/\1>/g
    let m: RegExpExecArray | null
    while ((m = re.exec(t)) !== null) {
      if (m[1]) dados[m[1]] = desescaparXml(m[2] ?? '')
    }
    if (Object.keys(dados).length) return { dados }
  }

  return {}
}

/**
 * Executa uma operacao. Nao lanca: devolve `ok:false` com o motivo, porque
 * falha de emissao e resposta esperada do negocio e precisa chegar gravavel
 * em fiscal_notes, nao como excecao no meio da transacao.
 */
export async function chamar(
  config: CaptureConfig,
  operacao: string,
  parametros: Record<string, string> = {}
): Promise<CaptureResposta> {
  const endpoint = (config.endpoint ?? '').trim() || CAPTURE_ENDPOINT_PADRAO
  const envelope = montarEnvelope(operacao, parametros)

  const r = await httpRequest('POST', endpoint, {}, [
    'Accept: text/xml',
    `SOAPAction: ${NAMESPACE}${operacao}`,
  ], config.timeoutSec ?? 60, {
    raw_body: envelope,
    content_type: 'text/xml; charset=utf-8',
    verify_tls: config.verifyTls ?? true,
  })

  const bruto = typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '')

  if (!r.success) {
    const fault = extrairFault(bruto)
    return {
      ok: false,
      texto: bruto,
      httpCode: r.http_code,
      erro: fault ?? r.error ?? `HTTP ${r.http_code}`,
    }
  }

  const resultado = extrairResultado(bruto, operacao)
  if (resultado === null) {
    const fault = extrairFault(bruto)
    return {
      ok: false,
      texto: bruto,
      httpCode: r.http_code,
      erro: fault ?? `Resposta sem ${operacao}Result.`,
    }
  }

  const { dados } = interpretar(resultado)
  const ok = !pareceErro(resultado)
  if (!ok) {
    logger.warn({ evento: 'captureservices_recusa', operacao, retorno: resultado.slice(0, 300) }, 'CaptureServices recusou a operacao')
  }

  return {
    ok,
    texto: resultado,
    httpCode: r.http_code,
    ...(dados ? { dados } : {}),
    ...(ok ? {} : { erro: resultado.slice(0, 500) }),
  }
}

// ────────────────────────────────────────────────────────────
// Operacoes usadas pelo RASTOR
//
// O catalogo tem 38 operacoes; aqui ficam as do fluxo de emissao. As demais
// (OCR, DMS, upload de arquivo) pertencem a captura de notas de terceiros,
// que nao e o que este modulo faz.
// ────────────────────────────────────────────────────────────

/** Troca usuario e senha pela chave de acesso usada em todas as demais rotinas. */
export async function auth(config: CaptureConfig): Promise<CaptureResposta> {
  return chamar(config, 'Auth', { sUser: config.usuario, sPass: config.senha })
}

/** Identificador da equipe/tenant no provedor, obtido por chave de acesso + CNPJ. */
export async function getTeamId(config: CaptureConfig, acesso: string, cnpj: string): Promise<CaptureResposta> {
  return chamar(config, 'GetTeamID', { sAccess: acesso, sCNPJ: cnpj })
}

/** Inscricao municipal cadastrada para o CNPJ. */
export async function getIm(config: CaptureConfig, cnpj: string): Promise<CaptureResposta> {
  return chamar(config, 'GetIM', { sCN: cnpj })
}

export interface DadosEmissao {
  acesso: string
  /** CNPJ do emitente, sem mascara. */
  cn: string
  /** Razao social / nome do tomador. */
  nome: string
  prestador: string
  inscricaoMunicipal: string
  /** CPF/CNPJ do tomador, sem mascara. */
  tomador: string
  valor: number
  codigoServico: string
  aliquota: number
  valorDeducao: number
  tributacaoRps: string
  descricao: string
  cofins: number
  pis: number
  csll: number
  ir: number
  email: string
  /** Reforma tributaria: presentes so no layout 2026. */
  ibs?: number
  cbs?: number
  /** Agendamento (YYYY-MM-DD). Presente so em eNFSe_Schedule. */
  dataAgendamento?: string
}

/** Valor monetario/aliquota no formato que o servico espera: ponto decimal, 2 casas. */
function num(v: number): string {
  return (Number.isFinite(v) ? v : 0).toFixed(2)
}

function camposComuns(d: DadosEmissao): Record<string, string> {
  return {
    sAccessKey: d.acesso,
    sCN: d.cn,
    sNome: d.nome,
    sPrestador: d.prestador,
    sIM: d.inscricaoMunicipal,
    sTomador: d.tomador,
    sValor: num(d.valor),
    sCodigoServico: d.codigoServico,
    sAliquota: num(d.aliquota),
    sValorDeducao: num(d.valorDeducao),
    sTributacaoRPS: d.tributacaoRps,
    sDescricaoNFSe: d.descricao,
    sCofins: num(d.cofins),
    sPis: num(d.pis),
    sCsll: num(d.csll),
    sIR: num(d.ir),
    sEmail: d.email,
  }
}

/** Emissao no layout classico. */
export async function emitirNfse(config: CaptureConfig, d: DadosEmissao): Promise<CaptureResposta> {
  return chamar(config, 'eNFSe', camposComuns(d))
}

/** Emissao no layout 2026, com os campos de IBS e CBS da reforma tributaria. */
export async function emitirNfse2026(config: CaptureConfig, d: DadosEmissao): Promise<CaptureResposta> {
  return chamar(config, 'eNFSe2026', {
    ...camposComuns(d),
    sIBS: num(d.ibs ?? 0),
    sCBS: num(d.cbs ?? 0),
  })
}

/** Emissao agendada para a data em `dataAgendamento`. */
export async function agendarNfse(config: CaptureConfig, d: DadosEmissao): Promise<CaptureResposta> {
  return chamar(config, 'eNFSe_Schedule', {
    ...camposComuns(d),
    sDT: d.dataAgendamento ?? new Date().toISOString().slice(0, 10),
  })
}

/** Situacao da nota no provedor. */
export async function consultarStatus(
  config: CaptureConfig, acesso: string, teamId: string, id: string
): Promise<CaptureResposta> {
  return chamar(config, 'NFSe_ST', { sAccessKey: acesso, sTeamID: teamId, sID: id })
}

/** Cancelamento da nota. */
export async function cancelarNfse(
  config: CaptureConfig, acesso: string, teamId: string, id: string
): Promise<CaptureResposta> {
  return chamar(config, 'NFSe_C', { sAccessKey: acesso, sTeamID: teamId, sID: id })
}

/** Dados de Receita Federal do CNPJ — usado para conferir o cadastro do emitente. */
export async function consultarCnpj(config: CaptureConfig, acesso: string, cnpj: string): Promise<CaptureResposta> {
  return chamar(config, 'RF', { sAccessKey: acesso, sCNPJ: cnpj })
}
