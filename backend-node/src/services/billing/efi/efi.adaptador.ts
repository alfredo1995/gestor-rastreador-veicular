/**
 * Efi falando a lingua do RASTOR.
 *
 * Tudo que e vocabulario da Efi — `banking_billet`, `waiting`, `charge_id`,
 * `repeats`, centavos — para NESTE arquivo. Fora dele o sistema so conhece
 * `boleto`/`pendente`/`parcelas`/`pix`, que e o contrato de `porta.ts`.
 *
 * ─── EXERCITADO em homologacao, 16/09/2026 ────────────────────────────
 *
 * Emissao, consulta, carne e cancelamento provados contra a API real — 11/11
 * passos, por `scripts/exercicio-efi.mjs`. Os nomes de campo que este arquivo
 * le (`charge_id`, `barcode`, `link`, `billet_link`, `pdf.charge`,
 * `expire_at`, `status`, `total`, `payment`) foram conferidos contra a
 * resposta de verdade, e estao certos.
 *
 * ─── O PIX, medido em PRODUCAO em 16/09/2026 ──────────────────────────
 *
 * Em HOMOLOGACAO a Efi nao gera o Bolix, e nem com chave Pix cadastrada: o
 * `barcode` de la e so zeros, o ambiente fabrica boleto sem registrar nada. O
 * campo `pix` simplesmente nao vem. So em producao ele existe — e a imagem
 * chega assim:
 *
 *     data:image/svg+xml;base64,PHN2ZyB4bWxucz0i...    (3.790 chars)
 *
 * **SVG, e como data URI** — nao o `image/png` que o Asaas e o Mercado Pago
 * mandam. Por isso `pixDaResposta` nao mexe mais no que recebe, e quem monta a
 * imagem pergunta se ja ha prefixo (`fonteDoQrCode`, no painel). Guarda:
 * `qrcode-do-pix.test.ts`, com a string REAL.
 *
 * ─── O CICLO REAL, em PRODUCAO, em 17/09/2026 ─────────────────────────
 *
 * Cobranca 1065310713 (fatura 31, empresa 62): emitida com boleto REGISTRADO
 * e PIX, paga por PIX as 11:32, a Efi chamou o webhook sozinha e a fatura
 * recebeu baixa automatica com a data certa.
 *
 * Foi esse percurso que achou os tres defeitos corrigidos no mesmo dia — o
 * `status` da notificacao que e um OBJETO (`statusDoEvento`), o "como pagar"
 * que muda de lugar entre emissao e consulta (`comoPagarDaEfi`) e o fuso da
 * data de pagamento herdado do container (`dataDoEvento`). Nenhum dava erro.
 *
 * ─── O que continua SEM prova, e por que importa aqui ─────────────────
 *
 * - **`pagoEm` na CONSULTA.** Continua `null`, agora por medicao: a resposta
 *   de uma cobranca PAGA traz `paid_value` e a frase "Pagamento de R$ 5,00
 *   efetuado em ..." dentro de `history`, e **nenhum campo de data**. Quem
 *   sabe a data e o webhook, que a le do evento.
 * - **Cartao** — recusado de proposito: o `payment_token` so nasce no
 *   navegador do pagador.
 * - **Assinatura recorrente, carne no gateway e estorno.**
 *
 * ─── E o carne daqui NUNCA e chamado ──────────────────────────────────
 *
 * `criarCarne` exige `pedido.parcelas > 1`, e `emitir()` — o unico caminho de
 * producao que monta um `PedidoDeCobranca` — nao passa esse campo em hipotese
 * nenhuma. O carne do RASTOR e feito no servico: N faturas locais, so a
 * primeira ao gateway (conferido: 12 criadas, 1 emitida). O codigo abaixo fica
 * porque a porta o preve, mas hoje ele e inalcancavel.
 */

