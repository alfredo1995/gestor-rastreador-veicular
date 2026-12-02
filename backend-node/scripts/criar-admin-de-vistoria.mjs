/**
 * Cria UM login de admin dedicado a vistoria tela-por-tela, e enche as telas
 * da empresa 66 (TESTE GERAL) que continuavam VAZIAS.
 *
 * ─── Por que isto existe, se a 66 ja tem um admin ─────────────────────
 *
 * A 66 nasceu em `criar-empresa-teste-geral.mjs` com um login por perfil e dado
 * para cada um exercitar. Medido no banco em 01/10/2026, ela de fato tem
 * cliente, placa, rastreador, chip, fatura, OS, lead, comissao, ticket e NPS —
 * mas DEZESSEIS telas ainda abriam vazias, e tela vazia nao deixa julgar
 * desenho nenhum (ver a memoria `vistoria-passa-tela-sem-dado`: a vistoria
 * automatica da OK para planilha em branco, e foi assim que 4 defeitos
 * sobreviveram cinco semanas).
 *
 * O que estava vazio, e por que cada um importa:
 *   tecnologias, fornecedores, operadoras, apns, pacotes_mb
 *       as CINCO telas do estoque tecnico. Nenhuma tinha uma linha. Alem de
 *       nao dar para julgar a tela, elas alimentam os <select> do cadastro de
 *       chip — sem operadora e sem APN o formulario de chip nao tem o que
 *       escolher, e o campo parece quebrado quando so esta sem opcao.
 *   client_notes
 *       o Historico dentro da ficha do cliente.
 *   referrals
 *       Indicacoes. Criadas pela porta de VERDADE (`POST /portal/indique/:code`,
 *       publica), e nao por SQL: e ela que o cliente final usa, entao o que
 *       este script prova e o fluxo, nao a tabela.
 *   contracts
 *       Contratos gerados. O modelo existia e nenhum contrato tinha sido gerado
 *       dele — a tela de Contratos vivia vazia.
 *   last_positions / tracking_events
 *       Mapa, Posicoes e Eventos. A 66 e `modo_operacao=manual`: ela NAO tem
 *       plataforma, entao posicao e evento nunca chegam sozinhos ali, e essas
 *       tres telas ficariam vazias para sempre. Por isso estas duas levas vao
 *       por SQL, no mesmo padrao de `frota-teste-63.sql`/`eventos-teste-63.sql`.
 *
 * ─── A REGUA PRECISA SEGUIR DESLIGADA ─────────────────────────────────
 *
 * Este script nao cria fatura, mas confere a regua antes de qualquer coisa e
 * ABORTA se ela estiver ligada. Motivo em `regua-conta-da-criacao-nao-do-
 * vencimento`: a 66 ja tem fatura VENCIDA, e religar a regua ali repetiria o
 * disparo em massa de 30/08. Se alguem ligou a regua desde 25/09, quero
 * descobrir por um erro deste script e nao por uma cobranca no cliente.
 *
 * ─── Pelas rotas, e nao pelo banco ────────────────────────────────────
 *
 * Usuario por SQL pula a politica de senha de `core/senha.ts`, e cadastro por
 * SQL pula a validacao da rota — o seed passaria e a TELA recusaria o mesmo
 * dado. Tudo o que tem rota entra pela rota. Posicao e evento nao tem rota de
 * escrita (quem escreve e o `sync-posicoes`), e so por isso vao por SQL.
 *
 * Idempotente: roda de novo sem duplicar. As posicoes e os eventos sao
 * recalculados a partir de `now()`, entao rodar de novo "refresca" os horarios.
 *
 * Uso, DE DENTRO do container da api:
 *   docker exec rastor-api node /app/scripts/criar-admin-de-vistoria.mjs
 *   docker exec rastor-api node /app/scripts/criar-admin-de-vistoria.mjs --resumo
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_RESUMO = process.argv.includes('--resumo')
const TENANT = 66

/**
 * A conta de vistoria. Senha escrita aqui porque a empresa e ficticia e
 * descartavel, e porque quem testa precisa entrar sem depender de mim.
 * Ela cumpre `core/senha.ts`: fora da lista de recusa, e sem nenhum pedaco do
 * nome nem do e-mail da conta (por isso nao ha "vistoria", "auditor" nem
 * "rastor" dentro dela).
 */
const ADMIN = {
  nome: 'Auditor de Vistoria',
  email: 'vistoria.geral@rastor.com.br',
  telefone: '44988776655',
  perfil: 'admin',
  senha: 'Pirarucu#Verde2026',
}

// ─── HTTP ──────────────────────────────────────────────────────────────

async function chamar(metodo, caminho, corpo, token) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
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

