import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { hojeComoDia } from '../../core/dates.js'
import { temComoPagar, type FaturaEmCobranca } from './dunning.worker.js'

/**
 * A REGUA NAO COBRA O QUE NINGUEM CONSEGUE PAGAR.
 *
 * ─── O defeito, medido em producao em 31/08/2026 ─────────────────────
 *
 * A empresa 2 tinha 92 faturas pendentes e 63 SEM cobranca no gateway, todas
 * vencendo em 10/09, com a regua marcada para o primeiro toque em 07/09. As
 * sete mensagens da regua terminam em `{link}`; o link abre a pagina publica
 * da fatura, e sem cobranca emitida aquela pagina nao tem PIX, nem boleto, nem
 * linha digitavel.
 *
 * O cliente receberia "pague por aqui", clicaria, e nao acharia como pagar.
 *
 * ─── Por que a emissao nao resolvia isto sozinha ─────────────────────
 *
 * `emitir-cobrancas` roda todo dia e vai preenchendo a fila, mas duas das
 * falhas medidas naquele dia eram PERMANENTES — "Cliente sem CPF/CNPJ" e
 * "CPF/CNPJ invalido". Nenhuma retentativa as resolve, e sem esta guarda esses
 * clientes seriam cobrados para sempre por algo que nunca teve como ser pago.
 */

const MARCA = 'TESTE_SEM_COMO_PAGAR'

let api: ApiDeTeste
let tenantId: bigint
let regraId: bigint
let clienteId: bigint
let passoId: bigint
const faturas: bigint[] = []

/** Vence hoje — casa com o passo de offset 0 criado abaixo. */
async function criarFatura(meio: Record<string, string> = {}): Promise<bigint> {
  const f = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: clienteId, valor: 99.9,
      status: 'pendente', vencimento: hojeComoDia(),
      created_at: new Date(), updated_at: new Date(),
      ...meio,
    },
  })
  faturas.push(f.id)
  return f.id
}

/** Quantos passos DESTA suite a regua dispararia hoje para a fatura informada. */
async function passosPara(fid: bigint): Promise<number> {
  const r = await api.post('/api/dunning/run', { dry_run: true })
  expect(r.status).toBe(200)
  const detalhes: Array<{ invoice_id: number; step_id: number }> = r.json.data.detalhes ?? []
  return detalhes.filter((x) => x.invoice_id === Number(fid) && x.step_id === Number(passoId)).length
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())

  const cliente = await prisma.clients.findFirst({ where: { tenant_id: tenantId }, select: { id: true } })
  if (!cliente) throw new Error('sem cliente no tenant — rode o seed de demonstracao')
  clienteId = cliente.id

  const regra = await prisma.dunning_rules.create({
    data: {
      tenant_id: tenantId, nome: MARCA, descricao: 'regra criada por teste',
      ativo: 1, is_default: 0, created_at: new Date(), updated_at: new Date(),
    },
  })
  regraId = regra.id

  const passo = await prisma.dunning_steps.create({
    data: {
      tenant_id: tenantId, dunning_rule_id: regraId, ordem: 700,
      dias_offset: 0, canal: 'whatsapp', acao: 'notificar',
      assunto: MARCA, mensagem: MARCA + ' · pague por aqui: {link}',
      ativo: 1, created_at: new Date(), updated_at: new Date(),
    },
  })
  passoId = passo.id
})

afterAll(async () => {
  if (faturas.length) {
    await prisma.dunning_executions.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.whatsapp_queue.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.invoices.deleteMany({ where: { id: { in: faturas } } })
  }
  await prisma.dunning_steps.deleteMany({ where: { dunning_rule_id: regraId } })
  await prisma.dunning_rules.delete({ where: { id: regraId } }).catch(() => {})
  await api.encerrar()
})