import {
  type AssinaturaNoGateway, type Capacidades, type CobrancaNoGateway, type ConsultaNecessaria,
  type DadosPix, type EventoDeCobranca, type GatewayDeCobranca, type LeituraDeWebhook,
  type MeioDePagamento, type Pagador, type PedidoDeAssinatura, type PedidoDeCobranca,
  type Resultado, type StatusDeCobranca, naoSuportado,
} from '../porta.js'
import { EfiCliente, emCentavos, emReais, type ConfigEfi } from './efi-cliente.js'
import { carregarConfigEfi } from './efi-config.js'
import { urlDeWebhookDeCobranca } from '../../../core/url-publica.js'

const CAPACIDADES: Capacidades = {
  boleto: true, pix: true, cartao: true, assinatura: true,
  carne: true, cancelamento: true, consulta: true, webhook: true,
}

/**
 * Status da Efi -> status do RASTOR.
 *
 * `refunded` e `contested` viram `estornado`, e nao `cancelado`: cancelado
 * nunca foi pago, estornado foi pago e o dinheiro voltou. Somar os dois
 * esconderia chargeback no relatorio — a mesma regra do Asaas.
 *
 * `settled` e baixa manual feita no painel da Efi. E dinheiro reconhecido,
 * entao `pago`: trata-lo como pendente deixaria a regua perseguindo quem ja
 * acertou.
 */
const STATUS_PARA_RASTOR: Record<string, StatusDeCobranca> = {
  new: 'pendente',
  waiting: 'pendente',
  identified: 'pendente',
  approved: 'pago',
  paid: 'pago',
  settled: 'pago',
  unpaid: 'atrasado',
  canceled: 'cancelado',
  expired: 'cancelado',
  refunded: 'estornado',
  contested: 'estornado',
  link: 'pendente',
}

/**
 * A Efi espera AAAA-MM-DD no vencimento.
 *
 * O ISO completo faz a cobranca nascer com o dia errado por fuso — mesma
 * armadilha do Asaas, e por isso a mesma solucao.
 */
const dia = (d: Date): string => d.toISOString().slice(0, 10)

const so = (v: string | null | undefined): string => (v ?? '').replace(/\D/g, '')

/**
 * O cadastro do pagador como a Efi o espera.
 *
 * `cpf` e `cnpj` sao campos DIFERENTES la — mandar CNPJ no campo `cpf` faz a
 * Efi recusar com erro de validacao que nao diz qual campo estava errado.
 * Onze digitos e CPF; catorze, CNPJ.
 *
 * Opcionais saem como `undefined` e nao `''`: campo de telefone vazio e
 * recusado, e a recusa volta generica.
 */
function corpoDoCliente(pagador: Pagador): Record<string, unknown> {
  const doc = so(pagador.documento)
  const base: Record<string, unknown> = {
    name: pagador.nome,
    email: pagador.email || undefined,
    phone_number: so(pagador.telefone) || undefined,
  }
  if (doc.length === 14) {
    // Pessoa juridica: a Efi exige tambem a razao social no cadastro.
    base.juridical_person = { corporate_name: pagador.nome, cnpj: doc }
  } else {
    base.cpf = doc
  }
  return base
}

/**
 * O bloco "COMO PAGAR": o que o cliente usa para quitar a cobranca.
 *
 * Esta separado porque a Efi o devolve em DOIS lugares diferentes — ver
 * `comoPagarDaEfi`, logo abaixo de `CobrancaEfi`.
 */
interface ComoPagarEfi {
  barcode?: string
  link?: string
  billet_link?: string
  pdf?: { charge?: string }
  expire_at?: string
  pix?: { qrcode?: string; qrcode_image?: string }
}

/** O que a Efi devolve numa cobranca, na parte que interessa. */
interface CobrancaEfi extends ComoPagarEfi {
  charge_id?: number | string
  status?: string
  total?: number
  custom_id?: string
  /**
   * `payment` tem DUAS formas, e disso dependem todos os campos acima.
   *
   * Na EMISSAO (`POST /v1/charge/one-step`) ele e a string `'banking_billet'`,
   * e `barcode`, `link`, `pdf`, `expire_at` e `pix` vem no TOPO da resposta.
   *
   * Na CONSULTA (`GET /v1/charge/:id`) ele e um OBJETO
   * (`{ method, created_at, message, banking_billet: { ... } }`) e os mesmos
   * campos vem aninhados dentro de `banking_billet` — nao ha nenhum deles no
   * topo. Medido em producao em 17/09/2026, na cobranca 1065310713.
   */
  payment?: string | { method?: string; banking_billet?: ComoPagarEfi }
}

