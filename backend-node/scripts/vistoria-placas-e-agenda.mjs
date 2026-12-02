/**
 * Duas telas da empresa 66 que a vistoria encontrou IMPOSSIVEIS DE TESTAR —
 * e nao por falta de cadastro, mas por falta do dado certo.
 *
 * ─── 1. Consulta de placa (Veiculos -> "Consultar") ───────────────────
 *
 * O botao chama `GET /plates/lookup`, que e uma consulta PAGA no fornecedor
 * externo (wdapi2). As placas da 66 sao inventadas: perguntar por elas la fora
 * devolveria "nao encontrada" — e, pior, GASTARIA franquia da empresa para
 * receber um nao. A tela ficava sem como ser exercitada.
 *
 * A saida esta na propria rota: ela consulta `plate_cache` ANTES de ir ao
 * fornecedor. Semeando o cache, a consulta responde instantaneamente, sem rede,
 * sem custo e sem consumir franquia — e o caminho exercitado e o MESMO que a
 * tela usa com placa de verdade (`fields` sai do mesmo `extractFields`).
 *
 * As seis placas `RT*` da 66 estao com ano de fabricacao, ano de modelo,
 * chassi, municipio, UF, tipo e combustivel VAZIOS. Isso e de proposito: a tela
 * so oferece preencher o que falta, entao uma frota ja completa faria a
 * consulta responder "nada a preencher" e nao provaria nada. As quatro `TG*`,
 * que ja tem quase tudo, exercitam o outro lado — o que acontece quando a
 * consulta nao acrescenta nada.
 *
 * ATENCAO, e esta e a unica coisa desagradavel deste arquivo: `plate_cache` NAO
 * TEM `tenant_id` — a placa e unica no banco inteiro, porque o dado do Detran e
 * o mesmo para todo mundo e o cache existe para nao pagar duas vezes pela mesma
 * pergunta. Logo, estas linhas respondem a QUALQUER empresa que consulte a
 * mesma placa. O risco e remoto (sao placas inventadas) mas nao e zero, e por
 * isso cada registro leva `fixture: 'RASTOR-TESTE-66'` dentro do JSON: e por
 * ele que se encontra e se apaga a leva, com
 *   DELETE FROM plate_cache WHERE response_json LIKE '%RASTOR-TESTE-66%';
 *
 * ─── 2. Agenda de Tecnicos ────────────────────────────────────────────
 *
 * A agenda abre no DIA DE HOJE, e as nove ordens da 66 estavam todas no
 * passado (28 a 30/09, e uma de 2025). Resultado: "Nenhuma OS agendada" — tela
 * em branco que parece defeito e nao e.
 *
 * Aqui as ordens nascem de HOJE em diante, espalhadas pelos tres instaladores,
 * para a visao de DIA e a de SEMANA terem o que mostrar e para o filtro "Todos
 * instaladores" ter o que filtrar. Metade fica SEM hora, de proposito: e assim
 * que se exercita o botao "Otimização de Rota", que e quem atribui os horarios.
 *
 * Idempotente de um jeito especifico: a leva se reconhece pela marca em
 * `observacoes` e, ao rodar de novo, as ordens existentes tem a DATA
 * RECALCULADA em vez de serem duplicadas. Ou seja, rodar amanha devolve a
 * agenda cheia amanha.
 *
 * Uso, DE DENTRO do container da api:
 *   docker exec rastor-api node /app/scripts/vistoria-placas-e-agenda.mjs
 *   docker exec rastor-api node /app/scripts/vistoria-placas-e-agenda.mjs --resumo
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_RESUMO = process.argv.includes('--resumo')
const TENANT = 66
const MARCA_DA_FIXTURE = 'RASTOR-TESTE-66'
const MARCA_NA_OS = '[FIXTURE-AGENDA]'

// ─── HTTP ──────────────────────────────────────────────────────────────

async function chamar(metodo, caminho, corpo, token) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json', accept: 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const texto = await r.text()
  let json
  try { json = JSON.parse(texto) } catch { json = { raw: texto.slice(0, 300) } }
  return { status: r.status, json }
}
const post = (c, b, t) => chamar('POST', c, b, t)

const conta = { criados: 0, atualizados: 0 }

async function tokenDoAdmin() {
  const u = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    orderBy: { id: 'asc' }, select: { id: true, email: true },
  })
  if (!u) throw new Error(`empresa ${TENANT} sem admin ativo`)
  return { token: await encode({ sub: Number(u.id), tenant_id: TENANT, perfil: 'admin' }), email: u.email }
}

async function conferirEmpresa() {
  const t = await prisma.tenants.findUnique({
    where: { id: BigInt(TENANT) }, select: { empresa_nome: true, modo_operacao: true },
  })
  if (!t) throw new Error(`empresa ${TENANT} nao existe neste banco`)
  if (!/TESTE GERAL/i.test(t.empresa_nome)) {
    throw new Error(`empresa ${TENANT} e "${t.empresa_nome}" — nao e a TESTE GERAL. Abortado.`)
  }
  console.log(`  empresa ${TENANT}: ${t.empresa_nome} - modo ${t.modo_operacao}`)
}

// ─── 1. Cache de placa ─────────────────────────────────────────────────

/**
 * O que o fornecedor devolveria para cada placa.
 *
 * O formato segue `PlateData` de `plates.routes.ts`: alguns campos na raiz,
 * outros em `extra` — e e assim mesmo que a wdapi2 responde. Copiar o formato
 * importa: `extractFields` le `extra.ano_fabricacao` antes de `ano`, e
 * `extra.chassi` quando o chassi da raiz vem mascarado com `*`. Uma fixture
 * "limpa demais" nao exercitaria nenhuma dessas duas regras.
 */
