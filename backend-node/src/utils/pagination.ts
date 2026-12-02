import { z } from 'zod'

/**
 * Helpers de paginacao - mesma semantica do Core\Model::paginate (PHP).
 *  - page minimo 1
 *  - per_page entre 1 e 100, default 15
 */

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // 20 e o padrao que o painel oferece no seletor de "itens por pagina", e o
  // padrao da API acompanha para quem NAO manda o parametro — o app mobile e
  // qualquer integracao. Sem isso, "o padrao sao 20" valeria so no navegador.
  //
  // O teto subiu de 100 para 1000 junto com o seletor da tela, que passou a
  // oferecer 500 e 1000 para quem precisa varrer a lista inteira de uma vez.
  // Sem subir aqui, escolher 200 na tela devolveria 422 e a lista sumiria.
  //
  // 1000 e teto de gente, nao de maquina: acima disso a resposta passa de
  // alguns megabytes e o navegador e que trava, entao o limite continua
  // existindo em vez de virar "sem limite".
  per_page: z.coerce.number().int().min(1).max(1000).default(20),
})

export type PaginationParams = z.infer<typeof paginationSchema>

export function offsetOf(p: PaginationParams): number {
  return (p.page - 1) * p.per_page
}
