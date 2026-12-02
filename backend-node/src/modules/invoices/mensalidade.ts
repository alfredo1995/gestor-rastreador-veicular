/**
 * Quanto um cliente deve por um periodo — e por que esse numero.
 *
 * ─── O buraco que esta peca fecha ─────────────────────────────────────
 *
 * Ate 26/08/2026 a fatura saia de `clients.valor_mensal`: um numero por
 * CLIENTE, sem nenhuma relacao com quantas placas estavam no ar. A ativacao
 * comercial (`device_assignments.ativado_em`, v6.8.14) e por VEICULO. Essa
 * desconexao tinha duas consequencias medidas em producao:
 *
 *   - cliente com valor cadastrado e NENHUMA placa ativada seria cobrado;
 *   - a clausula 12.2 do contrato promete primeira mensalidade **pro rata
 *     die a contar da data de ativacao**, e nao havia data de ativacao no
 *     calculo — nem denominador, porque a fatura nao sabia que periodo cobria.
 *
 * O changelog da v6.8.14 registrou isso como "decisao comercial pendente":
 * "um cliente com dez placas ativadas em datas diferentes nao tem uma data de
 * ativacao". A resposta, decidida pelo dono em 26/08/2026, e que a pergunta
 * estava errada — **nao existe uma data por cliente, existe uma por PLACA**, e
 * a fatura e a soma das placas. Cada uma entra pelos dias em que esteve ativa
 * dentro do periodo.
 *
 * ─── Por que o pro rata se resolve sozinho ────────────────────────────
 *
 * Nao ha bandeira de "esta e a primeira fatura". A regra e uma so:
 *
 *     dias cobrados = de max(inicio do periodo, ativado_em) ate o fim
 *
 * No primeiro mes `ativado_em` cai DENTRO do periodo e a conta e proporcional.
 * Do segundo em diante ele e anterior ao inicio, os dias batem com o periodo
 * inteiro, e o valor volta a ser cheio — sem nenhum `if`. E uma placa nova
 * ativada no meio de um mes ja faturado entra proporcional no mes seguinte
 * pela mesma linha de codigo.
 *
 * ─── Por que "todas ou nenhuma" no plano por placa ────────────────────
 *
 * `plan_vehicle` estava VAZIA em producao. Durante a adocao, um cliente pode
 * ficar com tres placas com plano e duas sem. Somar so as que tem plano
 * cobraria a MENOS, em silencio, e ninguem confere uma fatura que chegou.
 * Entao: ou todas as placas ativadas tem plano — e o preco sai delas —, ou
 * nenhuma vale e o preco continua saindo de `clients.valor_mensal`, com aviso
 * dizendo quais faltam.
 */

import { prisma } from '../../config/database.js'

/** Periodo de competencia, meio-aberto: cobre `inicio` e nao cobre `fim`. */
export interface Periodo {
  inicio: Date
  fim: Date
}

export interface LinhaDaMensalidade {
  vehicle_id: number
  placa: string | null
  plano: string | null
  /** Mensalidade cheia da placa, antes do pro rata. */
  valor_cheio: number
  ativado_em: string
  dias_cobrados: number
  valor: number
}

export type OrigemDoPreco = 'plano_por_placa' | 'valor_do_cliente' | 'sem_cobranca'

export interface Mensalidade {
  origem: OrigemDoPreco
  /** Preenchido quando `origem` e `sem_cobranca`, ou quando houve fallback. */
  motivo?: string
  /** Placas sem plano atribuido, quando o fallback precisou entrar. */
  placas_sem_plano?: string[]
  linhas: LinhaDaMensalidade[]
  dias_do_periodo: number
  /** Antes do desconto. */
  bruto: number
  desconto: number
  /** O que vai na fatura. */
  valor: number
}

export interface ClienteParaCobrar {
  id: bigint
  valor_mensal: unknown
  desconto: unknown
  periodicidade: string | null
}

/**
 * O dia civil de uma data, contado em dias desde a epoca, pelos componentes
 * UTC.
 *
 * UTC e nao local de proposito. Este projeto tem tres relogios (VPS em Berlim,
 * processo em Sao Paulo, colunas naive gravadas em UTC) e ja errou por causa
 * disso. Lendo `ativado_em` pelos componentes LOCAIS, uma ativacao gravada as
 * 01:00 UTC viraria o dia anterior no Brasil — e um dia a menos numa conta de
 * pro rata e dinheiro cobrado errado. Pelos componentes UTC os dois lados da
 * subtracao usam a mesma regua.
 */
