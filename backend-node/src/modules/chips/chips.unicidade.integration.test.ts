import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * ICCID e linha nao podem repetir dentro da empresa.
 *
 * Chip duplicado nao da erro na hora: da erro DEPOIS, quando duas linhas do
 * cadastro apontam para o mesmo SIM e ninguem sabe qual esta valendo — a
 * cobranca sai dobrada, ou o chip aparece montado em dois rastreadores.
 *
 * A validacao vive no SERVIDOR de proposito. A tela ja recusa, mas ela pode
 * ser contornada, e um dia outro cliente da API vai gravar por aqui.
 *
 * Formato junto: linha no padrao internacional sem separador
 * (`5511999998877`), teto de 13; ICCID so digito, teto de 20.
 */

let api: ApiDeTeste

const ICCID = '89550000000000099901'
const LINHA = '5511900000001'
const ICCID_SEGUNDO = '89550000000000099902'

const criados: bigint[] = []

async function criarChip(body: Record<string, unknown>) {
  const r = await api.post('/api/chips', body)
  if (r.status === 201 && r.json?.data?.id) criados.push(BigInt(r.json.data.id))
  return r
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  // Restos de uma execucao anterior interrompida fariam o primeiro cadastro
  // falhar por conflito e o teste acusar defeito onde nao ha.
  await prisma.chips.deleteMany({ where: { iccid: { in: [ICCID, ICCID_SEGUNDO] } } })
})

afterAll(async () => {
  await prisma.chips.deleteMany({ where: { iccid: { in: [ICCID, ICCID_SEGUNDO] } } })
  await api.encerrar()
})

describe('chips — ICCID e linha unicos', () => {
  it('cadastra o primeiro chip normalmente', async () => {
    const r = await criarChip({ iccid: ICCID, linha: LINHA })
    expect(r.status, JSON.stringify(r.json)).toBe(201)
  })

  it('recusa ICCID repetido, dizendo qual e', async () => {
    const r = await criarChip({ iccid: ICCID, linha: '5511900000002' })
    expect(r.status).toBe(409)
    // A mensagem devolve o valor: quem digitou confere se errou um digito, em
    // vez de so saber que "ja existe".
    expect(r.json.message).toContain(ICCID)
  })

  it('recusa linha repetida, dizendo qual e', async () => {
    const r = await criarChip({ iccid: ICCID_SEGUNDO, linha: LINHA })
    expect(r.status).toBe(409)
    expect(r.json.message).toContain(LINHA)
  })

  it('recusa linha com mais de 13 digitos', async () => {
    const r = await criarChip({ iccid: ICCID_SEGUNDO, linha: '55119000000019' })
    expect(r.status).toBe(422)
  })

  it('recusa ICCID com mais de 20 digitos', async () => {
    const r = await criarChip({ iccid: '895500000000000999011', linha: '5511900000003' })
    expect(r.status).toBe(422)
  })

  it('recusa linha com pontuacao — o padrao e so digito', async () => {
    const r = await criarChip({ iccid: ICCID_SEGUNDO, linha: '(11) 98755-2412' })
    expect(r.status).toBe(422)
  })

  it('chip antigo, com valor fora do padrao, continua editavel', async () => {
    // Escapou da primeira versao e so apareceu testando em producao: a regra
    // de formato no schema de EDICAO recusava salvar um chip antigo por causa
    // de um campo que ninguem tocou. Em producao sao 7 registros assim — os
    // com identificador TrackMax no lugar do ICCID, e um com a linha ainda
    // mascarada. A regra impedia o trabalho em vez de melhorar o dado.
    const legado = await prisma.chips.create({
      data: {
        tenant_id: BigInt(1),
        iccid: ICCID_SEGUNDO,
        // Fora do padrao de proposito: pontuacao e mais de 13 caracteres.
        linha: '(11) 98755-2412',
        created_at: new Date(),
      },
    })

    const r = await api.put(`/api/chips/${legado.id}`, {
      iccid: ICCID_SEGUNDO,
      linha: '(11) 98755-2412',
      operadora: 'TESTE LEGADO',
    })
    expect(r.status, JSON.stringify(r.json)).toBe(200)

    // Mas MUDAR para outro valor fora do padrao continua recusado: o passivo
    // passa, o dado novo nao.
    const r2 = await api.put(`/api/chips/${legado.id}`, { linha: '(11) 90000-0000' })
    expect(r2.status).toBe(422)
  })

  it('editar o proprio chip sem mudar o ICCID nao acusa conflito com ele mesmo', async () => {
    // O caso que uma checagem ingenua quebra: salvar sem tocar no ICCID
    // encontraria o proprio registro e recusaria a edicao.
    const id = criados[0]
    expect(id).toBeTruthy()
    const r = await api.put(`/api/chips/${id}`, { iccid: ICCID, linha: LINHA, operadora: 'TESTE' })
    expect(r.status, JSON.stringify(r.json)).toBe(200)
  })
})
