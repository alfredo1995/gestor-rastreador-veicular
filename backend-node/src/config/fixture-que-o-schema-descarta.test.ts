import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { semComentarios } from '../test-support/sem-comentarios.js'
import { createSchema } from '../modules/clients/clients.controller.js'

/**
 * CAMPO QUE O ROTEIRO MANDA E O SCHEMA NAO CONHECE SOME EM SILENCIO.
 *
 * ─── O defeito que originou esta guarda (16/09/2026) ─────────────────
 *
 * `exercicio-cora.mjs` criava o pagador ficticio com `numero: '100'`. O
 * `createSchema` de `POST /clients` declara **`numero_endereco`**, e o
 * `z.object` do Zod REMOVE chave desconhecida em vez de recusar: a resposta e
 * **200**, o campo e descartado, e nada — em lugar nenhum — acusa.
 *
 * O pagador nasceu sem NUMERO. Medido em producao na empresa 62: o cliente 6,
 * criado em 16/09, estava com `numero_endereco` vazio, e o boleto emitido
 * contra ele saiu com um logradouro que **nao identifica imovel nenhum**. E a
 * v6.8.50 — "o cadastro pedia o logradouro e nao pedia o numero" — replantada
 * dentro do roteiro que existe para provar que a cobranca funciona.
 *
 * O resumo do exercicio dizia `OK cliente ficticio` nas duas vezes.
 *
 * ─── Por que a pergunta e feita ao PROPRIO schema ────────────────────
 *
 * Uma lista de nomes escrita aqui seria a terceira copia do mesmo fato, e
 * copia contra copia concorda quando as duas esquecem o mesmo campo — foi
 * exatamente assim que o numero do endereco da empresa passou por cinco testes
 * verdes. O schema e importado e consultado pelo `.shape`: campo novo, campo
 * renomeado ou campo removido aparecem sozinhos, sem ninguem atualizar nada.
 *
 * ─── O que ela NAO cobra ─────────────────────────────────────────────
 *
 * Que o roteiro mande todos os campos — muitos sao opcionais de proposito. O
 * que ela cobra e que tudo que ele manda seja LIDO. Silencio de campo
 * descartado e o unico desfecho que nao tem sintoma.
 */

const SCRIPTS = join(process.cwd(), 'scripts')

/** Os roteiros que criam pagador pela API. */
const ROTEIROS = ['exercicio-cora.mjs', 'exercicio-inter.mjs']

/**
 * As chaves do corpo que o roteiro manda para `POST /clients`.
 *
 * Sai de `cadastroDoPagador`, que existe justamente para a criacao e o reparo
 * mandarem o MESMO corpo — dois literais separados divergiriam, e o reparo
 * corrigiria o cadastro para um estado diferente do que a criacao produz.
 */
function camposQueOroteiroManda(nome: string): string[] {
  const fonte = semComentarios(readFileSync(join(SCRIPTS, nome), 'utf8'))
  const bloco = /function cadastroDoPagador\([^)]*\)\s*\{\s*return\s*\{([\s\S]*?)\n\s*\}\s*\n\}/.exec(fonte)
  if (!bloco) throw new Error(`${nome}: nao achei cadastroDoPagador`)

  const campos: string[] = []
  for (const linha of bloco[1].split('\n')) {
    const m = /^\s*([a-z_][a-z0-9_]*)\s*:/i.exec(linha)
    if (m) campos.push(m[1])
  }
  return campos
}

describe('o que o roteiro manda, o schema precisa ler', () => {
  // ─── A COLHEITA VEM ANTES DO RESULTADO ───────────────────────────
  // Guarda que extrai zero campo tem o mesmo verde de guarda satisfeita, e
  // neste projeto isso ja aconteceu cinco vezes.
  it('acha os roteiros e extrai o corpo que eles mandam', () => {
    expect(existsSync(SCRIPTS)).toBe(true)
    for (const nome of ROTEIROS) {
      const campos = camposQueOroteiroManda(nome)
      expect(campos.length, `${nome}: nenhum campo extraido`).toBeGreaterThan(5)
      // O campo do defeito TEM de estar entre os colhidos: sem esta linha,
      // um extrator que perdesse o endereco passaria varrendo o resto.
      expect(campos, `${nome} nao manda o numero do endereco`).toContain('numero_endereco')
    }
  })

  it('o schema conhece o campo do defeito, e nao conhece o nome errado', () => {
    // Prova que o detector discrimina: sem isto, um `.shape` vazio ou um
    // `Proxy` permissivo aprovaria qualquer nome.
    expect(Object.keys(createSchema.shape)).toContain('numero_endereco')
    expect(Object.keys(createSchema.shape)).not.toContain('numero')
  })

  it('nenhum campo enviado pelos roteiros e descartado pelo schema', () => {
    const aceitos = new Set(Object.keys(createSchema.shape))

    for (const nome of ROTEIROS) {
      const perdidos = camposQueOroteiroManda(nome).filter((c) => !aceitos.has(c))
      expect(
        perdidos,
        `${nome} manda ${perdidos.join(', ')}, que o createSchema de POST /clients nao declara. ` +
          `z.object REMOVE chave desconhecida: a resposta e 200 e o campo se perde em silencio — ` +
          `foi assim que o pagador do exercicio nasceu sem numero de endereco e o boleto saiu ` +
          `com um logradouro que nao identifica imovel nenhum.`
      ).toEqual([])
    }
  })

  // ─── A PROVA DE QUE ELA REPROVA ──────────────────────────────────
  it('reprova o corpo que os roteiros mandavam antes de 16/09/2026', () => {
    const aceitos = new Set(Object.keys(createSchema.shape))
    const comoEra = ['nome', 'cpf_cnpj', 'email', 'whatsapp', 'cep', 'endereco', 'numero', 'bairro']

    expect(comoEra.filter((c) => !aceitos.has(c))).toEqual(['numero'])
  })

  /**
   * O endereco do BOLETO, e nao o do cadastro.
   *
   * O Inter e o Mercado Pago recusam cobranca com endereco incompleto, e a
   * licao do MP (v6.8.48) foi literal: uma conferencia que cobre cinco dos
   * seis campos nao cobre 83%, cobre ZERO — porque o gateway lista os seis
   * sempre, faltando um ou faltando todos.
   */
  it('o roteiro manda os seis campos que o boleto imprime', () => {
    const DO_BOLETO = ['endereco', 'numero_endereco', 'bairro', 'cidade', 'estado', 'cep']
    for (const nome of ROTEIROS) {
      const campos = camposQueOroteiroManda(nome)
      const faltando = DO_BOLETO.filter((c) => !campos.includes(c))
      expect(faltando, `${nome} nao manda ${faltando.join(', ')} — o boleto sai com endereco pela metade`)
        .toEqual([])
    }
  })
})
