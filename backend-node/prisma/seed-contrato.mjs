/**
 * Seed do MODELO DE CONTRATO padrao.
 *
 * ─── Por que ele nao existia ──────────────────────────────────────────
 *
 * `contract_templates` = 0 e `contracts` = 0 em producao (25/08/2026). Sem
 * modelo nao ha o que gerar, e a pagina publica de assinatura — entregue no
 * mesmo dia — nao tinha o que mostrar. O modelo veio do dono; este arquivo o
 * grava e registra as tres decisoes tomadas ao adapta-lo.
 *
 * ─── O texto mora FORA daqui ──────────────────────────────────────────
 *
 * Em `prisma/modelos/contrato-rastreamento.md`. Contrato de 574 linhas dentro
 * de um `.mjs` viraria uma string gigante que ninguem revisa e que o `git
 * diff` mostra como uma linha so. Em arquivo proprio, cada clausula alterada
 * aparece sozinha na revisao — que e o minimo para um documento que alguem
 * assina.
 *
 * ─── O que ele NAO faz ────────────────────────────────────────────────
 *
 * **Nao sobrescreve modelo que a empresa tenha escrito.** So cuida do que
 * carrega a `referencia` abaixo. Trocar o contrato de um negocio a partir de
 * um script seria mudar o que os clientes dele assinam sem ninguem decidir.
 *
 * **Nao renomeia na atualizacao.** Quem trocou o nome do modelo na tela tinha
 * um motivo; o seed cuida do TEXTO, nao do rotulo.
 *
 * **Nao gera contrato para cliente nenhum.** Gerar e ato comercial, e cada
 * geracao cria um link de assinatura valido. Isso e da tela.
 *
 *   node prisma/seed-contrato.mjs                # todas as empresas ativas
 *   node prisma/seed-contrato.mjs --tenant 2     # so uma
 *   node prisma/seed-contrato.mjs --lista        # mostra o que faria
 */

import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { clientePrisma, bancoEmUso } from './cliente.mjs'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const ARQUIVO = path.join(AQUI, 'modelos', 'contrato-rastreamento.md')

const prisma = await clientePrisma()
const SO_LISTAR = process.argv.includes('--lista')
const agora = new Date()

const iTenant = process.argv.indexOf('--tenant')
const TENANT_ALVO = iTenant >= 0 ? Number(process.argv[iTenant + 1]) : null

/**
 * `referencia` identifica o modelo deste seed — nao o nome.
 *
 * Mesma escolha do `seed-precos.mjs`, e pelo mesmo motivo: o nome e o que a
 * empresa ve na tela e pode renomear ("Contrato PJ", "Modelo 2026"). Casar por
 * nome faria o seed criar um segundo modelo a cada renomeacao, e a tela
 * mostraria dois contratos quase iguais sem ninguem saber qual vale.
 */
const REFERENCIA = 'rastor_padrao'
const NOME = 'Contrato de rastreamento veicular'

const conteudo = fs.readFileSync(ARQUIVO, 'utf8')

async function empresasAlvo() {
  if (TENANT_ALVO) {
    const t = await prisma.tenants.findUnique({
      where: { id: BigInt(TENANT_ALVO) },
      select: { id: true, empresa_nome: true, nome_fantasia: true },
    })
    return t ? [t] : []
  }
  return prisma.tenants.findMany({
    where: { status: 'ativo' },
    select: { id: true, empresa_nome: true, nome_fantasia: true },
    orderBy: { id: 'asc' },
  })
}

async function semear(empresa) {
  const nome = empresa.nome_fantasia || empresa.empresa_nome

  const outros = await prisma.contract_templates.findMany({
    where: { tenant_id: empresa.id, OR: [{ referencia: null }, { referencia: { not: REFERENCIA } }] },
    select: { nome: true },
  })
  if (outros.length > 0) {
    console.log(`- ${nome}: já tem modelo próprio (${outros.map((o) => o.nome).join(', ')}) — não mexo`)
    return
  }

  const jaExiste = await prisma.contract_templates.findFirst({
    where: { tenant_id: empresa.id, referencia: REFERENCIA },
    select: { id: true },
  })

  if (SO_LISTAR) {
    console.log(`~ ${nome}: ${jaExiste ? 'atualizaria' : 'criaria'} "${NOME}" (${conteudo.split('\n').length} linhas)`)
    return
  }

  if (jaExiste) {
    await prisma.contract_templates.update({
      where: { id: jaExiste.id },
      data: { conteudo, updated_at: agora },
    })
  } else {
    await prisma.contract_templates.create({
      data: {
        tenant_id: empresa.id,
        nome: NOME,
        referencia: REFERENCIA,
        conteudo,
        created_at: agora,
        updated_at: agora,
      },
    })
  }
  console.log(`+ ${nome}: modelo "${NOME}" ${jaExiste ? 'atualizado' : 'criado'}`)
}

console.log(`banco: ${bancoEmUso()}`)
console.log(SO_LISTAR ? '(modo lista — nada é gravado)\n' : '')

const empresas = await empresasAlvo()
if (empresas.length === 0) {
  console.log('nenhuma empresa alvo.')
} else {
  for (const e of empresas) {
    // eslint-disable-next-line no-await-in-loop
    await semear(e)
  }
}

/**
 * O aviso que fecha: variavel vazia vira BURACO no contrato assinado.
 *
 * `variaveisDaEmpresa` devolve string vazia para parametro nao preenchido —
 * nao lanca e nao avisa. "Encargos: multa de %" e "Foro da comarca de ." sao
 * clausulas quebradas num documento que alguem assina, e o defeito so aparece
 * quando o cliente le.
 */
for (const e of empresas) {
  // eslint-disable-next-line no-await-in-loop
  const p = await prisma.tenant_parametros.findMany({
    where: { tenant_id: e.id },
    select: { grupo: true, valores: true },
  }).catch(() => [])

  // eslint-disable-next-line no-await-in-loop
  const t = await prisma.tenants.findUnique({
    where: { id: e.id },
    select: { empresa_nome: true, cnpj: true, endereco: true, cidade: true, email: true, telefone: true },
  })

  const vazios = []
  if (!t?.cnpj) vazios.push('cnpj')
  if (!t?.endereco) vazios.push('endereco')
  if (!t?.cidade) vazios.push('cidade (usada no foro)')
  if (!t?.email) vazios.push('email')
  if (!t?.telefone) vazios.push('telefone (central de atendimento)')

  const grupos = Object.fromEntries(p.map((g) => [g.grupo, g.valores ?? {}]))
  if (!grupos.privacidade?.encarregado_nome) vazios.push('encarregado_nome (LGPD, cláusula 17.11)')
  if (!grupos.privacidade?.encarregado_email) vazios.push('encarregado_email (LGPD, cláusula 17.11)')

  if (vazios.length > 0) {
    console.log(
      `\n! ${e.nome_fantasia || e.empresa_nome}: ${vazios.length} campo(s) do cadastro em branco.\n` +
      '  O contrato gerado sai com esses trechos VAZIOS — variável não preenchida\n' +
      '  vira buraco no documento, sem erro nenhum. Preencha em Configurações:\n' +
      vazios.map((v) => `    · ${v}`).join('\n')
    )
  }
}

await prisma.$disconnect()
