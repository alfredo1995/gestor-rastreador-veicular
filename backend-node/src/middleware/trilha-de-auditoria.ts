import type { Request, RequestHandler } from 'express'
import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { ipDoCliente } from '../core/ip-do-cliente.js'

/**
 * QUEM FEZ ISTO, E QUANDO.
 *
 * ─── A ausencia que isto fecha ────────────────────────────────────────
 * Ate 25/08/2026 o sistema nao tinha resposta para "quem alterou este
 * cadastro". Havia dois pedacos, e nenhum dos dois era uma trilha:
 *
 *   `motivos_de_acao`        so guarda inativar / excluir / reativar, e so
 *                            quando a tela mandou o motivo.
 *   `client_status_history`  so o ciclo de vida do cliente.
 *
 * Alterar o valor de um plano, trocar a credencial de um gateway, dar baixa
 * numa fatura, eliminar um titular pela LGPD ou disparar WhatsApp para a base
 * inteira nao deixavam rastro nenhum no banco. Dois desses ja saiam por
 * `logger.warn` — que vive no arquivo de log do container, roda com o
 * `docker compose logs`, e some no primeiro `docker compose down -v`. Isso e
 * registro de diagnostico, nao trilha de auditoria: ninguem consulta, ninguem
 * filtra por pessoa, e ele nao sobrevive a uma troca de servidor.
 *
 * A pergunta ficou mais cara depois de 24/08, quando ELIMINAR TITULAR,
 * DISPARO EM MASSA e BAIXA MANUAL viraram botao na tela.
 *
 * ─── A decisao que define esta tabela: nome de campo, nunca valor ─────
 * A trilha guarda QUAIS campos a requisicao trouxe, e nao o que havia neles.
 * Gravar o corpo teria dois efeitos, os dois ruins:
 *
 *   1. `PUT /integrations` carrega `api_key`, `senha`, `token`. Eles vivem
 *      CIFRADOS em `tenant_integrations` (ver integrations.routes.ts); copiar
 *      o corpo para a trilha os deixaria em texto puro numa tabela que a
 *      tela de Auditoria mostra. A tabela criada para vigiar seria a maior
 *      brecha do sistema.
 *   2. `PUT /clients/12` carrega CPF, telefone e endereco. A eliminacao de
 *      titular (LGPD, art. 18) anonimiza `clients` — e deixaria intacta a
 *      copia do CPF aqui. A empresa responderia "apagamos" com o dado ainda
 *      no banco.
 *
 * Guardando so o NOME do campo, nenhum dos dois acontece, e a pergunta que
 * importa continua respondida: quem, quando, em que registro, e o que mexeu.
 *
 * O limite, dito na cara: **a trilha nao diz o valor anterior.** Ela responde
 * "Fulano alterou `valor_mensal` do plano 3 em 25/08 as 14:02", nao "de 90
 * para 120". Versionar o antes exigiria justamente a copia que o paragrafo
 * acima recusa. Quando o valor antigo importar, ele tem de ser guardado pela
 * tabela do proprio modulo, com nome e finalidade proprios.
 *
 * ─── Por que um middleware, e nao codigo em cada rota ─────────────────
 * Pelo mesmo motivo de `motivo-da-acao.ts`: sao 60+ modulos, e trilha que
 * depende de alguem lembrar de chama-la nasce com buraco na proxima rota
 * nova. Aqui a regra e uma so, e vale para o que ainda nem foi escrito.
 *
 * ─── Por que ele fica ANTES das rotas publicas ────────────────────────
 * Porque as tres perguntas mais caras de uma auditoria acontecem sem sessao
 * no painel: quem TENTOU entrar, quem assinou o contrato pelo link, e qual
 * webhook marcou a fatura como paga.
 *
 * ─── O que vira linha ─────────────────────────────────────────────────
 * - So metodo que muda estado. GET nao entra: a trilha viraria log de
 *   navegacao e a acao de verdade ficaria enterrada no meio.
 * - Sucesso sempre.
 * - Falha SO em 401 e 403. Recusa de permissao e evento de seguranca; 404 e
 *   422 sao erro de digitacao e de validacao, e enchem a trilha de ruido.
 *
 * ─── Nunca derruba a requisicao ───────────────────────────────────────
 * Grava no `finish`, depois de a resposta ter saido. Falhar aqui viraria erro
 * numa operacao que ja deu certo — e um sistema que recusa trabalhar porque
 * nao conseguiu auditar e um sistema parado. A falha vira `logger.error`, com
 * o conteudo do que nao entrou: o log deixa de ser a trilha e passa a ser a
 * rede de seguranca dela.
 */

