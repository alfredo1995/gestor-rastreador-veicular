import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { itensDa } from '../../test-support/contrato-crud.js'
import { prisma } from '../../config/database.js'
import { FAIXA_CONTRATOS } from '../../test-support/enderecos-de-teste.js'

/**
 * Contratos — modelos, geracao e assinatura digital.
 *
 * Modulo de valor juridico: o registro de assinatura (data, IP, nome e CPF de
 * quem assinou) e a prova de que o cliente aceitou o contrato. Se a assinatura
 * puder ser repetida, forjada ou aplicada em contrato de outra empresa, o
 * documento perde valor. Ate aqui o modulo nao tinha teste algum, com
 * complexidade 24 na rota de geracao e uma rota PUBLICA de assinatura.
 *
 * Os contadores de rate limit da rota publica sao zerados entre os casos, para
 * que o limite (testado em seguranca.rotas-publicas) nao interfira aqui.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
let templateId: number
let clienteA: bigint

const MARCA = 'CONTRATO_TESTE'

async function limparRateLimitPublico() {
  await prisma.rate_limits.deleteMany({ where: { action: 'pub_contrato' } })
}

/** Cria um contrato pronto para assinar e devolve o token. */
async function gerarContrato(): Promise<{ id: bigint; token: string }> {
  const r = await api.post(`/api/contracts/${templateId}/generate`, { client_id: Number(clienteA) })
  expect(r.status, `generate devolveu ${r.status}: ${JSON.stringify(r.json)?.slice(0, 200)}`).toBe(200)
  const id = BigInt(r.json.data.contract_id ?? r.json.data.id)
  const c = await prisma.contracts.findUnique({ where: { id }, select: { token: true } })
  return { id, token: c!.token }
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()

  const cli = await prisma.clients.findFirst({ where: { tenant_id: tenantA }, select: { id: true } })
  clienteA = cli!.id

  const t = await prisma.contract_templates.create({
    data: {
      tenant_id: tenantA, nome: MARCA,
      conteudo: 'Contrato de {cliente_nome}, CPF {cliente_cpf}.',
      created_at: new Date(), updated_at: new Date(),
    },
  })
  templateId = Number(t.id)
})

