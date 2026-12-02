import type { ErrorRequestHandler, Request } from 'express'
import { ZodError } from 'zod'
import { HttpError } from '../core/response.js'
import { reportarErro } from '../observabilidade/sentry.js'
import { logger } from '../utils/logger.js'
import { env } from '../config/env.js'
import { ipDoCliente } from '../core/ip-do-cliente.js'
import { ehViolacaoDeUnicidade, ehValorLongoDemais, ehVinculoInexistente, mensagemDeVinculoInexistente } from '../config/database.js'
import { mensagemDeDuplicado } from '../core/registro-duplicado.js'

/**
 * Status que representam acesso negado e merecem registro proprio.
 *   401 nao autenticado · 403 sem permissao · 429 limite excedido
 */
const STATUS_DE_ACESSO_NEGADO = new Set([401, 403, 429])

/** IP real do cliente, considerando proxy reverso (nginx na frente). */
function ipDe(req: Request): string {
  return ipDoCliente(req)
}

/**
 * Registra tentativa de acesso negado.
 *
 * Ate aqui 401 e 403 eram devolvidos em silencio: nao havia como perceber
 * varredura de ids, forca bruta ou token de um tenant tentando alcancar outro
 * — o ataque so apareceria se alguem estivesse olhando o trafego no momento.
 *
 * O registro sai com nivel `warn` e o marcador `acesso_negado`, para que a
 * busca em producao seja direta. NAO inclui corpo da requisicao, cabecalho de
 * autorizacao nem token: o objetivo e detectar o padrao, nao arquivar o
 * segredo que veio na tentativa.
 */
function registrarAcessoNegado(req: Request, status: number, motivo: string): void {
  logger.warn(
    {
      evento: 'acesso_negado',
      status,
      motivo,
      metodo: req.method,
      rota: req.originalUrl.split('?')[0], // sem query: pode conter documento
      ip: ipDe(req),
      // Presentes so quando o token foi valido e o usuario carregado — em 403
      // dizem QUEM tentou; em 401 costumam estar ausentes, o que ja e o sinal.
      usuario_id: req.auth?.userId ?? null,
      tenant_id: req.auth?.tenantId ?? null,
      perfil: req.auth?.perfil ?? null,
      user_agent: req.headers['user-agent'] ?? null,
    },
    'tentativa de acesso negado'
  )
}

/**
 * Registro nao encontrado para um usuario AUTENTICADO.
 *
 * Tentar o id de outra empresa responde 404 — de proposito igual ao id
 * inexistente, para nao confirmar existencia (ver `core/vinculos.ts`). O efeito
 * colateral era que a tentativa nao deixava rastro nenhum: `acesso_negado` so
 * via 401/403, e varrer `/clients/1..N` com um token valido passava em
 * silencio.
 *
 * Distinguir "e de outra empresa" de "nao existe" custaria uma consulta extra
 * sem filtro de tenant em cada 404 — exatamente o tipo de consulta que este
 * sistema evita. Nao e preciso: o sinal de varredura e a SEQUENCIA de 404 do
 * mesmo usuario, e isso o log mostra com os campos abaixo. Sem corpo nem query
 * (podem conter documento), como em `registrarAcessoNegado`.
 */
function registrarNaoEncontrado(req: Request, motivo: string): void {
  logger.warn(
    {
      evento: 'registro_nao_encontrado',
      status: 404,
      motivo,
      metodo: req.method,
      rota: req.originalUrl.split('?')[0],
      ip: ipDe(req),
      usuario_id: req.auth?.userId ?? null,
      tenant_id: req.auth?.tenantId ?? null,
      perfil: req.auth?.perfil ?? null,
    },
    'registro nao encontrado para usuario autenticado'
  )
}

/** Qual registro de seguranca a recusa merece — nenhum, acesso negado ou 404. */
function registrarRecusa(req: Request, err: HttpError): void {
  if (STATUS_DE_ACESSO_NEGADO.has(err.status)) registrarAcessoNegado(req, err.status, err.message)
  else if (err.status === 404 && req.auth) registrarNaoEncontrado(req, err.message)
}

/** `BigInt(...)` recusou o id da URL: texto, fracao ou vazio. */
function ehIdIlegivel(err: unknown): boolean {
  return (err instanceof RangeError || err instanceof SyntaxError) && /BigInt/i.test(err.message)
}

/**
 * O que o usuario le quando o sistema falha de um jeito que ninguem previu.
 *
 * "Erro interno do servidor" nao ajuda quem esta operando: nao diz o que fazer,
 * soa como culpa de quem clicou, e nao indica que alguem foi avisado. Esta
 * mensagem diz as tres coisas — e passageiro, espere, e ha suporte.
 *
 * Vale SO para o erro nao tratado (500). `HttpError` e `ZodError` continuam
 * com o texto especifico deles, e isso e proposital: "Esse ICCID ja existe" e
 * "Preencha o motivo" sao o que a pessoa precisa para resolver sozinha.
 * Troca-los por esta frase faria alguem ligar para o suporte por causa de um
 * campo mal preenchido.
 *
 * Quando isto aparece, o Sentry ja recebeu o erro de verdade (com pilha e
 * rota) — a mensagem generica e para quem le, nao para quem conserta.
 */
