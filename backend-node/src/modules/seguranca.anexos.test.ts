import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../test-support/dois-tenants.js'
import { prisma } from '../config/database.js'

/**
 * Anexos de fechamento — comprovante de pagamento e nota fiscal.
 *
 * O upload sempre conferiu a quem pertence o fechamento, mas nao havia rota
 * de download: os arquivos eram lidos direto de /uploads/ pelo nginx, sem
 * passar pela aplicacao e portanto sem autenticacao. Estes testes fixam o
 * contrato da rota nova, que valida tenant antes de entregar o arquivo.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
let payoutA: bigint
let payoutB: bigint

/**
 * A tabela tem UNIQUE em (tenant_id, tipo, pessoa_id, periodo).
 *
 * pessoa_id e periodo ficam FORA do alcance do seed de propositio: o seed cria
 * repasses usando o id real do vendedor (que num banco novo comeca em 1) e os
 * ultimos 12 meses. Usar pessoa_id 1 com o mes corrente colide — e colidia,
 * mas so em banco recem-criado: em banco ja usado os ids ja tinham derivado
 * para longe de 1, e o teste passava por acidente.
 */
let proximaPessoa = BigInt(910000)

async function criarPayout(tenantId: bigint, pessoaNome: string): Promise<bigint> {
  const p = await prisma.payouts.create({
    data: {
      tenant_id: tenantId, tipo: 'vendedor', pessoa_id: ++proximaPessoa,
      pessoa_nome: pessoaNome, periodo: '1999-01', valor_total: 100,
      status: 'pendente', ciclo: 'mensal',
      created_at: new Date(), updated_at: new Date(),
    },
  })
  return p.id
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()

  payoutA = await criarPayout(tenantA, 'Fechamento do tenant A')
  payoutB = await criarPayout(vizinho.tenantId, 'Fechamento do tenant B')
})

