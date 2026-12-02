import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * O GEMEO MARIADB NAO PODE DIVERGIR EM SILENCIO.
 *
 * ─── Por que dois schemas, e por que isso e um risco ──────────────────
 *
 * `schema.postgres.prisma` e o banco de producao desde 19/08/2026;
 * `schema.prisma` (MariaDB) e o **plano de volta** — trocar `DB_PROVIDER` e
 * recriar a api desfaz o corte sem deploy. Os dois sao mantidos a mao, e toda
 * mudanca precisa entrar nos DOIS.
 *
 * Todas as outras guardas deste projeto afirmam sobre o schema EM USO, e isso
 * esta certo. Mas significa que o gemeo pode ficar para tras sem nada acusar, e
 * so falhar **no dia em que alguem trocar `DB_PROVIDER` para voltar atras** —
 * que e, por definicao, o dia em que nada mais pode dar errado.
 *
 * ─── O que ela compara, e o que ela NAO compara ───────────────────────
 *
 * Compara o que descreve o MODELO: quais tabelas existem, quais colunas cada
 * uma tem, o tipo Prisma de cada coluna (com a opcionalidade junto), os enums
 * e quantos indices cada modelo declara.
 *
 * NAO compara os tipos NATIVOS (`@db.*`), porque e exatamente ali que os dois
 * dialetos precisam divergir — e medido: `UnsignedBigInt` aparece 230 vezes no
 * MariaDB e zero no PostgreSQL; `SmallInt` sao 30 la e 3 aqui; `LongText` so
 * existe de um lado. Uma guarda que exigisse igualdade nisso seria vermelha
 * para sempre, e vermelho permanente ensina a ignorar a suite.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const PRISMA = path.resolve(AQUI, '../../prisma')

const POSTGRES = path.join(PRISMA, 'schema.postgres.prisma')
const MYSQL = path.join(PRISMA, 'schema.prisma')

/** Uma coluna: o tipo Prisma, sem o tipo nativo do banco. */
type Colunas = Map<string, string>

interface Modelo {
  colunas: Colunas
  indices: number
  unicos: number
}

function lerSchema(arquivo: string): Map<string, Modelo> {
  const fonte = fs.readFileSync(arquivo, 'utf8').replace(/\r\n?/g, '\n')
  const saida = new Map<string, Modelo>()

  for (const m of fonte.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const corpo = m[2]!
    const colunas: Colunas = new Map()

    // `^ {2}nome tipo` — a indentacao de dois espacos e o que separa coluna de
    // atributo de bloco (`@@index`, que vem com a mesma indentacao mas comeca
    // com `@`).
    for (const c of corpo.matchAll(/^ {2}(\w+)\s+(\S+)/gm)) {
      colunas.set(c[1]!, c[2]!)
    }

    saida.set(m[1]!, {
      colunas,
      indices: (corpo.match(/@@index/g) ?? []).length,
      unicos: (corpo.match(/@@unique/g) ?? []).length,
    })
  }

  return saida
}

function lerEnums(arquivo: string): Map<string, string[]> {
  const fonte = fs.readFileSync(arquivo, 'utf8').replace(/\r\n?/g, '\n')
  const saida = new Map<string, string[]>()
  for (const m of fonte.matchAll(/^enum (\w+) \{([\s\S]*?)^\}/gm)) {
    saida.set(
      m[1]!,
      m[2]!
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('//')),
    )
  }
  return saida
}

const pg = lerSchema(POSTGRES)
const my = lerSchema(MYSQL)

