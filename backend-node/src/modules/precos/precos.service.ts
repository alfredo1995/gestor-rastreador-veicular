/**
 * Quanto cada empresa contratou, quanto ja usou, e se ainda pode usar.
 *
 * ─── A regra que vale para todos os modulos ───────────────────────────
 *
 *   franquia = franquia gratuita do modulo + franquia do pacote contratado
 *   uso      = contado da ORIGEM, nunca de contador incrementado a mao
 *   pode     = uso < franquia, OU ha preco de excedente/avulso definido
 *
 * A parte que costuma ser esquecida e a ultima: estourar a franquia nao
 * significa a mesma coisa em todo pacote. Onde ha `valor_excedente`, passa e
 * cobra; onde nao ha, PARA. A diferenca precisa ser explicita — foi assim que
 * ela ja estava no fiscal, e e assim que continua aqui.
 */

import { prisma } from '../../config/database.js'
import {
  MODULOS, MODULO_POR_CHAVE, TABELAS_DE_PLANO, SETUP_INCLUI, SETUP_NAO_INCLUI,
  type ModuloCobravel, type ModuloDoCatalogo,
} from './precos.catalogo.js'

/** Periodo de contagem: AAAA-MM do relogio local do processo. */
export function periodoAtual(agora = new Date()): string {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Nota que NAO conta franquia: cancelada e recusada nao chegaram a existir para
 * a prefeitura, e cobrar por elas seria cobrar por nada.
 */
const STATUS_DE_NOTA_QUE_CONSOME = ['pendente', 'processando', 'sincronizada', 'autorizada']

// ────────────────────────────────────────────────────────────
// Medicao
// ────────────────────────────────────────────────────────────

/**
 * Quanto a empresa usou do modulo no periodo.
 *
 * Cada modulo declara de onde sai a contagem (`origemDoUso`), e cada origem e
 * a tabela onde o fato ACONTECEU. Nao ha contador incrementado por chamada:
 * contador perde evento quando a chamada falha no meio e conta duas vezes na
 * retentativa, e a diferenca so aparece na fatura do cliente.
 */
export async function medirUso(
  tenantId: number,
  modulo: ModuloCobravel,
  periodo = periodoAtual()
): Promise<number> {
  const def = MODULO_POR_CHAVE.get(modulo)
  if (!def) return 0
  const id = BigInt(tenantId)

  switch (def.origemDoUso) {
    case 'tabela_propria':
      if (modulo === 'nfe') {
        return prisma.fiscal_notes.count({
          where: { tenant_id: id, periodo, status: { in: STATUS_DE_NOTA_QUE_CONSOME } },
        })
      }
      if (modulo === 'cobranca') {
        // So a fatura que FOI para o gateway (`provider` preenchido). Fatura
        // registrada a mao no painel nao gera custo nenhum, e conta-la faria a
        // empresa pagar por lancamento contabil.
        const ano = Number(periodo.slice(0, 4))
        const mes = Number(periodo.slice(5, 7))
        const inicio = new Date(ano, mes - 1, 1)
        const fim = new Date(ano, mes, 1)
        return prisma.invoices.count({
          where: {
            tenant_id: id,
            provider: { not: null },
            created_at: { gte: inicio, lt: fim },
          },
        })
      }
      return 0

    case 'consumo': {
      const soma = await prisma.consumo_eventos.aggregate({
        where: { tenant_id: id, modulo, periodo },
        _sum: { quantidade: true },
      })
      return soma._sum.quantidade ?? 0
    }

    // Mensalidade fixa e medicao de terceiro nao produzem numero nosso. Zero
    // aqui significa "nao se mede", e a tela diz isso — inventar um numero
    // seria pior que nao ter nenhum.
    case 'assinatura':
    case 'externo':
    default:
      return 0
  }
}

/**
 * Registra um evento cobravel dos modulos que nao tem tabela propria.
 *
 * Chamado por quem executa a acao — o modulo de placas ao consultar, a captura
 * ao ler um documento. Grava o `periodo` AGORA: derivar de `created_at` na
 * leitura faria evento das 21h de 31/01 cair em fevereiro, porque a coluna e
 * sem fuso e o processo roda em America/Sao_Paulo.
 *
 * Nunca lanca. Falhar em registrar o consumo nao pode derrubar a acao que o
 * cliente pediu: perde-se uma unidade de cobranca, e nao a consulta.
 */
export async function registrarConsumo(
  tenantId: number,
  modulo: ModuloCobravel,
  opcoes: { quantidade?: number; referencia?: string | null; excedente?: boolean } = {}
): Promise<void> {
  try {
    const agora = new Date()
    await prisma.consumo_eventos.create({
      data: {
        tenant_id: BigInt(tenantId),
        modulo,
        periodo: periodoAtual(agora),
        quantidade: Math.max(1, Math.trunc(opcoes.quantidade ?? 1)),
        referencia: opcoes.referencia ?? null,
        excedente: opcoes.excedente ? 1 : 0,
        created_at: agora,
      },
    })
  } catch {
    // Silencio deliberado. Ver o paragrafo acima.
  }
}

// ────────────────────────────────────────────────────────────
// Situacao por modulo
// ────────────────────────────────────────────────────────────

export interface SituacaoDoModulo {
  modulo: ModuloCobravel
  nome: string
  icone: string
  unidade: string
  unidade_plural: string
  descricao: string
  observacao: string | null
  /** Ha assinatura ativa? Modulo com franquia gratuita funciona sem. */
  contratado: boolean
  /** Id da assinatura vigente — a tela edita e encerra por ele. */
  assinatura_id: number | null
  se_mede: boolean
  pacote: { id: number; nome: string; franquia: number } | null
  /** Gratuita + a do pacote. */
  franquia_total: number
  franquia_gratuita: number
  uso: number
  restantes: number
  /** Preco efetivo: o negociado com a empresa, ou o do pacote. */
  valor_mensal: number
  valor_excedente: number | null
  valor_avulso: number | null
  /** Pode usar agora? */
  pode_usar: boolean
  motivo: 'ok' | 'nao_contratado' | 'franquia_esgotada' | 'nao_se_mede'
  mensagem: string
  inicio: string | null
  fim: string | null
}

async function assinaturaVigente(tenantId: number, modulo: ModuloCobravel) {
  return prisma.tenant_assinaturas.findFirst({
    where: { tenant_id: BigInt(tenantId), modulo, status: 'ativo' },
    include: { pacote: true },
  })
}

/** O preco que ESTA empresa paga: o negociado, ou o do pacote. */
function precoEfetivo(
  assinatura: { valor_negociado: unknown } | null,
  pacote: { valor_mensal: unknown } | null
): number {
  if (assinatura?.valor_negociado != null) return Number(assinatura.valor_negociado)
  return Number(pacote?.valor_mensal ?? 0)
}

/**
 * O que acontece ao estourar a franquia.
 *
 * Onde ha preco para a unidade seguinte (excedente ou avulso), PASSA e cobra.
 * Onde nao ha, PARA. Trocar os dois ou libera de graca, ou trava o cliente que
 * pagou justamente para nao travar.
 */
function aoEstourar(
  def: ModuloDoCatalogo,
  franquiaTotal: number,
  valorExcedente: number | null,
  valorAvulso: number | null
): Pick<SituacaoDoModulo, 'pode_usar' | 'motivo' | 'mensagem'> {
  const preco = valorExcedente ?? valorAvulso
  if (preco === null) {
    return {
      pode_usar: false,
      motivo: 'franquia_esgotada',
      mensagem: `Franquia de ${franquiaTotal} ${def.unidadePlural} esgotada no mês. ` +
                'O pacote atual não admite excedente.',
    }
  }
  return {
    pode_usar: true,
    motivo: 'ok',
    mensagem: `Franquia esgotada. A próxima ${def.unidade} custa ` +
              `R$ ${preco.toFixed(2).replace('.', ',')}.`,
  }
}

type Base = Omit<SituacaoDoModulo, 'pode_usar' | 'motivo' | 'mensagem'>

/**
 * Os campos que valem em QUALQUER desfecho. Separados do desfecho porque a
 * decisao ("pode usar?") tem tres saidas e os dados sao sempre os mesmos —
 * repetir o objeto em cada `return` foi como ele comecou, e a terceira copia
 * ja tinha divergido.
 */
function montarBase(
  def: ModuloDoCatalogo,
  assinatura: { id: bigint; valor_negociado: unknown; inicio: Date; fim: Date | null } | null,
  pacote: { id: bigint; nome: string; franquia: number; valor_mensal: unknown } | null,
  medida: {
    seMede: boolean; franquiaGratuita: number; franquiaTotal: number; uso: number
    valorExcedente: number | null; valorAvulso: number | null
  }
): Base {
  const dia = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)
  return {
    modulo: def.chave,
    nome: def.nome,
    icone: def.icone,
    unidade: def.unidade,
    unidade_plural: def.unidadePlural,
    descricao: def.descricao,
    observacao: def.observacao ?? null,
    contratado: Boolean(assinatura),
    assinatura_id: assinatura ? Number(assinatura.id) : null,
    se_mede: medida.seMede,
    pacote: pacote ? { id: Number(pacote.id), nome: pacote.nome, franquia: pacote.franquia } : null,
    franquia_total: medida.franquiaTotal,
    franquia_gratuita: medida.franquiaGratuita,
    uso: medida.uso,
    restantes: Math.max(0, medida.franquiaTotal - medida.uso),
    valor_mensal: precoEfetivo(assinatura, pacote),
    valor_excedente: medida.valorExcedente,
    valor_avulso: medida.valorAvulso,
    inicio: dia(assinatura?.inicio),
    fim: dia(assinatura?.fim),
  }
}

