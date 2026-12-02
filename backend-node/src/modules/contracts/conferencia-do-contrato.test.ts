import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { FAIXA_CONTRATOS, geradorDeIp } from '../../test-support/enderecos-de-teste.js'
import { prisma } from '../../config/database.js'
import {
  conferir, impressaoDoTexto, impressaoValida,
  nomeMascarado, documentoMascarado, MINIMO_DA_IMPRESSAO,
} from './conferencia-do-contrato.js'

/**
 * Conferir um contrato pela impressao do rodape.
 *
 * ─── O que estes testes protegem ──────────────────────────────────────
 *
 * 1. **Coluna adulterada NAO confirma.** E a garantia central. A coluna
 *    `contracts.impressao` e um INDICE: aponta o candidato. Quem decide e o
 *    RECALCULO do SHA-256 sobre `conteudo`. Sem esse passo, quem conseguisse
 *    escrever na coluna faria o sistema confirmar um documento que nao
 *    corresponde ao texto guardado — e a conferencia viraria o oposto do que
 *    existe para ser.
 *
 * 2. **O codigo CURTO do rodape funciona.** Sao 16 caracteres em toda pagina,
 *    e 64 so no bloco de assinatura. Quem tem uma folha solta tem 16. Recusar
 *    o curto faria o rodape continuar sem servir para nada — e o rodape existe
 *    porque "pagina solta de contrato circula" (v6.8.16).
 *
 * 3. **CPF e nome nao vazam.** A impressao pode ser encaminhada SEM o
 *    documento. Conferir e diferente de divulgar.
 *
 * 4. **A rota e PUBLICA.** Ela existe para quem nao tem acesso ao painel — o
 *    cliente, o advogado do outro lado, o juiz. Com login, a impressao
 *    continuaria sem ter onde ser conferida.
 */

let api: ApiDeTeste
let tenantA: number
const criados: bigint[] = []

/**
 * A rota publica tem limite por IP (20 a cada 5 min). Um IP por chamada evita
 * que estes testes gastem a cota uns dos outros — e a faixa vem do registro
 * unico, e nao escrita a mao. Ver test-support/enderecos-de-teste.ts.
 */
const proximoIp = geradorDeIp(FAIXA_CONTRATOS)

/** Sem sessao: quem confere um contrato nao tem conta no painel. */
const semLogin = () => ({ token: null, ip: proximoIp() })

const CONTEUDO = 'CONTRATO DE PRESTACAO DE SERVICOS\n\nCLIENTE: FULANO DE TAL\nPLACA: ABC1D23\n'

async function criarContrato(over: Record<string, unknown> = {}): Promise<{ id: bigint; impressao: string }> {
  const impressao = impressaoDoTexto(CONTEUDO)
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  const c = await prisma.contracts.create({
    data: {
      tenant_id: BigInt(tenantA),
      client_id: cliente!.id,
      conteudo: CONTEUDO,
      impressao,
      token: `tk-conf-${Date.now()}-${criados.length}`,
      status: 'assinado',
      assinado_em: new Date('2026-08-20T14:30:00Z'),
      assinatura_nome: 'JOAO DA SILVA',
      assinatura_cpf: '123.456.789-09',
      created_at: new Date(),
      updated_at: new Date(),
      ...over,
    },
    select: { id: true },
  })
  criados.push(c.id)
  return { id: c.id, impressao }
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
})

afterAll(async () => {
  if (criados.length) await prisma.contracts.deleteMany({ where: { id: { in: criados } } })
  await api.encerrar()
})

