/**
 * Padroniza em CAIXA ALTA o que ja estava gravado: empresa, clientes e leads.
 *
 * A regra nova (28/09/2026) vale para o que se GRAVA: a tela digita em
 * maiusculas e o servidor normaliza ao salvar. Nada disso alcanca o que ja
 * estava no banco — e era justamente o que se via na tela: "JARDIM ORIENTAL"
 * ao lado de "Rua dos Jequitibas" e "São Paulo", na mesma aba de Endereco.
 * Este script fecha essa diferenca uma vez.
 *
 * Quem decide o que e maiusculo NAO esta aqui: a lista sai de
 * `empresa.catalogo.ts` (`caixa: 'alta'`), o mesmo lugar que a tela e a
 * gravacao leem. Repetir a lista aqui criaria a segunda lista esquecida que o
 * catalogo existe para eliminar — e ela erraria justamente nos campos que o
 * computador le (dominio, URL, e-mail, fuso horario, chave PIX).
 *
 * Roda sobre o codigo COMPILADO (`dist/`), porque e o que existe dentro do
 * container em producao:
 *
 *   docker cp backend-node/scripts/. rastor-api:/app/scripts/
 *   docker compose exec api node scripts/padronizar-caixa-do-cadastro.mjs            # so mostra
 *   docker compose exec api node scripts/padronizar-caixa-do-cadastro.mjs --aplicar  # grava
 *
 * Sem `--aplicar` ele nao escreve nada: lista, empresa a empresa, o que
 * mudaria. Backup antes de aplicar continua sendo a regra do RUNBOOK.
 */
import { prisma } from '../dist/config/database.js'
import { CAMPOS, aplicarCaixaDoCampo } from '../dist/modules/empresa/empresa.catalogo.js'
import { padronizarCaixa } from '../dist/core/caixa-do-cadastro.js'
import { CAIXA_DO_CLIENTE, UPDATABLE_FIELDS } from '../dist/modules/clients/clients.service.js'
import { CAIXA_DO_LEAD, CAMPOS_EDITAVEIS_DO_LEAD } from '../dist/modules/leads/leads.routes.js'

const APLICAR = process.argv.includes('--aplicar')
const ALTA = CAMPOS.filter((c) => c.caixa === 'alta')

/** Uma mudanca pendente, ja com o de-para pronto para o relatorio. */
function mudanca(tenantId, chave, de, para) {
  return { tenantId, chave, de, para }
}

function normalizar(campo, valor) {
  if (typeof valor !== 'string' || !valor) return null
  const novo = aplicarCaixaDoCampo(campo, valor)
  return novo === valor ? null : novo
}

async function main() {
  const tenants = await prisma.tenants.findMany({ select: { id: true, empresa_nome: true } })
  const pendentes = []

  for (const tenant of tenants) {
    const id = tenant.id

    // ── colunas de `tenants`
    const emTenants = ALTA.filter((c) => c.destino === 'tenants')
    const linhaTenant = await prisma.tenants.findUnique({ where: { id } })
    const novoTenant = {}
    for (const campo of emTenants) {
      const novo = normalizar(campo, linhaTenant?.[campo.chave])
      if (novo === null) continue
      novoTenant[campo.chave] = novo
      pendentes.push(mudanca(id, campo.chave, linhaTenant[campo.chave], novo))
    }
    if (APLICAR && Object.keys(novoTenant).length) {
      await prisma.tenants.update({ where: { id }, data: novoTenant })
    }

    // ── colunas de `tenant_settings`
    const emSettings = ALTA.filter((c) => c.destino === 'tenant_settings')
    const settings = emSettings.length
      ? await prisma.tenant_settings.findFirst({ where: { tenant_id: id } })
      : null
    const novoSettings = {}
    for (const campo of emSettings) {
      const novo = normalizar(campo, settings?.[campo.chave])
      if (novo === null) continue
      novoSettings[campo.chave] = novo
      pendentes.push(mudanca(id, campo.chave, settings[campo.chave], novo))
    }
    if (APLICAR && settings && Object.keys(novoSettings).length) {
      await prisma.tenant_settings.update({ where: { id: settings.id }, data: novoSettings })
    }

    // ── JSON por grupo, em `tenant_parametros`
    const linhas = await prisma.tenant_parametros.findMany({ where: { tenant_id: id } })
    for (const linha of linhas) {
      const valores = linha.valores
      if (!valores || typeof valores !== 'object') continue
      const novoJson = { ...valores }
      let mexeu = false
      for (const campo of ALTA) {
        if (campo.destino !== 'parametros') continue
        const novo = normalizar(campo, valores[campo.chave])
        if (novo === null) continue
        novoJson[campo.chave] = novo
        mexeu = true
        pendentes.push(mudanca(id, `${linha.grupo}.${campo.chave}`, valores[campo.chave], novo))
      }
      if (APLICAR && mexeu) {
        await prisma.tenant_parametros.update({ where: { id: linha.id }, data: { valores: novoJson } })
      }
    }
  }

  // ── Clientes e leads
  //
  // Mesma regra, mesmas excecoes: as listas sao importadas de onde a gravacao
  // as le (`CAIXA_DO_CLIENTE`, `CAIXA_DO_LEAD`), e nao repetidas aqui. Lista
  // repetida e a que fica para tras quando um campo novo aparece.
  for (const tabela of ['clients', 'client_leads']) {
    const regra = tabela === 'clients' ? CAIXA_DO_CLIENTE : CAIXA_DO_LEAD
    // So os campos que o CADASTRO escreve. Varrer a linha inteira alcancaria
    // `referral_code` — o codigo do link publico de indicacao —, e em
    // maiusculas o link do cliente para de abrir.
    const campos = new Set(tabela === 'clients' ? UPDATABLE_FIELDS : CAMPOS_EDITAVEIS_DO_LEAD)
    const linhas = await prisma[tabela].findMany()
    for (const linha of linhas) {
      const alvo = {}
      for (const [chave, valor] of Object.entries(linha)) {
        if (typeof valor === 'string' && campos.has(chave)) alvo[chave] = valor
      }
      const normalizado = padronizarCaixa({ ...alvo }, regra)
      const mudou = {}
      for (const [chave, valor] of Object.entries(normalizado)) {
        if (valor === alvo[chave]) continue
        mudou[chave] = valor
        pendentes.push(mudanca(linha.tenant_id, `${tabela}#${linha.id}.${chave}`, alvo[chave], valor))
      }
      if (APLICAR && Object.keys(mudou).length) {
        await prisma[tabela].update({ where: { id: linha.id }, data: mudou })
      }
    }
  }

  if (!pendentes.length) {
    console.log('Nada a padronizar: empresa, clientes e leads ja estao em caixa alta.')
    return
  }

  console.log(`${pendentes.length} valor(es) ${APLICAR ? 'padronizados' : 'a padronizar'}:\n`)
  for (const p of pendentes) {
    console.log(`  empresa ${p.tenantId}  ${p.chave}: "${p.de}" -> "${p.para}"`)
  }
  if (!APLICAR) console.log('\nNada foi gravado. Repita com --aplicar para gravar.')
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
