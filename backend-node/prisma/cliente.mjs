/**
 * Escolhe o cliente Prisma pelo DB_PROVIDER — a mesma decisao que
 * src/config/database.ts toma para a aplicacao.
 *
 * Existe porque os scripts .mjs (seeds e ferramentas) importavam
 * '@prisma/client' direto, que e SEMPRE o cliente do MariaDB. Rodar um deles
 * com DB_PROVIDER=postgres nao dava erro: ia silenciosamente para o MariaDB e
 * relatava sucesso. Foi assim que uma verificacao de bootstrap no PostgreSQL
 * passou "verde" tendo escrito no banco errado.
 *
 * Cada cliente resolve a propria URL a partir do .env:
 *   MariaDB     DATABASE_URL           (schema.prisma)
 *   PostgreSQL  DATABASE_URL_POSTGRES  (schema.postgres.prisma)
 */

export async function clientePrisma(opcoes = {}) {
  if ((process.env.DB_PROVIDER ?? 'mysql') === 'postgres') {
    // Import por caminho relativo: o cliente do PostgreSQL so existe depois de
    // `prisma generate --schema prisma/schema.postgres.prisma`, e nao pode ser
    // exigido de quem roda so em MariaDB.
    const mod = await import('../node_modules/.prisma/client-postgres/index.js')
    return new mod.PrismaClient(opcoes)
  }
  const mod = await import('@prisma/client')
  return new mod.PrismaClient(opcoes)
}

/** Nome do banco em uso, para os scripts dizerem onde escreveram. */
export function bancoEmUso() {
  return (process.env.DB_PROVIDER ?? 'mysql') === 'postgres' ? 'PostgreSQL' : 'MariaDB'
}
