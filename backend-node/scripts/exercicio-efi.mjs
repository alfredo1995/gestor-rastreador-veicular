/**
 * O exercicio da Efi contra a API DE VERDADE — em homologacao, com cliente
 * inventado.
 *
 * ─── O que ele existe para provar ─────────────────────────────────────
 *
 * O adaptador da Efi esta escrito desde 23/08/2026, com 26 testes, e nasce
 * marcado `exercitado: false`. Esse campo separa duas perguntas que
 * `implementado` respondia junto: "existe codigo?" e "esse codigo funciona?".
 *
 * A Cora, exercitada em 16/09/2026, mostrou o tamanho dessa diferenca: a
 * primeira emissao real respondeu `HTTP 400 — Idempotency-Key must be a valid
 * UUID`, ou seja, **nenhuma cobranca pela Cora jamais poderia ter sido
 * emitida**, e os 23 testes seguiam verdes o tempo todo.
 *
 * ─── As tres perguntas que SO este roteiro responde ───────────────────
 *
 * Estao abertas desde a pesquisa de 23/08, em
 * `memory/gateways_checklist_implementacao.md`, e nenhuma se responde lendo
 * documentacao:
 *
 *   1. `charge_id`, `barcode`, `pdf.charge` e `pix.qrcode` sao mesmo os nomes?
 *   2. o `qrcode_image` vem como data URI, como o adaptador supoe?
 *
 * A TERCEIRA — "a Efi emite todas as parcelas do carne de uma vez?" — ficou SEM
 * OBJETO, e a resposta veio do nosso proprio codigo: `POST /v1/carnet` nunca e
 * chamado. `AdaptadorEfi.criarCarne` so roda com `pedido.parcelas > 1`, e
 * `emitir()` — o unico caminho de producao que monta um `PedidoDeCobranca` —
 * nao passa esse campo nunca. O carne do RASTOR e feito aqui: N faturas locais,
 * e so a primeira vai ao gateway. Ver o passo 7.
 *
 * ─── As duas travas, e por que sao duas ───────────────────────────────
 *
 * 1. `exigirSandbox` pergunta a `tenants.ambiente`. Nasceu do acidente de
 *    28/08/2026, em que um script de simulacao rodou contra a empresa real e
 *    32 clientes — inclusive uma prefeitura — receberam boleto de um valor que
 *    ninguem negociou.
 *
 * 2. `exigirHomologacaoDaEfi` pergunta a CREDENCIAL:
 *
 *      sandbox (empresa)      -> "posso inventar dado nesta empresa?"
 *      homologacao (chave)    -> "esta cobranca vai virar boleto no mundo?"
 *
 *    Uma empresa de teste com credencial de PRODUCAO registra boleto de
 *    verdade. E esse e o estado PADRAO: `carregarConfigEfi` trata `url` em
 *    branco como producao, e o marcador de homologacao e um `-h` discreto no
 *    meio do nome do host — facil de digitar errado.
 *
 * ─── Por que o cliente e criado AQUI, e pela API ──────────────────────
 *
 * Instrucao do dono em 16/09/2026: emitir, consultar ou cancelar so com
 * cliente ficticio criado no proprio percurso. Na Efi isso e estrutural — ela
 * NAO tem cadastro de cliente no gateway: `garantirPagador` devolve o proprio
 * CPF como id e o pagador vai NO CORPO de cada cobranca. Entao o documento que
 * estiver no cadastro do RASTOR e o documento contra o qual o boleto e
 * registrado.
 *
 * Uso. Os scripts NAO viajam na imagem (ela so leva dist/, prisma/ e
 * node_modules/), entao primeiro eles entram — e em `/app/scripts`, e nao em
 * `/app`: os imports sao relativos (`../dist`, `../prisma`) e precisam de um
 * irmao. Da VPS:
 *
 *   docker cp /opt/rastor/backend-node/scripts/. rastor-api:/app/scripts
 *
 * A BARRA-PONTO no fim nao e detalhe: sem ela o `docker cp` copia a PASTA para
 * dentro do destino quando ele ja existe, criando `/app/scripts/scripts`. O
 * primeiro envio funciona, o segundo nao substitui nada — e o script velho
 * continua rodando com cara de novo.
 *
 * Depois, com BASE_TENANT dito em voz alta:
 *   docker exec rastor-api node /app/scripts/exercicio-efi.mjs
 *   docker exec rastor-api node /app/scripts/exercicio-efi.mjs --so-conexao
 *   docker exec rastor-api node /app/scripts/exercicio-efi.mjs --cru
 *   docker exec rastor-api node /app/scripts/exercicio-efi.mjs --carne
 *   docker exec rastor-api node /app/scripts/exercicio-efi.mjs --cancelar
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { carregarConfigEfi } from '../dist/services/billing/efi/efi-config.js'
import { exigirSandbox } from './exigir-sandbox.mjs'
import { cpfComDigitos } from '../prisma/documento-ficticio.mjs'

/**
 * A empresa NAO tem padrao, e essa e a decisao mais importante deste arquivo.
 *
 * Os outros scripts caem num padrao razoavel (`?? 1`) porque so inventam dado
 * DENTRO do RASTOR. Este alcanca um banco. O acidente de 28/08/2026 foi
 * causado exatamente por um padrao — `BASE_TENANT ?? 2` apontava para a
 * empresa real.
 */
