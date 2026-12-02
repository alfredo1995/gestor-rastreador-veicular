import { Prisma } from '@prisma/client'
import { prisma, sql, join, raw } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { agruparLinhas, chaveCrua, GRUPO_VAZIO, type Grupo } from '../../core/facetas.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import {
  catalogoDosDispositivos,
  chaveDoModeloLocal,
  type LeituraDoCatalogo,
} from './device-models.catalogo.js'

const ALLOWED_TIPOS = new Set(['veiculo', 'pessoal', 'carga'])
const ALLOWED_STATUS = new Set(['ativo', 'inativo'])
const ALLOWED_TECH = new Set(['4g', '2g', 'satelital', 'tag'])

const TECH_FILTER_SQL: Record<string, Prisma.Sql> = {
  '4g':        sql`UPPER(dm.modelo) LIKE '%4G%'`,
  '2g':        sql`UPPER(dm.modelo) LIKE '%2G%'`,
  satelital:   sql`UPPER(dm.modelo) LIKE '%SAT%' OR UPPER(dm.nome) LIKE '%SATELITAL%'`,
  tag:         sql`UPPER(dm.nome) LIKE 'TAG%' OR UPPER(dm.modelo) LIKE '%BLE%'`,
}

/**
 * O recorte da tela: os modelos DESTE tenant mais o catalogo global
 * (`tenant_id IS NULL`), que vem do seed e serve a todos.
 *
 * Toda contagem tem de usar este mesmo recorte. Contar so o tenant enquanto a
 * lista mostra os dois foi o que deixava os cartoes em zero com doze linhas na
 * tabela — o cartao dizia "nenhum" e a tabela, logo abaixo, mostrava doze.
 */
const escopo = (tenantId: number): Prisma.device_modelsWhereInput => ({
  OR: [{ tenant_id: BigInt(tenantId) }, { tenant_id: null }],
})

/**
 * O mesmo recorte, em SQL, MENOS o que esta empresa escondeu.
 *
 * A subtracao vive aqui, e nao em cada consulta, porque o recorte alimenta a
 * lista, os cartoes contadores e as opcoes dos seletores: se o modelo sumisse
 * so da tabela, os cartoes continuariam contando o que ninguem ve — que e
 * exatamente o defeito que o comentario acima descreve, ao contrario.
 *
 * `NOT EXISTS` e nao `NOT IN`: com `NOT IN`, um unico NULL na subconsulta faz
 * a condicao inteira virar desconhecida e a lista voltar vazia.
 */
const escopoSql = (tenantId: number) =>
  sql`(dm.tenant_id = ${BigInt(tenantId)} OR dm.tenant_id IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM device_models_ocultos o
         WHERE o.device_model_id = dm.id
           AND o.tenant_id = ${BigInt(tenantId)}
      )`

/** Campos de texto livre que ganham seletor acima da tabela. */
export type CampoFacetado = 'fabricante' | 'protocolo' | 'tipo'
const TEXTO_LIVRE = ['fabricante', 'protocolo'] as const

export interface Filtros {
  /** Texto da barra de busca. Ver `condicaoDeBusca`. */
  search?: string
  tipo?: string
  status?: string
  tech?: string
  fabricante?: string
  protocolo?: string
}

/** Onde a busca procura. Todos os campos que aparecem na tabela. */
const CAMPOS_DA_BUSCA = ['nome', 'fabricante', 'modelo', 'protocolo', 'portas', 'caracteristicas'] as const

/**
 * A condicao da barra de busca.
 *
 * ─── Por que SQL na mao e nao `contains` ──────────────────────────────
 * Esta listagem e montada com SQL cru (as facetas agrupam grafias, o que o
 * Prisma nao faz), entao a busca acompanha.
 *
 * `UPPER(campo) LIKE UPPER(termo)` porque os dois bancos discordam de
 * maiusculas: o MariaDB compara sem diferenciar, o PostgreSQL diferencia.
 * Sem isso, digitar "trackmax" nao acharia TRACKMAX — e o catalogo esta quase
 * todo em maiusculas, enquanto ninguem digita assim.
 *
 * `%` e `_` do que o usuario digitou sao escapados: sao curingas do LIKE, e
 * quem digita `%` quer procurar um por-cento, nao pedir a lista inteira.
 *
 * O caractere de escape e `!`, e nao a barra invertida do costume, porque a
 * barra tambem nao quer dizer a mesma coisa nos dois bancos: dentro de uma
 * string o MySQL a trata como escape e o PostgreSQL a trata como ela mesma,
 * entao `ESCAPE '\'` seria uma barra num e duas no outro. `!` nao tem
 * significado especial em lugar nenhum.
 */
