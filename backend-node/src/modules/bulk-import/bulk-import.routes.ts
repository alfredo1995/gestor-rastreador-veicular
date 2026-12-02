import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { ident, placeholders, placeholder, placeholderDeTempo, paraTimestamp } from '../../config/dialeto.js'
import { ehViolacaoDeUnicidade } from '../../config/database.js'
import { mensagemDeDuplicado } from '../../core/registro-duplicado.js'
import { motivoDeDocumentoInvalido } from '../../core/documento.js'
import { padronizarCaixa, caixaAlta } from '../../core/caixa-do-cadastro.js'
import { telefoneDoCadastro, motivoDeTelefoneInvalido } from '../../core/telefone.js'
import { ESTAGIO, ORIGEM, CAIXA_DO_LEAD } from '../leads/leads.routes.js'

/**
 * O que aparece na coluna de erro, ao lado do numero da linha da planilha.
 *
 * Duplicata merece tratamento proprio porque e o erro MAIS provavel aqui — a
 * planilha vem como o cliente digitou — e porque o texto cru do Prisma para os
 * indices de identidade e ilegivel: ele imprime a expressao do indice inteira,
 * quebrada em pedacos ("upper(regexp_replace(placa::text", "'[^A-Za-z0-9]'::text"...).
 * Quem esta conferindo cem linhas de importacao nao tem o que fazer com isso.
 *
 * Os demais erros continuam saindo como vieram: sao raros, variados, e o texto
 * original e a unica pista.
 */
function motivoDaLinha(err: unknown): string {
  if (ehViolacaoDeUnicidade(err)) return mensagemDeDuplicado(err)
  return err instanceof Error ? err.message : String(err)
}

export const bulkImportRouter = Router()
bulkImportRouter.use('/admin/bulk-import', requireAuth, requireProfile('super_admin'))

/**
 * POST /api/admin/bulk-import - Importa CSV/TSV ja parseado em rows.
 * Body: { tenant_id, entity: 'vehicles'|'clients'|'devices'|'chips'|'leads', rows, modo? }
 *
 * Verifica duplicatas por placa/cpf_cnpj/imei/iccid; em lead, por
 * documento, telefone/WhatsApp ou e-mail (ver `importLeads`).
 * Retorna { imported, updated, skipped, errors, errorDetails }.
 *
 * ─── Por que `chips` completa e os outros nao ─────────────────────────
 * Para veiculo, cliente e rastreador a planilha e de CADASTRO: traz o que
 * ainda nao existe, e achar um duplicado significa que a linha ja foi feita.
 * Pular e o certo.
 *
 * Com chip a situacao e outra. A sincronizacao com a plataforma ja trouxe os
 * chips — ela sabe o ICCID que esta dentro de cada rastreador — mas nao traz
 * o PACOTE DE DADOS, porque nenhum campo do Device carrega MB ou GB (docs/13,
 * 4.1.1). O resultado sao 376 chips cadastrados e sem pacote, e a unica fonte
 * do pacote e uma planilha da operadora. Uma importacao que pula ICCID
 * existente ignoraria essa planilha inteira — cada uma das 376 linhas cairia
 * em `skipped`, e o relatorio diria "concluida" sem ter mudado nada.
 */

const ENTITIES = ['vehicles', 'clients', 'devices', 'chips', 'leads'] as const
type Entity = (typeof ENTITIES)[number]

/**
 * O que fazer quando a linha ja existe:
 *
 *   completar   preenche so o que esta vazio no banco (default)
 *   substituir  grava o que a planilha traz, por cima do que houver
 *   ignorar     comportamento antigo: encontrou, pula
 *
 * `completar` e o default porque e o unico que nao pode destruir dado: uma
 * planilha com coluna trocada, ou com celulas vazias onde o banco tem valor,
 * nao apaga nada. Quem esta corrigindo cadastro errado pede `substituir` de
 * proposito.
 */
const MODOS = ['completar', 'substituir', 'ignorar'] as const
type Modo = (typeof MODOS)[number]

const importSchema = z.object({
  tenant_id: z.coerce.number().int().positive(),
  entity: z.enum(ENTITIES),
  rows: z.array(z.record(z.unknown())).min(1),
  modo: z.enum(MODOS).default('completar'),
})

