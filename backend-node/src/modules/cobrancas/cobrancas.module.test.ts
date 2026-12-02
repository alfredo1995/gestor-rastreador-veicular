import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { GATEWAYS, GATEWAY_POR_CHAVE, gatewayDaEmpresa, registroParaTela } from '../../services/billing/registro.js'
import { adaptadorAsaasCom } from '../../services/billing/asaas/asaas.adaptador.js'
import { adaptadorEfiCom } from '../../services/billing/efi/efi.adaptador.js'
import { EfiCliente } from '../../services/billing/efi/efi-cliente.js'
import { adaptadorMercadoPagoCom } from '../../services/billing/mercadopago/mercadopago.adaptador.js'
import { MercadoPagoCliente } from '../../services/billing/mercadopago/mercadopago-cliente.js'
import { adaptadorCoraCom } from '../../services/billing/cora/cora.adaptador.js'
import { CoraCliente } from '../../services/billing/cora/cora-cliente.js'
import { adaptadorInterCom } from '../../services/billing/inter/inter.adaptador.js'
import { InterCliente } from '../../services/billing/inter/inter-cliente.js'
import { AsaasService } from '../../services/billing/asaas-service.js'
import { darBaixaManual, historicoDeBaixas } from './cobrancas.service.js'

/**
 * COBRANCAS.
 *
 * O que estes testes protegem, em ordem de quanto custa errar:
 *
 *  1. **Dinheiro entrar duas vezes ou nao entrar.** Baixa manual e o unico
 *     caminho pelo qual uma fatura vira paga sem o gateway confirmar. Ela
 *     precisa ser atomica (fatura paga E lancamento gravado) e auditavel.
 *  2. **A traducao do gateway.** Status, meio de pagamento e webhook do Asaas
 *     viram vocabulario do RASTOR no adaptador. `REFUNDED` virar `cancelado`
 *     em vez de `estornado` esconderia chargeback no relatorio.
 *  3. **O contrato do registro.** Gateway declarado sem adaptador precisa
 *     dizer "ainda nao saiu", e nao explodir quando alguem o escolhe.
 *
 * Nao ha credencial de gateway em ambiente nenhum, entao o que fala com a rede
 * e exercitado sobre um cliente FALSO. A traducao — que e o que este codigo
 * acrescenta — e testada de verdade.
 */

let api: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho
const faturasCriadas: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  if (faturasCriadas.length) {
    await prisma.payments.deleteMany({ where: { invoice_id: { in: faturasCriadas } } })
    await prisma.invoices.deleteMany({ where: { id: { in: faturasCriadas } } })
  }
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

/** Fatura pendente descartavel. */
async function criarFatura(valor = 100, tenantId = tenantA): Promise<bigint> {
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantId) }, select: { id: true },
  })
  const agora = new Date()
  const inv = await prisma.invoices.create({
    data: {
      tenant_id: BigInt(tenantId),
      client_id: cliente?.id ?? null,
      valor,
      status: 'pendente',
      vencimento: agora,
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })
  faturasCriadas.push(inv.id)
  return inv.id
}

/** Cliente Asaas falso: devolve o que se mandar, sem rede. */
function asaasFalso(respostas: Record<string, unknown>): AsaasService {
  const api = new AsaasService('chave-de-teste', true)
  for (const [metodo, resposta] of Object.entries(respostas)) {
    // @ts-expect-error substituicao proposital de metodo para teste
    api[metodo] = async () => resposta
  }
  return api
}

// ────────────────────────────────────────────────────────────

