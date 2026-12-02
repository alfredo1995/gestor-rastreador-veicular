/**
 * VOLUME de dado ficticio na empresa 66 (TESTE GERAL), para vistoriar tela a
 * tela com a lista CHEIA.
 *
 * ─── Por que isto existe, se a 66 ja tem dado ─────────────────────────
 *
 * `criar-empresa-teste-geral.mjs` e `criar-admin-de-vistoria.mjs` resolveram
 * "a tela abre vazia": medido em 02/10/2026, a 66 tinha 13 clientes, 10 placas
 * e 7 faturas, e 31 das 33 telas mostravam ao menos uma linha.
 *
 * Isso prova que a tela DESENHA, e nao que ela AGUENTA. Com 10 linhas:
 *   - a paginacao nunca aparece (o default e 20 por pagina), entao nada diz se
 *     o rodape, o contador e o "proxima" funcionam;
 *   - o filtro e a busca filtram de 10 para 9, e erro de contagem passa;
 *   - coluna que quebra o layout com texto longo nao quebra, porque todo nome
 *     ficticio tem o mesmo tamanho;
 *   - o mapa com 10 pinos na mesma rua nao mostra agrupamento nem zoom;
 *   - funil, caixa e NPS com 3 pontos nao tem forma de grafico.
 *
 * Esta leva leva a 66 para a casa das dezenas/centenas, com VARIEDADE: nome
 * curto e nome longo, PF e PJ, doze cidades, cinco status de cliente, seis
 * estagios de funil, fatura paga/em aberto/vencida, despesa paga e pendente,
 * posicao em cidades diferentes e historico de rota de verdade.
 *
 * ─── A REGUA ──────────────────────────────────────────────────────────
 *
 * Esta leva cria fatura VENCIDA, e isso so e seguro com a regua DESLIGADA
 * (memoria `regua-conta-da-criacao-nao-do-vencimento`: fatura retroativa
 * comeca em D0 e a primeira execucao alcanca todo o passivo de uma vez — foi
 * o disparo em massa de 30/08). Por isso:
 *
 *   - se a regua da 66 estiver LIGADA, o script ABORTA;
 *   - com `--desligar-regua` ele a desliga pela rota antes de comecar, e diz
 *     que desligou. Desligada e o estado documentado da 66 (CLAUDE.md: "Modo
 *     manual, regua DESLIGADA") — quem a religou, religou sem querer.
 *
 * ─── Pelas rotas, e nao pelo banco ────────────────────────────────────
 *
 * Tudo que tem rota entra pela rota: cadastro por SQL pula a validacao, e o
 * seed passaria onde a TELA recusa. Vao por SQL so as quatro coisas sem rota
 * de escrita — posicao, historico de posicao, evento e resposta de NPS —,
 * porque quem as escreve e o `sync-posicoes` e o link publico, e a 66 e
 * `modo_operacao=manual` (nao ha plataforma que mande posicao para ela).
 *
 * IDEMPOTENTE: rodar de novo nao duplica. A pergunta de cada etapa e "este
 * cliente JA tem fatura/placa/nota?", e nao "existe a linha que eu criaria
 * hoje" — procurar pela data faria uma leva nova a cada dia (o defeito de
 * 28/09, que duplicou tres faturas).
 *
 * Uso, DE DENTRO do container da api:
 *   docker cp scripts/volume-de-vistoria-66.mjs rastor-api:/app/scripts/
 *   docker exec rastor-api node /app/scripts/volume-de-vistoria-66.mjs --resumo
 *   docker exec rastor-api node /app/scripts/volume-de-vistoria-66.mjs --desligar-regua
 *   docker exec rastor-api node /app/scripts/volume-de-vistoria-66.mjs --clientes=80 --placas=200
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const TENANT = 66

const SO_RESUMO = process.argv.includes('--resumo')
const PODE_DESLIGAR_REGUA = process.argv.includes('--desligar-regua')
const opcao = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith(`--${nome}=`))
  return a ? Number(a.split('=')[1]) : padrao
}
const ALVO_CLIENTES = opcao('clientes', 60)
const ALVO_PLACAS = opcao('placas', 140)
const ESTOQUE_LIVRE = opcao('estoque', 25)

const T = BigInt(TENANT)
const conta = { criados: 0, jaExistiam: 0 }
const marcar = (r) => { if (r.novo) conta.criados++; return r.id }

// ─── HTTP ──────────────────────────────────────────────────────────────

let TOKEN = ''

async function chamar(metodo, caminho, corpo, token = TOKEN) {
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
const post = (c, b, tk) => chamar('POST', c, b, tk)
const put = (c, b, tk) => chamar('PUT', c, b, tk)

async function garantir(rotulo, achar, criar) {
  const existente = await achar()
  if (existente) { conta.jaExistiam++; return { id: Number(existente), novo: false } }
  const r = await criar()
  if (r.status >= 300) throw new Error(`${rotulo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const id = r.json?.data?.id ?? r.json?.id
  if (!id) throw new Error(`${rotulo}: criado sem id — ${JSON.stringify(r.json).slice(0, 200)}`)
  return { id: Number(id), novo: true }
}

// ─── Datas ─────────────────────────────────────────────────────────────
//
// `hoje` e congelado na carga: uma rodada que atravessa a meia-noite geraria
// metade do dado num dia e metade no outro, e as faixas de vencimento
// ficariam deslocadas em um dia entre si.

const hoje = new Date()
const dia = (offset) => {
  const d = new Date(hoje)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
const instante = (offsetDias, hora = 13) => {
  const d = new Date(hoje)
  d.setUTCDate(d.getUTCDate() + offsetDias)
  d.setUTCHours(hora, 0, 0, 0)
  return d
}

// ─── Sorteio DETERMINISTICO ────────────────────────────────────────────
//
// Nao ha `Math.random` em lugar nenhum deste arquivo, de proposito: o valor de
// cada linha sai do indice dela. Duas rodadas produzem o mesmo dado, entao
// "rodar de novo" conserta o que faltou em vez de inventar uma segunda versao
// de tudo — e a idempotencia por contagem nao depende de sorte.

const escolher = (lista, i) => lista[i % lista.length]
const entre = (i, min, max) => min + ((i * 7919) % (max - min + 1))

// ─── Documentos com digito verificador de verdade ──────────────────────
//
// `clients` valida CPF/CNPJ (core/documento.ts): numero inventado a mao seria
// recusado NA CRIACAO, e a recusa apareceria no meio da leva.
//
// A faixa comeca em 2000 para nao colidir com a dos seeds anteriores (1..99).

function digitoCpf(digitos) {
  const qtd = digitos.length
  let s = 0
  for (let i = 0; i < qtd; i++) s += digitos[i] * (qtd + 1 - i)
  const r = (s * 10) % 11
  return r === 10 ? 0 : r
}

function cpfDe(n) {
  const base = String(52000000000 + n * 137).slice(0, 9).split('').map(Number)
  const d1 = digitoCpf(base)
  const d2 = digitoCpf([...base, d1])
  return `${base.join('')}${d1}${d2}`
}

function cnpjDe(n) {
  const base = `${String(41000000 + n * 173).slice(0, 8)}0001`
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const dv = (digitos, pesos) => {
    const s = digitos.reduce((a, d, i) => a + d * pesos[i], 0)
    const r = s % 11
    return r < 2 ? 0 : 11 - r
  }
  const d = base.split('').map(Number)
  const d1 = dv(d, pesos1)
  const d2 = dv([...d, d1], pesos2)
  return `${base}${d1}${d2}`
}

// ─── Placa, IMEI e ICCID ───────────────────────────────────────────────
//
// A placa desta leva comeca em Q, e as dos seeds anteriores em TG e RT: assim
// a leva se reconhece na tela, e nunca disputa o indice unico por empresa.

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const placaDe = (i) =>
  `Q${LETRAS[(i * 7) % 26]}${LETRAS[(i * 11 + 5) % 26]}${i % 10}${LETRAS[(i * 3 + 1) % 26]}${Math.floor(i / 10) % 10}${(i * 13) % 10}`

function imeiDe(i) {
  const base = String(35900000000000n + BigInt(i) * 4177n).slice(0, 14)
  let soma = 0
  for (let k = 0; k < 14; k++) {
    let n = Number(base[13 - k])
    if (k % 2 === 0) { n *= 2; if (n > 9) n -= 9 }
    soma += n
  }
  return base + String((10 - (soma % 10)) % 10)
}

const iccidDe = (i) => `8955${String(2000000000000000 + i * 104729).slice(0, 16)}`

// ─── Dicionarios do dado ficticio ──────────────────────────────────────

const CIDADES = [
  { cidade: 'Maringa', uf: 'PR', ddd: '44', lat: -23.4205, lng: -51.9331 },
  { cidade: 'Londrina', uf: 'PR', ddd: '43', lat: -23.3103, lng: -51.1628 },
  { cidade: 'Curitiba', uf: 'PR', ddd: '41', lat: -25.4284, lng: -49.2733 },
  { cidade: 'Ponta Grossa', uf: 'PR', ddd: '42', lat: -25.0945, lng: -50.1633 },
  { cidade: 'Cascavel', uf: 'PR', ddd: '45', lat: -24.9555, lng: -53.4552 },
  { cidade: 'Foz do Iguacu', uf: 'PR', ddd: '45', lat: -25.5469, lng: -54.5882 },
  { cidade: 'Sao Paulo', uf: 'SP', ddd: '11', lat: -23.5505, lng: -46.6333 },
  { cidade: 'Campinas', uf: 'SP', ddd: '19', lat: -22.9099, lng: -47.0626 },
  { cidade: 'Ribeirao Preto', uf: 'SP', ddd: '16', lat: -21.1775, lng: -47.8103 },
  { cidade: 'Florianopolis', uf: 'SC', ddd: '48', lat: -27.5954, lng: -48.5480 },
  { cidade: 'Joinville', uf: 'SC', ddd: '47', lat: -26.3044, lng: -48.8456 },
  { cidade: 'Campo Grande', uf: 'MS', ddd: '67', lat: -20.4697, lng: -54.6201 },
]

const PRIMEIROS = [
  'ANA PAULA', 'BRUNO', 'CARLA', 'DIEGO', 'ELAINE', 'FABIO', 'GABRIELA', 'HENRIQUE',
  'ISABELA', 'JOAO VITOR', 'KARINA', 'LUCAS', 'MARIANA', 'NELSON', 'OLIVIA', 'PAULO CESAR',
  'RAFAEL', 'SIMONE', 'TIAGO', 'VINICIUS', 'WAGNER', 'YARA', 'BEATRIZ', 'CAIO',
  'DANIELA', 'EDUARDO', 'FERNANDA', 'GUSTAVO', 'HELENA', 'IGOR',
]
const SOBRENOMES = [
  'ALMEIDA', 'BARBOSA', 'CARVALHO', 'DIAS', 'ESTEVES', 'FONSECA', 'GOMES', 'HENRIQUES',
  'JUNQUEIRA', 'KLEIN', 'LOPES', 'MACHADO', 'NOGUEIRA', 'OLIVEIRA', 'PACHECO', 'QUEIROZ',
  'RIBEIRO', 'SANTANA', 'TEIXEIRA', 'VASCONCELOS',
]
const RAMOS = [
  'TRANSPORTES', 'LOGISTICA E ARMAZENAGEM', 'DISTRIBUIDORA', 'LOCADORA DE VEICULOS',
  'AGROPECUARIA', 'CONSTRUTORA', 'COMERCIO DE ALIMENTOS', 'SERVICOS AUTOMOTIVOS',
  'EXPRESSO RODOVIARIO', 'FROTA E MOBILIDADE',
]
const MARCAS_FANTASIA = [
  'ALVORADA', 'BANDEIRANTES', 'CENTRAL', 'DIAMANTE', 'ESTRELA DO NORTE', 'FENIX',
  'GUARANI', 'HORIZONTE', 'IPIRANGA', 'JABOTI', 'LITORAL', 'MERIDIANO',
  'NOVA ERA', 'OURO VERDE', 'PANTANAL', 'QUATRO RODAS', 'ROTA SUL', 'SERRA AZUL',
  'TRES LAGOAS', 'VALE VERDE',
]

const FROTA = [
  { tipo_veiculo: 'carro', marca: 'VOLKSWAGEN', modelo: 'GOL 1.6 TRENDLINE', combustivel: 'flex' },
  { tipo_veiculo: 'carro', marca: 'FIAT', modelo: 'ARGO DRIVE 1.3', combustivel: 'flex' },
  { tipo_veiculo: 'carro', marca: 'CHEVROLET', modelo: 'ONIX LT 1.0 TURBO', combustivel: 'flex' },
  { tipo_veiculo: 'carro', marca: 'HYUNDAI', modelo: 'HB20 COMFORT PLUS', combustivel: 'flex' },
  { tipo_veiculo: 'caminhonete', marca: 'TOYOTA', modelo: 'HILUX SRV 4X4', combustivel: 'diesel' },
  { tipo_veiculo: 'caminhonete', marca: 'FORD', modelo: 'RANGER XLS 2.2', combustivel: 'diesel' },
  { tipo_veiculo: 'moto', marca: 'HONDA', modelo: 'CG 160 FAN', combustivel: 'gasolina' },
  { tipo_veiculo: 'moto', marca: 'YAMAHA', modelo: 'FACTOR 150 ED', combustivel: 'gasolina' },
  { tipo_veiculo: 'caminhao', marca: 'VOLKSWAGEN', modelo: 'DELIVERY 11.180', combustivel: 'diesel' },
  { tipo_veiculo: 'caminhao', marca: 'MERCEDES-BENZ', modelo: 'ACCELO 1016', combustivel: 'diesel' },
  { tipo_veiculo: 'van', marca: 'RENAULT', modelo: 'MASTER FURGAO L3H2', combustivel: 'diesel' },
  { tipo_veiculo: 'onibus', marca: 'MARCOPOLO', modelo: 'SENIOR MIDI', combustivel: 'diesel' },
]
const CORES = ['BRANCO', 'PRATA', 'PRETO', 'VERMELHO', 'CINZA', 'AZUL', 'VERDE', 'AMARELO']
const APARELHOS = [
  { modelo: 'GT06N', fabricante: 'CONCOX', tecnologia: '2G' },
  { modelo: 'JC400', fabricante: 'JIMI IOT', tecnologia: '4G' },
  { modelo: 'ST310U', fabricante: 'SUNTECH', tecnologia: '2G' },
  { modelo: 'ST4315U', fabricante: 'SUNTECH', tecnologia: '4G' },
  { modelo: 'J16', fabricante: 'JIMI IOT', tecnologia: '4G' },
  { modelo: 'TK303', fabricante: 'COBAN', tecnologia: '2G' },
]
const OPERADORAS_CHIP = ['VIVO', 'CLARO', 'TIM', 'ALGAR', 'ARQIA']

// ─── Guardas ───────────────────────────────────────────────────────────

/**
 * Confere que a 66 ainda e a empresa de teste, e trata a regua.
 *
 * O nome e conferido, e nao so o id: id de empresa e so um numero, e este
 * script escreve centenas de linhas. Se alguem apagar a 66 e um cadastro novo
 * reaproveitar o id, a leva cairia numa empresa de verdade.
 */