function diaCivil(d: Date): number {
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86_400_000)
}

/** Dias inteiros de `de` (inclusive) ate `ate` (exclusivo). Nunca negativo. */
export function diasEntre(de: Date, ate: Date): number {
  return Math.max(0, diaCivil(ate) - diaCivil(de))
}

/**
 * Arredonda para centavos inteiros.
 *
 * A conta do pro rata e uma divisao, e float acumula resto: 280 * 11 / 31 da
 * 99.35483870967742. Guardar isso num DECIMAL(10,2) deixa o banco arredondar
 * sem ninguem ver a regra. Arredondar aqui poe a decisao no codigo, onde ela
 * pode ser lida e testada.
 */
function centavos(v: number): number {
  return Math.round(v * 100) / 100
}

/**
 * Aplica o pro rata de UMA placa.
 *
 * Quando os dias cobrados batem com os dias do periodo o valor cheio volta
 * INTEIRO, sem passar pela divisao: `280 * 31 / 31` em ponto flutuante nao
 * devolve exatamente 280 em todos os casos, e uma fatura mensal com um centavo
 * a menos e a coisa mais dificil de explicar ao cliente.
 */
function proRata(valorCheio: number, diasCobrados: number, diasDoPeriodo: number): number {
  if (diasCobrados >= diasDoPeriodo) return centavos(valorCheio)
  if (diasCobrados <= 0) return 0
  return centavos((valorCheio * diasCobrados) / diasDoPeriodo)
}

interface PlacaAtivada {
  vehicle_id: bigint
  placa: string | null
  ativado_em: Date
  plano_nome: string | null
  plano_valor: unknown
}

/**
 * As placas do cliente que estao comercialmente ativas, com o plano de cada
 * uma quando houver.
 *
 * `status = 'ativo'` E `ativado_em IS NOT NULL` sao condicoes DIFERENTES e as
 * duas sao necessarias: a primeira diz que o equipamento esta fisicamente
 * montado, a segunda que o servico comecou a valer. Equipamento em comodato
 * aguardando assinatura satisfaz a primeira e nao a segunda.
 */
async function placasAtivadas(
  tenantId: bigint, clientId: bigint, inicioDoPeriodo: Date
): Promise<PlacaAtivada[]> {
  return prisma.$queryRaw<PlacaAtivada[]>`
    SELECT v.id AS vehicle_id, v.placa, da.ativado_em,
           p.nome AS plano_nome,
           COALESCE(r.valor_novo, p.valor) AS plano_valor
      FROM device_assignments da
      JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
      LEFT JOIN plan_vehicle pv ON pv.vehicle_id = v.id AND pv.tenant_id = ${tenantId}
      LEFT JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = ${tenantId}
      -- O REAJUSTE ANUAL (clausula 12.3), quando ja houve.
      --
      -- A condicao e "vigencia <= inicio do periodo": vale o preco que estava
      -- em vigor no COMECO da competencia. Um reajuste que passa a valer no
      -- dia 10 entra na fatura do mes SEGUINTE, e nao no meio desta.
      --
      -- (Sem crase neste bloco de proposito: ele vive dentro de um template
      --  literal do JavaScript, e uma crase aqui fecharia a consulta no meio.
      --  Custou um erro de sintaxe para descobrir.)
      --
      -- E a escolha mais facil de explicar ao cliente ("seu reajuste comeca na
      -- proxima fatura") e a unica que nao produz uma mensalidade partida em
      -- dois precos — que, somada ao pro rata, daria um numero que ninguem
      -- conferiria a mao.
      --
      -- Sem reajuste, o valor e o do plano: o COALESCE mantem o caminho antigo
      -- intacto para as placas que nunca fizeram aniversario.
      LEFT JOIN LATERAL (
        SELECT valor_novo FROM reajustes
         WHERE tenant_id = da.tenant_id
           AND vehicle_id = da.vehicle_id
           AND vigencia <= ${inicioDoPeriodo}
         ORDER BY vigencia DESC LIMIT 1
      ) r ON TRUE
     WHERE da.tenant_id = ${tenantId}
       AND da.status = 'ativo'
       AND da.ativado_em IS NOT NULL
       AND v.client_id = ${clientId}
     ORDER BY v.placa ASC
  `
}

