import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, CREDENCIAIS, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { MODULOS, MODULO_POR_CHAVE, TABELAS_DE_PLANO } from './precos.catalogo.js'
import { periodoAtual, medirUso, registrarConsumo, situacaoDoModulo, valorDaFaixa } from './precos.service.js'

/**
 * TABELA DE PRECOS E ASSINATURAS.
 *
 * O que estes testes protegem, em ordem de quanto custa errar:
 *
 *  1. **Cobrar de quem nao usou, ou nao cobrar de quem usou.** A contagem sai
 *     da tabela onde o fato aconteceu, e nao de um contador — contador perde
 *     evento em falha e conta duas vezes em retentativa.
 *  2. **Franquia esgotada com dois significados.** Onde ha `valor_excedente`,
 *     passa e cobra; onde nao ha, PARA. Trocar os dois ou libera de graca, ou
 *     trava o cliente que pagou para nao travar.
 *  3. **Desconto de um virar desconto de todos.** `valor_negociado` existe para
 *     que dar desconto a um cliente nao exija editar o pacote.
 *  4. **Uso de uma empresa aparecer na conta da outra.**
 */

let api: ApiDeTeste
let superApi: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho
const pacotesCriados: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
  superApi = await subirApi()
  await superApi.autenticar(CREDENCIAIS.super)
})

afterAll(async () => {
  await prisma.tenant_assinaturas.deleteMany({
    where: { tenant_id: { in: [BigInt(tenantA), vizinho.tenantId] } },
  })
  await prisma.consumo_eventos.deleteMany({
    where: { tenant_id: { in: [BigInt(tenantA), vizinho.tenantId] } },
  })
  if (pacotesCriados.length) {
    await prisma.catalogo_pacotes.deleteMany({ where: { id: { in: pacotesCriados } } })
  }
  await removerTenantVizinho(vizinho)
  await superApi.encerrar()
  await api.encerrar()
})

/** Cria um pacote de teste e devolve o id. */
async function criarPacote(dados: Record<string, unknown>): Promise<number> {
  const r = await superApi.post('/api/admin/precos/pacotes', dados)
  expect([200, 201], r.texto.slice(0, 200)).toContain(r.status)
  const id = r.json.data.id
  pacotesCriados.push(BigInt(id))
  return Number(id)
}

async function limparAssinaturas(tenantId: number) {
  await prisma.tenant_assinaturas.deleteMany({ where: { tenant_id: BigInt(tenantId) } })
}

// ────────────────────────────────────────────────────────────

describe('catalogo', () => {
  it('toda chave de modulo e unica', () => {
    const vistas = new Set<string>()
    for (const m of MODULOS) {
      expect(vistas.has(m.chave), `chave repetida: ${m.chave}`).toBe(false)
      vistas.add(m.chave)
    }
  })

  /**
   * `origemDoUso` diz de onde sai a contagem. `assinatura` e `externo` nao
   * produzem numero nosso — declarar franquia neles prometeria um controle que
   * nao existe.
   */
  it('modulo que nao se mede nao declara franquia gratuita', () => {
    for (const m of MODULOS) {
      if (m.origemDoUso === 'assinatura' || m.origemDoUso === 'externo') {
        expect(m.franquiaGratuita, `${m.chave} nao se mede mas declara franquia`).toBe(0)
      }
    }
  })

  it('a API devolve o catalogo com as duas tabelas de plano', async () => {
    const r = await superApi.get('/api/admin/precos/catalogo')
    expect(r.status).toBe(200)
    expect(r.json.data.modulos.length).toBe(MODULOS.length)
    expect(r.json.data.tabelas.length).toBe(TABELAS_DE_PLANO.length)
    expect(r.json.data.setup.inclui.length).toBeGreaterThan(0)
  })

  it('admin do tenant nao alcanca a tabela de precos', async () => {
    const r = await api.get('/api/admin/precos/tabela')
    expect(r.status).toBe(403)
  })
})

// ────────────────────────────────────────────────────────────