async function conferirEmpresa() {
  const t = await prisma.tenants.findUnique({
    where: { id: T },
    select: { empresa_nome: true, modo_operacao: true, status: true },
  })
  if (!t) throw new Error(`empresa ${TENANT} nao existe neste banco`)
  if (!/TESTE GERAL/i.test(t.empresa_nome)) {
    throw new Error(`empresa ${TENANT} e "${t.empresa_nome}" — nao e a TESTE GERAL. Abortado.`)
  }
  console.log(`  empresa ${TENANT}: ${t.empresa_nome} — modo ${t.modo_operacao}, status ${t.status}`)
  return t
}

async function conferirRegua(tk) {
  const ligadas = await prisma.dunning_rules.findMany({
    where: { tenant_id: T, ativo: 1 }, select: { id: true, nome: true },
  })
  if (ligadas.length === 0) { console.log('  regua de cobranca: DESLIGADA (ok)'); return }

  if (!PODE_DESLIGAR_REGUA) {
    throw new Error(
      `a empresa ${TENANT} tem ${ligadas.length} regua(s) LIGADA(s) (${ligadas.map((r) => `#${r.id} ${r.nome}`).join(', ')}) ` +
      'e esta leva cria fatura VENCIDA. Rode com --desligar-regua para desliga-la antes, ' +
      'ou desligue na tela. NAO crie fatura vencida com a regua armada (memoria regua-conta-da-criacao-nao-do-vencimento).',
    )
  }
  for (const r of ligadas) {
    const u = await put(`/dunning/rules/${r.id}`, { ativo: 0 }, tk)
    if (u.status >= 300) throw new Error(`desligar regua ${r.id}: HTTP ${u.status} ${JSON.stringify(u.json).slice(0, 200)}`)
    console.log(`  regua #${r.id} "${r.nome}" DESLIGADA agora (estava ligada desde a ultima edicao)`)
  }
}

async function tokenDoAdmin() {
  const u = await prisma.users.findFirst({
    where: { tenant_id: T, perfil: 'admin', status: 'ativo' },
    orderBy: { id: 'asc' },
    select: { id: true, email: true },
  })
  if (!u) throw new Error(`empresa ${TENANT} sem admin ativo — nao ha quem crie o cadastro`)
  TOKEN = await encode({ sub: Number(u.id), tenant_id: TENANT, perfil: 'admin' })
  return u.email
}

// ─── Equipe e tabela de precos ─────────────────────────────────────────
//
// Mais planos, mais vendedores, mais instaladores e mais pontos: com um de
// cada, todo <select> da tela tem uma opcao so, e um <select> de uma opcao nao
// prova nada — nem a busca, nem a ordenacao, nem o que a tela faz quando o
// nome e comprido.

const PLANOS = [
  { nome: 'Rastreamento Basico', valor: 59.9, tempo_contrato: 12 },
  { nome: 'Rastreamento Plus', valor: 79.9, tempo_contrato: 12 },
  { nome: 'Rastreamento Premium com telemetria', valor: 119.9, tempo_contrato: 24 },
  { nome: 'Frota Light (5 a 10 placas)', valor: 49.9, tempo_contrato: 24 },
  { nome: 'Frota Full (acima de 10 placas)', valor: 39.9, tempo_contrato: 36 },
  { nome: 'Moto Protegida', valor: 44.9, tempo_contrato: 12 },
]

const VENDEDORES = [
  { nome: 'Rodrigo Tavares', comissao: 10, meta_mensal: 6000, ddd: '44' },
  { nome: 'Patricia Mendonca', comissao: 12, meta_mensal: 8000, ddd: '43' },
  { nome: 'Alexandre Bueno', comissao: 8, meta_mensal: 4500, ddd: '41' },
]

const INSTALADORES = [
  { nome: 'Marcelo Rocha', valor_instalacao: 70, codigo: 'TEC02', ddd: '44' },
  { nome: 'Sandro Villela', valor_instalacao: 65, codigo: 'TEC03', ddd: '43' },
  { nome: 'Everton Pires', valor_instalacao: 90, codigo: 'TEC04', ddd: '41' },
]

const PONTOS = [
  { nome: 'Oficina Londrina Centro', responsavel: 'Sandro Villela', cidade: 'Londrina', estado: 'PR', valor_por_instalacao: 75 },
  { nome: 'Oficina Curitiba Boqueirao', responsavel: 'Everton Pires', cidade: 'Curitiba', estado: 'PR', valor_por_instalacao: 95 },
  { nome: 'Parceiro movel — atendimento no cliente', responsavel: 'Marcelo Rocha', cidade: 'Maringa', estado: 'PR', valor_por_instalacao: 110 },
]

async function equipe() {
  const achar = async (tabela, nome) => {
    const r = await prisma[tabela].findFirst({ where: { tenant_id: T, nome }, select: { id: true } })
    return r ? Number(r.id) : null
  }

  const planos = []
  for (const p of PLANOS) {
    const r = await garantir(`plano ${p.nome}`, () => achar('plans', p.nome),
      () => post('/plans', { nome: p.nome, valor: p.valor, periodicidade: 'mensal', tempo_contrato: p.tempo_contrato }))
    planos.push(marcar(r))
  }

  const vendedores = []
  for (const [i, v] of VENDEDORES.entries()) {
    const r = await garantir(`vendedor ${v.nome}`, () => achar('sellers', v.nome),
      () => post('/sellers', {
        nome: v.nome, telefone: `${v.ddd}9${String(81000000 + i)}`, cidade: escolher(CIDADES, i).cidade,
        comissao: v.comissao, meta_mensal: v.meta_mensal,
      }))
    vendedores.push(marcar(r))
  }

  const instaladores = []
  for (const [i, x] of INSTALADORES.entries()) {
    const r = await garantir(`instalador ${x.nome}`, () => achar('installers', x.nome),
      () => post('/installers', {
        nome: x.nome, telefone: `${x.ddd}9${String(82000000 + i)}`, cidade: escolher(CIDADES, i).cidade,
        valor_instalacao: x.valor_instalacao, codigo: x.codigo,
      }))
    instaladores.push(marcar(r))
  }

  const pontos = []
  for (const [i, p] of PONTOS.entries()) {
    const r = await garantir(`ponto ${p.nome}`, () => achar('installation_points', p.nome),
      () => post('/installation-points', {
        nome: p.nome, responsavel: p.responsavel, endereco: `AV. DAS OFICINAS, ${200 + i * 30}`,
        cidade: p.cidade, estado: p.estado, telefone: `4433${String(220000 + i)}`,
        valor_por_instalacao: p.valor_por_instalacao,
      }))
    pontos.push(marcar(r))
  }

  // Os que ja existiam entram na roda: a OS e a placa novas devem se espalhar
  // tambem pelo vendedor e pelo tecnico que o seed anterior criou.
  const todosVendedores = (await prisma.sellers.findMany({ where: { tenant_id: T }, orderBy: { id: 'asc' }, select: { id: true } })).map((x) => Number(x.id))
  const todosInstaladores = (await prisma.installers.findMany({ where: { tenant_id: T }, orderBy: { id: 'asc' }, select: { id: true } })).map((x) => Number(x.id))
  const todosPontos = (await prisma.installation_points.findMany({ where: { tenant_id: T }, orderBy: { id: 'asc' }, select: { id: true } })).map((x) => Number(x.id))
  const todosPlanos = (await prisma.plans.findMany({ where: { tenant_id: T }, orderBy: { id: 'asc' }, select: { id: true } })).map((x) => Number(x.id))

  // ── "Vendedor" tem DOIS significados, e a rota diz qual ──
  //
  // `clients.vendedor_id` e `vehicles.vendedor_id` apontam para `users`
  // (`exigirUsuarioDoTenant` responde 404 "Usuario nao encontrado" quando
  // recebem um id de `sellers`); `service_orders.seller_id` aponta para
  // `sellers`. Mandar o id errado nao grava nada torto: a rota recusa, e foi
  // o que ela fez na primeira rodada desta leva. Memoria
  // `vendedor-tem-dois-significados`.
  const usuariosVendedores = (await prisma.users.findMany({
    where: { tenant_id: T, status: 'ativo', perfil: { in: ['vendedor', 'supervisor', 'admin'] } },
    orderBy: { id: 'asc' }, select: { id: true },
  })).map((u) => Number(u.id))

  console.log(`  ${todosPlanos.length} planos, ${todosVendedores.length} vendedores (sellers), ${usuariosVendedores.length} logins que vendem, ${todosInstaladores.length} instaladores, ${todosPontos.length} pontos`)
  return {
    planos: todosPlanos, vendedores: todosVendedores, usuariosVendedores,
    instaladores: todosInstaladores, pontos: todosPontos,
  }
}

