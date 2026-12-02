/**
 * A COR DO CONJUNTO MONTADO, pelo status da montagem.
 *
 * Um conjunto montado e um conjunto DESMONTADO tinham, na listagem, o mesmo
 * cartao branco: so o selo pequeno no topo dizia qual era. E a lista mostra os
 * dois juntos de proposito — remover montagem aqui e baixa logica, a linha
 * antiga fica para contar o historico de troca.
 *
 * Mora num arquivo so, e nao dentro da tela: o cartao (`VehicleAssembly`) e a
 * ficha (`FichaDaMontagem`) pintam a MESMA barra, e duas copias do mapa
 * divergiriam no dia em que alguem acrescentasse um status.
 */
export const COR_DA_MONTAGEM = {
  ativo: 'var(--color-green)',
  removido: 'var(--color-text-tertiary)',
  substituido: 'var(--color-orange)',
}

/** A cor de um status, com o cinza de quem nao conhece o status recebido. */
export function corDaMontagem(status) {
  return COR_DA_MONTAGEM[status] ?? 'var(--color-text-tertiary)'
}