const DETRAN = {
  // As quatro TG*: cadastro ja quase completo na 66 — aqui a consulta acrescenta
  // pouco, e e esse o caso que prova a mensagem "nada a preencher".
  TGF1K39: { marca: 'FIAT', modelo: 'STRADA FREEDOM 1.3', cor: 'PRATA', ano: '2019', anoModelo: '2019', chassi: '9BD2780********', municipio: 'LONDRINA', uf: 'PR', especie: 'CARGA', tipo: 'CAMINHONETE', comb: 'ALCOOL/GASOLINA', chassiReal: '9BD27800MK7612345' },
  TGK2R68: { marca: 'TOYOTA', modelo: 'HILUX CD SRV 4X4', cor: 'PRETO', ano: '2020', anoModelo: '2021', chassi: '8AJFA8CD*******', municipio: 'LONDRINA', uf: 'PR', especie: 'CARGA', tipo: 'CAMINHONETE', comb: 'DIESEL', chassiReal: '8AJFA8CD5L2598761' },
  TGP3Y97: { marca: 'HONDA', modelo: 'CG 160 START', cor: 'VERMELHO', ano: '2021', anoModelo: '2021', chassi: '9C2KC2200*******', municipio: 'LONDRINA', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'MOTOCICLETA', comb: 'GASOLINA', cilindradas: '162', chassiReal: '9C2KC2200MR049812' },
  TGU4F26: { marca: 'VOLKSWAGEN', modelo: 'GOL 1.6 MSI', cor: 'BRANCO', ano: '2022', anoModelo: '2022', chassi: '9BWAB45U*******', municipio: 'LONDRINA', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'AUTOMOVEL', comb: 'ALCOOL/GASOLINA', chassiReal: '9BWAB45U7NT134097' },
  // As seis RT*: na 66 so tem marca, modelo, cor e ano. Tudo o que vier daqui
  // de novo APARECE na tela de revisao — que e o que se quer ver funcionando.
  RT13A39: { marca: 'FIAT', modelo: 'ARGO DRIVE 1.0', cor: 'PRATA', ano: '2023', anoModelo: '2023', chassi: '9BD358A1*******', municipio: 'MARINGA', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'AUTOMOVEL', comb: 'ALCOOL/GASOLINA', chassiReal: '9BD358A1PPYA11203' },
  RT68A52: { marca: 'FIAT', modelo: 'ARGO DRIVE 1.3', cor: 'PRATA', ano: '2023', anoModelo: '2024', chassi: '9BD358A1*******', municipio: 'CURITIBA', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'AUTOMOVEL', comb: 'ALCOOL/GASOLINA', chassiReal: '9BD358A1PPYA22418' },
  RT79A14: { marca: 'FIAT', modelo: 'ARGO TREKKING 1.3', cor: 'PRATA', ano: '2023', anoModelo: '2023', chassi: '9BD358A6*******', municipio: 'LONDRINA', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'AUTOMOVEL', comb: 'ALCOOL/GASOLINA', chassiReal: '9BD358A6PPYA33572' },
  RT87A98: { marca: 'FIAT', modelo: 'ARGO DRIVE 1.0', cor: 'PRATA', ano: '2023', anoModelo: '2023', chassi: '9BD358A1*******', municipio: 'PONTA GROSSA', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'AUTOMOVEL', comb: 'ALCOOL/GASOLINA', chassiReal: '9BD358A1PPYA44680' },
  RT92A56: { marca: 'FIAT', modelo: 'ARGO DRIVE 1.3', cor: 'PRATA', ano: '2023', anoModelo: '2024', chassi: '9BD358A1*******', municipio: 'CASCAVEL', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'AUTOMOVEL', comb: 'ALCOOL/GASOLINA', chassiReal: '9BD358A1PPYA55791' },
  RT98A00: { marca: 'FIAT', modelo: 'ARGO DRIVE 1.0', cor: 'PRATA', ano: '2023', anoModelo: '2023', chassi: '9BD358A1*******', municipio: 'MARINGA', uf: 'PR', especie: 'PASSAGEIRO', tipo: 'AUTOMOVEL', comb: 'ALCOOL/GASOLINA', chassiReal: '9BD358A1PPYA66803' },
}