// ─── Clientes ──────────────────────────────────────────────────────────

/**
 * Monta a ficha do cliente `i` — tudo deterministico, nada sorteado.
 *
 * O telefone e ficticio de proposito e nao e de ninguem: a empresa esta em
 * modo manual e sem integracao de WhatsApp, entao nada sai daqui — mas se um
 * dia sair, nao sai para o telefone de uma pessoa real.
 */
function fichaDoCliente(i) {
  const pj = i % 5 < 2
  const c = escolher(CIDADES, i)
  const nome = pj
    ? `${escolher(RAMOS, i)} ${escolher(MARCAS_FANTASIA, i * 3)} LTDA`
    : `${escolher(PRIMEIROS, i)} ${escolher(SOBRENOMES, i * 3)} ${escolher(SOBRENOMES, i * 7 + 1)}`
  const apelido = pj ? escolher(MARCAS_FANTASIA, i * 3) : null
  const slug = `cliente${String(i).padStart(3, '0')}`
  return {
    nome,
    nome_fantasia: apelido,
    cpf_cnpj: pj ? cnpjDe(2000 + i) : cpfDe(2000 + i),
    email: i % 7 === 3 ? null : `${slug}@exemplo.teste`,
    telefone: `${c.ddd}3${String(3000000 + i)}`,
    whatsapp: `${c.ddd}9${String(83000000 + i)}`,
    endereco: escolher(['RUA DAS PALMEIRAS', 'AV. BRASIL', 'RUA XV DE NOVEMBRO', 'AV. TANCREDO NEVES', 'ROD. BR-376, KM'], i),
    numero_endereco: String(100 + i * 7),
    bairro: escolher(['CENTRO', 'ZONA 7', 'JARDIM ALVORADA', 'DISTRITO INDUSTRIAL', 'VILA NOVA'], i),
    cidade: c.cidade,
    estado: c.uf,
    cep: `${String(80000 + i * 13).slice(0, 5)}-${String(100 + i).slice(0, 3)}`,
    forma_pagamento: escolher(['boleto', 'pix', 'cartao', 'boleto', 'pix', 'dinheiro', 'cortesia'], i),
    periodicidade: escolher(['mensal', 'mensal', 'mensal', 'trimestral', 'semestral', 'anual'], i),
    // `tipo_cadastro` fica no default `completo` DE PROPOSITO, por mais
    // tentador que seja marcar de ficticio o que e ficticio: sem filtro
    // explicito, a listagem de Clientes EXCLUI os `ficticio`
    // (clients.service.ts). Marcados assim, os 60 clientes desta leva seriam
    // gravados e a tela continuaria mostrando os 13 de antes — o seed
    // "funcionaria" e a vistoria olharia a mesma lista curta.
    quant_veiculos: 1 + (i % 4),
    cidadeInfo: c,
    pj,
  }
}

/** Status que nao e "ativo" so entra depois: a criacao nao aceita `status`. */
const STATUS_DO_CLIENTE = (i) => escolher(
  ['ativo', 'ativo', 'ativo', 'ativo', 'ativo', 'ativo', 'ativo', 'inadimplente', 'suspenso', 'inativo'], i,
)

async function clientes(equipe) {
  const existentes = await prisma.clients.count({ where: { tenant_id: T } })
  const faltam = Math.max(0, ALVO_CLIENTES - existentes)
  console.log(`  ${existentes} clientes hoje, alvo ${ALVO_CLIENTES} — faltam ${faltam}`)

  // O laco anda pelo INDICE e para quando criou os que faltavam, em vez de
  // dar `faltam` voltas: a ficha do indice `i` e sempre a mesma pessoa, entao
  // uma rodada anterior que ja criou os indices 0..6 faria as 7 primeiras
  // voltas baterem em cliente existente e a empresa pararia abaixo do alvo —
  // foi o que aconteceu na primeira rodada (alvo 60, parou em 53), e rodar de
  // novo nao consertava, porque o erro se repetia igual.
  let criados = 0
  for (let i = 0; criados < faltam && i < ALVO_CLIENTES * 4; i++) {
    const f = fichaDoCliente(i)
    const { cidadeInfo, pj, ...corpo } = f
    const r = await garantir(`cliente ${f.nome}`,
      async () => {
        const c = await prisma.clients.findFirst({ where: { tenant_id: T, cpf_cnpj: f.cpf_cnpj }, select: { id: true } })
        return c ? Number(c.id) : null
      },
      () => post('/clients', { ...corpo, vendedor_id: escolher(equipe.usuariosVendedores, i) }))
    const id = marcar(r)
    if (r.novo) criados++

    const status = STATUS_DO_CLIENTE(i)
    if (r.novo && status !== 'ativo') {
      const u = await put(`/clients/${id}`, { status }, TOKEN)
      if (u.status >= 300) throw new Error(`status do cliente ${id}: HTTP ${u.status} ${JSON.stringify(u.json).slice(0, 200)}`)
    }
  }

  const todos = await prisma.clients.findMany({
    where: { tenant_id: T }, orderBy: { id: 'asc' },
    select: { id: true, nome: true, cidade: true, estado: true, status: true, referral_code: true },
  })
  console.log(`  ${todos.length} clientes na empresa`)
  return todos.map((c) => ({ ...c, id: Number(c.id) }))
}

// ─── Frota: chip + rastreador + placa + MONTAGEM ───────────────────────
//
// A ordem e a da operacao de verdade (estoque -> placa -> montagem), e a
// montagem vai pela rota `/vehicle-assembly` porque e ela que grava
// `device_assignments` — o vinculo que a plataforma nunca soube e que o RASTOR
// e dono (ver o topo do CLAUDE.md).

async function frota(equipe, listaDeClientes) {
  const existentes = await prisma.vehicles.count({ where: { tenant_id: T } })
  const faltam = Math.max(0, ALVO_PLACAS - existentes)
  console.log(`  ${existentes} placas hoje, alvo ${ALVO_PLACAS} — faltam ${faltam}`)

  // Placa so em cliente que nao esta cancelado, e distribuida de forma
  // desigual de proposito: frota grande, frota pequena e cliente de uma placa
  // so, para a coluna "veiculos" da lista de clientes ter o que variar.
  const alvos = listaDeClientes.filter((c) => c.status !== 'inativo')
  const novos = []
  // Anda pelo indice e para no alvo — mesmo motivo do laco de clientes: a
  // placa do indice `i` e sempre a mesma, e contar voltas deixaria a empresa
  // parada abaixo do alvo depois da primeira rodada.
  for (let i = 0; novos.length < faltam && i < ALVO_PLACAS * 4; i++) {
    const cliente = alvos[(i * 7) % alvos.length]
    const ap = escolher(APARELHOS, i)
    const vei = escolher(FROTA, i)
    const placa = placaDe(i)
    const iccid = iccidDe(2000 + i)
    const imei = imeiDe(2000 + i)

    const chip = await garantir(`chip ${iccid}`,
      async () => {
        const c = await prisma.chips.findFirst({ where: { tenant_id: T, iccid }, select: { id: true } })
        return c ? Number(c.id) : null
      },
      () => post('/chips', {
        iccid, numero: `${escolher(CIDADES, i).ddd}9${String(84000000 + i)}`,
        operadora: escolher(OPERADORAS_CHIP, i), apn: escolher(['internet', 'zap.vivo.com.br', 'iot.claro.com.br', 'arqia.m2m'], i),
        valor: escolher([7.9, 14.5, 29.9], i), pacote_dados: escolher(['10MB', '50MB', '200MB'], i),
      }))

    const dev = await garantir(`rastreador ${imei}`,
      async () => {
        const d = await prisma.devices.findFirst({ where: { tenant_id: T, imei }, select: { id: true } })
        return d ? Number(d.id) : null
      },
      () => post('/devices', {
        imei, modelo: ap.modelo, fabricante: ap.fabricante, tecnologia: ap.tecnologia,
        lote: `LOTE-${2026}-${String(1 + (i % 6)).padStart(2, '0')}`,
        valor: escolher([120, 145, 180, 230], i),
        fornecedor: escolher(['SUPRITEC DISTRIBUIDORA LTDA', 'ELETRO PARTS COMERCIO'], i),
        data_compra: dia(-200 + (i % 150)),
      }))

    const ano = 2015 + (i % 11)
    const v = await garantir(`veiculo ${placa}`,
      async () => {
        const x = await prisma.vehicles.findFirst({ where: { tenant_id: T, placa }, select: { id: true } })
        return x ? Number(x.id) : null
      },
      () => post('/vehicles', {
        client_id: cliente.id, placa,
        marca: vei.marca, modelo: vei.modelo, tipo_veiculo: vei.tipo_veiculo,
        combustivel: vei.combustivel, cor: escolher(CORES, i),
        ano_fabricacao: String(ano), ano_modelo: String(ano + 1),
        municipio: cliente.cidade, uf: cliente.estado,
        chassi: `9BW${String(100000000 + i * 37)}`,
        renavam: String(10000000000 + i * 977),
        // O PRECO VEM ANTES DA OS: sem plano na placa, concluir a ordem nao
        // comissiona ninguem e a placa nao entra no MRR (memoria
        // `mrr-le-o-plano-da-placa`).
        plan_id: escolher(equipe.planos, i),
        vendedor_id: escolher(equipe.usuariosVendedores, i),
      }))
    const vid = marcar(v)
    marcar(chip); marcar(dev)
    if (v.novo) novos.push({ id: vid, placa, client_id: cliente.id, device_id: dev.id, chip_id: chip.id })

    // Uma em cada doze placas fica SEM montagem: e o estado real de quem
    // vendeu e ainda nao instalou, e e a placa que a OS de instalacao aberta
    // tem para apontar.
    if (i % 12 === 11) continue
    const jaMontado = await prisma.device_assignments.findFirst({
      where: { tenant_id: T, vehicle_id: BigInt(vid), status: 'ativo' }, select: { id: true },
    })
    if (jaMontado) { conta.jaExistiam++; continue }
    const m = await post('/vehicle-assembly', {
      device_id: dev.id, chip_id: chip.id, vehicle_id: vid, data_instalacao: dia(-(5 + (i % 400))),
    })
    if (m.status >= 300) throw new Error(`montagem ${placa}: HTTP ${m.status} ${JSON.stringify(m.json).slice(0, 220)}`)
    conta.criados++
  }

  const todos = await prisma.vehicles.findMany({
    where: { tenant_id: T }, orderBy: { id: 'asc' },
    select: { id: true, placa: true, client_id: true, status: true },
  })
  console.log(`  ${todos.length} placas na empresa (${novos.length} nesta leva)`)
  return { todos: todos.map((v) => ({ ...v, id: Number(v.id), client_id: v.client_id ? Number(v.client_id) : null })), novos }
}

