/**
 * Seed da TABELA DE PRECOS oficial do RASTOR.
 *
 * ─── Por que e um seed, e nao um delta SQL ────────────────────────────
 *
 * Preco muda. Um delta SQL e historico — nao se reescreve. Este arquivo e a
 * tabela vigente, e roda de novo quando ela muda: cada linha e identificada
 * por `referencia` e ATUALIZADA no lugar, em vez de duplicada.
 *
 * ─── O que ele NAO faz ────────────────────────────────────────────────
 *
 * Nao toca em plano ou pacote SEM `referencia`. Esses foram criados a mao para
 * um cliente especifico, e sobrescrever o preco deles seria mudar contrato
 * alheio a partir de um script.
 *
 * Nao muda o plano de nenhuma empresa. Trocar a faixa de um cliente que ja
 * paga e decisao comercial: em 21/08/2026 a APOLLOSAT estava no "Plano 500
 * Placas" a R$ 599,00, e com 403 veiculos a tabela nova a poria na faixa
 * "201 a 500" por R$ 299,00. Quem decide se e para migrar e quando e o
 * comercial, pela tela — nao este arquivo, em silencio.
 *
 * Nao apaga o que saiu da tabela: faixa antiga vira `inativo`, para nao sumir
 * de baixo de quem a contratou.
 *
 *   node prisma/seed-precos.mjs
 *   node prisma/seed-precos.mjs --lista   # mostra o que faria, sem gravar
 */

/**
 * Carrega o `.env` ANTES de qualquer coisa — sem isto `DB_PROVIDER` nao chega
 * ao processo e `cliente.mjs` cai no padrao `mysql`, gravando no banco errado
 * com cara de sucesso. Ver o comentario em prisma/cliente.mjs.
 */
import 'dotenv/config'
import { clientePrisma, bancoEmUso } from './cliente.mjs'

const prisma = await clientePrisma()
const SO_LISTAR = process.argv.includes('--lista')
const agora = new Date()

// ────────────────────────────────────────────────────────────
// A tabela, como ela e
// ────────────────────────────────────────────────────────────

/**
 * Mensalidade por faixa de placas.
 *
 * `trackmax` e a tabela de quem usa a plataforma TrackMax; `traccar` e a de
 * quem usa QUALQUER outra — o nome da coluna vem de quando eram as duas
 * unicas. Ver TABELAS_DE_PLANO em src/modules/precos/precos.catalogo.ts.
 *
 * A primeira faixa nao e valor fixo: R$ 1,00 por placa com piso de R$ 50,00.
 * Por isso `valor_por_veiculo` e `valor_minimo` existem.
 */
const FAIXAS = [
  // ── Com plataforma TrackMax — setup gratuito ──
  { t: 'trackmax', min: 1,     max: 50,    valor: 50,   porVeiculo: 1, minimo: 50, nome: 'RASTOR TrackMax — até 50 placas' },
  { t: 'trackmax', min: 51,    max: 100,   valor: 99,   nome: 'RASTOR TrackMax — 51 a 100 placas' },
  { t: 'trackmax', min: 101,   max: 200,   valor: 189,  nome: 'RASTOR TrackMax — 101 a 200 placas' },
  { t: 'trackmax', min: 201,   max: 500,   valor: 299,  nome: 'RASTOR TrackMax — 201 a 500 placas' },
  { t: 'trackmax', min: 501,   max: 1000,  valor: 799,  nome: 'RASTOR TrackMax — 501 a 1.000 placas' },
  { t: 'trackmax', min: 1001,  max: 2000,  valor: 999,  nome: 'RASTOR TrackMax — 1.001 a 2.000 placas' },
  { t: 'trackmax', min: 2001,  max: 5000,  valor: 1799, nome: 'RASTOR TrackMax — 2.001 a 5.000 placas' },
  { t: 'trackmax', min: 5001,  max: 10000, valor: 3699, nome: 'RASTOR TrackMax — 5.001 a 10.000 placas' },
  { t: 'trackmax', min: 10001, max: 999999, valor: 0, sobConsulta: true, nome: 'RASTOR TrackMax — acima de 10.000 placas' },

  // ── Sem plataforma TrackMax — setup R$ 199,00 ──
  { t: 'traccar', min: 1,     max: 50,    valor: 99,   nome: 'RASTOR — até 50 placas' },
  { t: 'traccar', min: 51,    max: 100,   valor: 129,  nome: 'RASTOR — 51 a 100 placas' },
  { t: 'traccar', min: 101,   max: 200,   valor: 209,  nome: 'RASTOR — 101 a 200 placas' },
  { t: 'traccar', min: 201,   max: 500,   valor: 329,  nome: 'RASTOR — 201 a 500 placas' },
  { t: 'traccar', min: 501,   max: 1000,  valor: 899,  nome: 'RASTOR — 501 a 1.000 placas' },
  { t: 'traccar', min: 1001,  max: 2000,  valor: 1099, nome: 'RASTOR — 1.001 a 2.000 placas' },
  { t: 'traccar', min: 2001,  max: 5000,  valor: 1999, nome: 'RASTOR — 2.001 a 5.000 placas' },
  { t: 'traccar', min: 5001,  max: 10000, valor: 3999, nome: 'RASTOR — 5.001 a 10.000 placas' },
  { t: 'traccar', min: 10001, max: 999999, valor: 0, sobConsulta: true, nome: 'RASTOR — acima de 10.000 placas' },
]

