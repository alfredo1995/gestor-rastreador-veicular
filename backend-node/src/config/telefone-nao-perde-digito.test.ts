/**
 * A MASCARA DE TELEFONE NAO PODE APAGAR DIGITO.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ────────────────────────────
 *
 * `formatPhone` cortava com `.slice(0, maxDigits)`, e o formulario do painel
 * grava o que a mascara DESENHA. Entao ela nao era so uma mascara: era uma
 * porta de escrita que apagava dado.
 *
 *   `5511986957338` (13 digitos, da planilha)  ->  "(55) 11986-9573"
 *
 * Dois leads da empresa 65 foram para o banco assim, com os dois ultimos
 * digitos perdidos. Um foi recuperado do dump de 07/10; o outro **nasceu
 * assim e nao existe em backup nenhum** — os digitos acabaram.
 *
 * E o estrago se auto-sustentava: o que sobrou tem ONZE digitos, e a regra do
 * codigo do pais so alcanca 12 e 13. O numero errado passava intacto,
 * mascarava igual e se regravava a cada Salvar. Consertar a leitura do 55 nao
 * tirava o lead desse estado — foi por isso que o relato voltou no mesmo dia.
 *
 * ─── Por que esta guarda conta DIGITO, e nao formato ──────────────────
 *
 * A primeira correcao do dia tinha teste, e ele era verde: comparava a
 * mascara de saida com a mascara esperada. Mascara que concorda com mascara
 * nao diz nada sobre o que foi para o banco — e o que importa aqui e se algum
 * digito desapareceu no caminho.
 *
 * Entao esta guarda extrai os digitos da ENTRADA e os digitos da SAIDA e
 * compara os dois conjuntos. A unica subtracao permitida e o `55` do codigo do
 * pais em 12 ou 13 digitos, que e remocao deliberada e documentada.
 *
 * Ver [[padrao-que-recorta-vira-perda-de-dado]]: e a terceira vez que um
 * `slice` com cara de formatacao apaga dado de cliente neste repositorio.
 */
import { describe, expect, it } from 'vitest'

const soDigitos = (v: string) => String(v).replace(/[^0-9]/g, '')

/**
 * Cada caso traz a ENTRADA e quantos digitos podem legitimamente sair dela.
 *
 * `perdeOCodigoDoPais` e a unica autorizacao para a saida ter menos digito que
 * a entrada — e ela vale so para 12 e 13, os tamanhos em que o 55 da frente
 * nao pode ser DDD porque nenhum numero nacional tem esse comprimento.
 */
const CASOS: { entrada: string; perdeOCodigoDoPais: boolean; nota: string }[] = [
  { entrada: '11991785801', perdeOCodigoDoPais: false, nota: 'o numero do relato, como a vendedora digita' },
  { entrada: '5511991785801', perdeOCodigoDoPais: true, nota: 'o mesmo numero como a planilha exportou' },
  { entrada: '+55 11 99178-5801', perdeOCodigoDoPais: true, nota: 'colado de uma conversa de WhatsApp' },
  { entrada: '5511986957338', perdeOCodigoDoPais: true, nota: 'o lead 1461, que a mascara mutilou em producao' },
  { entrada: '1133334444', perdeOCodigoDoPais: false, nota: 'fixo de Sao Paulo, dez digitos' },
  { entrada: '551133334444', perdeOCodigoDoPais: true, nota: 'o mesmo fixo com codigo do pais, doze digitos' },
  { entrada: '55998765432', perdeOCodigoDoPais: false, nota: 'celular de Santa Maria: DDD 55 EXISTE e tem 9 na terceira casa' },
  { entrada: '5598765432', perdeOCodigoDoPais: false, nota: 'fixo do DDD 55, dez digitos — o 55 aqui e DDD, nao pais' },
  { entrada: '14155551234', perdeOCodigoDoPais: false, nota: 'numero estrangeiro de onze digitos: passa, nao se conserta' },
  { entrada: '0014155551234', perdeOCodigoDoPais: false, nota: 'forma que o painel nao conhece — tem que passar CRUA' },
]

