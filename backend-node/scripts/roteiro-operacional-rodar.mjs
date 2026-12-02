/**
 * Os dez atos do roteiro operacional, na ordem do NEGOCIO.
 *
 * Cada ato e feito por quem o faria na empresa de verdade — vendedor vende,
 * gestao monta, tecnico instala, financeiro cobra. Nao e detalhe de estilo: a
 * pergunta que este arquivo responde e "cada perfil consegue fazer o trabalho
 * dele?", e um roteiro todo feito pelo admin responderia "sim" mesmo com todos
 * os outros trancados do lado de fora.
 *
 * So roda na empresa 66 (TESTE GERAL). Ver o cabecalho de
 * `roteiro-operacional.mjs`.
 */
import { chamar, entrar, cofre, registrar, passos, MARCA, BASE } from './roteiro-operacional.mjs'

const hoje = new Date().toISOString().slice(0, 10)

/**
 * CPF com digito verificador de verdade.
 *
 * A primeira versao deste roteiro mandava numero aleatorio e levava 422. Nao
 * era defeito do sistema: `core/documento.ts` confere o digito, e a mensagem
 * que voltou dizia exatamente isso. Gerar o documento certo aqui e o que
 * permite o roteiro seguir ate a fatura — e prova, de passagem, que a recusa
 * anterior era a protecao funcionando.
 */
function cpfValido(base9) {
  const n = String(base9).padStart(9, '0').slice(-9).split('').map(Number)
  const dv = (nums) => {
    const peso = nums.length + 1
    const soma = nums.reduce((acc, d, i) => acc + d * (peso - i), 0)
    const r = (soma * 10) % 11
    return r === 10 ? 0 : r
  }
  const d1 = dv(n)
  const d2 = dv([...n, d1])
  return [...n, d1, d2].join('')
}
const sufixo = String(Date.now()).slice(-6)
const dados = (r) => r.json?.data ?? null
/** O motivo, campo a campo. Um "Dados invalidos." sozinho nao conserta nada. */
const porque = (r) => {
  const e = r.json?.errors
  if (e && typeof e === 'object') {
    return Object.entries(e).map(([campo, msgs]) => `${campo}: ${[].concat(msgs).join('; ')}`).join(' | ')
  }
  return r.json?.message ?? ''
}
const idDe = (r) => dados(r)?.id ?? null

console.log(`roteiro operacional — ${BASE}`)
console.log(`marca desta rodada: ${MARCA}\n`)

const contas = cofre()
const faltando = ['admin', 'vendedor', 'instalador', 'financeiro', 'supervisor', 'suporte']
  .filter((p) => !contas.has(p))
if (faltando.length) throw new Error(`cofre sem os perfis: ${faltando.join(', ')}`)

// ─── ATO 1 — a portaria ────────────────────────────────────────────────
console.log('— ATO 1: cada perfil entra')
const token = {}
for (const perfil of ['admin', 'vendedor', 'instalador', 'financeiro', 'supervisor', 'suporte']) {
  token[perfil] = await entrar(contas.get(perfil))
}

// ─── ATO 2 — as portas fechadas ────────────────────────────────────────
//
// O menu esconde por perfil, mas o menu NAO e a protecao — o 403 e. Um
// instalador que alcanca /clients ve a carteira inteira da empresa.
console.log('\n— ATO 2: as portas que precisam estar fechadas')
const portas = [
  ['instalador', 'GET', '/clients', 403],
  ['instalador', 'GET', '/invoices', 403],
  ['instalador', 'GET', '/service-orders', 200],
  ['vendedor', 'GET', '/invoices', 403],
  ['vendedor', 'GET', '/leads', 200],
  ['vendedor', 'GET', '/clients', 200],
  ['suporte', 'GET', '/support-tickets', 200],
  ['financeiro', 'GET', '/invoices', 200],
]
for (const [perfil, metodo, rota, esperado] of portas) {
  const r = await chamar(metodo, rota, { token: token[perfil] })
  registrar(`${perfil} ${metodo} ${rota} -> ${esperado}`, r.status === esperado, `respondeu ${r.status}`)
}

// ─── ATO 3 — a venda (vendedor) ────────────────────────────────────────
console.log('\n— ATO 3: o vendedor registra a oportunidade')
const lead = await chamar('POST', '/leads', {
  token: token.vendedor,
  corpo: {
    nome: `${MARCA} LEAD`,
    telefone: `44999${sufixo}`,
    email: `lead.${sufixo}@roteiro.local`,
    estagio: 'novo',
    origem: 'indicacao',
  },
})
registrar('vendedor cria lead', lead.status === 201, `HTTP ${lead.status} ${porque(lead)} id ${idDe(lead)}`)
const leadId = idDe(lead)