/** Setup por tabela. Gratuito para quem usa a plataforma TrackMax. */
const SETUP = { trackmax: 0, traccar: 199 }

/**
 * Pacotes dos modulos adicionais.
 *
 * `excedente: null` significa que o pacote NAO admite passar da franquia — o
 * modulo para ate trocar de pacote. `avulso` e o preco por unidade para quem
 * nao contratou pacote nenhum.
 */
const PACOTES = [
  // ── Nota Fiscal Eletronica ──
  { mod: 'nfe', ref: 'nfe:avulso', nome: 'NF-e avulsa', desc: 'Sem franquia mensal; paga por nota emitida.',
    franquia: 0, mensal: 0, excedente: null, avulso: 0.99, ordem: 1 },
  { mod: 'nfe', ref: 'nfe:30', nome: 'NF-e — até 30 notas', desc: '30 notas por mês.',
    franquia: 30, mensal: 24.90, excedente: 0.99, avulso: null, ordem: 2 },

  // ── Cobranca Digital ──
  { mod: 'cobranca', ref: 'cobranca:avulso', nome: 'Cobrança avulsa', desc: 'Sem franquia; paga por cobrança emitida.',
    franquia: 0, mensal: 0, excedente: null, avulso: 0.50, ordem: 1 },
  { mod: 'cobranca', ref: 'cobranca:50', nome: 'Cobrança — até 50', desc: '50 cobranças por mês.',
    franquia: 50, mensal: 39.90, excedente: 0.50, avulso: null, ordem: 2 },
  { mod: 'cobranca', ref: 'cobranca:100', nome: 'Cobrança — até 100', desc: '100 cobranças por mês.',
    franquia: 100, mensal: 69.90, excedente: 0.50, avulso: null, ordem: 3 },
  { mod: 'cobranca', ref: 'cobranca:200', nome: 'Cobrança — até 200', desc: '200 cobranças por mês.',
    franquia: 200, mensal: 99.00, excedente: 0.50, avulso: null, ordem: 4 },
  { mod: 'cobranca', ref: 'cobranca:500', nome: 'Cobrança — até 500', desc: '500 cobranças por mês.',
    franquia: 500, mensal: 199.00, excedente: 0.50, avulso: null, ordem: 5 },

  // ── Captura de Notas Fiscais ──
  { mod: 'captura_notas', ref: 'captura:30', nome: 'Captura — até 30 documentos', desc: '30 documentos por mês.',
    franquia: 30, mensal: 29.00, excedente: null, avulso: null, ordem: 1 },

  // ── Consulta de Placa ──
  // A franquia gratuita de 100/mes NAO e um pacote: vale sem contratar nada, e
  // por isso mora em precos.catalogo.ts (`franquiaGratuita`). Este pacote e o
  // adicional de mil consultas.
  { mod: 'consulta_placa', ref: 'placa:1000', nome: 'Placa — 1.000 consultas', desc: 'Pacote adicional de 1.000 consultas.',
    franquia: 1000, mensal: 49.00, excedente: null, avulso: null, ordem: 1 },

  // ── WhatsApp ──
  { mod: 'whatsapp', ref: 'whatsapp:zapmax', nome: 'WhatsApp ZapMax Brasil', desc: 'Gateway de WhatsApp, mensalidade fixa.',
    franquia: 0, mensal: 19.90, excedente: null, avulso: null, ordem: 1 },
]

// ────────────────────────────────────────────────────────────

const dinheiro = (n) => 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
const resumo = { planosCriados: 0, planosAtualizados: 0, pacotesCriados: 0, pacotesAtualizados: 0, aposentados: 0 }

