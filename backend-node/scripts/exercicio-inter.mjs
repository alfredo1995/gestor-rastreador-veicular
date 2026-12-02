/**
 * O exercicio do Banco Inter contra a API DE VERDADE — em sandbox, com cliente
 * inventado.
 *
 * ─── O que ele existe para provar ─────────────────────────────────────
 *
 * O adaptador do Inter esta escrito desde 23/08/2026 e nasce marcado
 * `exercitado: false` no registro. Esse campo separa duas perguntas que
 * `implementado` respondia junto: "existe codigo?" e "esse codigo funciona?".
 *
 * Um adaptador provado so sobre cliente FALSO tem a traducao conferida
 * (status, `seuNumero` cortado em 15, reais decimais, endereco obrigatorio) e o
 * resto no papel. A Cora, exercitada em 16/09/2026, mostrou o tamanho dessa
 * diferenca: a primeira emissao real respondeu `HTTP 400 — Idempotency-Key
 * must be a valid UUID`, ou seja, **nenhuma cobranca pela Cora jamais poderia
 * ter sido emitida**, e os 23 testes seguiam verdes o tempo todo.
 *
 * Este script e o que faz `exercitado` poder virar `true`. Ele nao substitui os
 * testes: eles provam a REGRA, ele prova a PORTA — a licao da v6.8.34, em que
 * 17 testes verdes conviveram com um modulo que ninguem conseguia abrir.
 *
 * ─── As duas travas, e por que sao duas ───────────────────────────────
 *
 * 1. `exigirSandbox` pergunta a `tenants.ambiente`. Nasceu do acidente de
 *    28/08/2026, em que um script de simulacao rodou contra a empresa real e
 *    32 clientes — inclusive uma prefeitura — receberam boleto de um valor que
 *    ninguem negociou.
 *
 * 2. `exigirSandboxDoInter` pergunta a CREDENCIAL, e nao e redundante com a
 *    primeira:
 *
 *      sandbox (empresa)     -> "posso inventar dado nesta empresa?"
 *      sandbox (credencial)  -> "esta cobranca vai virar boleto no mundo?"
 *
 *    Uma empresa de teste com credencial de PRODUCAO registra boleto de
 *    verdade, no DDA do sacado. E esse e o estado PADRAO: `carregarConfigInter`
 *    trata `url` em branco como producao. Sem esta trava, o exercicio faria
 *    exatamente o que ele existe para evitar.
 *
 * ─── Por que o cliente e criado AQUI, e pela API ──────────────────────
 *
 * Instrucao do dono em 16/09/2026: emitir, consultar ou cancelar so com cliente
 * ficticio criado no proprio percurso. O motivo e estrutural — o Inter nao tem
 * cadastro de cliente no gateway: `garantirPagador` devolve o proprio CPF como
 * id e o pagador vai NO CORPO de cada cobranca. Entao o documento que estiver
 * no cadastro do RASTOR e o documento contra o qual o boleto e registrado no
 * banco. Reaproveitar cadastro que ja estava la e registrar cobranca no CPF de
 * alguem.
 *
 * E pela API, nunca por SQL: escrever direto no banco pularia validacao, escopo
 * de empresa e normalizacao — e nao provaria a porta, que e o que este script
 * existe para provar.
 *
 * ─── Idempotente, e aqui isso vale mais que nos outros ────────────────
 *
 * A cobranca v3 do Inter **nao tem chave de idempotencia**. Cora e Mercado Pago
 * tem; aqui, duas emissoes da mesma fatura viram DOIS boletos vivos, e o
 * segundo continua aberto depois de o primeiro ser pago. Por isso o cliente e
 * procurado pelo CPF antes de criado, e fatura com `provider_id` nao e
 * reemitida.
 *
 * Uso. Os scripts NAO viajam na imagem (ela so leva dist/, prisma/ e
 * node_modules/), entao primeiro eles entram — e em `/app/scripts`, e nao em
 * `/app`: os imports sao relativos (`../dist`, `../prisma`) e precisam de um
 * irmao. Da VPS:
 *
 *   docker cp /opt/rastor/backend-node/scripts/. rastor-api:/app/scripts
 *
 * A BARRA-PONTO no fim nao e detalhe: sem ela o `docker cp` copia a PASTA
 * para dentro do destino quando ele ja existe, criando `/app/scripts/scripts`.
 * O primeiro envio funciona, o segundo nao substitui nada — e o script velho
 * continua rodando com cara de novo. Medido em 16/09/2026: a correcao do
 * endereco do pagador foi enviada, o exercicio rodou, e nada mudou.
 *
 * Depois, com BASE_TENANT dito em voz alta:
 *   docker exec rastor-api node /app/scripts/exercicio-inter.mjs
 *   docker exec rastor-api node /app/scripts/exercicio-inter.mjs --so-conexao
 *   docker exec rastor-api node /app/scripts/exercicio-inter.mjs --webhook
 *   docker exec rastor-api node /app/scripts/exercicio-inter.mjs --pagar
 *   docker exec rastor-api node /app/scripts/exercicio-inter.mjs --callbacks
 *   docker exec rastor-api node /app/scripts/exercicio-inter.mjs --cancelar
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { carregarConfigInter } from '../dist/services/billing/inter/inter-config.js'
import { InterCliente } from '../dist/services/billing/inter/inter-cliente.js'
import { exigirSandbox } from './exigir-sandbox.mjs'
import { cpfComDigitos } from '../prisma/documento-ficticio.mjs'

/**
 * A empresa NAO tem padrao, e essa e a decisao mais importante deste arquivo.
 *
 * Os outros scripts caem num padrao razoavel (`?? 1`) porque so inventam dado
 * DENTRO do RASTOR. Este alcanca um banco: cada emissao vira boleto registrado,
 * com link vivo e DDA. O acidente de 28/08/2026 foi causado exatamente por um
 * padrao — `BASE_TENANT ?? 2` apontava para a empresa real.
 *
 * Padrao nenhum e melhor que padrao bom: obriga quem roda a dizer, em voz alta,
 * em que empresa isso vai acontecer.
 */
