import { describe, it, expect } from 'vitest'
import bcrypt from 'bcrypt'
import { motivoDeSenhaFraca, campoDeSenha, MAXIMO_DE_BYTES, MINIMO_DE_CARACTERES } from './senha.js'

/**
 * A politica de senha, e a prova de que cada regra pega o que diz pegar.
 *
 * Cada bloco abaixo existe por uma razao escrita em `core/senha.ts`. O bloco
 * do teto de 72 bytes e o unico que exercita o BCRYPT DE VERDADE, e nao a
 * nossa regra — porque a regra so faz sentido se o truncamento existir, e
 * "existe" e uma afirmacao sobre a biblioteca, nao sobre nos.
 */

/** Uma senha que passa em tudo, para servir de base nos casos negativos. */
const BOA = 'garrafa-termica-azul-9'

describe('senha: o que e recusado, e por que', () => {
  it('aceita uma senha longa e sem cara de nada', () => {
    expect(motivoDeSenhaFraca(BOA)).toBeNull()
  })

  it('o minimo de comprimento vale quando existe, e some quando e zero', () => {
    // Ate 01/10/2026 este teste afirmava "recusa abaixo do minimo". O dono
    // retirou a exigencia de comprimento, e o teste segue a constante em vez
    // de ser apagado: o dia em que o minimo voltar, ele volta a cobrar
    // sozinho. Teste que some junto com a regra deixa a volta sem rede.
    if (MINIMO_DE_CARACTERES > 0) {
      const curta = 'Ab1' + 'x'.repeat(Math.max(0, MINIMO_DE_CARACTERES - 4))
      expect(curta.length).toBeLessThan(MINIMO_DE_CARACTERES)
      expect(motivoDeSenhaFraca(curta)).toContain(String(MINIMO_DE_CARACTERES))
      return
    }

    // Com o minimo em zero: senha curta passa, e e exatamente isso que foi
    // pedido. `rev140926` e a senha concreta que levou a mudanca — ela estava
    // sendo recusada na tela de Empresas.
    expect(motivoDeSenhaFraca('rev140926')).toBeNull()
    expect(motivoDeSenhaFraca('Abc@1234')).toBeNull()
  })

  it('aceita qualquer senha — decisao do dono em 09/10/2026', () => {
    // Ate esta data este bloco afirmava o contrario: lista de recusa,
    // sequencia e nome/e-mail continuavam recusando. O dono mandou tirar
    // ("pode qualquer senha") depois que `@drive2k26#` foi barrada para o
    // admin da Drive por conter "drive". A afirmacao ficou invertida, e nao
    // apagada: quem religar uma dessas recusas tem de mudar este teste, e
    // isso obriga a decisao a ser tomada de novo, e nao por acidente.
    expect(motivoDeSenhaFraca('admin'), 'antiga lista de recusa').toBeNull()
    expect(motivoDeSenhaFraca('Super@2025'), 'antiga lista de recusa').toBeNull()
    expect(motivoDeSenhaFraca('abcdef'), 'sequencia do alfabeto').toBeNull()
    expect(motivoDeSenhaFraca('aaaa'), 'repeticao').toBeNull()
    expect(
      motivoDeSenhaFraca('@drive2k26#', { email: 'driveseguros@hotmail.com', nome: 'Administrador Drive' }),
      'a senha concreta que levou a mudanca',
    ).toBeNull()
  })

  it('NAO exige maiuscula, numero nem simbolo', () => {
    // Ver o cabecalho de core/senha.ts: regra de composicao produz
    // `Senha@2026`.
    expect(motivoDeSenhaFraca('cavalo bateria grampo')).toBeNull()
    expect(motivoDeSenhaFraca('todaminusculasemnumero')).toBeNull()
  })

  it('recusa vazio e nao-texto', () => {
    expect(motivoDeSenhaFraca('')).not.toBeNull()
    expect(motivoDeSenhaFraca(undefined)).not.toBeNull()
    expect(motivoDeSenhaFraca(12345678901234)).not.toBeNull()
  })
})

describe('o teto de 72 bytes — o defeito que o maximo evita', () => {
  /**
   * A PROVA de que o truncamento existe.
   *
   * Sem este teste, o limite de 72 pareceria um numero escolhido a esmo, e
   * alguem o aumentaria "para deixar o usuario escolher uma frase maior" —
   * reabrindo o buraco. Aqui esta o bcrypt do proprio projeto dizendo que
   * DUAS SENHAS DIFERENTES abrem a mesma conta.
   */
  it('o bcrypt ignora tudo depois do byte 72 — medido, nao suposto', async () => {
    const setentaEDois = 'A'.repeat(72)
    const hash = await bcrypt.hash(setentaEDois, 4)

    expect(await bcrypt.compare(setentaEDois, hash)).toBe(true)

    // O ponto inteiro do limite: o final da senha nao conta.
    expect(
      await bcrypt.compare(setentaEDois + 'TOTALMENTE-OUTRA-COISA', hash),
      'se isto der false, o bcrypt parou de truncar e o teto pode ser revisto',
    ).toBe(true)
  })

  it('recusa acima de 72 bytes em vez de truncar em silencio', () => {
    const motivo = motivoDeSenhaFraca('x'.repeat(MAXIMO_DE_BYTES + 1))
    expect(motivo).not.toBeNull()
    expect(motivo).toContain(String(MAXIMO_DE_BYTES))
  })

  it('conta BYTES e nao caracteres — acento ocupa dois', () => {
    // 40 caracteres, 80 bytes. Uma senha em portugues cabe nisso sem ninguem
    // imaginar que passou do limite.
    const emPortugues = 'ç'.repeat(40)
    expect(emPortugues.length).toBe(40)
    expect(Buffer.byteLength(emPortugues, 'utf8')).toBe(80)
    expect(motivoDeSenhaFraca(emPortugues)).not.toBeNull()
  })

  it('exatamente 72 bytes passa', () => {
    expect(Buffer.byteLength('b'.repeat(72), 'utf8')).toBe(72)
    // Repeticao seria recusada por outra regra; misturar para isolar o teto.
    const noLimite = ('senha-longa-' + 'z'.repeat(60)).slice(0, 72)
    expect(Buffer.byteLength(noLimite, 'utf8')).toBe(72)
    expect(motivoDeSenhaFraca(noLimite)).toBeNull()
  })
})

describe('campoDeSenha — o mesmo motivo chega ao Zod', () => {
  it('devolve a MENSAGEM, e nao um erro generico', () => {
    // `admin` esta na lista de recusa, e nao depende do minimo — que hoje e
    // zero. Antes este caso usava '123' contando com a mensagem de
    // comprimento; com o minimo desligado ele continuaria recusando (por
    // sequencia) e o teste passaria afirmando outra coisa sem avisar.
    const r = campoDeSenha().safeParse('admin')
    expect(r.success).toBe(false)
    // Quem preenche precisa saber o que corrigir: "Senha invalida" faz tentar
    // de novo no escuro.
    expect(r.success === false && r.error.issues[0].message)
      .toContain('conhecida publicamente')
  })

  it('aceita a senha boa', () => {
    expect(campoDeSenha().safeParse(BOA).success).toBe(true)
  })
})
