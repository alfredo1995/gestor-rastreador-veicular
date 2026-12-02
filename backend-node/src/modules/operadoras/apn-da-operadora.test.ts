import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O APN E O PACOTE QUE NASCEM COM A OPERADORA — pela ROTA.
 *
 * Medido em producao em 09/10/2026: 4 das 8 operadoras nao tinham APN e 3 nao
 * tinham pacote. Chip sem APN nao conecta, e isso nao aparece aqui: aparece
 * la na ponta, como rastreador que nunca reporta posicao.
 *
 * As tres linhas nascem na MESMA transacao. Operadora gravada e APN perdido
 * seria o pior desfecho — a operadora parece completa e o buraco so aparece
 * no dia em que um chip dela precisa conectar.
 */
describe('o APN e o pacote que nascem com a operadora', () => {
  let api: ApiDeTeste
  let tenantId: number
  const sufixo = String(Date.now()).slice(-7)
  const operadoras: bigint[] = []

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })

  afterAll(async () => {
    if (operadoras.length) {
      await prisma.apns.deleteMany({ where: { operadora_id: { in: operadoras } } })
      await prisma.pacotes_mb.deleteMany({ where: { operadora_id: { in: operadoras } } })
      await prisma.operadoras.deleteMany({ where: { id: { in: operadoras } } })
    }
    await api.encerrar()
  })

  async function cadastrar(corpo: Record<string, unknown>) {
    const r = await api.post('/api/operadoras', corpo)
    if (r.json?.data?.id) operadoras.push(BigInt(r.json.data.id))
    return r
  }

  it('o APN e o pacote informados nascem ligados a operadora', async () => {
    const r = await cadastrar({
      nome: `OPERADORA COM APN ${sufixo}`,
      apn: { nome: 'ENSAIO M2M', apn: 'ensaio.m2m.br', usuario: 'ensaio', senha: 'ensaio' },
      pacote: { nome: 'ENSAIO 50 MB', franquia_mb: 50, valor: 7.5 },
    })
    expect(r.status, r.texto).toBe(201)
    const id = BigInt(r.json.data.id)

    const apns = await prisma.apns.findMany({ where: { operadora_id: id } })
    expect(apns, 'a operadora trouxe APN e nenhum nasceu').toHaveLength(1)
    expect(apns[0]!.apn).toBe('ensaio.m2m.br')
    expect(Number(apns[0]!.tenant_id)).toBe(tenantId)

    const pacotes = await prisma.pacotes_mb.findMany({ where: { operadora_id: id } })
    expect(pacotes, 'a operadora trouxe pacote e nenhum nasceu').toHaveLength(1)
    expect(pacotes[0]!.franquia_mb).toBe(50)

    // A resposta DIZ o que mais entrou: sem isso, quem preencheu o APN no
    // mesmo formulario teria de abrir outra tela para saber se ele foi criado.
    expect(String(r.json.message)).toContain('APN')
    expect(String(r.json.message)).toContain('pacote')
  })

  it('operadora sem APN continua nascendo sozinha', async () => {
    const r = await cadastrar({ nome: `OPERADORA SEM APN ${sufixo}` })
    expect(r.status, r.texto).toBe(201)
    const id = BigInt(r.json.data.id)
    expect(await prisma.apns.count({ where: { operadora_id: id } })).toBe(0)
    expect(await prisma.pacotes_mb.count({ where: { operadora_id: id } })).toBe(0)
    expect(String(r.json.message)).toBe('Operadora cadastrada.')
  })

  /**
   * APN PELA METADE RECUSA — e a operadora tambem nao nasce.
   *
   * Um APN com nome e sem endereco nao serve para nada: gravado assim, ele
   * apareceria na lista da operadora e o chip que o usasse nao conectaria, com
   * a tela dizendo que o APN existe. Criar a operadora e DESCARTAR o APN pela
   * metade seria pior ainda — "Operadora cadastrada" e verdade, e o que a
   * pessoa digitou some sem aviso.
   *
   * A recusa acontece na validacao do corpo, ANTES de qualquer gravacao, entao
   * a atomicidade aqui nao depende da transacao: nada chega a ser escrito.
   */
  it('APN pela metade recusa, e a operadora NAO e criada', async () => {
    const nome = `OPERADORA APN PELA METADE ${sufixo}`
    const r = await cadastrar({ nome, apn: { nome: 'SO O NOME', apn: '' } })
    expect(r.status, r.texto).toBe(422)

    const sobrou = await prisma.operadoras.findMany({ where: { tenant_id: BigInt(tenantId), nome } })
    expect(sobrou, 'o APN foi recusado mas a operadora ficou gravada').toHaveLength(0)
  })
})