/**
 * O "como pagar", venha ele de onde vier.
 *
 * ─── O defeito que isto conserta ──────────────────────────────────────
 *
 * Ate 17/09/2026 o adaptador lia os campos SEMPRE no topo, que e a forma da
 * emissao. A consulta, que devolve a outra forma, entao respondia:
 *
 *     linhaDigitavel: null   linkBoleto: null   pix: null
 *     meio: 'indefinido'  (porque `c.payment === 'banking_billet'` compara
 *                          uma string com um objeto, e da falso sempre)
 *
 * Duas consequencias reais, e nenhuma delas parecia defeito:
 *
 *   1. `POST /cobrancas/faturas/:id/sincronizar` grava `meio_pagamento` SEM
 *      condicao — entao sincronizar uma cobranca de boleto a rebaixava para
 *      `indefinido`. As faturas 17 a 20 da empresa 62 estao assim.
 *   2. `conferir-cobrancas`, o job que existe justamente para preencher o que
 *      falta, nunca preencheria nada de Efi: gastaria TRES requisicoes por
 *      fatura (pede o "como pagar") e registraria um `warn` de "cobranca sem
 *      como pagar" todo dia, para sempre, sobre a mesma fatura.
 *
 * O exercicio de 16/09 passou por cima disso — o passo de consulta conferia
 * id, status e valor, que sao os tres campos que ficam no topo nas DUAS
 * formas.
 */
function comoPagarDaEfi(c: CobrancaEfi): ComoPagarEfi {
  if (c.payment && typeof c.payment === 'object') return c.payment.banking_billet ?? {}
  return c
}

/** O metodo de pagamento, nas duas formas de `payment`. */
function metodoDaEfi(c: CobrancaEfi): string | undefined {
  return typeof c.payment === 'string' ? c.payment : c.payment?.method
}

interface CarneEfi {
  carnet_id?: number | string
  status?: string
  charges?: Array<{ charge_id?: number | string; parcel?: number; expire_at?: string }>
  link?: string
  pdf?: { carnet?: string }
}

class AdaptadorEfi implements GatewayDeCobranca {
  readonly chave = 'efi'
  readonly nome = 'Efí Bank'
  readonly capacidades = CAPACIDADES

  constructor(private readonly api: EfiCliente) {}

  // ── Pagador ─────────────────────────────────────────────────

  /**
   * Autentica contra o gateway, sem criar nada. Ver `testarConexao` na porta.
   */
  async testarConexao(): Promise<Resultado<{ ambiente: string; detalhe?: string }>> {
    const r = await this.api.testarConexao()
    if (!r.ok) return { ok: false, erro: r.erro ?? 'credencial recusada' }
    return { ok: true, dados: { ambiente: r.ambiente } }
  }

  /**
   * A Efi NAO tem cadastro de cliente separado.
   *
   * O pagador vai no corpo de cada cobranca. Devolver o proprio documento como
   * "id do pagador" mantem o contrato da porta sem inventar um cadastro que
   * nao existe — e este comentario esta aqui para que a ausencia de chamada
   * HTTP nao pareca esquecimento.
   */
  async garantirPagador(pagador: Pagador): Promise<Resultado<string>> {
    const doc = so(pagador.documento)
    if (!doc) return { ok: false, erro: 'Cliente sem CPF/CNPJ — a Efí exige o documento.' }
    if (doc.length !== 11 && doc.length !== 14) {
      return { ok: false, erro: `CPF/CNPJ com ${doc.length} dígitos — a Efí aceita 11 (CPF) ou 14 (CNPJ).` }
    }
    return { ok: true, dados: doc }
  }

  // ── Cobranca ────────────────────────────────────────────────