describe('faixa de placas', () => {
  /**
   * A primeira faixa cobra POR PLACA com piso: R$ 1,00 cada, minimo R$ 50,00.
   * Sem o piso, uma empresa com 10 placas pagaria R$ 10,00 numa tabela que diz
   * "minimo R$ 50,00".
   */
  it('faixa por placa respeita o piso', () => {
    const faixa = { valor: 50, valor_por_veiculo: 1, valor_minimo: 50, sob_consulta: 0 }
    expect(valorDaFaixa(faixa, 10)).toBe(50)
    expect(valorDaFaixa(faixa, 50)).toBe(50)
    expect(valorDaFaixa(faixa, 80)).toBe(80)
  })

  it('faixa de valor fixo ignora a quantidade', () => {
    const faixa = { valor: 299, valor_por_veiculo: 0, valor_minimo: null, sob_consulta: 0 }
    expect(valorDaFaixa(faixa, 201)).toBe(299)
    expect(valorDaFaixa(faixa, 500)).toBe(299)
  })

  /**
   * Os 12 planos anteriores a esta tabela tambem preenchem
   * `valor_por_veiculo`, mas ali ele e o preco unitario INFORMATIVO — o "Plano
   * 500 Placas" tem valor 599,00 e 1,19 por veiculo, que e 599 dividido por
   * 500. Tratar isso como regra de cobranca fazia a APOLLOSAT, com 403
   * veiculos, aparecer na tela como R$ 479,57 num plano de R$ 599,00.
   *
   * Quem manda e `valor_minimo`: so a faixa que o declara cobra por placa.
   */
  it('plano antigo com valor unitario informativo cobra o valor fixo', () => {
    const antigo = { valor: 599, valor_por_veiculo: 1.19, valor_minimo: null, sob_consulta: 0 }
    expect(valorDaFaixa(antigo, 403)).toBe(599)
    expect(valorDaFaixa(antigo, 10)).toBe(599)
  })

  /** "Sob consulta" nao e zero: zero seria cobrar nada. */
  it('faixa sob consulta nao devolve valor', () => {
    const faixa = { valor: 0, valor_por_veiculo: 0, valor_minimo: null, sob_consulta: 1 }
    expect(valorDaFaixa(faixa, 20000)).toBeNull()
  })
})

// ────────────────────────────────────────────────────────────

