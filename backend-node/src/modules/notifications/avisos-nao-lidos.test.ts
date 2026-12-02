import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O CRACHA E A LISTA TEM DE CONCORDAR SOBRE O QUE E "NAO LIDO".
 *
 * ─── O defeito que este arquivo trava ─────────────────────────────────
 *
 * Medido em producao em 09/10/2026, na empresa 66: `/notifications/unread-count`
 * dizia **12**, a tela mostrava **4**, e o botao "Marcar 12 como lida(s)"
 * marcava 4 e dava a tarefa por encerrada. Nao havia erro em lugar nenhum.
 *
 * A causa: a contagem olhava a TABELA e a tela filtrava a mao a PAGINA que
 * tinha baixado (20 linhas de 35). Oito avisos nao lidos ficavam invisiveis e
 * nenhuma acao da tela os alcancava. O sino novo da barra superior repetiu o
 * mesmo erro na primeira versao — e la era pior, porque a contagem parcial
 * SOBRESCREVIA o cracha: ele caia de 12 para 4 ao abrir o painel.
 *
 * ─── Por que o teste e pela ROTA ──────────────────────────────────────
 *
 * Chamar a funcao de filtro direto provaria a regra e nao a porta
 * ([[testar-a-regra-nao-testa-a-porta]]). O defeito vivia justamente no
 * caminho: o parametro `nao_lidas` nao existia, e `?status=pendente` — o
 * unico filtro que havia — deixa de fora os avisos `enviado`, que a contagem
 * inclui. So a requisicao prova que o filtro CHEGA ao banco.
 *
 * ─── Por que nao se afirma contagem absoluta ──────────────────────────
 *
 * A empresa de teste e compartilhada entre arquivos; afirmar "tem 3" deixaria
 * outros vermelhos no dia em que alguem semeasse mais um aviso
 * ([[teste-nao-limpa-dado-compartilhado]]). As afirmacoes sao sobre os avisos
 * DESTE arquivo, marcados, e sobre a COERENCIA entre as duas rotas.
 */

let api: ApiDeTeste
let tenantA: number
const criados: bigint[] = []

/** Marca que so existe aqui — ver o cabecalho. */
const MARCA = 'ZQAVISO'

async function semear(status: string, assunto: string): Promise<bigint> {
  const agora = new Date()
  const n = await prisma.notifications.create({
    data: {
      tenant_id: BigInt(tenantA),
      tipo: 'sistema',
      canal: 'sistema',
      assunto: `${assunto} ${MARCA}`,
      mensagem: `aviso de teste ${MARCA}`,
      status,
      created_at: agora,
    },
    select: { id: true },
  })
  criados.push(n.id)
  return n.id
}

async function listar(params: string) {
  const r = await api.get(`/api/notifications?${params}`)
  expect(r.status, `lista devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
  return {
    itens: r.json.data as Array<{ id: string | number; status: string; assunto: string }>,
    total: Number((r.json.meta as { total: number }).total),
  }
}

async function contar(): Promise<number> {
  const r = await api.get('/api/notifications/unread-count')
  expect(r.status).toBe(200)
  return Number((r.json.data as { unread: number }).unread)
}

const meus = <T extends { assunto: string }>(itens: T[]) =>
  itens.filter((n) => n.assunto?.includes(MARCA))

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()

  // Os tres estados que existem. `enviado` e o que o filtro antigo perdia:
  // o aviso SAIU, e sair nao e alguem ter lido.
  await semear('pendente', 'Contrato #1 assinado')
  await semear('enviado', 'Contrato #2 assinado')
  await semear('lido', 'Contrato #3 assinado')
})

afterAll(async () => {
  if (criados.length) {
    await prisma.notifications.deleteMany({ where: { id: { in: criados } } })
  }
})

describe('avisos nao lidos', () => {
  it('nao_lidas=1 traz pendente E enviado, e deixa lido de fora', async () => {
    const { itens } = await listar('nao_lidas=1&per_page=1000')
    const nossos = meus(itens)
    const estados = nossos.map((n) => n.status).sort()
    expect(estados).toEqual(['enviado', 'pendente'])
  })

  it('o total do filtro e a contagem do cracha sao o MESMO numero', async () => {
    // A afirmacao central. Se as duas rotas divergirem na definicao de "nao
    // lido" — por um status novo, por um `<> lido` de um lado e um `IN` do
    // outro —, este numero deixa de bater e o defeito aparece aqui, e nao na
    // tela de quem opera.
    const { total } = await listar('nao_lidas=1&per_page=1000')
    expect(total).toBe(await contar())
  })

  /**
   * O defeito EXATO, replantado: a primeira pagina nao e a resposta.
   *
   * Com `per_page` pequeno, filtrar a mao o que veio na mao devolve menos do
   * que existe. O `meta.total` tem de continuar dizendo quantos sao, mesmo
   * trazendo poucos — e a pagina cheia tem de alcancar todos eles.
   */
  it('o total nao encolhe quando a pagina e pequena', async () => {
    const curta = await listar('nao_lidas=1&per_page=1')
    const inteira = await listar('nao_lidas=1&per_page=1000')
    expect(curta.itens.length).toBe(1)
    expect(curta.total).toBe(inteira.total)
    expect(meus(inteira.itens).length).toBe(2)
  })

  it('sem o filtro, o lido continua na lista', async () => {
    const { itens } = await listar('per_page=1000')
    expect(meus(itens).map((n) => n.status).sort()).toEqual(['enviado', 'lido', 'pendente'])
  })

  it('marcar lida tira o aviso do filtro e desconta do cracha', async () => {
    const antes = await contar()
    const { itens } = await listar('nao_lidas=1&per_page=1000')
    const alvo = meus(itens)[0]
    expect(alvo, 'nenhum aviso deste arquivo estava nao lido').toBeTruthy()

    const r = await api.post(`/api/notifications/${alvo.id}/read`, {})
    expect(r.status, `marcar lida devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)

    expect(await contar()).toBe(antes - 1)
    const depois = await listar('nao_lidas=1&per_page=1000')
    expect(depois.itens.some((n) => String(n.id) === String(alvo.id))).toBe(false)
  })
})
