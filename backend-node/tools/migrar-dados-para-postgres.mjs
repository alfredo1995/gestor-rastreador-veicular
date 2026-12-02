/**
 * Copia os dados do MariaDB para o PostgreSQL.
 *
 * Le pelo cliente Prisma do MySQL e grava pelo cliente do PostgreSQL, tabela
 * a tabela, na ordem que respeita as chaves estrangeiras. Ao final, avanca as
 * sequencias de id para o maior valor copiado — sem isso o primeiro INSERT no
 * Postgres tentaria reusar o id 1 e violaria a chave primaria.
 *
 *   node tools/migrar-dados-para-postgres.mjs             # migra
 *   node tools/migrar-dados-para-postgres.mjs --limpar    # zera o destino antes
 *   node tools/migrar-dados-para-postgres.mjs --conferir  # so compara contagens
 *
 * O MariaDB NAO e alterado: a leitura e somente leitura.
 */
import { PrismaClient as PrismaMySQL, Prisma } from '@prisma/client'
import { PrismaClient as PrismaPG } from '../node_modules/.prisma/client-postgres/index.js'

const mysql = new PrismaMySQL()
const pg = new PrismaPG()

/**
 * Ordem de copia: pais antes de filhos. Uma tabela so entra depois de todas
 * as que ela referencia, senao a chave estrangeira rejeita a linha.
 */
const ORDEM = [
  // base, sem dependencias
  'platform_plans', 'tenants', 'fiscal_packages',
  'users', 'plans', 'sellers', 'installers', 'installation_points',
  'device_models', 'fornecedores', 'operadoras', 'tecnologias', 'apns', 'pacotes_mb',
  'tenant_settings', 'tenant_integrations', 'contract_templates', 'dunning_rules',
  'fiscal_settings', 'fiscal_contracts',
  // dependem de tenant/user
  'clients', 'client_leads', 'client_notes', 'client_status_history',
  'devices', 'chips', 'vehicles', 'device_assignments',
  'geofences', 'geofence_vehicles',
  'service_orders', 'service_order_items', 'service_order_photos', 'service_order_checklists',
  'invoices', 'fiscal_notes', 'payments', 'payment_links', 'subscriptions', 'expenses',
  'seller_sales', 'seller_commissions', 'payouts',
  'dunning_steps', 'dunning_executions',
  'plan_vehicle', 'cashflow', 'reports',
  'contracts', 'support_tickets', 'support_messages',
  'notifications', 'whatsapp_queue', 'whatsapp_history', 'sms_queue',
  'nps_responses', 'referrals', 'plate_cache', 'motivos_de_acao',
  'tracking_accounts', 'tracking_devices', 'last_positions',
  'tracking_events', 'tracking_commands', 'position_history',
]

/**
 * Tabelas deliberadamente NAO copiadas, com o motivo. Estar nesta lista e uma
 * decisao registrada; estar fora das duas listas e esquecimento, e o
 * `conferirCobertura` abaixo trata os dois casos de forma diferente.
 */
const EFEMERAS = {
  rate_limits: 'contador de tentativas de login, com validade de minutos — copiar so levaria bloqueio velho para o banco novo',
}

const LOTE = 500

const arg = (n) => process.argv.includes(`--${n}`)

/** Tabelas realmente presentes nos dois clientes. */
function tabelasValidas() {
  return ORDEM.filter((t) => typeof mysql[t]?.findMany === 'function' && typeof pg[t]?.createMany === 'function')
}

/**
 * Toda tabela do schema esta coberta por ORDEM ou por EFEMERAS?
 *
 * Sem esta checagem, uma tabela nova entra no schema e o migrador simplesmente
 * nao a copia — sem erro, sem aviso, e a conferencia final ainda diz que as
 * contagens batem, porque ela so compara o que esta em ORDEM. Foi assim que
 * `sms_queue` ficou de fora por dois commits.
 *
 * Tabela esquecida e VAZIA vira aviso; com linhas dentro, para a migracao:
 * seguir seria perder dado em silencio, e o unico momento de perceber seria
 * depois do corte, com o MariaDB ja fora do ar.
 */
async function conferirCobertura() {
  const doSchema = Prisma.dmmf.datamodel.models.map((m) => m.name)
  const esquecidas = doSchema.filter((t) => !ORDEM.includes(t) && !(t in EFEMERAS))
  if (esquecidas.length === 0) return true

  console.log('\n  TABELAS FORA DA ORDEM DE COPIA:')
  let comDados = 0
  for (const t of esquecidas) {
    const n = typeof mysql[t]?.count === 'function' ? await mysql[t].count() : 0
    if (n > 0) comDados++
    console.log(`    ${t.padEnd(30)} ${String(n).padStart(8)} linhas${n > 0 ? '   <-- SERIAM PERDIDAS' : ''}`)
  }

  if (comDados > 0) {
    console.log(`\n  ABORTADO: ${comDados} tabela(s) com dados ficariam para tras.`)
    console.log('  Acrescente-as a ORDEM (na posicao que respeita as chaves estrangeiras)')
    console.log('  ou a EFEMERAS, se a decisao for mesmo nao copiar.\n')
    return false
  }
  console.log('  (todas vazias — a migracao segue, mas elas precisam entrar em ORDEM)\n')
  return true
}

