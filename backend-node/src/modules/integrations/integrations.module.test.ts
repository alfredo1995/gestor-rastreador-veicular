import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { itensDa } from '../../test-support/contrato-crud.js'
import { prisma } from '../../config/database.js'
import { isEncrypted } from '../../core/crypto.js'

/**
 * Integracoes — credenciais de servicos de terceiros.
 *
 * Guarda chave de API do Asaas (cobranca), token do Traccar (rastreamento) e
 * do WhatsApp. Sao as credenciais de MAIOR valor do sistema: quem as obtem
 * emite cobranca, le posicao de veiculo e envia mensagem em nome da empresa.
 *
 * Duas garantias precisam valer ao mesmo tempo:
 *   1. o segredo nunca sai numa resposta da API — nem para o proprio dono
 *   2. o segredo nao fica em texto claro no banco
 *
 * O modulo tem um SAFE_SELECT que exclui os campos sensiveis. Estes testes
 * existem para que ele nao seja desfeito por engano — basta alguem trocar por
 * um `findMany` sem `select` para vazar tudo.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
const criadas: bigint[] = []

const SEGREDO = 'chave-secreta-nao-pode-vazar-987654'
const TIPO = 'teste_isolamento'

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  await prisma.tenant_integrations.deleteMany({ where: { tipo: TIPO } })
  if (criadas.length) await prisma.tenant_integrations.deleteMany({ where: { id: { in: criadas } } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

/** Cria uma integracao com credencial conhecida e devolve o id. */
async function criarIntegracao(): Promise<number> {
  const r = await api.post('/api/integrations', {
    tipo: TIPO,
    url: 'https://exemplo.invalido',
    api_key: SEGREDO,
    api_secret: SEGREDO,
    senha: SEGREDO,
    token: SEGREDO,
    usuario: 'usuario-visivel',
  })
  expect([200, 201], `criar devolveu ${r.status}: ${JSON.stringify(r.json)?.slice(0, 200)}`).toContain(r.status)
  const id = r.json.data.id
  criadas.push(BigInt(id))
  return Number(id)
}

describe('credenciais nunca saem na resposta', () => {
  it('a criacao nao devolve o segredo enviado', async () => {
    const id = await criarIntegracao()
    const r = await api.get(`/api/integrations/${id}`)
    expect(r.status).toBe(200)
    expect(r.texto, 'segredo vazou na resposta').not.toContain(SEGREDO)
  })

  it('a listagem nao devolve segredo de nenhuma integracao', async () => {
    await criarIntegracao().catch(() => 0) // pode ja existir para este tipo
    const r = await api.get('/api/integrations')
    expect(r.status).toBe(200)
    expect(r.texto).not.toContain(SEGREDO)

    // Nenhum campo sensivel pode aparecer, mesmo vazio ou nulo: a presenca da
    // chave no JSON ja indica que o SAFE_SELECT foi desfeito.
    for (const item of itensDa(r.json) as any[]) {
      for (const campo of ['api_key', 'api_secret', 'senha', 'token']) {
        expect(item, `campo ${campo} exposto na listagem`).not.toHaveProperty(campo)
      }
    }
  })

  it('a atualizacao tambem nao ecoa o segredo', async () => {
    const id = await criarIntegracao().catch(async () => {
      const ex = await prisma.tenant_integrations.findFirst({ where: { tenant_id: tenantA, tipo: TIPO } })
      return Number(ex!.id)
    })
    const r = await api.put(`/api/integrations/${id}`, { api_key: 'outro-segredo-123456' })
    expect([200, 201]).toContain(r.status)
    expect(r.texto).not.toContain('outro-segredo-123456')
  })
})

describe('credenciais no banco', () => {
  it('sao gravadas cifradas, nao em texto claro', async () => {
    const ex = await prisma.tenant_integrations.findFirst({
      where: { tenant_id: tenantA, tipo: TIPO },
      select: { api_key: true, api_secret: true, senha: true, token: true },
    })
    if (!ex) return

    for (const [campo, valor] of Object.entries(ex)) {
      if (!valor) continue
      expect(valor, `${campo} ficou em texto claro no banco`).not.toBe(SEGREDO)
      expect(isEncrypted(String(valor)), `${campo} nao esta cifrado`).toBe(true)
    }
  })
})

describe('isolamento entre empresas', () => {
  it('nao le integracao de outra empresa', async () => {
    const doVizinho = await prisma.tenant_integrations.create({
      data: {
        tenant_id: vizinho.tenantId, tipo: TIPO,
        url: 'https://vizinho.invalido', api_key: 'ENC:naoimporta',
        status: 'ativo', created_at: new Date(), updated_at: new Date(),
      },
    })

    const r = await api.get(`/api/integrations/${doVizinho.id}`)
    expect([403, 404], `GET cruzado devolveu ${r.status}`).toContain(r.status)

    await prisma.tenant_integrations.delete({ where: { id: doVizinho.id } })
  })

  it('nao altera integracao de outra empresa', async () => {
    const doVizinho = await prisma.tenant_integrations.create({
      data: {
        tenant_id: vizinho.tenantId, tipo: TIPO,
        url: 'https://original.invalido', status: 'ativo',
        created_at: new Date(), updated_at: new Date(),
      },
    })

    const r = await api.put(`/api/integrations/${doVizinho.id}`, { url: 'https://invadido.invalido' })
    expect([403, 404]).toContain(r.status)

    const depois = await prisma.tenant_integrations.findUnique({ where: { id: doVizinho.id } })
    expect(depois!.url, 'integracao de outra empresa foi alterada').toBe('https://original.invalido')

    await prisma.tenant_integrations.delete({ where: { id: doVizinho.id } })
  })

  it('nao dispara teste de conexao com credencial de outra empresa', async () => {
    // A rota /test decifra a credencial para usar. Se aceitasse id de outro
    // tenant, seria um jeito indireto de exercitar o segredo alheio.
    const doVizinho = await prisma.tenant_integrations.create({
      data: {
        tenant_id: vizinho.tenantId, tipo: TIPO, url: 'https://x.invalido',
        status: 'ativo', created_at: new Date(), updated_at: new Date(),
      },
    })

    const r = await api.post(`/api/integrations/${doVizinho.id}/test`, {})
    expect([403, 404]).toContain(r.status)

    await prisma.tenant_integrations.delete({ where: { id: doVizinho.id } })
  })

  it('a listagem nao inclui integracao de outra empresa', async () => {
    const doVizinho = await prisma.tenant_integrations.create({
      data: {
        tenant_id: vizinho.tenantId, tipo: TIPO, url: 'https://oculto.invalido',
        status: 'ativo', created_at: new Date(), updated_at: new Date(),
      },
    })

    const r = await api.get('/api/integrations')
    const ids = itensDa(r.json).map((i: any) => String(i?.id))
    expect(ids).not.toContain(String(doVizinho.id))

    await prisma.tenant_integrations.delete({ where: { id: doVizinho.id } })
  })
})

describe('controle de acesso', () => {
  it('exige autenticacao', async () => {
    const r = await api.get('/api/integrations', { token: null })
    expect(r.status).toBe(401)
  })

  it('404 para integracao inexistente', async () => {
    const r = await api.get('/api/integrations/99999999')
    expect(r.status).toBe(404)
  })
})
