import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * O MODELO DE CONTRATO PADRAO (`prisma/modelos/contrato-rastreamento.md`).
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 * A geracao troca `{chave}` por valor com um `split().join()` — e o que ela
 * NAO conhece fica no texto, literal. `{empresa_razao}` numa clausula vira
 * `{empresa_razao}` no PDF que o cliente assina.
 *
 * Pior que a mensagem da regua, porque contrato nao se relê: sai por link,
 * a pessoa assina, e o erro fica num documento com valor juridico.
 *
 * ─── E o outro lado: variavel que existe mas esta VAZIA ───────────────
 * `variaveisDaEmpresa` devolve string vazia para parametro nao preenchido.
 * Isso este teste NAO pega — e nem poderia, porque depende do cadastro de
 * cada empresa, que muda. Quem avisa e o `seed-contrato.mjs`, ao gravar, e
 * por isso ele imprime a lista de campos em branco.
 *
 * ─── Por que le o arquivo, e nao uma copia ────────────────────────────
 * Copiar o texto para ca criaria duas verdades: alguem corrige uma clausula,
 * o teste segue verde sobre a versao velha.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')
const MODELO = path.join(RAIZ, 'prisma', 'modelos', 'contrato-rastreamento.md')
const VARIAVEIS = path.join(AQUI, 'contracts.variaveis.ts')
const EMPRESA = path.resolve(AQUI, '..', 'empresa')

const modelo = () => fs.readFileSync(MODELO, 'utf8')

/**
 * As chaves que a geracao entrega.
 *
 * Sao duas fontes, e as duas sao lidas do CODIGO — lista escrita a mao aqui
 * envelheceria sozinha, que e o defeito que `variaveisDaEmpresa` ja cometeu
 * uma vez (tinha 26 chaves fixas enquanto o catalogo crescia).
 */
function chavesEntregues(): Set<string> {
  const chaves = new Set<string>()

  // 1. cliente, veiculo e data — o catalogo de `contracts.variaveis.ts`
  //
  // Eram literais `'{chave}':` dentro de `contracts.routes.ts` ate 10/09/2026,
  // quando viraram catalogo para que a TELA pudesse lista-los sem manter copia
  // (ver o cabecalho daquele arquivo). Esta guarda reprovou na hora da
  // mudanca, dizendo que nao achava `cliente_nome` — que e exatamente o
  // servico que se espera dela.
  const catalogoDoDocumento = fs.readFileSync(VARIAVEIS, 'utf8')
  for (const m of catalogoDoDocumento.matchAll(/chave:\s*'(\w+)'/g)) chaves.add(m[1] ?? '')

  // 2. apelidos de empresa — literais em `empresa.parametros.ts`
  const params = fs.readFileSync(path.join(EMPRESA, 'empresa.parametros.ts'), 'utf8')
  for (const m of params.matchAll(/'\{(\w+)\}':/g)) chaves.add(m[1] ?? '')

  // 3. TODA chave do catalogo vira `{chave}` (o laco `genericas` em
  //    empresa.parametros.ts). Sem isto, `{multa_atraso}` e
  //    `{encarregado_email}` apareceriam como desconhecidas.
  const catalogo = fs.readFileSync(path.join(EMPRESA, 'empresa.catalogo.ts'), 'utf8')
  for (const m of catalogo.matchAll(/chave:\s*'(\w+)'/g)) chaves.add(m[1] ?? '')

  return chaves
}

describe('modelo de contrato padrao', () => {
  it('toda variavel do modelo existe na geracao', () => {
    const entregues = chavesEntregues()
    const usadas = [...new Set([...modelo().matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? ''))]
    const desconhecidas = usadas.filter((k) => !entregues.has(k))

    expect(
      desconhecidas,
      'Variavel que a geracao nao entrega. Ela fica LITERAL no contrato que o ' +
        'cliente assina:\n  ' + desconhecidas.join('\n  ')
    ).toEqual([])
  })

  /** A colheita, e nao so o casamento — a licao do byte 0x08. */
  it('o extrator acha variaveis de verdade nas duas pontas', () => {
    const entregues = chavesEntregues()
    expect(entregues.size, 'nao colhi as chaves da geracao').toBeGreaterThan(40)
    for (const conhecida of ['cliente_nome', 'placa', 'empresa_cnpj', 'foro', 'multa_atraso']) {
      expect(entregues.has(conhecida), `nao achei \`${conhecida}\` na geracao`).toBe(true)
    }

    const usadas = [...modelo().matchAll(/\{(\w+)\}/g)]
    expect(usadas.length, 'nao colhi variaveis do modelo').toBeGreaterThan(20)
  })

  /**
   * As secoes de instrucao nao podem voltar.
   *
   * O modelo recebido trazia um "guia de personalizacao" e "notas" que
   * explicam, em voz alta, por que clausulas do modelo ANTIGO eram abusivas —
   * leitura util para quem monta o contrato, e constrangedora dentro do
   * documento que o cliente assina.
   */
  it('nao carrega as secoes de instrucao do modelo generico', () => {
    const texto = modelo()
    expect(texto).not.toContain('GUIA RÁPIDO DE PERSONALIZAÇÃO')
    expect(texto).not.toContain('NOTAS DE PERSONALIZAÇÃO')
    expect(texto).not.toContain('apagar antes do uso comercial')
    expect(texto, 'sobrou o aviso de "modelo generico" no titulo').not.toContain('MODELO GENÉRICO')
  })

  /**
   * Colchete e a marca de campo nao preenchido.
   *
   * O modelo de origem usava `[MARCADOR]` para tudo que a empresa deveria
   * substituir. Um que escape vira, no documento assinado, um campo que
   * parece esquecido — e num contrato isso e o mesmo que estar esquecido.
   *
   * `( )` e `______` continuam valendo: sao campos para marcar e preencher a
   * mao, e o leitor os reconhece como tal.
   */
  it('nao sobrou marcador entre colchetes', () => {
    const sobras = [...new Set(
      [...modelo().matchAll(/\[[^\]\n]{2,40}\]/g)].map((m) => m[0])
    )]
    expect(
      sobras,
      'Marcador do modelo generico que nao virou variavel nem valor:\n  ' + sobras.join('\n  ')
    ).toEqual([])
  })

  /**
   * A clausula que nao pode sumir.
   *
   * "Isto nao e seguro" e a defesa central deste contrato: rastreamento nao
   * indeniza veiculo furtado, e e a confusao mais cara do setor. Se uma
   * edicao futura a remover, que seja com alguem tendo de mexer neste teste.
   */
  it('mantem a clausula de que o servico NAO e seguro', () => {
    const texto = modelo()
    expect(texto).toContain('NÃO SE CONFUNDE COM SEGURO')
    expect(texto).toContain('NÃO SÃO SEGURO')
  })
})