  /**
   * O `metadata` de toda cobranca — e o `notification_url` nao e enfeite.
   *
   * ─── O defeito que isto corrige (16/09/2026) ──────────────────────
   *
   * Ate hoje ia so o `custom_id`. Na Efi a notificacao e **por cobranca**: o
   * endereco vai em `metadata.notification_url`, e nao ha nada no painel que
   * supra a ausencia dele. Sem este campo a Efi **nunca avisa** — o cliente
   * paga, a fatura fica pendente para sempre e a regua persegue quem ja pagou.
   * Nao ha erro em lugar nenhum: nao ha nem requisicao.
   *
   * E o mesmo defeito que o Mercado Pago tinha ate 11/09/2026, e la ele so
   * apareceu quando alguem foi medir por que nenhuma baixa automatica
   * acontecia.
   *
   * ─── A URL sai de `APP_URL` e do tenant, e nunca de fora ──────────
   *
   * `urlDeWebhookDeCobranca` monta `<APP_URL>/api/webhooks/cobranca/efi/<id>`.
   * O id da empresa vai NO ENDERECO: apontar para o tenant errado faz a
   * notificacao chegar no lugar errado, o tratador consultar uma cobranca que
   * nao e dele, nao achar, e o pagamento ficar sem baixa — em silencio. Por
   * isso ela nasce aqui, do `tenantId` da propria credencial, e nao de um
   * parametro que alguem possa preencher errado.
   */
  private metadata(referencia: string): Record<string, unknown> {
    return {
      custom_id: referencia,
      notification_url: urlDeWebhookDeCobranca('efi', Number(this.api.tenantId)),
    }
  }

  async criarCobranca(pedido: PedidoDeCobranca, _pagadorId: string): Promise<Resultado<CobrancaNoGateway>> {
    const parcelas = pedido.parcelas && pedido.parcelas > 1 ? Math.trunc(pedido.parcelas) : null
    if (parcelas) return this.criarCarne(pedido, parcelas)

    if (pedido.meio === 'cartao') {
      // Cartao exige o `payment_token` gerado no navegador do pagador, que o
      // RASTOR nao coleta. Declarar suporte e falhar na hora do uso seria pior
      // que dizer agora o que falta.
      return naoSuportado('Efí', 'cobrança por cartão sem o token gerado no navegador do pagador')
    }

    const corpo = {
      items: [{ name: pedido.descricao.slice(0, 255), value: emCentavos(pedido.valor), amount: 1 }],
      payment: {
        banking_billet: {
          expire_at: dia(pedido.vencimento),
          customer: corpoDoCliente(pedido.pagador),
          message: pedido.descricao.slice(0, 255),
        },
      },
      metadata: this.metadata(pedido.referenciaExterna),
    }

    const r = await this.api.chamar<CobrancaEfi>('POST', '/v1/charge/one-step', corpo)
    if (!r.success || !r.data?.charge_id) {
      return { ok: false, erro: r.error ?? 'Falha ao criar cobrança na Efí.' }
    }
    return { ok: true, dados: this.montarCobranca(r.data, pedido.meio) }
  }

  /**
   * Carne: N parcelas de uma vez.
   *
   * Ao contrario do Asaas, a Efi devolve as parcelas ja criadas em `charges`.
   * Os centavos da divisao vao na PRIMEIRA parcela, e nao na ultima: o
   * cliente descobre a diferenca agora, e nao doze meses depois — a mesma
   * regra que o modulo ja aplica.
   */
  private async criarCarne(pedido: PedidoDeCobranca, parcelas: number): Promise<Resultado<CobrancaNoGateway>> {
    const daParcela = centavosDaParcela(pedido, parcelas)

    const corpo = {
      items: [{ name: pedido.descricao.slice(0, 255), value: daParcela, amount: 1 }],
      customer: corpoDoCliente(pedido.pagador),
      expire_at: dia(pedido.vencimento),
      repeats: parcelas,
      // `split_items: false` — uma parcela por boleto, e nao os itens
      // repartidos entre elas.
      split_items: false,
      metadata: this.metadata(pedido.referenciaExterna),
    }

    const r = await this.api.chamar<CarneEfi>('POST', '/v1/carnet', corpo)
    if (!r.success || !r.data?.carnet_id) {
      return { ok: false, erro: r.error ?? 'Falha ao criar carnê na Efí.' }
    }

    const carne = r.data

    return {
      ok: true,
      dados: {
        id: String(carne.carnet_id),
        status: statusDaEfi(carne.status),
        meio: 'boleto',
        valor: emReais(daParcela),
        vencimento: dia(pedido.vencimento),
        // Cobranca recem-criada nao esta paga.
        pagoEm: null,
        linkPagamento: carne.link ?? null,
        linkBoleto: carne.pdf?.carnet ?? null,
        linhaDigitavel: null,
        pix: null,
        parcelas: idsDasParcelas(carne),
      },
    }
  }