describe('registro de gateways', () => {
  it('toda chave e unica', () => {
    const vistas = new Set<string>()
    for (const g of GATEWAYS) {
      expect(vistas.has(g.chave), `chave repetida: ${g.chave}`).toBe(false)
      vistas.add(g.chave)
    }
  })

  /**
   * Gateway declarado sem adaptador e proposital — a tela mostra o roteiro.
   * Mas ele precisa dizer POR QUE ainda nao saiu, senao vira promessa vazia.
   */
  it('gateway nao implementado declara o motivo', () => {
    for (const g of GATEWAYS) {
      if (g.implementado) continue
      expect(g.montar, `${g.chave} nao implementado mas tem construtor`).toBeUndefined()
      expect(g.observacao, `${g.chave} nao diz por que ainda nao saiu`).toBeTruthy()
    }
  })

  it('gateway implementado tem construtor', () => {
    for (const g of GATEWAYS.filter((x) => x.implementado)) {
      expect(g.montar, `${g.chave} implementado sem construtor`).toBeTypeOf('function')
    }
  })

  /**
   * As tres razoes de nao haver gateway pedem mensagens diferentes na tela.
   * Devolver `null` para as tres faria "nao configurou" e "ainda nao existe"
   * virarem o mesmo erro, e o operador procuraria a credencial que falta num
   * gateway que nunca vai funcionar.
   */
  it('distingue nao escolhido de nao implementado', async () => {
    const semEscolha = await gatewayDaEmpresa(BigInt(tenantA), null)
    expect(semEscolha.motivo).toBe('nao_escolhido')

    // Todos os cinco gateways do registro estao implementados desde
    // 23/08/2026, entao `nao_implementado` so acontece com chave inexistente
    // — que e o caso do operador que digitou errado, ou de uma configuracao
    // sobrevivente de um gateway que foi removido.
    const naoSaiu = await gatewayDaEmpresa(BigInt(tenantA), 'banco-que-nao-existe')
    expect(naoSaiu.motivo).toBe('nao_implementado')
    expect(naoSaiu.mensagem).toContain('banco-que-nao-existe')

    const inexistente = await gatewayDaEmpresa(BigInt(tenantA), 'banco-inventado')
    expect(inexistente.motivo).toBe('nao_implementado')
  })

  /** Asaas escolhido sem credencial: existe, mas nao da para usar. */
  it('gateway implementado sem credencial devolve sem_credencial', async () => {
    const r = await gatewayDaEmpresa(BigInt(tenantA), 'asaas')
    // O tenant de teste nao tem credencial de Asaas cadastrada.
    if (!r.gateway) {
      expect(r.motivo).toBe('sem_credencial')
      expect(r.registro?.chave).toBe('asaas')
    }
  })

  it('o registro para a tela nao vaza construtor', () => {
    for (const g of registroParaTela()) {
      expect(Object.keys(g)).not.toContain('montar')
    }
  })

  /**
   * A capacidade e declarada DUAS vezes: no registro (que a tela le para
   * decidir o que oferecer) e no adaptador (que e quem de fato sabe). Nada
   * obrigava as duas a concordarem.
   *
   * Divergir aqui e caro nos dois sentidos: a menos, a tela esconde do
   * operador algo que o gateway faz; a mais, ele clica e descobre no erro —
   * que e exatamente o que `capacidades` existe para evitar.
   *
   * Nao e hipotese. Ate 23/08/2026 os quatro nao implementados herdavam UMA
   * constante `PLANEJADO` com `carne: false`, e a Cora faz carne de 24
   * parcelas. Um default compartilhado entre coisas diferentes apagou a
   * diferenca, e ninguem viu porque nada olhava.
   */
  it('registro e adaptador declaram as mesmas capacidades', () => {
    /**
     * Monta o adaptador sobre um cliente FALSO, e nao por `montar()`.
     *
     * `montar()` devolve `null` sem credencial — e nao ha credencial de
     * gateway em ambiente nenhum. Comparar por ele deixaria o teste passar
     * sem comparar nada, que e a forma mais cara de teste verde. Aqui, o
     * gateway implementado que nao tiver fabrica cai no `toBeTypeOf` abaixo:
     * quem acrescentar o proximo adaptador e obrigado a acrescentar a
     * comparacao junto.
     */
    const FABRICAS: Record<string, () => { chave: string; capacidades: unknown }> = {
      asaas: () => adaptadorAsaasCom(asaasFalso({})),
      efi: () => adaptadorEfiCom(
        new EfiCliente({ clientId: 'x', clientSecret: 'y', baseUrl: '', homologacao: true, tenantId: BigInt(1) })
      ),
      mercadopago: () => adaptadorMercadoPagoCom(new MercadoPagoCliente({ accessToken: 'TEST-x' })),
      cora: () => adaptadorCoraCom(new CoraCliente({
        clientId: 'x', certificado: 'c', chavePrivada: 'k', baseUrl: '', stage: true, tenantId: BigInt(1),
      })),
      inter: () => adaptadorInterCom(new InterCliente({
        clientId: 'x', clientSecret: 'y', certificado: 'c', chavePrivada: 'k',
        baseUrl: '', sandbox: true, tenantId: BigInt(1),
      })),
    }

    for (const g of GATEWAYS.filter((x) => x.implementado)) {
      const fabrica = FABRICAS[g.chave]
      expect(fabrica, `${g.chave} implementado mas sem fabrica falsa no teste`).toBeTypeOf('function')
      const adaptador = fabrica!()
      expect(adaptador.capacidades, `${g.chave}: registro x adaptador`).toEqual(g.capacidades)
      expect(adaptador.chave, `${g.chave}: chave divergente`).toBe(g.chave)
    }
  })

  /**
   * A guarda acima so vale se ela ENXERGA a divergencia. Sem esta prova,
   * "passou" seria indistinguivel de "comparou o objeto com ele mesmo" — foi
   * o que aconteceu com a guarda de modais em 21/08, verde por engano.
   */
  it('a guarda de capacidades enxerga uma divergencia', () => {
    const real = adaptadorAsaasCom(asaasFalso({}))
    const registroTorto = { ...real.capacidades, carne: !real.capacidades.carne }
    expect(real.capacidades).not.toEqual(registroTorto)
  })

  /**
   * `observacao` de gateway nao implementado vai para a TELA do operador e
   * ordena a fila de trabalho. Ate 23/08/2026 os quatro repetiam "aguarda
   * credencial de homologacao" — frase deduzida, nunca conferida, e errada
   * para Efi (nao exige certificado, homologacao abre sozinha) e para Inter
   * (o sandbox existe; falta a conta PJ).
   *
   * Motivo generico e pior que motivo nenhum: parece resposta e nao e. Se
   * dois gateways dao a mesma explicacao, uma delas quase certamente foi
   * copiada em vez de apurada.
   */
  it('cada gateway nao implementado da um motivo proprio', () => {
    const vistos = new Map<string, string>()
    for (const g of GATEWAYS.filter((x) => !x.implementado)) {
      const motivo = (g.observacao ?? '').trim()
      expect(motivo.length, `${g.chave}: motivo vazio`).toBeGreaterThan(20)
      const anterior = vistos.get(motivo)
      expect(anterior, `${g.chave} repete o motivo de ${anterior}`).toBeUndefined()
      vistos.set(motivo, g.chave)
    }
  })

  /**
   * `implementado` e `exercitado` respondem perguntas diferentes: "existe
   * codigo?" e "esse codigo ja falou com a API de verdade?".
   *
   * O caso perigoso e o do meio — codigo escrito, testado so sobre cliente
   * falso, e ligado. Ele parece pronto e nao esta: se o gateway chamar
   * `charge_id` de outra coisa, os testes seguem verdes e a falha aparece no
   * dia em que um cliente real for cobrado. Quem for ligar precisa ler isso
   * ANTES, e por isso a observacao passa a ser obrigatoria tambem aqui.
   */
  it('gateway ligado sem ter sido exercitado avisa na tela', () => {
    for (const g of GATEWAYS.filter((x) => x.implementado && !x.exercitado)) {
      expect(g.observacao, `${g.chave}: ligado, nao exercitado e sem aviso`).toBeTruthy()
      expect(
        (g.observacao ?? '').toLowerCase(),
        `${g.chave}: o aviso precisa dizer que falta exercitar`
      ).toContain('exercitado')
    }
  })

  /** O que a tela recebe precisa carregar o aviso — senao ele morre aqui. */
  it('o registro para a tela leva exercitado junto', () => {
    for (const g of registroParaTela()) {
      expect(Object.keys(g), `${g.chave}`).toContain('exercitado')
    }
  })

  /**
   * Campo de credencial declarado tem de EXISTIR como coluna.
   *
   * A tela monta o formulario a partir desta lista e grava em
   * `tenant_integrations`. Declarar `campo: 'certificado'` — que parece o
   * nome certo e nao e coluna nenhuma — produziria um campo que o operador
   * preenche, que a tela salva sem reclamar e que o adaptador nunca le. O
   * sintoma seria "configurei e nao funciona", sem erro em lugar nenhum.
   *
   * As quatro colunas de segredo (`api_key`, `api_secret`, `senha`, `token`)
   * sao as cifradas por `integrations.routes.ts`. `url` e `usuario` sao texto
   * comum, e por isso nao podem ser marcadas como segredo: seriam gravadas em
   * claro com cara de protegidas.
   */
  it('campo de credencial existe como coluna, e segredo vai em coluna cifrada', () => {
    const COLUNAS_CIFRADAS = new Set(['api_key', 'api_secret', 'senha', 'token'])
    const COLUNAS_ABERTAS = new Set(['url', 'usuario', 'session_id', 'config_extra'])

    for (const g of GATEWAYS) {
      for (const c of g.credenciais) {
        const existe = COLUNAS_CIFRADAS.has(c.campo) || COLUNAS_ABERTAS.has(c.campo)
        expect(existe, `${g.chave}: "${c.campo}" nao e coluna de tenant_integrations`).toBe(true)
        if (c.segredo) {
          expect(
            COLUNAS_CIFRADAS.has(c.campo),
            `${g.chave}: "${c.campo}" e declarado segredo mas a coluna nao e cifrada`
          ).toBe(true)
        }
      }
    }
  })

  /** Dois campos na mesma coluna: um sobrescreveria o outro em silencio. */
  it('nenhum gateway usa a mesma coluna duas vezes', () => {
    for (const g of GATEWAYS) {
      const usadas = g.credenciais.map((c) => c.campo)
      expect(new Set(usadas).size, `${g.chave}: coluna repetida em ${usadas.join(', ')}`).toBe(usadas.length)
    }
  })
})

