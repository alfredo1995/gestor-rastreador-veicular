import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../../config/database.js'
import {
  ehRepetivel, enfileirar, enfileirarSeRepetivel, reservarLote, registrarDesfecho,
  destravarPresas, OPERACOES, MAX_TENTATIVAS, SEM_ALVO,
} from './fila-de-repique.js'
import type { HttpClientResult } from '../../services/http-client.js'

/**
 * A fila de repique da sincronizacao.
 *
 * O que estes testes travam:
 *   - a recusa da trava de somente leitura NAO vai para a fila. E a guarda
 *     mais importante do arquivo: represar bloqueios faria o dia de desligar a
 *     trava virar uma avalanche de suspensoes decididas semanas antes, sobre
 *     clientes reais. Ela chega com `http_code: 0`, a mesma cara de um
 *     timeout, e sem a guarda seria classificada como repetivel
 *   - 4xx nao repica: aparelho apagado do outro lado nao volta a existir
 *     porque insistimos, e credencial errada repetida vira, para a
 *     plataforma, indistinguivel de quem testa senha
 *   - a ULTIMA intencao vence. O caso concreto: a regua manda bloquear com a
 *     plataforma fora, o cliente paga uma hora depois e a reativacao entra.
 *     Com duas linhas na fila, a ordem de drenagem decide — e quem pagou pode
 *     ficar sem rastreamento com o sistema achando que reativou
 *   - as tentativas voltam a ZERO na intencao nova: herdar o contador faria a
 *     reativacao de quem pagou nascer com quatro falhas e desistir na primeira
 *   - falha adia com backoff; falha definitiva encerra na hora; na ultima
 *     tentativa a linha vira `erro` com o motivo escrito nela
 *   - item preso em `executando` volta para a fila — senao ele fica invisivel
 *     E, por causa da dedupe, bloqueia toda intencao nova do mesmo alvo
 *
 * Uma empresa propria e criada e removida ao final.
 */

const MARCA = 'TESTE_FILA_REPIQUE'

let tenantId: bigint

const resposta = (over: Partial<HttpClientResult> = {}): HttpClientResult => ({
  success: false, http_code: 500, data: '', ...over,
})

const contagem = () => ({ concluidos: 0, adiados: 0, desistidos: 0 })

const lerLinhas = () =>
  prisma.fila_de_sincronizacao.findMany({ where: { tenant_id: tenantId }, orderBy: { id: 'asc' } })

beforeAll(async () => {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}`,
      cnpj: `94.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-94`,
      email: `fila.${sufixo}@repique-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  tenantId = t.id
})

beforeEach(async () => {
  await prisma.fila_de_sincronizacao.deleteMany({ where: { tenant_id: tenantId } })
})

afterAll(async () => {
  await prisma.fila_de_sincronizacao.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.deleteMany({ where: { id: tenantId } })
})

describe('o que merece nova tentativa', () => {
  it('sucesso nao repica', () => {
    expect(ehRepetivel(resposta({ success: true, http_code: 200 }))).toBe(false)
  })

  it('a requisicao que nem chegou repica', () => {
    expect(ehRepetivel(resposta({ http_code: 0, error: 'Connect Timeout Error' }))).toBe(true)
  })

  it.each([500, 502, 503, 504])('%i repica: pedido bom, servidor indisponivel', (codigo) => {
    expect(ehRepetivel(resposta({ http_code: codigo }))).toBe(true)
  })

  it.each([408, 429])('%i repica: o servidor esta literalmente pedindo isso', (codigo) => {
    expect(ehRepetivel(resposta({ http_code: codigo }))).toBe(true)
  })

  it.each([400, 401, 403, 404, 422])('%i NAO repica: nao melhora sem alguem mexer', (codigo) => {
    expect(ehRepetivel(resposta({ http_code: codigo }))).toBe(false)
  })

  /**
   * A guarda central. A recusa da trava chega com `http_code: 0` — exatamente
   * a mesma forma de um timeout de rede — e a unica coisa que as separa e o
   * nome da variavel dentro da mensagem.
   */
  it('a trava de somente leitura NAO repica, apesar de parecer timeout', () => {
    const travada = resposta({
      http_code: 0,
      error: 'Escrita na plataforma bloqueada: TRACKING_SOMENTE_LEITURA esta ligada (tentativa de PUT /api/devices/1).',
    })
    expect(ehRepetivel(travada)).toBe(false)
  })

  it('e nem chega a criar linha na fila', async () => {
    await enfileirarSeRepetivel(
      resposta({ http_code: 0, error: 'TRACKING_SOMENTE_LEITURA esta ligada' }),
      { tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '777', carga: { disabled: true } }
    )
    expect(await lerLinhas()).toHaveLength(0)
  })

  it('mas uma queda da plataforma cria', async () => {
    await enfileirarSeRepetivel(
      resposta({ http_code: 0, error: 'Connect Timeout Error' }),
      { tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '777', carga: { disabled: true } }
    )
    const linhas = await lerLinhas()
    expect(linhas).toHaveLength(1)
    expect(linhas[0]?.status).toBe('pendente')
  })
})

