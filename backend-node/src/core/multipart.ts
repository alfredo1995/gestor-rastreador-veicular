/**
 * Traducao dos erros do multer para resposta de API.
 *
 * O multer chama `next(erro)` com um `Error` comum (do `fileFilter`) ou um
 * `MulterError` (limite estourado). Nenhum dos dois e `HttpError`, entao o
 * tratador geral os classificava como falha inesperada e respondia **500**.
 *
 * O efeito pratico: o tecnico manda um PDF no lugar da foto, ou uma imagem
 * grande demais, e recebe "erro interno do servidor" — que nao diz o que fazer
 * e ainda sugere que o sistema quebrou. Sao os dois casos MAIS comuns de
 * upload, e os dois davam a resposta errada.
 *
 * Vale para todas as rotas de upload, incluindo as de `payouts`, que tinham o
 * mesmo comportamento desde que foram escritas.
 */

import type { RequestHandler } from 'express'
import type { Multer } from 'multer'
import { errors } from './response.js'

/** Mensagem de cada limite estourado, na linguagem de quem esta enviando. */
const POR_CODIGO: Record<string, string> = {
  LIMIT_FILE_SIZE: 'Arquivo grande demais.',
  LIMIT_FILE_COUNT: 'Envie um arquivo por vez.',
  LIMIT_UNEXPECTED_FILE: 'Campo de arquivo inesperado.',
  LIMIT_PART_COUNT: 'Formulario com partes demais.',
  LIMIT_FIELD_COUNT: 'Formulario com campos demais.',
  LIMIT_FIELD_KEY: 'Nome de campo longo demais.',
  LIMIT_FIELD_VALUE: 'Valor de campo longo demais.',
}

/**
 * Recebe UM arquivo do campo indicado e devolve 422 — e nao 500 — quando o
 * arquivo e recusado.
 */
export function receberArquivo(upload: Multer, campo = 'file'): RequestHandler {
  const middleware = upload.single(campo)
  return (req, res, next) => {
    middleware(req, res, (erro: unknown) => {
      if (!erro) return next()
      const codigo = (erro as { code?: string }).code
      const mensagem = (codigo && POR_CODIGO[codigo])
        || (erro instanceof Error ? erro.message : 'Não foi possível ler o arquivo enviado.')
      next(errors.unprocessable(mensagem))
    })
  }
}