afterAll(async () => {
  // AS ORDENS QUE A ASSINATURA ABRIU.
  //
  // Desde 26/08/2026 assinar um contrato abre a OS de instalacao sozinho. Esta
  // suite assina, entao ela passou a PRODUZIR ordem — e a limpeza, escrita
  // quando assinar so gravava o aceite, apagava o contrato e deixava a ordem
  // para tras. Duas por rodada, acumulando no banco de teste.
  //
  // Vem ANTES do contrato de proposito: a chave estrangeira e ON DELETE SET
  // NULL, entao apagar o contrato primeiro zeraria o `contract_id` e a ordem
  // ficaria sem como ser encontrada — orfa e invisivel, que e pior do que
  // orfa e localizavel.
  const doTeste = await prisma.contracts.findMany({
    where: { template_id: BigInt(templateId) }, select: { id: true },
  })
  if (doTeste.length) {
    await prisma.service_orders.deleteMany({
      where: { contract_id: { in: doTeste.map((c) => c.id) } },
    })
  }
  await prisma.contracts.deleteMany({ where: { template_id: BigInt(templateId) } })
  await prisma.contract_templates.delete({ where: { id: BigInt(templateId) } }).catch(() => {})
  await limparRateLimitPublico()
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('modelos de contrato', () => {
  it('lista modelos do tenant', async () => {
    const r = await api.get('/api/contracts')
    expect(r.status).toBe(200)
    expect(r.json.success).toBe(true)
  })

  it('exige perfil admin', async () => {
    const r = await api.get('/api/contracts', { token: null })
    expect(r.status).toBe(401)
  })

  it('recusa modelo sem conteudo', async () => {
    const r = await api.post('/api/contracts', { nome: 'sem conteudo' })
    expect(r.status).toBeGreaterThanOrEqual(400)
    expect(r.json.success).toBe(false)
  })

  it('404 para modelo inexistente', async () => {
    const r = await api.get('/api/contracts/99999999')
    expect(r.status).toBe(404)
  })
})

/**
 * CANCELAR — o contrato so tinha caminho de ida.
 *
 * Gerado e enviado, ficava `pendente` para sempre e o link de assinatura
 * seguia VIVO. Negocio perdido, cliente que desistiu, contrato com o valor
 * errado: quem tivesse o token ainda assinava, e a assinatura valia. O unico
 * encerramento era a expiracao, que depende do relogio e nao de uma decisao.
 *
 * A metade que LE ja existia: a rota publica respondia 410 para `cancelado`.
 * Faltava quem gravasse o status.
 */
describe('cancelamento de contrato', () => {
  it('cancela o pendente e derruba o link de assinatura', async () => {
    const { id, token } = await gerarContrato()

    const r = await api.post(`/api/contracts/${id}/cancelar`, { motivo: 'cliente desistiu do negocio' })
    expect(r.status, r.texto).toBe(200)

    const c = await prisma.contracts.findUnique({ where: { id: BigInt(id) } })
    expect(c!.status).toBe('cancelado')

    await limparRateLimitPublico()
    const publico = await api.get(`/api/contracts/sign/${token}`, { token: null })
    expect(publico.status, 'o link continuou aceitando assinatura apos o cancelamento').toBe(410)
  })

  it('o motivo fica registrado para a Auditoria', async () => {
    const { id } = await gerarContrato()
    await api.post(`/api/contracts/${id}/cancelar`, { motivo: 'enviado com o valor errado' })

    const motivo = await prisma.motivos_de_acao.findFirst({
      where: { entidade: 'contracts', registro_id: String(id), acao: 'cancelar' },
      select: { motivo_detalhe: true },
    })
    expect(motivo, 'cancelou sem deixar o porque').not.toBeNull()
    expect(motivo!.motivo_detalhe).toContain('valor errado')
  })

  it('exige motivo', async () => {
    const { id } = await gerarContrato()
    const r = await api.post(`/api/contracts/${id}/cancelar`, {})
    expect(r.status).toBe(422)
  })

  /**
   * A assinatura e um FATO, com IP, momento e impressao conferivel na pagina
   * publica. Desfazer isso e distrato — outro documento —, e apagaria a prova
   * que a conferencia publica promete.
   */
  it('recusa cancelar contrato ja assinado', async () => {
    const { id, token } = await gerarContrato()
    await limparRateLimitPublico()
    const assinou = await api.post(`/api/contracts/sign/${token}`,
      { nome: 'Fulano de Tal', cpf: '123.456.789-00' },
      { token: null, ip: `${FAIXA_CONTRATOS}.91` })
    expect(assinou.status, assinou.texto).toBe(200)

    const r = await api.post(`/api/contracts/${id}/cancelar`, { motivo: 'tentativa indevida' })
    expect(r.status, 'deixou cancelar um contrato assinado').toBe(422)

    const c = await prisma.contracts.findUnique({ where: { id: BigInt(id) } })
    expect(c!.status).toBe('assinado')
  })

  it('cancelar duas vezes nao finge sucesso', async () => {
    const { id } = await gerarContrato()
    await api.post(`/api/contracts/${id}/cancelar`, { motivo: 'primeira vez' })

    const r = await api.post(`/api/contracts/${id}/cancelar`, { motivo: 'segunda vez' })
    expect(r.status).toBe(422)
  })
})

describe('geracao de contrato', () => {
  it('gera contrato a partir do modelo, com token forte', async () => {
    const { id, token } = await gerarContrato()

    // O token e a unica barreira da rota publica de assinatura.
    expect(token.length, 'token curto demais para proteger a rota publica').toBeGreaterThanOrEqual(32)
    expect(token).toMatch(/^[0-9a-f]+$/)

    const c = await prisma.contracts.findUnique({ where: { id } })
    expect(c!.status).toBe('pendente')
    expect(Number(c!.tenant_id)).toBe(Number(tenantA))
  })

  it('devolve o link COMPLETO da pagina, e nao o caminho da API', async () => {
    /**
     * O defeito de 25/08/2026, em uma linha:
     *
     *     sign_url: '/api/contracts/sign/' + token
     *
     * Caminho relativo (que aplicativo de mensagem nao transforma em link) e
     * apontando para a rota que responde JSON. O contrato podia ser assinado
     * por `curl` e por mais ninguem — a pagina publica nao existia.
     */
    const r = await api.post(`/api/contracts/${templateId}/generate`, { client_id: Number(clienteA) })
    const url = String(r.json.data.sign_url)

    expect(url, 'sem dominio o link nao e clicavel no WhatsApp').toMatch(/^https?:\/\//)
    expect(url, 'tem de levar a PAGINA, nao ao endpoint').toContain('/portal/contrato/')
    expect(url).not.toContain('/api/contracts/sign/')
  })

  it('gera tokens diferentes a cada contrato', async () => {
    const a = await gerarContrato()
    const b = await gerarContrato()
    expect(a.token).not.toBe(b.token)
  })

  it('nao gera contrato para cliente de outro tenant', async () => {
    const r = await api.post(`/api/contracts/${templateId}/generate`, {
      client_id: Number(vizinho.recursos.clients),
    })
    expect([403, 404, 422], `generate cruzado devolveu ${r.status}`).toContain(r.status)
  })

  it('nao usa modelo de outro tenant', async () => {
    const doVizinho = await prisma.contract_templates.create({
      data: {
        tenant_id: vizinho.tenantId, nome: `${MARCA} vizinho`,
        conteudo: 'confidencial', created_at: new Date(), updated_at: new Date(),
      },
    })
    const r = await api.post(`/api/contracts/${doVizinho.id}/generate`, { client_id: Number(clienteA) })
    expect([403, 404]).toContain(r.status)
    await prisma.contract_templates.delete({ where: { id: doVizinho.id } })
  })
})

describe('assinatura digital', () => {
  it('a pagina publica mostra o contrato pendente', async () => {
    await limparRateLimitPublico()
    const { token } = await gerarContrato()
    const r = await api.get(`/api/contracts/sign/${token}`, { token: null })
    expect(r.status).toBe(200)
    expect(r.json.success).toBe(true)
  })

  it('registra data, IP, nome e CPF de quem assinou', async () => {
    await limparRateLimitPublico()
    const { id, token } = await gerarContrato()

    const r = await api.post(`/api/contracts/sign/${token}`,
      { nome: 'Fulano de Tal', cpf: '123.456.789-00' },
      { token: null, ip: `${FAIXA_CONTRATOS}.77` })
    expect(r.status).toBe(200)

    // A prova juridica: sem esses campos a assinatura nao vale nada.
    const c = await prisma.contracts.findUnique({ where: { id } })
    expect(c!.status).toBe('assinado')
    expect(c!.assinado_em).not.toBeNull()
    expect(c!.assinatura_nome).toBe('Fulano de Tal')
    expect(c!.assinatura_cpf).toBe('123.456.789-00')
    expect(c!.assinatura_ip).toBe(`${FAIXA_CONTRATOS}.77`)
  })

  it('nao permite assinar duas vezes', async () => {
    await limparRateLimitPublico()
    const { id, token } = await gerarContrato()

    const primeira = await api.post(`/api/contracts/sign/${token}`,
      { nome: 'Primeiro', cpf: '111.111.111-11' }, { token: null })
    expect(primeira.status).toBe(200)

    const segunda = await api.post(`/api/contracts/sign/${token}`,
      { nome: 'Segundo', cpf: '222.222.222-22' }, { token: null })
    expect(segunda.status, 'assinatura repetida deveria ser recusada').toBe(422)

    // A primeira assinatura nao pode ter sido sobrescrita.
    const c = await prisma.contracts.findUnique({ where: { id } })
    expect(c!.assinatura_nome).toBe('Primeiro')
  })

  it('recusa assinatura de contrato expirado, com status 410', async () => {
    await limparRateLimitPublico()
    const { id, token } = await gerarContrato()
    await prisma.contracts.update({
      where: { id }, data: { expires_at: new Date(Date.now() - 86_400_000) },
    })

    const r = await api.post(`/api/contracts/sign/${token}`,
      { nome: 'Atrasado', cpf: '333.333.333-33' }, { token: null })
    expect(r.status).toBe(410)

    const c = await prisma.contracts.findUnique({ where: { id } })
    expect(c!.status).toBe('expirado')
    expect(c!.assinatura_nome, 'contrato expirado nao pode registrar assinatura').toBeNull()
  })

  it('token inexistente devolve 404 sem revelar nada', async () => {
    await limparRateLimitPublico()
    const r = await api.post('/api/contracts/sign/naoexiste0123456789abcdef',
      { nome: 'X', cpf: '000.000.000-00' }, { token: null })
    expect(r.status).toBe(404)
    expect(r.texto).not.toMatch(/select|from |cpf_cnpj/i)
  })

  /**
   * O TRACO DESENHADO, pela ROTA.
   *
   * `assinatura-desenhada.test.ts` ja prova a guarda em si. Estes dois casos
   * provam a PORTA: que o campo chega ate o banco no caminho feliz, e que a
   * recusa acontece ANTES de o contrato virar assinado. Guarda testada sozinha
   * fica verde mesmo quando ninguem a chamou — foi o que ja aconteceu neste
   * projeto (ver `testar-a-regra-nao-testa-a-porta`).
   */
  const PNG_DE_TESTE =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

  it('grava o traco desenhado junto com a assinatura', async () => {
    await limparRateLimitPublico()
    const { id, token } = await gerarContrato()

    const r = await api.post(`/api/contracts/sign/${token}`,
      { nome: 'Quem Desenhou', cpf: '444.444.444-44', assinatura_imagem: PNG_DE_TESTE },
      { token: null })
    expect(r.status).toBe(200)

    const c = await prisma.contracts.findUnique({ where: { id } })
    expect(c!.assinatura_imagem, 'o traco nao chegou ao banco').toBe(PNG_DE_TESTE)

    // E volta para quem reabre o link: a revisita abre direto na tela de
    // confirmacao, onde reconhecer a propria assinatura vale mais que ler o
    // proprio nome.
    const revisita = await api.get(`/api/contracts/sign/${token}`, { token: null })
    expect(revisita.json.data.assinatura_imagem).toBe(PNG_DE_TESTE)
  })

  it('recusa imagem que nao e PNG SEM dar o contrato por assinado', async () => {
    await limparRateLimitPublico()
    const { id, token } = await gerarContrato()

    // SVG carrega `<script>` e rodaria na origem do painel a cada abertura do
    // contrato.
    const r = await api.post(`/api/contracts/sign/${token}`,
      {
        nome: 'Espertinho', cpf: '555.555.555-55',
        assinatura_imagem: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
      },
      { token: null })
    expect(r.status).toBe(422)

    // O que importa aqui: o contrato NAO pode ter sido gravado como assinado.
    // Recusar depois do UPDATE deixaria o aceite valendo, o traco de fora e a
    // pessoa sem poder refazer — o link nao aceita segunda assinatura.
    const c = await prisma.contracts.findUnique({ where: { id } })
    expect(c!.status).toBe('pendente')
    expect(c!.assinatura_nome).toBeNull()
  })

  it('exige nome e CPF para assinar', async () => {
    await limparRateLimitPublico()
    const { token } = await gerarContrato()
    const r = await api.post(`/api/contracts/sign/${token}`, {}, { token: null })
    expect(r.status).toBeGreaterThanOrEqual(400)
    expect(r.json.success).toBe(false)
  })
})

describe('contratos assinados', () => {
  it('a listagem so traz contratos do proprio tenant', async () => {
    const r = await api.get('/api/contracts/signed?page=1&per_page=50')
    expect(r.status).toBe(200)

    const ids = itensDa(r.json).map((c: any) => c?.id).filter(Boolean).map((i: number) => BigInt(i))
    if (!ids.length) return
    const doBanco = await prisma.contracts.findMany({
      where: { id: { in: ids } }, select: { tenant_id: true },
    })
    for (const c of doBanco) expect(Number(c.tenant_id)).toBe(Number(tenantA))
  })
})