  async consultarCobranca(chargeId: string): Promise<Resultado<CobrancaNoGateway>> {
    const r = await this.api.chamar<CobrancaEfi>('GET', `/v1/charge/${encodeURIComponent(chargeId)}`)
    if (!r.success || !r.data?.charge_id) {
      return { ok: false, erro: r.error ?? 'Cobrança não encontrada na Efí.' }
    }
    return { ok: true, dados: this.montarCobranca(r.data, 'indefinido') }
  }

  async cancelarCobranca(chargeId: string): Promise<Resultado<void>> {
    const r = await this.api.chamar('PUT', `/v1/charge/${encodeURIComponent(chargeId)}/cancel`)
    if (!r.success) return { ok: false, erro: r.error ?? 'Falha ao cancelar cobrança na Efí.' }
    return { ok: true, dados: undefined }
  }

  /**
   * Junta o que a Efi devolve NUMA chamada so.
   *
   * E a diferenca dela para o Asaas, que exige dois endpoints a mais para o
   * copia-e-cola e a linha digitavel, e para a Cora, que nao manda a imagem do
   * QR Code. Aqui `barcode`, `pdf` e `pix` vem juntos na resposta da emissao.
   */
  private montarCobranca(c: CobrancaEfi, meioPedido: MeioDePagamento): CobrancaNoGateway {
    // O "como pagar" muda de lugar entre a emissao e a consulta. Ler `c`
    // direto funcionava so na emissao — ver `comoPagarDaEfi`.
    const d = comoPagarDaEfi(c)
    return {
      id: String(c.charge_id),
      status: statusDaEfi(c.status),
      // `banking_billet` da Efi ja inclui o Pix; o meio pedido manda quando a
      // resposta nao diz.
      meio: metodoDaEfi(c) === 'banking_billet' ? 'boleto' : meioPedido,
      valor: emReais(Number(c.total ?? 0)),
      vencimento: d.expire_at ?? null,
      // `null` de proposito: nenhuma cobranca PAGA da Efi foi observada ainda,
      // e inventar o nome do campo de data a partir da documentacao produziria
      // uma data errada, que e pior que data nenhuma. O webhook (`resolverWebhook`)
      // le a data do evento; quem observar uma cobranca paga na CONSULTA
      // preenche aqui.
      pagoEm: null,
      ...linksDaCobranca(d),
      linhaDigitavel: d.barcode ?? null,
      pix: pixDaResposta(d),
    }
  }

  // ── Assinatura ──────────────────────────────────────────────