const TENANT = Number(process.env.BASE_TENANT ?? NaN)
if (!Number.isInteger(TENANT)) {
  console.error('')
  console.error('  Diga a empresa. Este script EMITE COBRANCA de verdade:')
  console.error('')
  console.error('    BASE_TENANT=62 node /app/scripts/exercicio-inter.mjs')
  console.error('')
  console.error('  Ela precisa estar marcada como sandbox em tenants.ambiente,')
  console.error('  e a credencial do Inter precisa apontar para o sandbox.')
  console.error('')
  process.exit(1)
}

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_CONEXAO = process.argv.includes('--so-conexao')
const WEBHOOK = process.argv.includes('--webhook')
const PAGAR = process.argv.includes('--pagar')
const CALLBACKS = process.argv.includes('--callbacks')
const CANCELAR = process.argv.includes('--cancelar')

/**
 * O pagador ficticio.
 *
 * CPF de `cpfComDigitos`, que calcula os digitos verificadores: desde a v6.8.39
 * o cadastro RECUSA documento que nao fecha, e a emissao PULA a fatura cujo
 * cliente o gateway recusaria. Um CPF inventado a mao mataria o script no passo
 * 2, por um motivo que nao tem nada a ver com o Inter.
 *
 * Os nove digitos-base sao fixos (e nao sorteados) para o script ser
 * idempotente — e sao DIFERENTES dos do exercicio da Cora: dois percursos
 * dividindo o mesmo pagador fariam um herdar o cadastro do outro, e ai nao se
 * sabe o que ha no cadastro que vai para o boleto.
 *
 * E nao e `529982247`, o CPF de exemplo mais usado do Brasil: ele ja existe na
 * empresa 62, de um percurso de 08/09/2026.
 */