// ────────────────────────────────────────────────────────────

describe('adaptador Asaas — traducao', () => {
  const adaptador = adaptadorAsaasCom(asaasFalso({}))

  it('declara as capacidades que o Asaas tem', () => {
    expect(adaptador.capacidades.pix).toBe(true)
    expect(adaptador.capacidades.carne).toBe(true)
    expect(adaptador.capacidades.assinatura).toBe(true)
  })

  /**
   * `REFUNDED` e `CHARGEBACK_*` sao ESTORNO, nao cancelamento: cancelado nunca
   * foi pago, estornado foi pago e o dinheiro voltou. Somar os dois esconderia
   * chargeback no relatorio de recebimento.
   */
  it('estorno nao vira cancelamento', () => {
    const estornado = adaptador.interpretarWebhook({
      event: 'PAYMENT_REFUNDED',
      payment: { id: 'pay_1', status: 'REFUNDED', value: 50 },
    })
    expect(estornado?.status).toBe('estornado')

    const cancelado = adaptador.interpretarWebhook({
      event: 'PAYMENT_DELETED',
      payment: { id: 'pay_2', status: 'DELETED', value: 50 },
    })
    expect(cancelado?.status).toBe('cancelado')
  })

  it('traduz pagamento confirmado com valor e data', () => {
    const e = adaptador.interpretarWebhook({
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_3', status: 'RECEIVED', value: 199.9, clientPaymentDate: '2026-08-20' },
    })
    expect(e?.status).toBe('pago')
    expect(e?.valorPago).toBe(199.9)
    expect(e?.pagoEm?.toISOString().slice(0, 10)).toBe('2026-08-20')
  })

  /**
   * O Asaas manda evento de nota fiscal e de transferencia no MESMO canal.
   * Tratar isso como erro faria ele reenviar para sempre um evento que ninguem
   * precisava.
   */
  it('payload sem cobranca devolve null, e nao erro', () => {
    expect(adaptador.interpretarWebhook({ event: 'INVOICE_AUTHORIZED', invoice: { id: 'nf_1' } })).toBeNull()
    expect(adaptador.interpretarWebhook({})).toBeNull()
  })

  it('status que o RASTOR nao conhece devolve null', () => {
    const e = adaptador.interpretarWebhook({
      event: 'PAYMENT_X', payment: { id: 'pay_9', status: 'STATUS_INVENTADO' },
    })
    expect(e).toBeNull()
  })

  /**
   * O `POST /payments` NAO devolve o copia-e-cola nem a linha digitavel — sao
   * dois endpoints a mais. Era isto que faltava: a fatura nascia com o link da
   * pagina e nada que o cliente pudesse colar no app do banco.
   */
  it('busca o PIX numa chamada separada e devolve copia-e-cola', async () => {
    const comPix = adaptadorAsaasCom(asaasFalso({
      createCharge: { success: true, data: { id: 'pay_pix', status: 'PENDING', billingType: 'PIX', value: 10, dueDate: '2026-09-01' } },
      getPixQrCode: { success: true, data: { payload: '00020126BR.GOV.BCB.PIX', encodedImage: 'iVBORw0KG' } },
      getBoletoLine: { success: false },
    }))

    const r = await comPix.criarCobranca({
      valor: 10, vencimento: new Date('2026-09-01'), descricao: 'teste',
      referenciaExterna: '1', meio: 'pix',
      pagador: { nome: 'X', documento: '1', email: null, telefone: null },
    }, 'cus_1')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.pix?.copiaECola).toContain('BR.GOV.BCB.PIX')
    expect(r.dados.pix?.qrcodeBase64).toBe('iVBORw0KG')
    expect(r.dados.meio).toBe('pix')
  })

  /**
   * Falha ao buscar o QR Code NAO derruba a emissao: a cobranca existe e o
   * link de pagamento funciona. Trocar cobranca incompleta por cobranca
   * nenhuma seria pior.
   */
  it('cobranca sobrevive a falha na busca do PIX', async () => {
    const semPix = adaptadorAsaasCom(asaasFalso({
      createCharge: { success: true, data: { id: 'pay_x', status: 'PENDING', billingType: 'PIX', value: 10 } },
      getPixQrCode: { success: false, error: 'fora do ar' },
      getBoletoLine: { success: false },
    }))
    const r = await semPix.criarCobranca({
      valor: 10, vencimento: new Date(), descricao: 't', referenciaExterna: '1',
      meio: 'pix', pagador: { nome: 'X', documento: '1', email: null, telefone: null },
    }, 'cus_1')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.dados.pix).toBeNull()
  })

  /**
   * Carne: mandar o TOTAL junto com `installmentCount` faria o Asaas criar N
   * cobrancas do valor cheio. O que vai e `installmentValue`.
   */
  it('carne manda o valor da PARCELA, nao o total', async () => {
    let corpoEnviado: Record<string, unknown> = {}
    const api = new AsaasService('k', true)
    // @ts-expect-error substituicao proposital
    api.createCharge = async (corpo: Record<string, unknown>) => {
      corpoEnviado = corpo
      return { success: true, data: { id: 'pay_c', status: 'PENDING', billingType: 'BOLETO', value: 100 } }
    }
    // @ts-expect-error substituicao proposital
    api.getBoletoLine = async () => ({ success: false })

    await adaptadorAsaasCom(api).criarCobranca({
      valor: 1200, vencimento: new Date('2026-09-10'), descricao: 'Carne',
      referenciaExterna: '9', meio: 'boleto', parcelas: 12,
      pagador: { nome: 'X', documento: '1', email: null, telefone: null },
    }, 'cus_1')

    expect(corpoEnviado.installmentCount).toBe(12)
    expect(corpoEnviado.installmentValue).toBe(100)
    expect(corpoEnviado.value, 'mandou o total junto — o Asaas criaria 12x o valor cheio').toBeUndefined()
  })
})

