// Filtro por valor de campo, compartilhado entre listagens.
//
// Campos como fabricante, modelo, operadora e fornecedor sao TEXTO LIVRE:
// vieram da importacao da plataforma e da digitacao de quem cadastra. O mesmo
// fornecedor aparece como TRACKMAX e TRACK MAX; a mesma operadora, como
// CHIP MAX e CHIPMAX.
//
// Uma lista de valores distintos crus daria um filtro que MENTE: escolher
// "TRACKMAX" devolveria parte dos registros que sao TrackMax, escondendo o
// resto sem avisar — e filtro que esconde parte do que deveria mostrar e pior
// do que filtro nenhum, porque parece uma resposta.
//
// Entao agrupa-se o que so difere em maiuscula, acento, espaco e pontuacao.
// Erro de LETRA (TRACMAX) continua grupo separado, de proposito: adivinhar que
// sao a mesma coisa e chute, e chute silencioso esconde registro do mesmo
// jeito. Eles aparecem na lista com sua contagem, o que torna o cadastro
// errado visivel para quem pode corrigi-lo.
//
// A normalizacao vive em JS, e nao em SQL, porque a mesma consulta roda em
// MariaDB e em PostgreSQL — ver a nota em core/status-counts.ts.
//
// Campos de ENUM (status) usam a mesma maquinaria com `chaveCrua`: ali o valor
// ja e controlado, e a chave precisa ser o proprio valor do banco para casar
// com o que os <StatusFilterCards> mandam na mesma query string.

export interface Grupo {
  /** Identificador estavel do grupo, usado como valor do filtro. */
  chave: string
  /** Como o grupo se apresenta: a grafia mais usada entre suas variantes. */
  rotulo: string
  total: number
  /** Toda grafia crua que cai neste grupo. */
  variantes: string[]
  /** Ha registro com o campo nulo neste grupo. */
  temNulo: boolean
}

/** Uma linha do `GROUP BY`: o valor cru e quantos registros tem aquele valor. */
export interface LinhaContada {
  valor: string | null
  total: number
}

/** Como um valor cru vira chave de grupo. */
export type ChaveDe = (valor: unknown) => string

/**
 * Reduz uma grafia ao seu grupo: sem acento, sem caixa, sem espaco nem
 * pontuacao. "Track Max" e "TRACKMAX" chegam ao mesmo lugar; "TRACMAX", nao.
 */
export function chaveDoGrupo(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

/** Sem agrupamento: cada valor do banco e seu proprio grupo. Para enums. */
export const chaveCrua: ChaveDe = (valor: unknown) => String(valor ?? '')

/** Valor do filtro para os registros sem o campo preenchido. */
export const GRUPO_VAZIO = '__vazio__'
const ROTULO_VAZIO = '(nao informado)'

/**
 * Junta as grafias em grupos. Separado da consulta por ser a parte que pode
 * errar em silencio — contar a mais, contar a menos, escolher o rotulo errado
 * — e a unica testavel sem banco.
 */
export function agruparLinhas(linhas: LinhaContada[], chaveDe: ChaveDe = chaveDoGrupo): Grupo[] {
  type EmMontagem = Grupo & { maiorVariante: number }
  const porChave = new Map<string, EmMontagem>()

  for (const { valor: cru, total } of linhas) {
    const bruta = chaveDe(cru)
    const chave = bruta === '' ? GRUPO_VAZIO : bruta

    let grupo = porChave.get(chave)
    if (!grupo) {
      grupo = {
        chave,
        rotulo: chave === GRUPO_VAZIO ? ROTULO_VAZIO : String(cru ?? ''),
        total: 0,
        variantes: [],
        temNulo: false,
        maiorVariante: -1,
      }
      porChave.set(chave, grupo)
    }

    grupo.total += total
    if (cru == null) grupo.temNulo = true
    else grupo.variantes.push(cru)

    // O rotulo e a grafia mais frequente: quem le a lista ve TRACKMAX (336
    // registros), nao TRCACKMAX (1), embora as duas caiam no mesmo grupo.
    if (chave !== GRUPO_VAZIO && cru != null && total > grupo.maiorVariante) {
      grupo.maiorVariante = total
      grupo.rotulo = cru
    }
  }

  return [...porChave.values()]
    .map(({ maiorVariante: _descartado, ...grupo }) => grupo)
    // Maior primeiro: o filtro util fica no topo, e a cauda de erros de
    // digitacao no fim, onde denuncia o cadastro a arrumar.
    .sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
}

/**
 * O minimo que esta camada precisa de um model do Prisma. Tipado assim, e nao
 * com `Prisma.chipsDelegate`, porque a mesma funcao serve chips, devices e
 * qualquer listagem que venha depois.
 */
export interface DelegadoAgrupavel {
  groupBy: (args: unknown) => Promise<Array<Record<string, unknown>>>
}

/**
 * Os grupos existentes num recorte, com quantos registros cada um tem.
 * Uma consulta agregada — o custo nao acompanha o tamanho da tabela.
 */
export async function agruparCampo(
  delegado: DelegadoAgrupavel,
  campo: string,
  where: unknown,
  chaveDe: ChaveDe = chaveDoGrupo
): Promise<Grupo[]> {
  const linhas = await delegado.groupBy({
    by: [campo],
    where,
    _count: { _all: true },
  })

  return agruparLinhas(
    linhas.map((linha) => ({
      valor: linha[campo] as string | null,
      total: Number((linha._count as { _all: number } | undefined)?._all ?? 0),
    })),
    chaveDe
  )
}

/** Nenhum registro casa com isto. Usado quando o grupo pedido nao existe. */
export const NADA_CASA = { id: BigInt(-1) } as const

/**
 * Condicao para "este campo pertence a este grupo". Precisa listar as
 * variantes: no banco elas continuam sendo textos diferentes.
 *
 * `whereBase` e o recorte em que os grupos foram formados — sempre o tenant
 * inteiro, nunca o recorte filtrado, senao o proprio filtro mudaria a
 * definicao do grupo que ele esta aplicando.
 */
export async function condicaoDoGrupo(
  delegado: DelegadoAgrupavel,
  campo: string,
  whereBase: unknown,
  chave: string,
  chaveDe: ChaveDe = chaveDoGrupo
): Promise<Record<string, unknown>> {
  const grupos = await agruparCampo(delegado, campo, whereBase, chaveDe)
  const grupo = grupos.find((g) => g.chave === chave)
  // Grupo inexistente (link antigo, cadastro corrigido depois) nao pode virar
  // filtro ignorado: sem condicao alguma a lista viria inteira, como se nada
  // estivesse filtrado. Vem vazia, que e a resposta honesta.
  if (!grupo) return { ...NADA_CASA }

  const alternativas: Record<string, unknown>[] = []
  if (grupo.variantes.length) alternativas.push({ [campo]: { in: grupo.variantes } })
  if (grupo.temNulo) alternativas.push({ [campo]: null })
  return alternativas.length ? { OR: alternativas } : { ...NADA_CASA }
}