const ALLOWED_FIELDS: Record<Entity, readonly string[]> = {
  vehicles: ['placa', 'marca', 'modelo', 'ano', 'ano_fabricacao', 'ano_modelo', 'cor', 'chassi', 'tipo_veiculo', 'combustivel', 'municipio', 'uf', 'renavam', 'status'],
  clients: ['nome', 'cpf_cnpj', 'email', 'telefone', 'endereco', 'cidade', 'estado', 'cep'],
  // `numero_serie` NAO existe em `devices` — a coluna equivalente e
  // `identificador`. Ate 17/09/2026 a planilha oferecia "Nº Série", o valor
  // passava pela lista de permitidos e o INSERT quebrava na coluna
  // inexistente: TODA linha preenchida ali virava erro. Ver `APELIDOS` abaixo.
  devices: ['imei', 'identificador', 'modelo', 'fabricante', 'status'],
  // `pacote_dados` e o motivo desta planilha existir. `linha`, `telefone`,
  // `fornecedor` e `valor` vem junto porque a planilha da operadora costuma
  // trazer tudo na mesma exportacao, e pedir para apagar coluna antes de
  // importar e como se perde linha.
  chips: ['iccid', 'numero', 'linha', 'telefone', 'operadora', 'apn', 'pacote_dados', 'fornecedor', 'valor', 'status'],
  // A planilha de CONTATOS — a lista que a empresa nova ja tem antes de
  // existir sistema (export do WhatsApp Business, do CRM antigo, a planilha
  // do vendedor). Ate aqui ela entrava lead por lead na tela do funil.
  //
  // `vendedor_email` nao e coluna de `client_leads`: e o e-mail do
  // responsavel, resolvido para `vendedor_id` DENTRO da empresa escolhida
  // (ver `responsavelPorEmail`). Importar o id cru da planilha poria o lead
  // no nome de um usuario de outra empresa — `client_leads.vendedor_id` nao
  // tem chave estrangeira, e nada recusaria.
  //
  // Fora de proposito: `indicador_id` (o parceiro que indicou, que congela
  // recompensa na conversao e exige cadastro proprio), `motivo_perda` e
  // `proxima_acao` — trabalho de funil, nao de cadastro.
  leads: [
    'nome', 'cpf_cnpj', 'telefone', 'whatsapp', 'email', 'email_secundario',
    'endereco', 'cidade', 'estado', 'cep',
    'veiculo_marca', 'veiculo_modelo', 'veiculo_ano', 'veiculo_placa', 'veiculo_quantidade',
    'veiculo_tipo', 'veiculo_cor',
    'plano', 'estagio', 'origem', 'valor_estimado', 'observacao', 'vendedor_email',
  ],
}

/**
 * O nome que a PLANILHA usa -> a coluna que existe no banco.
 *
 * A planilha e preenchida por quem opera, e o cabecalho dela vem do fornecedor
 * do equipamento. Renomear a coluna da tela resolveria pela metade: as
 * planilhas ja distribuidas continuariam chegando com o nome antigo, e cada
 * linha viraria erro em vez de importar.
 */
const APELIDOS: Record<string, Record<string, string>> = {
  devices: { numero_serie: 'identificador', serie: 'identificador' },
  // Nenhuma planilha de contatos vem com o nome das colunas deste banco. Os
  // apelidos sao o cabecalho que as listas REAIS trazem — "Celular", "Obs",
  // "Etapa", "Qtd Veiculos" — e sem eles a coluna cai fora da whitelist e o
  // dado desaparece sem erro nenhum, que e o pior desfecho de uma importacao.
  leads: {
    celular: 'whatsapp', whats: 'whatsapp', zap: 'whatsapp', telefone2: 'whatsapp',
    fone: 'telefone', telefone1: 'telefone',
    cpf: 'cpf_cnpj', cnpj: 'cpf_cnpj', documento: 'cpf_cnpj',
    uf: 'estado',
    marca: 'veiculo_marca', modelo: 'veiculo_modelo', ano: 'veiculo_ano', placa: 'veiculo_placa',
    tipo: 'veiculo_tipo', cor: 'veiculo_cor', tipo_de_veiculo: 'veiculo_tipo',
    quantidade: 'veiculo_quantidade', qtd: 'veiculo_quantidade',
    qtd_veiculos: 'veiculo_quantidade', veiculos: 'veiculo_quantidade',
    etapa: 'estagio', fase: 'estagio', funil: 'estagio',
    valor: 'valor_estimado', ticket: 'valor_estimado',
    obs: 'observacao', observacoes: 'observacao', anotacoes: 'observacao',
    vendedor: 'vendedor_email', responsavel: 'vendedor_email', consultor: 'vendedor_email',
  },
}

function filterFields(
  row: Record<string, unknown>,
  allowed: readonly string[],
  entity?: string
): Record<string, string> {
  const apelidos = entity ? APELIDOS[entity] ?? {} : {}
  const out: Record<string, string> = {}
  for (const [bruto, v] of Object.entries(row)) {
    const k = apelidos[bruto] ?? bruto
    if (allowed.includes(k) && v !== '' && v !== null && v !== undefined) {
      out[k] = String(v).trim()
    }
  }
  return out
}

interface ImportResult {
  imported: number
  /** Linhas que ja existiam e foram completadas ou substituidas. */
  updated: number
  skipped: number
  errors: number
  errorDetails: Array<{ line: number; message: string }>
  /**
   * POR QUE cada linha pulada foi pulada (so a importacao de leads preenche).
   *
   * O contador sozinho conta meia verdade: "3 pulados" numa planilha de 300
   * contatos nao diz QUAIS, e a pessoa fica com duas escolhas igualmente
   * ruins — conferir os 300 na mao ou confiar. Pular e a decisao mais comum
   * da importacao (e a mais silenciosa), entao ela precisa do mesmo numero de
   * linha que a recusa ja tem.
   */
  skippedDetails: Array<{ line: number; message: string }>
}

function resultadoVazio(): ImportResult {
  return { imported: 0, updated: 0, skipped: 0, errors: 0, errorDetails: [], skippedDetails: [] }
}