// ─── ATO 4 — o cliente (vendedor) ──────────────────────────────────────
console.log('\n— ATO 4: a oportunidade vira cliente')
const cliente = await chamar('POST', '/clients', {
  token: token.vendedor,
  corpo: {
    nome: `${MARCA} CLIENTE`,
    tipo_cadastro: 'completo',
    cpf_cnpj: cpfValido(sufixo + '123'),
    telefone: `44999${sufixo}`,
    email: `cliente.${sufixo}@roteiro.local`,
    status: 'ativo',
  },
})
registrar('vendedor cadastra cliente', cliente.status === 201,
  `HTTP ${cliente.status} ${porque(cliente)} id ${idDe(cliente)}`)
const clienteId = idDe(cliente)

// ─── ATO 5 — o estoque (gestao) ────────────────────────────────────────
console.log('\n— ATO 5: a gestao prepara o equipamento')
const rastreador = await chamar('POST', '/devices', {
  token: token.admin,
  corpo: { imei: `86999${sufixo}0001`, modelo: 'ST310U', fabricante: 'SUNTECH' },
})
registrar('admin cadastra rastreador', rastreador.status === 201,
  `HTTP ${rastreador.status} ${porque(rastreador)}`)

const chip = await chamar('POST', '/chips', {
  token: token.admin,
  corpo: { iccid: `8955000000${sufixo}01`, linha: `5544${sufixo}` },
})
registrar('admin cadastra chip', chip.status === 201, `HTTP ${chip.status} ${porque(chip)}`)

const planos = await chamar('GET', '/plans?per_page=5', { token: token.admin })
const planoId = planos.json?.data?.[0]?.id ?? null
registrar('a empresa tem tabela de precos', Boolean(planoId), planoId ? `plano ${planoId}` : 'NENHUM plano cadastrado')

const veiculo = await chamar('POST', '/vehicles', {
  token: token.admin,
  corpo: {
    placa: `RT${sufixo.slice(0, 2)}A${sufixo.slice(2, 4)}`,
    client_id: clienteId,
    marca: 'FIAT', modelo: 'ARGO', ano: '2023', cor: 'PRATA',
    ...(planoId ? { plan_id: planoId } : {}),
  },
})
registrar('admin cadastra a placa com plano', veiculo.status === 201,
  `HTTP ${veiculo.status} ${porque(veiculo)}`)

const ids = {
  device: idDe(rastreador), chip: idDe(chip), vehicle: idDe(veiculo), plano: planoId,
}

// ─── ATO 6 — a ordem de servico (gestao) ───────────────────────────────
console.log('\n— ATO 6: abre a ordem de instalacao')
const instaladores = await chamar('GET', '/installers?per_page=50', { token: token.admin })
const lista = instaladores.json?.data ?? []
// ATRIBUIR A ORDEM AO INSTALADOR CERTO — e ele nao e "o primeiro da lista".
//
// Instalador e um CADASTRO; quem abre a ordem no celular e um LOGIN. Os dois
// so se encontram por `installers.user_id`, e cadastro sem esse vinculo produz
// uma ordem que nenhum tecnico consegue abrir: ela nao aparece na lista dele
// (o escopo esconde) e a transmissao responde 404. A primeira rodada deste
// roteiro caiu exatamente nisso — e a tela nao avisa nada.
const semLogin = lista.filter((i) => !i.user_id)
const comLogin = lista.find((i) => i.user_id)
const instaladorId = comLogin?.id ?? null
registrar('ha instalador com LOGIN vinculado', Boolean(instaladorId),
  instaladorId ? `instalador ${instaladorId} (user ${comLogin.user_id})` : 'nenhum instalador tem login')
registrar('todo instalador cadastrado tem login', semLogin.length === 0,
  semLogin.length
    ? `${semLogin.length} sem vinculo: ${semLogin.map((i) => `${i.id}/${i.nome}`).join(', ')} — ordem atribuida a eles nao abre no celular`
    : 'todos vinculados')

const os = await chamar('POST', '/service-orders', {
  token: token.admin,
  corpo: {
    client_id: clienteId,
    vehicle_id: ids.vehicle,
    tipo_servico: 'instalacao',
    data_agendada: hoje,
    ...(instaladorId ? { installer_id: instaladorId } : {}),
    descricao_problema: `${MARCA} — instalacao do roteiro`,
  },
})
registrar('admin abre a OS de instalacao', os.status === 201,
  `HTTP ${os.status} ${porque(os)} id ${idDe(os)}`)
