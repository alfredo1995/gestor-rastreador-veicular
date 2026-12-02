/**
 * A QUEDA BRUSCA DE CADASTRO.
 *
 * ─── O que ela existe para pegar ──────────────────────────────────────
 *
 * Em 03/09/2026 a empresa 2 — COMERCIAL J PERES / APOLLOSAT, real, 111
 * clientes — amanheceu com 403 veiculos e as 09:11 estava com ZERO. As
 * montagens sairam junto e os 403 rastreadores voltaram para o estoque.
 *
 * **As dezesseis verificacoes do vigia ficaram verdes o dia inteiro**, e nao
 * por descuido: o estado resultante era COERENTE.
 * `rastreador_instalado_sem_veiculo` mede aparelho INSTALADO cujo veiculo
 * sumiu, e nao havia nenhum — eles foram devolvidos ao estoque na mesma
 * operacao. Sem orfao, sem chave estrangeira violada, sem erro em log nenhum.
 *
 * A exclusao tambem nao passou pela API: `trilha_de_auditoria` esta vazia para
 * o dia, e o unico codigo que apaga veiculo e a rota `DELETE /vehicles/:id`.
 * Nao havia UM lugar no sistema onde aquilo aparecesse.
 *
 * A unica pista era o VOLUME. E volume so existe se alguem mediu antes — por
 * isso esta verificacao vem com uma tabela (`censo_de_cadastro`) em vez de uma
 * consulta: a linha apagada nao deixa rastro, e nao da para perguntar ao banco
 * quantos veiculos existiam ontem.
 *
 * ─── Os dois limiares, e por que sao dois ─────────────────────────────
 *
 * So percentual acusaria a empresa de 3 placas que perdeu 1 (-33%) — e
 * cancelar um contrato e trabalho normal. So numero absoluto deixaria passar a
 * empresa de 20 placas que perdeu 8, que e quase metade dela.
 *
 * Exigindo os DOIS, o alarme so soa quando o pedaco e grande em proporcao E em
 * tamanho. Alarme que corresponde a risco e o que faz os outros dezesseis
 * continuarem sendo lidos.
 *
 * ─── Contra o MAIOR das ultimas 24h, e nao contra a medicao anterior ──
 *
 * Comparando com a leitura imediatamente anterior, o alarme dispararia UMA vez
 * e sumiria: na rodada seguinte o novo valor ja seria a referencia, e 0 contra
 * 0 nao e queda. Dez minutos de alarme numa madrugada nao chegam a ninguem.
 *
 * Contra o maior das ultimas 24h, a queda fica visivel por um dia inteiro e
 * depois se resolve sozinha — sem ninguem precisar reconhecer nada, e sem
 * virar aquele alarme que fica acesso para sempre e ensina a ignorar o painel.
 * E o mesmo desenho de `atos_em_volume_anomalo`.
 *
 * ─── Ela NAO julga se a queda foi legitima ────────────────────────────
 *
 * Uma empresa pode perder metade da frota porque um cliente grande saiu, e
 * isso e negocio, nao defeito. A verificacao diz "isto encolheu muito, e rapido"
 * e aponta onde conferir. Quem sabe se foi combinado e quem opera.
 */
import type { PrismaClient } from '@prisma/client'

/** O que vale medir. Cadastro que, sumindo, para a operacao. */
export const ENTIDADES = ['vehicles', 'clients', 'devices'] as const
export type Entidade = (typeof ENTIDADES)[number]

/** Queda de pelo menos 30% do maior valor da janela. */
export const QUEDA_MINIMA = 0.3

/**
 * E de pelo menos 10 registros.
 *
 * Abaixo disso a movimentacao e indistinguivel de trabalho normal: cancelar
 * dois contratos numa empresa pequena nao pode acender alarme.
 */
export const REGISTROS_MINIMOS = 10

/** Quantas horas para tras a comparacao olha. */
export const JANELA_HORAS = 24

/**
 * De quanto em quanto tempo uma nova medicao e gravada.
 *
 * O vigia acorda a cada 10 minutos; gravar em todas seriam 144 linhas por dia
 * por (empresa, entidade) para responder uma pergunta que muda devagar.
 */