const PAGADOR = {
  base9: '471905382',
  nome: 'CLIENTE FICTICIO EXERCICIO INTER',
  cidade: 'PRESIDENTE PRUDENTE',
  estado: 'SP',
}

/**
 * R$ 10,01, e o centavo do fim nao e enfeite.
 *
 * O Inter conta em REAIS DECIMAIS, como o Mercado Pago — e a Cora e a Efi, suas
 * vizinhas de pasta, contam em CENTAVOS INTEIROS. Mandar `1001` aqui cobraria
 * **mil e um reais**, e a cobranca sairia normalmente: valor plausivel, boleto
 * valido, cliente errado em cem vezes.
 *
 * Nenhum teste sobre cliente falso pega isso — o falso aceita o numero que
 * vier. Quem pega e a CONSULTA depois da emissao, lendo o `valorNominal` de
 * volta do proprio Inter (passo 5).
 */
const VALOR = 10.01

// ─── HTTP ──────────────────────────────────────────────────────────────

let TOKEN = ''

async function autenticar() {
  // As duas travas vivem AQUI, e nao no `main`, porque nenhuma escrita
  // acontece sem token: travar antes de o token existir cobre o script
  // inteiro, sem depender de alguem lembrar de conferir cada POST. E a mesma
  // posicao que `exercicio-cora.mjs` usa, e `simulacao-so-em-sandbox.test.ts`
  // cobra essa ordem lendo o arquivo.
  await exigirSandbox(prisma, TENANT, 'emitir cobranca de verdade contra a API do Banco Inter')
  await exigirSandboxDoInter()

  const admin = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  if (!admin) throw new Error(`a empresa ${TENANT} nao tem admin ativo`)

  // O token e CUNHADO, e nao obtido por `POST /auth/login`: os admins da
  // empresa de teste tem 2FA ligado, entao o login por senha devolve um
  // DESAFIO e o segundo passo exige o codigo do celular de uma pessoa.
  TOKEN = await encode({ sub: Number(admin.id), tenant_id: TENANT, perfil: 'admin' })
  return admin.email
}

async function chamar(metodo, caminho, corpo) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      authorization: `Bearer ${TOKEN}`,
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const texto = await r.text()
  let json
  try { json = JSON.parse(texto) } catch { json = { raw: texto } }
  return { status: r.status, json }
}
const post = (c, b) => chamar('POST', c, b)

/** O cliente do Inter montado com a credencial DA EMPRESA, para os passos que a API do RASTOR nao expoe. */
async function clienteDoInter() {
  const cfg = await carregarConfigInter(BigInt(TENANT))
  if (!cfg) throw new Error('credencial do Inter indisponivel')
  return new InterCliente(cfg)
}

// ─── Relatorio ─────────────────────────────────────────────────────────

const passos = []
function registrar(rotulo, ok, detalhe) {
  passos.push({ rotulo, ok, detalhe })
  console.log(`  ${ok ? 'OK  ' : 'FALHA'}  ${rotulo}${detalhe ? ' — ' + detalhe : ''}`)
  return ok
}

// ─── Trava 2: a credencial tem de ser de SANDBOX ───────────────────────

/**
 * Recusa e ENCERRA se a cobranca fosse sair de verdade.
 *
 * Falha FECHADA, pelo mesmo criterio de `exigirSandbox`: credencial ausente,
 * incompleta ou ilegivel tambem recusa. Uma trava que em duvida deixa passar e
 * uma trava que nao existe justamente no ambiente meio configurado, que e onde
 * o acidente acontece.
 */