describe('franquia e excedente', () => {
  it('sem contratar e sem franquia gratuita, o modulo nao pode ser usado', async () => {
    await limparAssinaturas(tenantA)
    const s = await situacaoDoModulo(tenantA, MODULO_POR_CHAVE.get('nfe')!)
    expect(s.contratado).toBe(false)
    expect(s.pode_usar).toBe(false)
    expect(s.motivo).toBe('nao_contratado')
  })

  /** Consulta de placa tem 100/mes sem contratar nada. */
  it('franquia gratuita permite usar sem assinatura', async () => {
    await limparAssinaturas(tenantA)
    const s = await situacaoDoModulo(tenantA, MODULO_POR_CHAVE.get('consulta_placa')!)
    expect(s.contratado).toBe(false)
    expect(s.franquia_total).toBe(100)
    expect(s.pode_usar).toBe(true)
  })

  it('a franquia do pacote SOMA com a gratuita', async () => {
    await limparAssinaturas(tenantA)
    const pacote = await criarPacote({
      modulo: 'consulta_placa', nome: 'TESTE placa 1000', franquia: 1000, valor_mensal: 49,
    })
    const r = await superApi.post(`/api/admin/assinaturas/${tenantA}`, {
      modulo: 'consulta_placa', pacote_id: pacote,
    })
    expect(r.status, r.texto.slice(0, 200)).toBe(201)

    const s = await situacaoDoModulo(tenantA, MODULO_POR_CHAVE.get('consulta_placa')!)
    expect(s.franquia_total).toBe(1100)
  })

  /**
   * O caso que separa "cobra mais" de "nao deixa passar". Sem excedente
   * declarado, esgotar a franquia PARA o modulo.
   */
  it('pacote sem excedente PARA ao esgotar a franquia', async () => {
    await limparAssinaturas(tenantA)
    await prisma.consumo_eventos.deleteMany({ where: { tenant_id: BigInt(tenantA) } })

    const pacote = await criarPacote({
      modulo: 'captura_notas', nome: 'TESTE captura 2', franquia: 2, valor_mensal: 29,
      // sem valor_excedente e sem valor_avulso
    })
    await superApi.post(`/api/admin/assinaturas/${tenantA}`, { modulo: 'captura_notas', pacote_id: pacote })

    await registrarConsumo(tenantA, 'captura_notas')
    await registrarConsumo(tenantA, 'captura_notas')

    const s = await situacaoDoModulo(tenantA, MODULO_POR_CHAVE.get('captura_notas')!)
    expect(s.uso).toBe(2)
    expect(s.pode_usar, 'pacote sem excedente deveria PARAR').toBe(false)
    expect(s.motivo).toBe('franquia_esgotada')
  })

  it('pacote COM excedente deixa passar e diz o preco', async () => {
    await limparAssinaturas(tenantA)
    await prisma.consumo_eventos.deleteMany({ where: { tenant_id: BigInt(tenantA) } })

    const pacote = await criarPacote({
      modulo: 'captura_notas', nome: 'TESTE captura 1 com excedente',
      franquia: 1, valor_mensal: 29, valor_excedente: 1.5,
    })
    await superApi.post(`/api/admin/assinaturas/${tenantA}`, { modulo: 'captura_notas', pacote_id: pacote })
    await registrarConsumo(tenantA, 'captura_notas')

    const s = await situacaoDoModulo(tenantA, MODULO_POR_CHAVE.get('captura_notas')!)
    expect(s.pode_usar).toBe(true)
    expect(s.mensagem).toContain('1,50')
  })
})

// ────────────────────────────────────────────────────────────

describe('preco negociado', () => {
  /**
   * Existe para que dar desconto a UM cliente nao exija editar o pacote —
   * o que mudaria o preco de todos os outros.
   */
  it('o valor negociado vence o do pacote, sem tocar no pacote', async () => {
    await limparAssinaturas(tenantA)
    const pacote = await criarPacote({
      modulo: 'whatsapp', nome: 'TESTE zapmax', franquia: 0, valor_mensal: 19.9,
    })
    await superApi.post(`/api/admin/assinaturas/${tenantA}`, {
      modulo: 'whatsapp', pacote_id: pacote, valor_negociado: 9.9,
    })

    const s = await situacaoDoModulo(tenantA, MODULO_POR_CHAVE.get('whatsapp')!)
    expect(s.valor_mensal).toBe(9.9)

    const naoMudou = await prisma.catalogo_pacotes.findUnique({ where: { id: BigInt(pacote) } })
    expect(Number(naoMudou!.valor_mensal), 'o pacote foi alterado junto').toBe(19.9)
  })
})

// ────────────────────────────────────────────────────────────

