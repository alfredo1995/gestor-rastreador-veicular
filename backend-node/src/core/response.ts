import type { Response } from 'express'

/**
 * Helpers para padronizar shape do JSON, identico ao Core\Response (PHP).
 * Todos os endpoints retornam { success, message, data?, ... }.
 */

export function success<T>(res: Response, data: T, message = 'OK', status = 200): Response {
  return res.status(status).json({ success: true, message, data })
}

export function paginated<T>(
  res: Response,
  items: T[],
  total: number,
  page: number,
  perPage: number,
  statusOrExtras: number | { counts?: Record<string, number>; status?: number } = 200,
  legacyExtras?: { counts?: Record<string, number> }
): Response {
  // Suporta ambas as assinaturas:
  //   paginated(res, items, total, page, perPage)
  //   paginated(res, items, total, page, perPage, 200)
  //   paginated(res, items, total, page, perPage, { counts })
  //   paginated(res, items, total, page, perPage, 200, { counts })
  let status = 200
  let counts: Record<string, number> | undefined
  if (typeof statusOrExtras === 'number') {
    status = statusOrExtras
    counts = legacyExtras?.counts
  } else if (statusOrExtras) {
    status = statusOrExtras.status ?? 200
    counts = statusOrExtras.counts
  }
  return res.status(status).json({
    success: true,
    data: items,
    meta: {
      total,
      page,
      // `current_page` e o nome que o painel e o app usam nos botoes de
      // paginacao — herdado do backend PHP. O backend Node passou a devolver
      // so `page`, e ninguem atualizou os consumidores: `meta.current_page`
      // virava undefined, `setPage(undefined + 1)` virava NaN e a lista ficava
      // presa na primeira pagina em TODAS as telas paginadas.
      //
      // Manter os dois nomes conserta os 16 pontos de uma vez, sem depender de
      // achar cada um deles — e o campo extra nao atrapalha quem le `page`.
      current_page: page,
      per_page: perPage,
      last_page: Math.max(1, Math.ceil(total / perPage)),
      // `from` e `to` sao o "1-20" de "1-20 de 401". Vinham do backend PHP, o
      // Node nunca os devolveu, e o painel monta o rotulo com
      // `{meta.from}-{meta.to}`: os dois saiam undefined e a barra mostrava um
      // tracinho solto, "- de 401", em TODAS as telas paginadas. Passou
      // despercebido porque undefined some na renderizacao e o resultado nao
      // parece defeito — parece um tracinho de proposito.
      //
      // Nulos quando nao ha registro: dizer "1-0" seria pior que nao dizer.
      from: total === 0 ? null : (page - 1) * perPage + 1,
      to: total === 0 ? null : Math.min(page * perPage, total),
      ...(counts ? { counts } : {}),
    },
  })
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export const errors = {
  badRequest: (msg: string, details?: unknown) => new HttpError(400, msg, details),
  unauthorized: (msg = 'Nao autenticado') => new HttpError(401, msg),
  forbidden: (msg = 'Sem permissao') => new HttpError(403, msg),
  notFound: (msg = 'Nao encontrado') => new HttpError(404, msg),
  unprocessable: (msg: string, details?: unknown) => new HttpError(422, msg, details),
  tooMany: (msg = 'Muitas requisicoes') => new HttpError(429, msg),
  conflict: (msg: string, details?: unknown) => new HttpError(409, msg, details),
}