async function exigirSandboxDoInter() {
  let cfg
  try {
    cfg = await carregarConfigInter(BigInt(TENANT))
  } catch (e) {
    recusar([`Nao consegui ler a credencial do Inter: ${e.message.split('\n')[0]}`])
  }

  if (!cfg) {
    recusar([
      'A empresa nao tem credencial de Banco Inter utilizavel.',
      '',
      '`carregarConfigInter` exige os QUATRO campos e devolve null se faltar um,',
      'ou se o certificado/chave nao parecer PEM (sem -----BEGIN/-----END).',
      'Client ID e Client Secret sozinhos nao autenticam: o Inter exige mTLS em',
      'TODA chamada, inclusive na que pega o token — e sem o certificado nao ha',
      '401, ha "socket hang up", que nao parece problema de credencial.',
      '',
      'Configure em Cobrancas > Gateway de cobranca (perfil admin da empresa).',
    ])
  }

  if (!cfg.sandbox) {
    recusar([
      `A credencial da empresa ${TENANT} aponta para PRODUCAO.`,
      `  url gravada: ${cfg.baseUrl ? cfg.baseUrl : '(em branco — e em branco vale PRODUCAO)'}`,
      '',
      'Emitir daqui registraria boleto de verdade, com link vivo, contra o CPF',
      'que estiver no cadastro — e ele aparece no DDA do sacado. Nao ha',
      'desfazer: a cobranca passa a existir no instante em que o Inter responde.',
      '',
      'Para exercitar, grave a URL de sandbox no campo "URL da API":',
      '',
      '  https://cdpj-sandbox.partners.uatinter.co',
      '',
      'E lembre que o certificado de sandbox e um par DISTINTO: o de producao',
      'nao serve la, e a falha aparece como handshake, nao como credencial.',
    ])
  }

  console.log(`credencial de sandbox confirmada: ${cfg.baseUrl || 'https://cdpj-sandbox.partners.uatinter.co'}`)
  return cfg
}

function recusar(motivos) {
  console.error('')
  console.error(`  RECUSADO — nao vou emitir cobranca na empresa ${TENANT}.`)
  console.error('')
  for (const l of motivos) console.error('  ' + l)
  console.error('')
  process.exit(1)
}

// ─── Etapas ────────────────────────────────────────────────────────────

/** 1. Autentica no gateway e nao cria nada — a prova barata de que a credencial serve. */
async function testarConexao() {
  const r = await post('/cobrancas/gateway/testar', {})
  const ok = r.status < 300 && r.json?.data?.ok !== false
  return registrar('conexao com o Inter', ok,
    ok ? (r.json?.data?.mensagem ?? '') : `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 200)}`)
}

/** 2. O pagador ficticio, criado pela API. */
/**
 * Os campos do endereco que o BOLETO carrega.
 *
 * Nao e a lista do cadastro: e a lista do documento. Um boleto sai com o
 * endereco do sacado impresso, e e por ele que a cobranca se prova dirigida a
 * alguem.
 */
const ENDERECO_DO_BOLETO = ['endereco', 'numero_endereco', 'bairro', 'cidade', 'estado', 'cep']

/**
 * Cliente ficticio que ja existe tambem precisa estar COMPLETO.
 *
 * ─── O defeito que isto conserta, achado em 16/09/2026 ───────────────
 *
 * A primeira versao deste passo mandava `numero: '100'` no `POST /clients`. O
 * `createSchema` declara **`numero_endereco`**, e `z.object` REMOVE chave
 * desconhecida em vez de recusar: resposta 200, campo descartado em silencio.
 * O cliente nascia sem NUMERO, e o boleto saia com um logradouro que nao
 * identifica imovel nenhum — a v6.8.50 replantada dentro do exercicio.
 *
 * Medido na empresa 62: o pagador do exercicio da Cora, criado em 16/09, esta
 * com `numero_endereco` VAZIO ate hoje, e o boleto emitido contra ele tambem.
 *
 * Corrigir so o `POST` nao bastaria: o script e idempotente, entao o cliente
 * que ja existe nunca mais passaria pela criacao — o defeito ficaria congelado
 * exatamente onde ele ja aconteceu. Por isso a garantia e sobre o ESTADO, e
 * nao sobre o ato: existir com o endereco pela metade tambem e recusado, e
 * reparado.
 */
