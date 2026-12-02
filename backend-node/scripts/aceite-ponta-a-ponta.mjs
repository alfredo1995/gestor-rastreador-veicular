/**
 * O roteiro de aceite: percorre a corrente inteira pela PORTA.
 *
 * ─── O que ele responde ───────────────────────────────────────────────
 *
 *   cliente -> contrato assinado -> OS concluida -> placa ativada
 *     -> comissao -> fatura -> pagamento -> baixa
 *
 * Cada passo e uma chamada HTTP, como a tela faz. Chamar as funcoes direto
 * provaria que a regra funciona e nao que alguem consegue usar — foi assim que
 * a tela de reajuste ficou 403 por um dia com 17 testes verdes.
 *
 * ─── Onde ele roda ────────────────────────────────────────────────────
 *
 * Na empresa 5 (Frota Segura), que existe para isto. Nada aqui toca a empresa
 * real: o roteiro recusa rodar fora do sandbox, porque assinar contrato e
 * concluir OS gravam fatos que ninguem pediu.
 *
 * ─── Como ler o resultado ─────────────────────────────────────────────
 *
 * Cada passo imprime PASSOU ou FALHOU com o motivo. Falha nao interrompe o
 * resto: o objetivo e saber quantos elos da corrente estao inteiros, e nao
 * parar no primeiro buraco.
 *
 * Uso:  docker exec rastor-api node /app/aceite-ponta-a-ponta.mjs
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { exigirSandbox } from './exigir-sandbox.mjs'

const TENANT = Number(process.env.BASE_TENANT ?? 5)
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'

// Aqui havia `if (TENANT === 2)`. A intencao estava certa e o mecanismo,
// errado: lista de id envelhece — a segunda empresa REAL a ser cadastrada
// nasce fora dela e passa. Agora a pergunta e feita a empresa, em
// `tenants.ambiente`, com sandbox sendo opt-in. Ver exigir-sandbox.mjs.

const resultados = []
let TOKEN = ''

function registrar(passo, ok, detalhe) {
  resultados.push({ passo, ok, detalhe })
  console.log(`${ok ? 'PASSOU' : 'FALHOU'}  ${passo}${detalhe ? '  ·  ' + detalhe : ''}`)
}

async function chamar(metodo, caminho, corpo, semToken = false) {
  const h = { 'content-type': 'application/json', accept: 'application/json' }
  if (!semToken) h.authorization = `Bearer ${TOKEN}`
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo, headers: h,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const texto = await r.text()
  let json
  try { json = JSON.parse(texto) } catch { json = { raw: texto.slice(0, 200) } }
  return { status: r.status, json, texto }
}
const get = (c, s) => chamar('GET', c, undefined, s)
const post = (c, b, s) => chamar('POST', c, b, s)

async function autenticar() {
  await exigirSandbox(prisma, TENANT, 'percorrer o aceite de ponta a ponta')
  const u = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  TOKEN = await encode({ sub: Number(u.id), tenant_id: TENANT, perfil: 'admin' })
  return u.email
}

// ─── 1. CONTRATO ───────────────────────────────────────────────────────

async function contrato() {
  const modelo = await prisma.contract_templates.findFirst({
    where: { tenant_id: BigInt(TENANT) }, select: { id: true },
  })
  if (!modelo) return registrar('contrato · modelo', false, 'nenhum modelo cadastrado')

  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(TENANT) },
    select: { id: true, nome: true },
    orderBy: { id: 'asc' },
  })
  const placa = await prisma.vehicles.findFirst({
    where: { tenant_id: BigInt(TENANT), client_id: cliente.id },
    select: { id: true, placa: true },
  })

  // 1a. gerar
  const g = await post(`/contracts/${modelo.id}/generate`, {
    client_id: Number(cliente.id),
    vehicle_id: placa ? Number(placa.id) : undefined,
  })
  if (g.status >= 300) {
    return registrar('contrato · gerar', false, `HTTP ${g.status} ${g.json?.message ?? ''}`)
  }
  const token = g.json?.data?.token ?? g.json?.data?.contract?.token
  const contratoId = g.json?.data?.id ?? g.json?.data?.contract?.id
  registrar('contrato · gerar', true, `cliente ${cliente.nome}, token ${String(token).slice(0, 12)}…`)

  // 1b. a pagina publica abre SEM login
  const p = await get(`/contracts/sign/${token}`, true)
  registrar('contrato · pagina publica abre sem login', p.status === 200,
    p.status === 200 ? 'o cliente consegue ler antes de assinar' : `HTTP ${p.status}`)

  // 1c. assinar
  const a = await post(`/contracts/sign/${token}`, {
    nome: 'ALFREDO GOMES', cpf: '12644674603',
  }, true)
  registrar('contrato · assinar pelo link', a.status < 300,
    a.status < 300 ? 'aceite registrado com IP e data' : `HTTP ${a.status} ${a.json?.message ?? ''}`)

  // 1d. o PDF sai, e sai pelo MESMO token do cliente
  const pdf = await fetch(`${BASE}/api/contracts/sign/${token}/pdf`)
  const bytes = Buffer.from(await pdf.arrayBuffer())
  const ehPdf = bytes.subarray(0, 5).toString() === '%PDF-'
  registrar('contrato · PDF publico', pdf.status === 200 && ehPdf,
    ehPdf ? `${(bytes.length / 1024).toFixed(0)} KB, cabecalho %PDF- e ${bytes.includes(Buffer.from('%%EOF')) ? 'EOF' : 'SEM EOF'}` : `HTTP ${pdf.status}`)

  // 1e. a impressao do rodape confere — a prova que o PDF promete
  const assinado = await prisma.contracts.findFirst({
    where: { tenant_id: BigInt(TENANT), token: String(token) },
    select: { impressao: true, status: true, assinado_em: true },
  })
  if (assinado?.impressao) {
    const v = await get(`/contracts/verificar/${assinado.impressao.slice(0, 16)}`, true)
    const confere = v.status === 200 && v.json?.data?.confere === true
    registrar('contrato · conferir a impressao (rota publica)', confere,
      confere ? 'o codigo do rodape prova que o documento veio deste texto' : `HTTP ${v.status} ${JSON.stringify(v.json?.data ?? {}).slice(0, 120)}`)
  } else {
    registrar('contrato · conferir a impressao', false, 'contrato assinado sem impressao gravada')
  }

  return contratoId
}

// ─── 2. ORDEM DE SERVICO COMPLETA ──────────────────────────────────────

async function ordemDeServico() {
  // Uma placa que ainda NAO foi ativada, para a conclusao ter o que ativar.
  const alvo = await prisma.$queryRaw`
    SELECT v.id AS vehicle_id, v.client_id, v.placa, da.device_id
      FROM vehicles v
      JOIN device_assignments da ON da.vehicle_id = v.id AND da.status = 'ativo'
     WHERE v.tenant_id = ${BigInt(TENANT)} AND da.ativado_em IS NULL
     LIMIT 1`
  if (!alvo.length) return registrar('OS · placa nao ativada', false, 'nenhuma placa montada e sem ativacao')

  const { vehicle_id, client_id, placa, device_id } = alvo[0]
  const tec = await prisma.installers.findFirst({ where: { tenant_id: BigInt(TENANT) }, select: { id: true } })
  const vend = await prisma.sellers.findFirst({ where: { tenant_id: BigInt(TENANT) }, select: { id: true } })
  const ponto = await prisma.installation_points.findFirst({ where: { tenant_id: BigInt(TENANT) }, select: { id: true } })

  const os = await post('/service-orders', {
    tipo_servico: 'instalacao',
    client_id: Number(client_id), vehicle_id: Number(vehicle_id), device_id: Number(device_id),
    installer_id: tec ? Number(tec.id) : undefined,
    seller_id: vend ? Number(vend.id) : undefined,
    installation_point_id: ponto ? Number(ponto.id) : undefined,
    valor: 180,
    descricao_problema: 'Aceite ponta a ponta',
  })
  if (os.status >= 300) return registrar('OS · abrir', false, `HTTP ${os.status} ${os.json?.message ?? ''}`)
  const osId = os.json?.data?.id
  registrar('OS · abrir', true, `placa ${placa}, com tecnico, vendedor e ponto`)

  // 2b. o catalogo de tipos vem do backend (a tela le daqui)
  const tipos = await get('/service-orders/tipos')
  registrar('OS · catalogo de tipos', tipos.status === 200 && Array.isArray(tipos.json?.data),
    tipos.status === 200 ? `${tipos.json.data.length} tipos, com o efeito de cada um na cobranca` : `HTTP ${tipos.status}`)

  // 2c. check-list ANTES — a vistoria que defende o instalador.
  //
  // A rota do MODELO e `/checklist-modelo` (a primeira versao deste roteiro
  // chamou `/checklist` e recebeu vazio), e o estado e NUMERICO: 0 nao
  // funciona, 1 funciona, 2 nao se aplica.
  const modeloCl = await get(`/service-orders/${osId}/checklist-modelo?forma=carro`)
  const grupos = modeloCl.json?.data?.grupos ?? modeloCl.json?.data?.itens ?? []
  const chaves = []
  for (const g of grupos) {
    for (const i of (g.itens ?? [g])) if (i.chave) chaves.push(i.chave)
  }
  if (chaves.length) {
    const cl = await post(`/service-orders/${osId}/checklist`, {
      forma: 'carro', momento: 'antes',
      respostas: chaves.slice(0, 8).map((chave) => ({ chave, status: 1 })),
    })
    registrar('OS · check-list ANTES', cl.status < 300,
      cl.status < 300 ? `${Math.min(chaves.length, 8)} de ${chaves.length} itens respondidos` : `HTTP ${cl.status} ${cl.json?.message ?? ''}`)
  } else {
    registrar('OS · check-list ANTES', false, `modelo sem itens (HTTP ${modeloCl.status})`)
  }
  // 2d. pendencias — o que falta para concluir
  const pend = await get(`/service-orders/${osId}/pendencias`)
  registrar('OS · pendencias antes de concluir', pend.status === 200,
    pend.status === 200
      ? (pend.json.data.pode_concluir ? 'nada pendente' : pend.json.data.pendencias.map((p) => p.chave).join(', '))
      : `HTTP ${pend.status}`)

  // 2e. concluir — e o ato que ATIVA a placa e lanca a comissao
  const f = await post(`/service-orders/${osId}/finish`, {
    observacoes: 'Aceite ponta a ponta', assinatura_nome: 'RESPONSAVEL NO LOCAL',
  })
  if (f.status >= 300) return registrar('OS · concluir', false, `HTTP ${f.status} ${f.json?.message ?? ''}`)

  const at = f.json?.data?.ativacao
  registrar('OS · concluir ATIVA a placa', at?.status === 'ativada' || at?.status === 'ativacao_herdada',
    at ? `${at.status} — ${at.detalhe}` : 'a resposta nao trouxe a ativacao')
  registrar('OS · concluir LANCA a comissao', at?.comissao?.status === 'comissionada',
    at?.comissao ? `${at.comissao.status}${at.comissao.valor ? ' R$ ' + at.comissao.valor : ''} — ${at.comissao.detalhe}` : 'sem comissao na resposta')

  return { osId, vehicle_id, client_id }
}

// ─── 3. FATURA, BAIXA E AUDITORIA ──────────────────────────────────────

async function faturaEBaixa(clientId) {
  const fat = await post('/invoices', {
    client_id: Number(clientId), valor: 149.9,
    vencimento: new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10),
    descricao: 'Aceite ponta a ponta',
  })
  if (fat.status >= 300) return registrar('fatura · criar pela tela', false, `HTTP ${fat.status} ${fat.json?.message ?? ''}`)
  const invId = fat.json?.data?.id
  registrar('fatura · criar pela tela', true, `fatura ${invId}`)

  // baixa manual: exige observacao, e so admin
  // O corpo real: `valor` (nao `valor_pago`), `data_pagamento`, e a forma vem
  // de uma lista fechada onde PIX se chama `pix_direto` — o nome distingue o
  // PIX recebido na conta da empresa do PIX gerado pelo gateway.
  const baixa = await post(`/cobrancas/faturas/${invId}/baixa-manual`, {
    valor: 149.9,
    data_pagamento: new Date().toISOString().slice(0, 10),
    forma_pagamento: 'pix_direto',
    observacao: 'Aceite ponta a ponta — pagamento recebido direto na conta',
  })
  registrar('fatura · baixa manual', baixa.status < 300,
    baixa.status < 300 ? 'fatura paga, com quem deu e o motivo' : `HTTP ${baixa.status} ${baixa.json?.message ?? ''}`)

  // a trilha registrou?
  const trilha = await prisma.trilha_de_auditoria.findFirst({
    where: { tenant_id: BigInt(TENANT), rota: { contains: 'baixa-manual' } },
    orderBy: { id: 'desc' },
    select: { usuario_nome: true, campos: true, criado_em: true },
  })
  registrar('auditoria · a baixa deixou rastro', Boolean(trilha),
    trilha ? `${trilha.usuario_nome} · campos: ${JSON.stringify(trilha.campos)}` : 'nada na trilha')
}

// ─── 4. NPS E INDICACAO ────────────────────────────────────────────────

/**
 * O PASSO DO NPS APROVAVA A PROPRIA AUSENCIA.
 *
 * Ele chamava `POST /nps/disparar` e aceitava **404 como PASSOU**, com o
 * detalhe "rota nao existe neste formato". Essa rota nunca existiu: o NPS nasce
 * do gancho `aoConcluir` da ordem de servico, que grava uma linha em
 * `nps_responses` com o token do link.
 *
 * Um passo que passa dizendo que nao encontrou o que procurava nao prova nada —
 * e pior, engorda o "20 de 20" com um elo que ninguem verificou. Achado em
 * 03/09/2026 lendo a saida do proprio aceite.
 *
 * Agora ele afirma sobre o EFEITO: concluir a OS tem de ter criado a pesquisa
 * daquela ordem, com token, que e o que vai no link para o cliente.
 */