describe('a regra, sem banco', () => {
  const contrato = {
    id: 7n, conteudo: CONTEUDO, status: 'assinado',
    assinado_em: new Date('2026-08-20T14:30:00Z'),
    assinatura_nome: 'JOAO DA SILVA', assinatura_cpf: '123.456.789-09',
    empresa_nome: 'APOLLOSAT',
  }

  it('confere pela impressao completa', () => {
    const r = conferir(impressaoDoTexto(CONTEUDO), contrato)
    expect(r.confere).toBe(true)
    expect(r.documento?.referencia).toBe('CT-000007')
  })

  /** O caso da folha solta: o rodape so tem 16 caracteres. */
  it('confere pelo codigo CURTO do rodape', () => {
    const curto = impressaoDoTexto(CONTEUDO).slice(0, MINIMO_DA_IMPRESSAO)
    expect(curto).toHaveLength(16)
    expect(conferir(curto, contrato).confere).toBe(true)
  })

  /**
   * A GARANTIA CENTRAL. A coluna apontou este contrato, mas o texto guardado
   * nao produz a impressao perguntada — entao nao confere.
   */
  it('NAO confirma quando o texto guardado nao produz a impressao', () => {
    const outra = impressaoDoTexto('UM TEXTO COMPLETAMENTE DIFERENTE')
    const r = conferir(outra, contrato)
    expect(r.confere, 'a coluna mandou, mas quem decide e o recalculo').toBe(false)
    expect(r.motivo).toBe('conteudo_nao_bate')
    expect(r.documento).toBeUndefined()
  })

  it('recusa formato invalido antes de olhar qualquer documento', () => {
    for (const ruim of ['', 'abc', 'ZZZZZZZZZZZZZZZZ', '9f2a41c8b0d7e35']) {
      expect(conferir(ruim, contrato).motivo, `${ruim} passou`).toBe('formato')
    }
    expect(impressaoValida('9f2a41c8b0d7e35a')).toBe(true)
  })

  it('impressao que nao existe responde sem revelar nada', () => {
    const r = conferir(impressaoDoTexto('nada'), null)
    expect(r.confere).toBe(false)
    expect(r.motivo).toBe('nao_encontrado')
    expect(r.documento).toBeUndefined()
  })
})

describe('o que a resposta esconde', () => {
  it('o nome sai mascarado, mas ainda reconhecivel', () => {
    expect(nomeMascarado('JOAO DA SILVA')).toBe('J*** D* S****')
    expect(nomeMascarado(null)).toBeNull()
  })

  it('o CPF mostra so os tres digitos do meio', () => {
    expect(documentoMascarado('123.456.789-09')).toBe('***.456.***-**')
    expect(documentoMascarado('12345678909')).toBe('***.456.***-**')
  })

  it('o conteudo do contrato NAO sai na conferencia', () => {
    const r = conferir(impressaoDoTexto(CONTEUDO), {
      id: 7n, conteudo: CONTEUDO, status: 'assinado', assinado_em: new Date(),
      assinatura_nome: 'JOAO DA SILVA', assinatura_cpf: '123.456.789-09',
    })
    expect(JSON.stringify(r)).not.toContain('PLACA: ABC1D23')
  })
})

describe('a rota publica', () => {
  it('confere sem login, pelo codigo do rodape', async () => {
    const { impressao } = await criarContrato()
    const curto = impressao.slice(0, MINIMO_DA_IMPRESSAO)

    // `semAutenticacao` de proposito: quem confere nao tem conta no painel.
    const r = await api.get(`/api/contracts/verificar/${curto}`, semLogin())

    expect(r.status, `devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
    expect(r.json.data.confere).toBe(true)
    expect(r.json.data.documento.status).toBe('assinado')
  })

  it('nao entrega CPF nem nome completos', async () => {
    const { impressao } = await criarContrato()
    const r = await api.get(`/api/contracts/verificar/${impressao}`, semLogin())

    const corpo = r.texto
    expect(corpo, 'o CPF inteiro vazou').not.toContain('123.456.789-09')
    expect(corpo, 'o CPF sem mascara vazou').not.toContain('12345678909')
    expect(corpo, 'o nome inteiro vazou').not.toContain('JOAO DA SILVA')
    expect(corpo).toContain('***.456.***-**')
  })

  /**
   * Adultera a COLUNA para apontar um contrato cujo texto nao corresponde.
   * Sem o recalculo, a rota confirmaria.
   */
  it('coluna adulterada nao produz confirmacao', async () => {
    const mentira = impressaoDoTexto('CONTRATO QUE NUNCA EXISTIU')
    const { id } = await criarContrato()
    await prisma.contracts.update({ where: { id }, data: { impressao: mentira } })

    const r = await api.get(`/api/contracts/verificar/${mentira}`, semLogin())

    expect(r.status).toBe(200)
    expect(r.json.data.confere, 'a rota confirmou um documento pelo indice, sem conferir o texto').toBe(false)
    expect(r.json.data.motivo).toBe('conteudo_nao_bate')
  })

  it('impressao inexistente responde 200, e nao 404', async () => {
    // 404 diferenciaria "nao existe" de "existe e nao bate" — informacao sobre
    // documento alheio para quem so tem um hash.
    const r = await api.get(
      `/api/contracts/verificar/${impressaoDoTexto('nunca gerado')}`, semLogin()
    )
    expect(r.status).toBe(200)
    expect(r.json.data.confere).toBe(false)
  })
})