/** Metodos que mudam estado. */
const MUTANTES = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * O que nao e acao de gente e nao vira linha.
 *
 * `auth/refresh` dispara sozinho a cada renovacao de token e `notifications`
 * marca aviso como lido: os dois inundariam a trilha com movimento que
 * ninguem vai auditar, empurrando para baixo o que importa.
 */
const IGNORADAS = [/^\/health/, /^\/auth\/refresh/, /^\/notifications/]

/** POST/PUT/DELETE em portugues, para a tela nao pedir traducao de HTTP. */
const VERBO: Record<string, string> = {
  POST: 'criar',
  PUT: 'alterar',
  PATCH: 'alterar',
  DELETE: 'excluir',
}

/**
 * O que so o modulo sabe, e a trilha nao tem como adivinhar.
 *
 * Dois casos:
 *
 *   `resumo`   a trilha ve a REQUISICAO, nao o resultado: em
 *              `POST /whatsapp/massa` ela registraria "mandou mensagem", sem
 *              o numero de destinatarios — que e o que se quer saber depois.
 *   `tenantId` / `usuarioId` / `usuarioNome`
 *              em rota publica nao ha `req.auth`. No login bem-sucedido a
 *              identidade so passa a existir DENTRO do handler, e sem esta
 *              anotacao o evento mais importante da trilha ficaria anonimo.
 *
 * WeakMap com a propria `req` como chave: nada e acrescentado ao objeto de
 * requisicao e a entrada some com ela, sem risco de vazar entre chamadas.
 */
export interface AnotacaoDaTrilha {
  resumo?: string
  tenantId?: number | null
  usuarioId?: number | null
  usuarioNome?: string | null
}

const ANOTACOES = new WeakMap<Request, AnotacaoDaTrilha>()

export function anotarNaTrilha(req: Request, dados: AnotacaoDaTrilha): void {
  const anterior = ANOTACOES.get(req) ?? {}
  ANOTACOES.set(req, { ...anterior, ...dados })
}

/** `/api/clients/12` → `/clients/12`, sem query string. */
function caminhoDaRota(url: string): string {
  const semQuery = url.split('?')[0] ?? ''
  return semQuery.startsWith('/api/') ? semQuery.slice(4) : semQuery
}

interface Alvo {
  entidade: string
  registroId: string | null
  acao: string
}

/** De `/privacidade/titular/9/eliminar` sai `privacidade`, `9` e `eliminar`. */
function alvoDaRota(caminho: string, metodo: string): Alvo {
  const partes = caminho.split('/').filter(Boolean)
  // `/admin/tenants/3`: `admin` diz QUEM pode, nao SOBRE O QUE e a acao.
  if (partes[0] === 'admin' && partes.length > 1) partes.shift()

  const entidade = partes[0] ?? 'desconhecido'
  const registroId = partes.find((p, i) => i > 0 && /^\d+$/.test(p)) ?? null
  const ultimo = partes[partes.length - 1] ?? ''
  // Codigo de link publico (`/contracts/sign/<40 hex>`) NAO e acao: ate
  // 26/09/2026 ele entrava na coluna `acao`, e a trilha guardava o segredo do
  // link de assinatura em texto puro, visivel a qualquer admin na Auditoria.
  // Numero e codigo sao tratados igual: identificam O QUE, nao dizem o que se fez.
  const ehIdentificador = (p: string) => /^\d+$/.test(p) || /^[0-9a-f]{16,}$/i.test(p)
  const acao =
    partes.length > 1 && !ehIdentificador(ultimo) ? ultimo : (VERBO[metodo] ?? metodo.toLowerCase())

  return {
    entidade: entidade.slice(0, 60),
    registroId: registroId === null ? null : registroId.slice(0, 40),
    acao: acao.slice(0, 40),
  }
}

/**
 * Os nomes dos campos que vieram no corpo — nunca o conteudo deles.
 * Ver o cabecalho: e esta funcao que impede a trilha de virar uma segunda
 * copia do cadastro e um deposito de credencial em texto puro.
 */
function camposDoCorpo(corpo: unknown): string | null {
  if (corpo === null || typeof corpo !== 'object') return null
  if (Array.isArray(corpo)) return `[lista de ${corpo.length}]`
  const nomes = Object.keys(corpo as Record<string, unknown>)
  if (!nomes.length) return null
  // Teto de 40: importacao em lote manda corpo com dezenas de chaves, e a
  // trilha nao existe para reproduzir a planilha.
  const cortada = nomes.slice(0, 40).join(', ')
  return nomes.length > 40 ? `${cortada}, +${nomes.length - 40}` : cortada
}