const osId = idDe(os)

// ─── ATO 7 — o campo (instalador) ──────────────────────────────────────
console.log('\n— ATO 7: o tecnico no carro')
const minhas = await chamar('GET', '/service-orders?per_page=50', { token: token.instalador })
const achou = (minhas.json?.data ?? []).some((o) => String(o.id) === String(osId))
registrar('o tecnico ENXERGA a ordem dele', achou,
  achou ? `ordem ${osId} na lista` : `ordem ${osId} nao aparece para o instalador`)

const montarPeloTecnico = await chamar('POST', '/vehicle-assembly', {
  token: token.instalador,
  corpo: { vehicle_id: ids.vehicle, device_id: ids.device, chip_id: ids.chip, data_instalacao: hoje },
})
registrar('o tecnico NAO monta o conjunto (quem monta e a gestao)',
  montarPeloTecnico.status === 403, `respondeu ${montarPeloTecnico.status}`)

const montagem = await chamar('POST', '/vehicle-assembly', {
  token: token.admin,
  corpo: {
    vehicle_id: ids.vehicle, device_id: ids.device, chip_id: ids.chip,
    data_instalacao: hoje, service_order_id: osId,
  },
})
registrar('a gestao monta rastreador + chip + placa', montagem.status === 201,
  `HTTP ${montagem.status} ${porque(montagem)}`)

const transmissao = await chamar('POST', `/service-orders/${osId}/transmissao`, { token: token.instalador })
registrar('o tecnico confere a transmissao', transmissao.status === 200,
  `HTTP ${transmissao.status} — status "${dados(transmissao)?.status}" (a 66 e MANUAL: sem_plataforma e o certo)`)

// ─── ATO 8 — o que a empresa exige antes de fechar ─────────────────────
//
// A primeira rodada parou aqui, e a recusa estava CERTA: a 66 pede check-list
// de chegada E de saida, ao menos uma foto e um item de material. Sao
// parametros da EMPRESA, e quem preenche e o tecnico, no carro.
//
// O check-list vai COMPLETO, e nao com meia duzia de itens: a regra conta
// quantos dos 21 foram respondidos, e responder cinco levou
// "incompleto: 5 de 21". A recusa esta certa — o check-list existe para provar
// o estado do veiculo inteiro antes e depois, e meio check-list nao prova nada.
console.log('\n— ATO 8: o tecnico cumpre o que a empresa exige')

const ITENS_CARRO = [
  'farois', 'farois_auxiliares', 'retrovisor_eletrico', 'limpador_parabrisa',
  'limpador_vigia', 'pisca_ld', 'pisca_le', 'lanternas_freio', 'luz_marcha_re',
  'farol_alto', 'travas_eletricas', 'alarme', 'sinal_farois_principais',
  'sinal_farois_auxiliares', 'sinal_luz_painel', 'sinal_pisca_ld', 'sinal_pisca_le',
  'sinal_ar_condicionado', 'carga_bateria', 'vidros_eletricos', 'buzina',
]
const respostas = ITENS_CARRO.map((chave) => ({ chave, status: 1 }))

for (const momento of ['antes', 'depois']) {
  const r = await chamar('POST', `/service-orders/${osId}/checklist`, {
    token: token.instalador,
    corpo: { forma: 'carro', momento, respostas },
  })
  registrar(`tecnico salva o check-list ${momento.toUpperCase()} (${respostas.length} itens)`,
    r.status === 200, `HTTP ${r.status} ${porque(r)}`)
}

const material = await chamar('POST', `/service-orders/${osId}/items`, {
  token: token.instalador,
  corpo: { descricao: 'Chicote de instalacao', valor: 35, quantidade: 1 },
})
registrar('tecnico lanca o material usado', [200, 201].includes(material.status),
  `HTTP ${material.status} ${porque(material)}`)

