/**
 * A TELA E A API TEM QUE JULGAR O MESMO TELEFONE DO MESMO JEITO.
 *
 * ─── Por que existem duas copias ──────────────────────────────────────
 *
 * A regra de telefone vive em dois arquivos, de proposito:
 *
 * - `backend-node/src/core/telefone.ts` — e a que VALE. O site, o bot, a
 *   planilha e o app entram por portas que nao passam pela tela.
 * - `frontend/src/utils/formatting.js` — e a que a pessoa VE. Existe para o
 *   aviso aparecer no campo, enquanto se digita, e nao como "Dados invalidos"
 *   depois do Salvar.
 *
 * ─── O que acontece quando elas discordam ─────────────────────────────
 *
 * Divergir nao produz erro em lugar nenhum — produz dois sintomas que ninguem
 * liga a esta regra:
 *
 * - **tela mais FROUXA que a API**: o campo fica limpo, a pessoa clica Salvar
 *   e leva 422 sem saber qual campo. Foi o estado de 08/10/2026 inteiro.
 * - **tela mais DURA que a API**: o campo acusa erro num numero que a API
 *   aceitaria, e o cadastro simplesmente nao conclui. Pior, porque nao ha
 *   nada errado para consertar.
 *
 * As duas copias ja foram escritas e reescritas em dias diferentes (08/10 e
 * 09/10/2026), e nas duas vezes uma delas quase ficou para tras. Esta guarda
 * e o unico lugar do repositorio que percebe.
 *
 * ─── Por que comparar copia com copia AQUI nao e o erro de sempre ─────
 *
 * [[guarda-entre-duas-copias-fica-verde]] avisa que comparar A com B concorda
 * quando as duas esquecem a mesma coisa — e e verdade: esta guarda **nao
 * prova que a regra esta certa**. Quem prova isso e `core/telefone.test.ts`,
 * que ancora cada caso num fato declarado (a lista da Anatel, o nono digito).
 *
 * Aqui a pergunta e outra, e o acordo E a resposta certa: o defeito que esta
 * guarda pega e exatamente a DISCORDANCIA. Por isso ela nao julga veredito
 * nenhum — so compara, caso a caso, se as duas recusam ou as duas aceitam.
 */
import { describe, it, expect } from 'vitest'
import { motivoDeTelefoneInvalido } from '../core/telefone.js'

/**
 * O corpus: um caso por regra, mais os que ja quebraram de verdade.
 *
 * Nao e amostra aleatoria de proposito — numero sorteado cai quase sempre na
 * mesma forma (onze digitos, celular bom) e deixa as bordas sem cobertura. O
 * que interessa e justamente a borda: o tamanho limite, o DDD que nao existe,
 * o zero na frente, o fixo.
 */
const CASOS = [
  // vazio e texto
  '', '   ', 'nao tem', 'falar com a esposa',
  // numero pela metade, digito a digito ate fechar
  '1', '11', '119', '1199', '11999', '119995', '1199952', '11999525',
  '119995256', '1199952567', '11999525677', '119995256771', '1199952567712',
  // DDDs que nao existem, um de cada buraco da faixa
  '10999525677', '20999525677', '23999525677', '25999525677', '26999525677',
  '29999525677', '30999525677', '36999525677', '39999525677', '40999525677',
  '50999525677', '52999525677', '56999525677', '57999525677', '58999525677',
  '59999525677', '60999525677', '70999525677', '72999525677', '76999525677',
  '78999525677', '80999525677', '90999525677',
  // DDDs que existem, nas pontas de cada faixa
  '11999525677', '19999525677', '21999525677', '28999525677', '31999525677',
  '38999525677', '41999525677', '49999525677', '51999525677', '55999525677',
  '61999525677', '69999525677', '71999525677', '79999525677', '81999525677',
  '89999525677', '91999525677', '99999525677',
  // fixo de dez digitos: as quatro faixas boas e as que sao celular truncado
  '4132220100', '4133330100', '4144440100', '4155550100',
  '4166660100', '4177770100', '4188880100', '4199990100',
  // terceira casa 0 e 1: nem fixo nem celular
  '4100000100', '4111110100',
  // zero na frente — prefixo de discagem e nao-geografico
  '01839081457', '08007771234', '03003131234', '05001234567', '0',
  // codigo do pais, nos dois tamanhos que ele pode ter
  '5511991785801', '551132220100', '+55 (11) 99178-5801', '+5511991785801',
  // mascarados, porque a tela entrega assim
  '(55) 99952-5677', '(11) 99952-5677', '(41) 3555-0100', '(44) 9998-0053',
  '(018) 3908-1457', '(70) 99952-5677',
  // o que o truncamento antigo produziu, e que se auto-sustentava
  '55119869573', '5511986957',
]

describe('a tela e a API julgam o telefone igual', () => {
  it('as duas copias recusam e aceitam os mesmos numeros', async () => {
    const tela = await import('../../../frontend/src/utils/formatting.js') as {
      motivoDeTelefoneInvalido: (v: unknown, o?: { soCelular?: boolean }) => string | null
    }

    const divergem: string[] = []
    for (const caso of CASOS) {
      for (const soCelular of [false, true]) {
        const naApi = motivoDeTelefoneInvalido(caso, 'Telefone', { soCelular }) !== null
        const naTela = tela.motivoDeTelefoneInvalido(caso, { soCelular }) !== null
        if (naApi !== naTela) {
          divergem.push(
            `"${caso}"${soCelular ? ' (soCelular)' : ''}: ` +
            `API ${naApi ? 'RECUSA' : 'aceita'}, tela ${naTela ? 'RECUSA' : 'aceita'}`
          )
        }
      }
    }

    expect(
      divergem,
      'tela e API discordam — o campo vai acusar o que a API aceita, ou calar o que ela recusa'
    ).toEqual([])
  })

  /**
   * A GUARDA CONSEGUE FICAR VERMELHA? — o auto-teste.
   *
   * Uma comparacao entre duas copias fica verde sem esforco: se o corpus so
   * tivesse numero bom, as duas responderiam "aceita" sempre e a guarda
   * passaria mesmo com as copias completamente diferentes. Ver
   * [[guarda-de-texto-prova-que-reprova]] — a mesma guarda ficou cega tres
   * vezes por medir o casador em vez do extrator.
   *
   * Entao: o corpus precisa conter numero que a regra RECUSA, e precisa
   * conter numero que ela ACEITA. Se um dos dois lados zerar, a comparacao
   * deixou de comparar.
   */
  it('o corpus exercita os dois lados — tem recusado e tem aceito', () => {
    const recusados = CASOS.filter((c) => motivoDeTelefoneInvalido(c) !== null)
    const aceitos = CASOS.filter((c) => motivoDeTelefoneInvalido(c) === null)
    expect(recusados.length, 'nenhum caso e recusado: a guarda nao compara nada').toBeGreaterThan(20)
    expect(aceitos.length, 'nenhum caso e aceito: a guarda ficaria verde recusando tudo').toBeGreaterThan(20)
  })
})
