import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * A ficha do instalador conta as ordens DELE.
 *
 * `GET /installers/:id` passou a devolver `os_stats` em 07/10/2026, com a ficha
 * que o botao Ver abre. E o par que faz a ficha valer a consulta: a lista ja
 * diz quem esta "Sem login", mas e o numero de ordens EM ABERTO que transforma
 * isso em trabalho parado agora — sem ele, "sem login" parece pendencia de
 * cadastro e ninguem corre atras.
 *
 * ─── O que este teste protege, e por que nao e obvio ──────────────────
 *
 * 1. **A conta e pela COLUNA `installer_id`.** E a mesma armadilha que o ponto
 *    de instalacao levou ate 06/10/2026, quando as ordens do ponto saiam de
 *    `endereco LIKE '%' || nome || '%'` — um ponto chamado "CENTRO" colhia toda
 *    ordem cujo endereco tivesse a palavra, e um ponto que ninguem digitou
 *    igual ficava zerado. Por isso ha uma ordem de OUTRO tecnico aqui: sem ela,
 *    uma consulta que ignorasse o `WHERE` passaria.
 *
 * 2. **`cancelada` nao e nem concluida nem pendente.** As duas colunas somadas
 *    podem ser menores que o total, de proposito — ordem cancelada ja nao
 *    espera ninguem, e conta-la como pendente faria a faixa vermelha da ficha
 *    acusar trabalho parado que nao existe.
 *
 * 3. **`acesso_app` tambem no detalhe.** A ficha le o mesmo campo da lista; se
 *    o detalhe parasse de manda-lo, o quadro cairia no `undefined` e desenharia
 *    "Sem login" para quem TEM login — mentira silenciosa, na direcao que
 *    assusta.
 */

let api: ApiDeTeste
let tecnico: bigint
let outro: bigint
const ordens: bigint[] = []

const agora = () => new Date()
const MARCA = `ORDENS ${String(Date.now()).slice(-6)}`

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  const tenantId = BigInt(await tenantDeTeste())

  const a = await prisma.installers.create({
    data: { tenant_id: tenantId, nome: `${MARCA} DONO`, status: 'ativo', created_at: agora(), updated_at: agora() },
    select: { id: true },
  })
  tecnico = a.id

  const b = await prisma.installers.create({
    data: { tenant_id: tenantId, nome: `${MARCA} VIZINHO`, status: 'ativo', created_at: agora(), updated_at: agora() },
    select: { id: true },
  })
  outro = b.id

  // Duas concluidas, uma agendada, uma cancelada para ESTE tecnico; e uma
  // concluida para o vizinho, que nao pode aparecer na conta de ninguem alem
  // dele.
  const semear = async (installerId: bigint, status: string) => {
    const os = await prisma.service_orders.create({
      data: {
        tenant_id: tenantId, installer_id: installerId, status,
        tipo_servico: 'instalacao', created_at: agora(), updated_at: agora(),
      },
      select: { id: true },
    })
    ordens.push(os.id)
  }
  await semear(tecnico, 'concluida')
  await semear(tecnico, 'concluida')
  await semear(tecnico, 'agendada')
  await semear(tecnico, 'cancelada')
  await semear(outro, 'concluida')
}, 60_000)

afterAll(async () => {
  await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  await prisma.installers.deleteMany({ where: { id: { in: [tecnico, outro] } } })
  await api.encerrar()
})

describe('a ficha do instalador conta as ordens dele', () => {
  it('conta por installer_id, e nao mistura a ordem do vizinho', async () => {
    const r = await api.get(`/api/installers/${tecnico}`)
    expect(r.status).toBe(200)

    const stats = r.json.data.os_stats
    expect(stats, 'a ficha veio sem os_stats').toBeDefined()
    // Quatro, e nao cinco: a ordem do vizinho fica fora.
    expect(stats.total_os).toBe(4)
    expect(stats.concluidas).toBe(2)
    // A cancelada nao entra aqui — so a agendada espera alguem.
    expect(stats.pendentes).toBe(1)
  })

  it('o vizinho continua com a ordem dele, e so com ela', async () => {
    const r = await api.get(`/api/installers/${outro}`)
    expect(r.status).toBe(200)
    expect(r.json.data.os_stats.total_os).toBe(1)
  })

  it('o detalhe diz se ele consegue abrir no celular', async () => {
    const r = await api.get(`/api/installers/${tecnico}`)
    expect(r.json.data.acesso_app).toBe('Sem login')
  })

  it('tecnico sem ordem nenhuma devolve zero, e nao campo ausente', async () => {
    const tenantId = BigInt(await tenantDeTeste())
    const novo = await prisma.installers.create({
      data: { tenant_id: tenantId, nome: `${MARCA} NOVATO`, status: 'ativo', created_at: agora(), updated_at: agora() },
      select: { id: true },
    })
    try {
      const r = await api.get(`/api/installers/${novo.id}`)
      // Zero e RESPOSTA ("nunca recebeu ordem"); `undefined` faria a ficha
      // mostrar "Carregando..." para sempre.
      expect(r.json.data.os_stats).toEqual({ total_os: 0, concluidas: 0, pendentes: 0 })
    } finally {
      await prisma.installers.deleteMany({ where: { id: novo.id } })
    }
  })
})