async function runInsert(table: string, data: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(data)
  // Whitelist de tabelas (vem de ENTITIES) + colunas vem de ALLOWED_FIELDS:
  // ambos validados antes; query fora desses padroes nao chega aqui.
  // `ident` e `placeholders` cuidam da diferenca de sintaxe entre MariaDB e
  // PostgreSQL — ver config/dialeto.ts.
  const sql = `INSERT INTO ${ident(table)} (${cols.map(ident).join(', ')}) VALUES (${placeholders(cols.length)})`
  await prisma.$executeRawUnsafe(sql, ...cols.map((c) => data[c] as never))
}

/** UPDATE por id, com as mesmas garantias de whitelist do runInsert. */
async function runUpdate(table: string, id: bigint, data: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(data)
  if (cols.length === 0) return
  const sets = cols.map((c, i) => `${ident(c)} = ${placeholder(i + 1)}`).join(', ')
  // `updated_at` vai como parametro em UTC, e nao com `NOW()`.
  //
  // As colunas de tempo sao SEM FUSO nos dois bancos, e o container roda em
  // America/Sao_Paulo: `NOW()` grava o relogio LOCAL, enquanto todo o resto do
  // sistema grava UTC. A linha importada ficaria com `updated_at` tres horas
  // deslocado das vizinhas — diferenca que so aparece quando alguem ordena por
  // data e a ordem sai errada.
  const posTempo = cols.length + 1
  const sql = `UPDATE ${ident(table)} SET ${sets}, ${ident('updated_at')} = ${placeholderDeTempo(posTempo)} WHERE ${ident('id')} = ${placeholder(posTempo + 1)}`
  await prisma.$executeRawUnsafe(sql, ...cols.map((c) => data[c] as never), paraTimestamp(new Date()) as never, id as never)
}

/**
 * O que gravar numa linha que ja existe, dado o modo.
 *
 * Em `completar`, "vazio" inclui a string em branco: a sincronizacao grava
 * `''` em campo que a plataforma nao informou, e tratar isso como preenchido
 * deixaria justamente os chips que precisam do pacote de fora.
 */
function camposParaAtualizar(
  existente: Record<string, unknown>,
  daPlanilha: Record<string, string>,
  modo: Modo
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [campo, valor] of Object.entries(daPlanilha)) {
    if (modo === 'substituir') { out[campo] = valor; continue }
    const atual = existente[campo]
    if (atual === null || atual === undefined || String(atual).trim() === '') out[campo] = valor
  }
  return out
}

async function importVehicles(tenantId: number, rows: Array<Record<string, unknown>>): Promise<ImportResult> {
  const result = resultadoVazio()
  for (let i = 0; i < rows.length; i++) {
    const line = i + 2
    try {
      const data: Record<string, string | number | bigint> = filterFields(rows[i] ?? {}, ALLOWED_FIELDS.vehicles)
      if (!data.placa) { result.skipped++; continue }
      data.placa = String(data.placa).toUpperCase().replace(/[^A-Z0-9]/g, '')

      for (const f of ['ano', 'ano_fabricacao', 'ano_modelo']) {
        if (data[f]) data[f] = String(data[f]).slice(0, 4)
      }
      if (!data.ano && data.ano_fabricacao) data.ano = data.ano_fabricacao
      if (!data.status) data.status = 'ativo'

      const dup = await prisma.vehicles.findFirst({
        where: { placa: String(data.placa), tenant_id: BigInt(tenantId) }, select: { id: true },
      })
      if (dup) { result.skipped++; continue }

      data.tenant_id = BigInt(tenantId)
      await runInsert('vehicles', data)
      result.imported++
    } catch (err) {
      result.errors++
      result.errorDetails.push({ line, message: motivoDaLinha(err) })
    }
  }
  return result
}

async function importClients(tenantId: number, rows: Array<Record<string, unknown>>): Promise<ImportResult> {
  const result = resultadoVazio()
  for (let i = 0; i < rows.length; i++) {
    const line = i + 2
    try {
      const data: Record<string, string | number | bigint> = filterFields(rows[i] ?? {}, ALLOWED_FIELDS.clients)
      if (!data.nome) { result.skipped++; continue }

      if (data.cpf_cnpj) {
        const cpf = String(data.cpf_cnpj).replace(/[^0-9]/g, '')
        data.cpf_cnpj = cpf
        // Documento errado entra calado e so e recusado meses depois, pelo
        // gateway, na hora de cobrar — quando nao ha retentativa que resolva.
        // Numa planilha isso e pior que no formulario: ninguem confere linha a
        // linha depois. Vira erro DA LINHA, com o numero dela, em vez de
        // derrubar o lote.
        const motivo = motivoDeDocumentoInvalido(cpf)
        if (motivo) {
          result.errors++
          result.errorDetails.push({ line, message: `CPF/CNPJ "${String(rows[i]?.cpf_cnpj ?? '')}": ${motivo}` })
          continue
        }
        const dup = await prisma.clients.findFirst({
          where: { cpf_cnpj: cpf, tenant_id: BigInt(tenantId) }, select: { id: true },
        })
        if (dup) { result.skipped++; continue }
      }

      data.tenant_id = BigInt(tenantId)
      data.status = 'ativo'
      await runInsert('clients', data)
      result.imported++
    } catch (err) {
      result.errors++
      result.errorDetails.push({ line, message: motivoDaLinha(err) })
    }
  }
  return result
}

