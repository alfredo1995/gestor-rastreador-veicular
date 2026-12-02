/**
 * Todo caminho que marca fatura como PAGA tem de chamar a reativacao.
 *
 * ─── Por que uma guarda de texto, e nao so os testes de unidade ───────
 *
 * `dunning.reativacao.test.ts` prova que a FUNCAO faz a coisa certa. Ele
 * continuaria verde com a funcao nao sendo chamada por ninguem — que e
 * exatamente o estado em que o sistema estava ate hoje: `blockClientDevices`
 * aceitava `suspender: false` desde sempre, e nenhum webhook o usava.
 *
 * O que fazia parecer que usava eram DUAS LINHAS DE COMENTARIO em
 * `webhooks.routes.ts` dizendo que o pagamento "pode desbloquear rastreador".
 * Quem lesse o arquivo concluiria que sim. Por isso esta guarda **remove os
 * comentarios antes de procurar**: comentario nao desbloqueia ninguem, e foi
 * um comentario que escondeu a falha por meses.
 *
 * ─── Por que ela afirma sobre a COLHEITA ──────────────────────────────
 *
 * Tres vezes neste projeto uma guarda de texto nasceu cega e passou verde sem
 * enxergar nada. O padrao que resolve e sempre o mesmo: nao basta o casador
 * dizer "nao achei problema" — o teste tem de provar que o EXTRATOR trouxe
 * alguma coisa. Por isso ha um teste que conta os arquivos lidos e o tamanho
 * do que sobrou depois de tirar os comentarios.
 */

import { describe, it, expect } from 'vitest'
import { semComentarios, codigoDe } from '../../test-support/sem-comentarios.js'

/**
 * Arquivos que transicionam uma fatura para `pago`.
 *
 * A lista mudou em 17/09/2026, junto com a baixa: `webhook-de-gateway.ts`
 * deixou de gravar e passou a chamar `cobrancas/baixa-pelo-gateway.ts`, que e
 * o caminho unico do webhook, da conferencia diaria e do botao "Conferir". E o
 * botao "$" da tela de Faturas (`invoices.service.ts`), que antes so gravava
 * `status: 'pago'`, agora faz a baixa inteira — entrou na lista pelo mesmo
 * motivo que os outros.
 */
const CAMINHOS_DE_PAGAMENTO = [
  'src/modules/webhooks/webhooks.routes.ts',
  'src/modules/cobrancas/baixa-pelo-gateway.ts',
  'src/modules/cobrancas/cobrancas.service.ts',
  'src/modules/invoices/invoices.service.ts',
]

const CHAMADA = 'reativarAposPagamento'

const codigoSemComentarios = codigoDe

describe('a reativacao por pagamento esta ligada', () => {
  it('o extrator enxerga — os arquivos existem e sobrou codigo apos limpar comentarios', () => {
    // Sem esta afirmacao, um caminho errado ou um regex que apagasse o arquivo
    // inteiro fariam todos os testes abaixo passarem sobre uma string vazia.
    for (const rel of CAMINHOS_DE_PAGAMENTO) {
      const codigo = codigoSemComentarios(rel)
      expect(codigo.length, `${rel} ficou vazio apos remover comentarios`).toBeGreaterThan(500)
      expect(codigo, `${rel} deveria conter 'pago'`).toContain('pago')
    }
    expect(CAMINHOS_DE_PAGAMENTO.length).toBe(4)
  })

  it.each(CAMINHOS_DE_PAGAMENTO)('%s chama a reativacao em CODIGO, nao em comentario', (rel) => {
    const codigo = codigoSemComentarios(rel)
    expect(
      codigo,
      `${rel} marca fatura como paga e nao chama ${CHAMADA}(). ` +
        'Cliente que pagou continuaria sem ver o proprio veiculo.'
    ).toContain(`${CHAMADA}(`)
  })

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('a guarda REPROVA quando a chamada existe so em comentario (%s)', (_nome, fim) => {
    // Exercita o detector contra o defeito original, em vez de confiar que ele
    // enxergaria. Este era, literalmente, o estado de webhooks.routes.ts.
    //
    // O caso CRLF nao e zelo: a primeira versao desta guarda removia
    // comentarios com `/\/\/.*$/`, que NAO casa em linha terminada em `\r` —
    // e este repositorio e CRLF. Ela passou verde sem remover comentario
    // nenhum, aceitando como prova de codigo exatamente o comentario que
    // existia para denunciar. Ver `test-support/sem-comentarios.ts`.
    const soComentario = [
      '      const x = 1',
      `      // aqui o pagamento pode chamar ${CHAMADA}(tenantId, id)`,
      `      /* e ${CHAMADA}(a, b) tambem apareceria aqui */`,
      "      await prisma.invoices.update({ data: { status: 'pago' } })",
    ].join(fim)

    expect(semComentarios(soComentario)).not.toContain(`${CHAMADA}(`)
    // E o codigo de verdade tem de sobreviver, senao a guarda "passa" por
    // apagar o arquivo inteiro.
    expect(semComentarios(soComentario)).toContain('prisma.invoices.update')
  })

  it('todos os caminhos importam a funcao do modulo de dunning', () => {
    for (const rel of CAMINHOS_DE_PAGAMENTO) {
      const codigo = codigoSemComentarios(rel)
      expect(codigo, `${rel} nao importa ${CHAMADA}`).toMatch(
        /import\s*\{[^}]*reativarAposPagamento[^}]*\}\s*from\s*['"][^'"]*dunning\.reativacao\.js['"]/
      )
    }
  })
})