describe('contratacao', () => {
  it('recusa pacote de outro modulo', async () => {
    await limparAssinaturas(tenantA)
    const doWhats = await criarPacote({ modulo: 'whatsapp', nome: 'TESTE wpp', valor_mensal: 19.9 })
    const r = await superApi.post(`/api/admin/assinaturas/${tenantA}`, {
      modulo: 'nfe', pacote_id: doWhats,
    })
    expect(r.status).toBe(422)
    expect(r.texto).toContain('whatsapp')
  })

  it('recusa modulo que o catalogo nao conhece', async () => {
    const r = await superApi.post(`/api/admin/assinaturas/${tenantA}`, { modulo: 'inventado' })
    expect(r.status).toBe(422)
  })

  it('nao admite duas assinaturas ativas do mesmo modulo', async () => {
    await limparAssinaturas(tenantA)
    const p = await criarPacote({ modulo: 'whatsapp', nome: 'TESTE wpp 2', valor_mensal: 19.9 })
    const um = await superApi.post(`/api/admin/assinaturas/${tenantA}`, { modulo: 'whatsapp', pacote_id: p })
    expect(um.status).toBe(201)
    const dois = await superApi.post(`/api/admin/assinaturas/${tenantA}`, { modulo: 'whatsapp', pacote_id: p })
    expect(dois.status).toBe(422)
  })

  /** Encerrar sem data deixaria o historico sem dizer QUANDO parou. */
  it('encerrar grava a data de fim e libera recontratar', async () => {
    await limparAssinaturas(tenantA)
    const p = await criarPacote({ modulo: 'whatsapp', nome: 'TESTE wpp 3', valor_mensal: 19.9 })
    const criada = await superApi.post(`/api/admin/assinaturas/${tenantA}`, { modulo: 'whatsapp', pacote_id: p })
    const id = criada.json.data.id

    const fim = await superApi.put(`/api/admin/assinaturas/item/${id}`, { status: 'encerrado' })
    expect(fim.status, fim.texto.slice(0, 200)).toBe(200)

    const linha = await prisma.tenant_assinaturas.findUnique({ where: { id: BigInt(id) } })
    expect(linha!.status).toBe('encerrado')
    expect(linha!.fim, 'encerrou sem gravar quando').not.toBeNull()

    const denovo = await superApi.post(`/api/admin/assinaturas/${tenantA}`, { modulo: 'whatsapp', pacote_id: p })
    expect(denovo.status, 'nao deu para recontratar depois de encerrar').toBe(201)
  })
})

// ────────────────────────────────────────────────────────────

describe('medicao', () => {
  it('o consumo de uma empresa nao entra na conta da outra', async () => {
    const periodo = periodoAtual()
    await prisma.consumo_eventos.deleteMany({
      where: { tenant_id: { in: [BigInt(tenantA), vizinho.tenantId] } },
    })

    await registrarConsumo(tenantA, 'consulta_placa', { referencia: 'AAA0A00' })
    await registrarConsumo(tenantA, 'consulta_placa', { referencia: 'BBB0B00' })
    await registrarConsumo(Number(vizinho.tenantId), 'consulta_placa', { referencia: 'CCC0C00' })

    expect(await medirUso(tenantA, 'consulta_placa', periodo)).toBe(2)
    expect(await medirUso(Number(vizinho.tenantId), 'consulta_placa', periodo)).toBe(1)
  })

  it('o uso e contado no periodo em que o evento aconteceu', async () => {
    await prisma.consumo_eventos.deleteMany({ where: { tenant_id: BigInt(tenantA) } })
    await registrarConsumo(tenantA, 'consulta_placa')
    expect(await medirUso(tenantA, 'consulta_placa', '1999-01')).toBe(0)
    expect(await medirUso(tenantA, 'consulta_placa', periodoAtual())).toBe(1)
  })

  /** Mensalidade fixa e medicao de terceiro nao produzem numero nosso. */
  it('modulo que nao se mede devolve zero, e a tela sabe disso', async () => {
    expect(await medirUso(tenantA, 'sms')).toBe(0)
    const s = await situacaoDoModulo(tenantA, MODULO_POR_CHAVE.get('sms')!)
    expect(s.se_mede).toBe(false)
    expect(s.motivo).toBe('nao_se_mede')
  })
})

// ────────────────────────────────────────────────────────────

describe('situacao da empresa', () => {
  it('devolve plano, veiculos e todos os modulos', async () => {
    const r = await superApi.get(`/api/admin/assinaturas/${tenantA}`)
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const d = r.json.data
    expect(d.tenant_id).toBe(tenantA)
    expect(d.modulos.length).toBe(MODULOS.length)
    expect(typeof d.veiculos).toBe('number')
    expect(typeof d.total_mensal).toBe('number')
  })

  it('empresa inexistente devolve 404', async () => {
    const r = await superApi.get('/api/admin/assinaturas/999999')
    expect(r.status).toBe(404)
  })
})