  /**
   * A Efi separa PLANO de ASSINATURA: primeiro cria-se o plano (a
   * periodicidade e a duracao), depois assina-se o cliente nele.
   *
   * Um plano por assinatura, e nao um plano reutilizado: o valor mora na
   * assinatura, mas o INTERVALO mora no plano, e reaproveitar planos entre
   * clientes de periodicidades diferentes e como se acabam cobrando uns pelo
   * ciclo dos outros.
   */
  async criarAssinatura(pedido: PedidoDeAssinatura, _pagadorId: string): Promise<Resultado<AssinaturaNoGateway>> {
    const intervalo = MESES_POR_PERIODICIDADE[pedido.periodicidade]

    const plano = await this.api.chamar<{ plan_id?: number | string }>('POST', '/v1/plan', {
      name: `RASTOR ${pedido.referenciaExterna}`.slice(0, 255),
      interval: intervalo,
      // `repeats: null` = sem fim. Assinatura de rastreamento nao tem prazo
      // definido no cadastro; quem encerra e o cancelamento.
      repeats: null,
    })
    if (!plano.success || !plano.data?.plan_id) {
      return { ok: false, erro: plano.error ?? 'Falha ao criar plano na Efí.' }
    }

    const assinatura = await this.api.chamar<{ subscription_id?: number | string; status?: string }>(
      'POST',
      `/v1/plan/${plano.data.plan_id}/subscription/one-step`,
      {
        items: [{ name: pedido.descricao.slice(0, 255), value: emCentavos(pedido.valor), amount: 1 }],
        payment: {
          banking_billet: {
            expire_at: dia(pedido.primeiroVencimento),
            customer: corpoDoCliente(pedido.pagador),
          },
        },
        metadata: this.metadata(pedido.referenciaExterna),
      }
    )
    if (!assinatura.success || !assinatura.data?.subscription_id) {
      return { ok: false, erro: assinatura.error ?? 'Falha ao criar assinatura na Efí.' }
    }

    return {
      ok: true,
      dados: {
        id: String(assinatura.data.subscription_id),
        status: assinatura.data.status ?? 'active',
        proximoVencimento: dia(pedido.primeiroVencimento),
      },
    }
  }

  async cancelarAssinatura(assinaturaId: string): Promise<Resultado<void>> {
    const r = await this.api.chamar('PUT', `/v1/subscription/${encodeURIComponent(assinaturaId)}/cancel`)
    if (!r.success) return { ok: false, erro: r.error ?? 'Falha ao cancelar assinatura na Efí.' }
    return { ok: true, dados: undefined }
  }

  // ── Webhook ─────────────────────────────────────────────────

  /**
   * A Efi manda um TOKEN, e nao o evento.
   *
   * O POST traz `notification` (o token) e `code`. O conteudo — qual cobranca,
   * qual status — sai em `GET /v1/notification/:token`. Por isso a leitura
   * devolve `ConsultaNecessaria`: `interpretarWebhook` e sincrona e sem I/O de
   * proposito, e quem completa e `resolverWebhook`, logo abaixo.
   */
  interpretarWebhook(payload: Record<string, unknown>): LeituraDeWebhook {
    const token = payload.notification
    if (typeof token !== 'string' || !token) return null
    return { referencia: token, eventoOriginal: 'efi.notification' }
  }

  /**
   * Busca o conteudo da notificacao.
   *
   * A Efi devolve o HISTORICO da cobranca, em ordem — a ultima entrada e o
   * estado atual. Ler a primeira daria o status de quando a cobranca nasceu,
   * e uma cobranca paga seria processada como pendente.
   */
  async resolverWebhook(pendencia: ConsultaNecessaria): Promise<EventoDeCobranca | null> {
    const r = await this.api.chamar<Array<Record<string, unknown>>>(
      'GET',
      `/v1/notification/${encodeURIComponent(pendencia.referencia)}`
    )
    if (!r.success) return null

    const ultima = ultimaDoHistorico(r.data)
    if (!ultima) return null

    const chargeId = chargeIdDoEvento(ultima)
    if (!chargeId) return null

    const bruto = statusDoEvento(ultima)
    const status = STATUS_PARA_RASTOR[bruto] ?? null
    if (!status) return null

    return {
      chargeId,
      status,
      valorPago: valorPagoDoEvento(status, ultima),
      pagoEm: dataDoEvento(ultima),
      eventoOriginal: `efi.${bruto || 'desconhecido'}`,
    }
  }
}

const MESES_POR_PERIODICIDADE: Record<PedidoDeAssinatura['periodicidade'], number> = {
  mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12,
}