function condicaoDeBusca(termo: string): Prisma.Sql {
  const limpo = termo.trim()
  if (!limpo) return sql`1 = 1`
  const alvo = `%${limpo.replace(/[!%_]/g, (c) => '!' + c)}%`
  const partes = CAMPOS_DA_BUSCA.map(
    (c) => sql`UPPER(dm.${raw(c)}) LIKE UPPER(${alvo}) ESCAPE '!'`
  )
  return sql`(${join(partes, ' OR ')})`
}

/** Os quatro estados possiveis de `tipo`, com nome de gente. */
const ROTULO_DO_TIPO: Record<string, string> = {
  veiculo: 'Veículo',
  pessoal: 'Pessoal / TAG',
  carga: 'Carga',
  [GRUPO_VAZIO]: '(sem tipo)',
}

const COLUNA: Record<CampoFacetado, Prisma.Sql> = {
  fabricante: sql`dm.fabricante`,
  protocolo: sql`dm.protocolo`,
  tipo: sql`dm.tipo`,
}

/**
 * Os grupos de um campo dentro de um recorte, com a contagem de cada um.
 *
 * Uma consulta agregada: o custo nao acompanha o tamanho da tabela. O
 * agrupamento das grafias acontece em memoria (core/facetas), e nao em SQL,
 * porque a mesma consulta roda em MariaDB e em PostgreSQL.
 */
async function gruposPor(campo: CampoFacetado, where: Prisma.Sql): Promise<Grupo[]> {
  const linhas = await prisma.$queryRaw<Array<{ valor: string | null; total: bigint | number }>>(sql`
    SELECT ${COLUNA[campo]} AS valor, COUNT(*) AS total
    FROM device_models dm
    WHERE ${where}
    GROUP BY ${COLUNA[campo]}
  `)

  // `tipo` e enum: a chave e o proprio valor do banco, para casar com o que os
  // cartoes contadores ja escrevem na query string.
  const grupos = agruparLinhas(
    linhas.map((l) => ({ valor: l.valor, total: Number(l.total) })),
    campo === 'tipo' ? chaveCrua : undefined
  )
  return campo === 'tipo'
    ? grupos.map((g) => ({ ...g, rotulo: ROTULO_DO_TIPO[g.chave] ?? g.rotulo }))
    : grupos
}

/**
 * Condicao SQL para "este campo pertence a este grupo".
 *
 * Os grupos juntam grafias (TELTONIKA e Teltonika), entao no banco continuam
 * sendo textos diferentes e a condicao precisa listar as variantes. Grupo que
 * nao existe vira condicao impossivel, e nao condicao ausente: sem isso um
 * filtro obsoleto devolveria a lista inteira, como se nada estivesse filtrado.
 */
async function condicaoSql(
  campo: 'fabricante' | 'protocolo',
  tenantId: number,
  chave: string
): Promise<Prisma.Sql> {
  // Os grupos se formam SEMPRE no escopo inteiro, nunca no recorte ja
  // filtrado: formados no recorte, o proprio filtro mudaria a definicao do
  // grupo que ele esta aplicando.
  const grupos = await gruposPor(campo, escopoSql(tenantId))
  const grupo = grupos.find((g) => g.chave === chave)
  if (!grupo) return sql`1 = 0`

  const coluna = COLUNA[campo]
  const alternativas: Prisma.Sql[] = []
  if (grupo.variantes.length) alternativas.push(sql`${coluna} IN (${join(grupo.variantes, ', ')})`)
  if (grupo.temNulo) alternativas.push(sql`${coluna} IS NULL`)
  return alternativas.length ? sql`(${join(alternativas, ' OR ')})` : sql`1 = 0`
}

/** `tipo` e enum: a chave e o proprio valor do banco, como nos cartoes. */
function condicaoDeTipo(chave: string): Prisma.Sql {
  return chave === GRUPO_VAZIO
    ? sql`(dm.tipo IS NULL OR dm.tipo = '')`
    : sql`dm.tipo = ${chave}`
}

