import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GATEWAYS } from './registro.js'

/**
 * A VITRINE NAO PODE PROMETER GATEWAY QUE NUNCA FALOU COM O BANCO.
 *
 * ─── O defeito que isto impede, achado em 31/08/2026 ─────────────────
 *
 * A pagina de recursos (`/info-updates`) e material COMERCIAL: e o que se
 * mostra a um prospecto. Ela trazia:
 *
 *   "Pagamentos (MercadoPago / PayTrackMax) — IMPLEMENTADO
 *    Meios de pagamento adicionais com retorno automatico."
 *
 * Nenhum daqueles adaptadores jamais falou com a API do banco respectivo:
 * `exercitado: false` nos quatro. A traducao esta provada sobre cliente
 * FALSO — status, centavos, datas, carne —, e os nomes de campo nao. Se o
 * gateway chamar `charge_id` de outra coisa, os testes seguem verdes e a
 * emissao falha no dia em que um cliente real for cobrado.
 *
 * Vender isso como pronto e o defeito exato que o campo `exercitado` nasceu
 * para impedir (23/08/2026), cometido noutro arquivo — a vitrine nao sabia
 * que o campo existe.
 *
 * ─── E o inverso tambem aconteceu ────────────────────────────────────
 *
 * O Asaas ficou `exercitado: false` por SEIS DIAS depois de a condicao ter
 * sido cumprida: o proprio campo diz "vira `true` depois de UMA emissao
 * bem-sucedida de verdade", e houve a primeira cobranca em 28/08 e o ciclo
 * inteiro do pagamento em 30/08. Campo cujo criterio de virada esta escrito
 * nao vira sozinho.
 *
 * Esta guarda cobre o sentido que CUSTA DINHEIRO — prometer demais. O sentido
 * inverso (prometer de menos) fica registrado ali no comentario do campo,
 * porque nao ha como um teste saber que uma cobranca real aconteceu.
 */

// Caminho a partir da RAIZ do backend (process.cwd()), como as outras
// guardas que leem arquivo do projeto fazem. Relativo ao modulo daria
// `src/services/frontend/...`, que nao existe.
const VITRINE = '../frontend/src/data/infoUpdates.js'

/** A entrada da vitrine que fala dos gateways alem do Asaas. */
function entradaDosGateways(): string {
  const arquivo = readFileSync(join(process.cwd(), VITRINE), 'utf8')
  const i = arquivo.indexOf("id: 'int-gateways'")
  expect(i, 'a entrada int-gateways sumiu da vitrine — renomeada?').toBeGreaterThan(0)
  const fim = arquivo.indexOf('\n  {', i)
  return arquivo.slice(arquivo.lastIndexOf('{', i), fim > 0 ? fim : i + 900)
}

describe('a colheita', () => {
  it('o registro tem gateways, e ao menos um nao exercitado', () => {
    // Sem isto, um registro vazio faria a afirmacao abaixo passar por vacuidade.
    expect(GATEWAYS.length).toBeGreaterThanOrEqual(5)
    expect(GATEWAYS.some((g) => !g.exercitado), 'nenhum gateway por exercitar?').toBe(true)
  })

  it('a entrada da vitrine foi encontrada e tem status', () => {
    expect(entradaDosGateways()).toMatch(/status:\s*'[A-Z]+'/)
  })
})

describe('vitrine x registro de gateways', () => {
  it('enquanto houver gateway nao exercitado, a entrada NAO diz IMPLEMENTADO', () => {
    const naoExercitados = GATEWAYS.filter((g) => g.chave !== 'asaas' && !g.exercitado)
    if (naoExercitados.length === 0) return // todos provados: a promessa passa a caber

    const entrada = entradaDosGateways()
    expect(entrada, 'a vitrine vende como pronto um gateway que nunca falou com o banco')
      .not.toMatch(/status:\s*'IMPLEMENTADO'/)
  })

  it('a entrada diz, por escrito, que eles ainda nao foram exercitados', () => {
    // Nao basta rebaixar o selo: quem le a vitrine precisa saber POR QUE, senao
    // "parcial" vira um rotulo sem conteudo e alguem o promove de volta.
    const entrada = entradaDosGateways().toLowerCase()
    expect(entrada, 'a entrada precisa explicar que a integracao nao foi exercitada')
      .toMatch(/exercitad|nunca falou|primeiro teste/)
  })
})