/**
 * O modulo produz numero nosso?
 *
 * Mensalidade fixa (`assinatura`) e medicao de terceiro (`externo`) nao. A
 * tela precisa saber a diferenca entre "usou zero" e "nao se mede" — zero sem
 * essa distincao parece franquia intacta.
 */
function moduloSeMede(def: ModuloDoCatalogo): boolean {
  return def.origemDoUso !== 'assinatura' && def.origemDoUso !== 'externo'
}

/**
 * `null` e `0` significam coisas diferentes aqui, e por isso a conversao nao
 * pode ser um `Number()` solto: nulo e "nao admite excedente" (o modulo PARA),
 * zero e "excedente de graca".
 */
function precosDoPacote(pacote: { valor_excedente: unknown; valor_avulso: unknown } | null) {
  return {
    valorExcedente: pacote?.valor_excedente == null ? null : Number(pacote.valor_excedente),
    valorAvulso: pacote?.valor_avulso == null ? null : Number(pacote.valor_avulso),
  }
}

type Desfecho = Pick<SituacaoDoModulo, 'pode_usar' | 'motivo' | 'mensagem'>

/**
 * A decisao: pode usar agora, e por que.
 *
 * Separada da coleta de dados de proposito. Sao QUATRO desfechos com regras
 * diferentes, e cada um deles ja foi motivo de defeito noutro sistema:
 * confundir "nao contratado" com "franquia esgotada" manda o cliente comprar
 * o que ja tem; confundir "esgotada sem excedente" com "esgotada com
 * excedente" ou libera de graca, ou trava quem pagou para nao travar.
 */
