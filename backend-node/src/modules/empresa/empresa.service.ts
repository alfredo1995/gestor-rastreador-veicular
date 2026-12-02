/**
 * Cadastro da Empresa — leitura e gravacao dos parametros.
 *
 * O que este arquivo NAO faz: decidir quais campos existem, de que tipo sao ou
 * quem pode edita-los. Isso esta todo em empresa.catalogo.ts, e aqui so se le
 * de la. Acrescentar parametro nao deve exigir tocar neste arquivo — se um dia
 * exigir, a abstracao vazou e vale consertar em vez de contornar.
 *
 * Os valores moram em tres lugares (ver o comentario do catalogo sobre por
 * que), e a unica coisa que o chamador precisa saber e a chave:
 *
 *   tenants           colunas do cadastro proprio da empresa
 *   tenant_settings   colunas ja consumidas por outros modulos em producao
 *   tenant_parametros JSON por grupo, para o que nao tem coluna
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { maybeEncrypt, maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { errors } from '../../core/response.js'
import {
  CATALOGO, CAMPOS, CAMPO_POR_CHAVE, PADROES, EXIGENCIAS, NOME_DO_MODULO,
  camposDoDestino, aplicarCaixaDoCampo, caixaDoCampo,
  type CampoResolvido, type ModuloDoSistema, type TipoCampo,
} from './empresa.catalogo.js'

// ────────────────────────────────────────────────────────────
// Conversao entre o valor da tela e o valor da coluna
// ────────────────────────────────────────────────────────────

/**
 * Booleano em coluna SQL e 0/1 aqui — `api_verify_tls`, `bot_whatsapp_ativo` e
 * `newsletter_ativo` sao SmallInt, herdados do PHP. Dentro de
 * `tenant_parametros` (JSON) o booleano e booleano de verdade.
 */
function booleanoViraInteiro(campo: CampoResolvido): boolean {
  return campo.tipo === 'booleano' && campo.destino !== 'parametros'
}

/**
 * Conversao por tipo, do banco para a tela.
 *
 * Tabela em vez de cadeia de `if`: tipo novo no catalogo passa a exigir uma
 * entrada aqui, e o TypeScript acusa. Numa cadeia de `if`, o tipo novo cairia
 * silenciosamente no ultimo `return valor`.
 */
