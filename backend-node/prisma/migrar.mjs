/**
 * Migrador do RASTOR — aplica os deltas de `prisma/sql/` e registra o que ja foi.
 *
 * ─── Por que este arquivo existe ──────────────────────────────────────
 *
 * Ate 21/08/2026 NADA aplicava `prisma/sql/*.sql`. Os 19 arquivos eram
 * executados a mao, um a um, com `psql < arquivo`, e nao havia registro de
 * quais tinham entrado em qual banco. Consequencias medidas na auditoria:
 *
 *   1. Instalacao nova nao reproduzia producao. `prisma db push` cria a
 *      estrutura do schema, mas 6 coisas NAO sao expressaveis nele — indice
 *      sobre expressao, coluna gerada, correcao de dado — e ficavam de fora
 *      sem que nada avisasse.
 *
 *   2. `sem_placa` era coluna GERADA no MariaDB. No corte para PostgreSQL o
 *      `db push` a recriou como coluna comum: os valores vieram copiados e
 *      congelaram. O veiculo 403 (placa AXT7902, cadastrado em 20/08) ficou
 *      com `sem_placa` nulo, e como o PostgreSQL ordena nulo por ultimo, um
 *      veiculo COM placa passou a aparecer depois dos 91 sem placa. A coluna
 *      existia justamente para evitar isso.
 *
 *   3. 13 dos 19 deltas sao MySQL puro (`AFTER`, `UNSIGNED`, `ADD INDEX`) e
 *      quebram no PostgreSQL. Rodar a pasta inteira num banco novo falhava no
 *      segundo arquivo.
 *
 * ─── Como funciona ────────────────────────────────────────────────────
 *
 *   prisma/sql/*.sql             delta versionado, aplicado UMA vez e
 *                                registrado em `schema_migrations`
 *   prisma/sql/repetiveis/*.sql  reaplicado a CADA execucao, porque o
 *                                `prisma db push` desfaz o que eles fazem
 *
 * Cada arquivo declara o banco a que serve, na primeira linha:
 *
 *   -- dialeto: postgres | mysql | ambos
 *
 * O que nao serve ao banco ativo e registrado como `nao_aplicavel` — fica
 * anotado, e nao volta a ser tentado. Sem essa marca, todo deploy tentaria de
 * novo os 13 deltas de MariaDB contra o PostgreSQL e falharia sempre.
 *
 * ─── Uso ──────────────────────────────────────────────────────────────
 *
 *   npm run db:migrar            aplica o que falta
 *   npm run db:migrar -- --lista mostra o estado sem gravar nada
 *
 * O banco vem de `DB_PROVIDER` no `.env`, igual ao resto do sistema.
 */
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { clientePrisma, bancoEmUso } from './cliente.mjs'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const PASTA_SQL = path.join(AQUI, 'sql')
const PASTA_REPETIVEIS = path.join(PASTA_SQL, 'repetiveis')
/**
 * O que precisa acontecer ANTES do `prisma db push`.
 *
 * Existe por um caso concreto: enquanto `vehicles.sem_placa` for coluna GERADA,
 * o push nem comeca — ele tenta reconciliar a coluna com o `Int?` do schema e o
 * PostgreSQL recusa ("column is a generated column"). O migrador normal roda
 * DEPOIS do push, entao nunca teria a chance de desfazer.
 *
 * Vale para banco restaurado de dump anterior a 21/08/2026, que e um caminho
 * previsto no RUNBOOK.
 */
const PASTA_PREPARACAO = path.join(PASTA_SQL, 'antes-do-push')

const SOMENTE_LISTAR = process.argv.includes('--lista')
/** Roda so a pasta `antes-do-push/` e sai. Usado pelo deploy antes do push. */
const SO_PREPARACAO = process.argv.includes('--antes-do-push')
/**
 * Resolvido DEPOIS de conectar, e nao na carga do modulo.
 *
 * `import 'dotenv/config'` procura o `.env` no diretorio ATUAL. Chamado de
 * outro lugar (`cd prisma && node migrar.mjs`), ele nao acha nada — e uma
 * constante calculada aqui em cima congelaria em `mysql`. O cliente do Prisma,
 * que carrega o `.env` por conta propria ao ser criado, conectaria no
 * PostgreSQL do mesmo jeito.
 *
 * O resultado seria o migrador aplicando os deltas de MariaDB contra o
 * PostgreSQL e registrando os de PostgreSQL como `nao_aplicavel` — ou seja,
 * gravando no banco a decisao errada, de forma permanente. Foi visto na
 * pratica: o cabecalho imprimiu "banco ativo: PostgreSQL (DB_PROVIDER=mysql)".
 *
 * O mesmo cuidado, pelo mesmo motivo, esta em prisma/cliente.mjs.
 */
