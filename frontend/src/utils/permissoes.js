/**
 * O nivel de permissao desta conta para um endpoint da API.
 *
 * Mesmo casamento da API (`backend-node/src/core/permissoes.ts`): o padrao
 * MAIS LONGO que casa segmento a segmento, com `*` valendo um segmento
 * qualquer. A lista de telas e prefixos vem do `/auth/me`, e nao de uma copia
 * aqui — copia seria a segunda lista que envelhece sozinha.
 *
 * Devolve 'alterar' quando nao ha o que consultar (admin, sessao antiga, tela
 * fora do catalogo): esconder botao por falta de dado seria tirar do admin o
 * que ele tem, e quem recusa de verdade e a API.
 */
export function nivelDoEndpoint(user, endpoint) {
  const p = user?.permissoes
  if (!p || user?.perfil === 'admin' || !endpoint) return 'alterar'
  const segs = String(endpoint).split('?')[0].split('/').filter(Boolean)
  let melhor = null
  let tamanho = -1
  for (const t of p.telas ?? []) {
    for (const prefixo of t.prefixos ?? []) {
      const partes = prefixo.split('/').filter(Boolean)
      if (partes.length <= tamanho || partes.length > segs.length) continue
      if (partes.every((x, i) => x === '*' || x === segs[i])) {
        melhor = t.chave
        tamanho = partes.length
      }
    }
  }
  if (!melhor) return 'alterar'
  return p.efetivas?.[melhor] ?? 'nenhum'
}