describe('os dois schemas Prisma descrevem o mesmo modelo', () => {
  it('a guarda leu os dois arquivos inteiros', () => {
    // A COLHEITA ANTES DO RESULTADO. Um extrator que lesse zero modelo daria o
    // mesmo verde de dois schemas iguais — a cegueira que este projeto ja
    // pagou quatro vezes.
    expect(pg.size, 'nao li modelo nenhum do schema PostgreSQL').toBeGreaterThan(70)
    expect(my.size, 'nao li modelo nenhum do schema MariaDB').toBeGreaterThan(70)

    // E uma tabela conhecida esta entre elas.
    expect(pg.has('users')).toBe(true)
    expect(my.has('users')).toBe(true)
    expect(pg.get('users')!.colunas.size).toBeGreaterThan(10)
  })

  it('as mesmas tabelas existem dos dois lados', () => {
    const soNoPostgres = [...pg.keys()].filter((t) => !my.has(t)).sort()
    const soNoMariadb = [...my.keys()].filter((t) => !pg.has(t)).sort()

    expect(
      { soNoPostgres, soNoMariadb },
      'Uma tabela entrou num schema e nao no outro. O gemeo MariaDB e o plano de ' +
        'volta: trocar DB_PROVIDER com ele defasado sobe uma instalacao a que falta ' +
        'estrutura que o codigo espera — e isso so se descobre no dia em que voltar ' +
        'atras ja era a unica saida.',
    ).toEqual({ soNoPostgres: [], soNoMariadb: [] })
  })

  it('as mesmas colunas, com o mesmo tipo Prisma e a mesma opcionalidade', () => {
    const divergencias: string[] = []

    for (const [tabela, modeloPg] of pg) {
      const modeloMy = my.get(tabela)
      if (!modeloMy) continue // ja acusado no teste acima

      for (const [coluna, tipo] of modeloPg.colunas) {
        const outro = modeloMy.colunas.get(coluna)
        if (outro === undefined) {
          divergencias.push(`${tabela}.${coluna}: so no PostgreSQL`)
        } else if (outro !== tipo) {
          // O tipo aqui e o de PRISMA (`String?`, `BigInt`, `DateTime`), e nao
          // o nativo — ver o cabecalho. `String` contra `String?` e divergencia
          // de verdade: muda se a coluna aceita nulo.
          divergencias.push(`${tabela}.${coluna}: pg=${tipo} mariadb=${outro}`)
        }
      }

      for (const coluna of modeloMy.colunas.keys()) {
        if (!modeloPg.colunas.has(coluna)) {
          divergencias.push(`${tabela}.${coluna}: so no MariaDB`)
        }
      }
    }

    expect(divergencias, 'Coluna divergente entre os dois schemas').toEqual([])
  })

  it('a mesma quantidade de indices e de unicos por tabela', () => {
    // Nao compara a DEFINICAO de cada indice: nem toda forma e expressavel nos
    // dois dialetos — indice sobre expressao e parcial nao existem no MariaDB,
    // e por isso a v6.8.20 os escreveu como coluna gerada la. A contagem pega o
    // caso comum (alguem acrescentou o indice de um lado so) sem acusar a
    // diferenca que e legitima.
    const divergencias: string[] = []
    for (const [tabela, a] of pg) {
      const b = my.get(tabela)
      if (!b) continue
      if (a.indices !== b.indices) {
        divergencias.push(`${tabela}: @@index pg=${a.indices} mariadb=${b.indices}`)
      }
      if (a.unicos !== b.unicos) {
        divergencias.push(`${tabela}: @@unique pg=${a.unicos} mariadb=${b.unicos}`)
      }
    }
    expect(divergencias).toEqual([])
  })

  it('os mesmos enums, com os mesmos valores', () => {
    const ePg = lerEnums(POSTGRES)
    const eMy = lerEnums(MYSQL)

    expect(ePg.size, 'nao li enum nenhum').toBeGreaterThan(0)
    expect([...ePg.keys()].sort()).toEqual([...eMy.keys()].sort())

    for (const [nome, valores] of ePg) {
      // Valor a mais de um lado deixa o codigo gravar algo que o outro banco
      // recusa — e a recusa aparece so na troca de DB_PROVIDER.
      expect(eMy.get(nome), `enum ${nome}`).toEqual(valores)
    }
  })
})

describe('a guarda enxerga a divergencia', () => {
  /**
   * A prova de que os testes acima nao passam por nao saber olhar. Sem isto,
   * "0 divergencias" seria indistinguivel de "nao sei comparar".
   */
  it('detecta tabela, coluna e tipo plantados', () => {
    const base = `
model exemplo {
  id     BigInt   @id
  nome   String   @db.VarChar(80)
  ativo  Int?     @db.SmallInt

  @@index([nome])
  @@map("exemplo")
}
`
    const outro = `
model exemplo {
  id     BigInt   @id
  nome   String?  @db.VarChar(80)

  @@map("exemplo")
}

model so_de_um_lado {
  id BigInt @id
}
`
    const tmp = path.join(PRISMA, '.guarda-de-teste.prisma')
    const tmp2 = path.join(PRISMA, '.guarda-de-teste-2.prisma')
    fs.writeFileSync(tmp, base)
    fs.writeFileSync(tmp2, outro)

    try {
      const a = lerSchema(tmp)
      const b = lerSchema(tmp2)

      expect(a.size, 'o extrator nao leu o modelo plantado').toBe(1)
      expect([...b.keys()].filter((t) => !a.has(t))).toEqual(['so_de_um_lado'])
      // `ativo` some, e `nome` muda de obrigatorio para opcional.
      expect(b.get('exemplo')!.colunas.has('ativo')).toBe(false)
      expect(a.get('exemplo')!.colunas.get('nome')).toBe('String')
      expect(b.get('exemplo')!.colunas.get('nome')).toBe('String?')
      // E o indice que sumiu.
      expect(a.get('exemplo')!.indices).toBe(1)
      expect(b.get('exemplo')!.indices).toBe(0)
    } finally {
      fs.rmSync(tmp, { force: true })
      fs.rmSync(tmp2, { force: true })
    }
  })
})
