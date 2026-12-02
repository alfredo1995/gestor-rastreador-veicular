/**
 * Separa cadastro simulado de cadastro real, e remove o simulado.
 *
 * Serve para dois casos: zerar os dados de demonstracao do banco local e
 * apagar cadastros de teste lancados em producao antes de entrar cliente real.
 *
 * Tres modos, nesta ordem de uso:
 *
 *   --auditar     mostra quais clientes PARECEM simulados e por que sinal.
 *                 Nao apaga nada. E o passo que responde "qual e qual".
 *   --ficticios   apaga os clientes marcados como ficticio no proprio sistema
 *                 (tipo_cadastro='ficticio') e tudo que pendura neles.
 *   --tudo        apaga todo cadastro e movimento da empresa. Para o banco
 *                 local, onde a empresa inteira e demonstracao.
 *
 *   node tools/limpar-cadastros.mjs --tenant 1 --auditar
 *   node tools/limpar-cadastros.mjs --tenant 1 --ficticios --confirmar
 *   node tools/limpar-cadastros.mjs --tenant 1 --tudo --confirmar
 *   node tools/limpar-cadastros.mjs --tenant 2 --tudo --remover-empresa --confirmar
 *
 * SEM --confirmar nada e apagado. E de proposito: a operacao nao tem volta e o
 * padrao de uma ferramenta destrutiva precisa ser o inofensivo.
 *
 * A ordem de exclusao NAO esta escrita a mao, e NAO sai do schema Prisma: esse
 * schema declara 2 relacoes, enquanto o banco tem 96 chaves estrangeiras de
 * verdade. Quem sabe a ordem e o banco, e e a ele que o script pergunta.
 */
import { Prisma } from '@prisma/client'
import { clientePrisma, bancoEmUso } from '../prisma/cliente.mjs'

const args = process.argv.slice(2)
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const flag = (n) => args.includes(n)

const tenantId = Number(opt('--tenant'))
const confirmar = flag('--confirmar')
const modo = flag('--auditar') ? 'auditar' : flag('--ficticios') ? 'ficticios' : flag('--tudo') ? 'tudo' : null
const incluirCatalogo = flag('--incluir-catalogo')
const removerEmpresa = flag('--remover-empresa')

if (!tenantId || !modo) {
  console.error(`uso: node tools/limpar-cadastros.mjs --tenant <id> (--auditar | --ficticios | --tudo)
                [--confirmar] [--incluir-catalogo] [--remover-empresa]`)
  process.exit(1)
}

/** Nunca saem: sem eles nao ha como entrar no sistema. */
const INTOCAVEIS = new Set(['tenants', 'users', 'tenant_settings', 'rate_limits'])

/** Configuracao, nao cadastro. So sai com --incluir-catalogo. */
const CATALOGO = new Set([
  'plans', 'platform_plans', 'device_models', 'operadoras', 'apns',
  'pacotes_mb', 'tecnologias', 'fornecedores', 'contract_templates',
  'dunning_rules', 'dunning_steps', 'tenant_integrations',
  'installation_points', 'sms_templates', 'billing_providers',
])

const prisma = await clientePrisma()
const ehPostgres = (process.env.DB_PROVIDER ?? 'mysql') === 'postgres'

/** Chaves estrangeiras reais do banco, com nome de coluna. */
async function chavesEstrangeiras() {
  const sql = ehPostgres
    ? `SELECT tc.table_name AS filho, kcu.column_name AS col, ccu.table_name AS pai
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage ccu
           ON tc.constraint_name = ccu.constraint_name AND tc.table_schema = ccu.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = current_schema()`
    : `SELECT TABLE_NAME AS filho, COLUMN_NAME AS col, REFERENCED_TABLE_NAME AS pai
         FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`
  return prisma.$queryRawUnsafe(sql)
}

/** Filhos antes dos pais. Auto-referencia e ignorada (o DELETE leva as duas pontas). */
function ordemDeExclusao(tabelas, fks) {
  const filhosDe = new Map()
  for (const { filho, pai } of fks) {
    if (filho === pai) continue
    if (!filhosDe.has(pai)) filhosDe.set(pai, new Set())
    filhosDe.get(pai).add(filho)
  }
  const visitado = new Set()
  const ordem = []
  const visitar = (t, caminho) => {
    if (visitado.has(t) || caminho.has(t)) return
    caminho.add(t)
    for (const f of filhosDe.get(t) ?? []) visitar(f, caminho)
    caminho.delete(t)
    visitado.add(t)
    ordem.push(t)
  }
  for (const t of tabelas) visitar(t, new Set())
  return ordem.filter((t) => tabelas.includes(t))
}