/**
 * O "agora" das colunas de data — em UTC, e NAO o `now()` do PostgreSQL.
 *
 * ─── O defeito que esta linha evita, medido em 01/10/2026 ─────────────
 *
 * As colunas de data sao `timestamp` SEM fuso, e todo o sistema as grava em
 * UTC: o Prisma manda `new Date()` ja convertido, e e isso que o
 * `sync-posicoes` deixa no banco. Mas a sessao do PostgreSQL na VPS esta em
 * `America/Sao_Paulo`, entao `now()::timestamp` devolve a hora LOCAL — tres
 * horas atras do que o resto do banco chama de agora.
 *
 * O efeito na tela, com a primeira versao deste script: as dez posicoes
 * entraram no mapa com "ha 3 h", e o painel vermelho "As posicoes abaixo nao
 * sao as atuais" apareceu em cima delas — num dado inserido naquele segundo.
 * Medido lado a lado no mesmo banco: a ultima posicao da APOLLOSAT marcava
 * 18:07 (UTC) e a minha, 15:02 (local). A fixture estava errada; a tela, certa.
 *
 * `eventos-teste-63.sql` e `frota-teste-63.sql` nasceram com o mesmo `now()`
 * e carregam o mesmo defeito — ver a memoria `tres-relogios-vps-app-banco`.
 *
 * A correcao tem de ser NO SQL, e nao em JavaScript. Mandar um `Date` como
 * parametro NAO resolve, e esta foi a primeira tentativa: o driver serializa a
 * data com deslocamento, o PostgreSQL converte para o fuso da sessao e so
 * entao descarta o deslocamento ao gravar na coluna sem fuso — o resultado e o
 * mesmo horario local de antes. Medido: depois da "correcao" em JS, a posicao
 * mais nova da 66 continuava com 3 h de idade.
 *
 * `(now() AT TIME ZONE 'UTC')` entra como texto literal no template; so os
 * valores viram parametro.
 */

const conta = { criados: 0, jaExistiam: 0 }

