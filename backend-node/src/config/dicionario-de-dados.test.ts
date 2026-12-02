import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gerarDicionario, DESTINO } from '../../prisma/dicionario-de-dados.mjs'
import { SEGREDOS, todosOsSegredos } from '../modules/privacidade/sensibilidade.catalogo.js'

/**
 * O DICIONARIO DE DADOS NAO PODE DESCREVER OUTRO BANCO.
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 *
 * `technical_history` ficou listada no `CLAUDE.md` como tabela do sistema da
 * v3.0 ate 27/08/2026, e **nunca existiu** — nem no schema, nem no banco.
 * Documentacao que promete tabela inexistente e pior que documentacao
 * ausente: ela manda procurar o que nao ha, e quem procura conclui que quebrou
 * alguma coisa.
 *
 * O dicionario e GERADO justamente para nao poder mentir assim. Mas gerado uma
 * vez e commitado, ele volta a poder envelhecer — e um arquivo gerado
 * desatualizado engana MAIS que um escrito a mao, porque tem cara de
 * automatico e ninguem desconfia.
 *
 * Esta guarda regera e compara. Schema mudou e o arquivo nao, ela reprova.
 *
 * ─── Por que ela IMPORTA o gerador em vez de reimplementa-lo ──────────
 *
 * Reimplementar a leitura do schema aqui seria uma segunda verdade sobre o
 * mesmo formato, e as duas divergiriam — o `.mjs` mudaria, o teste continuaria
 * verde comparando o que ele proprio produz. Importando, o que este arquivo
 * afirma e sobre o gerador DE VERDADE, o mesmo que a pessoa roda na mao.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_REPO = path.resolve(AQUI, '../../..')

const normalizar = (t: string) => t.replace(/\r\n?/g, '\n')

describe('o dicionario esta em dia com os schemas', () => {
  it('o arquivo existe', () => {
    expect(
      fs.existsSync(DESTINO),
      'Rode: node backend-node/prisma/dicionario-de-dados.mjs',
    ).toBe(true)
  })

  it('o conteudo commitado e o que o gerador produz hoje', () => {
    const commitado = normalizar(fs.readFileSync(DESTINO, 'utf8'))
    const agora = normalizar(gerarDicionario())

    expect(
      commitado === agora,
      'docs/DICIONARIO-DE-DADOS.md esta DEFASADO em relacao a ' +
        'prisma/schema.postgres.prisma ou aos catalogos de privacidade. ' +
        'Rode: node backend-node/prisma/dicionario-de-dados.mjs',
    ).toBe(true)
  })
})

describe('o dicionario diz o que precisa dizer', () => {
  const texto = normalizar(fs.readFileSync(DESTINO, 'utf8'))

  it('avisa, no topo, que e gerado', () => {
    // Sem isto alguem corrige uma linha aqui, o commit passa, e a correcao
    // desaparece na proxima geracao — sem nada avisar.
    expect(texto.slice(0, 1200)).toMatch(/GERADO/)
    expect(texto.slice(0, 1200)).toContain('dicionario-de-dados.mjs')
  })

  it('a colheita: leu o schema inteiro, e nao um pedaco', () => {
    // A COLHEITA ANTES DO RESULTADO. Um gerador que lesse cinco tabelas
    // produziria um arquivo bem formatado e igualmente "em dia".
    const noSchema = (
      fs.readFileSync(path.join(RAIZ_REPO, 'backend-node/prisma/schema.postgres.prisma'), 'utf8').match(/^model /gm) ??
      []
    ).length
    expect(noSchema).toBeGreaterThan(70)

    const noDoc = (texto.match(/^### `/gm) ?? []).length
    expect(noDoc, `o schema tem ${noSchema} modelos e o dicionario descreve ${noDoc}`).toBe(noSchema)
  })

  it('toda credencial aparece marcada como segredo', () => {
    // O uso pratico do documento: "o que nao pode sair num relatorio". Se uma
    // credencial saisse sem marca, o dicionario estaria ativamente enganando
    // quem o consulta para decidir o que mostrar.
    const segredos = todosOsSegredos()
    expect(segredos.length).toBeGreaterThanOrEqual(17)

    for (const chave of segredos) {
      const coluna = chave.split('.')[1]
      const linha = texto.split('\n').find((l) => l.startsWith(`| \`${coluna}\` |`) && l.includes('segredo'))
      expect(linha, `${chave} nao aparece marcada como segredo no dicionario`).toBeTruthy()
    }
  })

  it('a chave que apareceu num print esta la, com a cicatriz', () => {
    // Concreto, e nao generico: e o incidente que originou o item 9 da
    // vistoria de 04/09/2026.
    expect(SEGREDOS.tenants.integ_billing_token).toContain('print')
    expect(texto).toContain('integ_billing_token')
  })

  it('explica que segredo vence pessoal', () => {
    // A regra de precedencia e o unico ponto do documento em que uma leitura
    // errada tem consequencia — `users.senha` num dossie de LGPD.
    expect(texto).toMatch(/users\.senha/)
    expect(texto).toMatch(/[Ss]egredo vence pessoal/)
  })
})
