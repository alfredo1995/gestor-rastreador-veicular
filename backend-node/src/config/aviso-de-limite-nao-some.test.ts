import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * A REGRA DO AVISO DE PLANO QUE ERRA EM SILENCIO.
 *
 * ─── Por que uma guarda do backend olha um arquivo do frontend ────────
 *
 * Porque e aqui que a suite roda. O frontend do projeto nao tem runner de
 * teste proprio (so lint e build), e `jaDispensado` e a unica linha do aviso
 * cuja falha **nao produz sintoma nenhum**: trocar `<=` por `<` faz o modal
 * parar de voltar quando o estouro piora, e ninguem sente falta de um aviso
 * que nunca viu. Estourar de 2 para 40 placas ficaria escondido atras de um
 * "Entendi" clicado quando o problema era outro.
 *
 * Mesmo caminho de `sobreposicao-de-modais.test.ts`, que ja confere CSS de
 * modal a partir daqui pelo mesmo motivo.
 *
 * ─── O que ela faz ────────────────────────────────────────────────────
 *
 * Importa o modulo de verdade (`utils/limite-do-plano.js`, JavaScript puro,
 * sem JSX) e exercita a decisao. Nao le o arquivo procurando texto: guarda
 * que confere prosa concorda com codigo errado.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_REPO = path.resolve(AQUI, '../../..')
const MODULO = path.join(RAIZ_REPO, 'frontend', 'src', 'utils', 'limite-do-plano.js')

const { jaDispensado, hoje } = await import(new URL(`file://${MODULO.replace(/\\/g, '/')}`).href)

const ONTEM = new Date('2026-09-24T12:00:00Z')
const HOJE = new Date('2026-09-25T12:00:00Z')

describe('o aviso de limite do plano fica calado quando deve', () => {
  it('nao reaparece no mesmo dia com o mesmo excesso', () => {
    expect(jaDispensado({ dia: hoje(HOJE), excedentes: 2 }, 2, HOJE)).toBe(true)
  })

  it('nao reaparece se o excesso DIMINUIU', () => {
    // Cancelou placa e voltou para dentro: nao ha nada de novo a dizer.
    expect(jaDispensado({ dia: hoje(HOJE), excedentes: 10 }, 3, HOJE)).toBe(true)
  })
})

describe('e volta quando ha algo novo a dizer', () => {
  it('volta no dia seguinte', () => {
    expect(jaDispensado({ dia: hoje(ONTEM), excedentes: 2 }, 2, HOJE)).toBe(false)
  })

  it('VOLTA no mesmo dia quando o excesso cresce', () => {
    // A guarda principal. Estourar em 2 e estourar em 3 sao conversas
    // diferentes, e a segunda nao pode ser engolida pelo "Entendi" da
    // primeira. Um `<` no lugar do `<=` passa neste caso e reprova o de cima;
    // um `>=` invertido esconde este — por isso os dois lados sao cobrados.
    expect(jaDispensado({ dia: hoje(HOJE), excedentes: 2 }, 3, HOJE)).toBe(false)
  })

  it('aparece na primeira vez, sem nada guardado', () => {
    expect(jaDispensado(null, 1, HOJE)).toBe(false)
  })

  it('aparece quando o que esta guardado nao tem numero', () => {
    // localStorage com lixo de versao antiga nao pode calar o aviso.
    expect(jaDispensado({ dia: hoje(HOJE) }, 1, HOJE)).toBe(false)
  })
})