const TENANT = Number(process.env.BASE_TENANT ?? NaN)
if (!Number.isInteger(TENANT)) {
  console.error('')
  console.error('  Diga a empresa. Este script EMITE COBRANCA de verdade:')
  console.error('')
  console.error('    BASE_TENANT=62 node /app/scripts/exercicio-efi.mjs')
  console.error('')
  console.error('  Ela precisa estar marcada como sandbox em tenants.ambiente,')
  console.error('  e a credencial da Efi precisa apontar para homologacao.')
  console.error('')
  process.exit(1)
}

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_CONEXAO = process.argv.includes('--so-conexao')
const CARNE = process.argv.includes('--carne')
const CRU = process.argv.includes('--cru')
const CANCELAR = process.argv.includes('--cancelar')

/**
 * O pagador ficticio.
 *
 * CPF de `cpfComDigitos`, que calcula os digitos verificadores: desde a
 * v6.8.39 o cadastro RECUSA documento que nao fecha, e a emissao PULA a fatura
 * cujo cliente o gateway recusaria.
 *
 * Os nove digitos-base sao fixos (e nao sorteados) para o script ser
 * idempotente, e sao DIFERENTES dos da Cora e do Inter: dois percursos
 * dividindo o mesmo pagador fariam um herdar o cadastro do outro, e ai nao se
 * sabe o que ha no cadastro que vai para o boleto.
 */
const PAGADOR = {
  base9: '286530417',
  nome: 'CLIENTE FICTICIO EXERCICIO EFI',
  cidade: 'PRESIDENTE PRUDENTE',
  estado: 'SP',
}

/**
 * R$ 10,01, e o centavo do fim nao e enfeite.
 *
 * A Efi conta em CENTAVOS INTEIROS (R$ 10,01 = 1001) e o RASTOR guarda reais
 * decimais — o Mercado Pago e o Inter, vizinhos de pasta, contam em REAIS.
 * Errar o lado cobra cem vezes o valor.
 *
 * Este valor e o que denuncia o erro classico: `10.01 * 100` da
 * 1000.9999999999999 em ponto flutuante. `Math.round` devolve 1001 (certo) e
 * `Math.trunc` devolve 1000 (errado por um centavo, e silencioso). Um valor
 * redondo como R$ 10,00 passaria nos dois e nao provaria nada.
 */
const VALOR = 10.01
const CENTAVOS_ESPERADOS = 1001

/** Doze parcelas: o numero que a regra do RASTOR existe para NAO emitir de uma vez. */
const PARCELAS = 12