/**
 * Os dados de PIX da resposta, se houver.
 *
 * **A imagem passa inteira, como veio.** Ate 17/09/2026 havia aqui um
 * `.replace(/^data:image\/\w+;base64,/, '')` para entregar "base64 puro" a
 * porta. Ele nunca fez efeito: `\w` nao aceita o `+` de `svg+xml`, que e o
 * unico formato que a Efi manda (medido em producao). E se um dia casasse
 * seria PIOR que inutil — tirar o prefixo de um SVG e declara-lo PNG na tela
 * nao renderiza nada, e o tipo so viaja DENTRO do data URI.
 *
 * Quem monta a `<img>` e que pergunta se ja ha prefixo. Sao tres portas hoje:
 * o painel (`fonteDoQrCode`), a fatura publica e o portal do cliente.
 */
function pixDaResposta(c: ComoPagarEfi): DadosPix | null {
  const copiaECola = c.pix?.qrcode
  if (!copiaECola) return null
  return { copiaECola, qrcodeBase64: c.pix?.qrcode_image || null, expiraEm: c.expire_at ?? null }
}

/** Status da Efi no vocabulario do RASTOR; desconhecido vira pendente. */
function statusDaEfi(status: string | undefined): StatusDeCobranca {
  return STATUS_PARA_RASTOR[status ?? ''] ?? 'pendente'
}

/**
 * Os dois links da cobranca.
 *
 * `billet_link` serve de reserva nos dois: a Efi nem sempre devolve `link` e
 * `pdf.charge` juntos, e uma cobranca sem NENHUM link e uma cobranca que o
 * cliente nao tem como pagar.
 */
function linksDaCobranca(c: ComoPagarEfi): { linkPagamento: string | null; linkBoleto: string | null } {
  return {
    linkPagamento: c.link ?? c.billet_link ?? null,
    linkBoleto: c.pdf?.charge ?? c.billet_link ?? null,
  }
}

/** Os ids das parcelas do carne, na ordem em que a Efi as devolveu. */
function idsDasParcelas(carne: CarneEfi): string[] {
  return (carne.charges ?? []).map((c) => String(c.charge_id ?? '')).filter(Boolean)
}

/**
 * O status dentro de uma entrada de notificacao — que NAO e uma string.
 *
 * ─── O defeito, medido em producao em 17/09/2026 ─────────────────────
 *
 * A Efi manda cada entrada assim:
 *
 *     { id: 3, type: 'charge', custom_id: '31',
 *       status: { current: 'paid', previous: 'waiting' },
 *       identifiers: { charge_id: 1065310713 },
 *       created_at: '2026-09-17 11:32:40', value: 500 }
 *
 * `status` e um OBJETO. Ate hoje o adaptador fazia
 * `STATUS_PARA_RASTOR[String(ultima.status ?? '')]`, e `String({...})` e
 * `'[object Object]'` — que nao esta no mapa. `resolverWebhook` devolvia
 * `null`, o tratador registrava "notificacao consultada e sem mudanca de
 * dinheiro" e respondia 200.
 *
 * Ou seja: **a Efi avisava, o RASTOR agradecia e nao dava baixa em nada.** A
 * fatura 31 foi paga as 11:32 e continuou `pendente`, com a regua de cobranca
 * livre para perseguir quem ja tinha pago. Nao havia erro em lugar nenhum: o
 * webhook chegava, a consulta funcionava, e o log dizia que estava tudo bem.
 *
 * E o TERCEIRO defeito desta familia no mesmo adaptador — o primeiro foi a
 * notificacao que nunca era pedida (`notification_url`, 16/09) e o segundo, a
 * consulta lida na forma errada (`comoPagarDaEfi`, hoje de manha). Os tres so
 * aparecem contra a API de verdade.
 *
 * Aceita string tambem: se a Efi simplificar o formato um dia, o adaptador
 * nao volta a ficar mudo.
 */
function statusDoEvento(evento: Record<string, unknown>): string {
  const s = evento.status
  if (s && typeof s === 'object') return String((s as { current?: unknown }).current ?? '')
  return String(s ?? '')
}