async function garantir(rotulo, achar, criar) {
  const existente = await achar()
  if (existente) { conta.jaExistiam++; return { id: Number(existente), novo: false } }
  const r = await criar()
  if (r.status >= 300) throw new Error(`${rotulo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const id = r.json?.data?.id ?? r.json?.id
  if (!id) throw new Error(`${rotulo}: criado sem id — ${JSON.stringify(r.json).slice(0, 200)}`)
  conta.criados++
  return { id: Number(id), novo: true }
}

// ─── Guardas ───────────────────────────────────────────────────────────

/**
 * Confere que a 66 ainda e a empresa de teste manual com regua desligada.
 * Se alguem tiver religado a regua, o seed para: ver o cabecalho.
 */
async function conferirEmpresa() {
  const t = await prisma.tenants.findUnique({
    where: { id: BigInt(TENANT) },
    select: { empresa_nome: true, modo_operacao: true, status: true },
  })
  if (!t) throw new Error(`empresa ${TENANT} nao existe neste banco`)
  if (!/TESTE GERAL/i.test(t.empresa_nome)) {
    throw new Error(`empresa ${TENANT} e "${t.empresa_nome}" — nao e a TESTE GERAL. Abortado.`)
  }
  const reguas = await prisma.dunning_rules.count({ where: { tenant_id: BigInt(TENANT), ativo: 1 } })
  if (reguas > 0) throw new Error(`a empresa ${TENANT} tem ${reguas} regua(s) LIGADA(s) e ja tem fatura vencida — abortado`)
  console.log(`  empresa ${TENANT}: ${t.empresa_nome} - modo ${t.modo_operacao} - regua desligada OK`)
  return t
}

async function tokenDoAdmin() {
  const u = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    orderBy: { id: 'asc' },
    select: { id: true, email: true },
  })
  if (!u) throw new Error(`empresa ${TENANT} sem admin ativo — nao ha quem crie usuario`)
  return { token: await encode({ sub: Number(u.id), tenant_id: TENANT, perfil: 'admin' }), email: u.email }
}

// ─── Etapas ────────────────────────────────────────────────────────────

async function criarAdmin(tk) {
  const r = await garantir(`usuario ${ADMIN.email}`,
    async () => {
      const u = await prisma.users.findFirst({
        where: { tenant_id: BigInt(TENANT), email: ADMIN.email }, select: { id: true },
      })
      return u ? Number(u.id) : null
    },
    () => post('/users', ADMIN, tk))
  console.log(`  admin de vistoria: id ${r.id} ${r.novo ? '(CRIADO)' : '(ja existia)'}`)
  return r.id
}

const TECNOLOGIAS = [
  { nome: '2G GPRS', descricao: 'Rede legada; cobertura ampla, desligamento anunciado pelas operadoras.' },
  { nome: '4G LTE Cat-M1', descricao: 'Padrao atual dos rastreadores novos; baixo consumo.' },
  { nome: '4G LTE Cat-1', descricao: 'Mais banda, usado onde ha camera ou telemetria.' },
  { nome: 'NB-IoT', descricao: 'Alcance maior em area densa; latencia alta, nao serve para comando imediato.' },
]

const FORNECEDORES = [
  { nome: 'SUPRITEC DISTRIBUIDORA LTDA', cnpj: '48111222000133', contato: 'Marcos Abreu', telefone: '1133440011', email: 'vendas@supritec.example', site: 'https://supritec.example', observacao: 'Rastreadores e antenas. Prazo medio de 7 dias.' },
  { nome: 'CONECTA CHIPS M2M LTDA', cnpj: '48222333000144', contato: 'Juliana Prado', telefone: '1133440022', email: 'comercial@conectachips.example', observacao: 'Chips M2M e pacotes de dados.' },
  { nome: 'ELETRO PARTS COMERCIO', cnpj: '48333444000155', contato: 'Rogerio Lima', telefone: '4133440033', email: 'atendimento@eletroparts.example', observacao: 'Rele, fusivel, chicote e material de instalacao.' },
]

const OPERADORAS = [
  { nome: 'Vivo M2M', tipo: 'movel', tecnologias: '2G, 4G LTE Cat-M1', contato: 'Central M2M', telefone: '08007771234', site: 'https://vivo.example', fornecedor: 'CONECTA CHIPS M2M LTDA' },
  { nome: 'Claro IoT', tipo: 'movel', tecnologias: '4G LTE Cat-1, NB-IoT', contato: 'Suporte IoT', telefone: '08007775678', site: 'https://claro.example', fornecedor: 'CONECTA CHIPS M2M LTDA' },
  { nome: 'Arqia multi-operadora', tipo: 'mvno', tecnologias: '2G, 4G', contato: 'Suporte Arqia', telefone: '1140031234', observacao: 'MVNO: o chip troca de rede sozinho. Bom em area de sombra.' },
]

const APNS = [
  { nome: 'Vivo M2M padrao', apn: 'zap.vivo.com.br', usuario: 'vivo', senha: 'vivo', operadora: 'Vivo M2M', observacao: 'APN publica; usar so onde nao houver APN privada contratada.' },
  { nome: 'Claro IoT privada', apn: 'iot.claro.com.br', usuario: 'claro', senha: 'claro', operadora: 'Claro IoT', observacao: 'Exige IP fixo contratado no plano.' },
  { nome: 'Arqia M2M', apn: 'arqia.m2m', usuario: 'arqia', senha: 'arqia', operadora: 'Arqia multi-operadora' },
]

const PACOTES = [
  { nome: 'M2M 10 MB mensal', franquia_mb: 10, valor: 7.9, periodicidade: 'mensal', operadora: 'Vivo M2M', observacao: 'Suficiente para rastreador que reporta a cada 60s.' },
  { nome: 'M2M 50 MB mensal', franquia_mb: 50, valor: 14.5, periodicidade: 'mensal', operadora: 'Claro IoT', observacao: 'Para telemetria ou reporte a cada 10s.' },
  { nome: 'M2M 200 MB mensal', franquia_mb: 200, valor: 29.9, periodicidade: 'mensal', operadora: 'Arqia multi-operadora', observacao: 'Camera ou frota com comando frequente.' },
]

async function cadastrosDoEstoque(tk) {
  const t = BigInt(TENANT)
  const achar = async (tabela, nome) => {
    const r = await prisma[tabela].findFirst({ where: { tenant_id: t, nome }, select: { id: true } })
    return r ? Number(r.id) : null
  }

  for (const x of TECNOLOGIAS) {
    await garantir(`tecnologia ${x.nome}`, () => achar('tecnologias', x.nome), () => post('/tecnologias', x, tk))
  }

  const forn = {}
  for (const x of FORNECEDORES) {
    const r = await garantir(`fornecedor ${x.nome}`, () => achar('fornecedores', x.nome), () => post('/fornecedores', x, tk))
    forn[x.nome] = r.id
  }

  const oper = {}
  for (const x of OPERADORAS) {
    const { fornecedor, ...corpo } = x
    const r = await garantir(`operadora ${x.nome}`, () => achar('operadoras', x.nome),
      () => post('/operadoras', { ...corpo, fornecedor_id: forn[fornecedor] ?? null }, tk))
    oper[x.nome] = r.id
  }

  for (const x of APNS) {
    const { operadora, ...corpo } = x
    await garantir(`apn ${x.nome}`, () => achar('apns', x.nome),
      () => post('/apns', { ...corpo, operadora_id: oper[operadora] ?? null }, tk))
  }

  for (const x of PACOTES) {
    const { operadora, ...corpo } = x
    await garantir(`pacote ${x.nome}`, () => achar('pacotes_mb', x.nome),
      () => post('/pacotes-mb', { ...corpo, operadora_id: oper[operadora] ?? null }, tk))
  }
}

/**
 * Historico dentro da ficha do cliente. Cada nota e um recado que uma operacao
 * de verdade escreveria — o teste e ver se a aba mostra autor, data e o texto
 * inteiro, e nao se o texto e bonito.
 */
const NOTAS = [
  'Cliente pediu para agendar instalacao sempre depois das 14h: a frota fica na rua de manha.',
  'Contato preferencial e WhatsApp. Nao atende ligacao de numero desconhecido.',
  'Negociado desconto de 10% na segunda placa, valido enquanto as duas estiverem ativas.',
]

async function notasNosClientes(tk) {
  const clientes = await prisma.clients.findMany({
    where: { tenant_id: BigInt(TENANT) },
    orderBy: { id: 'asc' }, take: 3, select: { id: true, nome: true },
  })
  for (const [i, c] of clientes.entries()) {
    const ja = await prisma.client_notes.count({ where: { tenant_id: BigInt(TENANT), client_id: c.id } })
    if (ja > 0) { conta.jaExistiam++; continue }
    const r = await post(`/clients/${c.id}/notes`, { nota: NOTAS[i % NOTAS.length] }, tk)
    if (r.status >= 300) throw new Error(`nota no cliente ${c.id}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
    conta.criados++
  }
  console.log(`  notas em ${clientes.length} fichas de cliente`)
}

