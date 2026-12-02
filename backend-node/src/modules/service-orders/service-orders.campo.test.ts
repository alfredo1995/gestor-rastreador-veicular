import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { ORDENS_DIR } from './service-orders.anexos.js'
import { MODELOS, formaSugerida, ESTADO_ITEM } from './checklist.catalogo.js'
// O codificador do APP, e nao uma copia: e a metade que precisa se encontrar
// com a rota. Ver assinatura-do-app.test.ts.
import { paraDataUrl } from '../../../../mobile/src/lib/assinatura'

/**
 * A ordem de servico no campo, de ponta a ponta.
 *
 * O que estes testes protegem, e que nao existia antes:
 *
 *   1. O check-list tem MODELO (carro e moto), e as respostas sao conferidas
 *      contra ele. Antes a rota aceitava qualquer texto como item.
 *   2. A foto e um ARQUIVO. Antes `arquivo` era uma string que ninguem tinha
 *      como preencher: nao havia rota de upload no modulo.
 *   3. A assinatura e uma IMAGEM. Antes era o nome que o cliente digitava no
 *      celular do tecnico, que nao prova nada.
 *   4. `exigir_checklist`, `minimo_fotos` e `exigir_assinatura_cliente`
 *      BLOQUEIAM a conclusao. Antes os tres apareciam na tela, eram gravados,
 *      e nenhuma linha de codigo os lia.
 *   5. Concluir pela agenda e concluir por service-orders fazem a MESMA coisa.
 *      Antes eram duas implementacoes com resultados diferentes no banco.
 */

let api: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho
/** Token da segunda empresa, para provar que ela nao alcanca o anexo da primeira. */
let tokenVizinho: string
const ordensCriadas: bigint[] = []
const arquivosCriados: string[] = []

/** PNG 1x1 valido. Pequeno de proposito: o teste e sobre o caminho, nao o peso. */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

/** PNG maior que o piso de 256 bytes que `decodificarDataUrl` exige. */
const PNG_ASSINATURA = Buffer.concat([PNG_1X1, Buffer.alloc(400, 7)])

/**
 * Veiculo COM conjunto montado, para as OS de instalacao deste arquivo.
 *
 * Desde 26/08/2026 concluir uma OS de instalacao exige montagem — e exige
 * porque e o fluxo: o tecnico instala, a montagem nasce ali, e e dela que sai
 * a data de ativacao que alimenta a primeira fatura e a vigencia do contrato.
 *
 * Antes disso a fixture criava OS de instalacao SEM veiculo e sem montagem, e
 * a conclusao passava. Os testes deste arquivo sao sobre as regras que a
 * EMPRESA liga e desliga (check-list, fotos, assinatura); a montagem nao e
 * uma delas, e por isso ela entra aqui na preparacao em vez de virar mais uma
 * expectativa em cada caso.
 */
async function veiculoMontado(): Promise<number> {
  const tid = BigInt(tenantA)
  const veiculo = await prisma.vehicles.findFirst({ where: { tenant_id: tid }, select: { id: true } })
  if (!veiculo) throw new Error('semente sem veiculo para a empresa de teste')

  const jaMontado = await prisma.device_assignments.findFirst({
    where: { tenant_id: tid, vehicle_id: veiculo.id, status: 'ativo' }, select: { id: true },
  })
  if (!jaMontado) {
    // UM RASTREADOR LIVRE, e nao o primeiro da semente.
    //
    // Desde `repetiveis/09-uma-montagem-ativa.sql` o banco so admite uma
    // montagem ATIVA por rastreador. A guarda acima olhava so o VEICULO, e o
    // primeiro rastreador da empresa costuma ja estar em campo em outro: o
    // INSERT morria em `Unique constraint failed on (tenant_id, device_id)` e
    // derrubava os 25 casos deste arquivo. Procurar um aparelho fora de uso e
    // o que uma instalacao de verdade faz — sai do estoque, nao de outro carro.
    const ocupados = await prisma.device_assignments.findMany({
      where: { tenant_id: tid, status: 'ativo' }, select: { device_id: true },
    })
    const device = await prisma.devices.findFirst({
      where: { tenant_id: tid, id: { notIn: ocupados.map((o) => o.device_id) } },
      select: { id: true },
    })
    if (!device) throw new Error('semente sem rastreador LIVRE para a empresa de teste')
    const m = await prisma.device_assignments.create({
      data: {
        tenant_id: tid, device_id: device.id, vehicle_id: veiculo.id,
        status: 'ativo', created_at: new Date(), updated_at: new Date(),
      },
      select: { id: true },
    })
    montagensCriadas.push(m.id)
  }
  return Number(veiculo.id)
}