async function montarWhere(
  tenantId: number,
  q: Filtros,
  ignorar?: CampoFacetado
): Promise<Prisma.Sql> {
  const where: Prisma.Sql[] = [escopoSql(tenantId)]

  if (q.search) where.push(condicaoDeBusca(q.search))

  const status = q.status && ALLOWED_STATUS.has(q.status) ? q.status : null
  const tech = q.tech && ALLOWED_TECH.has(q.tech) ? q.tech : null
  if (status) where.push(sql`dm.status = ${status}`)
  if (tech && TECH_FILTER_SQL[tech]) where.push(sql`(${TECH_FILTER_SQL[tech]})`)

  // `tipo` aceita tanto o enum conhecido quanto o grupo dos sem tipo, que e o
  // caso da maioria do catalogo importado.
  if (q.tipo && ignorar !== 'tipo' && (ALLOWED_TIPOS.has(q.tipo) || q.tipo === GRUPO_VAZIO)) {
    where.push(condicaoDeTipo(q.tipo))
  }

  for (const campo of TEXTO_LIVRE) {
    const chave = q[campo]
    if (!chave || campo === ignorar) continue
    where.push(await condicaoSql(campo, tenantId, chave))
  }

  return join(where, ' AND ')
}

/**
 * As opcoes dos tres seletores, ja contadas dentro do recorte atual.
 *
 * Cada lista ignora o proprio filtro e respeita os demais: escolhido um
 * fabricante, a lista de fabricantes continua inteira (da para trocar sem
 * limpar) e a de protocolos mostra so os daquele fabricante.
 */
export async function facets(tenantId: number, q: Filtros) {
  const [fabricantes, protocolos, tipos] = await Promise.all(
    (['fabricante', 'protocolo', 'tipo'] as const).map(async (campo) =>
      gruposPor(campo, await montarWhere(tenantId, q, campo))
    )
  )
  return { fabricantes, protocolos, tipos }
}

export async function list(
  tenantId: number,
  q?: Filtros
): Promise<{
  items: unknown[]
  counts: Record<string, number>
  typeCounts: Record<string, number>
  techCounts: Record<string, number>
}> {
  const filtros = q ?? {}
  const whereSql = await montarWhere(tenantId, filtros)

  // Os cartoes contam o recorte do tenant INTEIRO (sem os filtros aplicados),
  // que e o que permite ver a distribuicao enquanto se filtra — mas dentro do
  // mesmo escopo da lista, tenant mais catalogo global.
  const contarPor = (coluna: Prisma.Sql) => prisma.$queryRaw<Array<{ valor: string | null; total: bigint | number }>>(sql`
    SELECT ${coluna} AS valor, COUNT(*) AS total
    FROM device_models dm
    WHERE ${escopoSql(tenantId)}
    GROUP BY ${coluna}
  `)

  const techCountsRaw = prisma.$queryRaw<Array<{ k: string; t: bigint | number }>>(sql`
    SELECT 'todos' AS k, COUNT(*) AS t
      FROM device_models dm
      WHERE ${escopoSql(tenantId)}
    UNION ALL
    SELECT '4g' AS k, COUNT(*) AS t
      FROM device_models dm
      WHERE ${escopoSql(tenantId)} AND UPPER(dm.modelo) LIKE '%4G%'
    UNION ALL
    SELECT '2g' AS k, COUNT(*) AS t
      FROM device_models dm
      WHERE ${escopoSql(tenantId)} AND UPPER(dm.modelo) LIKE '%2G%'
    UNION ALL
    SELECT 'satelital' AS k, COUNT(*) AS t
      FROM device_models dm
      WHERE ${escopoSql(tenantId)}
        AND (UPPER(dm.modelo) LIKE '%SAT%' OR UPPER(dm.nome) LIKE '%SATELITAL%')
    UNION ALL
    SELECT 'tag' AS k, COUNT(*) AS t
      FROM device_models dm
      WHERE ${escopoSql(tenantId)}
        AND (UPPER(dm.nome) LIKE 'TAG%' OR UPPER(dm.modelo) LIKE '%BLE%')
  `)

  const [items, statusRows, tipoRows, techRows] = await Promise.all([
    prisma.$queryRaw<unknown[]>(sql`
      SELECT dm.*,
             (SELECT COUNT(*) FROM devices d WHERE d.device_model_id = dm.id AND d.tenant_id = ${BigInt(tenantId)}) AS devices_count
      FROM device_models dm
      WHERE ${whereSql}
      ORDER BY dm.nome ASC
    `),
    contarPor(sql`dm.status`),
    contarPor(sql`dm.tipo`),
    techCountsRaw,
  ])

  // `todos` soma o escopo inteiro, inclusive valor fora da lista de cartoes —
  // senao o cartao "Todos" mostraria menos do que a tabela lista.
  const contarEm = (chaves: string[], linhas: Array<{ valor: string | null; total: bigint | number }>) => {
    const saida: Record<string, number> = { todos: 0 }
    for (const k of chaves) saida[k] = 0
    let todos = 0
    for (const r of linhas) {
      const qtd = Number(r.total)
      todos += qtd
      const k = String(r.valor ?? '')
      if (k in saida) saida[k] = qtd
    }
    saida.todos = todos
    return saida
  }

  const counts = contarEm(['ativo', 'inativo'], statusRows)
  const typeCounts = contarEm(['veiculo', 'pessoal', 'carga'], tipoRows)

  const techCounts: Record<string, number> = { todos: 0, '4g': 0, '2g': 0, satelital: 0, tag: 0 }
  for (const r of techRows) techCounts[r.k] = Number(r.t)

  return { items, counts, typeCounts, techCounts }
}