// ─── HTTP ──────────────────────────────────────────────────────────────

let TOKEN = ''

async function autenticar() {
  // As duas travas vivem AQUI, e nao no `main`, porque nenhuma escrita
  // acontece sem token: travar antes de o token existir cobre o script
  // inteiro, sem depender de alguem lembrar de conferir cada POST.
  // `simulacao-so-em-sandbox.test.ts` cobra essa ordem lendo o arquivo.
  await exigirSandbox(prisma, TENANT, 'emitir cobranca de verdade contra a API da Efi')
  await exigirHomologacaoDaEfi()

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

// ─── Relatorio ─────────────────────────────────────────────────────────

const passos = []
function registrar(rotulo, ok, detalhe) {
  passos.push({ rotulo, ok, detalhe })
  console.log(`  ${ok ? 'OK  ' : 'FALHA'}  ${rotulo}${detalhe ? ' — ' + detalhe : ''}`)
  return ok
}

// ─── Trava 2: a credencial tem de ser de HOMOLOGACAO ───────────────────

/**
 * Recusa e ENCERRA se a cobranca fosse sair de verdade.
 *
 * Falha FECHADA, pelo mesmo criterio de `exigirSandbox`: credencial ausente ou
 * incompleta tambem recusa. Uma trava que em duvida deixa passar e uma trava
 * que nao existe justamente no ambiente meio configurado, que e onde o
 * acidente acontece.
 */
async function exigirHomologacaoDaEfi() {
  let cfg
  try {
    cfg = await carregarConfigEfi(BigInt(TENANT))
  } catch (e) {
    recusar([`Nao consegui ler a credencial da Efi: ${e.message.split('\n')[0]}`])
  }

  if (!cfg) {
    recusar([
      'A empresa nao tem credencial de Efi utilizavel.',
      '',
      '`carregarConfigEfi` exige Client_Id E Client_Secret, e devolve null se',
      'faltar um. NAO pede certificado: o P12 e da API Pix e da API Pagamentos,',
      'e a API de Cobrancas autentica so pelo par.',
      '',
      'Configure em Cobrancas > Gateway de cobranca (perfil admin da empresa).',
    ])
  }

  if (!cfg.homologacao) {
    recusar([
      `A credencial da empresa ${TENANT} aponta para PRODUCAO.`,
      `  url gravada: ${cfg.baseUrl ? cfg.baseUrl : '(em branco — e em branco vale PRODUCAO)'}`,
      '',
      'Emitir daqui registraria boleto de verdade, com link vivo, contra o CPF',
      'que estiver no cadastro. Nao ha desfazer: a cobranca passa a existir no',
      'instante em que a Efi responde.',
      '',
      'Para exercitar, grave a URL de homologacao no campo "URL da API":',
      '',
      '  https://cobrancas-h.api.efipay.com.br',
      '',
      'E lembre que o par de homologacao e DISTINTO do de producao — cada',
      'aplicacao nasce com os dois, e trocar um pelo outro autentica e cobra',
      'no lugar errado.',
    ])
  }

  console.log(`credencial de homologacao confirmada: ${cfg.baseUrl}`)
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
  return registrar('conexao com a Efi', ok,
    ok ? (r.json?.data?.mensagem ?? '') : `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 200)}`)
}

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
 * O roteiro e idempotente, entao o cliente que ja existe nunca mais passaria
 * pela criacao — e um defeito de cadastro ficaria congelado onde aconteceu.
 * Foi o que houve na Cora: `numero` em vez de `numero_endereco`, descartado em
 * silencio pelo `z.object`, e o boleto saiu com um logradouro sem numero.
 */
async function completarEndereco(id, cadastro) {
  const atual = await prisma.clients.findFirst({
    where: { id: BigInt(id) },
    select: { endereco: true, numero_endereco: true, bairro: true, cidade: true, estado: true, cep: true },
  })
  const faltando = ENDERECO_DO_BOLETO.filter((c) => !String(atual?.[c] ?? '').trim())
  if (faltando.length === 0) return true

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
    email: 'exercicio-efi@example.invalid',
    whatsapp: '18999990003',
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

/** 2. O pagador ficticio, criado pela API. */
async function garantirCliente() {
  const cpf = cpfComDigitos(PAGADOR.base9)

  // A procura compara SO OS DIGITOS, como o indice unico da v6.8.20:
  // `529.982.247-25` e `52998224725` sao a mesma pessoa e textos diferentes.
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
 * 3. Uma fatura por meio de pagamento.
 *
 * A procura e por CLIENTE + VALOR, e nao pela descricao: `POST /invoices` nao
 * declara `descricao` no `createSchema` e `z.object` REMOVE chave desconhecida
 * em silencio — procurar por ela nunca casaria, e cada rodada criaria faturas
 * novas.
 */
async function garantirFaturas(clientId, quantas) {
  const existentes = await prisma.invoices.findMany({
    where: {
      tenant_id: BigInt(TENANT), client_id: BigInt(clientId), valor: VALOR,
      // CANCELADA e PAGA ficam de fora, e isso nao e detalhe: `faturaEmitivel`
      // recusa as duas, entao reaproveita-las faria o roteiro pular a emissao
      // ("ja emitida", porque tem `provider_id`) e relatar OK sem ter emitido
      // nada. Foi o que aconteceu ao rodar de novo depois de `--cancelar`.
      status: { notIn: ['cancelado', 'pago'] },
    },
    select: { id: true, provider_id: true },
    orderBy: { id: 'asc' },
    take: quantas,
  })

  const faturas = existentes.map((f) => ({ id: Number(f.id), jaEmitida: Boolean(f.provider_id) }))

  while (faturas.length < quantas) {
    const vencimento = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)
    const r = await post('/invoices', { client_id: clientId, valor: VALOR, vencimento })
    if (r.status >= 300) throw new Error(`criar fatura: HTTP ${r.status} ${r.json?.message ?? ''}`)
    faturas.push({ id: Number(r.json?.data?.id), jaEmitida: false })
  }

  registrar('faturas do exercicio', true,
    faturas.map((f) => `${f.id}${f.jaEmitida ? ' (ja emitida)' : ''}`).join(', '))
  return faturas
}

/** 4. A emissao — o unico passo que alcanca o banco de forma irreversivel. */
async function emitir(fatura, meio) {
  if (fatura.jaEmitida) {
    return registrar(`emitir ${meio}`, true, `fatura ${fatura.id} ja emitida — nao reemito (evita segundo boleto)`)
  }

  // `enviar: false` de proposito: o que se testa aqui e o GATEWAY, e nao a
  // regua. Ruido de canal que fala com cliente e o que ensina a ignorar o canal.
  const r = await post(`/cobrancas/faturas/${fatura.id}/emitir`, { meio, enviar: false })
  if (r.status >= 300) {
    return registrar(`emitir ${meio}`, false,
      `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 300)}`)
  }

  // O que a EMISSAO devolveu nao basta: o que vale e o que ficou GRAVADO. Uma
  // resposta pode ecoar o que foi enviado sem ter persistido nada (v6.8.50).
  const gravada = await prisma.invoices.findFirst({
    where: { id: BigInt(fatura.id) },
    select: { provider: true, provider_id: true, linha_digitavel: true, qr_code: true,
              pix_qrcode_imagem: true, link_boleto: true, pdf: true },
  })

  const detalhes = []
  if (gravada?.provider_id) detalhes.push(`id ${gravada.provider_id}`)
  if (gravada?.linha_digitavel) detalhes.push('linha digitavel')
  if (gravada?.link_boleto || gravada?.pdf) detalhes.push('PDF')
  if (gravada?.qr_code) detalhes.push('copia-e-cola PIX')
  if (gravada?.pix_qrcode_imagem) detalhes.push(`QR (${gravada.pix_qrcode_imagem.length} bytes)`)

  // ─── Emitir "pix" e nao sair PIX e uma FALHA, e nao um detalhe ───────
  //
  // O exercicio da Cora relatou OK para uma emissao PIX que nao produziu PIX
  // nenhum. Alarme que aprova o que nao aconteceu e pior que alarme nenhum.
  if (meio === 'pix' && !gravada?.qr_code) {
    return registrar(`emitir ${meio}`, false,
      `cobranca criada (${detalhes.join(', ') || 'sem dados'}), mas SEM PIX — a conta tem chave Pix e Bolix habilitado?`)
  }
  if (meio === 'boleto' && !gravada?.linha_digitavel) {
    return registrar(`emitir ${meio}`, false, `cobranca criada (${detalhes.join(', ') || 'sem dados'}), mas SEM linha digitavel`)
  }

  return registrar(`emitir ${meio}`, true, detalhes.join(', '))
}

/**
 * 5. A conferencia dos centavos.
 *
 * Nao basta "emitiu": um valor cem vezes maior tambem emite. Aqui se compara o
 * que o RASTOR guarda (reais decimais) com o que o adaptador manda a Efi
 * (centavos inteiros), pela MESMA funcao que ele usa.
 */
async function conferirCentavos() {
  const { emCentavos } = await import('../dist/services/billing/efi/efi-cliente.js')
  const convertido = emCentavos(VALOR)
  const ok = convertido === CENTAVOS_ESPERADOS
  return registrar('conversao de centavos', ok,
    `R$ ${VALOR.toFixed(2)} -> ${convertido} (esperado ${CENTAVOS_ESPERADOS}${ok ? '' : ' — TRUNCAMENTO, cobra a menos'})`)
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
 * 7. O CARNE — e o que ele de fato exercita, que nao e o que parece.
 *
 * ─── A pergunta aberta desde 23/08 ficou SEM OBJETO ──────────────────
 *
 * O check-list registrava: "a Efi emite TODAS as parcelas do carne de uma
 * vez?". Medido no proprio codigo em 16/09/2026, a resposta e que **nao
 * importa**: `POST /v1/carnet` NUNCA e chamado.
 *
 * `AdaptadorEfi.criarCarne` so roda quando `pedido.parcelas > 1`, e o unico
 * caminho de producao que monta um `PedidoDeCobranca` — `emitir()` em
 * `cobrancas.service.ts` — **nao passa esse campo em nenhuma hipotese**. O
 * mesmo vale para o `/v2/invoices/installments` da Cora.
 *
 * O carne do RASTOR e feito AQUI: `criarCarne` do servico cria N faturas
 * locais, com a sobra dos centavos na PRIMEIRA, e emite so a primeira como
 * cobranca avulsa. E melhor assim — doze boletos de uma vez enchem a caixa do
 * cliente e deixam doze cobrancas vivas no gateway.
 *
 * Entao este passo mede o que a producao FAZ: quantas parcelas nasceram, e se
 * apenas uma foi ao gateway.
 */
async function emitirCarne(clientId) {
  const vencimento = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10)
  const r = await post('/cobrancas/carnes', {
    client_id: clientId,
    // `valor_total`, e nao `valor`: e o nome que o `carneSchema` declara.
    valor_total: VALOR * PARCELAS,
    parcelas: PARCELAS,
    primeiro_vencimento: vencimento,
    descricao: 'Exercicio Efi — carne',
  })
  if (r.status >= 300) {
    return registrar('carne', false, `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 300)}`)
  }

  const d = r.json?.data ?? {}
  const ids = Array.isArray(d.parcelas) ? d.parcelas : []

  // Quantas FORAM AO GATEWAY: `provider_id` so existe em fatura emitida. E a
  // afirmacao que importa — o resto sao faturas locais esperando a vez.
  const emitidas = await prisma.invoices.count({
    where: { id: { in: ids.map((i) => BigInt(i)) }, provider_id: { not: null } },
  })

  const ok = ids.length === PARCELAS && emitidas === 1
  return registrar('carne', ok,
    `${ids.length} parcelas criadas, ${emitidas} emitida(s) no gateway` +
    (ok ? ' — so a primeira, como a regra manda' : ' — ESPERADO 12 criadas e 1 emitida'))
}

/**
 * 8. A resposta CRUA da Efi, para a ultima pergunta aberta do adaptador.
 *
 * `pixDaResposta` supoe que a imagem venha como data URI
 * (`data:image/png;base64,...`) e tira o prefixo, porque a porta quer base64
 * puro — quem repassasse o data URI inteiro para um
 * `<img src="data:image/png;base64,{isto}">` produziria o prefixo DUAS vezes e
 * a imagem nao apareceria.
 *
 * Isso nunca foi conferido: sem chave Pix na conta, o campo `pix` nem vinha. E
 * so a resposta crua responde — o valor gravado no banco ja passou pelo
 * adaptador, entao ler o banco nao distingue "a Efi mandou puro" de "o
 * adaptador tirou o prefixo".
 */
async function lerRespostaCrua(fatura) {
  const gravada = await prisma.invoices.findFirst({
    where: { id: BigInt(fatura.id) },
    select: { provider_id: true },
  })
  if (!gravada?.provider_id) return registrar('resposta crua', false, 'fatura sem provider_id')

  const { EfiCliente } = await import('../dist/services/billing/efi/efi-cliente.js')
  const cfg = await carregarConfigEfi(BigInt(TENANT))
  const api = new EfiCliente(cfg)

  const r = await api.chamar('GET', `/v1/charge/${encodeURIComponent(gravada.provider_id)}`)
  const pix = r.data?.pix ?? r.data?.data?.pix ?? null

  console.log('')
  console.log('  ─── o que a Efi devolve em `pix` ───')
  if (!pix) {
    console.log('  (nenhum campo `pix` na resposta)')
  } else {
    for (const [k, v] of Object.entries(pix)) {
      const texto = String(v ?? '')
      console.log(`  ${k}: ${texto.slice(0, 60)}${texto.length > 60 ? `… (${texto.length} chars)` : ''}`)
    }
    const img = String(pix.qrcode_image ?? '')
    if (img) {
      console.log('')
      console.log(`  qrcode_image e data URI? ${img.startsWith('data:') ? 'SIM' : 'NAO — o adaptador supoe que sim'}`)
    }
  }
  console.log('')
  return registrar('resposta crua lida', true, pix ? 'campo `pix` presente' : 'sem campo `pix`')
}

/** 9. Limpeza, so quando pedida. */
async function cancelar(fatura, rotulo) {
  const r = await post(`/cobrancas/faturas/${fatura.id}/cancelar`, {})
  return registrar(`cancelar ${rotulo}`, r.status < 300,
    r.status < 300 ? `fatura ${fatura.id} cancelada na Efi e aqui` : `HTTP ${r.status} ${r.json?.message ?? ''}`)
}

// ─── Percurso ──────────────────────────────────────────────────────────

async function main() {
  console.log('')
  console.log(`EXERCICIO DA EFI — empresa ${TENANT}, ${BASE}`)
  console.log('')

  const email = await autenticar()
  console.log(`autenticado como ${email}`)
  console.log('')

  await testarConexao()
  if (SO_CONEXAO) return resumo()

  await conferirCentavos()

  const clientId = await garantirCliente()
  if (!clientId) return resumo()

  const [fBoleto, fPix] = await garantirFaturas(clientId, 2)

  await emitir(fBoleto, 'boleto')
  await consultar(fBoleto, 'boleto')

  await emitir(fPix, 'pix')
  await consultar(fPix, 'PIX')

  if (CRU) await lerRespostaCrua(fPix)

  if (CARNE) await emitirCarne(clientId)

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