/**
 * A UNICA excecao a regra de nao guardar valor.
 *
 * Sem o e-mail, "houve 40 tentativas negadas" nao diz contra QUAL conta — e
 * essa e a primeira pergunta de quem investiga. A senha nao corre risco: o
 * resto da trilha guarda so nome de campo, e aqui so o e-mail e lido.
 */
function resumoDeLogin(caminho: string, corpo: Record<string, unknown>): string | null {
  if (caminho !== '/auth/login') return null
  const email = typeof corpo.email === 'string' ? corpo.email.trim().toLowerCase() : ''
  return email ? `tentativa: ${email.slice(0, 150)}` : 'tentativa sem e-mail'
}

/** Sucesso sempre; falha so quando foi recusa de permissao. Ver o cabecalho. */
function deveGravar(status: number): boolean {
  return status < 400 || status === 401 || status === 403
}

/** Corta sem espalhar `x === null ? null : x.slice(...)` por toda a montagem. */
function ate(texto: string | null | undefined, tamanho: number): string | null {
  return texto ? texto.slice(0, tamanho) : null
}

/**
 * Quem fez: a sessao quando ela existe, a anotacao da rota quando nao.
 *
 * `req.auth` primeiro porque e a fonte mais confiavel — foi validada pelo
 * token. A anotacao so entra onde nao ha sessao: rota publica e o login, em
 * que a identidade so passa a existir dentro do proprio handler.
 */
function quemFez(req: Request, anotado: AnotacaoDaTrilha) {
  // A identidade vem INTEIRA de uma fonte so. Misturar campo a campo — empresa
  // da sessao, nome da anotacao — produziria uma linha que descreve alguem que
  // nao existe, e ninguem notaria ate ela ser lida numa investigacao.
  const sessao = req.auth
  const tenantId = sessao ? sessao.tenantId : anotado.tenantId
  const usuarioId = sessao ? sessao.userId : anotado.usuarioId
  return {
    tenant_id: tenantId ? BigInt(tenantId) : null,
    usuario_id: usuarioId ? BigInt(usuarioId) : null,
    // Congelado, e nao lido por JOIN na hora de mostrar: o usuario pode ser
    // renomeado ou desligado depois, e a trilha tem de continuar dizendo quem
    // era quando a acao aconteceu.
    usuario_nome: ate(sessao ? sessao.user.nome : anotado.usuarioNome, 120),
    perfil: sessao ? ate(sessao.perfil, 30) : null,
  }
}

export const registrarNaTrilha: RequestHandler = (req, res, next) => {
  if (!MUTANTES.has(req.method)) {
    next()
    return
  }

  const caminho = caminhoDaRota(req.originalUrl)
  if (IGNORADAS.some((r) => r.test(caminho))) {
    next()
    return
  }

  // Lido AGORA, e nao no `finish`: o handler pode alterar `req.body` no
  // caminho (normalizacao, valores calculados), e o que a trilha deve
  // registrar e o que a pessoa MANDOU.
  const corpo = (req.body ?? {}) as Record<string, unknown>
  const campos = camposDoCorpo(req.body)
  const resumoDoLogin = resumoDeLogin(caminho, corpo)
  const ip = ipDoCliente(req)

  res.on('finish', () => {
    if (!deveGravar(res.statusCode)) return

    const alvo = alvoDaRota(caminho, req.method)
    const anotado = ANOTACOES.get(req) ?? {}

    const dados = {
      ...quemFez(req, anotado),
      metodo: req.method.slice(0, 10),
      // O codigo do link sai tambem do endereco gravado: ver `alvoDaRota`.
      rota: caminho.replace(/\/[0-9a-f]{16,}(?=\/|$)/gi, '/:codigo').slice(0, 200),
      entidade: alvo.entidade,
      registro_id: alvo.registroId,
      acao: alvo.acao,
      campos,
      resumo: anotado.resumo ?? resumoDoLogin,
      status_http: res.statusCode,
      ip: ip.slice(0, 45),
      criado_em: new Date(),
    }

    void prisma.trilha_de_auditoria.create({ data: dados }).catch((err: unknown) => {
      // `error`, e nao `warn`: perder a linha significa que a trilha esta
      // mentindo por omissao a partir de agora. O conteudo vai junto para o
      // log ser o ultimo lugar onde a acao ainda existe.
      logger.error({ err, trilha: { ...dados, tenant_id: undefined, usuario_id: undefined } },
        'nao foi possivel gravar na trilha de auditoria')
    })
  })

  next()
}