/**
 * Indicacoes pela porta publica, a mesma que o cliente final usa.
 */
const INDICADOS = [
  { nome: 'ANTONIO CARLOS BORGES', telefone: '44991110001', email: 'antonio.borges@example.com', cidade: 'Maringa', veiculo_modelo: 'Fiat Strada 2022', observacao: 'Tem 2 utilitarios, quer os dois.' },
  { nome: 'DISTRIBUIDORA PONTA GROSSA', telefone: '42991110002', email: 'compras@dpg.example.com', cidade: 'Ponta Grossa', veiculo_modelo: 'VW Delivery 11.180', observacao: 'Frota de 6 caminhoes, pediu proposta por e-mail.' },
  { nome: 'SILVANA MOREIRA RAMOS', telefone: '43991110003', email: 'silvana.ramos@example.com', cidade: 'Londrina', veiculo_modelo: 'Honda Civic 2020', observacao: 'Indicada pela vizinha; quer saber se tem app no celular.' },
]

async function indicacoes() {
  const clientes = await prisma.clients.findMany({
    where: { tenant_id: BigInt(TENANT), referral_code: { not: null }, status: 'ativo' },
    orderBy: { id: 'asc' }, take: 2, select: { id: true, referral_code: true, nome: true },
  })
  if (clientes.length === 0) { console.log('  nenhum cliente com referral_code — Indicacoes fica vazia'); return }

  for (const [i, ind] of INDICADOS.entries()) {
    // `referrals` nao guarda o nome do indicado — ele vive no LEAD que a rota
    // publica cria (`indicado_lead_id`). Entao a idempotencia pergunta pelo
    // lead: perguntar a `referrals` por um campo que ela nao tem criaria
    // indicacao repetida a cada execucao.
    const ja = await prisma.client_leads.count({ where: { tenant_id: BigInt(TENANT), nome: ind.nome } })
    if (ja > 0) { conta.jaExistiam++; continue }
    const indicador = clientes[i % clientes.length]
    // Porta PUBLICA: sem token. E a mesma que o link `/portal/indique/CODIGO` abre.
    const r = await post(`/portal/indique/${indicador.referral_code}`, ind)
    if (r.status >= 300) throw new Error(`indicacao ${ind.nome}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 220)}`)
    conta.criados++
  }
  console.log(`  indicacoes entraram pelos codigos ${clientes.map((c) => c.referral_code).join(', ')}`)
}

/**
 * Gera contrato do modelo existente para os dois primeiros clientes com placa
 * ativa — o preco sai do plano da placa, entao cliente sem placa geraria um
 * contrato de R$ 0,00 (ver o comentario da rota `/contracts/:id/generate`).
 */