afterAll(async () => {
  await prisma.payouts.deleteMany({ where: { id: { in: [payoutA, payoutB] } } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

/**
 * O dono conseguir baixar parece obvio, mas e o unico caminho que os testes
 * de negacao acima nao provam — todos eles passariam com uma rota que recusa
 * SEMPRE. E e justamente dele que o app mobile passou a depender: a pasta
 * /uploads/ foi fechada, entao se esta rota nao entregar o arquivo, o botao
 * de ver anexo nao tem mais nenhum caminho alternativo.
 */
describe('o dono baixa o proprio anexo', () => {
  const CONTEUDO = 'comprovante-de-teste-conteudo-unico-9f3a'
  let arquivo: string | null = null
  /**
   * O nome imita o que o UPLOAD produz: `<tenant>-<payout>-<tipo>-<aleatorio>`.
   *
   * Antes era `teste-download-anexo.txt`, um nome que nenhuma linha do sistema
   * geraria. Funcionava porque a rota so conferia o dono do FECHAMENTO, e o
   * fechamento era mesmo do tenant A — mas a preparacao descrevia um estado
   * impossivel, e por isso deixou de passar quando a rota passou a exigir que
   * o ARQUIVO tambem fosse da empresa (05/09/2026). Corrigida a preparacao, e
   * nao a regra: o que o teste afirma — o dono baixa o proprio anexo — segue
   * igual.
   */
  let nomeDoArquivo = ''

  beforeAll(() => {
    // Mesma expressao da rota: se um dia o default mudar la, este teste
    // acompanha em vez de procurar o arquivo na pasta errada.
    const pasta = path.join(process.env.UPLOADS_DIR ?? '/app/storage/uploads', 'payouts')
    fs.mkdirSync(pasta, { recursive: true })
    nomeDoArquivo = `${tenantA}-${payoutA}-comprovante-a1b2c3d4e5f6.txt`
    arquivo = path.join(pasta, nomeDoArquivo)
    fs.writeFileSync(arquivo, CONTEUDO)
  })

  afterAll(() => {
    if (arquivo && fs.existsSync(arquivo)) fs.unlinkSync(arquivo)
  })

  it('entrega o arquivo com o conteudo intacto', async () => {
    await prisma.payouts.update({
      where: { id: payoutA },
      data: { comprovante_url: `/uploads/payouts/${nomeDoArquivo}` },
    })

    const r = await api.get(`/api/payouts/${payoutA}/comprovante`)
    expect(r.status, `dono recebeu ${r.status} ao baixar o proprio anexo`).toBe(200)
    expect(r.texto).toContain(CONTEUDO)

    await prisma.payouts.update({ where: { id: payoutA }, data: { comprovante_url: null } })
  })

  it('manda o arquivo como download, com extensao preservada', async () => {
    // O app usa a extensao para escolher com que aplicativo abrir.
    await prisma.payouts.update({
      where: { id: payoutA },
      data: { comprovante_url: `/uploads/payouts/${nomeDoArquivo}` },
    })

    const r = await api.get(`/api/payouts/${payoutA}/comprovante`)
    expect(r.status).toBe(200)
    expect(String(r.headers?.['content-disposition'] ?? '')).toMatch(/attachment;.*\.txt/)

    await prisma.payouts.update({ where: { id: payoutA }, data: { comprovante_url: null } })
  })

  it('404 quando a coluna aponta para arquivo que nao existe no disco', async () => {
    await prisma.payouts.update({
      where: { id: payoutA },
      data: { comprovante_url: '/uploads/payouts/nunca-existiu.pdf' },
    })

    const r = await api.get(`/api/payouts/${payoutA}/comprovante`)
    expect(r.status).toBe(404)

    await prisma.payouts.update({ where: { id: payoutA }, data: { comprovante_url: null } })
  })
})

describe('download de anexo de fechamento', () => {
  it('404 quando o fechamento nao tem anexo', async () => {
    const r = await api.get(`/api/payouts/${payoutA}/comprovante`)
    expect(r.status).toBe(404)
  })

  it('nao entrega anexo de fechamento de OUTRO tenant', async () => {
    // O caso que a rota existe para impedir.
    const r = await api.get(`/api/payouts/${payoutB}/comprovante`)
    expect([403, 404], `download cruzado devolveu ${r.status}`).toContain(r.status)
  })

  it('nao entrega nota fiscal de outro tenant', async () => {
    const r = await api.get(`/api/payouts/${payoutB}/nf`)
    expect([403, 404]).toContain(r.status)
  })

  it('exige autenticacao', async () => {
    const r = await api.get(`/api/payouts/${payoutA}/comprovante`, { token: null })
    expect(r.status).toBe(401)
  })

  it('404 para fechamento inexistente', async () => {
    const r = await api.get('/api/payouts/99999999/comprovante')
    expect(r.status).toBe(404)
  })

  it('nome de arquivo com travessia de diretorio nao escapa da pasta', async () => {
    // Se alguem gravar um caminho malicioso na coluna, o download precisa
    // recusar em vez de ler fora da pasta de anexos.
    await prisma.payouts.update({
      where: { id: payoutA },
      data: { comprovante_url: '/uploads/payouts/../../../../etc/passwd' },
    })
    const r = await api.get(`/api/payouts/${payoutA}/comprovante`)
    expect(r.status).toBe(404)
    expect(r.texto).not.toMatch(/root:|bin\/bash/)

    await prisma.payouts.update({ where: { id: payoutA }, data: { comprovante_url: null } })
  })

  /**
   * O FURO QUE ESTES DOIS FECHAM (05/09/2026).
   *
   * `comprovante_url` e `nf_url` eram texto livre aceito no corpo do
   * `PUT /payouts/:id` — e sao elas que dizem ao download QUAL arquivo
   * entregar. A conferencia de tenant olhava o FECHAMENTO, e o fechamento era
   * do proprio atacante: bastava apontar o proprio fechamento para o nome de
   * um anexo da outra empresa para receber comprovante de pagamento e nota
   * fiscal alheios.
   *
   * A correcao tem duas partes, e cada uma tem o seu teste aqui: os campos
   * sairam do corpo aceito, e o download passou a exigir que o NOME do arquivo
   * comece pelo id da empresa — que e como `handleUpload` sempre nomeou.
   */
  it('nao entrega arquivo cujo nome pertence a outra empresa', async () => {
    const pasta = path.join(process.env.UPLOADS_DIR ?? '/app/storage/uploads', 'payouts')
    fs.mkdirSync(pasta, { recursive: true })
    // Um anexo do vizinho, com o nome que o upload dele teria gerado.
    const doVizinho = `${vizinho.tenantId}-777-comprovante-ffeeddccbbaa.txt`
    const caminho = path.join(pasta, doVizinho)
    fs.writeFileSync(caminho, 'documento-financeiro-do-vizinho')

    try {
      // O fechamento e MEU; so o arquivo apontado e do vizinho.
      await prisma.payouts.update({
        where: { id: payoutA },
        data: { comprovante_url: `/uploads/payouts/${doVizinho}` },
      })

      const r = await api.get(`/api/payouts/${payoutA}/comprovante`)
      expect(r.status, `entregou anexo de outra empresa (${r.status})`).toBe(404)
      expect(r.texto).not.toContain('documento-financeiro-do-vizinho')
    } finally {
      await prisma.payouts.update({ where: { id: payoutA }, data: { comprovante_url: null } })
      if (fs.existsSync(caminho)) fs.unlinkSync(caminho)
    }
  })

  it('o PUT nao deixa mais escolher qual arquivo o download entrega', async () => {
    // A outra metade: mesmo que a checagem acima fosse removida um dia, o
    // valor nao pode voltar a chegar pelo corpo da requisicao.
    const r = await api.put(`/api/payouts/${payoutA}`, {
      comprovante_url: '/uploads/payouts/1-2-comprovante-deadbeefcafe.pdf',
      nf_url: '/uploads/payouts/1-2-nf-deadbeefcafe.pdf',
    })
    expect([200, 422], `PUT respondeu ${r.status}`).toContain(r.status)

    const depois = await prisma.payouts.findUnique({
      where: { id: payoutA }, select: { comprovante_url: true, nf_url: true },
    })
    expect(depois?.comprovante_url, 'o corpo do PUT gravou comprovante_url').toBeNull()
    expect(depois?.nf_url, 'o corpo do PUT gravou nf_url').toBeNull()
  })

  it('caminho absoluto na coluna tambem nao escapa', async () => {
    await prisma.payouts.update({
      where: { id: payoutA },
      data: { comprovante_url: 'C:/Windows/System32/drivers/etc/hosts' },
    })
    const r = await api.get(`/api/payouts/${payoutA}/comprovante`)
    expect(r.status).toBe(404)

    await prisma.payouts.update({ where: { id: payoutA }, data: { comprovante_url: null } })
  })
})

describe('upload de anexo', () => {
  it('exige autenticacao', async () => {
    const r = await api.post(`/api/payouts/${payoutA}/upload-comprovante`, {}, { token: null })
    expect(r.status).toBe(401)
  })

  it('nao permite anexar em fechamento de outro tenant', async () => {
    const r = await api.post(`/api/payouts/${payoutB}/upload-comprovante`, {})
    expect([403, 404, 422]).toContain(r.status)

    // O importante: nada foi gravado no registro do vizinho.
    const doVizinho = await prisma.payouts.findUnique({
      where: { id: payoutB }, select: { comprovante_url: true },
    })
    expect(doVizinho?.comprovante_url).toBeNull()
  })
})