describe('enfileiramento', () => {
  it('grava operacao, alvo, carga e origem', async () => {
    await enfileirar({
      tenantId, operacao: OPERACOES.DEVICE_EXCLUIR, alvo: '4242', origem: 'tela:veiculos',
    })
    const [linha] = await lerLinhas()
    expect(linha?.operacao).toBe(OPERACOES.DEVICE_EXCLUIR)
    expect(linha?.alvo).toBe('4242')
    expect(linha?.origem).toBe('tela:veiculos')
    expect(linha?.status).toBe('pendente')
    expect(linha?.tentativas).toBe(0)
  })

  it('operacao de entrada nao tem alvo, e nao fica nula', async () => {
    await enfileirar({ tenantId, operacao: OPERACOES.CADASTROS })
    const [linha] = await lerLinhas()
    // NULL nao colide com NULL num indice unico: a dedupe deixaria de valer
    // justo para as linhas que mais se repetem.
    expect(linha?.alvo).toBe(SEM_ALVO)
  })

  /**
   * O desfecho que esta dedupe evita e o pior possivel numa cobranca, porque
   * acontece DEPOIS de a empresa receber: o cliente paga e continua sem ver o
   * proprio veiculo.
   */
  it('a ultima intencao vence, numa linha so', async () => {
    await enfileirar({
      tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '900', carga: { disabled: true },
    })
    await enfileirar({
      tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '900', carga: { disabled: false },
    })

    const linhas = await lerLinhas()
    expect(linhas, 'duas linhas fariam a ordem de drenagem decidir o desfecho').toHaveLength(1)
    expect(JSON.parse(linhas[0]?.carga ?? '{}')).toEqual({ disabled: false })
  })

  it('e as tentativas voltam a zero na intencao nova', async () => {
    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '901', carga: { disabled: true } })
    const [antes] = await lerLinhas()
    await registrarDesfecho({ id: antes!.id, tentativas: 3 }, { ok: false, detalhe: 'caiu' }, contagem())

    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '901', carga: { disabled: false } })
    const [depois] = await lerLinhas()
    expect(depois?.tentativas, 'herdar o contador faria a intencao nova desistir cedo').toBe(0)
    expect(depois?.proxima_tentativa, 'e ela pode ir agora, sem esperar o backoff da anterior').toBeNull()
  })

  it('alvos diferentes sao linhas diferentes', async () => {
    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '1' })
    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '2' })
    expect(await lerLinhas()).toHaveLength(2)
  })

  /**
   * Operacao que ninguem sabe executar viraria uma linha eternamente pendente
   * — invisivel, com cara de fila funcionando, e ainda bloqueando as intencoes
   * seguintes do mesmo alvo por causa da dedupe.
   */
  it('operacao desconhecida nao entra', async () => {
    const id = await enfileirar({
      tenantId,
      operacao: 'saida.inventada' as unknown as typeof OPERACOES.DEVICE_ATRIBUTOS,
      alvo: '1',
    })
    expect(id).toBeNull()
    expect(await lerLinhas()).toHaveLength(0)
  })
})