async function contratos(tk) {
  const modelo = await prisma.contract_templates.findFirst({
    where: { tenant_id: BigInt(TENANT) }, orderBy: { id: 'asc' }, select: { id: true, nome: true },
  })
  if (!modelo) { console.log('  sem modelo de contrato — Contratos fica vazia'); return }

  const comPlaca = await prisma.vehicles.findMany({
    where: { tenant_id: BigInt(TENANT), status: 'ativo', client_id: { not: null } },
    orderBy: { id: 'asc' }, select: { client_id: true },
  })
  const clientes = [...new Set(comPlaca.map((v) => Number(v.client_id)))].slice(0, 2)
  if (clientes.length === 0) { console.log('  nenhuma placa ativa com cliente — nao vou gerar contrato de R$ 0,00'); return }

  for (const clientId of clientes) {
    const ja = await prisma.contracts.count({ where: { tenant_id: BigInt(TENANT), client_id: BigInt(clientId) } })
    if (ja > 0) { conta.jaExistiam++; continue }
    const r = await post(`/contracts/${modelo.id}/generate`, { client_id: clientId }, tk)
    if (r.status >= 300) throw new Error(`contrato do cliente ${clientId}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 220)}`)
    conta.criados++
  }
  console.log(`  contratos do modelo "${modelo.nome}" para os clientes ${clientes.join(', ')}`)
}

/**
 * Movimento no MES CORRENTE, para Fluxo de Caixa e Dashboard nao abrirem zerados.
 *
 * ─── O defeito de aparencia que isto evita ────────────────────────────
 *
 * Todo o dado financeiro da 66 nasceu em setembro/2026. Medido em 01/10/2026,
 * `GET /api/cashflow` SEM parametro — que e o que a tela chama ao abrir —
 * devolvia `receitas: 0, despesas: 0, saldo: 0`, e o Dashboard devolvia
 * `receita_mensal: 0, despesas_mensal: 0, lucro_mensal: 0`. As duas telas
 * ficavam em branco, e a de setembro estava cheia (R$ 159,80 de receita,
 * R$ 990,00 de despesa).
 *
 * Isso nao e bug do codigo: e o calendario. Mas para quem esta vistoriando e
 * indistinguivel de tela quebrada, e manda caçar defeito onde nao ha — ou,
 * pior, faz dar ✅ numa tela que ninguem viu desenhada. Ver a memoria
 * `vistoria-passa-tela-sem-dado`.
 *
 * Por isso a data sai de `now()` e nao de constante: no dia 1 de qualquer mes
 * o seed volta a encher o mes que a tela abre. E e por isso que a fatura nasce
 * PAGA: fatura em aberto na 66 passaria a ser alcancavel pela regua se alguem
 * a religasse, e paga ela sai de todo caminho de cobranca — alem de ser o que
 * o Fluxo de Caixa precisa (so pagamento vira receita).
 */
async function movimentoDoMes(tk) {
  const agora = new Date()
  const hojeISO = agora.toISOString().slice(0, 10)
  const mes = hojeISO.slice(0, 7)
  const t = BigInt(TENANT)

  const DESCRICAO = `Mensalidade da plataforma — ${mes}`
  const jaDespesa = await prisma.expenses.count({ where: { tenant_id: t, descricao: DESCRICAO } })
  if (jaDespesa === 0) {
    const d = await post('/expenses', {
      descricao: DESCRICAO, categoria: 'plataforma', valor: 420, data: hojeISO, fornecedor: 'TrackMax',
    }, tk)
    if (d.status >= 300) throw new Error(`despesa do mes: HTTP ${d.status} ${JSON.stringify(d.json).slice(0, 200)}`)
    const id = d.json?.data?.id ?? d.json?.id
    // Despesa PENDENTE nao entra no fluxo de caixa — quem entra e a paga.
    const pg = await post(`/expenses/${id}/pay`, {}, tk)
    if (pg.status >= 300) throw new Error(`baixar despesa ${id}: HTTP ${pg.status} ${JSON.stringify(pg.json).slice(0, 200)}`)
    conta.criados++
    console.log(`  despesa paga de R$ 420,00 em ${hojeISO}`)
  } else { conta.jaExistiam++ }

  // A receita precisa de um cliente com placa — e o mesmo que ja tem contrato.
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: t, status: 'ativo' }, orderBy: { id: 'asc' }, select: { id: true, nome: true },
  })
  if (!cliente) { console.log('  sem cliente ativo — Fluxo de Caixa segue sem receita'); return }

  const inicioDoMes = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), 1))
  const jaPaga = await prisma.payments.count({ where: { tenant_id: t, data_pagamento: { gte: inicioDoMes } } })
  if (jaPaga > 0) { conta.jaExistiam++; console.log(`  ja ha ${jaPaga} pagamento(s) em ${mes}`); return }

  const f = await post('/invoices', { client_id: Number(cliente.id), valor: 159.8, vencimento: hojeISO }, tk)
  if (f.status >= 300) throw new Error(`fatura do mes: HTTP ${f.status} ${JSON.stringify(f.json).slice(0, 220)}`)
  const fid = f.json?.data?.id ?? f.json?.id
  // `POST /invoices/:id/pay` e so do admin de proposito (ver o comentario da
  // rota): declarar fatura paga sem o gateway confirmar e ato de admin. O token
  // daqui e de admin, entao a porta e a mesma que a tela usa.
  const b = await post(`/invoices/${fid}/pay`, {}, tk)
  if (b.status >= 300) throw new Error(`baixar fatura ${fid}: HTTP ${b.status} ${JSON.stringify(b.json).slice(0, 220)}`)
  conta.criados += 2
  console.log(`  fatura ${fid} de R$ 159,80 criada e BAIXADA em ${hojeISO} (cliente ${cliente.nome})`)
}