export const INTERVALO_DE_MEDICAO_MINUTOS = 60

export interface QuedaEncontrada {
  tenantId: number
  entidade: Entidade
  antes: number
  agora: number
  /** Fracao perdida, 0..1. */
  queda: number
}

/**
 * O tamanho de cada cadastro, por empresa, agora.
 *
 * Uma consulta por entidade, e nao uma por empresa: sao tres consultas
 * agregadas contra 5 empresas, e nao 15 contagens.
 */
export interface Medicao {
  tenantId: bigint
  entidade: Entidade
  quantidade: number
}

/**
 * A chave de (empresa, entidade).
 *
 * Uma funcao, e nao um `split` no ponto de uso: desmontar a string devolvia
 * `string | undefined` e obrigava um valor padrao que esconderia o erro — foi o
 * compilador que apontou, ao recusar `entidade: string | undefined`.
 */
const chaveDe = (tenantId: bigint | number, entidade: string) => `${tenantId}|${entidade}`

export async function medirCadastroAgora(prisma: PrismaClient): Promise<Medicao[]> {
  const porEntidade = await Promise.all([
    prisma.vehicles.groupBy({ by: ['tenant_id'], _count: { _all: true } }),
    prisma.clients.groupBy({ by: ['tenant_id'], _count: { _all: true } }),
    prisma.devices.groupBy({ by: ['tenant_id'], _count: { _all: true } }),
  ])

  const medicoes: Medicao[] = []
  ENTIDADES.forEach((entidade, i) => {
    for (const linha of porEntidade[i] ?? []) {
      medicoes.push({ tenantId: linha.tenant_id, entidade, quantidade: linha._count._all })
    }
  })
  return medicoes
}

/**
 * Grava a medicao, no maximo uma vez por hora por (empresa, entidade).
 *
 * Devolve quantas linhas gravou — zero quando ainda nao passou o intervalo, o
 * que e o caso da maioria das rodadas.
 */
export async function registrarCenso(
  prisma: PrismaClient,
  medicoes: Medicao[],
  agora: Date
): Promise<number> {
  const desde = new Date(agora.getTime() - INTERVALO_DE_MEDICAO_MINUTOS * 60_000)

  const recentes = await prisma.censo_de_cadastro.findMany({
    where: { medido_em: { gte: desde } },
    select: { tenant_id: true, entidade: true },
  })
  const jaMedido = new Set(recentes.map((r) => chaveDe(r.tenant_id, r.entidade)))

  const novas = medicoes
    .filter((m) => !jaMedido.has(chaveDe(m.tenantId, m.entidade)))
    .map((m) => ({
      tenant_id: m.tenantId,
      entidade: m.entidade,
      quantidade: m.quantidade,
      medido_em: agora,
    }))

  if (!novas.length) return 0
  const r = await prisma.censo_de_cadastro.createMany({ data: novas })
  return r.count
}

/**
 * As quedas, comparando o agora com o maior valor da janela.
 *
 * Exportada separada de `contar` porque o detalhe do alarme precisa dizer QUAL
 * empresa e QUANTO caiu — um numero solto ("3 quedas") manda procurar sem
 * dizer onde.
 */
export async function acharQuedas(
  prisma: PrismaClient,
  medicoes: Medicao[],
  agora: Date
): Promise<QuedaEncontrada[]> {
  const medida = new Map(medicoes.map((m) => [chaveDe(m.tenantId, m.entidade), m.quantidade]))

  const desde = new Date(agora.getTime() - JANELA_HORAS * 3600_000)

  const picos = await prisma.censo_de_cadastro.groupBy({
    by: ['tenant_id', 'entidade'],
    where: { medido_em: { gte: desde } },
    _max: { quantidade: true },
  })

  const quedas: QuedaEncontrada[] = []

  for (const pico of picos) {
    const antes = pico._max.quantidade ?? 0
    if (antes <= 0) continue

    const chave = chaveDe(pico.tenant_id, pico.entidade)
    // Empresa que sumiu do mapa tem ZERO daquele cadastro agora — e esse e
    // justamente o caso mais grave, entao nao pode virar "sem dado".
    const agoraTem = medida.get(chave) ?? 0

    const perdidos = antes - agoraTem
    if (perdidos < REGISTROS_MINIMOS) continue

    const queda = perdidos / antes
    if (queda < QUEDA_MINIMA) continue

    quedas.push({
      tenantId: Number(pico.tenant_id),
      entidade: pico.entidade as Entidade,
      antes,
      agora: agoraTem,
      queda,
    })
  }

  // A maior queda primeiro, em registros perdidos: e a que alguem olha antes.
  const perdidos = (q: QuedaEncontrada) => q.antes - q.agora
  return quedas.sort((a, b) => perdidos(b) - perdidos(a))
}