async function completarEndereco(id, cadastro) {
  const atual = await prisma.clients.findFirst({
    where: { id: BigInt(id) },
    select: { endereco: true, numero_endereco: true, bairro: true, cidade: true, estado: true, cep: true },
  })
  const faltando = ENDERECO_DO_BOLETO.filter((c) => !String(atual?.[c] ?? '').trim())
  if (faltando.length === 0) return true

  // Pela API, e nao por SQL: o que se prova aqui e a PORTA.
  const r = await chamar('PUT', `/clients/${id}`, cadastro)
  if (r.status >= 300) {
    return registrar('completar endereco do pagador', false,
      `faltava ${faltando.join(', ')} e o PUT falhou: HTTP ${r.status} ${r.json?.message ?? ''}`)
  }
  return registrar('completar endereco do pagador', true, `preenchido: ${faltando.join(', ')}`)
}

/** O cadastro do pagador, num lugar so: a criacao e o reparo mandam o MESMO corpo. */
function cadastroDoPagador(cpf) {
  return {
    nome: PAGADOR.nome,
    cpf_cnpj: cpf,
    // E-mail em dominio reservado (RFC 2606): nao existe e nunca vai existir,
    // entao mensagem que escape por engano nao chega em ninguem.
    email: 'exercicio-inter@example.invalid',
    whatsapp: '18999990002',
    // O Inter exige endereco COMPLETO do pagador e recusa com 400 generico
    // quando falta qualquer parte — entao vao todos preenchidos.
    cep: '19010000',
    endereco: 'RUA DOS EXERCICIOS',
    // `numero_endereco`, e nao `numero`: o schema declara este nome, e
    // `z.object` descarta chave desconhecida EM SILENCIO (200, campo perdido).
    numero_endereco: '100',
    bairro: 'CENTRO',
    cidade: PAGADOR.cidade,
    estado: PAGADOR.estado,
    tipo_cadastro: 'ficticio',
    forma_pagamento: 'boleto',
    periodicidade: 'mensal',
  }
}

async function garantirCliente() {
  const cpf = cpfComDigitos(PAGADOR.base9)

  // A procura compara SO OS DIGITOS, como o indice unico da v6.8.20:
  // `529.982.247-25` e `52998224725` sao a mesma pessoa e textos diferentes, e
  // igualdade exata descobriria pela recusa 422 o que a consulta deveria ter
  // respondido antes.
  const achados = await prisma.$queryRaw`
    SELECT id FROM clients
     WHERE tenant_id = ${BigInt(TENANT)}
       AND regexp_replace(cpf_cnpj, '[^0-9]', '', 'g') = ${cpf}
     LIMIT 1`
  const existente = achados?.[0]
  if (existente) {
    registrar('cliente ficticio', true, `ja existia (id ${existente.id}, CPF ${cpf})`)
    await completarEndereco(Number(existente.id), cadastroDoPagador(cpf))
    return Number(existente.id)
  }

  const r = await post('/clients', cadastroDoPagador(cpf))
  if (r.status >= 300) {
    registrar('cliente ficticio', false, `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 200)}`)
    return null
  }
  const id = Number(r.json?.data?.id)
  registrar('cliente ficticio', true, `criado (id ${id}, CPF ${cpf})`)
  return id
}

/**
 * 3. Uma fatura por meio de pagamento — boleto e PIX sao caminhos diferentes.
 *
 * A procura e por CLIENTE + VALOR, e nao pela descricao: `POST /invoices` nao
 * declara `descricao` no `createSchema` e `z.object` REMOVE chave desconhecida
 * em silencio (resposta 200, campo descartado). Procurar por ela nunca casaria,
 * e cada rodada criaria faturas novas — foi o que aconteceu no exercicio da
 * Cora antes de alguem conferir o banco.
 */