/**
 * Estoque PARADO: rastreador e chip que nao estao em veiculo nenhum.
 *
 * Sem eles, as telas de Rastreadores e de Chips so mostram aparelho instalado,
 * e o filtro "em estoque" — que e o que a operacao mais usa, porque e assim
 * que se sabe o que ha para vender — devolve lista vazia o tempo todo.
 */
async function estoqueParado() {
  for (let i = 0; i < ESTOQUE_LIVRE; i++) {
    const ap = escolher(APARELHOS, i + 3)
    const imei = imeiDe(9000 + i)
    const iccid = iccidDe(9000 + i)
    marcar(await garantir(`rastreador de estoque ${imei}`,
      async () => {
        const d = await prisma.devices.findFirst({ where: { tenant_id: T, imei }, select: { id: true } })
        return d ? Number(d.id) : null
      },
      () => post('/devices', {
        imei, modelo: ap.modelo, fabricante: ap.fabricante, tecnologia: ap.tecnologia,
        lote: `LOTE-2026-${String(7 + (i % 3)).padStart(2, '0')}`, valor: escolher([120, 145, 180, 230], i),
        fornecedor: 'SUPRITEC DISTRIBUIDORA LTDA', data_compra: dia(-(10 + i)),
        observacoes: 'Em estoque, aguardando venda.',
      })))
    marcar(await garantir(`chip de estoque ${iccid}`,
      async () => {
        const c = await prisma.chips.findFirst({ where: { tenant_id: T, iccid }, select: { id: true } })
        return c ? Number(c.id) : null
      },
      () => post('/chips', {
        iccid, numero: `449${String(85000000 + i)}`, operadora: escolher(OPERADORAS_CHIP, i),
        apn: 'internet', valor: escolher([7.9, 14.5, 29.9], i), pacote_dados: escolher(['10MB', '50MB', '200MB'], i),
      })))
  }
  console.log(`  ${ESTOQUE_LIVRE} rastreadores e ${ESTOQUE_LIVRE} chips parados em estoque`)
}

// ─── Ordens de servico ─────────────────────────────────────────────────

const PROBLEMAS = {
  instalacao: [
    'Instalacao do rastreador no veiculo do cliente. Conferir IMEI e ICCID antes de fechar.',
    'Primeira instalacao do contrato. Cliente pede para ligar 30 minutos antes de chegar.',
    'Instalacao de frota: tres veiculos no mesmo patio, um por vez.',
  ],
  manutencao: [
    'Cliente relata que o rastreador parou de reportar posicao ha dois dias.',
    'Equipamento reportando ignicao ligada com o veiculo parado. Conferir o fio de pos-chave.',
    'Antena GPS deslocada depois de revisao na concessionaria.',
  ],
  vistoria: [
    'Vistoria anual do equipamento: conferir fixacao, antena e tensao de alimentacao.',
    'Vistoria pedida pela seguradora antes da renovacao da apolice.',
  ],
  retirada: [
    'Cliente encerrou o contrato. Retirar equipamento e devolver ao estoque.',
    'Veiculo vendido. Retirar o rastreador antes da entrega ao comprador.',
  ],
  suporte_tecnico: [
    'Cliente nao consegue entrar no aplicativo. Verificar usuario na plataforma.',
    'Duvida sobre o relatorio de rota do mes passado.',
  ],
  troca_equipamento: [
    'Equipamento 2G sera trocado por 4G: a operadora desligou a rede na regiao.',
    'Rastreador com defeito de fabrica dentro da garantia. Trocar e enviar o antigo ao fornecedor.',
  ],
  // `migracao` costuma nao ter visita: e apontar para a nossa plataforma o
  // aparelho que ja esta no carro. Comercialmente, porem, e o INICIO da nossa
  // prestacao, e por isso ativa igual a uma instalacao (ver o catalogo).
  migracao: [
    'Cliente vem de outra empresa de rastreamento. Apontar o aparelho existente para a nossa plataforma.',
    'Migracao de frota: cinco placas que ja tem equipamento proprio.',
  ],
}

/**
 * O que a OS precisa TER para poder ser concluida nesta empresa.
 *
 * ─── O defeito que isto corrige, medido em 02/10/2026 ─────────────────
 *
 * A primeira rodada desta leva concluiu ZERO ordens: as oito tentativas
 * levaram 422, e Comissoes ficou com a mesma linha de antes. A causa nao e
 * bug: a 66 tem em `tenant_parametros` (grupo `ordens_servico`)
 * `exigir_checklist`, `exigir_checklist_depois`, `minimo_fotos: 1` e
 * `permitir_finalizar_sem_itens: false`. A rota estava fazendo exatamente o
 * que o dono configurou, e quem estava errado era o seed, tentando fechar uma
 * ordem sem o servico ter sido feito.
 *
 * Preencher isto aqui nao e contornar a regra — e PERCORRE-LA: check-list de
 * chegada e de saida, material usado e foto sao o que o tecnico faz em campo,
 * e de quebra enchem tres telas que viviam vazias (`service_order_checklists`,
 * `service_order_items`, `service_order_photos`).
 *
 * Devolve `null` quando deu tudo certo, ou o motivo quando nao deu.
 */

/** PNG 1x1 valido. A extensao do arquivo sai do CONTEUDO (ver anexos.ts), entao tem de ser PNG de verdade. */
const PNG_MINIMO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

const MATERIAIS = [
  { descricao: 'Chicote de alimentacao 2 vias', valor: 18.5, quantidade: 1 },
  { descricao: 'Rele de bloqueio 12V 30A', valor: 24.9, quantidade: 1 },
  { descricao: 'Fita isolante autofusao', valor: 9.9, quantidade: 2 },
  { descricao: 'Fusivel 5A com porta-fusivel', valor: 6.5, quantidade: 2 },
  { descricao: 'Antena GPS externa', valor: 42, quantidade: 1 },
]

async function prepararConclusao(osId, i) {
  const modelo = await chamar('GET', `/service-orders/${osId}/checklist-modelo`)
  if (modelo.status >= 300) return `checklist-modelo HTTP ${modelo.status}`
  const forma = modelo.json?.data?.forma ?? 'carro'
  const itens = modelo.json?.data?.itens ?? []
  if (itens.length === 0) return 'modelo de checklist vazio'

  // Nem tudo "funciona": um item em cada dezessete entra como avaria, e um em
  // cada onze como "nao se aplica". Check-list todo verde nao mostra as cores
  // da tela, e e justamente a avaria PREEXISTENTE que defende o instalador.
  const respostas = itens.map((x, k) => ({
    chave: x.chave,
    status: k % 17 === 5 ? 0 : k % 11 === 7 ? 2 : 1,
    observacao: k % 17 === 5 ? 'Avaria ja existente na chegada, mostrada ao cliente.' : null,
  }))
  for (const momento of ['antes', 'depois']) {
    const r = await post(`/service-orders/${osId}/checklist`, { forma, momento, respostas })
    if (r.status >= 300) return `checklist ${momento} HTTP ${r.status} ${String(r.json?.message ?? '').slice(0, 80)}`
  }

  const mat = escolher(MATERIAIS, i)
  const it = await post(`/service-orders/${osId}/items`, mat)
  if (it.status >= 300) return `item HTTP ${it.status} ${String(it.json?.message ?? '').slice(0, 80)}`

  // A foto e MULTIPART (campo `file`), e nao JSON: a rota le `req.file`.
  const fd = new FormData()
  fd.append('file', new Blob([PNG_MINIMO], { type: 'image/png' }), 'instalacao.png')
  fd.append('descricao', 'Equipamento instalado e fixado.')
  fd.append('momento', 'depois')
  const foto = await fetch(`${BASE}/api/service-orders/${osId}/photos`, {
    method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: fd,
  })
  if (foto.status >= 300) return `foto HTTP ${foto.status} ${(await foto.text()).slice(0, 80)}`

  conta.criados += 3
  return null
}

/**
 * Ordens espalhadas no tempo e no status. A conclusao vai pela ROTA
 * `/finish`, e nao por `UPDATE`: e ela que grava `ativado_em`, lanca a
 * comissao do vendedor e da ao tecnico um servico no historico. Fechar por SQL
 * encheria a tela de Ordens e deixaria Comissoes e MRR zerados — tela cheia
 * com numero errado e pior que tela vazia.
 */
async function ordens(equipe, veiculos) {
  const comCliente = veiculos.todos.filter((v) => v.client_id)
  // A lista e PESADA para instalacao, e nao uma volta igual pelos seis tipos.
  // O motivo e a comissao: so instalacao, migracao e troca de equipamento
  // ATIVAM a placa (`tipo-de-servico.catalogo.ts`), e e a ativacao que lanca
  // a comissao do vendedor. Com os seis tipos em partes iguais, a rodada de
  // 02/10/2026 concluiu 20 ordens e gerou DUAS comissoes — a tela de
  // Comissoes continuava provando nada.
  const TIPOS = [
    'instalacao', 'instalacao', 'manutencao', 'instalacao', 'vistoria',
    'instalacao', 'troca_equipamento', 'manutencao', 'instalacao', 'retirada',
    'instalacao', 'suporte_tecnico', 'migracao', 'instalacao', 'manutencao',
  ]
  const ALVO = Math.min(95, comCliente.length)

  const jaTem = await prisma.service_orders.count({ where: { tenant_id: T } })
  const faltam = Math.max(0, ALVO - jaTem)
  console.log(`  ${jaTem} ordens hoje, alvo ${ALVO} — faltam ${faltam}`)

  const criadas = []
  for (let i = 0; criadas.length < faltam && i < ALVO * 6; i++) {
    const v = comCliente[(i * 5 + 3) % comCliente.length]
    const tipo = escolher(TIPOS, i)
    const quando = entre(i, 0, 100) - 70   // de 70 dias atras a 30 dias a frente
    const r = await garantir(`OS ${tipo} ${v.placa}`,
      async () => {
        const o = await prisma.service_orders.findFirst({
          where: { tenant_id: T, vehicle_id: BigInt(v.id), tipo_servico: tipo }, select: { id: true },
        })
        return o ? Number(o.id) : null
      },
      () => post('/service-orders', {
        tipo_servico: tipo, client_id: v.client_id, vehicle_id: v.id,
        installer_id: escolher(equipe.instaladores, i),
        installation_point_id: escolher(equipe.pontos, i),
        seller_id: escolher(equipe.vendedores, i),
        endereco: `${escolher(['RUA DAS PALMEIRAS', 'AV. BRASIL', 'ROD. BR-376, KM'], i)}, ${100 + i * 3}`,
        valor: escolher([90, 110, 150, 180, 0], i),
        data_agendada: instante(quando, 8 + (i % 9)).toISOString(),
        descricao_problema: escolher(PROBLEMAS[tipo], i),
      }))
    if (!r.novo) { continue }
    conta.criados++
    criadas.push({ id: r.id, tipo, quando, veiculo: v, i })
  }

  // Status das NOVAS: um terco segue aberta, um terco vai para agendada ou
  // em andamento. A conclusao nao acontece aqui — ver `concluirAtrasadas`.
  for (const o of criadas) {
    if (o.i % 3 !== 1) continue
    await put(`/service-orders/${o.id}`, { status: o.i % 2 === 0 ? 'agendada' : 'em_andamento' }, TOKEN)
  }
  console.log(`  ${criadas.length} ordens criadas`)
}

