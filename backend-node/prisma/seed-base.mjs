/**
 * Seed BASE — o minimo para o sistema funcionar num banco vazio: a empresa
 * demonstracao, o super admin da plataforma e o admin dessa empresa.
 *
 * Existe porque nao havia caminho para subir do zero usando so a stack Node.
 * O `prisma db push` cria as tabelas, mas ninguem criava as linhas sem as
 * quais nao da para entrar no sistema — elas vinham de dentro do
 * `api/sql/rastor_v2_schema.sql`, do backend PHP. Sem isto, nem o CI nem um
 * desenvolvedor novo conseguem partir de um banco limpo.
 *
 * As senhas sao geradas AQUI, com bcrypt, e nao copiadas de um hash fixo. O
 * SQL do PHP grava o mesmo hash para os dois usuarios e documenta senhas
 * diferentes em comentario: o hash e de Super@2025, mas a linha do admin diz
 * Admin@2025. Quem subisse daquele arquivo teria um admin com senha diferente
 * da documentada — e a suite, que faz login com Admin@2025, quebraria sem
 * motivo aparente.
 *
 *   node prisma/seed-base.mjs
 *   node prisma/seed-base.mjs --redefinir-senhas   # tambem reescreve senhas existentes
 *
 * Por padrao NAO mexe na senha de usuario que ja existe.
 *
 * ─── Em producao ──────────────────────────────────────────────────────
 * Com NODE_ENV=production o seed se recusa a rodar, porque as senhas padrao
 * daqui estao escritas no repositorio: plantar `Admin@2025` num servidor
 * publico e entregar o sistema a quem leu o README.
 *
 * Mas um servidor novo PRECISA de um primeiro login, senao nao ha como entrar
 * para criar qualquer coisa. A saida exige senha forte de fora:
 *
 *   SEED_SUPER_SENHA=... SEED_ADMIN_SENHA=... node prisma/seed-base.mjs --producao
 *
 * Sem as duas variaveis o --producao nao vale nada. Minimo de 12 caracteres, e
 * as senhas do repositorio sao recusadas explicitamente.
 */

/**
 * Carrega o `.env` ANTES de qualquer coisa.
 *
 * Sem esta linha, `DB_PROVIDER` nao chega ao processo quando o script e
 * chamado direto (`node prisma/seed-base.mjs`), e `cliente.mjs` cai no padrao
 * `mysql`. O Prisma, por sua vez, LE o `.env` sozinho e resolve a
 * `DATABASE_URL` — entao a conexao FUNCIONA, contra o MariaDB, e o script
 * relata sucesso. Foi assim que em 21/08/2026 um seed "concluido" nao criou
 * nada no PostgreSQL, que e o banco de producao.
 *
 * O mesmo cuidado esta em prisma/migrar.mjs e explicado em cliente.mjs.
 */
import 'dotenv/config'
import bcrypt from 'bcrypt'
import { clientePrisma, bancoEmUso } from './cliente.mjs'

const prisma = await clientePrisma()
const redefinirSenhas = process.argv.includes('--redefinir-senhas')
const producao = process.argv.includes('--producao')

/** Senhas que vivem no repositorio — nunca podem virar credencial real. */
const SENHAS_PUBLICAS = ['Super@2025', 'Admin@2025']

const senhasDeFora = { super_admin: process.env.SEED_SUPER_SENHA, admin: process.env.SEED_ADMIN_SENHA }

if (process.env.NODE_ENV === 'production' && !producao) {
  console.error('recusado: seed base nao roda com NODE_ENV=production.')
  console.error('Para o primeiro login de um servidor novo, veja o cabecalho: --producao com SEED_*_SENHA.')
  process.exit(1)
}

if (producao) {
  const problemas = []
  for (const [perfil, senha] of Object.entries(senhasDeFora)) {
    const variavel = perfil === 'admin' ? 'SEED_ADMIN_SENHA' : 'SEED_SUPER_SENHA'
    if (!senha) problemas.push(`${variavel} nao foi definida`)
    else if (senha.length < 12) problemas.push(`${variavel} tem menos de 12 caracteres`)
    else if (SENHAS_PUBLICAS.includes(senha)) problemas.push(`${variavel} usa uma senha que esta no repositorio`)
  }
  if (problemas.length) {
    console.error('recusado: --producao exige senhas fortes vindas do ambiente.')
    for (const p of problemas) console.error(`  - ${p}`)
    process.exit(1)
  }
}

const CUSTO = 12
const AGORA = new Date()

const TENANT = {
  id: 1n,
  empresa_nome: 'RASTOR Demo',
  nome_fantasia: 'Rastor',
  cnpj: '00.000.000/0001-00',
  email: 'demo@rastor.com.br',
  telefone: '(00) 0000-0000',
  plano: 'basico',
  status: 'ativo',
}