async function importDevices(tenantId: number, rows: Array<Record<string, unknown>>): Promise<ImportResult> {
  const result = resultadoVazio()
  for (let i = 0; i < rows.length; i++) {
    const line = i + 2
    try {
      const data: Record<string, string | number | bigint> = filterFields(rows[i] ?? {}, ALLOWED_FIELDS.devices, 'devices')
      if (!data.imei) { result.skipped++; continue }
      // So digito, como a placa e o documento logo acima ja faziam — e como o
      // indice unico compara desde 27/08/2026. Sem isto, `860.111...` passaria
      // pela conferencia daqui e seria o BANCO a recusar, gastando uma linha de
      // erro para dizer o que esta busca ja sabia responder.
      data.imei = String(data.imei).replace(/[^0-9]/g, '')
      if (!data.imei) { result.skipped++; continue }

      const dup = await prisma.devices.findFirst({
        where: { imei: String(data.imei), tenant_id: BigInt(tenantId) }, select: { id: true },
      })
      if (dup) { result.skipped++; continue }

      if (!data.status) data.status = 'estoque'
      data.tenant_id = BigInt(tenantId)
      await runInsert('devices', data)
      result.imported++
    } catch (err) {
      result.errors++
      result.errorDetails.push({ line, message: motivoDaLinha(err) })
    }
  }
  return result
}

/**
 * Grava numa linha de chip que ja existia. Devolve se algo mudou.
 *
 * O ICCID sai do que se grava: ele e a chave da busca, entao regrava-lo seria
 * escrever o que ja esta la — e, em `substituir`, abriria caminho para uma
 * coluna trocada na planilha reescrever a identidade da linha.
 */
async function completarChip(
  existente: { id: bigint },
  daPlanilha: Record<string, string>,
  modo: Modo
): Promise<boolean> {
  if (modo === 'ignorar') return false
  const { iccid, ...resto } = daPlanilha
  void iccid
  const mudar = camposParaAtualizar(existente as unknown as Record<string, unknown>, resto, modo)
  if (Object.keys(mudar).length === 0) return false
  await runUpdate('chips', existente.id, mudar)
  return true
}

/**
 * Chips: o ICCID identifica a linha, e chip que ja existe e COMPLETADO.
 *
 * Ver a nota no topo do arquivo — e a unica entidade em que a planilha chega
 * depois do cadastro, para trazer o que a plataforma nao sabe informar.
 */
async function importChips(
  tenantId: number,
  rows: Array<Record<string, unknown>>,
  modo: Modo
): Promise<ImportResult> {
  const result = resultadoVazio()
  for (let i = 0; i < rows.length; i++) {
    const line = i + 2
    try {
      const data: Record<string, string> = filterFields(rows[i] ?? {}, ALLOWED_FIELDS.chips)
      if (!data.iccid && !data.numero) { result.skipped++; continue }

      const existente = data.iccid
        ? await prisma.chips.findFirst({ where: { iccid: String(data.iccid), tenant_id: BigInt(tenantId) } })
        : null

      if (existente) {
        const mudou = await completarChip(existente, data, modo)
        if (mudou) result.updated++
        else result.skipped++
        continue
      }

      if (!data.status) data.status = 'disponivel'
      await runInsert('chips', { ...data, tenant_id: BigInt(tenantId) })
      result.imported++
    } catch (err) {
      result.errors++
      result.errorDetails.push({ line, message: motivoDaLinha(err) })
    }
  }
  return result
}

// ============================================================
// Leads (planilha de contatos)
// ============================================================

/**
 * A caixa do funil, aplicada no SERVIDOR.
 *
 * A tela de importacao ja padroniza o que mostra na revisao, mas a regra nao
 * pode viver so la: o lead importado e COPIADO para `clients` na conversao
 * ("Converter em Cliente"), e cliente em caixa mista e a cidade contada duas
 * vezes no relatorio. `estagio` e `origem` ficam intocados de proposito — sao
 * codigos que o codigo compara, nao texto que alguem le.
 */
const CAIXA_DO_LEAD_IMPORTADO = {
  minusculas: [...CAIXA_DO_LEAD.minusculas, 'vendedor_email'],
  intocadas: CAIXA_DO_LEAD.intocadas,
}

/**
 * O teto de cada coluna de texto do lead.
 *
 * Existe para RECUSAR a linha, e nao para cortar: "SAO PAULO" na coluna de UF
 * (`varchar(2)`) cortado viraria "SA", um estado que nao existe, gravado em
 * silencio. Cem linhas assim so aparecem no relatorio por estado, semanas
 * depois. A linha recusada traz o numero dela e o tamanho medido.
 */
const LIMITES_DO_LEAD: Record<string, number> = {
  nome: 255, cpf_cnpj: 20, telefone: 20, whatsapp: 20,
  email: 255, email_secundario: 255, endereco: 255, cidade: 255,
  estado: 2, cep: 10, veiculo_marca: 100, veiculo_modelo: 255,
  veiculo_placa: 10, veiculo_tipo: 20, veiculo_cor: 30, plano: 255,
}

/** O rotulo que aparece na mensagem de erro da linha. */
const ROTULO_DO_LEAD: Record<string, string> = {
  nome: 'Nome', cpf_cnpj: 'CPF/CNPJ', telefone: 'Telefone', whatsapp: 'WhatsApp',
  email: 'E-mail', email_secundario: 'E-mail secundário', endereco: 'Endereço',
  cidade: 'Cidade', estado: 'UF', cep: 'CEP', veiculo_marca: 'Marca',
  veiculo_modelo: 'Modelo', veiculo_placa: 'Placa', plano: 'Plano',
  veiculo_tipo: 'Tipo do veículo', veiculo_cor: 'Cor do veículo',
}

