import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O TIPO E A COR DO VEICULO DO LEAD (07/10/2026).
 *
 * Pedido do dono apontando o icone do veiculo no funil: "mostrar o icone com o
 * tipo de veiculo e a cor do mesmo que aparece nesse cadastro". O painel ja
 * sabia desenhar os onze tipos na cor cadastrada; o que faltava era o lead ter
 * o que informar — o cartao chamava o desenho com `null` e saia carro para
 * tudo, inclusive para a moto e para o caminhao.
 *
 * O que estes testes travam e o jeito mais facil de isto voltar a falhar: o
 * zod DESCARTA chave que o schema nao declara, entao um campo esquecido ali
 * devolve 200, a tela diz "salvo" e o banco nao recebe nada — sem erro em
 * lugar nenhum (ver `memory/campo-fora-do-schema-some-calado`). Por isso a
 * assercao e no BANCO, e nao na resposta.
 */

const MARCA = 'VEICULO_DO_LEAD'

let api: ApiDeTeste
let tenantId: number
const criados: bigint[] = []

function corpoDoLead(extra: Record<string, unknown> = {}) {
  const sufixo = String(Date.now()).slice(-9)
  return {
    nome: `${MARCA} ${sufixo}`,
    // ONZE digitos com 9 na terceira casa — DDD 11 mais celular de nove.
    // Era `1198` + seis, que da DEZ digitos com 9 na terceira: a forma do
    // celular antigo, sem o nono digito. Desde 08/10/2026 a rota RECUSA essa
    // forma (6 leads e 12 clientes de producao estavam assim, e o erro volta
    // como ligacao que nao completa), e a fixture velha deixou tres arquivos
    // vermelhos. Fixture desatualizada, regra certa — ver
    // [[correcao-deixa-teste-para-tras]].
    telefone: `119${sufixo.slice(0, 8)}`,
    veiculo_marca: 'Honda',
    veiculo_modelo: 'CG 160 Start',
    ...extra,
  }
}

const noBanco = (id: bigint) => prisma.client_leads.findUniqueOrThrow({ where: { id } })

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

afterAll(async () => {
  if (criados.length > 0) {
    await prisma.client_leads.deleteMany({ where: { id: { in: criados } } })
  }
  await api.encerrar()
})

async function criarPelaRota(extra: Record<string, unknown> = {}): Promise<bigint> {
  const r = await api.post('/api/leads', corpoDoLead(extra))
  expect(r.status).toBe(201)
  const id = BigInt(r.json.data.id)
  criados.push(id)
  return id
}

describe('cadastro do lead', () => {
  it('grava o tipo e a cor do veiculo', async () => {
    const id = await criarPelaRota({ veiculo_tipo: 'MOTO', veiculo_cor: 'VERMELHO' })
    const lead = await noBanco(id)
    expect(lead.veiculo_tipo).toBe('MOTO')
    expect(lead.veiculo_cor).toBe('VERMELHO')
    expect(Number(lead.tenant_id)).toBe(tenantId)
  })

  it('aceita lead sem tipo nem cor — o icone so fica generico', async () => {
    const id = await criarPelaRota()
    const lead = await noBanco(id)
    expect(lead.veiculo_tipo).toBeNull()
    expect(lead.veiculo_cor).toBeNull()
  })

  it('padroniza a caixa, como o resto do cadastro', async () => {
    // O desenho compara o tipo com a lista em MAIUSCULAS, e a cor e procurada
    // numa tabela normalizada. Gravar "moto" e "Vermelho" como vieram faria
    // duas grafias do mesmo valor conviverem no banco.
    const id = await criarPelaRota({ veiculo_tipo: 'moto', veiculo_cor: 'Vermelho' })
    const lead = await noBanco(id)
    expect(lead.veiculo_tipo).toBe('MOTO')
    expect(lead.veiculo_cor).toBe('VERMELHO')
  })
})

describe('edicao do lead', () => {
  it('troca o tipo e a cor', async () => {
    const id = await criarPelaRota({ veiculo_tipo: 'CARRO', veiculo_cor: 'BRANCO' })
    const r = await api.put(`/api/leads/${id}`, { veiculo_tipo: 'CAMINHAO', veiculo_cor: 'AZUL' })
    expect(r.status).toBe(200)
    const lead = await noBanco(id)
    expect(lead.veiculo_tipo).toBe('CAMINHAO')
    expect(lead.veiculo_cor).toBe('AZUL')
  })

  it('nao mexe no que a edicao nao cita', async () => {
    const id = await criarPelaRota({ veiculo_tipo: 'PICAPE', veiculo_cor: 'PRATA' })
    await api.put(`/api/leads/${id}`, { cidade: 'Londrina' })
    const lead = await noBanco(id)
    expect(lead.veiculo_tipo).toBe('PICAPE')
    expect(lead.veiculo_cor).toBe('PRATA')
    expect(lead.cidade).toBe('LONDRINA')
  })
})
