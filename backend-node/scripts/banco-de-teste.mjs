/* global process, console */
// Sem shebang de proposito: este arquivo tambem e IMPORTADO pela trava
// (globalSetup), e um `#!` num modulo importado quebra o carregador de testes.
/**
 * Marca o banco configurado no .env como DESCARTAVEL — a unica condicao em
 * que a suite de testes aceita rodar.
 *
 *   npm run test:marcar-banco -- --banco rastor
 *   npm run test:marcar-banco -- --banco rastor_copia --copia-descartavel
 *
 * ─── O defeito que isto evita (17/09/2026) ────────────────────────────
 *
 * Numa maquina de desenvolvimento, `DATABASE_URL_POSTGRES` apontava para
 * `127.0.0.1:55432` — e essa porta era um TUNEL SSH para o PostgreSQL de
 * PRODUCAO (`ssh -f -N -L 55432:127.0.0.1:5433 rastor-tec`), nao o container
 * local. A suite e de integracao contra banco real: `test-support/dois-tenants.ts`
 * e `api.ts` fazem `deleteMany` em clients, invoices, service_orders, users,
 * rate_limits. Um `npm run test:resumo` ali rodaria contra as cinco empresas
 * reais.
 *
 * Conferir o host nao protege: um tunel TAMBEM e 127.0.0.1. O que protege e o
 * proprio banco dizer que e descartavel — uma marca que so existe onde alguem
 * a colocou de proposito, e que producao nunca recebe. A trava que le a marca
 * e `trava-do-banco-de-teste.mjs` (globalSetup do vitest).
 *
 * Onde fica a marca:
 *   PostgreSQL  COMMENT ON DATABASE — sobrevive a `prisma db push`, que
 *               apagaria uma tabela fora do schema.
 *   MariaDB     tabela `rastor_banco_de_teste` (MariaDB nao tem comentario de
 *               banco). Um `db push` posterior a remove; e so marcar de novo.
 *
 * Este script tambem pode ser apontado por engano para producao, entao ele
 * RECUSA um banco com volume de producao (empresa com centenas de veiculos) —
 * a menos que se declare `--copia-descartavel`, para uma copia restaurada.
 */
import 'dotenv/config'
import { pathToFileURL } from 'node:url'
import { clientePrisma, bancoEmUso } from '../prisma/cliente.mjs'

/** Texto da marca. Precisa ser IGUAL ao lido pela trava. */
export const MARCA = 'rastor:banco-de-teste-descartavel'
export const TABELA_DA_MARCA_MYSQL = 'rastor_banco_de_teste'

/**
 * A maior empresa de producao tinha 403 veiculos em 28/08/2026; o seed de
 * demonstracao cria poucas dezenas. 300 separa os dois com folga.
 */
const VEICULOS_DE_PRODUCAO = 300

export const ehPostgres = () => (process.env.DB_PROVIDER ?? 'mysql') === 'postgres'

/** host:porta/banco da URL em uso — sem usuario nem senha. */
export function destinoLegivel() {
  const bruta = ehPostgres() ? process.env.DATABASE_URL_POSTGRES : process.env.DATABASE_URL
  try {
    const u = new URL(bruta ?? '')
    return `${u.hostname}:${u.port || '(padrao)'}${u.pathname}`
  } catch {
    return '(URL do banco ausente ou ilegivel)'
  }
}

/** true quando o banco conectado carrega a marca de descartavel. */
export async function bancoEstaMarcado(prisma) {
  if (ehPostgres()) {
    const r = await prisma.$queryRawUnsafe(
      `SELECT pg_catalog.shobj_description(d.oid, 'pg_database') AS marca
         FROM pg_catalog.pg_database d
        WHERE d.datname = current_database()`
    )
    return r[0]?.marca === MARCA
  }
  const r = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS n FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = '${TABELA_DA_MARCA_MYSQL}'`
  )
  return Number(r[0]?.n ?? 0) > 0
}

async function nomeDoBanco(prisma) {
  const r = await prisma.$queryRawUnsafe(
    ehPostgres() ? 'SELECT current_database() AS nome' : 'SELECT DATABASE() AS nome'
  )
  return String(r[0]?.nome ?? '')
}

async function maiorFrota(prisma) {
  // Pergunta se a tabela existe em vez de consultar e capturar o erro: uma
  // consulta que falha pode derrubar a conexao (o PGlite usado para testar
  // este script faz isso) e o COMMENT seguinte morreria junto.
  const existe = await prisma.$queryRawUnsafe(
    ehPostgres()
      ? "SELECT to_regclass('public.vehicles') IS NOT NULL AS ok"
      : "SELECT COUNT(*) > 0 AS ok FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'vehicles'"
  )
  const ok = existe[0]?.ok // boolean no PostgreSQL, 0/1 no MariaDB
  if (!(ok === true || Number(ok) > 0)) return 0 // sem schema: nada de producao

  const r = await prisma.$queryRawUnsafe(
    'SELECT COALESCE(MAX(n), 0) AS n FROM (SELECT COUNT(*) AS n FROM vehicles GROUP BY tenant_id) t'
  )
  return Number(r[0]?.n ?? 0)
}

function argumento(nome) {
  const i = process.argv.indexOf(nome)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function principal() {
  const pedido = argumento('--banco')
  const copia = process.argv.includes('--copia-descartavel')
  const destino = destinoLegivel()

  console.log(`destino: ${bancoEmUso()} em ${destino}`)
  if (!pedido) {
    console.error('Informe o nome do banco para confirmar: --banco <nome>')
    process.exit(2)
  }

  const prisma = await clientePrisma()
  try {
    const nome = await nomeDoBanco(prisma)
    if (nome !== pedido) {
      console.error(`RECUSADO: o banco conectado e "${nome}", nao "${pedido}".`)
      process.exit(1)
    }

    const frota = await maiorFrota(prisma)
    if (frota >= VEICULOS_DE_PRODUCAO && !copia) {
      console.error(
        `RECUSADO: uma empresa deste banco tem ${frota} veiculos — volume de PRODUCAO.\n` +
        `Confira se ${destino} nao e um tunel para a VPS. Se for uma copia restaurada\n` +
        'e descartavel, repita com --copia-descartavel.'
      )
      process.exit(1)
    }

    if (ehPostgres()) {
      const ident = '"' + nome.replaceAll('"', '""') + '"'
      await prisma.$executeRawUnsafe(`COMMENT ON DATABASE ${ident} IS '${MARCA}'`)
    } else {
      await prisma.$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS ${TABELA_DA_MARCA_MYSQL} (marcado_em DATETIME NOT NULL)`
      )
      await prisma.$executeRawUnsafe(`INSERT INTO ${TABELA_DA_MARCA_MYSQL} VALUES (NOW())`)
    }
    console.log(`banco "${nome}" marcado como descartavel — a suite de testes pode rodar nele.`)
  } finally {
    await prisma.$disconnect()
  }
}

// So executa quando chamado direto; a trava importa as funcoes acima.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