// ────────────────────────────────────────────────────────────

describe('baixa manual', () => {
  it('marca a fatura como paga e grava o lancamento', async () => {
    const id = await criarFatura(250)
    const r = await darBaixaManual(BigInt(tenantA), id, {
      valor: 250,
      dataPagamento: new Date('2026-08-20T12:00:00Z'),
      formaPagamento: 'transferencia',
      observacao: 'Transferencia recebida no Banco do Brasil em 20/08.',
      usuarioId: BigInt(2),
    })

    expect(r.diferenca).toBe(0)

    const inv = await prisma.invoices.findUnique({ where: { id }, select: { status: true, data_pagamento: true } })
    expect(inv?.status).toBe('pago')
    expect(inv?.data_pagamento).not.toBeNull()

    const pag = await prisma.payments.findFirst({ where: { invoice_id: id } })
    expect(pag?.origem).toBe('manual')
    expect(Number(pag?.usuario_id)).toBe(2)
    expect(pag?.observacao).toContain('Banco do Brasil')
    expect(pag?.registrado_em, 'nao gravou QUANDO foi lancado').not.toBeNull()
  })

  /**
   * Baixa de valor diferente do cobrado e comum — acordo, desconto. O que nao
   * pode e passar despercebida: a tela mostra a diferenca em vez de deixar
   * alguem descobrir na conciliacao.
   */
  it('devolve a diferenca quando o valor pago nao e o cobrado', async () => {
    const id = await criarFatura(300)
    const r = await darBaixaManual(BigInt(tenantA), id, {
      valor: 250, dataPagamento: new Date(), formaPagamento: 'acordo',
      observacao: 'Acordo de R$ 250 fechado com o cliente.', usuarioId: BigInt(2),
    })
    expect(r.diferenca).toBe(-50)
    expect(r.valor_da_fatura).toBe(300)
  })

  it('recusa baixa em fatura ja paga', async () => {
    const id = await criarFatura(100)
    await darBaixaManual(BigInt(tenantA), id, {
      valor: 100, dataPagamento: new Date(), formaPagamento: 'dinheiro',
      observacao: 'Recebido em especie no escritorio.', usuarioId: BigInt(2),
    })
    await expect(
      darBaixaManual(BigInt(tenantA), id, {
        valor: 100, dataPagamento: new Date(), formaPagamento: 'dinheiro',
        observacao: 'Segunda tentativa.', usuarioId: BigInt(2),
      })
    ).rejects.toMatchObject({ status: 422 })
  })

  it('o historico diz quem deu a baixa e por que', async () => {
    const id = await criarFatura(180)
    await darBaixaManual(BigInt(tenantA), id, {
      valor: 180, dataPagamento: new Date(), formaPagamento: 'pix_direto',
      observacao: 'PIX na chave da empresa, fora do gateway.', usuarioId: BigInt(2),
    })

    const hist = await historicoDeBaixas(BigInt(tenantA), id)
    expect(hist.length).toBe(1)
    expect(hist[0]?.origem).toBe('manual')
    expect(hist[0]?.usuario, 'nao resolveu o nome do usuario').toBeTruthy()
    expect(hist[0]?.observacao).toContain('fora do gateway')
  })

  it('fatura de outra empresa nao pode ser baixada', async () => {
    const idDoVizinho = await criarFatura(90, Number(vizinho.tenantId))
    await expect(
      darBaixaManual(BigInt(tenantA), idDoVizinho, {
        valor: 90, dataPagamento: new Date(), formaPagamento: 'dinheiro',
        observacao: 'Tentativa de baixar fatura alheia.', usuarioId: BigInt(2),
      })
    ).rejects.toMatchObject({ status: 404 })
  })
})