/**
 * O que a planilha escreve -> o codigo do funil.
 *
 * Ninguem digita `negociacao` numa planilha: digita "Em negociação", "Fechado",
 * "Proposta enviada". O codigo nao e cosmetico — `estagio` fora da lista do
 * funil nao da erro (a coluna e `varchar`), e o lead simplesmente NAO APARECE
 * em nenhuma coluna do quadro, que soma por estagio conhecido. Importar 300
 * contatos, ver 300 no total e o quadro vazio e o defeito que isto evita.
 */
const SINONIMOS_DE_ESTAGIO: Record<string, string> = {
  contato: 'novo', primeiro_contato: 'novo', lead: 'novo', prospeccao: 'novo', frio: 'novo',
  qualificacao: 'qualificado', qualificando: 'qualificado', morno: 'qualificado',
  proposta_enviada: 'proposta', orcamento: 'proposta', orcamento_enviado: 'proposta',
  negociando: 'negociacao', em_negociacao: 'negociacao', quente: 'negociacao',
  fechado: 'ganho', convertido: 'ganho', cliente: 'ganho', vendido: 'ganho', venda: 'ganho',
  perdeu: 'perdido', descartado: 'perdido', sem_interesse: 'perdido', recusou: 'perdido',
}

/** Idem para a origem — "Facebook", "Google", "Indicado por amigo". */
const SINONIMOS_DE_ORIGEM: Record<string, string> = {
  facebook: 'facebook_ads', face: 'facebook_ads', meta: 'facebook_ads', meta_ads: 'facebook_ads',
  google: 'google_ads', adwords: 'google_ads', google_adwords: 'google_ads',
  insta: 'instagram', instagram_ads: 'instagram',
  indicado: 'indicacao', indicacao_de_cliente: 'indicacao', amigo: 'indicacao', parceiro: 'indicacao',
  ligacao: 'telefone', telefonema: 'telefone', fone: 'telefone',
  zap: 'whatsapp', wpp: 'whatsapp', whats: 'whatsapp',
  website: 'site', formulario: 'site', landing_page: 'site', internet: 'site',
  banner: 'outdoor', placa_de_rua: 'outdoor',
  outro: 'outros', outra: 'outros', diversos: 'outros',
}