async function garantirFaturas(clientId) {
  const existentes = await prisma.invoices.findMany({
    where: { tenant_id: BigInt(TENANT), client_id: BigInt(clientId), valor: VALOR },
    select: { id: true, provider_id: true },
    orderBy: { id: 'asc' },
    take: 2,
  })

  const faturas = existentes.map((f) => ({ id: Number(f.id), jaEmitida: Boolean(f.provider_id) }))

  while (faturas.length < 2) {
    const vencimento = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)
    const r = await post('/invoices', { client_id: clientId, valor: VALOR, vencimento })
    if (r.status >= 300) throw new Error(`criar fatura: HTTP ${r.status} ${r.json?.message ?? ''}`)
    faturas.push({ id: Number(r.json?.data?.id), jaEmitida: false })
  }

  registrar('faturas do exercicio', true,
    faturas.map((f) => `${f.id}${f.jaEmitida ? ' (ja emitida)' : ''}`).join(', '))
  return faturas
}

/**
 * 4. A emissao — o unico passo que alcanca o banco de forma irreversivel.
 *
 * Mede o TEMPO, e o tempo aqui e dado: a emissao do Inter e assincrona e o
 * adaptador espera o boleto ficar registrado (ver `esperarRegistro`). Quanto
 * ele de fato demora e o que justifica — ou corrige — os intervalos escolhidos.
 */
async function emitir(fatura, meio) {
  if (fatura.jaEmitida) {
    return registrar(`emitir ${meio}`, true,
      `fatura ${fatura.id} ja emitida — nao reemito (a cobranca v3 do Inter nao tem idempotencia: sairia um SEGUNDO boleto)`)
  }

  // `enviar: false` de proposito: o que se testa aqui e o GATEWAY, e nao a
  // regua. Ruido de canal que fala com cliente e o que ensina a ignorar o canal.
  const comecou = Date.now()
  const r = await post(`/cobrancas/faturas/${fatura.id}/emitir`, { meio, enviar: false })
  const levou = Date.now() - comecou

  if (r.status >= 300) {
    return registrar(`emitir ${meio}`, false,
      `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 300)}`)
  }

  // O que a EMISSAO devolveu nao basta: o que vale e o que ficou GRAVADO. Uma
  // resposta pode ecoar o que foi enviado sem ter persistido nada, e seria o
  // mesmo verde (v6.8.50).
  const gravada = await prisma.invoices.findFirst({
    where: { id: BigInt(fatura.id) },
    select: { provider: true, provider_id: true, linha_digitavel: true, qr_code: true, link_boleto: true },
  })

  const detalhes = [`${(levou / 1000).toFixed(1)}s`]
  if (gravada?.provider_id) detalhes.push(`id ${gravada.provider_id}`)
  if (gravada?.linha_digitavel) detalhes.push('linha digitavel')
  if (gravada?.qr_code) detalhes.push('copia-e-cola PIX')

  // ─── Emitir "pix" e nao sair PIX e uma FALHA, e nao um detalhe ───────
  //
  // O exercicio da Cora relatou OK para uma emissao PIX que nao produziu PIX
  // nenhum, listando "linha digitavel gravada" como se bastasse. Alarme que
  // aprova o que nao aconteceu e pior que alarme nenhum: ensina a confiar no
  // resumo em vez de olhar o banco. (La a causa era a conta sem chave Pix
  // cadastrada — e o adaptador acertava ao nao inventar nada.)
  if (meio === 'pix' && !gravada?.qr_code) {
    return registrar(`emitir ${meio}`, false,
      `cobranca criada (${detalhes.join(', ')}), mas SEM PIX — a conta do Inter tem chave Pix cadastrada?`)
  }
  if (meio === 'boleto' && !gravada?.linha_digitavel) {
    return registrar(`emitir ${meio}`, false,
      `cobranca criada (${detalhes.join(', ')}), mas SEM linha digitavel — o registro nao terminou dentro da espera`)
  }

  return registrar(`emitir ${meio}`, true, detalhes.join(', '))
}