const montagensCriadas: bigint[] = []

async function criarOrdem(extra: Record<string, unknown> = {}): Promise<number> {
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'instalacao',
    client_id: Number(cliente!.id),
    vehicle_id: await veiculoMontado(),
    ...extra,
  })
  expect(r.status, `criar OS devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(201)
  const id = Number(r.json.data.id)
  ordensCriadas.push(BigInt(id))
  return id
}

/** Liga/desliga exigencias da empresa sem passar pela tela. */
async function exigir(regras: Record<string, unknown>): Promise<void> {
  const r = await api.put('/api/empresa', regras)
  expect(r.status, `gravar regra devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
}

function respostasCompletas(forma: 'carro' | 'moto', status = ESTADO_ITEM.FUNCIONA) {
  return MODELOS[forma].map((i) => ({ chave: i.chave, status }))
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
  tokenVizinho = await api.autenticar({ email: vizinho.email, senha: vizinho.senha })
  await api.autenticar() // volta a ser a primeira empresa nas chamadas seguintes
})

beforeEach(async () => {
  // Cada caso escolhe as proprias exigencias. Sem zerar, a regra ligada num
  // teste vazaria para o seguinte e o motivo da falha seria outro.
  await exigir({
    exigir_checklist: false,
    minimo_fotos: 0,
    exigir_assinatura_cliente: false,
    permitir_finalizar_sem_itens: true,
  })
})