/**
 * Reajuste anual. Aplica nas DUAS placas mais antigas, e nao em todas: a tela
 * precisa mostrar placa reajustada E placa nao reajustada lado a lado, senao
 * nao da para ver se a coluna de "valor anterior" esta certa.
 *
 * O preview manda — se ele nao tiver elegivel nenhuma, nao ha o que aplicar e
 * forcar criaria uma linha de reajuste de 0%, que e pior que tela vazia porque
 * parece dado bom. A causa mais comum de "nenhuma elegivel" e nao haver indice
 * do mes em `indices_economicos`, e isso o `--resumo` nao conta.
 */
async function reajustes(tk) {
  const ja = await prisma.reajustes.count({ where: { tenant_id: BigInt(TENANT) } })
  if (ja > 0) { conta.jaExistiam++; console.log(`  ${ja} reajuste(s) ja aplicados`); return }

  const p = await chamar('GET', '/reajustes/preview', undefined, tk)
  if (p.status >= 300) { console.log(`  preview recusou (HTTP ${p.status}) — Reajustes fica vazia`); return }
  // Os campos sao `a_reajustar` e `impedidas` (ver `preverReajuste`). Ler
  // `itens`/`placas` — que nao existem — dava "nenhuma elegivel" mesmo quando
  // havia, e o motivo impresso era inventado.
  const elegiveis = p.json?.data?.a_reajustar ?? []
  const impedidas = p.json?.data?.impedidas ?? []
  if (elegiveis.length === 0) {
    const porque = impedidas.map((i) => `${i.placa}: ${i.motivo ?? 'sem motivo'}`).join('; ')
    console.log(`  nenhuma placa elegivel — Reajustes fica vazia${porque ? ` (${impedidas.length} impedida(s): ${porque})` : ' (nenhuma placa com 12 meses de ativacao)'}`)
    return
  }

  const ids = elegiveis.slice(0, 2).map((i) => Number(i.vehicle_id))
  const r = await post('/reajustes/aplicar', {
    vehicle_ids: ids,
    observacao: 'Reajuste anual de teste, aplicado pelo seed de vistoria.',
  }, tk)
  if (r.status >= 300) throw new Error(`aplicar reajuste: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 220)}`)
  conta.criados++
  console.log(`  reajuste aplicado nas placas ${ids.join(', ')} (de ${elegiveis.length} elegiveis)`)
}

/**
 * Mapa e Posicoes. A 66 e MANUAL — nao ha plataforma que mande posicao, entao
 * sem esta leva as telas ficam vazias para sempre. Uma posicao por placa, mix
 * de ignicao ligada/desligada e horarios diferentes, para a lista ter o que
 * ordenar e o mapa o que espalhar.
 */
const POSICOES = [
  { lat: -23.5320, lng: -46.6520, vel: 48, ign: 1, curso: 90, endereco: 'Av. Paulista, 1500 - Bela Vista, Sao Paulo', min: 2 },
  { lat: -23.5680, lng: -46.6490, vel: 0, ign: 0, curso: 0, endereco: 'R. Vergueiro, 3000 - Vila Mariana, Sao Paulo', min: 14 },
  { lat: -23.5450, lng: -46.6360, vel: 32, ign: 1, curso: 180, endereco: 'Av. do Estado, 4200 - Mooca, Sao Paulo', min: 1 },
  { lat: -23.5900, lng: -46.6800, vel: 0, ign: 0, curso: 0, endereco: 'R. Domingos de Morais, 2100 - Saude, Sao Paulo', min: 38 },
  { lat: -23.5100, lng: -46.6200, vel: 61, ign: 1, curso: 270, endereco: 'Marginal Tiete - Ponte das Bandeiras, Sao Paulo', min: 3 },
  { lat: -23.6100, lng: -46.6600, vel: 0, ign: 0, curso: 0, endereco: 'Av. Jabaquara, 1400 - Mirandopolis, Sao Paulo', min: 95 },
  { lat: -23.5550, lng: -46.7300, vel: 27, ign: 1, curso: 45, endereco: 'Av. Francisco Morato, 2500 - Butanta, Sao Paulo', min: 6 },
  { lat: -23.5300, lng: -46.7900, vel: 53, ign: 1, curso: 315, endereco: 'Rod. Raposo Tavares, km 14 - Vila Sonia, Sao Paulo', min: 2 },
  { lat: -23.4950, lng: -46.6100, vel: 74, ign: 1, curso: 135, endereco: 'Marginal Tiete, sentido Ayrton Senna, Sao Paulo', min: 1 },
  { lat: -23.5780, lng: -46.6120, vel: 0, ign: 0, curso: 0, endereco: 'R. da Mooca, 3500 - Mooca, Sao Paulo', min: 22 },
]