function decidir(
  def: ModuloDoCatalogo,
  ctx: {
    assinatura: unknown | null; seMede: boolean; franquiaGratuita: number
    franquiaTotal: number; uso: number
    valorExcedente: number | null; valorAvulso: number | null
  }
): Desfecho {
  if (!ctx.seMede) {
    return {
      pode_usar: Boolean(ctx.assinatura),
      motivo: 'nao_se_mede',
      mensagem: ctx.assinatura
        ? `Contratado. ${def.observacao ?? 'Mensalidade fixa, sem franquia a controlar.'}`
        : 'Não contratado.',
    }
  }

  // Franquia gratuita permite usar sem contratar nada — e o caso da consulta
  // de placa, 100 por mes. Sem ela, sem assinatura nao ha o que usar.
  if (!ctx.assinatura && ctx.franquiaGratuita === 0) {
    return {
      pode_usar: false,
      motivo: 'nao_contratado',
      mensagem: `${def.nome} não contratado para esta empresa.`,
    }
  }

  if (ctx.uso >= ctx.franquiaTotal) {
    return aoEstourar(def, ctx.franquiaTotal, ctx.valorExcedente, ctx.valorAvulso)
  }

  return {
    pode_usar: true,
    motivo: 'ok',
    mensagem: `${ctx.uso} de ${ctx.franquiaTotal} ${def.unidadePlural} no mês.`,
  }
}