async function semearFaixas() {
  for (const [i, f] of FAIXAS.entries()) {
    const referencia = `tabela:${f.t}:${f.min}-${f.max}`
    const dados = {
      plataforma: f.t,
      nome: f.nome,
      min_veiculos: f.min,
      max_veiculos: f.max,
      valor: f.valor,
      valor_por_veiculo: f.porVeiculo ?? 0,
      valor_minimo: f.minimo ?? null,
      setup: SETUP[f.t],
      sob_consulta: f.sobConsulta ? 1 : 0,
      ordem: i + 1,
      status: 'ativo',
      referencia,
      updated_at: agora,
    }

    const existente = await prisma.platform_plans.findFirst({ where: { referencia } })
    const rotulo = f.sobConsulta ? 'sob consulta' : dinheiro(f.valor)

    if (SO_LISTAR) {
      console.log(`  ${existente ? 'atualizaria' : 'criaria   '} ${f.nome} — ${rotulo}`)
      continue
    }
    if (existente) {
      await prisma.platform_plans.update({ where: { id: existente.id }, data: dados })
      resumo.planosAtualizados++
    } else {
      await prisma.platform_plans.create({ data: { ...dados, created_at: agora } })
      resumo.planosCriados++
    }
  }
}

async function semearPacotes() {
  for (const p of PACOTES) {
    const dados = {
      modulo: p.mod,
      nome: p.nome,
      descricao: p.desc,
      franquia: p.franquia,
      valor_mensal: p.mensal,
      valor_excedente: p.excedente,
      valor_avulso: p.avulso,
      ordem: p.ordem,
      status: 'ativo',
      referencia: p.ref,
      updated_at: agora,
    }
    const existente = await prisma.catalogo_pacotes.findFirst({ where: { referencia: p.ref } })

    if (SO_LISTAR) {
      console.log(`  ${existente ? 'atualizaria' : 'criaria   '} [${p.mod}] ${p.nome} — ${dinheiro(p.mensal)}`)
      continue
    }
    if (existente) {
      await prisma.catalogo_pacotes.update({ where: { id: existente.id }, data: dados })
      resumo.pacotesAtualizados++
    } else {
      await prisma.catalogo_pacotes.create({ data: { ...dados, created_at: agora } })
      resumo.pacotesCriados++
    }
  }
}

/**
 * Faixa ou pacote que TINHA `referencia` de tabela e nao esta mais nela sai de
 * cena como `inativo`, e nao apagado: pode haver empresa contratada nele, e
 * apagar deixaria a assinatura apontando para o vazio.
 */
async function aposentarOQueSaiu() {
  const refsVivas = new Set([
    ...FAIXAS.map((f) => `tabela:${f.t}:${f.min}-${f.max}`),
    ...PACOTES.map((p) => p.ref),
  ])

  const planos = await prisma.platform_plans.findMany({ where: { status: 'ativo' } })
  for (const p of planos) {
    if (!p.referencia?.startsWith('tabela:') || refsVivas.has(p.referencia)) continue
    if (SO_LISTAR) { console.log(`  aposentaria ${p.nome}`); continue }
    await prisma.platform_plans.update({ where: { id: p.id }, data: { status: 'inativo', updated_at: agora } })
    resumo.aposentados++
  }

  const pacotes = await prisma.catalogo_pacotes.findMany({ where: { status: 'ativo' } })
  for (const c of pacotes) {
    // `legado:` sao os que vieram de `fiscal_packages` na migracao — nao saem
    // por nao estarem nesta lista.
    if (!c.referencia || c.referencia.startsWith('legado:') || refsVivas.has(c.referencia)) continue
    if (SO_LISTAR) { console.log(`  aposentaria [${c.modulo}] ${c.nome}`); continue }
    await prisma.catalogo_pacotes.update({ where: { id: c.id }, data: { status: 'inativo', updated_at: agora } })
    resumo.aposentados++
  }
}

console.log(`tabela de precos do RASTOR — ${bancoEmUso()}${SO_LISTAR ? ' (simulacao)' : ''}\n`)
await semearFaixas()
await semearPacotes()
await aposentarOQueSaiu()

if (!SO_LISTAR) {
  console.log(`\nfaixas: ${resumo.planosCriados} criadas, ${resumo.planosAtualizados} atualizadas`)
  console.log(`pacotes: ${resumo.pacotesCriados} criados, ${resumo.pacotesAtualizados} atualizados`)
  if (resumo.aposentados) console.log(`aposentados (sairam da tabela): ${resumo.aposentados}`)

  // Planos anteriores a esta tabela continuam de pe, e alguem pode estar
  // pagando por eles. Dizer isso e melhor que deixar descobrir na tela.
  const semReferencia = await prisma.platform_plans.count({
    where: { status: 'ativo', referencia: null },
  })
  if (semReferencia) {
    console.log(
      `\nATENCAO: ${semReferencia} plano(s) ativo(s) fora da tabela oficial.\n` +
      '  Sao anteriores a ela ou criados a mao. Nao foram tocados — trocar a\n' +
      '  faixa de quem ja paga e decisao comercial, pela tela de Planos.'
    )
  }
}

await prisma.$disconnect()