async function posicoesNoMapa() {
  const placas = await prisma.vehicles.findMany({
    where: { tenant_id: BigInt(TENANT) }, orderBy: { id: 'asc' }, select: { id: true, placa: true },
  })
  if (placas.length === 0) { console.log('  empresa sem placa — Mapa fica vazio'); return }

  // Idempotente: a leva anterior sai antes de a nova entrar, para "rodar de
  // novo" refrescar o horario em vez de empilhar.
  await prisma.last_positions.deleteMany({ where: { tenant_id: BigInt(TENANT) } })

  let ligadas = 0
  for (const [i, v] of placas.entries()) {
    const p = POSICOES[i % POSICOES.length]
    if (p.ign === 1) ligadas++
    await prisma.$executeRaw`
      INSERT INTO last_positions
        (tenant_id, vehicle_id, latitude, longitude, velocidade, ignicao, curso, endereco, data_hora, created_at, updated_at)
      VALUES (${BigInt(TENANT)}, ${v.id}, ${p.lat}, ${p.lng}, ${p.vel}, ${p.ign}, ${p.curso}, ${p.endereco},
              (now() AT TIME ZONE 'UTC') - (${p.min} * interval '1 minute'),
              (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))`
    conta.criados++
  }
  console.log(`  ${placas.length} posicoes no mapa (${ligadas} de ignicao ligada)`)
}

/**
 * Eventos. Mesma razao das posicoes, e a mesma faixa reservada de `id_externo`
 * do `eventos-teste-63.sql` (900000..900999) — e por ela que a leva se
 * reconhece e se apaga, sem tocar em evento que venha de plataforma.
 */
const EVENTOS = [
  // HOJE
  [0, 35, 'ignitionOff', 'ignitionOff'],
  [0, 90, 'alarm', 'alarme: powerCut'],
  [0, 150, 'deviceOverspeed', 'acima do limite de 80'],
  [1, 210, 'geofenceEnter', 'entrou na cerca do patio'],
  [2, 360, 'deviceOverspeed', 'acima do limite de 60'],
  [2, 480, 'ignitionOn', 'ignitionOn'],
  [3, 120, 'ignitionOff', 'ignitionOff'],
  [4, 260, 'alarm', 'alarme: Bateria Baixa'],
  // ONTEM
  [0, 1500, 'ignitionOff', 'ignitionOff'],
  [1, 1560, 'geofenceExit', 'saiu da cerca do patio'],
  [2, 1620, 'alarm', 'alarme: Vibrando'],
  [3, 1740, 'deviceOverspeed', 'acima do limite de 80'],
  [4, 1900, 'ignitionOn', 'ignitionOn'],
  [5, 1680, 'deviceOffline', 'deviceOffline'],
  // ANTEONTEM
  [0, 2880, 'ignitionOff', 'ignitionOff'],
  [1, 2950, 'alarm', 'alarme: sos'],
  [2, 3040, 'geofenceEnter', 'entrou na cerca do patio'],
  [3, 3180, 'deviceOverspeed', 'acima do limite de 100'],
  [4, 3320, 'ignitionOn', 'ignitionOn'],
  [5, 3400, 'deviceOffline', 'deviceOffline'],
  [6, 3100, 'ignitionOff', 'ignitionOff'],
  [7, 3260, 'geofenceExit', 'saiu da cerca do patio'],
]

