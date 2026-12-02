/**
 * O exercicio da Cora contra a API DE VERDADE — em stage, com cliente inventado.
 *
 * ─── O que ele existe para provar ─────────────────────────────────────
 *
 * O adaptador da Cora esta escrito desde 23/08/2026, com 23 testes, e nasce
 * marcado `exercitado: false` no registro. Esse campo separa duas perguntas
 * que `implementado` respondia junto: "existe codigo?" e "esse codigo
 * funciona?". Um adaptador provado so sobre cliente FALSO tem a traducao
 * conferida (status, centavos, datas, carne) e o resto no papel — se a Cora
 * chamar `charge_id` de outra coisa, os 23 testes seguem verdes e a emissao
 * falha no dia em que um cliente real for cobrado.
 *
 * Este script e o que faz `exercitado` poder virar `true`. Ele nao substitui
 * os testes: eles provam a REGRA, ele prova a PORTA — a licao da v6.8.34, em
 * que 17 testes verdes conviveram com um modulo que ninguem conseguia abrir.
 *
 * ─── As duas travas, e por que sao duas ───────────────────────────────
 *
 * 1. `exigirSandbox` pergunta a `tenants.ambiente`. Nasceu do acidente de
 *    28/08/2026, em que um script de simulacao rodou contra a empresa real e
 *    32 clientes — inclusive uma prefeitura — receberam boleto de um valor que
 *    ninguem negociou.
 *
 * 2. `exigirStage` pergunta a CREDENCIAL. E ela nao e redundante com a
 *    primeira, porque as duas respondem a perguntas diferentes:
 *
 *      sandbox   -> "posso inventar dado nesta empresa?"
 *      stage     -> "esta cobranca vai virar boleto no mundo?"
 *
 *    Uma empresa de teste com credencial de PRODUCAO registra boleto de
 *    verdade. E esse e o estado padrao: `carregarConfigCora` trata `url` em
 *    branco como PRODUCAO, que foi o defeito corrigido em 15/09/2026 — ate
 *    aquele dia a tela nao tinha nem campo para apontar o stage. Sem esta
 *    trava, o exercicio faria exatamente o que ele existe para evitar.
 *
 * ─── Por que o cliente e criado AQUI, e pela API ──────────────────────
 *
 * Instrucao do dono em 16/09/2026: emitir, consultar ou cancelar so com
 * cliente ficticio criado no proprio percurso. O motivo e estrutural: a Cora
 * nao tem cadastro de cliente no gateway — `garantirPagador` devolve o proprio
 * CPF/CNPJ como id, e o pagador vai NO CORPO de cada fatura. Entao o documento
 * que estiver no cadastro do RASTOR e o documento contra o qual o boleto e
 * registrado no banco. Reaproveitar cadastro que ja estava la e registrar
 * cobranca no CPF de alguem.
 *
 * E pela API, nunca por SQL: escrever direto no banco pularia validacao,
 * escopo de empresa e normalizacao — e nao provaria a porta, que e justamente
 * o que este script existe para provar.
 *
 * ─── Idempotente ──────────────────────────────────────────────────────
 *
 * O cliente e procurado pelo CPF antes de criado, e fatura ja emitida (com
 * `provider_id`) nao e reemitida — reemitir criaria um SEGUNDO boleto para a
 * mesma fatura, que e o que o `Idempotency-Key` da Cora existe para impedir.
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
 *   docker exec rastor-api node /app/scripts/exercicio-cora.mjs
 *   docker exec rastor-api node /app/scripts/exercicio-cora.mjs --so-conexao
 *   docker exec rastor-api node /app/scripts/exercicio-cora.mjs --cancelar
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { carregarConfigCora } from '../dist/services/billing/cora/cora-config.js'
import { exigirSandbox } from './exigir-sandbox.mjs'
import { cpfComDigitos } from '../prisma/documento-ficticio.mjs'

/**
 * A empresa NAO tem padrao, e isso e a decisao mais importante deste arquivo.
 *
 * Os outros scripts caem num padrao razoavel (`?? 1`) porque so inventam dado
 * DENTRO do RASTOR. Este alcanca um banco: cada emissao vira boleto registrado
 * no mundo, com link vivo. E o acidente de 28/08/2026 foi causado exatamente
 * por um padrao — `BASE_TENANT ?? 2` apontava para a empresa real, e quem
 * rodasse sem variavel cobrava 32 clientes de verdade.
 *
 * Padrao nenhum e melhor que padrao bom: obriga quem roda a dizer, em voz
 * alta, em que empresa isso vai acontecer. As duas travas abaixo continuam
 * valendo — esta so garante que ninguem chegue nelas por engano.
 */