/**
 * As senhas do repositorio so valem fora de producao. Com --producao vem cada
 * uma da sua variavel de ambiente — ja validadas la em cima. A escolha e
 * explicita (e nao `env ?? padrao`) para que a suite e o CI continuem
 * determinsticos mesmo se alguem tiver SEED_*_SENHA exportada no shell.
 */
const USUARIOS = [
  { email: 'super@rastor.com.br', nome: 'Super Administrador', senha: producao ? senhasDeFora.super_admin : 'Super@2025', perfil: 'super_admin', tenant_id: null },
  { email: 'admin@rastor.com.br', nome: 'Administrador', senha: producao ? senhasDeFora.admin : 'Admin@2025', perfil: 'admin', tenant_id: 1n },
]

/**
 * Planos padrao. Nao sao enfeite: o seed de demonstracao sorteia um plano por
 * cliente e quebra sem eles, e a regra de limite de veiculos precisa de plano
 * para ter o que limitar.
 */
const PLANOS = [
  { nome: 'Basico', descricao: 'Rastreamento basico', valor: 39.90 },
  { nome: 'Intermediario', descricao: 'Rastreamento + bloqueio', valor: 59.90 },
  { nome: 'Avancado', descricao: 'Rastreamento completo', valor: 79.90 },
  { nome: 'Premium', descricao: 'Rastreamento + camera', valor: 119.90 },
  { nome: 'Frota', descricao: 'Plano para frotas', valor: 49.90 },
  { nome: 'Moto', descricao: 'Plano para motos', valor: 29.90 },
]

/**
 * No PostgreSQL, inserir id explicito NAO avanca a sequencia — diferente do
 * AUTO_INCREMENT do MySQL, que se ajusta sozinho. Como a empresa e criada com
 * id 1 fixo, a sequencia continua apontando para 1 e o proximo create() sem id
 * colide com ela.
 *
 * O sintoma e enganoso: "Unique constraint failed on the fields: (id)" numa
 * linha que nao informa id nenhum. Foi assim que a suite quebrou em banco novo
 * enquanto passava em banco ja usado.
 */
async function ressincronizarSequencias() {
  if (bancoEmUso() !== 'PostgreSQL') return
  const tabelas = ['tenants', 'users', 'plans']
  let ajustadas = 0
  for (const t of tabelas) {
    try {
      await prisma.$queryRawUnsafe(
        `SELECT setval(pg_get_serial_sequence('"${t}"', 'id'),
                       COALESCE((SELECT MAX(id) FROM "${t}"), 1), true)`
      )
      ajustadas++
    } catch {
      // tabela sem sequencia — nada a fazer
    }
  }
  console.log(`sequencias ressincronizadas: ${ajustadas}`)
}

async function main() {
  const jaExistia = await prisma.tenants.findUnique({ where: { id: TENANT.id } })
  await prisma.tenants.upsert({
    where: { id: TENANT.id },
    update: {},
    create: { ...TENANT, created_at: AGORA, updated_at: AGORA },
  })
  console.log(`empresa ${TENANT.id} (${TENANT.empresa_nome}): ${jaExistia ? 'ja existia' : 'criada'}`)

  for (const u of USUARIOS) {
    const existente = await prisma.users.findFirst({ where: { email: u.email } })
    const hash = await bcrypt.hash(u.senha, CUSTO)

    if (!existente) {
      await prisma.users.create({
        data: {
          tenant_id: u.tenant_id, nome: u.nome, email: u.email, senha: hash,
          perfil: u.perfil, status: 'ativo', created_at: AGORA, updated_at: AGORA,
        },
      })
      console.log(`usuario ${u.email}: criado (senha ${u.senha})`)
      continue
    }

    // Perfil e vinculo sao reconciliados sempre; senha so com o sinalizador.
    await prisma.users.update({
      where: { id: existente.id },
      data: {
        perfil: u.perfil, tenant_id: u.tenant_id, status: 'ativo',
        ...(redefinirSenhas ? { senha: hash } : {}),
        updated_at: AGORA,
      },
    })
    console.log(
      `usuario ${u.email}: ja existia` +
      (redefinirSenhas ? ` — senha redefinida para ${u.senha}` : ' — senha preservada')
    )
  }

  const jaTemPlanos = await prisma.plans.count({ where: { tenant_id: TENANT.id } })
  if (jaTemPlanos) {
    console.log(`planos: ${jaTemPlanos} ja cadastrados — mantidos`)
  } else {
    await prisma.plans.createMany({
      data: PLANOS.map((p) => ({
        tenant_id: TENANT.id, nome: p.nome, descricao: p.descricao, valor: p.valor,
        status: 'ativo', created_at: AGORA, updated_at: AGORA,
      })),
    })
    console.log(`planos: ${PLANOS.length} criados`)
  }

  await ressincronizarSequencias()
  console.log(`\nseed base concluido em ${bancoEmUso()}.`)
}

main()
  .catch((e) => { console.error('FALHOU:', e.message); process.exit(1) })
  .finally(() => prisma.$disconnect())