/** "Em Negociação" -> `em_negociacao`: sem acento, minusculo, com underscore. */
function chaveDoCodigo(bruto: string): string {
  return caixaAlta(bruto).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

function codigoDoFunil(
  bruto: string,
  validos: readonly string[],
  sinonimos: Record<string, string>
): string | null {
  const chave = chaveDoCodigo(bruto)
  const alvo = sinonimos[chave] ?? chave
  return validos.includes(alvo) ? alvo : null
}

/**
 * Numero como a planilha brasileira escreve: "R$ 1.500,00", "1500", "1.500".
 *
 * `Number('1.500,00')` e `NaN`, e `Number('1.500')` e UM E MEIO — o segundo e
 * o perigoso, porque entra calado e o funil passa a somar mil vezes menos do
 * que a planilha dizia.
 */
function numeroDaPlanilha(bruto: string): number | null {
  const limpo = bruto.replace(/[^0-9,.-]/g, '')
  if (!limpo) return null
  const n = Number(limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo)
  return Number.isFinite(n) ? n : null
}

const soDigitos = (bruto: string): string => bruto.replace(/[^0-9]/g, '')

/**
 * O responsavel de cada lead, por e-mail -> o `users` DA EMPRESA escolhida.
 *
 * Uma consulta por planilha, e nao uma por linha: a lista de usuarios de uma
 * empresa cabe de sobra na memoria, e a planilha repete o mesmo vendedor em
 * centenas de linhas.
 */
async function responsavelPorEmail(tenantId: bigint): Promise<Map<string, bigint>> {
  const usuarios = await prisma.users.findMany({
    where: { tenant_id: tenantId },
    select: { id: true, email: true },
  })
  const mapa = new Map<string, bigint>()
  for (const u of usuarios) {
    if (u.email) mapa.set(u.email.trim().toLowerCase(), u.id)
  }
  return mapa
}

/**
 * Lead que ja existe e PULADO, nunca reescrito.
 *
 * Aqui a razao e mais forte que nas outras entidades: a planilha e uma foto do
 * dia em que foi exportada, e o lead que esta no banco esta sendo TRABALHADO.
 * Regravar por cima devolveria para "novo" um lead que ja estava em
 * negociacao, apagaria a anotacao da ultima conversa e tiraria o dono dele do
 * ranking — perda que nenhuma coluna do relatorio denuncia.
 *
 * As identidades vem em UMA consulta, e nao numa por linha, por dois motivos
 * que nao sao desempenho:
 *
 *  1. O telefone do funil e guardado como a pessoa DIGITOU — "(11) 99999-9999"
 *     em um lead, "11999999999" em outro, porque a tela nao aplica mascara.
 *     Comparar no banco exigiria normalizar coluna por linha em SQL (e
 *     `REGEXP_REPLACE` nao tem a mesma sintaxe nos dois bancos); aqui os
 *     digitos sao extraidos das duas pontas e a comparacao passa a achar o
 *     lead digitado a mao, nao so o importado antes.
 *  2. A planilha repete contato DENTRO DELA — a mesma pessoa em duas abas
 *     exportadas juntas. Registrando cada identidade aceita no conjunto, a
 *     segunda linha e pulada sem depender de reconsultar o que acabou de ser
 *     gravado.
 *
 * O preco e carregar quatro colunas de todos os leads da empresa na memoria.
 * E uma rota de super_admin, usada no onboarding, e a maior base real do
 * sistema tem centenas de linhas — nao milhoes.
 */
interface IdentidadesDeLead {
  docs: Set<string>
  fones: Set<string>
  emails: Set<string>
}

async function identidadesDeLead(tenantId: bigint): Promise<IdentidadesDeLead> {
  const existentes = await prisma.client_leads.findMany({
    where: { tenant_id: tenantId },
    select: { cpf_cnpj: true, telefone: true, whatsapp: true, email: true },
  })
  const ident: IdentidadesDeLead = { docs: new Set(), fones: new Set(), emails: new Set() }
  for (const l of existentes) {
    const doc = soDigitos(l.cpf_cnpj ?? '')
    if (doc) ident.docs.add(doc)
    for (const f of [l.telefone, l.whatsapp]) {
      // Pela MESMA regra de `normalizarLead`: sem tirar o 55, o lead ja
      // gravado como `5511991785801` nao casa com a linha nova
      // `11991785801`, e a segunda subida da mesma planilha entra duplicada.
      const fone = telefoneDoCadastro(f ?? '')
      if (fone) ident.fones.add(fone)
    }
    const email = (l.email ?? '').trim().toLowerCase()
    if (email) ident.emails.add(email)
  }
  return ident
}

/**
 * POR QUAL identidade esta linha ja esta no funil — ou nulo.
 *
 * Devolve o motivo, e nao um sim/nao, porque e isso que a pessoa precisa ler:
 * o caso que mais confunde e o contato que entra com OUTRO NOME e o mesmo
 * telefone. Sem dizer qual identidade bateu, "pulado" parece defeito.
 */
function motivoDeJaEstarNoFunil(
  ident: IdentidadesDeLead, data: Record<string, string>, fones: string[]
): string | null {
  if (data.cpf_cnpj && ident.docs.has(data.cpf_cnpj)) {
    return `O documento ${data.cpf_cnpj} ja esta no funil.`
  }
  const fone = fones.find((f) => ident.fones.has(f))
  if (fone) return `O telefone ${fone} ja esta no funil (pode estar com outro nome).`
  if (data.email && ident.emails.has(data.email)) {
    return `O e-mail ${data.email} ja esta no funil.`
  }
  return null
}

/** O lead aceito passa a contar como identidade conhecida — ver (2) acima. */
function registrarNoFunil(ident: IdentidadesDeLead, data: Record<string, string>, fones: string[]): void {
  if (data.cpf_cnpj) ident.docs.add(data.cpf_cnpj)
  for (const f of fones) ident.fones.add(f)
  if (data.email) ident.emails.add(data.email)
}

/** O primeiro motivo que impede a linha de entrar, ou nulo. */
function motivoDaLinhaDoLead(data: Record<string, string>): string | null {
  if (data.cpf_cnpj) {
    const motivo = motivoDeDocumentoInvalido(data.cpf_cnpj)
    if (motivo) return `CPF/CNPJ "${data.cpf_cnpj}": ${motivo}`
  }
  for (const [campo, teto] of Object.entries(LIMITES_DO_LEAD)) {
    const valor = data[campo]
    if (valor && valor.length > teto) {
      return `${ROTULO_DO_LEAD[campo] ?? campo}: ${valor.length} caracteres (máximo ${teto}) — "${valor.slice(0, 30)}"`
    }
  }
  return null
}

/**
 * A linha da planilha na forma em que o banco a aceita — e nada alem disso.
 *
 * Documento e telefone so com digitos, como no cadastro de cliente: e a forma
 * que a busca compara e a que cabe no `varchar(20)` — "+55 (11) 9 9999-9999"
 * tem 21 caracteres, e a linha inteira seria recusada pelo banco por causa de
 * um espaco.
 */
function normalizarLead(row: Record<string, unknown>): Record<string, string> {
  const data = padronizarCaixa(
    filterFields(row, ALLOWED_FIELDS.leads, 'leads'),
    CAIXA_DO_LEAD_IMPORTADO
  )
  if (data.cpf_cnpj) data.cpf_cnpj = soDigitos(data.cpf_cnpj)
  // O 55 do pais sai AQUI, na porta por onde ele entra: planilha exportada de
  // sistema antigo vem no formato internacional (`5511991785801`), e a tela
  // mascara pela regra brasileira — o 55 ocupa o lugar do DDD e o numero fica
  // impossivel de discar. Foram 1.018 leads de um cliente real assim, em
  // 08/10/2026. Ver `core/telefone.ts`.
  if (data.telefone) data.telefone = telefoneDoCadastro(data.telefone)
  if (data.whatsapp) data.whatsapp = telefoneDoCadastro(data.whatsapp)
  // "2020/2021" na coluna de ano e o que vem de quase toda planilha; a coluna
  // tem quatro caracteres, e a convencao daqui ja e a de `importVehicles`.
  if (data.veiculo_ano) data.veiculo_ano = data.veiculo_ano.slice(0, 4)
  if (data.veiculo_placa) data.veiculo_placa = data.veiculo_placa.replace(/[^A-Z0-9]/g, '')
  return data
}

/** Estagio e origem: o que a planilha escreveu, traduzido ou recusado. */
function codigosDoLead(
  data: Record<string, string>
): { motivo: string } | { estagio: string; origem: string | null } {
  let estagio = 'novo'
  if (data.estagio) {
    const codigo = codigoDoFunil(data.estagio, ESTAGIO.options, SINONIMOS_DE_ESTAGIO)
    if (!codigo) return { motivo: `Estágio "${data.estagio}" não existe. Use: ${ESTAGIO.options.join(', ')}.` }
    estagio = codigo
  }
  let origem: string | null = null
  if (data.origem) {
    const codigo = codigoDoFunil(data.origem, ORIGEM.options, SINONIMOS_DE_ORIGEM)
    if (!codigo) return { motivo: `Origem "${data.origem}" não existe. Use: ${ORIGEM.options.join(', ')}.` }
    origem = codigo
  }
  return { estagio, origem }
}

interface ValoresDoLead {
  estagio: string
  origem: string | null
  vendedorId: bigint | null
  quantidade: number
  valor: number
}

/**
 * Os campos que nao sao texto livre: codigo do funil, responsavel e numero.
 *
 * Devolve O MOTIVO em vez de lancar porque uma planilha com uma coluna
 * estranha nao pode derrubar as outras noventa e nove linhas — cada recusa sai
 * com o numero da linha, e o resto entra.
 */
function valoresDoLead(
  data: Record<string, string>,
  responsaveis: Map<string, bigint>
): { motivo: string } | { valores: ValoresDoLead } {
  const impedimento = motivoDaLinhaDoLead(data)
  if (impedimento) return { motivo: impedimento }

  const codigos = codigosDoLead(data)
  if ('motivo' in codigos) return codigos
  const { estagio, origem } = codigos

  /*
   * O TELEFONE QUE NAO PODE EXISTIR — a linha fica de fora, COM O MOTIVO.
   *
   * `telefoneDoCadastro`, logo acima, tira o 55 de 12 e 13 digitos. Ele nao
   * alcanca duas formas que nenhum telefone do Brasil tem: onze digitos sem 9
   * na terceira casa (o que sobra quando uma tela cortou o numero antes de
   * grava-lo) e dez digitos COM 9 na terceira casa (celular de antes do nono
   * digito, que nao completa mais chamada). Planilha exportada de sistema
   * velho traz as duas. Ver `motivoDeTelefoneInvalido` em `core/telefone.ts`.
   *
   * Entra como LINHA PULADA, e nao como recusa da planilha inteira: o arquivo
   * de um cliente real traz milhares de linhas boas, e derrubar todas por
   * causa de uma e pior que importar a errada. E o motivo vai por extenso
   * porque "3 puladas" em 300 contatos nao diz quais — ver
   * [[contador-sem-motivo-por-linha]].
   */
  // `soCelular` so no WhatsApp: fixo nessa coluna vira `wa.me` que nao entrega
  // nada, e planilha de sistema velho repete o fixo nas duas colunas.
  for (const [campo, rotulo, soCelular] of [
    ['telefone', 'Telefone', false],
    ['whatsapp', 'WhatsApp', true],
  ] as const) {
    const motivo = motivoDeTelefoneInvalido(data[campo], rotulo, { soCelular })
    if (motivo) return { motivo }
  }

  // Responsavel que a planilha cita e que nao esta na empresa vira ERRO da
  // linha, e nao lead sem dono: o vendedor so ve os leads DELE, entao um lead
  // sem responsavel e invisivel justamente para quem deveria trabalha-lo, e
  // aparece apenas como "Sem vendedor" no relatorio da gestao.
  let vendedorId: bigint | null = null
  if (data.vendedor_email) {
    const achado = responsaveis.get(data.vendedor_email)
    if (!achado) return { motivo: `Vendedor "${data.vendedor_email}" não tem login nesta empresa.` }
    vendedorId = achado
  }

  const quantidade = data.veiculo_quantidade ? numeroDaPlanilha(data.veiculo_quantidade) : 1
  if (quantidade === null) return { motivo: `Quantidade de veículos "${data.veiculo_quantidade}" não é um número.` }
  const valor = data.valor_estimado ? numeroDaPlanilha(data.valor_estimado) : 0
  if (valor === null) return { motivo: `Valor estimado "${data.valor_estimado}" não é um número.` }

  return {
    valores: { estagio, origem, vendedorId, quantidade: Math.max(1, Math.round(quantidade)), valor },
  }
}

/**
 * As colunas de texto que a planilha pode trazer vazias.
 *
 * Em branco grava NULO, e nao `''`: a tela mostra campo vazio igual nos dois
 * casos, mas `COUNT(telefone)` e `telefone IS NOT NULL` — que e como se mede
 * "quantos leads dao para contatar" — contam a string vazia como preenchida.
 */
const TEXTO_OPCIONAL_DO_LEAD = [
  'cpf_cnpj', 'telefone', 'whatsapp', 'email', 'email_secundario',
  'endereco', 'cidade', 'estado', 'cep',
  'veiculo_marca', 'veiculo_modelo', 'veiculo_ano', 'veiculo_placa',
  'veiculo_tipo', 'veiculo_cor', 'plano',
  'observacao',
] as const

/** O que vai para o INSERT, com as colunas derivadas que ninguem digita. */
function camposDoLead(
  tenant: bigint,
  nome: string,
  data: Record<string, string>,
  v: ValoresDoLead,
  agora: Date
): Prisma.client_leadsUncheckedCreateInput {
  const texto: Record<string, string | null> = {}
  for (const campo of TEXTO_OPCIONAL_DO_LEAD) texto[campo] = data[campo] || null

  return {
    ...texto,
    tenant_id: tenant,
    nome,
    veiculo_quantidade: v.quantidade,
    vendedor_id: v.vendedorId,
    estagio: v.estagio,
    origem: v.origem,
    valor_estimado: v.valor,
    // `status` sai de `estagio`, exatamente como em `POST /leads`: sao duas
    // colunas que dizem a mesma coisa, e a tela do funil usa `estagio`
    // enquanto relatorio e fechamento filtram por `status`.
    status: v.estagio === 'ganho' ? 'convertido' : v.estagio === 'perdido' ? 'descartado' : 'novo',
    // Lead ganho precisa de data de conversao, senao o fechamento de
    // indicadores — que filtra por `data_conversao` — nunca o ve. A planilha
    // nao traz a data, entao vale a da importacao; a recompensa fica nula
    // porque o indicador que a congela nao e importavel.
    data_conversao: v.estagio === 'ganho' ? agora : null,
    // Sem `created_at` o lead desaparece do quadro do funil INTEIRO: as
    // consultas de `/leads/funnel` filtram `created_at >= mesesAtras(m)`, e
    // nulo nunca satisfaz a comparacao. A coluna e opcional no schema e nao
    // tem default no banco.
    created_at: agora,
    updated_at: agora,
  }
}

/**
 * EXPORTADA desde 07/10/2026 para a rota do FUNIL (`POST /leads/importar`).
 *
 * A importacao em massa nasceu so na area da plataforma, onde o super_admin
 * escolhe a empresa. O dono pediu a planilha "na parte de cadastrar lead" — e
 * a regra de importar lead (apelido de coluna, estagio, origem, vendedor por
 * e-mail, quem ja esta no funil) nao pode existir duas vezes: a segunda copia
 * e como uma das duas para de aceitar "etapa" como "estagio" e ninguem nota.
 */
export async function importLeads(tenantId: number, rows: Array<Record<string, unknown>>): Promise<ImportResult> {
  const result = resultadoVazio()
  const tenant = BigInt(tenantId)
  const [responsaveis, ident] = await Promise.all([
    responsavelPorEmail(tenant),
    identidadesDeLead(tenant),
  ])

  for (let i = 0; i < rows.length; i++) {
    const line = i + 2
    try {
      const data = normalizarLead(rows[i] ?? {})
      const nome = data.nome
      if (!nome) {
        result.skipped++
        result.skippedDetails.push({ line, message: 'Sem nome: o lead não teria como ser chamado.' })
        continue
      }

      const conferido = valoresDoLead(data, responsaveis)
      if ('motivo' in conferido) {
        result.errors++
        result.errorDetails.push({ line, message: conferido.motivo })
        continue
      }

      const fones = [data.telefone, data.whatsapp].filter((f): f is string => !!f)
      const jaExiste = motivoDeJaEstarNoFunil(ident, data, fones)
      if (jaExiste) {
        result.skipped++
        result.skippedDetails.push({ line, message: jaExiste })
        continue
      }

      // Uma linha por vez, de proposito: `createMany` gravaria o lote num
      // comando so e perderia QUAL linha falhou — e o numero da linha e a
      // unica coisa que torna o relatorio de importacao util para quem tem a
      // planilha aberta ao lado.
      await prisma.client_leads.create({
        data: camposDoLead(tenant, nome, data, conferido.valores, new Date()),
      })
      registrarNoFunil(ident, data, fones)
      result.imported++
    } catch (err) {
      result.errors++
      result.errorDetails.push({ line, message: motivoDaLinha(err) })
    }
  }
  return result
}

bulkImportRouter.post('/admin/bulk-import', async (req, res, next) => {
  try {
    const input = importSchema.parse(req.body)

    const tenant = await prisma.tenants.findUnique({ where: { id: BigInt(input.tenant_id) }, select: { id: true } })
    if (!tenant) throw errors.notFound('Empresa não encontrada.')

    let result: ImportResult
    switch (input.entity) {
      case 'vehicles': result = await importVehicles(input.tenant_id, input.rows); break
      case 'clients': result = await importClients(input.tenant_id, input.rows); break
      case 'devices': result = await importDevices(input.tenant_id, input.rows); break
      case 'chips': result = await importChips(input.tenant_id, input.rows, input.modo); break
      case 'leads': result = await importLeads(input.tenant_id, input.rows); break
    }

    success(res, result, `Importação de ${input.entity} concluída.`)
  } catch (e) { next(e) }
})

// Reuse Prisma type to silence unused import warning while typing the dynamic insert.
void Prisma