async function eventos() {
  const placas = await prisma.vehicles.findMany({
    where: { tenant_id: BigInt(TENANT) }, orderBy: { id: 'asc' }, select: { id: true },
  })
  if (placas.length === 0) { console.log('  empresa sem placa — Eventos fica vazia'); return }

  await prisma.$executeRaw`
    DELETE FROM tracking_events
     WHERE tenant_id = ${BigInt(TENANT)} AND id_externo BETWEEN 900000 AND 900999`

  for (const [i, linha] of EVENTOS.entries()) {
    const [idx, min, tipo, descricao] = linha
    const v = placas[idx % placas.length]
    await prisma.$executeRaw`
      INSERT INTO tracking_events (tenant_id, vehicle_id, tipo, descricao, data_hora, created_at, id_externo)
      VALUES (${BigInt(TENANT)}, ${v.id}, ${tipo}, ${descricao},
              (now() AT TIME ZONE 'UTC') - (${min} * interval '1 minute'),
              (now() AT TIME ZONE 'UTC'), ${900000 + i})`
    conta.criados++
  }
  console.log(`  ${EVENTOS.length} eventos (hoje, ontem e anteontem)`)
}

// ─── Resumo ────────────────────────────────────────────────────────────

const TABELAS = [
  ['clients', 'Clientes'], ['vehicles', 'Veiculos'], ['devices', 'Rastreadores'], ['chips', 'Chips'],
  ['last_positions', 'Mapa / Posicoes'], ['tracking_events', 'Eventos'],
  ['plans', 'Tabela de precos'], ['client_leads', 'Funil'], ['referrals', 'Indicacoes'],
  ['client_notes', 'Historico do cliente'], ['contracts', 'Contratos'], ['contract_templates', 'Modelos de contrato'],
  ['invoices', 'Faturas'], ['payments', 'Pagamentos'], ['expenses', 'Despesas'],
  ['service_orders', 'Ordens de servico'], ['installers', 'Instaladores'], ['installation_points', 'Pontos de instalacao'],
  ['sellers', 'Vendedores'], ['seller_commissions', 'Comissoes'], ['payouts', 'Fechamentos'],
  ['support_tickets', 'Tickets'], ['nps_responses', 'NPS'], ['notifications', 'Notificacoes'],
  ['fornecedores', 'Fornecedores'], ['operadoras', 'Operadoras'], ['apns', 'APNs'],
  ['pacotes_mb', 'Pacotes de dados'], ['tecnologias', 'Tecnologias'], ['device_assignments', 'Montagens'],
  ['reajustes', 'Reajustes'], ['subscriptions', 'Assinaturas'], ['fiscal_notes', 'NFS-e'],
]

async function resumo() {
  console.log(`\n  TELA                         LINHAS NA EMPRESA ${TENANT}`)
  console.log('  ' + '-'.repeat(52))
  const vazias = []
  for (const [tabela, rotulo] of TABELAS) {
    let n
    try { n = await prisma[tabela].count({ where: { tenant_id: BigInt(TENANT) } }) }
    catch { n = await prisma[tabela].count() }
    const marca = n > 0 ? 'ok ' : '   '
    console.log(`  ${marca} ${rotulo.padEnd(26)} ${String(n).padStart(5)}`)
    if (n === 0) vazias.push(rotulo)
  }
  const us = await prisma.users.findMany({
    where: { tenant_id: BigInt(TENANT) }, orderBy: { id: 'asc' },
    select: { id: true, nome: true, email: true, perfil: true, status: true },
  })
  console.log(`\n  LOGINS (${us.length})`)
  for (const u of us) console.log(`    ${u.perfil.padEnd(11)} ${u.email.padEnd(32)} ${u.status}`)
  if (vazias.length) console.log(`\n  AINDA VAZIAS (${vazias.length}): ${vazias.join(', ')}`)
}

// ─── Principal ─────────────────────────────────────────────────────────

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  console.log('\n-- guardas --')
  await conferirEmpresa()
  const { token, email } = await tokenDoAdmin()
  console.log(`  agindo como o admin ${email}`)

  console.log('\n-- login de vistoria --')
  await criarAdmin(token)

  console.log('\n-- estoque tecnico (5 telas que estavam vazias) --')
  await cadastrosDoEstoque(token)

  console.log('\n-- historico do cliente --')
  await notasNosClientes(token)

  console.log('\n-- indicacoes (pela porta publica) --')
  await indicacoes()

  console.log('\n-- contratos --')
  await contratos(token)

  console.log('\n-- movimento do mes corrente (Fluxo de Caixa / Dashboard) --')
  await movimentoDoMes(token)

  console.log('\n-- reajuste anual --')
  await reajustes(token)

  console.log('\n-- mapa, posicoes e eventos (por SQL: empresa manual) --')
  await posicoesNoMapa()
  await eventos()

  console.log(`\n  criados ${conta.criados} - ja existiam ${conta.jaExistiam}`)
  await resumo()
}

principal()
  .then(async () => { await prisma.$disconnect(); console.log('\nOK\n') })
  .catch(async (e) => { await prisma.$disconnect(); console.error(`\nFALHOU: ${e.message}\n`); process.exit(1) })
