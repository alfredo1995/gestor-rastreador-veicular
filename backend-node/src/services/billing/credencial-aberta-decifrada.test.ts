/**
 * O campo NAO-segredo da credencial chega a tela em claro, e o segredo nao chega.
 *
 * ─── O defeito que originou esta guarda ───────────────────────────────
 *
 * Em 16/09/2026, na primeira empresa a ter credencial de Cora gravada, o
 * formulario de Empresas mostrou:
 *
 *     Client ID   ENC:QmObT3+r//uhpiVcQ6WCIed3MwE+/eF...
 *
 * `valoresAbertos` devolvia o valor CRU da coluna. A cifragem em
 * `gravarCredencialDeCobranca` e por COLUNA (`ENCRYPTED_FIELDS`), e nao por
 * "este campo e segredo?": `api_key` entra cifrada mesmo sendo declarada
 * `segredo: false` no registro. As duas decisoes estao certas isoladas, e
 * juntas produzem texto cifrado na tela.
 *
 * ─── Por que isso e defeito, e nao feiura ─────────────────────────────
 *
 * O campo e declarado ABERTO exatamente para o operador conferir o valor
 * contra o painel do banco antes de emitir — foi o que a v6.8.x chamou de
 * "Definido: true nao diz em que ambiente a empresa esta". Texto cifrado nao
 * se confere contra nada: quem o visse concluiria que a credencial foi gravada
 * errada e a regravaria, ou copiaria o proprio `ENC:...` de volta para o campo.
 *
 * ─── Por que guarda de TEXTO ──────────────────────────────────────────
 *
 * `valoresAbertos` nao e exportada, e exercita-la de ponta a ponta exigiria
 * banco. O `.env` de desenvolvimento deste projeto ja apontou para PRODUCAO
 * por tunel, e uma suite rodou contra ela em 30/08/2026 apagando duas tabelas.
 * Enquanto isso for verdade, guarda de arquivo e a escolha certa aqui.
 *
 * Como as outras deste projeto, ela afirma sobre a COLHEITA antes do
 * resultado: guarda que varre zero linha tem o mesmo verde de guarda
 * satisfeita, e ja nasceu cega quatro vezes aqui.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { semComentarios } from '../../test-support/sem-comentarios.js'

const ARQUIVO = join(process.cwd(), 'src/services/billing/credencial-do-tenant.ts')

function corpoDe(nome: string, fonte: string): string {
  const i = fonte.indexOf(`function ${nome}(`)
  expect(i, `a funcao ${nome} sumiu do arquivo`).toBeGreaterThan(-1)
  // Ate o proximo `function` do topo, que e onde ela termina.
  const j = fonte.indexOf('\nfunction ', i + 1)
  return fonte.slice(i, j === -1 ? undefined : j)
}

describe('credencial aberta chega decifrada a tela', () => {
  const fonte = semComentarios(readFileSync(ARQUIVO, 'utf8'))

  it('a colheita existe — ha o que olhar dentro dela', () => {
    expect(fonte.length, 'arquivo vazio apos limpar comentarios').toBeGreaterThan(500)
    const corpo = corpoDe('valoresAbertos', fonte)
    expect(corpo).toContain('c.segredo')
    expect(corpo.length, 'o corpo de valoresAbertos saiu vazio').toBeGreaterThan(80)
  })

  it('decifra o valor antes de devolve-lo', () => {
    // Este e o defeito: devolver `linha[campo]` cru.
    const corpo = corpoDe('valoresAbertos', fonte)
    expect(corpo, 'valoresAbertos nao decifra — o campo sai como ENC:...')
      .toMatch(/maybeDecrypt\s*\(/)
  })

  it('o segredo continua fora dos valores abertos', () => {
    // A correcao nao podia virar "mostra tudo decifrado". O `continue` que
    // barra campo segredo e o que separa uma coisa da outra, e sem ele a
    // chave privada do mTLS sairia em claro na resposta da tela.
    const corpo = corpoDe('valoresAbertos', fonte)
    expect(corpo, 'sumiu o corte que barra campo segredo').toMatch(/if\s*\(\s*c\.segredo\s*\)\s*continue/)
  })

  it('o prefixo ENC: nao e tratado a mao', () => {
    // `maybeDecrypt` ja devolve o proprio texto quando nao ha prefixo, entao
    // credencial antiga gravada em claro segue funcionando. Um `replace('ENC:')`
    // ou `startsWith('ENC:')` escrito aqui seria uma segunda implementacao da
    // mesma regra, e divergiria do `core/crypto.ts` no primeiro ajuste.
    const corpo = corpoDe('valoresAbertos', fonte)
    expect(corpo, 'reimplementa o prefixo em vez de usar maybeDecrypt').not.toContain("'ENC:'")
  })
})