const LEITURA_POR_TIPO: Partial<Record<TipoCampo, (v: unknown) => unknown>> = {
  decimal: (v) => Number(v),
  inteiro: (v) => Number(v),
  data: (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
}

/** Valor vindo do banco -> valor que a tela entende. */
function paraLeitura(campo: CampoResolvido, valor: unknown): unknown {
  if (valor === null || valor === undefined) return null
  if (campo.tipo === 'booleano') {
    return booleanoViraInteiro(campo) ? Number(valor) === 1 : Boolean(valor)
  }
  const converter = LEITURA_POR_TIPO[campo.tipo]
  if (converter) return converter(valor)
  return typeof valor === 'bigint' ? Number(valor) : valor
}

const ESCRITA_POR_TIPO: Partial<Record<TipoCampo, (v: unknown) => unknown>> = {
  inteiro: (v) => Math.trunc(Number(v)),
  decimal: (v) => Number(v),
  data: (v) => new Date(String(v)),
  segredo: (v) => maybeEncrypt(String(v), env.APP_KEY),
}

/** Valor vindo da tela -> valor que a coluna aceita. */
function paraEscrita(campo: CampoResolvido, valor: unknown): unknown {
  // Texto em branco e "apaguei este campo", e vira NULL. Segredo em branco NAO
  // passa por aqui: e barrado antes, em `separarPorDestino`. Coluna NOT NULL
  // tambem nao: e recusada com 422 antes disto.
  if (valor === null || valor === '') return null

  if (campo.tipo === 'booleano') {
    const ligado = valor === true || valor === 1 || valor === '1'
    return booleanoViraInteiro(campo) ? (ligado ? 1 : 0) : ligado
  }
  // Caixa alta ANTES da conversao de tipo, e no servidor: a tela ja digita
  // assim, mas o mesmo valor entra por importacao e pela API, e padronizacao
  // que so existe no navegador nao padroniza nada. Ver `aplicarCaixaDoCampo`.
  if (typeof valor === 'string') valor = aplicarCaixaDoCampo(campo, valor)

  const converter = ESCRITA_POR_TIPO[campo.tipo]
  return converter ? converter(valor) : valor
}

/**
 * Campos que voltam decifrados porque o operador precisa conferi-los na tela.
 * Segredo (`tipo: 'segredo'`) nunca volta — ver `montarCadastro`.
 */
const IDENTIFICADORES_CIFRADOS = new Set(['api_email', 'integ_smtp_usuario'])

// ────────────────────────────────────────────────────────────
// Leitura
// ────────────────────────────────────────────────────────────

export interface CadastroDaEmpresa {
  tenant_id: number
  /** chave -> valor efetivo (o que a empresa gravou, ou o padrao do catalogo). */
  valores: Record<string, unknown>
  /** chave -> true quando ha segredo gravado. O valor em si nunca vem. */
  segredos_definidos: Record<string, boolean>
  /** Padrao do catalogo em uso porque a empresa nao preencheu. */
  usando_padrao: string[]
  prontidao: ProntidaoDoModulo[]
  meta: {
    empresa_nome: string
    plano_nome: string | null
    plataforma: string | null
    max_veiculos: number | null
    ultima_sync: string | null
    atualizado_em: string | null
  }
}

export interface ProntidaoDoModulo {
  modulo: ModuloDoSistema
  nome: string
  pronto: boolean
  faltando: Array<{ chave: string; rotulo: string; grupo: string }>
}

async function lerParametros(tenantId: bigint): Promise<Record<string, unknown>> {
  const linhas = await prisma.tenant_parametros.findMany({ where: { tenant_id: tenantId } })
  const saida: Record<string, unknown> = {}
  for (const linha of linhas) {
    const valores = linha.valores as Record<string, unknown> | null
    if (!valores || typeof valores !== 'object') continue
    for (const [chave, valor] of Object.entries(valores)) {
      // Chave que saiu do catalogo (parametro removido numa versao antiga)
      // continua no JSON e e ignorada na leitura. Nao apagamos: se o parametro
      // voltar, o valor volta com ele.
      if (CAMPO_POR_CHAVE.has(chave)) saida[chave] = valor
    }
  }
  return saida
}

export async function obter(tenantId: number): Promise<CadastroDaEmpresa> {
  const id = BigInt(tenantId)

  const tenant = await prisma.tenants.findUnique({
    where: { id },
    include: {
      platform_plan: { select: { nome: true, plataforma: true, max_veiculos: true } },
    },
  })
  if (!tenant) throw errors.notFound('Empresa não encontrada.')

  const settings = await prisma.tenant_settings.findFirst({ where: { tenant_id: id } })
  const parametros = await lerParametros(id)

  // As tres origens sao lidas separadas de proposito. Junta-las num objeto so
  // seria mais curto, mas dependeria de nao haver chave repetida entre elas —
  // e `tenant_settings` TEM colunas com nome igual ao de `tenants`
  // (`empresa_nome`), justamente as que este modulo veio aposentar.

  const { valores, segredosDefinidos, usandoPadrao } = resolverValores(tenant, settings, parametros)

  return {
    tenant_id: tenantId,
    valores,
    segredos_definidos: segredosDefinidos,
    usando_padrao: usandoPadrao,
    prontidao: avaliarProntidao(valores, segredosDefinidos),
    meta: {
      empresa_nome: tenant.empresa_nome,
      plano_nome: tenant.platform_plan?.nome ?? null,
      plataforma: tenant.platform_plan?.plataforma ?? null,
      max_veiculos: tenant.platform_plan?.max_veiculos ?? null,
      ultima_sync: tenant.ultima_sync ? tenant.ultima_sync.toISOString() : null,
      atualizado_em: tenant.updated_at ? tenant.updated_at.toISOString() : null,
    },
  }
}

/**
 * Identificador (email/usuario da plataforma) volta decifrado, porque e o que
 * o operador confere na tela.
 *
 * Antes disto a leitura devolvia o campo como esta no banco, com o prefixo
 * `ENC:` e o texto cifrado. O campo Email aparecia preenchido com
 * "ENC:mSlwgAEplSRY...", e o botao de testar conexao mandava esse texto para a
 * plataforma — que recusava. A tela acusava a conta, quando o problema era a
 * credencial nunca ter sido decifrada.
 */
function decifrarSeForIdentificador(campo: CampoResolvido, valor: unknown): unknown {
  if (typeof valor !== 'string' || !valor) return valor
  if (!IDENTIFICADORES_CIFRADOS.has(campo.chave)) return valor
  return maybeDecrypt(valor, env.APP_KEY)
}

interface ValoresResolvidos {
  valores: Record<string, unknown>
  segredosDefinidos: Record<string, boolean>
  usandoPadrao: string[]
}

/**
 * Aplica, campo a campo, as tres regras de leitura do cadastro:
 *
 *   segredo          nunca volta; volta so o "existe ou nao existe"
 *   identificador    volta decifrado, porque e o que se confere na tela
 *   vazio com padrao volta com o padrao, e a chave entra em `usandoPadrao`
 */
function resolverValores(
  tenant: Record<string, unknown> | null,
  settings: Record<string, unknown> | null,
  parametros: Record<string, unknown>
): ValoresResolvidos {
  const valores: Record<string, unknown> = {}
  const segredosDefinidos: Record<string, boolean> = {}
  const usandoPadrao: string[] = []

  for (const campo of CAMPOS) {
    const original = obterDoDestino(campo, tenant, settings, parametros)

    if (campo.tipo === 'segredo') {
      segredosDefinidos[campo.chave] = typeof original === 'string' && original.length > 0
      valores[campo.chave] = ''
      continue
    }

    const valor = decifrarSeForIdentificador(campo, paraLeitura(campo, original))

    // Vazio conta como nao preenchido: a coluna herdada do PHP grava '' onde
    // deveria gravar NULL, e sem isto o padrao do catalogo nunca entraria.
    const vazio = valor === null || valor === ''
    if (vazio && campo.padrao !== undefined) {
      valores[campo.chave] = campo.padrao
      usandoPadrao.push(campo.chave)
    } else {
      valores[campo.chave] = vazio ? null : valor
    }
  }

  return { valores, segredosDefinidos, usandoPadrao }
}

function obterDoDestino(
  campo: CampoResolvido,
  tenant: Record<string, unknown> | null,
  settings: Record<string, unknown> | null,
  parametros: Record<string, unknown>
): unknown {
  if (campo.destino === 'tenants') return tenant ? tenant[campo.chave] : null
  if (campo.destino === 'tenant_settings') return settings ? settings[campo.chave] : null
  return parametros[campo.chave]
}

/**
 * O que impede cada modulo de funcionar.
 *
 * Existe porque a pergunta que chega e "por que a nota nao sai?" — e a
 * resposta ate hoje exigia abrir log. Em 21/08/2026 a empresa que fatura de
 * verdade estava sem inscricao municipal, sem regua e sem modelo de contrato,
 * e nenhuma tela dizia isso.
 *
 * Campo com `padrao` no catalogo nunca falta: ele tem valor mesmo em branco.
 * Por isso `exigidoPor` so vale a pena em campo que o sistema NAO consegue
 * inventar — CNPJ, inscricao municipal, chave PIX.
 */
function avaliarProntidao(
  valores: Record<string, unknown>,
  segredosDefinidos: Record<string, boolean>
): ProntidaoDoModulo[] {
  const saida: ProntidaoDoModulo[] = []
  for (const [modulo, chaves] of Object.entries(EXIGENCIAS) as Array<[ModuloDoSistema, string[]]>) {
    const faltando: ProntidaoDoModulo['faltando'] = []
    for (const chave of chaves) {
      const campo = CAMPO_POR_CHAVE.get(chave)
      if (!campo) continue
      const preenchido = campo.tipo === 'segredo'
        ? segredosDefinidos[chave] === true
        : valores[chave] !== null && valores[chave] !== undefined && valores[chave] !== ''
      if (!preenchido) faltando.push({ chave, rotulo: campo.rotulo, grupo: campo.grupo })
    }
    saida.push({ modulo, nome: NOME_DO_MODULO[modulo], pronto: faltando.length === 0, faltando })
  }
  return saida
}

// ────────────────────────────────────────────────────────────
// Gravacao
// ────────────────────────────────────────────────────────────

export interface ResultadoDaGravacao {
  gravados: string[]
  /** Chaves recusadas por exigirem super_admin. */
  recusados: string[]
  /** Chaves que nao existem no catalogo. */
  desconhecidos: string[]
}

interface Separado {
  tenants: Record<string, unknown>
  tenant_settings: Record<string, unknown>
  parametros: Map<string, Record<string, unknown>>
  resultado: ResultadoDaGravacao
}

function separarPorDestino(entrada: Record<string, unknown>, ehSuperAdmin: boolean): Separado {
  const sep: Separado = {
    tenants: {},
    tenant_settings: {},
    parametros: new Map(),
    resultado: { gravados: [], recusados: [], desconhecidos: [] },
  }

  for (const [chave, valorCru] of Object.entries(entrada)) {
    const campo = CAMPO_POR_CHAVE.get(chave)
    if (!campo) {
      sep.resultado.desconhecidos.push(chave)
      continue
    }
    if (campo.restrito && !ehSuperAdmin) {
      sep.resultado.recusados.push(chave)
      continue
    }
    if (ignorar(campo, valorCru)) continue

    sep.resultado.gravados.push(chave)
    guardarNoDestino(sep, campo, paraEscrita(campo, valorCru))
  }
  return sep
}

/** Vazio, para os fins de gravacao — `undefined`, `null` ou string em branco. */
function estaEmBranco(valor: unknown): boolean {
  return valor === undefined || valor === null || valor === ''
}

/**
 * Este campo deve ser pulado?
 *
 * Segredo em branco significa "nao mexi neste campo", nunca "apague". A tela
 * nao recebe o segredo de volta (a leitura zera o valor), entao ela devolve
 * string vazia nele ao salvar qualquer outra coisa — sem esta guarda,
 * corrigir o telefone da empresa apagaria a senha da plataforma e a proxima
 * sincronizacao falharia sem explicacao. O defeito ja aconteceu; ver o mesmo
 * cuidado em tenants.service.ts.
 *
 * Coluna NOT NULL em branco NAO e pulada: e recusada, porque deixar passar
 * estouraria a constraint e chegaria ao operador como "erro interno" sem
 * dizer qual campo.
 */
function ignorar(campo: CampoResolvido, valorCru: unknown): boolean {
  if (!estaEmBranco(valorCru)) return false
  if (campo.tipo === 'segredo') return true
  if (campo.naoAceitaVazio) {
    throw errors.unprocessable(`${campo.rotulo} não pode ficar em branco.`, {
      [campo.chave]: [`${campo.rotulo} e obrigatório.`],
    })
  }
  return false
}

function guardarNoDestino(sep: Separado, campo: CampoResolvido, valor: unknown): void {
  if (campo.destino === 'tenants') {
    sep.tenants[campo.chave] = valor
    return
  }
  if (campo.destino === 'tenant_settings') {
    sep.tenant_settings[campo.chave] = valor
    return
  }
  const grupo = sep.parametros.get(campo.grupo) ?? {}
  grupo[campo.chave] = valor
  sep.parametros.set(campo.grupo, grupo)
}

/**
 * Cria a linha de tenant_settings se ainda nao houver.
 *
 * SQL bruto pelo mesmo motivo de settings.routes.ts: o schema Prisma declara
 * colunas que podem nao existir nesta instalacao, e `prisma.create()` falha
 * mesmo passando tres campos. Data como parametro, e nao `NOW()`, porque as
 * colunas sao sem fuso e o container roda em America/Sao_Paulo — `NOW()`
 * gravaria o relogio local enquanto o resto do sistema grava UTC.
 */
async function garantirSettings(tx: Prisma.TransactionClient, tenantId: bigint): Promise<void> {
  const existe = await tx.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM tenant_settings WHERE tenant_id = ${tenantId} LIMIT 1
  `
  if (existe.length) return
  const agora = new Date()
  await tx.$executeRaw`
    INSERT INTO tenant_settings (tenant_id, created_at, updated_at)
    VALUES (${tenantId}, ${agora}, ${agora})
  `
}

/**
 * `tenants.cnpj` e UNIQUE. Sem esta conferencia, gravar o CNPJ de outra
 * empresa estoura a constraint dentro da transacao e chega ao operador como
 * "erro interno do servidor" — sem dizer que o problema e o CNPJ, nem que ja
 * existe empresa com ele.
 */
async function conferirCnpjLivre(cnpj: unknown, id: bigint): Promise<void> {
  if (typeof cnpj !== 'string' || !cnpj) return
  const jaUsado = await prisma.tenants.findUnique({ where: { cnpj }, select: { id: true } })
  if (jaUsado && jaUsado.id !== id) {
    throw errors.unprocessable('Este CNPJ já pertence a outra empresa.', {
      cnpj: ['CNPJ já cadastrado em outra empresa.'],
    })
  }
}

/**
 * Grava os grupos de parametros MESCLANDO com o que ja estava la.
 *
 * Substituir seria mais simples e estaria errado: a tela envia so a aba
 * aberta, entao salvar o foro apagaria a vigencia do mesmo grupo, e o
 * contrato seguinte sairia com o padrao sem ninguem ter mexido nele.
 *
 * Le os grupos existentes numa consulta so, em vez de uma por grupo dentro do
 * laco: sao poucos grupos, mas cada ida ao banco aqui acontece com a transacao
 * aberta, segurando a conexao.
 */
async function gravarParametros(
  tx: Prisma.TransactionClient,
  id: bigint,
  porGrupo: Map<string, Record<string, unknown>>,
  agora: Date
): Promise<void> {
  const grupos = [...porGrupo.keys()]
  const existentes = await tx.tenant_parametros.findMany({
    where: { tenant_id: id, grupo: { in: grupos } },
  })
  const anteriores = new Map(
    existentes.map((linha) => [linha.grupo, (linha.valores as Record<string, unknown> | null) ?? {}])
  )

  await Promise.all(
    [...porGrupo].map(([grupo, valores]) => {
      const mesclado = { ...(anteriores.get(grupo) ?? {}), ...valores } as Prisma.InputJsonValue
      return tx.tenant_parametros.upsert({
        where: { tenant_id_grupo: { tenant_id: id, grupo } },
        create: { tenant_id: id, grupo, valores: mesclado, created_at: agora, updated_at: agora },
        update: { valores: mesclado, updated_at: agora },
      })
    })
  )
}

export async function gravar(
  tenantId: number,
  entrada: Record<string, unknown>,
  ehSuperAdmin: boolean
): Promise<ResultadoDaGravacao> {
  const id = BigInt(tenantId)
  const existe = await prisma.tenants.findUnique({ where: { id }, select: { id: true } })
  if (!existe) throw errors.notFound('Empresa não encontrada.')

  const sep = separarPorDestino(entrada, ehSuperAdmin)

  if (!sep.resultado.gravados.length) {
    if (sep.resultado.recusados.length) {
      throw errors.forbidden(
        `Estes campos so o administrador da plataforma altera: ${sep.resultado.recusados.join(', ')}.`
      )
    }
    throw errors.unprocessable('Nenhum campo para atualizar.')
  }

  // `platform_plan_id` e BigInt no banco e chega como numero da tela.
  if ('platform_plan_id' in sep.tenants) {
    const v = sep.tenants.platform_plan_id
    sep.tenants.platform_plan_id = v === null ? null : BigInt(Number(v))
  }

  await conferirCnpjLivre(sep.tenants.cnpj, id)

  const agora = new Date()

  // Transacao: o cadastro e UM fato repartido em tres tabelas. Gravar o CNPJ
  // em `tenants` e falhar em `tenant_parametros` deixaria a empresa com
  // metade da alteracao aplicada e nenhum aviso.
  await prisma.$transaction(async (tx) => {
    if (Object.keys(sep.tenants).length) {
      await tx.tenants.update({
        where: { id },
        data: { ...sep.tenants, updated_at: agora } as Prisma.tenantsUncheckedUpdateInput,
      })
    }

    if (Object.keys(sep.tenant_settings).length) {
      await garantirSettings(tx, id)
      await tx.tenant_settings.updateMany({
        where: { tenant_id: id },
        data: { ...sep.tenant_settings, updated_at: agora } as Prisma.tenant_settingsUncheckedUpdateInput,
      })
    }

    if (sep.parametros.size) {
      await gravarParametros(tx, id, sep.parametros, agora)
    }

    // `tenants.updated_at` marca a alteracao mesmo quando ela caiu so em
    // settings ou parametros — e o carimbo que a tela mostra.
    if (!Object.keys(sep.tenants).length) {
      await tx.tenants.update({ where: { id }, data: { updated_at: agora } })
    }
  })

  return sep.resultado
}

// ────────────────────────────────────────────────────────────
// Catalogo para a tela
// ────────────────────────────────────────────────────────────

/**
 * O catalogo como a tela precisa dele.
 *
 * A tela e renderizada a partir DESTA resposta, e nao de uma lista de campos
 * copiada no frontend — copiar seria recriar a segunda lista que este modulo
 * existe para eliminar.
 */
export function catalogoParaTela(ehSuperAdmin: boolean) {
  return {
    grupos: CATALOGO.map((g) => ({
      chave: g.chave,
      rotulo: g.rotulo,
      descricao: g.descricao,
      icone: g.icone,
      restrito: g.restrito ?? false,
      // Grupo restrito continua visivel para o admin do tenant, em modo de
      // leitura: esconder faria a credencial da plataforma parecer inexistente
      // para quem opera a empresa, e a pergunta viraria chamado.
      editavel: !(g.restrito ?? false) || ehSuperAdmin,
      campos: g.campos.map((c) => ({
        ...c,
        destino: c.destino ?? g.destino,
        restrito: c.restrito ?? g.restrito ?? false,
        editavel: !(c.restrito ?? g.restrito ?? false) || ehSuperAdmin,
        // Resolvida aqui tambem, e nao so em CAMPOS: esta resposta e montada a
        // partir de CATALOGO (o declarado), e o que falta nela a tela nao tem
        // de onde deduzir — deduzir "texto, entao maiusculo" quebraria dominio,
        // URL e fuso horario.
        caixa: caixaDoCampo(c),
      })),
    })),
    modulos: Object.entries(NOME_DO_MODULO).map(([chave, nome]) => ({ chave, nome })),
  }
}

/** Padroes do catalogo, para quem precisa deles fora de uma requisicao. */
export { PADROES, camposDoDestino }