function respostaDoFornecedor(placa, d) {
  return {
    placa,
    MARCA: d.marca,
    MODELO: d.modelo,
    cor: d.cor,
    ano: d.ano,
    anoModelo: d.anoModelo,
    // Mascarado na raiz e inteiro no `extra` — igual ao fornecedor de verdade.
    chassi: d.chassi,
    municipio: d.municipio,
    uf: d.uf,
    origem: 'NACIONAL',
    situacao: 'SEM RESTRICAO',
    extra: {
      placa_modelo_novo: placa,
      chassi: d.chassiReal,
      ano_fabricacao: d.ano,
      ano_modelo: d.anoModelo,
      tipo_veiculo: d.tipo,
      combustivel: d.comb,
      especie: d.especie,
      municipio: d.municipio,
      uf: d.uf,
      nacionalidade: 'NACIONAL',
      ...(d.cilindradas ? { cilindradas: d.cilindradas } : {}),
    },
    // A marca que permite achar e apagar esta leva. Ver o cabecalho.
    fixture: MARCA_DA_FIXTURE,
  }
}

async function semearCacheDePlacas() {
  const placas = await prisma.vehicles.findMany({
    where: { tenant_id: BigInt(TENANT) }, select: { placa: true },
  })
  const daEmpresa = placas.map((v) => String(v.placa ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')).filter(Boolean)

  for (const placa of daEmpresa) {
    const d = DETRAN[placa]
    if (!d) { console.log(`  ${placa}: sem dado na fixture — a consulta iria ao fornecedor`); continue }
    const json = JSON.stringify(respostaDoFornecedor(placa, d))
    const ja = await prisma.plate_cache.findUnique({ where: { placa }, select: { id: true } })
    await prisma.plate_cache.upsert({
      where: { placa },
      create: { placa, response_json: json, created_at: new Date() },
      update: { response_json: json, created_at: new Date() },
    })
    if (ja) conta.atualizados++; else conta.criados++
  }
  console.log(`  ${daEmpresa.length} placas da empresa, ${Object.keys(DETRAN).length} com dado de consulta`)
}

// ─── 2. Agenda ─────────────────────────────────────────────────────────

/**
 * As ordens da fixture, em dias RELATIVOS a hoje.
 *
 * `dia: 0` e hoje — a agenda abre nele. Os demais espalham pela semana para a
 * visao de SEMANA nao ter colunas vazias. `hora: null` deixa a ordem sem
 * horario, que e o estado em que o botao "Otimização de Rota" tem o que fazer.
 */
const ORDENS = [
  { dia: 0, hora: '08:00', tipo: 'instalacao', inst: 0, endereco: 'Av. Brasil, 1200 - Centro, Maringa' },
  { dia: 0, hora: '10:30', tipo: 'manutencao', inst: 0, endereco: 'R. Joubert de Carvalho, 480 - Zona 1, Maringa' },
  { dia: 0, hora: null, tipo: 'vistoria', inst: 1, endereco: 'Av. Colombo, 5790 - Jardim Universitario, Maringa' },
  { dia: 0, hora: null, tipo: 'instalacao', inst: 2, endereco: 'R. Neo Alves Martins, 3100 - Zona 3, Maringa' },
  { dia: 1, hora: '09:00', tipo: 'instalacao', inst: 0, endereco: 'Av. Tiradentes, 2200 - Zona 7, Maringa' },
  { dia: 1, hora: null, tipo: 'troca_equipamento', inst: 1, endereco: 'R. Pioneiro Antonio Alves, 90 - Zona 8, Maringa' },
  { dia: 2, hora: '14:00', tipo: 'retirada', inst: 2, endereco: 'Av. Morangueira, 1500 - Zona 6, Maringa' },
  { dia: 3, hora: null, tipo: 'instalacao', inst: 0, endereco: 'R. Santos Dumont, 2750 - Centro, Maringa' },
  { dia: 4, hora: '11:00', tipo: 'suporte_tecnico', inst: 1, endereco: 'Av. Parana, 620 - Centro, Maringa' },
]

function diaRelativo(offset) {
  const d = new Date()
  d.setUTCHours(12, 0, 0, 0)
  d.setUTCDate(d.getUTCDate() + offset)
  return d
}

async function semearAgenda(tk) {
  const t = BigInt(TENANT)

  const instaladores = await prisma.installers.findMany({
    where: { tenant_id: t, status: 'ativo' }, orderBy: { id: 'asc' }, select: { id: true, nome: true },
  })
  if (instaladores.length === 0) { console.log('  empresa sem instalador ativo — Agenda fica vazia'); return }

  const veiculos = await prisma.vehicles.findMany({
    where: { tenant_id: t, client_id: { not: null } },
    orderBy: { id: 'asc' }, select: { id: true, client_id: true, placa: true },
  })
  if (veiculos.length === 0) { console.log('  empresa sem placa com cliente — Agenda fica vazia'); return }

  const existentes = await prisma.service_orders.findMany({
    where: { tenant_id: t, observacoes: { contains: MARCA_NA_OS } },
    orderBy: { id: 'asc' }, select: { id: true },
  })

  // Ja existem: so recalcula a data, para "rodar amanha" devolver a agenda de
  // amanha em vez de duplicar a leva.
  if (existentes.length > 0) {
    for (const [i, os] of existentes.entries()) {
      const plano = ORDENS[i % ORDENS.length]
      await prisma.service_orders.update({
        where: { id: os.id },
        data: { data_agendada: diaRelativo(plano.dia), hora_agendada: plano.hora, updated_at: new Date() },
      })
      conta.atualizados++
    }
    console.log(`  ${existentes.length} ordens da fixture com a data RECALCULADA a partir de hoje`)
    return
  }

  for (const [i, plano] of ORDENS.entries()) {
    const v = veiculos[i % veiculos.length]
    const inst = instaladores[plano.inst % instaladores.length]
    const r = await post('/service-orders', {
      tipo_servico: plano.tipo,
      client_id: Number(v.client_id),
      vehicle_id: Number(v.id),
      installer_id: Number(inst.id),
      endereco: plano.endereco,
      valor: 120,
      data_agendada: diaRelativo(plano.dia).toISOString().slice(0, 10),
      observacoes: `${MARCA_NA_OS} ordem de teste para exercitar a Agenda de Tecnicos.`,
    }, tk)
    if (r.status >= 300) throw new Error(`OS ${plano.tipo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 220)}`)
    const id = r.json?.data?.id ?? r.json?.id
    // `hora_agendada` e `status` nao entram pelo POST: a hora e atribuida pela
    // Otimizacao de Rota, e o status nasce `aberta`. Metade fica agendada com
    // hora para a visao de dia mostrar os dois estados lado a lado.
    await prisma.service_orders.update({
      where: { id: BigInt(id) },
      data: {
        hora_agendada: plano.hora,
        ...(plano.hora ? { status: 'agendada' } : {}),
        data_agendada: diaRelativo(plano.dia),
      },
    })
    conta.criados++
  }
  console.log(`  ${ORDENS.length} ordens criadas, de hoje ate +4 dias, nos ${instaladores.length} instaladores`)
}

// ─── Resumo ────────────────────────────────────────────────────────────

async function resumo() {
  const t = BigInt(TENANT)
  const cacheado = await prisma.plate_cache.count({
    where: { response_json: { contains: MARCA_DA_FIXTURE } },
  })
  const hoje = diaRelativo(0)
  const inicio = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate(), 0, 0, 0))
  const fim = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate(), 23, 59, 59))
  const seteDias = new Date(inicio); seteDias.setUTCDate(seteDias.getUTCDate() + 7)

  const [noDia, naSemana, comHora] = await Promise.all([
    prisma.service_orders.count({ where: { tenant_id: t, data_agendada: { gte: inicio, lte: fim } } }),
    prisma.service_orders.count({ where: { tenant_id: t, data_agendada: { gte: inicio, lt: seteDias } } }),
    prisma.service_orders.count({ where: { tenant_id: t, data_agendada: { gte: inicio, lt: seteDias }, hora_agendada: { not: null } } }),
  ])

  console.log(`\n  placas com consulta em cache   ${cacheado}`)
  console.log(`  OS agendadas para HOJE         ${noDia}`)
  console.log(`  OS nos proximos 7 dias         ${naSemana}  (${comHora} com hora, ${naSemana - comHora} para a Otimização de Rota)`)
}

// ─── Principal ─────────────────────────────────────────────────────────

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  console.log('\n-- guardas --')
  await conferirEmpresa()
  const { token, email } = await tokenDoAdmin()
  console.log(`  agindo como o admin ${email}`)

  console.log('\n-- consulta de placa (cache, sem gastar franquia) --')
  await semearCacheDePlacas()

  console.log('\n-- agenda de tecnicos (de hoje em diante) --')
  await semearAgenda(token)

  console.log(`\n  criados ${conta.criados} - atualizados ${conta.atualizados}`)
  await resumo()
}

principal()
  .then(async () => { await prisma.$disconnect(); console.log('\nOK\n') })
  .catch(async (e) => { await prisma.$disconnect(); console.error(`\nFALHOU: ${e.message}\n`); process.exit(1) })