/**
 * Conclui ordens ATRASADAS ate a empresa ter `alvo` ordens concluidas.
 *
 * ─── Por que separado da criacao ──────────────────────────────────────
 *
 * A primeira versao so tentava concluir o que ela mesma tinha acabado de
 * criar. Na segunda rodada ela criou uma ordem, concluiu uma, e a empresa
 * ficou com 55 ordens e UMA concluida — as 36 abertas da rodada anterior
 * nunca mais seriam olhadas, porque "ja existiam". Comissoes, MRR e o
 * relatorio de produtividade do tecnico continuavam com a linha unica de
 * setembro.
 *
 * Perguntando "quantas concluidas a empresa TEM?" em vez de "quantas eu criei
 * agora?", a leva converge: rodar de novo termina o que ficou pela metade.
 *
 * So ordem com data no PASSADO e concluida — fechar hoje uma visita marcada
 * para semana que vem seria dado impossivel, e dado impossivel na vistoria
 * manda procurar defeito onde nao ha.
 */
async function concluirAtrasadas(alvo = 48) {
  const ja = await prisma.service_orders.count({ where: { tenant_id: T, status: 'concluida' } })
  const faltam = Math.max(0, alvo - ja)
  if (faltam === 0) { console.log(`  ${ja} ordens ja concluidas — nada a fazer`); return }

  const abertas = await prisma.service_orders.findMany({
    where: {
      tenant_id: T,
      status: { in: ['aberta', 'agendada', 'em_andamento'] },
      data_agendada: { lt: new Date() },
    },
    orderBy: { data_agendada: 'asc' }, take: faltam * 3,
    select: { id: true, tipo_servico: true, vehicle_id: true, data_agendada: true },
  })

  let feitas = 0
  for (const [i, o] of abertas.entries()) {
    if (feitas >= faltam) break
    const id = Number(o.id)
    const falta = await prepararConclusao(id, i)
    if (falta) { console.log(`    OS ${id} (${o.tipo_servico}) sem como concluir: ${falta}`); continue }

    const f = await post(`/service-orders/${id}/finish`, {
      observacoes: escolher([
        'Servico concluido e equipamento transmitindo. Cliente acompanhou o teste.',
        'Concluido. Testada a ignicao e o corte, tudo respondendo.',
        'Concluido com troca de chicote. Sem pendencia.',
        'Concluido. Antena reposicionada atras do painel para melhorar o sinal.',
      ], i),
      assinatura_nome: 'RESPONSAVEL NO LOCAL',
    }, TOKEN)
    if (f.status >= 300) {
      // Nem toda ordem fecha: a de instalacao exige o conjunto MONTADO, e uma
      // em cada doze placas desta leva nasceu sem montagem de proposito. Isso
      // nao e falha da leva — e a regra do catalogo agindo, e e bom que ela
      // apareca aqui em vez de ser contornada.
      console.log(`    OS ${id} (${o.tipo_servico}) nao concluiu: HTTP ${f.status} ${String(f.json?.message ?? '').slice(0, 120)}`)
      continue
    }
    feitas++

    // ── E SO AGORA o passado ──
    //
    // A rota grava sempre "agora", e esta certo: nao existe (nem deve existir)
    // rota que conclua uma ordem no mes passado. Recuar aqui, DEPOIS de o
    // sistema ter feito o que faz, e o que da ao Dashboard, ao Reajuste anual
    // e ao relatorio de produtividade uma linha do tempo em vez de um pico no
    // dia em que o seed rodou.
    const quando = o.data_agendada ?? instante(-20, 15)
    const receber = new Date(quando)
    receber.setUTCDate(receber.getUTCDate() + 30)
    await prisma.service_orders.updateMany({
      where: { id: o.id, tenant_id: T },
      data: { data_conclusao: quando, created_at: quando, updated_at: quando },
    })
    if (o.vehicle_id) {
      await prisma.device_assignments.updateMany({
        where: { tenant_id: T, vehicle_id: o.vehicle_id, status: 'ativo' },
        data: { ativado_em: quando },
      })
      await prisma.seller_commissions.updateMany({
        where: { tenant_id: T, vehicle_id: o.vehicle_id },
        data: { created_at: quando, data_receber: receber },
      })
    }
  }
  console.log(`  ${feitas} ordens concluidas agora (ativacao da placa + comissao do vendedor), ${ja + feitas} no total`)
}

// ─── Financeiro ────────────────────────────────────────────────────────

/**
 * Faturas em TRES estados, que e o que a tela precisa para ter o que mostrar:
 * paga (vira receita no Fluxo de Caixa), em aberto a vencer, e VENCIDA (a
 * inadimplencia do Dashboard). A vencida so e segura porque a regua esta
 * desligada — ver `conferirRegua`.
 *
 * A idempotencia pergunta "quantas faturas este cliente ja tem?", e nao se
 * existe a fatura de hoje: o vencimento sai de `dia(+n)` e muda todo dia, e
 * procurar por ele faria uma leva nova por rodada (o defeito de 28/09).
 */