async function limparDestino(tabelas) {
  // Ordem inversa: filhos antes dos pais.
  for (const t of [...tabelas].reverse()) {
    await pg[t].deleteMany({})
  }
  console.log(`  destino limpo (${tabelas.length} tabelas)\n`)
}

async function copiar(tabela) {
  const total = await mysql[tabela].count()
  if (total === 0) return { tabela, lidos: 0, gravados: 0 }

  let gravados = 0
  for (let pulados = 0; pulados < total; pulados += LOTE) {
    const linhas = await mysql[tabela].findMany({ skip: pulados, take: LOTE })
    if (linhas.length === 0) break
    // skipDuplicates deixa a migracao ser repetida sem quebrar
    const r = await pg[tabela].createMany({ data: linhas, skipDuplicates: true })
    gravados += r.count
  }
  return { tabela, lidos: total, gravados }
}

/**
 * Avanca as sequencias de id. O Prisma cria colunas `id` como identity; apos
 * inserir linhas com id explicito, o contador continua em 1 e o proximo
 * INSERT falharia com violacao de chave primaria.
 */
async function ressincronizarSequencias(tabelas) {
  let ajustadas = 0
  for (const t of tabelas) {
    try {
      const r = await pg.$queryRawUnsafe(`
        SELECT setval(
          pg_get_serial_sequence('"${t}"', 'id'),
          COALESCE((SELECT MAX(id) FROM "${t}"), 1),
          true
        ) AS valor
      `)
      if (r?.[0]?.valor != null) ajustadas++
    } catch {
      // tabela sem coluna id serial — nada a fazer
    }
  }
  return ajustadas
}

async function conferir(tabelas) {
  console.log('\n  tabela                          MariaDB   PostgreSQL   estado')
  console.log('  ' + '─'.repeat(66))
  let divergentes = 0
  for (const t of tabelas) {
    const [a, b] = await Promise.all([mysql[t].count(), pg[t].count()])
    if (a === 0 && b === 0) continue
    const ok = a === b
    if (!ok) divergentes++
    console.log(`  ${t.padEnd(30)} ${String(a).padStart(8)} ${String(b).padStart(12)}   ${ok ? 'ok' : 'DIVERGENTE'}`)
  }
  return divergentes
}

async function main() {
  const tabelas = tabelasValidas()
  const ausentes = ORDEM.filter((t) => !tabelas.includes(t))

  console.log('\n══ MIGRACAO DE DADOS: MariaDB -> PostgreSQL ══\n')
  console.log(`  ${tabelas.length} tabelas na ordem de dependencia`)
  if (ausentes.length) console.log(`  ignoradas (nao modeladas no Prisma): ${ausentes.join(', ')}`)

  if (!(await conferirCobertura())) {
    process.exitCode = 1
    return
  }

  if (arg('conferir')) {
    const d = await conferir(tabelas)
    console.log(d === 0 ? '\n  contagens batem em todas as tabelas.\n' : `\n  ${d} tabela(s) divergente(s).\n`)
    return
  }

  if (arg('limpar')) await limparDestino(tabelas)

  console.log()
  const resultados = []
  for (const t of tabelas) {
    const r = await copiar(t)
    resultados.push(r)
    if (r.lidos > 0) {
      const alerta = r.gravados === r.lidos ? '' : `  <-- gravou ${r.gravados} de ${r.lidos}`
      console.log(`  ${t.padEnd(30)} ${String(r.lidos).padStart(6)} linhas${alerta}`)
    }
  }

  const seq = await ressincronizarSequencias(tabelas)
  const totalLidos = resultados.reduce((s, r) => s + r.lidos, 0)
  const totalGravados = resultados.reduce((s, r) => s + r.gravados, 0)

  console.log(`\n  ${totalGravados} de ${totalLidos} linhas copiadas · ${seq} sequencias ressincronizadas`)

  const divergentes = await conferir(tabelas)
  console.log(divergentes === 0
    ? '\n  MIGRACAO COMPLETA — contagens batem em todas as tabelas.\n'
    : `\n  ATENCAO: ${divergentes} tabela(s) com contagem diferente.\n`)
}

main()
  .catch((e) => { console.error('\nFALHOU:', e.message ?? e); process.exitCode = 1 })
  .finally(async () => { await mysql.$disconnect(); await pg.$disconnect() })