const TENANT = Number(process.env.BASE_TENANT ?? NaN)
if (!Number.isInteger(TENANT)) {
  console.error('')
  console.error('  Diga a empresa. Este script EMITE COBRANCA de verdade:')
  console.error('')
  console.error('    BASE_TENANT=62 node /app/scripts/exercicio-cora.mjs')
  console.error('')
  console.error('  Ela precisa estar marcada como sandbox em tenants.ambiente,')
  console.error('  e a credencial da Cora precisa apontar para o stage.')
  console.error('')
  process.exit(1)
}

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_CONEXAO = process.argv.includes('--so-conexao')
const CANCELAR = process.argv.includes('--cancelar')

/**
 * O pagador ficticio.
 *
 * O CPF sai de `cpfComDigitos`, que calcula os digitos verificadores. Nao e
 * capricho: desde a v6.8.39 o cadastro RECUSA documento que nao fecha, e a
 * emissao PULA a fatura cujo cliente o gateway recusaria. Um CPF inventado a
 * mao faria o script morrer no passo 2 por um motivo que nao tem nada a ver
 * com a Cora.
 *
 * Os nove digitos-base sao fixos (e nao sorteados) para o script ser
 * idempotente: sorteando, cada rodada criaria um cliente novo.
 *
 * E NAO sao `529982247`, que e o CPF de exemplo mais usado do Brasil. A
 * primeira versao deste script usava, e bateu num cliente que ja estava na
 * empresa 62 — "CLIENTE DUPLICADO DE PROPOSITO", de outro percurso, em
 * 08/09/2026. Reaproveita-lo violaria a regra que este script existe para
 * cumprir: o pagador tem de ser criado AQUI, e nao herdado de exercicio
 * alheio, senao nao se sabe o que ha no cadastro que vai para o boleto.
 */
const PAGADOR = {
  base9: '318742069',
  nome: 'CLIENTE FICTICIO EXERCICIO CORA',
  cidade: 'PRESIDENTE PRUDENTE',
  estado: 'SP',
}

/**
 * R$ 10,01, e o centavo do fim nao e enfeite.
 *
 * A Cora conta em CENTAVOS INTEIROS (R$ 10,01 = 1001) e o RASTOR guarda reais
 * decimais, entao a conversao mora no adaptador — e o Mercado Pago, vizinho de
 * pasta, conta em REAIS. Errar o lado cobra cem vezes o valor.
 *
 * Este valor e o que denuncia o erro classico: `10.01 * 100` da
 * 1000.9999999999999 em ponto flutuante. `Math.round` devolve 1001 (certo) e
 * `Math.trunc` devolve 1000 (errado por um centavo, e silencioso). Um valor
 * redondo como R$ 10,00 passaria nos dois e nao provaria nada.
 */
const VALOR = 10.01
const CENTAVOS_ESPERADOS = 1001

// ─── HTTP ──────────────────────────────────────────────────────────────

let TOKEN = ''