describe('formatPhone nunca apaga um digito', () => {
  it('os digitos que entram sao os que saem (menos o 55 do pais, quando e o pais)', async () => {
    const { formatPhone } = await import('../../../frontend/src/utils/formatting.js')

    // A COLHEITA ANTES DO RESULTADO: se o import trouxesse `undefined`, toda
    // afirmacao abaixo passaria por nao ter sido feita.
    expect(typeof formatPhone, 'nao consegui importar formatPhone do painel').toBe('function')

    const perdas: string[] = []
    for (const caso of CASOS) {
      const dentro = soDigitos(caso.entrada)
      const fora = soDigitos(formatPhone(caso.entrada))
      const esperado = caso.perdeOCodigoDoPais ? dentro.slice(2) : dentro
      if (fora !== esperado) {
        perdas.push(
          `${caso.entrada} (${caso.nota}): entraram ${dentro.length} digitos, ` +
            `sairam ${fora.length} — esperado "${esperado}", veio "${fora}"`,
        )
      }
    }

    expect(perdas, 'A mascara apagou digito de telefone. Ver o cabecalho deste arquivo.').toEqual([])
  })

  it('o campo de telefone FIXO nao corta um celular colado nele', async () => {
    const { formatPhone } = await import('../../../frontend/src/utils/formatting.js')

    /*
     * `maxDigits` 10 e o campo `telefone_fixo` de Clientes. Antes ele cortava
     * o 11o digito e gravava um numero que nao disca; agora `maxDigits` e so a
     * forma PREFERIDA, e o celular aparece inteiro para a pessoa ver que colou
     * no campo errado.
     */
    expect(soDigitos(formatPhone('11991785801', 10))).toBe('11991785801')
    expect(formatPhone('1133334444', 10)).toBe('(11) 3333-4444')
  })

  it('a mascara continua desenhando as duas formas brasileiras', async () => {
    const { formatPhone } = await import('../../../frontend/src/utils/formatting.js')

    // Sem isto, "nenhum digito perdido" seria satisfeito por uma funcao que
    // devolvesse os digitos crus e nao mascarasse nada.
    expect(formatPhone('11991785801')).toBe('(11) 99178-5801')
    expect(formatPhone('1133334444')).toBe('(11) 3333-4444')
    expect(formatPhone('5511986957338')).toBe('(11) 98695-7338')
  })

  it('a guarda enxerga a perda — o defeito replantado', async () => {
    /*
     * A PROVA DE QUE ESTA SUITE REPROVA. Sem ela, "nenhuma perda" seria
     * indistinguivel de "nao sei medir perda" — a cegueira que este
     * repositorio ja pagou quatro vezes
     * (ver [[guarda-de-texto-prova-que-reprova]]).
     *
     * `cortandoComoAntes` e a linha exata que estava em producao hoje.
     */
    const cortandoComoAntes = (val: string, maxDigits = 11) => {
      const d = String(val || '').replace(/[^0-9]/g, '')
      const semPais = d.startsWith('55') && (d.length === 12 || d.length === 13) ? d.slice(2) : d
      return semPais.slice(0, maxDigits)
    }

    const perdas: string[] = []
    for (const caso of CASOS) {
      const dentro = soDigitos(caso.entrada)
      const fora = soDigitos(cortandoComoAntes(caso.entrada))
      const esperado = caso.perdeOCodigoDoPais ? dentro.slice(2) : dentro
      if (fora !== esperado) perdas.push(caso.entrada)
    }

    expect(perdas, 'a guarda ficou cega: a versao que cortava passou por ela').toContain('0014155551234')
    expect(perdas.length, 'a versao antiga tinha que reprovar em mais de um caso').toBeGreaterThan(0)
  })
})