// A foto vai como multipart, que e como o celular manda. Um PNG de 1x1 basta:
// o que se prova aqui e o CAMINHO do arquivo — receber, validar que e imagem,
// gravar e contar para a regra de conclusao —, nao o conteudo da foto.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)
const envelope = new FormData()
envelope.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'instalacao.png')
const foto = await fetch(`${BASE}/service-orders/${osId}/photos`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token.instalador}`, Accept: 'application/json' },
  body: envelope,
})
registrar('tecnico envia a foto da instalacao', [200, 201].includes(foto.status), `HTTP ${foto.status}`)

// ─── ATO 8b — a conclusao, que vira dinheiro ───────────────────────────
console.log('\n— ATO 8b: concluir a ordem ATIVA a placa')
const fim = await chamar('POST', `/service-orders/${osId}/finish`, {
  token: token.admin,
  corpo: { observacoes: `${MARCA} concluida pelo roteiro` },
})
registrar('admin conclui a ordem', fim.status === 200,
  `HTTP ${fim.status} ${fim.json?.message ?? ''}`)

const montagens = await chamar('GET', `/vehicle-assembly?per_page=100`, { token: token.admin })
const minha = (montagens.json?.data ?? []).find((m) => String(m.vehicle_id) === String(ids.vehicle))
registrar('a placa ficou ATIVADA comercialmente', Boolean(minha?.ativado_em),
  minha?.ativado_em ? `ativado_em ${String(minha.ativado_em).slice(0, 10)}` : 'ativado_em VAZIO — nao vai faturar')

// ─── ATO 9 — a cobranca (financeiro) ───────────────────────────────────
console.log('\n— ATO 9: o financeiro cobra')
// A COBRANCA MENSAL NAO ABRE PARA O FINANCEIRO.
//
// `/automations/*` inteiro exige `admin`, enquanto `/invoices` aceita
// admin E financeiro. Entao quem cobra ve a lista de faturas, cria uma a uma,
// e nao consegue rodar a geracao do mes. Medido, e nao deduzido do codigo.
const gerarPeloFinanceiro = await chamar('POST', '/automations/generate-invoices', { token: token.financeiro })
registrar('o financeiro alcanca a geracao de mensalidades',
  gerarPeloFinanceiro.status !== 403,
  `respondeu ${gerarPeloFinanceiro.status} — /automations exige admin, mas /invoices aceita financeiro`)

const gerar = await chamar('POST', '/automations/generate-invoices', { token: token.admin })
registrar('a geracao de mensalidades roda', [200, 201].includes(gerar.status),
  `HTTP ${gerar.status} ${gerar.json?.message ?? ''}`)

const faturas = await chamar(`GET`, `/invoices?per_page=100`, { token: token.financeiro })
const minhaFatura = (faturas.json?.data ?? []).find((f) => String(f.client_id) === String(clienteId))
registrar('a fatura do cliente novo existe', Boolean(minhaFatura),
  minhaFatura ? `fatura ${minhaFatura.id}, R$ ${minhaFatura.valor}, vence ${String(minhaFatura.data_vencimento).slice(0, 10)}`
    : 'nenhuma fatura para o cliente do roteiro')

// ─── ATO 10 — o painel de quem manda ───────────────────────────────────
console.log('\n— ATO 10: o dono olha o painel')
const painel = await chamar('GET', '/dashboard', { token: token.admin })
registrar('o painel responde', painel.status === 200,
  painel.status === 200 ? `MRR ${dados(painel)?.mrr ?? dados(painel)?.receita_mensal ?? '(campo nao encontrado)'}` : `HTTP ${painel.status}`)

// A comissao nasce na ATIVACAO, e nao na venda — por isso ela e conferida
// aqui, depois da ordem concluida, e nao no ato do vendedor.
const vendedores = await chamar('GET', '/sellers?per_page=10', { token: token.admin })
const vendedor = vendedores.json?.data?.[0] ?? null
if (vendedor) {
  const comissoes = await chamar('GET', `/sellers/${vendedor.id}/commissions?per_page=50`, { token: token.admin })
  registrar('as comissoes do vendedor abrem', comissoes.status === 200,
    `HTTP ${comissoes.status} — ${(comissoes.json?.data ?? []).length} lancamento(s)`)
} else {
  registrar('a empresa tem vendedor cadastrado', false, 'nenhum vendedor em /sellers')
}

// ─── o veredito ────────────────────────────────────────────────────────
const falhas = passos.filter((p) => !p.ok)
console.log(`\n${'='.repeat(64)}`)
console.log(`${passos.length - falhas.length} de ${passos.length} passos ok`)
if (falhas.length) {
  console.log(`\nFALHARAM (${falhas.length}):`)
  for (const f of falhas) console.log(`  - ${f.ato} — ${f.detalhe}`)
}
console.log(`\nrastros desta rodada: lead ${leadId}, cliente ${clienteId}, placa ${ids.vehicle}, OS ${osId}`)
console.log(`marca: ${MARCA}`)