/**
 * O texto do alarme.
 *
 * Nomeia empresa, entidade e os dois numeros. "3 quedas detectadas" mandaria
 * abrir o banco para descobrir onde — e quem le o alarme costuma estar longe
 * do terminal.
 */
export function descreverQuedas(quedas: QuedaEncontrada[]): string {
  const lista = quedas
    .slice(0, 5)
    .map(
      (q) =>
        `empresa ${q.tenantId}: ${q.entidade} caiu de ${q.antes} para ${q.agora} ` +
        `(-${Math.round(q.queda * 100)}%)`
    )
    .join(' · ')

  const resto = quedas.length > 5 ? ` (+${quedas.length - 5} nao listadas)` : ''

  return (
    `${quedas.length} cadastro(s) encolheram muito nas ultimas ${JANELA_HORAS}h: ${lista}${resto}. ` +
    `Se a reducao foi combinada — cliente que saiu, frota devolvida — ignore: o alarme se apaga ` +
    `sozinho em ${JANELA_HORAS}h. Se NAO foi, confira antes que os backups girem: ` +
    `a exclusao pode nao ter passado pela API, e ai a trilha de auditoria nao registra nada. ` +
    `Foi exatamente assim que a empresa 2 perdeu 403 veiculos em 03/09/2026 com o vigia inteiro verde.`
  )
}

/**
 * Mede, grava e conta as quedas.
 *
 * `prisma` chega por PARAMETRO, e nao importado aqui dentro: e o que permite o
 * teste exercitar a regra sem inventar um banco, e o que impediu que esta
 * verificacao nascesse cega como ja aconteceu quatro vezes neste projeto.
 */
export async function contarQuedaBruscaDeCadastro(
  prisma: PrismaClient,
  agora: Date = new Date()
): Promise<number> {
  const medicoes = await medirCadastroAgora(prisma)

  // As quedas sao apuradas ANTES de gravar a medicao de agora. Gravando
  // primeiro, o valor novo entraria no proprio `max` da janela — e uma queda
  // para zero seria comparada contra zero, que e queda nenhuma.
  const quedas = await acharQuedas(prisma, medicoes, agora)
  await registrarCenso(prisma, medicoes, agora)

  ultimasQuedas = quedas
  return quedas.length
}

/**
 * O achado da ultima contagem, para o texto do alarme.
 *
 * ─── Por que existe estado de modulo aqui ─────────────────────────────
 *
 * O contrato do vigia e `contar(): Promise<number>` e `detalhe(n): string` —
 * o detalhe recebe so o numero. Para as outras dezesseis isso basta, porque
 * elas apontam para uma tela ou uma tabela. Aqui nao: "3 cadastros encolheram"
 * manda abrir o banco para descobrir QUAL empresa, e quem le o alarme costuma
 * estar no celular, longe do terminal.
 *
 * A acoplagem e segura porque o vigia chama os dois na MESMA iteracao de um
 * laco sequencial (`vigia.ts`: `const valor = await v.contar()` e, na linha
 * seguinte, `v.detalhe(valor)`). Nao ha duas rodadas em paralelo — o agendador
 * nao reentra num job que ainda esta rodando.
 *
 * Ha teste para isso: `detalhe` depois de `contar` fala dos numeros daquela
 * contagem, e nao de uma anterior.
 */
let ultimasQuedas: QuedaEncontrada[] = []

export function detalharUltimaQueda(): string {
  return descreverQuedas(ultimasQuedas)
}

/** So para teste: devolve o estado do modulo ao ponto de partida. */
export function _limparUltimasQuedas(): void {
  ultimasQuedas = []
}