export async function situacaoDoModulo(
  tenantId: number,
  def: ModuloDoCatalogo,
  periodo = periodoAtual()
): Promise<SituacaoDoModulo> {
  const assinatura = await assinaturaVigente(tenantId, def.chave)
  const pacote = assinatura?.pacote ?? null
  const seMede = moduloSeMede(def)

  const franquiaGratuita = def.franquiaGratuita
  const franquiaTotal = franquiaGratuita + (pacote?.franquia ?? 0)
  const uso = seMede ? await medirUso(tenantId, def.chave, periodo) : 0
  const { valorExcedente, valorAvulso } = precosDoPacote(pacote)

  const base = montarBase(def, assinatura, pacote, { seMede, franquiaGratuita, franquiaTotal, uso, valorExcedente, valorAvulso })

  return { ...base, ...decidir(def, { assinatura, seMede, franquiaGratuita, franquiaTotal, uso, valorExcedente, valorAvulso }) }
}

// ────────────────────────────────────────────────────────────
// Situacao da empresa
// ────────────────────────────────────────────────────────────

export interface SituacaoDaEmpresa {
  tenant_id: number
  periodo: string
  plano: {
    id: number | null
    nome: string | null
    tabela: string | null
    tabela_rotulo: string | null
    faixa: string | null
    valor_mensal: number | null
    setup: number | null
    sob_consulta: boolean
    fora_da_tabela: boolean
  }
  veiculos: number
  /** Faixa que a quantidade ATUAL de veiculos indicaria, se diferente da atual. */
  faixa_sugerida: { id: number; nome: string; valor: number; sob_consulta: boolean } | null
  modulos: SituacaoDoModulo[]
  total_mensal: number
}

/**
 * Calcula o valor da faixa para uma quantidade de placas.
 *
 * Duas formas de cobranca convivem:
 *
 *   POR PLACA com piso  so a primeira faixa da tabela ("R$ 1,00 por placa,
 *                       minimo R$ 50,00"). Sem o piso, dez placas custariam
 *                       R$ 10,00 numa tabela que diz "minimo R$ 50,00".
 *   VALOR FIXO          todas as demais.
 *
 * O que distingue as duas e `valor_minimo`, e NAO `valor_por_veiculo` — a
 * distincao custou um numero errado na tela. Os 12 planos anteriores a esta
 * tabela tambem preenchem `valor_por_veiculo`, mas ali ele e o preco unitario
 * INFORMATIVO (o "Plano 500 Placas" tem valor 599,00 e 1,19 por veiculo, que
 * e 599 dividido por 500). Tratar isso como regra de cobranca fazia a
 * APOLLOSAT, com 403 veiculos, aparecer como R$ 479,57 num plano de R$ 599,00.
 */
export function valorDaFaixa(
  plano: { valor: unknown; valor_por_veiculo: unknown; valor_minimo: unknown; sob_consulta: number | null },
  veiculos: number
): number | null {
  if (plano.sob_consulta) return null

  const cobraPorPlaca = plano.valor_minimo != null
  if (cobraPorPlaca) {
    const porVeiculo = Number(plano.valor_por_veiculo ?? 0)
    return Math.max(veiculos * porVeiculo, Number(plano.valor_minimo))
  }
  return Number(plano.valor ?? 0)
}

/**
 * A faixa que a quantidade ATUAL de veiculos indicaria.
 *
 * Serve para a tela avisar quando a empresa cresceu (ou encolheu) e o plano
 * ficou desalinhado. NAO troca nada: mudar a faixa de quem ja paga e decisao
 * comercial, e um script que a tomasse sozinho mudaria contrato sem ninguem
 * assinar.
 */