const modelos = Prisma.dmmf.datamodel.models
const tabelaDe = (m) => m.dbName ?? m.name
const modeloPorTabela = new Map(modelos.map((m) => [tabelaDe(m), m.name]))

/**
 * Sinais de cadastro simulado, do mais confiavel para o mais fraco.
 * O primeiro e o proprio sistema dizendo; os outros sao suspeita.
 */
function sinaisDe(c) {
  const sinais = []
  const nome = String(c.nome ?? '').toUpperCase()
  const doc = String(c.cpf_cnpj ?? '').replace(/\D/g, '')
  const email = String(c.email ?? '').toLowerCase()

  if (c.tipo_cadastro === 'ficticio') sinais.push('marcado como ficticio')
  if (doc && /^(\d)\1+$/.test(doc)) sinais.push('documento com digito repetido')
  if (doc && ['12345678900', '11111111111', '00000000000'].includes(doc)) sinais.push('documento de exemplo')
  if (/\b(TESTE|TEST|DEMO|EXEMPLO|FICTIC|XXX|ASDF)\b/.test(nome)) sinais.push('nome de teste')
  if (/@(example|teste|test|mailinator|tempmail)\./.test(email)) sinais.push('email descartavel')
  return sinais
}

async function auditar(empresa) {
  const clientes = await prisma.clients.findMany({
    where: { tenant_id: BigInt(tenantId) },
    select: { id: true, nome: true, cpf_cnpj: true, email: true, tipo_cadastro: true, created_at: true },
  })

  const suspeitos = clientes
    .map((c) => ({ c, sinais: sinaisDe(c) }))
    .filter((x) => x.sinais.length)

  console.log(`\nEmpresa ${empresa.id} — ${empresa.empresa_nome}`)
  console.log(`${clientes.length} clientes no total.\n`)

  const porTipo = {}
  for (const c of clientes) porTipo[c.tipo_cadastro ?? '(nulo)'] = (porTipo[c.tipo_cadastro ?? '(nulo)'] ?? 0) + 1
  console.log('Por tipo_cadastro (o marcador do proprio sistema):')
  for (const [t, n] of Object.entries(porTipo)) console.log(`  ${t.padEnd(14)}${n}`)

  if (!suspeitos.length) {
    console.log('\nNenhum cliente disparou sinal de cadastro simulado.')
    console.log('Se ainda assim ha dados de teste, eles nao sao distinguiveis por')
    console.log('regra automatica — vao precisar de selecao manual por id.')
    return
  }

  console.log(`\n${suspeitos.length} clientes com sinal de simulado:\n`)
  console.log('  id'.padEnd(9) + 'nome'.padEnd(34) + 'sinais')
  console.log('  ' + '─'.repeat(76))
  for (const { c, sinais } of suspeitos.slice(0, 40)) {
    console.log('  ' + String(c.id).padEnd(7) + String(c.nome ?? '').slice(0, 32).padEnd(34) + sinais.join(', '))
  }
  if (suspeitos.length > 40) console.log(`  ... e mais ${suspeitos.length - 40}`)

  const ficticios = suspeitos.filter((x) => x.c.tipo_cadastro === 'ficticio').length
  console.log(`\n${ficticios} deles estao marcados como ficticio pelo proprio sistema.`)
  console.log('Esses saem com --ficticios. Os demais sao suspeita: confira antes.')
}

/** Ids que penduram, direta ou indiretamente, nos clientes informados. */
async function cascataDeClientes(clienteIds, fks) {
  const alvo = new Map([['clients', new Set(clienteIds.map(String))]])
  const fila = ['clients']

  while (fila.length) {
    const pai = fila.shift()
    const idsPai = [...alvo.get(pai)]
    if (!idsPai.length) continue

    for (const fk of fks.filter((f) => f.pai === pai && f.filho !== pai)) {
      const modelo = modeloPorTabela.get(fk.filho)
      if (!modelo || INTOCAVEIS.has(fk.filho)) continue
      if (!incluirCatalogo && CATALOGO.has(fk.filho)) continue

      const linhas = await prisma[modelo].findMany({
        where: { [fk.col]: { in: idsPai.map((v) => BigInt(v)) } },
        select: { id: true },
      }).catch(() => null)
      if (!linhas?.length) continue

      if (!alvo.has(fk.filho)) { alvo.set(fk.filho, new Set()); fila.push(fk.filho) }
      const antes = alvo.get(fk.filho).size
      for (const l of linhas) alvo.get(fk.filho).add(String(l.id))
      if (alvo.get(fk.filho).size > antes && !fila.includes(fk.filho)) fila.push(fk.filho)
    }
  }
  return alvo
}