afterAll(async () => {
  if (ordensCriadas.length) {
    const ids = { in: ordensCriadas }
    await prisma.service_order_checklists.deleteMany({ where: { service_order_id: ids } })
    await prisma.service_order_photos.deleteMany({ where: { service_order_id: ids } })
    await prisma.service_order_items.deleteMany({ where: { service_order_id: ids } })
    await prisma.nps_responses.deleteMany({ where: { service_order_id: ids } })
    await prisma.service_orders.deleteMany({ where: { id: ids } })
  }
  // A montagem criada pela preparacao sai junto: deixa-la ligaria o veiculo da
  // semente a um rastreador para sempre, e a suite seguinte encontraria o
  // ambiente diferente de como o achou.
  if (montagensCriadas.length) {
    await prisma.device_assignments.deleteMany({ where: { id: { in: montagensCriadas } } })
  }
  for (const f of arquivosCriados) { try { fs.unlinkSync(f) } catch { /* ja foi */ } }
  await prisma.tenant_parametros.deleteMany({ where: { tenant_id: BigInt(tenantA) } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

// ============================================================

describe('modelo de check-list', () => {
  it('carro e moto tem listas diferentes, e nenhuma esta vazia', () => {
    expect(MODELOS.carro.length).toBeGreaterThan(15)
    expect(MODELOS.moto.length).toBeGreaterThan(10)
    expect(MODELOS.carro.map((i) => i.chave)).not.toEqual(MODELOS.moto.map((i) => i.chave))
  })

  it('o grupo distingue itens de rotulo igual', () => {
    // Na moto "Seta lado direito" aparece na frente e atras. Sem o grupo, as
    // duas linhas ficam identicas no comprovante e nao da para saber qual o
    // tecnico reprovou.
    const setasDireita = MODELOS.moto.filter((i) => i.rotulo === 'Seta lado direito')
    expect(setasDireita.length).toBe(2)
    expect(setasDireita[0]!.grupo).not.toBe(setasDireita[1]!.grupo)
    expect(setasDireita[0]!.chave).not.toBe(setasDireita[1]!.chave)
  })

  it('reconhece duas rodas no texto livre que a consulta de placa devolve', () => {
    // `vehicles.tipo_veiculo` nao e lista fechada: quem preenche e a wdapi2.
    for (const t of ['MOTOCICLETA', 'Motoneta', 'ciclomotor', 'TRICICLO', 'Scooter']) {
      expect(formaSugerida(t), t).toBe('moto')
    }
    for (const t of ['AUTOMOVEL', 'Caminhonete', 'utilitario', '', null, undefined]) {
      expect(formaSugerida(t), String(t)).toBe('carro')
    }
  })

  it('a OS sugere o modelo a partir do veiculo vinculado', async () => {
    const veiculo = await prisma.vehicles.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    await prisma.vehicles.update({
      where: { id: veiculo!.id }, data: { tipo_veiculo: 'MOTOCICLETA' },
    })
    const id = await criarOrdem({ vehicle_id: Number(veiculo!.id) })
    const r = await api.get(`/api/service-orders/${id}/checklist-modelo`)
    expect(r.status).toBe(200)
    expect(r.json.data.forma).toBe('moto')
    expect(r.json.data.escolhida).toBe(false)
    expect(r.json.data.itens.length).toBe(MODELOS.moto.length)
  })

  it('o tecnico pode pedir o outro modelo antes de trocar', async () => {
    // A sugestao vem do tipo do veiculo, que e texto de terceiro. Quem decide
    // e quem esta olhando para o veiculo — e precisa ver a lista antes.
    const id = await criarOrdem()
    const r = await api.get(`/api/service-orders/${id}/checklist-modelo?forma=moto`)
    expect(r.status).toBe(200)
    expect(r.json.data.forma).toBe('moto')
    expect(r.json.data.itens.length).toBe(MODELOS.moto.length)
  })
})

describe('gravacao do check-list', () => {
  it('grava as respostas e fixa a forma na OS', async () => {
    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro',
      respostas: respostasCompletas('carro'),
    })
    expect(r.status).toBe(200)
    expect(r.json.data.length).toBe(MODELOS.carro.length)

    const ordem = await prisma.service_orders.findUnique({ where: { id: BigInt(id) } })
    expect(ordem!.checklist_forma).toBe('carro')

    // O rotulo humano fica gravado junto, e nao e buscado no catalogo na hora
    // de exibir: o comprovante precisa dizer o que o tecnico viu NAQUELE dia.
    const primeira = r.json.data[0]
    expect(primeira.item).toContain('·')
    expect(primeira.chave).toBe(MODELOS.carro[0]!.chave)
  })

  it('recusa item que nao existe no modelo', async () => {
    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro',
      respostas: [{ chave: 'turbina_do_foguete', status: 1 }],
    })
    expect(r.status).toBe(422)
    expect(r.json.message).toContain('turbina_do_foguete')
  })

  it('recusa o mesmo item respondido duas vezes', async () => {
    const id = await criarOrdem()
    const chave = MODELOS.carro[0]!.chave
    const r = await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro',
      respostas: [{ chave, status: 1 }, { chave, status: 0 }],
    })
    expect(r.status).toBe(422)
  })

  it('distingue "nao funciona" de "nao se aplica"', async () => {
    // O sistema de origem juntava os dois num estado so. Um carro SEM farol de
    // neblina nao tem defeito; um carro COM farol de neblina queimado tem — e
    // e essa a diferenca que se discute numa disputa por avaria preexistente.
    const id = await criarOrdem()
    const respostas = respostasCompletas('carro')
    respostas[0] = { chave: respostas[0]!.chave, status: ESTADO_ITEM.NAO_FUNCIONA }
    respostas[1] = { chave: respostas[1]!.chave, status: ESTADO_ITEM.NAO_SE_APLICA }
    const r = await api.post(`/api/service-orders/${id}/checklist`, { forma: 'carro', respostas })
    expect(r.status).toBe(200)

    const gravadas = await prisma.service_order_checklists.findMany({
      where: { service_order_id: BigInt(id) }, orderBy: { id: 'asc' },
    })
    expect(gravadas[0]!.status).toBe(ESTADO_ITEM.NAO_FUNCIONA)
    expect(gravadas[1]!.status).toBe(ESTADO_ITEM.NAO_SE_APLICA)
  })

  it('salvar de novo substitui o conjunto inteiro', async () => {
    const id = await criarOrdem()
    await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro', respostas: respostasCompletas('carro'),
    })
    await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'moto', respostas: respostasCompletas('moto'),
    })
    const total = await prisma.service_order_checklists.count({
      where: { service_order_id: BigInt(id) },
    })
    expect(total).toBe(MODELOS.moto.length)
  })
})

