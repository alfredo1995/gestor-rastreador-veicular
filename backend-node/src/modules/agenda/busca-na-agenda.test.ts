import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * PROCURAR UM COMPROMISSO SEM SABER O DIA.
 *
 * A agenda so sabia responder "o que tem no dia X". Quem recebia a ligacao
 * "quando voces vem?" tinha de abrir dia por dia no seletor de data, e no dia
 * errado a tela diz "Nenhuma OS agendada" — que se le como "nao existe".
 *
 * Este arquivo existe para travar as decisoes que fazem a busca ACHAR o que a
 * pessoa digita, e que falham em SILENCIO quando quebram: sem erro, sem log,
 * so "nada encontrado" para um compromisso que esta marcado.
 *
 *   1. maiuscula    — o cadastro grava "ISABELA", gente digita "isabela"
 *   2. acento       — "JOSE" gravado, "josé" digitado, e o contrario
 *   3. mascara      — telefone "(43) 99988-7766", digitado "43999887766"
 *   4. sem recorte  — a visita de outro mes tem de aparecer; filtrar pelo dia
 *                     da tela devolveria vazio para tudo que nao e hoje
 *   5. sem dia      — ordem sem data agendada NAO e agenda, e fica de fora
 */

let api: ApiDeTeste
let tenantA: number
const ordens: bigint[] = []
const criados: bigint[] = []
const tecnicos: bigint[] = []

/** Um sufixo que so existe neste arquivo: a empresa de teste e compartilhada,
 *  e afirmar contagem absoluta deixaria OUTROS arquivos vermelhos quando
 *  alguem semeasse mais uma ordem. Ver [[teste-nao-limpa-dado-compartilhado]]. */
const MARCA = 'ZQBUSCA'