export const MENSAGEM_INSTABILIDADE =
  'Estamos passando por uma instabilidade. Por favor, aguarde alguns instantes ou acione o suporte tecnico.'

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    registrarRecusa(req, err)
    res.status(err.status).json({
      success: false,
      message: err.message,
      ...(err.details ? { errors: err.details } : {}),
    })
    return
  }

  if (err instanceof ZodError) {
    const campos = err.flatten().fieldErrors

    /**
     * QUAL campo foi recusado — no log do servidor.
     *
     * Sem isto, "o Salvar nao salva" so podia ser diagnosticado adivinhando: o
     * log registrava `statusCode: 422` e o TAMANHO do corpo, e nada mais. Em
     * 03/09/2026 tentei deduzir o campo pelo numero de bytes da resposta, e
     * dois candidatos davam exatamente 83 — nao dava para decidir.
     *
     * **Vai o NOME do campo e a mensagem do validador, NUNCA o valor.** O corpo
     * recusado carrega senha de admin, credencial de gateway e CPF; joga-los no
     * log seria trocar um problema de diagnostico por um vazamento. E a mesma
     * regra de `trilha_de_auditoria`, que guarda campo e nao conteudo.
     */
    logger.warn({
      evento: 'validacao_recusou',
      rota: req.method + ' ' + req.originalUrl,
      campos: Object.entries(campos).map(([campo, msgs]) => campo + ': ' + (msgs ?? []).join('; ')),
    }, 'validacao recusou o corpo')

    res.status(422).json({
      success: false,
      message: 'Dados inválidos.',
      errors: campos,
    })
    return
  }

  // Duplicata recusada pelo BANCO.
  //
  // Sem este ramo ela cairia no 500 abaixo, e quem repetisse uma placa leria
  // "Estamos passando por uma instabilidade... acione o suporte tecnico" —
  // esperaria, tentaria de novo e ligaria para o suporte por causa de um campo
  // repetido. Uma restricao que o usuario nao entende bloqueia sem ensinar.
  //
  // 422 e nao 409: e a mesma familia de "os dados enviados nao servem" que o
  // ZodError acima, e o painel ja sabe mostrar 422 no formulario.
  //
  // Mora aqui, no unico ponto por onde todo erro passa, e nao em cada rota:
  // assim vale para caminho novo, importacao em lote e worker igualmente.
  if (ehViolacaoDeUnicidade(err)) {
    res.status(422).json({ success: false, message: mensagemDeDuplicado(err) })
    return
  }

  // VALOR LONGO DEMAIS PARA A COLUNA (P2000).
  //
  // Descoberto em 28/08/2026 pelo pior caminho possivel. A chave do Asaas tem
  // ~178 caracteres e, cifrada, 284 — enquanto `tenants.integ_billing_token`
  // era `VARCHAR(255)`. O dono tentou salvar OITO vezes; as oito devolveram
  // 500 com "Estamos passando por uma instabilidade", e do lado dele parecia
  // que o valor gravava e sumia ao reabrir a tela. So dava para sair do modal
  // pelo Cancelar.
  //
  // A coluna foi alargada, mas o tratamento fica: o proximo campo que estourar
  // — e vai haver, porque valor cifrado nao tem tamanho previsivel — precisa
  // dizer O QUE aconteceu em vez de mandar procurar instabilidade que nao
  // existe. Mesmo raciocinio de `mensagemDeDuplicado`: restricao que a pessoa
  // nao entende bloqueia sem ensinar.
  //
  // O Prisma NAO informa qual coluna: a propria mensagem dele diz
  // "Column: (not available)". Entao a frase nao promete um nome que nao tem —
  // diz o que houve e onde olhar.
  if (ehValorLongoDemais(err)) {
    res.status(422).json({
      success: false,
      message:
        'Um dos valores enviados e longo demais para o campo que o guarda. ' +
        'Se for uma credencial (chave de API, token, senha), lembre que ela e ' +
        'gravada CIFRADA e ocupa cerca de 35% a mais que o texto digitado. ' +
        'Confira o campo mais longo do formulario.',
    })
    return
  }

  // VINCULO PARA REGISTRO QUE NAO EXISTE (P2003).
  //
  // Ver `ehVinculoInexistente`. Fica aqui, junto dos outros dois, pelo mesmo
  // motivo: e o unico ponto por onde todo erro passa, entao vale para rota
  // nova, importacao em lote e worker sem ninguem lembrar de repetir.
  if (ehVinculoInexistente(err)) {
    res.status(422).json({ success: false, message: mensagemDeVinculoInexistente(err) })
    return
  }

  // ID ILEGIVEL NA URL (`/clients/abc`, `/invoices/1.5`).
  //
  // Quase toda rota converte `req.params.id` com `BigInt(Number(...))`, que
  // lanca RangeError/SyntaxError para o que nao e inteiro. Isso caia no 500
  // abaixo: "instabilidade" para quem so digitou errado, e um evento no Sentry
  // por requisicao — o que transforma varredura de ids em ruido de alerta.
  // Um id que nao e numero nao identifica registro nenhum: 404, igual ao id
  // inexistente e ao id de outra empresa.
  if (ehIdIlegivel(err)) {
    logger.warn({ evento: 'id_ilegivel', rota: req.method + ' ' + req.originalUrl.split('?')[0] }, 'id ilegivel na requisicao')
    res.status(404).json({ success: false, message: 'Registro não encontrado.' })
    return
  }

  logger.error({ err }, 'Unhandled error')
  // Chega aqui o que o sistema NAO soube tratar: nem HttpError, nem ZodError.
  // E exatamente o recorte que vale reportar — 422 e 403 sao respostas
  // previstas, e enche-las no painel faria ninguem abrir o painel.
  reportarErro(err, { rota: req.originalUrl, metodo: req.method })
  res.status(500).json({
    success: false,
    message: MENSAGEM_INSTABILIDADE,
    ...(env.NODE_ENV === 'development' ? { error: err instanceof Error ? err.message : String(err) } : {}),
  })
}

export function notFoundHandler(): import('express').RequestHandler {
  return (_req, res) => {
    res.status(404).json({ success: false, message: 'Rota não encontrada.' })
  }
}