let PROVIDER = 'mysql'
const resolverProvider = () =>
  ((process.env.DB_PROVIDER ?? 'mysql') === 'postgres' ? 'postgres' : 'mysql')

// ────────────────────────────────────────────────────────────
// Leitura dos arquivos
// ────────────────────────────────────────────────────────────

/**
 * Dialeto declarado no cabecalho do arquivo.
 *
 * Sem declaracao o arquivo e RECUSADO, e nao assumido como portavel. Assumir
 * foi o que produziu a pasta atual: treze arquivos de MariaDB convivendo com
 * seis de PostgreSQL sem nada dizendo qual era qual, descobertos so quando
 * quebraram.
 */
function dialetoDe(conteudo, nome) {
  const m = conteudo.match(/^--\s*dialeto:\s*(postgres|mysql|ambos)\s*$/mi)
  if (!m) {
    throw new Error(
      `${nome}: falta o cabecalho "-- dialeto: postgres|mysql|ambos".\n` +
      '  Declare a que banco o arquivo serve — ver o topo de prisma/migrar.mjs.'
    )
  }
  return m[1].toLowerCase()
}

function listarSql(pasta) {
  if (!fs.existsSync(pasta)) return []
  return fs.readdirSync(pasta).filter((f) => f.endsWith('.sql')).sort()
}

/**
 * Quebra o arquivo em comandos.
 *
 * `$executeRawUnsafe` manda UM comando por chamada — o protocolo estendido do
 * driver nao aceita varios separados por `;`. Entao a quebra e nossa.
 *
 * Respeita aspas simples, comentarios de linha e bloco, e corpo delimitado por
 * `$$` (usado nos blocos `DO` do PostgreSQL). Sem isso, um `;` dentro de um
 * `DO $$ ... $$` cortaria o bloco no meio e o erro apareceria como sintaxe
 * invalida num pedaco que ninguem escreveu.
 */
function separarComandos(sql) {
  const comandos = []
  let atual = ''
  let i = 0
  let emAspas = false
  let tagDollar = null

  while (i < sql.length) {
    const c = sql[i]
    const resto = sql.slice(i)

    if (!emAspas && !tagDollar) {
      if (resto.startsWith('--')) {
        const fim = sql.indexOf('\n', i)
        i = fim === -1 ? sql.length : fim + 1
        continue
      }
      if (resto.startsWith('/*')) {
        const fim = sql.indexOf('*/', i)
        i = fim === -1 ? sql.length : fim + 2
        continue
      }
      const abre = resto.match(/^\$([A-Za-z_]*)\$/)
      if (abre) {
        tagDollar = abre[0]
        atual += tagDollar
        i += tagDollar.length
        continue
      }
    }

    if (tagDollar) {
      if (resto.startsWith(tagDollar)) {
        atual += tagDollar
        i += tagDollar.length
        tagDollar = null
        continue
      }
      atual += c
      i++
      continue
    }

    if (c === "'") {
      // '' dentro de string e um apostrofo escapado, nao o fim dela.
      if (emAspas && sql[i + 1] === "'") {
        atual += "''"
        i += 2
        continue
      }
      emAspas = !emAspas
      atual += c
      i++
      continue
    }

    if (c === ';' && !emAspas) {
      if (atual.trim()) comandos.push(atual.trim())
      atual = ''
      i++
      continue
    }

    atual += c
    i++
  }

  if (atual.trim()) comandos.push(atual.trim())
  return comandos
}