async function npsEIndicacao(clientId, osId) {
  const pesquisa = osId
    ? await prisma.nps_responses.findFirst({
        where: { tenant_id: BigInt(TENANT), service_order_id: BigInt(osId) },
        select: { id: true, token: true, client_id: true },
      })
    : null

  registrar('NPS · a conclusao da OS criou a pesquisa', Boolean(pesquisa?.token),
    pesquisa?.token
      ? `pesquisa ${pesquisa.id}, token ${String(pesquisa.token).slice(0, 12)}…`
      : 'nenhuma linha em nps_responses para esta OS — o gancho aoConcluir nao rodou')

  const ind = await get('/referrals')
  registrar('indicacoes · listagem', ind.status === 200,
    ind.status === 200 ? `${(ind.json?.data ?? []).length} indicacoes` : `HTTP ${ind.status}`)
}

// ─── 5. FECHAMENTO DA EQUIPE ───────────────────────────────────────────

async function fechamento() {
  const periodo = new Date().toISOString().slice(0, 7)
  for (const tipo of ['vendedor', 'tecnico', 'ponto', 'indicador']) {
    // eslint-disable-next-line no-await-in-loop
    const r = await get(`/payouts/preview?tipo=${tipo}&periodo=${periodo}`)
    registrar(`fechamento · ${tipo}`, r.status === 200,
      r.status === 200
        ? (() => {
            const it = r.json?.data?.items ?? []
            // `valor_total`, e nao `valor`. A primeira versao somava o campo
            // errado e imprimia R$ 0,00 com comissao lancada — um zero por
            // nome errado passa por 'nao ha nada' e esconde o defeito oposto.
            const total = it.reduce((a, x) => a + Number(x.valor_total ?? 0), 0)
            const nomes = it.map((x) => x.pessoa_nome).join(', ')
            return `${it.length} pessoa(s), R$ ${total.toFixed(2)}${nomes ? ' — ' + nomes : ''}`
          })()
        : `HTTP ${r.status} ${r.json?.message ?? ''}`)
  }
}

// ─── principal ─────────────────────────────────────────────────────────

async function principal() {
  const email = await autenticar()
  console.log(`\naceite na empresa ${TENANT}, como ${email}\n${'-'.repeat(72)}\n`)

  await contrato()
  console.log('')
  const os = await ordemDeServico()
  console.log('')
  if (os?.client_id) await faturaEBaixa(os.client_id)
  console.log('')
  if (os?.client_id) await npsEIndicacao(os.client_id, os.osId)
  console.log('')
  await fechamento()

  const ok = resultados.filter((r) => r.ok).length
  console.log(`\n${'-'.repeat(72)}\nRESUMO  ${ok} de ${resultados.length} passaram`)
  const falhas = resultados.filter((r) => !r.ok)
  if (falhas.length) {
    console.log('\nfalharam:')
    for (const f of falhas) console.log(`  · ${f.passo}: ${f.detalhe}`)
  }
}

principal()
  .catch((e) => { console.error('\nERRO NO ROTEIRO:', e.message) })
  .finally(() => prisma.$disconnect())
