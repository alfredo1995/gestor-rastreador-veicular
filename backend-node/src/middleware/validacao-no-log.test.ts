/**
 * O LOG DIZ QUAL CAMPO FOI RECUSADO — E NUNCA O QUE FOI DIGITADO.
 *
 * Em 03/09/2026 o dono nao conseguia cadastrar uma empresa: "o Salvar nao
 * salva". O log tinha `statusCode: 422` e o tamanho do corpo, e mais nada —
 * tentei deduzir o campo pelo numero de bytes da resposta e dois candidatos
 * davam exatamente 83. Nao dava para decidir sem pedir a ele para tentar de
 * novo e descrever a tela.
 *
 * Por isso a recusa passou a ser registrada com o NOME do campo. E por isso
 * este teste existe: o corpo recusado de `POST /admin/tenants` carrega
 * `admin_senha`, e o de integracoes carrega token de gateway. Registrar o VALOR
 * trocaria um problema de diagnostico por um vazamento — e um log e lido por
 * mais gente, e guardado por mais tempo, do que o banco.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentarios } from '../test-support/sem-comentarios.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const ARQUIVO = path.join(AQUI, 'error.ts')

/** O ramo do ZodError, sem comentarios — o comentario cita `req.body` de proposito. */
function ramoDaValidacao(): string {
  const codigo = semComentarios(fs.readFileSync(ARQUIVO, 'utf8'))
  const i = codigo.indexOf('if (err instanceof ZodError) {')
  expect(i, 'nao achei o ramo do ZodError em error.ts').toBeGreaterThan(-1)
  const resto = codigo.slice(i)
  const fim = resto.indexOf('mensagemDeDuplicado')
  return fim > -1 ? resto.slice(0, fim) : resto
}

describe('recusa de validacao no log', () => {
  it('registra o campo recusado — senao 422 vira adivinhacao', () => {
    const ramo = ramoDaValidacao()

    expect(ramo).toContain('logger.warn')
    expect(ramo).toContain('validacao_recusou')
    // Sem a rota, saber que "algum campo foi recusado" nao ajuda a achar a tela.
    expect(ramo).toContain('req.originalUrl')
  })

  it('NAO registra o valor digitado', () => {
    const ramo = ramoDaValidacao()

    for (const proibido of ['req.body', 'err.issues', 'JSON.stringify(err)', 'formErrors']) {
      expect(
        ramo.includes(proibido),
        `O ramo do ZodError referencia \`${proibido}\`. O corpo recusado carrega ` +
        'senha de admin, token de gateway e CPF: o log leva NOME de campo e a ' +
        'mensagem do validador, nunca o conteudo.'
      ).toBe(false)
    }
  })

  /**
   * `fieldErrors` e um mapa campo -> mensagens do VALIDADOR. As mensagens sao
   * textos fixos ("Required", "Invalid email"), e nao o que a pessoa digitou —
   * e por isso ele pode ir para o log, ao contrario de `err.issues`, que traz
   * `received` com o valor.
   */
  it('a fonte e fieldErrors, que nao carrega valor', () => {
    expect(ramoDaValidacao()).toContain('flatten().fieldErrors')
  })
})