// -------------------- SINCRONIZACAO COM A PLATAFORMA --------------------

export interface ResultadoDaSincronizacao extends Omit<LeituraDoCatalogo, 'modelos'> {
  /** Modelos distintos que a plataforma conhece. */
  modelos_na_plataforma: number
  criados: number
  atualizados: number
  /** Ja existiam identicos — no tenant ou no catalogo global. */
  inalterados: number
  /** O que foi criado ou completado, para a tela mostrar o que mudou. */
  detalhes: Array<{ nome: string; fabricante: string | null; total: number; acao: 'criado' | 'atualizado' | 'inalterado' }>
}

/**
 * Traz para o cadastro os modelos que a plataforma conhece.
 *
 * Regras que existem para nao estragar o que ja esta certo:
 *
 * 1. Nunca escreve por cima do que alguem preencheu. Vida util, alimentacao,
 *    caracteristicas e tipo sao conhecimento do operador — a plataforma nao
 *    sabe deles, e uma sincronizacao que os apagasse seria uma sincronizacao
 *    que ninguem roda duas vezes. So campo VAZIO e completado.
 * 2. Nao duplica o que o catalogo global ja cobre. O seed traz Coban TK-103,
 *    Teltonika FMB120 e outros com `tenant_id IS NULL`; criar a copia do
 *    tenant deixaria a lista com o mesmo modelo duas vezes.
 * 3. Nao toca em linha global. Ela e compartilhada entre todos os tenants, e
 *    o que um corrige apareceria para os outros sem que eles pedissem.
 */
export async function sincronizarDaPlataforma(tenantId: number): Promise<ResultadoDaSincronizacao> {
  const tenant = await prisma.tenants.findUnique({ where: { id: BigInt(tenantId) } })
  if (!tenant) throw errors.notFound('Tenant não encontrado.')
  if (tenant.modo_operacao !== 'api') {
    throw errors.unprocessable(
      'Esta empresa opera em modo manual. Configure a integração com a plataforma para sincronizar os modelos.'
    )
  }

  const traccar = await TraccarClientFactory.forTenant(tenantId)
  if (!traccar) {
    throw errors.unprocessable('Cliente da plataforma não configurado para esta empresa.')
  }

  const resposta = await traccar.getAllDevices()
  if (!resposta.success || !Array.isArray(resposta.data)) {
    throw errors.unprocessable(`Falha ao consultar a plataforma: HTTP ${resposta.http_code ?? '?'}`)
  }

  return sincronizarModelos(resposta.data as Array<Record<string, unknown>>, tenantId)
}

/**
 * O mesmo trabalho, a partir de uma leva de dispositivos JA LIDA.
 *
 * A sincronizacao completa le `/api/devices` uma vez e passa a lista adiante;
 * sem esta porta, o catalogo so entraria por quem clicasse no botao da tela —
 * que foi exatamente o que aconteceu: o codigo estava publicado havia horas e
 * os modelos da empresa continuavam faltando porque ninguem tinha clicado.
 */