async function main() {
  const empresa = await prisma.tenants.findUnique({
    where: { id: BigInt(tenantId) },
    select: { id: true, empresa_nome: true, cnpj: true },
  })
  if (!empresa) { console.error(`empresa ${tenantId} nao existe.`); process.exit(1) }

  if (modo === 'auditar') return auditar(empresa)

  const fks = await chavesEstrangeiras()
  // O banco vai impresso porque errar de alvo aqui e irreversivel — e ja
  // aconteceu: um script apontou para o MariaDB achando que era o PostgreSQL.
  console.log(`\nBanco: ${bancoEmUso()}`)
  console.log(`Empresa ${empresa.id} — ${empresa.empresa_nome} (${empresa.cnpj})`)
  console.log(confirmar ? 'MODO: APAGAR\n' : 'MODO: apenas listar (use --confirmar para apagar)\n')

  let plano // [{ modelo, tabela, n, where }]

  if (modo === 'ficticios') {
    const ficticios = await prisma.clients.findMany({
      where: { tenant_id: BigInt(tenantId), tipo_cadastro: 'ficticio' },
      select: { id: true },
    })
    if (!ficticios.length) {
      console.log('Nenhum cliente marcado como ficticio nesta empresa.')
      console.log('Rode com --auditar para ver se ha suspeitos por outros sinais.')
      return
    }
    console.log(`${ficticios.length} clientes ficticios — apagando eles e o que pendura neles.\n`)

    const cascata = await cascataDeClientes(ficticios.map((c) => c.id), fks)
    const ordem = ordemDeExclusao([...cascata.keys()], fks)
    plano = ordem.map((t) => ({
      modelo: modeloPorTabela.get(t), tabela: t, n: cascata.get(t).size,
      where: { id: { in: [...cascata.get(t)].map((v) => BigInt(v)) } },
    })).filter((x) => x.n > 0)
  } else {
    const candidatos = modelos.filter(
      (m) => m.fields.some((f) => f.name === 'tenant_id') &&
        !INTOCAVEIS.has(tabelaDe(m)) &&
        (incluirCatalogo || !CATALOGO.has(tabelaDe(m)))
    )
    const tabelas = candidatos.map(tabelaDe)
    const ordem = ordemDeExclusao(tabelas, fks)
    plano = []
    for (const t of ordem) {
      const modelo = modeloPorTabela.get(t)
      const where = { tenant_id: BigInt(tenantId) }
      const n = await prisma[modelo].count({ where })
      if (n > 0) plano.push({ modelo, tabela: t, n, where })
    }
  }

  if (!plano.length) { console.log('Nada a apagar.'); return }

  const total = plano.reduce((s, x) => s + x.n, 0)
  for (const x of plano) console.log('  ' + x.tabela.padEnd(28) + String(x.n).padStart(7))
  console.log('  ' + '─'.repeat(35))
  console.log('  ' + 'TOTAL'.padEnd(28) + String(total).padStart(7))
  console.log(`\nPreservados: ${[...INTOCAVEIS].join(', ')}`)
  if (!incluirCatalogo) console.log('Catalogo preservado (use --incluir-catalogo para apagar tambem).')

  if (!confirmar) { console.log('\nNada foi apagado. Rode de novo com --confirmar para executar.'); return }

  // Tudo numa transacao: se uma tabela falhar por chave estrangeira, nenhuma
  // linha some. Um banco pela metade e pior que um banco intocado.
  await prisma.$transaction(plano.map((x) => prisma[x.modelo].deleteMany({ where: x.where })))
  console.log(`\n${total} linhas apagadas em ${plano.length} tabelas.`)

  if (removerEmpresa && modo === 'tudo') {
    await prisma.users.deleteMany({ where: { tenant_id: BigInt(tenantId) } })
    await prisma.tenants.delete({ where: { id: BigInt(tenantId) } })
    console.log(`Empresa ${tenantId} e seus usuarios removidos.`)
  }
}

main()
  .catch((e) => { console.error('\nFALHOU:', e.message); process.exit(1) })
  .finally(() => prisma.$disconnect())