/**
 * 5. O valor, lido de volta do PROPRIO Inter.
 *
 * Nao basta "emitiu": um valor cem vezes maior tambem emite, e com boleto
 * valido. O Inter conta em REAIS DECIMAIS e as vizinhas de pasta (Cora e Efi)
 * contam em CENTAVOS INTEIROS — mandar `1001` cobraria mil e um reais sem
 * nenhum sintoma deste lado. Quem responde e a consulta.
 */
async function conferirValor(fatura) {
  const gravada = await prisma.invoices.findFirst({
    where: { id: BigInt(fatura.id) },
    select: { provider_id: true },
  })
  if (!gravada?.provider_id) return registrar('valor em reais decimais', false, 'fatura sem provider_id')

  const api = await clienteDoInter()
  const r = await api.chamar('GET', `/cobranca/v3/cobrancas/${encodeURIComponent(gravada.provider_id)}`)
  const cobranca = r.data?.cobranca ?? r.data ?? {}
  const valor = Number(cobranca.valorNominal)
  const ok = Math.abs(valor - VALOR) < 0.005

  return registrar('valor em reais decimais', ok,
    `enviamos R$ ${VALOR.toFixed(2)}, o Inter guardou ${valor}${ok ? '' : ' — CEM VEZES ERRADO, confira a unidade'}`)
}

/** 6. A consulta — prova que sabemos LER de volta o que criamos. */
async function consultar(fatura, rotulo) {
  const r = await post(`/cobrancas/faturas/${fatura.id}/sincronizar`, {})
  if (r.status >= 300) {
    return registrar(`consultar ${rotulo}`, false, `HTTP ${r.status} ${r.json?.message ?? ''}`)
  }
  const d = r.json?.data ?? {}
  return registrar(`consultar ${rotulo}`, true, `status ${d.status ?? '?'}${d.mudou ? ' (mudou)' : ' (ja estava em dia)'}`)
}

/**
 * 7. O webhook — cadastrado PELA TELA, e nao por dentro.
 *
 * O Inter e o unico dos cinco sem painel de webhook: o endereco so entra por
 * `PUT /cobranca/v3/cobrancas/webhook`. Este passo chama a rota que o botao da
 * tela chama, e nao o adaptador direto — testar a regra nao testa a porta.
 */
async function cadastrarWebhook() {
  const r = await post('/cobrancas/gateway/webhook', {})
  const ok = r.status < 300 && r.json?.data?.ok === true
  return registrar('webhook cadastrado no Inter', ok,
    r.json?.data?.mensagem ?? `HTTP ${r.status} ${r.json?.message ?? ''}`)
}

/**
 * 8. O pagamento — so existe no SANDBOX.
 *
 * `POST /cobranca/v3/cobrancas/{id}/pagar` e exclusivo do ambiente de testes, e
 * e o que fecha a volta inteira: apos o pagamento o Inter dispara o callback
 * para o webhook cadastrado, e da para ver a fatura virar paga aqui.
 *
 * Vai pelo cliente do Inter, e nao pela API do RASTOR: o RASTOR nao tem — nem
 * deve ter — rota que manda o gateway dar a cobranca por paga.
 */
async function pagarNoSandbox(fatura, comQue) {
  const gravada = await prisma.invoices.findFirst({
    where: { id: BigInt(fatura.id) },
    select: { provider_id: true, status: true },
  })
  if (!gravada?.provider_id) return registrar(`pagar ${comQue}`, false, 'fatura sem provider_id')
  if (gravada.status === 'pago') return registrar(`pagar ${comQue}`, true, `fatura ${fatura.id} ja estava paga`)

  const api = await clienteDoInter()
  const r = await api.chamar(
    'POST',
    `/cobranca/v3/cobrancas/${encodeURIComponent(gravada.provider_id)}/pagar`,
    { pagarCom: comQue }
  )
  return registrar(`pagar ${comQue} (sandbox)`, r.success,
    r.success ? `cobranca ${gravada.provider_id} liquidada` : `HTTP ${r.http_code} ${r.error ?? ''}`)
}