export async function sincronizarModelos(
  brutos: Array<Record<string, unknown>>,
  tenantId: number
): Promise<ResultadoDaSincronizacao> {
  const leitura = catalogoDosDispositivos(brutos)

  // Uma consulta so: o catalogo tem dezenas de linhas, e uma busca por modelo
  // seriam dezenas de idas ao banco para responder a mesma pergunta.
  const existentes = await prisma.device_models.findMany({ where: escopo(tenantId) })
  const porChave = new Map<string, (typeof existentes)[number]>()
  for (const e of existentes) {
    // `nome` e o rotulo; `modelo` e a variante. O catalogo do seed preencheu
    // so `modelo`, entao os dois precisam casar para nao duplicar o TK-103.
    for (const candidato of [e.nome, e.modelo]) {
      if (!candidato) continue
      const chave = chaveDoModeloLocal(e.fabricante, candidato)
      if (!porChave.has(chave)) porChave.set(chave, e)
    }
  }

  const agora = new Date()
  const detalhes: ResultadoDaSincronizacao['detalhes'] = []
  let criados = 0
  let atualizados = 0
  let inalterados = 0

  for (const m of leitura.modelos) {
    const jaTem = porChave.get(m.chave)

    if (!jaTem) {
      await prisma.device_models.create({
        data: {
          tenant_id: BigInt(tenantId),
          nome: m.nome,
          fabricante: m.fabricante,
          modelo: m.nome,
          protocolo: m.protocolo,
          status: 'ativo',
          created_at: agora,
          updated_at: agora,
        },
      })
      criados++
      detalhes.push({ nome: m.nome, fabricante: m.fabricante, total: m.total, acao: 'criado' })
      continue
    }

    // Linha global: o catalogo ja cobre este modelo e nao e nossa para editar.
    if (jaTem.tenant_id === null) {
      inalterados++
      detalhes.push({ nome: m.nome, fabricante: m.fabricante, total: m.total, acao: 'inalterado' })
      continue
    }

    const completar: Record<string, unknown> = {}
    if (!jaTem.nome) completar.nome = m.nome
    if (!jaTem.fabricante && m.fabricante) completar.fabricante = m.fabricante
    if (!jaTem.modelo) completar.modelo = m.nome
    if (!jaTem.protocolo && m.protocolo) completar.protocolo = m.protocolo

    if (Object.keys(completar).length === 0) {
      inalterados++
      detalhes.push({ nome: m.nome, fabricante: m.fabricante, total: m.total, acao: 'inalterado' })
      continue
    }

    await prisma.device_models.update({
      where: { id: jaTem.id },
      data: { ...completar, updated_at: agora },
    })
    atualizados++
    detalhes.push({ nome: m.nome, fabricante: m.fabricante, total: m.total, acao: 'atualizado' })
  }

  return {
    total: leitura.total,
    sem_modelo: leitura.sem_modelo,
    modelos_na_plataforma: leitura.modelos.length,
    criados,
    atualizados,
    inalterados,
    detalhes,
  }
}

/**
 * Modelo visivel para esta empresa: o dela, ou uma linha do catalogo global
 * (`tenant_id IS NULL`), que todas leem.
 *
 * O `tenantId` NAO e opcional de proposito. Este findOrFail buscava so por
 * `id`, e como ele e a unica porta de `show`, `update` e `remove`, qualquer
 * admin conseguia ler, editar e APAGAR o modelo de outra empresa mandando o
 * id na URL. Deixar o parametro opcional traria o mesmo buraco de volta na
 * primeira chamada que esquecesse de passar.
 */
export async function findOrFail(id: number, tenantId: number) {
  const m = await prisma.device_models.findFirst({
    where: { id: BigInt(id), ...escopo(tenantId) },
  })
  if (!m) throw errors.notFound('Modelo não encontrado.')
  return m
}

/**
 * Modelo que esta empresa pode ALTERAR: apenas o proprio.
 *
 * O catalogo global e leitura para todo mundo — e o mesmo criterio que a
 * sincronizacao ja aplicava ("linha global: nao e nossa para editar",
 * device-models.service.ts em sincronizarModelos). Sem esta separacao, um
 * tenant editaria o GT06N que os outros usam.
 *
 * Vale so para EDICAO. Excluir um modelo global e permitido e quer dizer outra
 * coisa — "tirar da minha lista" —, sem tocar no que as outras empresas veem.
 * Ver `remove`.
 */
async function proprioOuFalha(id: number, tenantId: number) {
  const m = await findOrFail(id, tenantId)
  if (m.tenant_id === null) {
    throw errors.forbidden('Modelo do catálogo padrão: não pode ser editado, porque a mesma linha serve a todas as empresas. Da para excluir — ele sai so da sua lista.')
  }
  return m
}

export interface CreateInput {
  nome: string
  fabricante?: string | null
  modelo?: string | null
  tipo?: string | null
  protocolo?: string | null
  com_bateria?: number | string | boolean | null
  vida_util_anos?: number | string | null
  alimentacao?: string | null
  caracteristicas?: string | null
  portas?: string | null
  observacao?: string | null
  status?: string | null
}