describe('temComoPagar — o predicado', () => {
  const base: FaturaEmCobranca = {
    id: 1n, valor: 10, vencimento: hojeComoDia(), client_id: 1n,
    client_nome: null, client_telefone: null, client_whatsapp: null, client_email: null,
    provider_id: null, link_boleto: null, linha_digitavel: null, qr_code: null, pdf: null,
    tem_link_de_pagamento: false,
  }

  it('fatura sem nenhum meio nao pode ser cobrada', () => {
    expect(temComoPagar(base)).toBe(false)
  })

  it('cada meio que o portal mostra basta sozinho', () => {
    // A lista espelha `meios` em fatura-publica.routes.ts. Se um meio novo
    // entrar la e nao aqui, a regua volta a prometer o que a pagina nao tem.
    expect(temComoPagar({ ...base, provider_id: 'pay_123' }), 'provider_id').toBe(true)
    expect(temComoPagar({ ...base, link_boleto: 'https://x/y' }), 'link_boleto').toBe(true)
    expect(temComoPagar({ ...base, linha_digitavel: '00190000090' }), 'linha_digitavel').toBe(true)
    expect(temComoPagar({ ...base, qr_code: '00020126' }), 'pix copia-e-cola').toBe(true)
    expect(temComoPagar({ ...base, pdf: 'https://x/y.pdf' }), 'pdf').toBe(true)
    expect(temComoPagar({ ...base, tem_link_de_pagamento: true }), 'payment_links').toBe(true)
  })

  it('string vazia ou so espaco nao conta como meio de pagamento', () => {
    // A emissao trata '' como ausencia (`OR provider_id = ''` na consulta dela).
    // Aceitar vazio aqui deixaria passar exatamente a fatura que ela ainda vai
    // emitir — a que mais precisa ser poupada da regua.
    expect(temComoPagar({ ...base, provider_id: '' })).toBe(false)
    expect(temComoPagar({ ...base, linha_digitavel: '   ' })).toBe(false)
  })
})

describe('regua de cobranca — fatura sem como pagar', () => {
  it('NAO cobra a fatura que nao tem PIX, boleto nem linha digitavel', async () => {
    const fid = await criarFatura()
    expect(await passosPara(fid), 'fatura impagavel nao pode acionar passo nenhum').toBe(0)
  })

  it('cobra normalmente a fatura que tem como ser paga', async () => {
    // O outro lado da guarda. Sem este teste, uma condicao invertida — ou uma
    // que recusasse tudo — passaria verde, e a regua pararia de cobrar todo
    // mundo: falha silenciosa e muito pior que a que esta suite corrige.
    const fid = await criarFatura({ linha_digitavel: MARCA + '-LINHA' })
    expect(await passosPara(fid), 'fatura com linha digitavel deveria ser cobrada').toBe(1)
  })

  it('conta as recusadas em sem_como_pagar, em vez de simplesmente sumir com elas', async () => {
    // A recusa nao pode ser silenciosa: trocar "o cliente recebe promessa
    // falsa" por "ninguem fica sabendo" seria mudar o defeito de esconderijo.
    await criarFatura()
    const r = await api.post('/api/dunning/run', { dry_run: true })
    expect(r.json.data.sem_como_pagar).toBeGreaterThanOrEqual(1)
  })

  it('a recusa NAO grava execucao — o passo tem de continuar possivel amanha', async () => {
    // Gravar marcaria o par (fatura, passo) como ja executado, e
    // `carregarJaExecutados` impediria a repeticao: o passo nunca mais sairia,
    // nem depois de a cobranca ser emitida.
    const fid = await criarFatura()
    await api.post('/api/dunning/run', { dry_run: false })
    const execucoes = await prisma.dunning_executions.count({ where: { invoice_id: fid } })
    expect(execucoes, 'recusa de hoje nao pode fechar a porta para sempre').toBe(0)
  })

  it('a recusa NAO cria o token publico da fatura', async () => {
    // `montarVariaveis` grava o token sob demanda. Criar porta de entrada para
    // uma cobranca que nao vai sair e abrir acesso que ninguem pediu.
    const fid = await criarFatura()
    await api.post('/api/dunning/run', { dry_run: false })
    const f = await prisma.invoices.findUnique({ where: { id: fid }, select: { token_publico: true } })
    expect(f?.token_publico ?? null).toBeNull()
  })

  // ─── Por que NAO ha um teste sobre a fila de WhatsApp ────────────────
  //
  // Houve um, e ele foi removido no mesmo dia em que nasceu: exercitado contra
  // o defeito replantado, ele passou VERDE. A empresa de teste nao tem
  // integracao de WhatsApp ativa, entao `acaoWhatsApp` sai em
  // `sem_integracao_whatsapp` antes de enfileirar — a fila fica vazia com ou
  // sem a guarda, e a afirmacao nao media nada.
  //
  // Teste que passa com o defeito de volta e indistinguivel de teste
  // satisfeito, que e a cegueira que este projeto ja pegou quatro vezes. Que
  // nada acontece esta provado pelos dois de cima (nenhuma execucao gravada,
  // nenhum token criado), e esses reprovam quando a guarda sai.
})