/** O id da cobranca dentro de uma entrada de notificacao. */
function chargeIdDoEvento(evento: Record<string, unknown>): string | null {
  const ids = (evento.identifiers ?? {}) as Record<string, unknown>
  const id = ids.charge_id ?? evento.charge_id
  return id ? String(id) : null
}

/**
 * O valor pago, so quando ha pagamento.
 *
 * Status diferente de `pago` devolve `null` e nao zero: zero diria que o
 * cliente pagou nada, e nao que ainda nao pagou.
 */
function valorPagoDoEvento(status: string, evento: Record<string, unknown>): number | null {
  if (status !== 'pago') return null
  const valor = evento.value ?? evento.total
  return valor == null ? null : emReais(Number(valor))
}
/**
 * O valor de cada parcela, em centavos.
 *
 * Sem `valorDaParcela` explicito, divide o total. `Math.floor` e proposital:
 * a sobra da divisao e tratada fora daqui, e arredondar para cima em cada
 * parcela faria o carne somar MAIS que a fatura.
 */
function centavosDaParcela(pedido: PedidoDeCobranca, parcelas: number): number {
  if (pedido.valorDaParcela) return emCentavos(pedido.valorDaParcela)
  return Math.floor(emCentavos(pedido.valor) / parcelas)
}

/**
 * A ultima entrada do historico de notificacao da Efi.
 *
 * A Efi devolve o historico em ORDEM: ler a primeira daria o status de quando
 * a cobranca nasceu, e uma cobranca paga seria processada como pendente —
 * deixando o cliente na regua de cobranca depois de ter pago.
 */
function ultimaDoHistorico(dados: unknown): Record<string, unknown> | null {
  if (!Array.isArray(dados) || dados.length === 0) return null
  const ultima = dados[dados.length - 1]
  return ultima && typeof ultima === 'object' ? (ultima as Record<string, unknown>) : null
}

/**
 * Quando o evento aconteceu.
 *
 * Meio-dia UTC quando so ha data, e nao meia-noite: meia-noite UTC cai no dia
 * anterior em qualquer fuso a oeste — inclusive o do Brasil. Mesma razao do
 * Asaas.
 *
 * ─── O fuso vai ESCRITO, e nao herdado do container ──────────────────
 *
 * A Efi manda `2026-09-17 11:32:40` — com espaco, e sem fuso nenhum (medido em
 * producao em 17/09/2026). `new Date()` sobre uma string assim usa o fuso DO
 * PROCESSO. Hoje o container roda com `TZ=America/Sao_Paulo` e a conta sai
 * certa; num container em UTC a mesma linha gravaria o pagamento tres horas
 * antes, sem erro nenhum e sem ninguem notar — e a data de pagamento e o que
 * decide juros, relatorio de caixa e a regua de cobranca.
 *
 * A Efi responde em horario de Brasilia (o proprio `user-agent` do webhook diz
 * `GMT-0300`), e o Brasil nao tem mais horario de verao desde 2019 — entao
 * `-03:00` e uma constante, e nao um palpite.
 */
function dataDoEvento(evento: Record<string, unknown>): Date | null {
  const quando = evento.created_at ?? evento.custom_id_date ?? evento.date
  if (typeof quando !== 'string' || !quando) return null
  if (quando.length === 10) return new Date(`${quando}T12:00:00Z`)
  // Ja tem fuso (`Z` ou `+hh:mm`)? Entao a string se explica sozinha.
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(quando)) return new Date(quando)
  return new Date(`${quando.replace(' ', 'T')}-03:00`)
}

/** Monta o adaptador com a credencial DA EMPRESA. `null` quando nao configurou. */
export async function criarAdaptadorEfi(tenantId: bigint): Promise<GatewayDeCobranca | null> {
  const cfg = await carregarConfigEfi(tenantId)
  if (!cfg) return null
  return new AdaptadorEfi(new EfiCliente(cfg))
}

/** Exportado para teste: permite montar o adaptador sobre um cliente falso. */
export function adaptadorEfiCom(api: EfiCliente): GatewayDeCobranca {
  return new AdaptadorEfi(api)
}

export { type ConfigEfi }