async function autenticar() {
  // As duas travas vivem AQUI, e nao no `main`, porque nenhuma escrita
  // acontece sem token: travar antes de o token existir cobre o script
  // inteiro, sem depender de alguem lembrar de conferir cada POST. E a mesma
  // posicao que `fluxo-simulado.mjs` usa, e `simulacao-so-em-sandbox.test.ts`
  // cobra essa ordem lendo o arquivo.
  await exigirSandbox(prisma, TENANT, 'emitir cobranca de verdade contra a API da Cora')
  await exigirStage()

  const admin = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  if (!admin) throw new Error(`a empresa ${TENANT} nao tem admin ativo`)

  // O token e CUNHADO, e nao obtido por `POST /auth/login`.
  //
  // Nao e atalho: os dois admins da empresa 62 tem 2FA ligado, entao o login
  // por senha devolve um DESAFIO em vez do token, e o segundo passo exige o
  // codigo do celular de uma pessoa. Um script nao tem como responder isso.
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
const get = (c) => chamar('GET', c)
const post = (c, b) => chamar('POST', c, b)

// ─── Relatorio ─────────────────────────────────────────────────────────

const passos = []
function registrar(rotulo, ok, detalhe) {
  passos.push({ rotulo, ok, detalhe })
  console.log(`  ${ok ? 'OK  ' : 'FALHA'}  ${rotulo}${detalhe ? ' — ' + detalhe : ''}`)
  return ok
}

// ─── Trava 2: a credencial tem de ser de STAGE ─────────────────────────

/**
 * Recusa e ENCERRA se a cobranca fosse sair de verdade.
 *
 * Falha FECHADA, pelo mesmo criterio de `exigirSandbox`: credencial ausente,
 * incompleta ou ilegivel tambem recusa. Uma trava que em duvida deixa passar e
 * uma trava que nao existe justamente no ambiente meio configurado, que e onde
 * o acidente acontece.
 */
async function exigirStage() {
  let cfg
  try {
    cfg = await carregarConfigCora(BigInt(TENANT))
  } catch (e) {
    recusar([`Nao consegui ler a credencial da Cora: ${e.message.split('\n')[0]}`])
  }

  if (!cfg) {
    recusar([
      'A empresa nao tem credencial de Cora utilizavel.',
      '',
      '`carregarConfigCora` exige os TRES campos e devolve null se faltar um,',
      'ou se o certificado/chave nao parecer PEM (sem -----BEGIN/-----END).',
      'Client ID sozinho nao autentica: a Integracao Direta e mTLS, e a Cora',
      'responde 401 — que NAO quer dizer "client_id errado".',
      '',
      'Configure em Empresas > editar > Integracoes - Pagamento, e use o botao',
      '"Salvar gateway" (o de baixo; o "Salvar" do topo grava so a empresa).',
    ])
  }

  if (!cfg.stage) {
    recusar([
      `A credencial da empresa ${TENANT} aponta para PRODUCAO.`,
      `  url gravada: ${cfg.baseUrl ? cfg.baseUrl : '(em branco — e em branco vale PRODUCAO)'}`,
      '',
      'Emitir daqui registraria boleto de verdade, com link vivo, contra o',
      'CPF que estiver no cadastro. Nao ha desfazer: a cobranca passa a',
      'existir no banco no instante em que a Cora responde.',
      '',
      'Para exercitar, grave a URL de stage no campo "URL da API":',
      '',
      '  https://matls-clients.api.stage.cora.com.br',
      '',
      'E lembre que o certificado de stage e um par DISTINTO: o de producao',
      'nao serve la, e a falha aparece como handshake, nao como credencial.',
    ])
  }

  console.log(`stage confirmado: ${cfg.baseUrl || 'https://matls-clients.api.stage.cora.com.br'}`)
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
  return registrar('conexao com a Cora', ok,
    ok ? (r.json?.data?.mensagem ?? r.json?.message ?? '') : `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 200)}`)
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
    email: 'exercicio-cora@example.invalid',
    whatsapp: '18999990001',
    // O boleto da Cora exige endereco COMPLETO. Faltando um campo ela recusa
    // listando os seis, sem dizer qual — entao vao todos preenchidos.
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

  // A procura compara SO OS DIGITOS, como o indice unico da v6.8.20.
  //
  // `findFirst({ cpf_cnpj })` faz igualdade exata, e o cadastro guarda o que
  // foi digitado: `529.982.247-25` e `52998224725` sao a mesma pessoa e textos
  // diferentes. A primeira versao deste script procurava exato, nao achava, e
  // caia num 422 do indice — descobrindo pela recusa aquilo que a consulta
  // deveria ter respondido antes. `regexp_replace` existe nos dois dialetos.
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
 * ─── Por que a procura NAO e pela descricao ───────────────────────────
 *
 * A primeira versao criava a fatura com `descricao: 'Exercicio Cora — boleto'`
 * e procurava por ela para ser idempotente. **A descricao nunca chegava ao
 * banco:** o `createSchema` de `POST /invoices` nao declara esse campo, e
 * `z.object` REMOVE chave desconhecida em vez de recusar — resposta 200, campo
 * descartado em silencio. E a familia da v6.8.50.
 *
 * O efeito era o oposto de idempotente: a procura nunca casava e cada rodada
 * criava duas faturas novas. Sobraram quatro na empresa 62 antes de isto ser
 * notado, e so foram notadas porque o banco foi conferido — o resumo do script
 * dizia OK nas duas vezes.
 *
 * A procura passa a ser por CLIENTE + VALOR, que sao os dois campos que o
 * `createSchema` realmente aceita. O cliente e ficticio e exclusivo deste
 * script, entao nao ha como colher fatura de outra origem.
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

/** 4. A emissao — e o unico passo que alcanca a Cora de forma irreversivel. */
async function emitir(fatura, meio) {
  if (fatura.jaEmitida) {
    return registrar(`emitir ${meio}`, true, `fatura ${fatura.id} ja emitida — nao reemito (evita segundo boleto)`)
  }

  // `enviar: false` de proposito. O que se testa aqui e o GATEWAY, e nao a
  // regua: mandar e-mail e WhatsApp a cada rodada do exercicio e ruido, e
  // ruido de canal que fala com cliente e o que ensina a ignorar o canal.
  const r = await post(`/cobrancas/faturas/${fatura.id}/emitir`, { meio, enviar: false })
  if (r.status >= 300) {
    return registrar(`emitir ${meio}`, false, `HTTP ${r.status} ${r.json?.message ?? JSON.stringify(r.json).slice(0, 300)}`)
  }

  // O que a EMISSAO devolveu nao basta: o que vale e o que ficou GRAVADO, e
  // e por isso que a conferencia vai ao banco. Uma resposta pode ecoar o que
  // foi enviado sem ter persistido nada, e seria o mesmo verde (v6.8.50).
  const gravada = await prisma.invoices.findFirst({
    where: { id: BigInt(fatura.id) },
    select: { provider: true, provider_id: true, linha_digitavel: true, qr_code: true, link_boleto: true },
  })

  const detalhes = []
  if (gravada?.provider_id) detalhes.push(`id ${gravada.provider_id}`)
  if (gravada?.linha_digitavel) detalhes.push('linha digitavel')
  if (gravada?.link_boleto) detalhes.push('PDF do boleto')
  if (gravada?.qr_code) detalhes.push('copia-e-cola PIX')

  // ─── Emitir "pix" e nao sair PIX e uma FALHA, e nao um detalhe ───────
  //
  // A primeira versao deste script relatava OK e listava "linha digitavel
  // gravada" para uma emissao PIX que nao produziu PIX nenhum. Alarme que
  // aprova o que nao aconteceu e pior que alarme nenhum: ele ensina a
  // confiar no resumo em vez de olhar o banco.
  //
  // Medido em 16/09/2026: a Cora de stage devolve `pix: { emv: null }` —
  // a conta nao tem chave PIX registrada. O adaptador acerta ao nao gravar
  // nada (inventar seria pior); quem erra e um relatorio que chama isso de
  // sucesso.
  if (meio === 'pix' && !gravada?.qr_code) {
    return registrar(`emitir ${meio}`, false,
      `cobranca criada (${detalhes.join(', ') || 'sem dados de pagamento'}), mas SEM PIX — a Cora devolveu emv nulo`)
  }
  if (meio === 'boleto' && !gravada?.linha_digitavel) {
    return registrar(`emitir ${meio}`, false, 'cobranca criada, mas SEM linha digitavel')
  }

  return registrar(`emitir ${meio}`, true, detalhes.join(', ') || 'emitida')
}

/**
 * 5. A conferencia dos centavos.
 *
 * Nao basta "emitiu": um valor cem vezes maior tambem emite. Aqui se compara o
 * que o RASTOR guarda (reais decimais) com o que o adaptador manda a Cora
 * (centavos inteiros), pela MESMA funcao que ele usa.
 */
async function conferirCentavos() {
  const { emCentavos } = await import('../dist/services/billing/cora/cora-cliente.js')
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

/** 7. Limpeza, so quando pedida. */
async function cancelar(fatura, rotulo) {
  const r = await post(`/cobrancas/faturas/${fatura.id}/cancelar`, {})
  return registrar(`cancelar ${rotulo}`, r.status < 300,
    r.status < 300 ? `fatura ${fatura.id} cancelada na Cora e aqui` : `HTTP ${r.status} ${r.json?.message ?? ''}`)
}

// ─── Percurso ──────────────────────────────────────────────────────────

async function main() {
  console.log('')
  console.log(`EXERCICIO DA CORA — empresa ${TENANT}, ${BASE}`)
  console.log('')

  // `autenticar` faz as duas travas antes de cunhar o token — ver o comentario
  // la. Nada e escrito ate aqui.
  const email = await autenticar()
  console.log(`autenticado como ${email}`)
  console.log('')

  await testarConexao()
  if (SO_CONEXAO) return resumo()

  await conferirCentavos()

  const clientId = await garantirCliente()
  if (!clientId) return resumo()

  const [fBoleto, fPix] = await garantirFaturas(clientId)

  await emitir(fBoleto, 'boleto')
  await consultar(fBoleto, 'boleto')

  await emitir(fPix, 'pix')
  await consultar(fPix, 'PIX')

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
  if (ok === passos.length && passos.length > 3) {
    console.log('')
    console.log('  Emissao, consulta e webhook provados contra a API real em 16/09/2026')
    console.log('  (`exercitado: true` no registro). O que este roteiro NAO cobre:')
    console.log('')
    console.log('    PIX ....... a conta precisa de uma chave Pix cadastrada; sem ela a')
    console.log('                Cora devolve `pix: { emv: null }` e nao gera QR Code.')
    console.log('    PRODUCAO .. isto e stage. O par certificado+chave e outro, e a')
    console.log('                cobranca passa a ser real.')
  }
  console.log('')
  process.exit(passos.every((p) => p.ok) ? 0 : 1)
}

main()
  .catch((e) => { console.error('\n  ERRO:', e.message, '\n'); process.exit(1) })
  .finally(() => prisma.$disconnect())