describe('reserva e desfecho', () => {
  async function umItem(alvo = '500') {
    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo, carga: { disabled: true } })
    const [item] = await reservarLote(tenantId, 10)
    return item!
  }

  it('a reserva tira o item da fila para quem vier depois', async () => {
    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '501' })
    expect(await reservarLote(tenantId, 10)).toHaveLength(1)
    expect(await reservarLote(tenantId, 10), 'o segundo nao pode levar o mesmo item').toHaveLength(0)
  })

  it('sucesso encerra o item', async () => {
    const item = await umItem()
    const c = contagem()
    await registrarDesfecho(item, { ok: true }, c)

    const [linha] = await lerLinhas()
    expect(linha?.status).toBe('concluido')
    expect(linha?.concluido_em).not.toBeNull()
    expect(linha?.erro).toBeNull()
    expect(c.concluidos).toBe(1)
  })

  it('falha adia, com o motivo escrito na linha', async () => {
    const item = await umItem()
    const c = contagem()
    await registrarDesfecho(item, { ok: false, detalhe: 'HTTP 503 - indisponivel' }, c)

    const [linha] = await lerLinhas()
    expect(linha?.status).toBe('pendente')
    expect(linha?.tentativas).toBe(1)
    expect(linha?.erro).toContain('503')
    expect(linha?.proxima_tentativa).not.toBeNull()
    expect(c.adiados).toBe(1)
  })

  it('e o item adiado nao volta antes da hora', async () => {
    const item = await umItem()
    await registrarDesfecho(item, { ok: false, detalhe: 'caiu' }, contagem())
    expect(await reservarLote(tenantId, 10), 'reservar antes da hora anularia o backoff').toHaveLength(0)
  })

  it('falha definitiva encerra sem gastar as tentativas restantes', async () => {
    const item = await umItem()
    const c = contagem()
    await registrarDesfecho(item, { ok: false, detalhe: 'HTTP 404 - aparelho nao existe', definitiva: true }, c)

    const [linha] = await lerLinhas()
    expect(linha?.status).toBe('erro')
    expect(linha?.tentativas, 'insistir nao faz o aparelho voltar a existir').toBe(1)
    expect(c.desistidos).toBe(1)
  })

  it('na ultima tentativa a linha e dada por perdida, com o motivo', async () => {
    const item = await umItem()
    const c = contagem()
    await registrarDesfecho({ id: item.id, tentativas: MAX_TENTATIVAS - 1 }, { ok: false, detalhe: 'caiu de novo' }, c)

    const [linha] = await lerLinhas()
    expect(linha?.status).toBe('erro')
    expect(linha?.erro).toBe('caiu de novo')
    expect(linha?.proxima_tentativa, 'linha perdida nao volta a ser buscada').toBeNull()
    expect(c.desistidos).toBe(1)
  })
})

describe('itens presos', () => {
  /**
   * Acontece quando o processo morre entre a reserva e a gravacao do
   * resultado: deploy no meio da rodada, container reiniciado, OOM.
   */
  it('volta para a fila o que ficou em executando tempo demais', async () => {
    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '600' })
    const [item] = await reservarLote(tenantId, 10)

    // Envelhece a reserva para alem da janela de destrave.
    await prisma.fila_de_sincronizacao.update({
      where: { id: item!.id },
      data: { updated_at: new Date(Date.now() - 60 * 60_000) },
    })

    expect(await destravarPresas(tenantId)).toBe(1)
    expect(
      await reservarLote(tenantId, 10),
      'sem o destrave a linha fica invisivel E bloqueia toda intencao nova do mesmo alvo'
    ).toHaveLength(1)
  })

  it('mas nao devolve o que acabou de ser reservado', async () => {
    await enfileirar({ tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo: '601' })
    await reservarLote(tenantId, 10)
    // Devolver cedo demais e pior: a chamada original pode estar em voo, e a
    // operacao sairia duas vezes.
    expect(await destravarPresas(tenantId)).toBe(0)
  })
})