/** Nada a cobrar, com o motivo dito. */
function semCobranca(motivo: string, diasDoPeriodo: number): Mensalidade {
  return {
    origem: 'sem_cobranca', motivo, linhas: [],
    dias_do_periodo: diasDoPeriodo, bruto: 0, desconto: 0, valor: 0,
  }
}

export async function calcularMensalidade(
  tenantId: number,
  cliente: ClienteParaCobrar,
  periodo: Periodo
): Promise<Mensalidade> {
  const diasDoPeriodo = diasEntre(periodo.inicio, periodo.fim)
  const placas = await placasAtivadas(BigInt(tenantId), cliente.id, periodo.inicio)

  // O ELO QUE FALTAVA. Sem esta linha, cliente com valor cadastrado e nenhuma
  // placa no ar recebia fatura — cobranca por um servico que nao esta sendo
  // prestado. Era o estado ate 26/08/2026.
  const noPeriodo = placas.filter((p) => p.ativado_em < periodo.fim)
  if (noPeriodo.length === 0) {
    return semCobranca(
      placas.length === 0
        ? 'nenhuma placa comercialmente ativada'
        : 'placas ativadas apenas depois do fim deste periodo',
      diasDoPeriodo
    )
  }

  const semPlano = noPeriodo.filter((p) => p.plano_valor == null)
  const usarPlano = semPlano.length === 0 && !ehAnual(cliente.periodicidade)

  return usarPlano
    ? somarPorPlaca(noPeriodo, cliente, periodo, diasDoPeriodo)
    : porValorDoCliente(noPeriodo, semPlano, cliente, periodo, diasDoPeriodo)
}

/**
 * Cliente anual nao usa plano por placa — e isso e uma recusa deliberada.
 *
 * Os planos cadastrados sao todos `periodicidade = 'mensal'`. Transformar um
 * plano mensal em preco anual exige saber se e vezes doze, se ha desconto de
 * anuidade e qual — decisao comercial que nao esta em lugar nenhum do sistema.
 * Inventar aqui erraria o valor de um contrato inteiro de uma vez.
 *
 * O unico cliente anual em producao (a prefeitura) guarda o valor do ANO em
 * `valor_mensal`, e a aritmetica dele fecha — ver o delta
 * `2026-08-26-periodicidade-mensal-corrigida.sql`. O fallback o atende.
 */
export function ehAnual(periodicidade: string | null): boolean {
  return String(periodicidade ?? '').trim().toLowerCase() === 'anual'
}

function somarPorPlaca(
  placas: PlacaAtivada[], cliente: ClienteParaCobrar, periodo: Periodo, diasDoPeriodo: number
): Mensalidade {
  const linhas: LinhaDaMensalidade[] = placas.map((p) => {
    const comeco = p.ativado_em > periodo.inicio ? p.ativado_em : periodo.inicio
    const dias = diasEntre(comeco, periodo.fim)
    const cheio = Number(p.plano_valor ?? 0)
    return {
      vehicle_id: Number(p.vehicle_id),
      placa: p.placa,
      plano: p.plano_nome,
      valor_cheio: cheio,
      ativado_em: p.ativado_em.toISOString().slice(0, 10),
      dias_cobrados: dias,
      valor: proRata(cheio, dias, diasDoPeriodo),
    }
  })

  const bruto = centavos(linhas.reduce((a, l) => a + l.valor, 0))
  const cheioTotal = centavos(linhas.reduce((a, l) => a + l.valor_cheio, 0))
  return montar({ origem: 'plano_por_placa', linhas, cliente, bruto, cheioTotal, diasDoPeriodo })
}

/**
 * O caminho de compatibilidade: preco por CLIENTE.
 *
 * Continua existindo porque `plan_vehicle` nasceu vazia e os 110 clientes de
 * producao tem o valor no cadastro. O pro rata usa a ativacao MAIS ANTIGA do
 * cliente — com um valor unico para o conjunto, e a unica data que corresponde
 * ao inicio do servico que esse valor paga.
 */