async function buscar(q: string) {
  const r = await api.get(`/api/agenda/busca?q=${encodeURIComponent(q)}`)
  expect(r.status, `busca devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
  return r.json.data as {
    termo: string
    termo_curto: boolean
    ordens: Array<{ id: string | number; numero_os: string | null; client_nome: string | null }>
    leads: Array<{ id: string | number; nome: string }>
  }
}

const achouOrdem = (lista: Array<{ id: string | number }>, id: bigint) =>
  lista.some((o) => String(o.id) === String(id))

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  const t = BigInt(tenantA)
  const agora = new Date()

  // O cliente: nome com ACENTO e telefone COM MASCARA, que e como o cadastro
  // de verdade grava os dois.
  const cliente = await prisma.clients.create({
    data: {
      tenant_id: t, nome: `JOSÉ ANDRÉ ${MARCA}`, telefone: '(43) 99988-7766',
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  criados.push(cliente.id)

  const tecnico = await prisma.installers.create({
    data: {
      tenant_id: t, nome: `TÉCNICO ${MARCA}`, status: 'ativo',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tecnicos.push(tecnico.id)

  // Tres ordens: uma LONGE no futuro, uma LONGE no passado e uma SEM DIA.
  // As datas distantes sao o ponto do teste — se a busca respeitasse o dia da
  // tela, as duas primeiras sumiriam.
  const base = {
    tenant_id: t, client_id: cliente.id, installer_id: tecnico.id,
    tipo_servico: 'manutencao', status: 'agendada',
    created_at: agora, updated_at: agora,
  }
  const futuro = await prisma.service_orders.create({
    data: {
      ...base, numero_os: `OS-${MARCA}-F`, hora_agendada: '14:30',
      data_agendada: new Date('2030-03-04T00:00:00.000Z'),
      endereco: 'AVENIDA SÃO PAULO, 100',
    },
    select: { id: true },
  })
  const passado = await prisma.service_orders.create({
    data: {
      ...base, numero_os: `OS-${MARCA}-P`, hora_agendada: '08:00',
      data_agendada: new Date('2020-03-04T00:00:00.000Z'),
    },
    select: { id: true },
  })
  const semDia = await prisma.service_orders.create({
    data: { ...base, numero_os: `OS-${MARCA}-S`, status: 'aberta', data_agendada: null },
    select: { id: true },
  })
  ordens.push(futuro.id, passado.id, semDia.id)
})

afterAll(async () => {
  if (ordens.length) await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  if (tecnicos.length) await prisma.installers.deleteMany({ where: { id: { in: tecnicos } } })
  if (criados.length) await prisma.clients.deleteMany({ where: { id: { in: criados } } })
  await api.encerrar()
})

describe('busca na agenda', () => {
  it('acha pelo nome do cliente em MINUSCULAS (o cadastro grava em maiusculas)', async () => {
    const d = await buscar(`josé andré ${MARCA}`.toLowerCase())
    expect(achouOrdem(d.ordens, ordens[0]), 'nome digitado em minusculas nao achou').toBe(true)
  })

  it('acha SEM acento um nome gravado COM acento', async () => {
    const d = await buscar(`jose andre ${MARCA}`)
    expect(achouOrdem(d.ordens, ordens[0]), '"jose" deveria achar "JOSÉ"').toBe(true)
  })

  it('acha com palavras NAO vizinhas ("josé ZQBUSCA" num nome com ANDRÉ no meio)', async () => {
    // Foi este caso que reprovou a primeira versao, que comparava a frase
    // inteira de uma vez: "jose silva" nao e pedaco de "JOSE ANDRE SILVA".
    // Cada palavra e procurada por si, e todas precisam casar.
    const d = await buscar(`josé ${MARCA}`)
    expect(achouOrdem(d.ordens, ordens[0]), 'palavras separadas no nome nao acharam').toBe(true)
  })

  it('exige TODAS as palavras: uma que nao casa derruba o resultado', async () => {
    const d = await buscar(`${MARCA} PALAVRAQUENAOEXISTEAQUI`)
    expect(achouOrdem(d.ordens, ordens[0]), 'a busca ignorou uma das palavras digitadas').toBe(false)
  })

  it('acha pelo telefone SEM mascara (o banco guarda com mascara)', async () => {
    const d = await buscar('43999887766')
    expect(achouOrdem(d.ordens, ordens[0]), 'telefone digitado em digitos nao achou o cadastro mascarado').toBe(true)
  })

  it('acha o telefone COM a mascara — "(43) 99988-7766" e como ele aparece na ficha', async () => {
    const d = await buscar('(43) 99988-7766')
    expect(achouOrdem(d.ordens, ordens[0]), 'telefone com mascara nao achou').toBe(true)
  })

  it('acha pelo numero da OS, pelo endereco e pelo nome do tecnico', async () => {
    expect(achouOrdem((await buscar(`OS-${MARCA}-F`)).ordens, ordens[0])).toBe(true)
    expect(achouOrdem((await buscar('AVENIDA SAO PAULO, 100')).ordens, ordens[0])).toBe(true)
    expect(achouOrdem((await buscar(`tecnico ${MARCA}`)).ordens, ordens[0])).toBe(true)
  })

  it('NAO se prende ao dia da tela: acha a visita de 2030 e a de 2020 na mesma busca', async () => {
    const d = await buscar(MARCA)
    expect(achouOrdem(d.ordens, ordens[0]), 'a visita futura nao veio').toBe(true)
    expect(achouOrdem(d.ordens, ordens[1]), 'a visita passada nao veio').toBe(true)
  })

  it('o que ainda VAI acontecer vem antes do que ja passou', async () => {
    const d = await buscar(MARCA)
    const posFuturo = d.ordens.findIndex((o) => String(o.id) === String(ordens[0]))
    const posPassado = d.ordens.findIndex((o) => String(o.id) === String(ordens[1]))
    expect(posFuturo).toBeGreaterThanOrEqual(0)
    expect(posPassado).toBeGreaterThanOrEqual(0)
    expect(posFuturo, 'quem procura um compromisso quer o PROXIMO primeiro').toBeLessThan(posPassado)
  })

  it('ordem SEM dia marcado nao entra — ela nao esta na agenda', async () => {
    const d = await buscar(MARCA)
    expect(achouOrdem(d.ordens, ordens[2]), 'ordem sem data agendada apareceu na busca da agenda').toBe(false)
  })

  it('com menos de dois caracteres nao despeja a agenda: responde termo_curto', async () => {
    const d = await buscar('a')
    expect(d.termo_curto).toBe(true)
    expect(d.ordens).toHaveLength(0)
    expect(d.leads).toHaveLength(0)
  })

  it('quando corta, DIZ que cortou (lista truncada em silencio parece completa)', async () => {
    // A empresa de teste e compartilhada: em vez de afirmar um numero, a
    // pergunta e de coerencia — "cortou" so pode ser verdade quando a lista
    // chegou no teto, e nunca pode ser falso estando cheia.
    const d = await buscar(MARCA)
    const corpo = d as unknown as { cortou: boolean; teto: number }
    expect(typeof corpo.cortou, 'a resposta precisa dizer se a lista foi cortada').toBe('boolean')
    expect(d.ordens.length).toBeLessThanOrEqual(corpo.teto)
    if (d.ordens.length < corpo.teto) {
      expect(corpo.cortou, 'lista abaixo do teto nao pode ser anunciada como cortada').toBe(false)
    }
  })

  it('o curinga do LIKE nao vaza: "%" sozinho nao devolve a agenda inteira', async () => {
    // Sem escapar, `%%%` casaria TODA linha e a busca viraria um despejo.
    const d = await buscar('%%')
    expect(d.ordens, 'o % digitado foi interpretado como curinga').toHaveLength(0)
  })
})

/**
 * O COMPROMISSO QUE AINDA NAO VIROU ORDEM.
 *
 * Quando a vendedora combina "passo ai na quinta as 14h" com quem ainda e
 * lead, isso fica em `client_leads.proxima_acao` e nao existe ordem nenhuma.
 * Buscar so em `service_orders` devolveria "nada encontrado" para um
 * compromisso que esta marcado — e a leitura natural disso e que a visita se
 * perdeu.
 */
describe('busca na agenda: os compromissos do funil', () => {
  let lead: bigint
  let leadSemData: bigint

  beforeAll(async () => {
    const t = BigInt(tenantA)
    const agora = new Date()
    const a = await prisma.client_leads.create({
      data: {
        tenant_id: t, nome: `MARIA CONCEIÇÃO ${MARCA}`, telefone: '(43) 98877-6655',
        estagio: 'negociacao', status: 'novo',
        proxima_acao: new Date('2030-05-06T17:00:00.000Z'),
        created_at: agora, updated_at: agora,
      },
      select: { id: true },
    })
    const b = await prisma.client_leads.create({
      data: {
        tenant_id: t, nome: `SEM COMPROMISSO ${MARCA}`, estagio: 'novo', status: 'novo',
        proxima_acao: null, created_at: agora, updated_at: agora,
      },
      select: { id: true },
    })
    lead = a.id
    leadSemData = b.id
  })

  afterAll(async () => {
    await prisma.client_leads.deleteMany({ where: { id: { in: [lead, leadSemData] } } })
  })

  it('acha o lead pelo nome, sem acento e em minusculas', async () => {
    const d = await buscar(`maria conceicao ${MARCA}`.toLowerCase())
    expect(d.leads.some((l) => String(l.id) === String(lead)), 'o compromisso do funil nao veio').toBe(true)
  })

  it('acha o lead pelo telefone sem mascara', async () => {
    const d = await buscar('43988776655')
    expect(d.leads.some((l) => String(l.id) === String(lead))).toBe(true)
  })

  it('lead SEM proxima acao nao e compromisso: fica de fora', async () => {
    const d = await buscar(`sem compromisso ${MARCA}`)
    expect(
      d.leads.some((l) => String(l.id) === String(leadSemData)),
      'lead sem data combinada entrou na agenda e viraria uma segunda lista de leads'
    ).toBe(false)
  })
})