async function faixaQueCaberia(
  plano: { id: bigint; plataforma: string } | null,
  veiculos: number
) {
  if (!plano) return null
  const candidata = await prisma.platform_plans.findFirst({
    where: {
      plataforma: plano.plataforma as 'trackmax' | 'traccar',
      status: 'ativo',
      referencia: { startsWith: 'tabela:' },
      min_veiculos: { lte: veiculos },
      max_veiculos: { gte: veiculos },
    },
    orderBy: { ordem: 'asc' },
  })
  if (!candidata || candidata.id === plano.id) return null
  return {
    id: Number(candidata.id),
    nome: candidata.nome,
    valor: valorDaFaixa(candidata, veiculos) ?? 0,
    sob_consulta: Boolean(candidata.sob_consulta),
  }
}

/** O bloco de plano da resposta. Separado porque sao oito campos derivados. */
function blocoDoPlano(
  p: {
    id: bigint; nome: string; plataforma: string; min_veiculos: number; max_veiculos: number
    setup: unknown; sob_consulta: number | null; referencia: string | null
  } | null,
  veiculos: number
): SituacaoDaEmpresa['plano'] {
  if (!p) {
    return {
      id: null, nome: null, tabela: null, tabela_rotulo: null, faixa: null,
      valor_mensal: null, setup: null, sob_consulta: false, fora_da_tabela: false,
    }
  }
  const tabela = TABELAS_DE_PLANO.find((t) => t.valor === p.plataforma) ?? null
  return {
    id: Number(p.id),
    nome: p.nome,
    tabela: p.plataforma,
    tabela_rotulo: tabela?.rotulo ?? null,
    faixa: `${p.min_veiculos} a ${p.max_veiculos} placas`,
    valor_mensal: valorDaFaixa(p as never, veiculos),
    setup: Number(p.setup),
    sob_consulta: Boolean(p.sob_consulta),
    // Plano sem `referencia` de tabela: criado a mao ou anterior a ela. A tela
    // precisa dizer isso, senao o valor parece divergencia de calculo.
    fora_da_tabela: !p.referencia?.startsWith('tabela:'),
  }
}

export async function situacaoDaEmpresa(
  tenantId: number,
  periodo = periodoAtual()
): Promise<SituacaoDaEmpresa> {
  const id = BigInt(tenantId)

  const [tenant, veiculos] = await Promise.all([
    prisma.tenants.findUnique({ where: { id }, include: { platform_plan: true } }),
    prisma.vehicles.count({ where: { tenant_id: id } }),
  ])
  const p = tenant?.platform_plan ?? null

  // Sequencial de proposito: sao seis modulos, e cada um faz ate duas
  // consultas. Em paralelo abririam doze conexoes de uma vez por empresa, e a
  // rota de consumo consolidado percorre TODAS as empresas.
  const modulos: SituacaoDoModulo[] = []
  for (const def of MODULOS) {
    modulos.push(await situacaoDoModulo(tenantId, def, periodo))
  }

  const plano = blocoDoPlano(p, veiculos)
  const totalModulos = modulos
    .filter((m) => m.contratado)
    .reduce((soma, m) => soma + m.valor_mensal, 0)

  return {
    tenant_id: tenantId,
    periodo,
    plano,
    veiculos,
    faixa_sugerida: await faixaQueCaberia(p, veiculos),
    modulos,
    total_mensal: (plano.valor_mensal ?? 0) + totalModulos,
  }
}

/** O catalogo como a tela do master precisa dele. */
export function catalogoParaTela() {
  return {
    modulos: MODULOS.map((m) => ({
      chave: m.chave,
      nome: m.nome,
      unidade: m.unidade,
      unidade_plural: m.unidadePlural,
      descricao: m.descricao,
      observacao: m.observacao ?? null,
      franquia_gratuita: m.franquiaGratuita,
      se_mede: m.origemDoUso !== 'assinatura' && m.origemDoUso !== 'externo',
      icone: m.icone,
    })),
    tabelas: TABELAS_DE_PLANO.map((t) => ({ ...t })),
    setup: { inclui: SETUP_INCLUI, nao_inclui: SETUP_NAO_INCLUI },
  }
}