/**
 * A UNICA linha do caminho por cliente — o conjunto de placas cobrado junto.
 *
 * A data usada e a ativacao MAIS ANTIGA: com um valor unico para o conjunto,
 * e a unica que corresponde ao inicio do servico que esse valor paga. Usar a
 * mais recente cobraria de menos por um servico que ja estava sendo prestado.
 */
function linhaDoConjunto(
  placas: PlacaAtivada[], primeira: PlacaAtivada, cheio: number,
  periodo: Periodo, diasDoPeriodo: number
): LinhaDaMensalidade {
  const maisAntiga = placas.reduce(
    (a, p) => (p.ativado_em < a ? p.ativado_em : a), primeira.ativado_em
  )
  const comeco = maisAntiga > periodo.inicio ? maisAntiga : periodo.inicio
  const dias = diasEntre(comeco, periodo.fim)

  return {
    vehicle_id: Number(primeira.vehicle_id),
    placa: placas.length === 1 ? primeira.placa : `${placas.length} placas`,
    plano: null,
    valor_cheio: cheio,
    ativado_em: maisAntiga.toISOString().slice(0, 10),
    dias_cobrados: dias,
    valor: proRata(cheio, dias, diasDoPeriodo),
  }
}

function porValorDoCliente(
  placas: PlacaAtivada[], semPlano: PlacaAtivada[], cliente: ClienteParaCobrar,
  periodo: Periodo, diasDoPeriodo: number
): Mensalidade {
  const cheio = Number(cliente.valor_mensal ?? 0)
  if (cheio <= 0) {
    return semCobranca(
      'placa ativada, mas sem plano atribuido e sem valor mensal no cadastro', diasDoPeriodo
    )
  }

  // `primeira` existe: quem chama so entra aqui com pelo menos uma placa. O
  // TypeScript nao sabe disso, e a alternativa (um `!`) apagaria a checagem
  // para sempre, inclusive no dia em que a garantia deixar de valer.
  const primeira = placas[0]
  if (!primeira) return semCobranca('nenhuma placa comercialmente ativada', diasDoPeriodo)

  const linha = linhaDoConjunto(placas, primeira, cheio, periodo, diasDoPeriodo)

  const motivo = semPlano.length > 0 && !ehAnual(cliente.periodicidade)
    ? 'ha placa ativada sem plano atribuido — o preco saiu do cadastro do cliente'
    : undefined

  const m = montar({
    origem: 'valor_do_cliente', motivo, linhas: [linha], cliente,
    bruto: linha.valor, cheioTotal: cheio, diasDoPeriodo,
  })
  if (semPlano.length > 0) {
    m.placas_sem_plano = semPlano.map((p) => p.placa ?? `veiculo ${p.vehicle_id}`)
  }
  return m
}

/**
 * Fecha a conta aplicando o desconto.
 *
 * O desconto e PROPORCIONAL ao pro rata, e nao subtraido inteiro: um desconto
 * mensal de R$ 50 numa fatura de onze dias que ja veio proporcional zeraria
 * quase tudo. A razao usada e a mesma do valor — se o periodo foi cobrado
 * cheio, o desconto vai cheio.
 */
interface Fechamento {
  origem: OrigemDoPreco
  motivo?: string | undefined
  linhas: LinhaDaMensalidade[]
  cliente: ClienteParaCobrar
  /** Soma ja proporcional das linhas. */
  bruto: number
  /** Soma dos valores CHEIOS — o denominador da razao do desconto. */
  cheioTotal: number
  diasDoPeriodo: number
}

function montar(f: Fechamento): Mensalidade {
  const { origem, motivo, linhas, cliente, bruto, cheioTotal, diasDoPeriodo } = f
  const descontoCheio = Number(cliente.desconto ?? 0)
  const razao = cheioTotal > 0 ? bruto / cheioTotal : 0
  const desconto = descontoCheio > 0 ? Math.min(centavos(descontoCheio * razao), bruto) : 0
  return {
    origem,
    ...(motivo ? { motivo } : {}),
    linhas,
    dias_do_periodo: diasDoPeriodo,
    bruto,
    desconto,
    valor: centavos(bruto - desconto),
  }
}