function toTinyInt(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'boolean') return v ? 1 : 0
  const n = Number(v)
  return Number.isFinite(n) ? (n ? 1 : 0) : null
}

function toIntOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n) : null
}

export async function create(input: CreateInput, tenantId: number) {
  return prisma.device_models.create({
    data: {
      tenant_id: BigInt(tenantId),
      nome: input.nome,
      fabricante: input.fabricante ?? null,
      modelo: input.modelo ?? null,
      tipo: input.tipo ?? null,
      protocolo: input.protocolo ?? null,
      com_bateria: toTinyInt(input.com_bateria) ?? 1,
      vida_util_anos: toIntOrNull(input.vida_util_anos),
      alimentacao: input.alimentacao ?? null,
      caracteristicas: input.caracteristicas ?? null,
      portas: input.portas ?? null,
      observacao: input.observacao ?? null,
      status: input.status ?? 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
}

export async function update(id: number, input: Partial<CreateInput>, tenantId: number) {
  await proprioOuFalha(id, tenantId)
  const data: Record<string, unknown> = { updated_at: new Date() }
  for (const f of ['nome', 'fabricante', 'modelo', 'tipo', 'protocolo', 'alimentacao', 'caracteristicas', 'portas', 'observacao', 'status'] as const) {
    if (f in input) data[f] = input[f]
  }
  if ('com_bateria' in input) data.com_bateria = toTinyInt(input.com_bateria)
  if ('vida_util_anos' in input) data.vida_util_anos = toIntOrNull(input.vida_util_anos)
  return prisma.device_models.update({ where: { id: BigInt(id) }, data })
}

/**
 * Exclui um modelo — e o que "excluir" significa depende de quem e o dono.
 *
 * ─── Modelo proprio da empresa ────────────────────────────────────────
 * Apagado de verdade. E dela, ninguem mais enxerga.
 *
 * ─── Modelo do catalogo padrao (`tenant_id IS NULL`) ──────────────────
 * Some da lista DESTA empresa e continua para as outras.
 *
 * Antes a tela simplesmente recusava: "nao pode ser alterado nem removido". A
 * recusa protegia algo real — a linha global e a MESMA para todas as empresas,
 * e um DELETE ali tiraria o modelo de quem nem soube que alguem clicou. Mas o
 * efeito para quem usa era nao conseguir limpar a propria tela: uma duzia de
 * modelos que ele nao usa, permanentes.
 *
 * As duas coisas nao estavam em conflito de verdade — era a exclusao que
 * estava definida errado. "Excluir" aqui quer dizer "tirar da minha lista", e
 * e exatamente isso que passa a acontecer.
 *
 * Devolve o que foi feito para a tela poder dizer a verdade: sumir da lista e
 * apagar do banco merecem mensagens diferentes.
 */
export async function remove(id: number, tenantId: number, usuarioId?: number): Promise<{ ocultado: boolean }> {
  const modelo = await findOrFail(id, tenantId)

  // O vinculo vale nos dois caminhos: modelo que algum rastreador usa nao pode
  // sumir da tela, senao o rastreador passa a apontar para um modelo invisivel.
  const emUso = await prisma.devices.count({
    where: { device_model_id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (emUso > 0) {
    throw errors.unprocessable('Modelo em uso por dispositivos. Remova os vinculos primeiro.')
  }

  if (modelo.tenant_id === null) {
    // `upsert` e nao `create`: excluir duas vezes (dois cliques, duas abas) e
    // inofensivo em vez de estourar no indice unico.
    await prisma.device_models_ocultos.upsert({
      where: { tenant_id_device_model_id: { tenant_id: BigInt(tenantId), device_model_id: BigInt(id) } },
      create: {
        tenant_id: BigInt(tenantId),
        device_model_id: BigInt(id),
        usuario_id: usuarioId ? BigInt(usuarioId) : null,
        created_at: new Date(),
      },
      update: {},
    })
    return { ocultado: true }
  }

  await prisma.device_models.delete({ where: { id: BigInt(id) } })
  // Some junto quem escondia este id: o id volta a ficar livre para o
  // autoincremento, e uma linha velha esconderia um modelo novo sem motivo.
  await prisma.device_models_ocultos.deleteMany({ where: { device_model_id: BigInt(id) } })
  return { ocultado: false }
}