/**
 * Soma do que o arquivo FAZ, nao do que ele diz.
 *
 * Comentario e espaco saem antes de somar. Sem isso, corrigir uma frase num
 * delta ja aplicado dispararia o aviso de "editado depois de aplicado" para
 * sempre, e o aviso deixaria de significar alguma coisa — que e como um alarme
 * util vira ruido que todo mundo ignora.
 */
function somaDe(texto) {
  const semRuido = texto
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  return crypto.createHash('sha256').update(semRuido).digest('hex').slice(0, 16)
}

// ────────────────────────────────────────────────────────────
// Registro
// ────────────────────────────────────────────────────────────

/**
 * A tabela de controle. Criada com SQL do dialeto ativo porque ela nasce ANTES
 * de qualquer coisa — nao da para depender do Prisma Client para cria-la, e
 * ela nao esta no schema de proposito: quem a gerencia e este arquivo.
 */
async function garantirRegistro(prisma) {
  const ddl = PROVIDER === 'postgres'
    ? `CREATE TABLE IF NOT EXISTS schema_migrations (
         nome        VARCHAR(160) PRIMARY KEY,
         soma        VARCHAR(32)  NOT NULL,
         dialeto     VARCHAR(10)  NOT NULL,
         situacao    VARCHAR(20)  NOT NULL,
         aplicado_em TIMESTAMP    NOT NULL
       )`
    : `CREATE TABLE IF NOT EXISTS schema_migrations (
         nome        VARCHAR(160) NOT NULL,
         soma        VARCHAR(32)  NOT NULL,
         dialeto     VARCHAR(10)  NOT NULL,
         situacao    VARCHAR(20)  NOT NULL,
         aplicado_em DATETIME(3)  NOT NULL,
         PRIMARY KEY (nome)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  await prisma.$executeRawUnsafe(ddl)
}

async function jaAplicadas(prisma) {
  const linhas = await prisma.$queryRawUnsafe(
    'SELECT nome, soma, situacao FROM schema_migrations'
  )
  return new Map(linhas.map((l) => [l.nome, l]))
}

async function registrar(prisma, nome, soma, dialeto, situacao) {
  const agora = new Date()
  if (PROVIDER === 'postgres') {
    await prisma.$executeRawUnsafe(
      `INSERT INTO schema_migrations (nome, soma, dialeto, situacao, aplicado_em)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (nome) DO UPDATE SET soma = $2, situacao = $4, aplicado_em = $5`,
      nome, soma, dialeto, situacao, agora
    )
  } else {
    await prisma.$executeRawUnsafe(
      `INSERT INTO schema_migrations (nome, soma, dialeto, situacao, aplicado_em)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE soma = VALUES(soma), situacao = VALUES(situacao), aplicado_em = VALUES(aplicado_em)`,
      nome, soma, dialeto, situacao, agora
    )
  }
}

// ────────────────────────────────────────────────────────────
// Execucao
// ────────────────────────────────────────────────────────────

async function aplicar(prisma, caminho, nome) {
  const sql = fs.readFileSync(caminho, 'utf8')
  for (const comando of separarComandos(sql)) {
    await prisma.$executeRawUnsafe(comando)
  }
}

async function main() {
  const prisma = await clientePrisma()
  // Depois do cliente: e ele que termina de carregar o ambiente.
  PROVIDER = resolverProvider()
  const banco = bancoEmUso()
  console.log(`migrador do RASTOR — banco ativo: ${banco} (DB_PROVIDER=${PROVIDER})`)

  // Preparacao: roda antes do push e sai. Nao passa pelo registro — sao
  // correcoes de estado que o push nao tolera encontrar.
  if (SO_PREPARACAO) {
    for (const arquivo of listarSql(PASTA_PREPARACAO)) {
      const caminho = path.join(PASTA_PREPARACAO, arquivo)
      const dialeto = dialetoDe(fs.readFileSync(caminho, 'utf8'), arquivo)
      if (dialeto !== 'ambos' && dialeto !== PROVIDER) continue
      process.stdout.write(`  ↑ antes-do-push/${arquivo} ... `)
      await aplicar(prisma, caminho, arquivo)
      console.log('ok')
    }
    await prisma.$disconnect()
    return
  }

  await garantirRegistro(prisma)
  const registro = await jaAplicadas(prisma)

  const resumo = { aplicados: 0, pulados: 0, naoAplicaveis: 0, repetidos: 0, alterados: [] }

  // ── 1. Deltas versionados ────────────────────────────────
  for (const arquivo of listarSql(PASTA_SQL)) {
    const caminho = path.join(PASTA_SQL, arquivo)
    const sql = fs.readFileSync(caminho, 'utf8')
    const dialeto = dialetoDe(sql, arquivo)
    const soma = somaDe(sql)
    const anterior = registro.get(arquivo)

    if (anterior) {
      // Arquivo ja aplicado que MUDOU no disco. Nao reaplicamos — o banco pode
      // ja ter a metade nova — mas tambem nao ficamos calados: delta e
      // historico, e reescrever um significa que dois bancos com o mesmo
      // registro tem estruturas diferentes.
      //
      // A soma e ATUALIZADA junto do aviso, de proposito. Sem isso o alarme
      // toca em toda execucao, para sempre, e alarme que sempre toca deixa de
      // ser lido — foi o que aconteceu na estreia: mudar a forma de calcular a
      // soma marcou os 20 deltas como "editados" de uma vez. Atualizando, o
      // aviso passa a significar exatamente "mudou desde a ultima execucao",
      // que e o que se quer saber.
      if (anterior.soma !== soma) {
        resumo.alterados.push(arquivo)
        if (!SOMENTE_LISTAR) await registrar(prisma, arquivo, soma, dialeto, anterior.situacao)
      }
      resumo.pulados++
      continue
    }

    if (dialeto !== 'ambos' && dialeto !== PROVIDER) {
      if (!SOMENTE_LISTAR) await registrar(prisma, arquivo, soma, dialeto, 'nao_aplicavel')
      console.log(`  – ${arquivo}  (dialeto ${dialeto}: nao se aplica a ${banco})`)
      resumo.naoAplicaveis++
      continue
    }

    if (SOMENTE_LISTAR) {
      console.log(`  ? ${arquivo}  (pendente)`)
      resumo.aplicados++
      continue
    }

    process.stdout.write(`  → ${arquivo} ... `)
    await aplicar(prisma, caminho, arquivo)
    await registrar(prisma, arquivo, soma, dialeto, 'aplicado')
    console.log('ok')
    resumo.aplicados++
  }

  // ── 2. Repetiveis ────────────────────────────────────────
  //
  // Rodam sempre, DEPOIS dos versionados, porque existem exatamente para
  // reconstruir o que o `prisma db push` desfaz — e o push roda antes deles no
  // fluxo de instalacao.
  for (const arquivo of listarSql(PASTA_REPETIVEIS)) {
    const caminho = path.join(PASTA_REPETIVEIS, arquivo)
    const sql = fs.readFileSync(caminho, 'utf8')
    const dialeto = dialetoDe(sql, arquivo)
    if (dialeto !== 'ambos' && dialeto !== PROVIDER) continue

    if (SOMENTE_LISTAR) {
      console.log(`  ? repetiveis/${arquivo}  (roda sempre)`)
      resumo.repetidos++
      continue
    }
    process.stdout.write(`  ↻ repetiveis/${arquivo} ... `)
    await aplicar(prisma, caminho, arquivo)
    console.log('ok')
    resumo.repetidos++
  }

  console.log(
    `\n${SOMENTE_LISTAR ? 'pendentes' : 'aplicados'}: ${resumo.aplicados} · ` +
    `ja estavam: ${resumo.pulados} · nao aplicaveis: ${resumo.naoAplicaveis} · ` +
    `repetiveis: ${resumo.repetidos}`
  )

  if (resumo.alterados.length) {
    console.warn(
      '\nATENCAO: estes deltas foram EDITADOS depois de aplicados:\n' +
      resumo.alterados.map((a) => `  - ${a}`).join('\n') +
      '\nO banco tem a versao antiga. Delta e historico: para mudar de novo,\n' +
      'crie um arquivo novo em vez de reescrever um ja aplicado.'
    )
  }

  await prisma.$disconnect()
}

main().catch(async (e) => {
  console.error('\nFALHOU:', e?.message ?? e)
  process.exit(1)
})