describe('fotos da instalacao', () => {
  it('sobe o arquivo, grava em disco e devolve pela API', async () => {
    const id = await criarOrdem()
    const r = await api.postArquivo(
      `/api/service-orders/${id}/photos`,
      { nome: 'instalacao.png', tipo: 'image/png', conteudo: PNG_1X1 },
      { descricao: 'Modulo sob o painel' }
    )
    expect(r.status, r.texto.slice(0, 200)).toBe(201)
    expect(r.json.data.arquivo).toMatch(/^\/uploads\/ordens\//)
    expect(r.json.data.descricao).toBe('Modulo sob o painel')

    const caminho = path.join(ORDENS_DIR, path.basename(r.json.data.arquivo))
    arquivosCriados.push(caminho)
    expect(fs.existsSync(caminho)).toBe(true)
    expect(fs.readFileSync(caminho).equals(PNG_1X1)).toBe(true)

    const download = await api.get(`/api/service-orders/${id}/photos/${r.json.data.id}`)
    expect(download.status).toBe(200)
  })

  it('recusa formato que nao e imagem, e diz o motivo em vez de dar 500', async () => {
    // O multer chama next() com um Error comum, que o tratador geral
    // classificava como falha inesperada: quem mandasse um PDF recebia "erro
    // interno do servidor" — sem dizer o que fazer, e sugerindo que o sistema
    // quebrou. Era o caso mais comum de upload errado.
    const id = await criarOrdem()
    const r = await api.postArquivo(
      `/api/service-orders/${id}/photos`,
      { nome: 'contrato.pdf', tipo: 'application/pdf', conteudo: Buffer.from('%PDF-1.4') }
    )
    expect(r.status).toBe(422)
    expect(r.json.message).toContain('png')
  })

  it('recusa imagem acima do limite com 422, e nao 500', async () => {
    const id = await criarOrdem()
    const r = await api.postArquivo(
      `/api/service-orders/${id}/photos`,
      { nome: 'enorme.png', tipo: 'image/png', conteudo: Buffer.alloc(9 * 1024 * 1024, 1) }
    )
    expect(r.status).toBe(422)
    expect(r.json.message.toLowerCase()).toContain('grande')
  })

  it('a foto de uma empresa nao e alcancavel pela outra', async () => {
    // A foto mostra ONDE o rastreador foi escondido. E o dado mais sensivel do
    // sistema, e por isso o download passa pela API em vez do nginx.
    const id = await criarOrdem()
    const up = await api.postArquivo(
      `/api/service-orders/${id}/photos`,
      { nome: 'f.png', tipo: 'image/png', conteudo: PNG_1X1 }
    )
    arquivosCriados.push(path.join(ORDENS_DIR, path.basename(up.json.data.arquivo)))

    const r = await api.get(`/api/service-orders/${id}/photos/${up.json.data.id}`, {
      token: tokenVizinho,
    })
    expect(r.status).toBe(404)
  })

  it('remover apaga a linha E o arquivo', async () => {
    const id = await criarOrdem()
    const up = await api.postArquivo(
      `/api/service-orders/${id}/photos`,
      { nome: 'f.png', tipo: 'image/png', conteudo: PNG_1X1 }
    )
    const caminho = path.join(ORDENS_DIR, path.basename(up.json.data.arquivo))
    expect(fs.existsSync(caminho)).toBe(true)

    const r = await api.delete(`/api/service-orders/${id}/photos/${up.json.data.id}`)
    expect(r.status).toBe(200)
    expect(fs.existsSync(caminho)).toBe(false)
  })
})

describe('assinatura do cliente', () => {
  it('aceita o PNG do canvas como data URL e guarda o caminho, nao o texto', async () => {
    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/assinatura`, {
      imagem: `data:image/png;base64,${PNG_ASSINATURA.toString('base64')}`,
      nome: 'MARIA DA SILVA',
    })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    const ordem = await prisma.service_orders.findUnique({ where: { id: BigInt(id) } })
    expect(ordem!.assinatura).toMatch(/^\/uploads\/ordens\//)
    expect(ordem!.assinatura_nome).toBe('MARIA DA SILVA')
    arquivosCriados.push(path.join(ORDENS_DIR, path.basename(ordem!.assinatura!)))
  })

  it('recusa canvas em branco', async () => {
    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/assinatura`, {
      imagem: `data:image/png;base64,${PNG_1X1.toString('base64')}`,
    })
    expect(r.status).toBe(422)
  })

  it('recusa texto no lugar da imagem', async () => {
    // Era exatamente isto que o aplicativo mandava: o nome digitado.
    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/assinatura`, { imagem: 'Maria da Silva' })
    expect(r.status).toBe(422)
  })

  it('aceita o PNG que o aplicativo do tecnico produz de verdade', async () => {
    // A volta inteira, sem imagem de mentira no meio: pontos de um gesto ->
    // rasterizador do app -> codificador de PNG escrito a mao -> data URL ->
    // esta rota -> disco -> download.
    //
    // Os dois lados foram escritos separados e podiam nao se encontrar: o app
    // manda 1 bit por pixel, e `decodificarDataUrl` so olha o cabecalho e o
    // tamanho. Sem este teste, a primeira assinatura de verdade seria a
    // primeira vez que as duas metades se falariam.
    const tracos = [
      Array.from({ length: 60 }, (_, i) => {
        const t = i / 59
        return { x: 20 + t * 280, y: 90 - Math.sin(t * Math.PI * 3) * 30 }
      }),
    ]
    const dataUrl = paraDataUrl(tracos, 340, 180, 2)

    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/assinatura`, {
      imagem: dataUrl, nome: 'JOSE DA SILVA',
    })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    const ordem = await prisma.service_orders.findUnique({ where: { id: BigInt(id) } })
    const caminho = path.join(ORDENS_DIR, path.basename(ordem!.assinatura!))
    arquivosCriados.push(caminho)

    // O que chegou ao disco e um PNG, e e o MESMO que o app gerou.
    const gravado = fs.readFileSync(caminho)
    expect([...gravado.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    expect(gravado.equals(Buffer.from(dataUrl.split(',')[1]!, 'base64'))).toBe(true)

    const baixado = await api.get(`/api/service-orders/${id}/assinatura`)
    expect(baixado.status).toBe(200)
  })
})

describe('regras da empresa na conclusao', () => {
  it('sem exigencia nenhuma, conclui', async () => {
    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/finish`, {})
    expect(r.status).toBe(200)
    expect(r.json.data.status).toBe('concluida')
  })

  it('exigir_checklist barra a conclusao sem check-list', async () => {
    await exigir({ exigir_checklist: true })
    const id = await criarOrdem()
    const r = await api.post(`/api/service-orders/${id}/finish`, {})
    expect(r.status).toBe(422)
    expect(r.json.message.toLowerCase()).toContain('checklist')

    const ordem = await prisma.service_orders.findUnique({ where: { id: BigInt(id) } })
    expect(ordem!.status).not.toBe('concluida')
  })

  it('check-list pela metade nao conta como preenchido', async () => {
    await exigir({ exigir_checklist: true })
    const id = await criarOrdem()
    await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro',
      respostas: respostasCompletas('carro').slice(0, 3),
    })
    const r = await api.post(`/api/service-orders/${id}/finish`, {})
    expect(r.status).toBe(422)
    expect(r.json.message).toContain('3 de')
  })

  it('check-list completo libera', async () => {
    await exigir({ exigir_checklist: true })
    const id = await criarOrdem()
    await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro', respostas: respostasCompletas('carro'),
    })
    const r = await api.post(`/api/service-orders/${id}/finish`, {})
    expect(r.status).toBe(200)
  })

  it('minimo_fotos barra ate a contagem bater', async () => {
    await exigir({ minimo_fotos: 2 })
    const id = await criarOrdem()

    const primeira = await api.postArquivo(
      `/api/service-orders/${id}/photos`, { nome: 'a.png', tipo: 'image/png', conteudo: PNG_1X1 })
    arquivosCriados.push(path.join(ORDENS_DIR, path.basename(primeira.json.data.arquivo)))

    const parcial = await api.post(`/api/service-orders/${id}/finish`, {})
    expect(parcial.status).toBe(422)
    expect(parcial.json.message).toContain('2 foto')

    const segunda = await api.postArquivo(
      `/api/service-orders/${id}/photos`, { nome: 'b.png', tipo: 'image/png', conteudo: PNG_1X1 })
    arquivosCriados.push(path.join(ORDENS_DIR, path.basename(segunda.json.data.arquivo)))

    const ok = await api.post(`/api/service-orders/${id}/finish`, {})
    expect(ok.status).toBe(200)
  })

  it('exigir_assinatura_cliente exige a IMAGEM, nao o nome', async () => {
    await exigir({ exigir_assinatura_cliente: true })
    const id = await criarOrdem()

    // Mandar o nome no corpo do finish NAO satisfaz a exigencia — era assim
    // que o aplicativo "colhia assinatura" antes.
    const soNome = await api.post(`/api/service-orders/${id}/finish`, { assinatura_nome: 'MARIA' })
    expect(soNome.status).toBe(422)
    expect(soNome.json.message.toLowerCase()).toContain('assinatura')

    await api.post(`/api/service-orders/${id}/assinatura`, {
      imagem: `data:image/png;base64,${PNG_ASSINATURA.toString('base64')}`,
    })
    const ordem = await prisma.service_orders.findUnique({ where: { id: BigInt(id) } })
    arquivosCriados.push(path.join(ORDENS_DIR, path.basename(ordem!.assinatura!)))

    const ok = await api.post(`/api/service-orders/${id}/finish`, { assinatura_nome: 'MARIA' })
    expect(ok.status).toBe(200)
  })

  it('a lista de pendencias mostra TODAS de uma vez', async () => {
    // O tecnico esta na rua: descobrir uma pendencia por vez custa ida e volta.
    await exigir({ exigir_checklist: true, minimo_fotos: 1, exigir_assinatura_cliente: true })
    const id = await criarOrdem()
    const r = await api.get(`/api/service-orders/${id}/pendencias`)
    expect(r.status).toBe(200)
    expect(r.json.data.pode_concluir).toBe(false)
    expect(r.json.data.pendencias.map((p: { chave: string }) => p.chave).sort())
      .toEqual(['assinatura', 'checklist', 'fotos'])
  })
})

describe('os dois caminhos de conclusao', () => {
  it('a agenda usa a mesma regra que service-orders', async () => {
    // Eram duas implementacoes: a da agenda gravava assinatura e disparava
    // NPS; a de service-orders so trocava o status. Nenhuma conferia regra.
    await exigir({ exigir_checklist: true })
    const id = await criarOrdem()
    const r = await api.post(`/api/agenda/os/${id}/finish`, { observacoes: 'tudo certo' })
    expect(r.status).toBe(422)

    await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro', respostas: respostasCompletas('carro'),
    })
    const ok = await api.post(`/api/agenda/os/${id}/finish`, {
      observacoes: 'tudo certo', assinatura_nome: 'JOAO',
    })
    expect(ok.status).toBe(200)

    const ordem = await prisma.service_orders.findUnique({ where: { id: BigInt(id) } })
    expect(ordem!.observacoes).toBe('tudo certo')
    expect(ordem!.assinatura_nome).toBe('JOAO')
    expect(ordem!.data_conclusao).not.toBeNull()
  })

  it('concluir pelos dois caminhos nao manda duas pesquisas ao cliente', async () => {
    const id = await criarOrdem()
    await api.post(`/api/agenda/os/${id}/finish`, {})
    const segunda = await api.post(`/api/service-orders/${id}/finish`, {})
    // Desde 17/09/2026 a segunda conclusao e RECUSADA: antes ela regravava
    // `data_conclusao` e avisava o cliente de novo.
    expect(segunda.status).toBe(422)
    const pesquisas = await prisma.nps_responses.count({
      where: { service_order_id: BigInt(id) },
    })
    expect(pesquisas).toBeLessThanOrEqual(1)
  })
})