// ────────────────────────────────────────────────────────────

describe('rotas', () => {
  it('a situacao do gateway diz o que a empresa consegue fazer', async () => {
    const r = await api.get('/api/cobrancas/gateway')
    expect(r.status).toBe(200)
    expect(r.json.data).toHaveProperty('pronto')
    expect(Array.isArray(r.json.data.disponiveis)).toBe(true)
    expect(r.json.data.disponiveis.length).toBe(GATEWAY_POR_CHAVE.size)
  })

  it('emitir sem gateway configurado devolve 422 explicando', async () => {
    const id = await criarFatura(120)
    const r = await api.post(`/api/cobrancas/faturas/${id}/emitir`, { meio: 'pix' })
    expect(r.status).toBe(422)
    expect(r.texto.toLowerCase()).toMatch(/gateway|credencial|escolhid/)
  })

  /** Observacao vaga e indistinguivel de erro de digitacao meses depois. */
  it('baixa manual exige observacao com conteudo', async () => {
    const id = await criarFatura(70)
    const r = await api.post(`/api/cobrancas/faturas/${id}/baixa-manual`, {
      valor: 70, data_pagamento: '2026-08-20', forma_pagamento: 'dinheiro', observacao: 'ok',
    })
    expect(r.status).toBe(422)
  })

  it('carne com menos de 2 parcelas e recusado', async () => {
    const cliente = await prisma.clients.findFirst({ where: { tenant_id: BigInt(tenantA) }, select: { id: true } })
    const r = await api.post('/api/cobrancas/carnes', {
      client_id: Number(cliente?.id ?? 1), valor_total: 1200, parcelas: 1,
      primeiro_vencimento: '2026-09-10', descricao: 'Mensalidade',
    })
    expect(r.status).toBe(422)
  })

  it('sem token nao ha cobranca', async () => {
    const r = await api.get('/api/cobrancas/gateway', { token: null })
    expect(r.status).toBe(401)
  })
})