async function financeiro(listaDeClientes) {
  const ativos = listaDeClientes.filter((c) => c.status === 'ativo' || c.status === 'inadimplente')
  const criadasParaBaixar = []
  let abertas = 0, vencidas = 0

  for (const [i, c] of ativos.entries()) {
    const quantas = 1 + (i % 3)
    const ja = await prisma.invoices.count({ where: { tenant_id: T, client_id: BigInt(c.id) } })
    if (ja >= quantas) { conta.jaExistiam++; continue }

    for (let k = ja; k < quantas; k++) {
      // k=0 e o mes passado (paga), k=1 o mes corrente, k=2 o atraso.
      const venc = k === 0 ? -28 - (i % 5) : k === 1 ? 5 + (i % 20) : -(3 + (i % 25))
      const valor = escolher([59.9, 79.9, 119.9, 49.9, 39.9, 44.9, 159.8, 239.7], i + k)
      const r = await post('/invoices', { client_id: c.id, valor, vencimento: dia(venc), recorrente: k === 1 })
      if (r.status >= 300) throw new Error(`fatura de ${c.nome}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
      conta.criados++
      const id = Number(r.json?.data?.id ?? r.json?.id)
      if (k === 0) criadasParaBaixar.push({ id, quando: venc + 2 })
      else if (venc < 0) vencidas++
      else abertas++
    }
  }

  // Baixa manual. `POST /invoices/:id/pay` e so do admin de proposito (ver o
  // comentario da rota): declarar fatura paga sem o gateway confirmar e ato de
  // admin, e o token daqui e de admin — a porta e a mesma da tela.
  for (const f of criadasParaBaixar) {
    const b = await post(`/invoices/${f.id}/pay`, {})
    if (b.status >= 300) throw new Error(`baixar fatura ${f.id}: HTTP ${b.status} ${JSON.stringify(b.json).slice(0, 200)}`)
    // A baixa carimba "agora". Sem recuar, o Fluxo de Caixa mostraria toda a
    // receita do semestre caindo no dia em que o seed rodou, e o grafico de
    // meses — que e o que se quer olhar — seria uma barra so.
    const quando = instante(f.quando, 11)
    await prisma.payments.updateMany({
      where: { tenant_id: T, invoice_id: BigInt(f.id) },
      data: { data_pagamento: quando, created_at: quando },
    })
    await prisma.invoices.updateMany({
      where: { id: BigInt(f.id), tenant_id: T }, data: { data_pagamento: quando },
    })
  }
  console.log(`  faturas: ${criadasParaBaixar.length} pagas, ${abertas} a vencer, ${vencidas} vencidas`)
}

const DESPESAS = [
  { descricao: 'Compra de 20 rastreadores 4G', categoria: 'equipamento', valor: 3600, fornecedor: 'SUPRITEC DISTRIBUIDORA LTDA' },
  { descricao: 'Compra de 50 chips M2M', categoria: 'equipamento', valor: 725, fornecedor: 'CONECTA CHIPS M2M LTDA' },
  { descricao: 'Mensalidade da plataforma de rastreamento', categoria: 'plataforma', valor: 420, fornecedor: 'TrackMax' },
  { descricao: 'Pacote de dados M2M do mes', categoria: 'plataforma', valor: 580, fornecedor: 'CONECTA CHIPS M2M LTDA' },
  { descricao: 'Comissao dos vendedores', categoria: 'comissao', valor: 1240, fornecedor: 'Equipe comercial' },
  { descricao: 'Instalacoes do mes — tecnicos', categoria: 'instalacao', valor: 1680, fornecedor: 'Equipe tecnica' },
  { descricao: 'Anuncio no Google Ads', categoria: 'marketing', valor: 900, fornecedor: 'Google Brasil' },
  { descricao: 'Material de instalacao (chicote, fusivel, rele)', categoria: 'equipamento', valor: 310, fornecedor: 'ELETRO PARTS COMERCIO' },
  { descricao: 'Aluguel da sala comercial', categoria: 'operacional', valor: 2200, fornecedor: 'IMOBILIARIA CENTRAL' },
  { descricao: 'Energia eletrica e internet', categoria: 'operacional', valor: 480, fornecedor: 'COPEL / VIVO FIBRA' },
  { descricao: 'Contabilidade', categoria: 'operacional', valor: 890, fornecedor: 'ESCRITORIO CONTABIL SIGMA' },
  { descricao: 'Combustivel da equipe de campo', categoria: 'operacional', valor: 1150, fornecedor: 'POSTO BANDEIRANTES' },
]

/**
 * Despesa de SEIS meses, e nao so do mes corrente: a tela de Contas a Pagar
 * tem filtro por periodo, e filtro cujo resultado nunca muda nao foi testado.
 * A do mes corrente existe porque o Fluxo de Caixa abre nele (memoria
 * `empresa-66-e-a-base-de-vistoria`).
 */
async function contasAPagar() {
  let criadas = 0, pagas = 0
  for (let mes = 0; mes < 6; mes++) {
    for (const [i, d] of DESPESAS.entries()) {
      if ((i + mes) % 2 === 1 && mes > 0) continue   // nem toda despesa e todo mes
      const quando = -(mes * 30) - (i % 20)
      const descricao = `${d.descricao} — ${dia(quando).slice(0, 7)}`
      const ja = await prisma.expenses.count({ where: { tenant_id: T, descricao } })
      if (ja > 0) { conta.jaExistiam++; continue }
      const r = await post('/expenses', {
        descricao, categoria: d.categoria,
        valor: d.valor + (i * 7) - (mes * 13),
        data: dia(quando), fornecedor: d.fornecedor,
      })
      if (r.status >= 300) throw new Error(`despesa ${descricao}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
      conta.criados++; criadas++
      const id = Number(r.json?.data?.id ?? r.json?.id)
      // Despesa PENDENTE nao entra no fluxo de caixa; a pendente do mes
      // corrente e justamente o que Contas a Pagar precisa mostrar em aberto.
      if (mes === 0 && i % 3 === 0) continue
      const pg = await post(`/expenses/${id}/pay`, {})
      if (pg.status >= 300) throw new Error(`baixar despesa ${id}: HTTP ${pg.status} ${JSON.stringify(pg.json).slice(0, 200)}`)
      pagas++
      // `expenses` NAO tem `data_pagamento` — a data do caixa e a propria
      // coluna `data`, que ja nasceu no passado logo acima. Nao ha o que
      // recuar aqui (a fatura tem, e por isso o recuo existe la).
    }
  }
  console.log(`  despesas: ${criadas} criadas (${pagas} pagas), espalhadas por 6 meses`)
}

// ─── Funil de vendas ───────────────────────────────────────────────────
//
// Seis estagios, nove origens e valor estimado variado: o funil e um GRAFICO,
// e grafico com quatro pontos nao mostra se a coluna vazia desenha, se o
// estagio maior estoura a altura, nem se a taxa de conversao bate.
//
// `vendedor_id` do lead aponta para `users`, e nao para `sellers` — os dois se
// chamam "vendedor" e sao tabelas diferentes (memoria
// `vendedor-tem-dois-significados`).

const OBS_LEAD = [
  'Pediu orcamento pelo site e nao respondeu mais.',
  'Frota de caminhonetes, indicado por cliente atual.',
  'Proposta enviada, aguardando retorno do socio.',
  'Negociando desconto por volume. Quer fechar com 20% a menos.',
  'Quer saber se tem aplicativo no celular e se bloqueia o carro.',
  'Comparando com concorrente que ja atende a matriz dele.',
  'Pediu para retornar depois do fechamento do mes.',
  'So aceita boleto; nao usa cartao de credito.',
]

async function funil(usuarios) {
  const ESTAGIOS = ['novo', 'novo', 'qualificado', 'qualificado', 'proposta', 'negociacao', 'ganho', 'perdido']
  const ORIGENS = ['site', 'whatsapp', 'indicacao', 'instagram', 'google_ads', 'facebook_ads', 'telefone', 'outdoor', 'outros']
  const PERDAS = ['preco', 'sem_interesse', 'concorrente', 'sem_contato', 'plano_nao_serve', 'outros']
  const ALVO = 50

  const ja = await prisma.client_leads.count({ where: { tenant_id: T } })
  const criar = Math.max(0, ALVO - ja)
  console.log(`  ${ja} leads hoje, alvo ${ALVO} — criando ${criar}`)

  for (let i = 0; i < criar; i++) {
    const c = escolher(CIDADES, i * 3)
    const pj = i % 3 === 0
    const nome = pj
      ? `${escolher(RAMOS, i + 2)} ${escolher(MARCAS_FANTASIA, i * 5 + 1)} LTDA`
      : `${escolher(PRIMEIROS, i * 2 + 1)} ${escolher(SOBRENOMES, i * 5)}`
    const estagio = escolher(ESTAGIOS, i)
    const qtd = pj ? entre(i, 3, 30) : 1 + (i % 2)
    // `ganho` e `perdido` NAO entram na criacao, e `motivo_perda` nem existe
    // no schema do POST (seria descartado em silencio pelo zod). Os dois sao
    // TRANSICAO: a rota `/transition` e que grava `status=convertido` ou
    // `descartado`, o motivo da perda e os campos da conversao. Nascer
    // "ganho" pela porta errada daria um funil com coluna cheia e uma taxa de
    // conversao que nao fecha com ela.
    const nasceEm = estagio === 'ganho' || estagio === 'perdido' ? 'negociacao' : estagio
    const corpo = {
      nome, estagio: nasceEm, origem: escolher(ORIGENS, i),
      telefone: `${c.ddd}3${String(4000000 + i)}`,
      whatsapp: `${c.ddd}9${String(86000000 + i)}`,
      email: i % 4 === 2 ? null : `lead${String(i).padStart(3, '0')}@exemplo.teste`,
      cidade: c.cidade, estado: c.uf,
      veiculo_marca: escolher(FROTA, i).marca,
      veiculo_modelo: escolher(FROTA, i).modelo,
      veiculo_quantidade: qtd,
      valor_estimado: Number((qtd * escolher([59.9, 79.9, 119.9, 49.9], i)).toFixed(2)),
      vendedor_id: escolher(usuarios, i),
      observacao: escolher(OBS_LEAD, i),
      proxima_acao: dia(entre(i, 0, 21) - 7),
    }
    const r = await garantir(`lead ${nome}`,
      async () => {
        const l = await prisma.client_leads.findFirst({ where: { tenant_id: T, nome }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/leads', corpo))
    marcar(r)
    if (!r.novo || nasceEm === estagio) continue

    const tr = await post(`/leads/${r.id}/transition`, {
      estagio,
      ...(estagio === 'perdido'
        ? { motivo_perda: escolher(PERDAS, i), motivo_detalhe: 'Registrado no fechamento semanal do funil.' }
        : {}),
    })
    if (tr.status >= 300) throw new Error(`transicao do lead ${nome}: HTTP ${tr.status} ${JSON.stringify(tr.json).slice(0, 200)}`)
  }

  // Espalha a data de criacao: a conversao do funil e medida por mes, e lead
  // que nasceu todo no mesmo minuto deixa o relatorio com uma coluna so.
  const semPassado = await prisma.client_leads.findMany({
    where: { tenant_id: T }, orderBy: { id: 'asc' }, select: { id: true },
  })
  for (const [i, l] of semPassado.entries()) {
    const q = instante(-(entre(i, 0, 150)), 9 + (i % 8))
    await prisma.client_leads.updateMany({ where: { id: l.id, tenant_id: T }, data: { created_at: q } })
  }
  console.log(`  ${semPassado.length} leads no funil, criados ao longo de 5 meses`)
}

// ─── Suporte, comunicacao e historico do cliente ───────────────────────

const TICKETS = [
  { assunto: 'Aplicativo nao mostra a posicao do caminhao', prioridade: 'alta', descricao: 'Cliente informa que a placa parou de atualizar no app desde ontem a noite.' },
  { assunto: 'Trocar o e-mail do boleto', prioridade: 'baixa', descricao: 'Cliente pede para enviar a fatura em outro e-mail a partir do proximo mes.' },
  { assunto: 'Veiculo aparece em local errado no mapa', prioridade: 'alta', descricao: 'A posicao mostra o veiculo a 3 km do patio onde ele esta parado.' },
  { assunto: 'Pedido de segunda via da fatura vencida', prioridade: 'media', descricao: 'Cliente perdeu o boleto e quer o link de pagamento atualizado.' },
  { assunto: 'Bloqueio nao funcionou no teste', prioridade: 'urgente', descricao: 'No teste de corte o veiculo continuou funcionando. Agendar visita.' },
  { assunto: 'Incluir um motorista no acesso do app', prioridade: 'baixa', descricao: 'Cliente quer um segundo login para o filho acompanhar a moto.' },
  { assunto: 'Relatorio de rota do mes nao abriu', prioridade: 'media', descricao: 'Ao exportar o relatorio o arquivo veio vazio.' },
  { assunto: 'Rastreador apitando ao ligar o carro', prioridade: 'media', descricao: 'Cliente relata bip continuo nos primeiros segundos apos a partida.' },
  { assunto: 'Cancelamento de uma das placas', prioridade: 'media', descricao: 'Vendeu um dos veiculos e quer tirar a placa do contrato.' },
  { assunto: 'Nota fiscal do mes passado', prioridade: 'baixa', descricao: 'Contabilidade do cliente pede a NFS-e de setembro.' },
  { assunto: 'Equipamento sem comunicacao ha uma semana', prioridade: 'urgente', descricao: 'Sem posicao desde o dia 24. Suspeita de chip bloqueado por falta de pagamento do pacote.' },
  { assunto: 'Mudanca de titularidade do contrato', prioridade: 'media', descricao: 'A empresa foi vendida e o CNPJ do contrato precisa mudar.' },
]

async function suporte(listaDeClientes) {
  const alvos = listaDeClientes.filter((c) => c.status !== 'inativo')
  let criados = 0
  for (const [i, tk] of TICKETS.entries()) {
    const c = alvos[(i * 11) % alvos.length]
    // O assunto NAO leva o nome do cliente: ele e a chave de idempotencia, e
    // o cliente sorteado muda assim que a lista cresce — na rodada de
    // 02/10/2026 isso criou dez tickets novos so porque a empresa tinha mais
    // clientes que na anterior. Chave de idempotencia nao pode depender de
    // dado que a propria leva faz crescer.
    const assunto = tk.assunto
    const r = await garantir(`ticket ${assunto}`,
      async () => {
        const x = await prisma.support_tickets.findFirst({ where: { tenant_id: T, assunto }, select: { id: true } })
        return x ? Number(x.id) : null
      },
      () => post('/support-tickets', {
        client_id: c.id, assunto, descricao: tk.descricao, prioridade: tk.prioridade,
      }))
    if (!r.novo) continue
    conta.criados++; criados++
    // Um terco resolvido e um terco em andamento: a tela separa por status, e
    // com tudo "aberto" as outras faixas nunca aparecem.
    const q = instante(-(entre(i, 1, 60)), 10 + (i % 7))
    const status = escolher(['aberto', 'em_andamento', 'resolvido'], i)
    await prisma.support_tickets.updateMany({
      where: { id: BigInt(r.id), tenant_id: T }, data: { status, created_at: q, updated_at: q },
    })
  }
  console.log(`  ${criados} tickets de suporte (abertos, em andamento e resolvidos)`)
}

const AVISOS = [
  { tipo: 'sistema', assunto: 'Fatura gerada', mensagem: 'A fatura do mes foi gerada e enviada ao cliente.' },
  { tipo: 'whatsapp', assunto: 'Lembrete de vencimento', mensagem: 'Mensagem de lembrete de vencimento enfileirada para envio.' },
  { tipo: 'email', assunto: 'Contrato enviado para assinatura', mensagem: 'O link de assinatura do contrato foi enviado por e-mail.' },
  { tipo: 'sistema', assunto: 'Ordem de servico concluida', mensagem: 'O tecnico concluiu a ordem e o equipamento esta transmitindo.' },
  { tipo: 'sms', assunto: 'Aviso de instalacao', mensagem: 'SMS de confirmacao de agendamento enfileirado.' },
  { tipo: 'sistema', assunto: 'Equipamento sem comunicacao', mensagem: 'Uma placa esta sem reportar posicao ha mais de 24 horas.' },
  { tipo: 'whatsapp', assunto: 'Pesquisa de satisfacao', mensagem: 'Link do NPS enviado ao cliente apos a instalacao.' },
  { tipo: 'sistema', assunto: 'Chip proximo do limite de dados', mensagem: 'Um chip passou de 80% da franquia do pacote.' },
]

async function comunicacao(listaDeClientes) {
  const ja = await prisma.notifications.count({ where: { tenant_id: T } })
  const ALVO = 30
  const criar = Math.max(0, ALVO - ja)
  for (let i = 0; i < criar; i++) {
    const a = escolher(AVISOS, i)
    const c = escolher(listaDeClientes, i * 3)
    const r = await post('/notifications', {
      client_id: c.id, tipo: a.tipo,
      assunto: `${a.assunto} — ${c.nome.slice(0, 40)}`,
      mensagem: a.mensagem,
      destinatario: a.tipo === 'email' ? `cliente${i}@exemplo.teste` : `44999${String(800000 + i)}`,
    })
    if (r.status >= 300) throw new Error(`notificacao ${i}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
    conta.criados++
    const id = Number(r.json?.data?.id ?? r.json?.id)
    const q = instante(-(entre(i, 0, 45)), 8 + (i % 10))
    await prisma.notifications.updateMany({
      where: { id: BigInt(id), tenant_id: T },
      data: { status: escolher(['enviado', 'enviado', 'pendente', 'erro'], i), created_at: q, updated_at: q },
    })
  }
  console.log(`  ${criar} notificacoes (enviadas, pendentes e com erro)`)
}

const NOTAS = [
  'Cliente pediu para agendar instalacao sempre depois das 14h: a frota fica na rua de manha.',
  'Contato preferencial e WhatsApp. Nao atende ligacao de numero desconhecido.',
  'Negociado desconto de 10% na segunda placa, valido enquanto as duas estiverem ativas.',
  'Cliente mudou o endereco de cobranca; o antigo ainda consta na nota fiscal antiga.',
  'Reclamou do tempo de atendimento na ultima visita. Tratar com prioridade.',
  'Indicou dois conhecidos no mes passado; conferir se a recompensa foi aplicada.',
  'Pediu relatorio mensal de rota por e-mail, todo dia 5.',
  'Paga sempre com alguns dias de atraso, mas paga. Nao acionar cobranca antes de D+10.',
  'Tem um veiculo que fica em area de sombra de sinal; posicao atrasa, e normal.',
  'Prefere receber a fatura no e-mail do contador, nao no dele.',
]

async function historicoDoCliente(listaDeClientes) {
  let criadas = 0
  for (const [i, c] of listaDeClientes.entries()) {
    // Metade dos clientes com historico, metade sem: ficha em branco e o
    // estado real de quem acabou de entrar, e e ela que mostra se a aba sabe
    // dizer "nenhuma anotacao" em vez de abrir quebrada.
    if (i % 2 === 1) continue
    const quantas = 1 + (i % 3)
    const ja = await prisma.client_notes.count({ where: { tenant_id: T, client_id: BigInt(c.id) } })
    if (ja >= quantas) { conta.jaExistiam++; continue }
    for (let k = ja; k < quantas; k++) {
      const r = await post(`/clients/${c.id}/notes`, { nota: escolher(NOTAS, i + k * 3) })
      if (r.status >= 300) throw new Error(`nota no cliente ${c.id}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
      conta.criados++; criadas++
    }
  }
  console.log(`  ${criadas} notas no historico dos clientes`)
}

/**
 * Contratos gerados do modelo. O preco sai do plano da placa, entao cliente
 * sem placa geraria contrato de R$ 0,00 — pior que nenhum contrato, porque
 * parece dado bom.
 */
async function contratos() {
  const modelo = await prisma.contract_templates.findFirst({
    where: { tenant_id: T }, orderBy: { id: 'asc' }, select: { id: true, nome: true },
  })
  if (!modelo) { console.log('  sem modelo de contrato — Contratos fica como esta'); return }

  const comPlaca = await prisma.vehicles.findMany({
    where: { tenant_id: T, status: 'ativo', client_id: { not: null } },
    orderBy: { id: 'asc' }, select: { client_id: true },
  })
  const clientes = [...new Set(comPlaca.map((v) => Number(v.client_id)))].slice(0, 18)
  let criados = 0
  for (const clientId of clientes) {
    const ja = await prisma.contracts.count({ where: { tenant_id: T, client_id: BigInt(clientId) } })
    if (ja > 0) { conta.jaExistiam++; continue }
    const r = await post(`/contracts/${modelo.id}/generate`, { client_id: clientId })
    if (r.status >= 300) {
      console.log(`    contrato do cliente ${clientId} recusado: HTTP ${r.status} ${String(r.json?.message ?? '').slice(0, 120)}`)
      continue
    }
    conta.criados++; criados++
  }
  console.log(`  ${criados} contratos gerados do modelo "${modelo.nome}"`)
}

/**
 * Indicacoes pela porta PUBLICA (`POST /portal/indique/:code`) — a mesma que o
 * cliente final usa. Por SQL isto encheria `referrals` sem passar pelo fluxo,
 * e o que se quer provar aqui e o fluxo.
 */
async function indicacoes() {
  const comCodigo = await prisma.clients.findMany({
    where: { tenant_id: T, referral_code: { not: null }, status: 'ativo' },
    orderBy: { id: 'asc' }, take: 8, select: { id: true, referral_code: true },
  })
  if (comCodigo.length === 0) { console.log('  nenhum cliente com referral_code — Indicacoes fica como esta'); return }

  let criadas = 0
  for (let i = 0; i < 12; i++) {
    const c = escolher(CIDADES, i * 2)
    const nome = `${escolher(PRIMEIROS, i * 4 + 2)} ${escolher(SOBRENOMES, i * 9 + 3)} (INDICADO)`
    // `referrals` nao guarda o nome do indicado — ele vive no LEAD que a rota
    // publica cria. Perguntar a `referrals` por um campo que ela nao tem
    // criaria indicacao repetida a cada rodada.
    const ja = await prisma.client_leads.count({ where: { tenant_id: T, nome } })
    if (ja > 0) { conta.jaExistiam++; continue }
    const indicador = comCodigo[i % comCodigo.length]
    const r = await post(`/portal/indique/${indicador.referral_code}`, {
      nome, telefone: `${c.ddd}9${String(87000000 + i)}`,
      email: `indicado${i}@exemplo.teste`, cidade: c.cidade,
      veiculo_modelo: `${escolher(FROTA, i).marca} ${escolher(FROTA, i).modelo}`,
      observacao: escolher([
        'Tem dois utilitarios, quer os dois.',
        'Pediu proposta por e-mail.',
        'Quer saber se tem app no celular.',
        'Frota pequena, comeca com uma placa para testar.',
      ], i),
    }, null)
    if (r.status >= 300) throw new Error(`indicacao ${nome}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 220)}`)
    conta.criados++; criadas++
  }
  console.log(`  ${criadas} indicacoes pela porta publica`)
}

// ─── Rastreamento (por SQL: a 66 e manual) ─────────────────────────────
//
// Posicao, historico de rota, evento e resposta de NPS nao tem rota de
// escrita: quem as cria e o `sync-posicoes` e o link publico do NPS. A 66 nao
// tem plataforma, entao sem esta leva o Mapa, Posicoes, Historico, Eventos e
// NPS ficariam vazios para sempre.
//
// As datas sao `(now() AT TIME ZONE 'UTC')`, e NAO `now()`: a coluna e
// `timestamp` sem fuso e o sistema grava UTC nela, mas a sessao do PostgreSQL
// esta em America/Sao_Paulo. `now()` cru gravaria hora local, e a posicao
// nasceria com 3 h de idade — o painel vermelho "as posicoes abaixo nao sao as
// atuais" apareceria em cima de dado inserido naquele segundo (memoria
// `tres-relogios-vps-app-banco`).

const RUAS = [
  'Av. Brasil', 'Av. Colombo', 'Rod. BR-376, km', 'R. XV de Novembro', 'Av. Tancredo Neves',
  'Av. Mandacaru', 'Contorno Norte', 'Av. Paraná', 'R. Joubert de Carvalho', 'Rod. PR-317, km',
]

async function posicoes(veiculos) {
  const placas = veiculos.todos
  if (placas.length === 0) { console.log('  empresa sem placa — Mapa fica vazio'); return }

  // Idempotente: a leva anterior sai antes de a nova entrar, para "rodar de
  // novo" refrescar o horario em vez de empilhar.
  await prisma.last_positions.deleteMany({ where: { tenant_id: T } })

  let ligadas = 0
  for (const [i, v] of placas.entries()) {
    const c = escolher(CIDADES, i)
    // Espalha dentro da cidade: pino em cima de pino nao mostra agrupamento.
    const lat = Number((c.lat + ((entre(i, 0, 160) - 80) / 1000)).toFixed(6))
    const lng = Number((c.lng + ((entre(i * 3, 0, 160) - 80) / 1000)).toFixed(6))
    const movendo = i % 3 !== 2
    const vel = movendo ? entre(i, 8, 95) : 0
    if (movendo) ligadas++
    // Idade variada, e algumas BEM velhas: e assim que se ve se a tela marca
    // "sem comunicacao" e se a ordenacao por ultima posicao funciona.
    const min = escolher([1, 2, 3, 5, 8, 13, 21, 40, 75, 140, 400, 1500], i)
    await prisma.$executeRaw`
      INSERT INTO last_positions
        (tenant_id, vehicle_id, latitude, longitude, velocidade, ignicao, curso, altitude, endereco, data_hora, created_at, updated_at)
      VALUES (${T}, ${BigInt(v.id)}, ${lat}, ${lng}, ${vel}, ${movendo ? 1 : 0}, ${entre(i, 0, 359)},
              ${entre(i, 450, 950)},
              ${`${escolher(RUAS, i)} ${entre(i, 100, 4800)} - ${c.cidade}/${c.uf}`},
              (now() AT TIME ZONE 'UTC') - (${min} * interval '1 minute'),
              (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))`
    conta.criados++
  }
  console.log(`  ${placas.length} posicoes no mapa (${ligadas} de ignicao ligada), em ${CIDADES.length} cidades`)
}

/**
 * Historico de rota. Estava ZERADO na 66 (medido em 02/10/2026): a tela de
 * Historico abria sempre sem nada, e o botao de exportar nao tinha o que
 * exportar.
 *
 * So as 15 primeiras placas ganham rota, e nao todas: 15 x 48 pontos ja sao
 * 720 linhas, e o que a tela precisa e de UMA placa com rota longa para
 * desenhar o tracado — nao de 140 rotas que ninguem vai abrir.
 */
async function historicoDeRota(veiculos) {
  const placas = veiculos.todos.slice(0, 15)
  if (placas.length === 0) return
  await prisma.position_history.deleteMany({ where: { tenant_id: T } })

  let pontos = 0
  for (const [i, v] of placas.entries()) {
    const c = escolher(CIDADES, i)
    for (let k = 0; k < 48; k++) {
      // Caminhada curta e continua: cada ponto anda um pouco do anterior, para
      // o tracado no mapa virar uma LINHA e nao uma nuvem de pontos soltos.
      const lat = Number((c.lat + (k * 0.0017) * (i % 2 ? 1 : -1) + ((k % 5) * 0.0003)).toFixed(6))
      const lng = Number((c.lng + (k * 0.0021) * (i % 3 ? 1 : -1) - ((k % 7) * 0.0002)).toFixed(6))
      const parado = k % 11 === 0
      await prisma.$executeRaw`
        INSERT INTO position_history
          (tenant_id, vehicle_id, latitude, longitude, velocidade, ignicao, curso, altitude, endereco, data_hora)
        VALUES (${T}, ${BigInt(v.id)}, ${lat}, ${lng}, ${parado ? 0 : entre(k + i, 10, 90)},
                ${parado ? 0 : 1}, ${(k * 17) % 360}, ${entre(k, 450, 950)},
                ${`${escolher(RUAS, k)} ${entre(k, 100, 4800)} - ${c.cidade}/${c.uf}`},
                (now() AT TIME ZONE 'UTC') - (${(48 - k) * 15 + i * 60} * interval '1 minute'))`
      pontos++
    }
  }
  conta.criados += pontos
  console.log(`  ${pontos} pontos de historico em ${placas.length} placas (12 h de rota cada)`)
}

const TIPOS_DE_EVENTO = [
  ['ignitionOn', 'ignitionOn'],
  ['ignitionOff', 'ignitionOff'],
  ['deviceOverspeed', 'acima do limite de 80 km/h'],
  ['deviceOverspeed', 'acima do limite de 60 km/h'],
  ['geofenceEnter', 'entrou na cerca do patio'],
  ['geofenceExit', 'saiu da cerca do patio'],
  ['alarm', 'alarme: powerCut'],
  ['alarm', 'alarme: Bateria Baixa'],
  ['alarm', 'alarme: sos'],
  ['alarm', 'alarme: Vibrando'],
  ['deviceOffline', 'deviceOffline'],
  ['deviceOnline', 'deviceOnline'],
]

/**
 * Eventos dos ultimos sete dias. Faixa de `id_externo` 910000..919999, propria
 * desta leva — a de `criar-admin-de-vistoria.mjs` e 900000..900999, e e por ela
 * que cada leva apaga a SUA sem tocar na outra nem em evento de plataforma.
 */
async function eventos(veiculos) {
  const placas = veiculos.todos
  if (placas.length === 0) return
  await prisma.$executeRaw`
    DELETE FROM tracking_events
     WHERE tenant_id = ${T} AND id_externo BETWEEN 910000 AND 919999`

  const QUANTOS = 240
  for (let i = 0; i < QUANTOS; i++) {
    const v = placas[(i * 7) % placas.length]
    const [tipo, descricao] = escolher(TIPOS_DE_EVENTO, i)
    const min = entre(i, 5, 10080)   // de 5 minutos a 7 dias atras
    await prisma.$executeRaw`
      INSERT INTO tracking_events (tenant_id, vehicle_id, tipo, descricao, data_hora, created_at, id_externo)
      VALUES (${T}, ${BigInt(v.id)}, ${tipo}, ${descricao},
              (now() AT TIME ZONE 'UTC') - (${min} * interval '1 minute'),
              (now() AT TIME ZONE 'UTC'), ${910000 + i})`
  }
  conta.criados += QUANTOS
  console.log(`  ${QUANTOS} eventos nos ultimos 7 dias, em ${TIPOS_DE_EVENTO.length} tipos`)
}

const COMENTARIOS_NPS = [
  'Atendimento rapido e instalacao no horario combinado. Recomendo.',
  'O app funciona bem, mas demorou para instalar.',
  'Ja indiquei para dois amigos.',
  'Posicao as vezes atrasa alguns minutos.',
  'Resolveram o problema do bloqueio no mesmo dia.',
  'Preco justo pelo que entrega.',
  'Tive dificuldade para falar com o suporte no primeiro contato.',
  'Equipamento parou duas vezes em um mes. Melhorou depois da troca.',
  null,
  'Tudo certo ate agora.',
]

/**
 * Respostas de NPS. Sem resposta a tela mostra score 0, media 0 e todos os
 * cartoes cinzas de "Pendente" — e e justamente a COR das tres faixas
 * (promotor, neutro, detrator) que ela usa para comunicar. Mesma razao e mesmo
 * formato de `nps-teste-63.sql`; o prefixo do token identifica a leva.
 */
async function nps(listaDeClientes) {
  await prisma.$executeRaw`DELETE FROM nps_responses WHERE tenant_id = ${T} AND token LIKE 'fixture66v-%'`

  const NOTAS = [10, 9, 10, 8, 7, 9, 10, 6, 10, 9, 3, 10, 8, 9, 5, 10, 9, 10, 7, 9, 2, 10, 9, 8]
  for (const [i, nota] of NOTAS.entries()) {
    const c = escolher(listaDeClientes, i * 5)
    // Uma em cada seis fica PENDENTE: e o estado real de quem recebeu o link
    // e nao respondeu, e e a unica forma de a tela mostrar o cartao cinza ao
    // lado dos coloridos.
    const respondido = i % 6 !== 5
    const token = `fixture66v-${String(i).padStart(3, '0')}`
    // `respondido_em` sai de `created_at + 2 h` num UPDATE logo abaixo, e nao
    // de uma conta aqui: assim as duas datas nunca se contradizem, mesmo que a
    // formula do `created_at` mude.
    await prisma.$executeRaw`
      INSERT INTO nps_responses (tenant_id, client_id, token, nota, comentario, whatsapp_enviado, respondido_em, created_at)
      VALUES (${T}, ${BigInt(c.id)}, ${token},
              ${respondido ? nota : null}, ${respondido ? escolher(COMENTARIOS_NPS, i) : null}, 1, NULL,
              (now() AT TIME ZONE 'UTC') - (${entre(i, 1, 120)} * interval '1 day'))`
    if (respondido) {
      await prisma.$executeRaw`
        UPDATE nps_responses SET respondido_em = created_at + interval '2 hour'
         WHERE tenant_id = ${T} AND token = ${token}`
    }
    conta.criados++
  }
  console.log(`  ${NOTAS.length} pesquisas de NPS (promotores, neutros, detratores e pendentes)`)
}

// ─── Resumo ────────────────────────────────────────────────────────────

const TABELAS = [
  ['clients', 'Clientes'], ['vehicles', 'Veiculos'], ['devices', 'Rastreadores'], ['chips', 'Chips'],
  ['device_assignments', 'Montagens'],
  ['last_positions', 'Mapa / Posicoes'], ['position_history', 'Historico de rota'], ['tracking_events', 'Eventos'],
  ['plans', 'Tabela de precos'], ['client_leads', 'Funil'], ['referrals', 'Indicacoes'],
  ['client_notes', 'Historico do cliente'], ['contracts', 'Contratos'], ['contract_templates', 'Modelos de contrato'],
  ['invoices', 'Faturas'], ['payments', 'Pagamentos'], ['expenses', 'Despesas'],
  ['service_orders', 'Ordens de servico'], ['installers', 'Instaladores'], ['installation_points', 'Pontos de instalacao'],
  ['sellers', 'Vendedores'], ['seller_commissions', 'Comissoes'], ['payouts', 'Fechamentos'],
  ['support_tickets', 'Tickets'], ['nps_responses', 'NPS'], ['notifications', 'Notificacoes'],
  ['fornecedores', 'Fornecedores'], ['operadoras', 'Operadoras'], ['apns', 'APNs'],
  ['pacotes_mb', 'Pacotes de dados'], ['tecnologias', 'Tecnologias'],
  ['reajustes', 'Reajustes'], ['subscriptions', 'Assinaturas'], ['fiscal_notes', 'NFS-e'],
]

async function resumo() {
  console.log(`\n  TELA                           LINHAS NA EMPRESA ${TENANT}`)
  console.log('  ' + '-'.repeat(54))
  const vazias = []
  for (const [tabela, rotulo] of TABELAS) {
    let n
    try { n = await prisma[tabela].count({ where: { tenant_id: T } }) }
    catch { n = await prisma[tabela].count() }
    console.log(`  ${n > 0 ? 'ok ' : '   '} ${rotulo.padEnd(26)} ${String(n).padStart(6)}`)
    if (n === 0) vazias.push(rotulo)
  }
  const reguas = await prisma.dunning_rules.count({ where: { tenant_id: T, ativo: 1 } })
  console.log(`\n  regua de cobranca ligada: ${reguas > 0 ? `SIM (${reguas}) — ATENCAO` : 'nao'}`)
  if (vazias.length) console.log(`  ainda vazias (${vazias.length}): ${vazias.join(', ')}`)
}

// ─── Principal ─────────────────────────────────────────────────────────

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  console.log('\n-- guardas --')
  await conferirEmpresa()
  const email = await tokenDoAdmin()
  console.log(`  agindo como o admin ${email}`)
  await conferirRegua(TOKEN)

  const usuarios = (await prisma.users.findMany({
    where: { tenant_id: T, status: 'ativo' }, orderBy: { id: 'asc' }, select: { id: true },
  })).map((u) => Number(u.id))

  console.log('\n-- equipe e tabela de precos --')
  const time = await equipe()

  console.log('\n-- clientes --')
  const lista = await clientes(time)

  console.log('\n-- frota: chip, rastreador, placa e montagem --')
  const veiculos = await frota(time, lista)

  console.log('\n-- estoque parado --')
  await estoqueParado()

  console.log('\n-- ordens de servico --')
  await ordens(time, veiculos)

  console.log('\n-- concluir ordens atrasadas --')
  await concluirAtrasadas()

  console.log('\n-- faturas e pagamentos --')
  await financeiro(lista)

  console.log('\n-- contas a pagar --')
  await contasAPagar()

  console.log('\n-- funil de vendas --')
  await funil(usuarios)

  console.log('\n-- suporte --')
  await suporte(lista)

  console.log('\n-- notificacoes --')
  await comunicacao(lista)

  console.log('\n-- historico do cliente --')
  await historicoDoCliente(lista)

  console.log('\n-- contratos --')
  await contratos()

  console.log('\n-- indicacoes (porta publica) --')
  await indicacoes()

  console.log('\n-- rastreamento (por SQL: empresa manual) --')
  const frotaFinal = { todos: (await prisma.vehicles.findMany({ where: { tenant_id: T }, orderBy: { id: 'asc' }, select: { id: true } })).map((v) => ({ id: Number(v.id) })) }
  await posicoes(frotaFinal)
  await historicoDeRota(frotaFinal)
  await eventos(frotaFinal)
  await nps(lista)

  console.log(`\n  criados ${conta.criados} — ja existiam ${conta.jaExistiam}`)
  await resumo()
}

principal()
  .then(async () => { await prisma.$disconnect(); console.log('\nOK\n') })
  .catch(async (e) => { await prisma.$disconnect(); console.error(`\nFALHOU: ${e.message}\n`); process.exit(1) })