/**
 * 9. O que o Inter REALMENTE mandou no callback.
 *
 * `GET /cobranca/v3/cobrancas/webhook/callbacks` devolve as entregas ja feitas,
 * com o corpo. E a unica forma de responder, por MEDICAO, a pergunta que a
 * documentacao nao responde: o aviso vem como objeto ou como lista? o
 * identificador e `codigoSolicitacao`? qual campo traz a data e o valor
 * recebido? Foi adivinhando isso que o adaptador ficou com `pagoEm` fixo em
 * `null` por 24 dias.
 */
async function lerCallbacks() {
  const api = await clienteDoInter()
  const fim = new Date()
  const inicio = new Date(fim.getTime() - 24 * 3600e3)
  const q = `dataHoraInicio=${inicio.toISOString().slice(0, 19)}Z&dataHoraFim=${fim.toISOString().slice(0, 19)}Z`

  const r = await api.chamar('GET', `/cobranca/v3/cobrancas/webhook/callbacks?${q}`)
  if (!r.success) return registrar('callbacks do Inter', false, `HTTP ${r.http_code} ${r.error ?? ''}`)

  console.log('')
  console.log('  ─── o que o Inter enviou (corpo real do callback) ───')
  console.log(JSON.stringify(r.data, null, 2).slice(0, 4000))
  console.log('')
  const lista = r.data?.data ?? r.data ?? []
  return registrar('callbacks do Inter', true, `${Array.isArray(lista) ? lista.length : '?'} entrega(s) nas ultimas 24h`)
}

/** 10. Limpeza, so quando pedida. */
async function cancelar(fatura, rotulo) {
  const r = await post(`/cobrancas/faturas/${fatura.id}/cancelar`, {})
  return registrar(`cancelar ${rotulo}`, r.status < 300,
    r.status < 300 ? `fatura ${fatura.id} baixada no Inter e aqui` : `HTTP ${r.status} ${r.json?.message ?? ''}`)
}

// ─── Percurso ──────────────────────────────────────────────────────────

async function main() {
  console.log('')
  console.log(`EXERCICIO DO BANCO INTER — empresa ${TENANT}, ${BASE}`)
  console.log('')

  // `autenticar` faz as duas travas antes de cunhar o token — ver o comentario
  // la. Nada e escrito ate aqui.
  const email = await autenticar()
  console.log(`autenticado como ${email}`)
  console.log('')

  await testarConexao()
  if (SO_CONEXAO) return resumo()

  // O webhook vem ANTES da emissao de proposito: o Inter so avisa de cobranca
  // cujo callback ja estava cadastrado quando o evento aconteceu.
  if (WEBHOOK) await cadastrarWebhook()

  const clientId = await garantirCliente()
  if (!clientId) return resumo()

  const [fBoleto, fPix] = await garantirFaturas(clientId)

  await emitir(fBoleto, 'boleto')
  await conferirValor(fBoleto)
  await consultar(fBoleto, 'boleto')

  await emitir(fPix, 'pix')
  await consultar(fPix, 'PIX')

  if (PAGAR) {
    await pagarNoSandbox(fBoleto, 'BOLETO')
    await consultar(fBoleto, 'boleto depois do pagamento')
  }

  if (CALLBACKS) await lerCallbacks()

  if (CANCELAR) {
    await cancelar(fBoleto, 'boleto')
    await cancelar(fPix, 'PIX')
  }

  resumo()
}

function resumo() {
  const ok = passos.filter((p) => p.ok).length
  console.log('')
  console.log(`  ${ok}/${passos.length} passos OK`)
  console.log('')
  process.exit(passos.every((p) => p.ok) ? 0 : 1)
}

main()
  .catch((e) => { console.error('\n  ERRO:', e.message, '\n'); process.exit(1) })
  .finally(() => prisma.$disconnect())
