import { Router } from 'express'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import multer from 'multer'
import crypto from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import { prisma } from '../../config/database.js'
import { env } from '../../config/env.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { formatoRealDaImagem } from '../../core/imagem.js'
import { buscarMarcaDoSite, type ArquivoDaMarca, type MarcaDoSite } from '../../services/marca-do-site.js'

export const settingsRouter = Router()
settingsRouter.use('/settings', requireAuth, requireTenant, requireProfile('admin'))

// Storage para upload de logos. UPLOADS_DIR fica num volume Docker
// dedicado (rastor_uploads) montado em /app/storage/uploads no container.
// O nginx web serve /uploads/ direto desse volume, sem passar pelo Node.
const UPLOADS_DIR = env.UPLOADS_DIR
const LOGOS_DIR = path.join(UPLOADS_DIR, 'logos')
fs.mkdirSync(LOGOS_DIR, { recursive: true })

/**
 * O icone quadrado da empresa — aba, atalho no celular, PWA.
 *
 * Pasta separada da do logo de proposito: os dois sao nomeados por
 * `<tenant>-<hash>`, e a faxina de re-envio apaga TUDO que comeca com o id da
 * empresa. Na mesma pasta, subir um icone novo apagaria o logo dela.
 */
const ICONES_DIR = path.join(UPLOADS_DIR, 'icones')
fs.mkdirSync(ICONES_DIR, { recursive: true })

/**
 * Formatos aceitos para o logo.
 *
 * SVG SAIU DA LISTA. O arquivo e servido pelo nginx em `/uploads/logos/...`,
 * na MESMA origem do painel e sem CSP — e um SVG e um documento XML que pode
 * conter `<script>`. Bastava um admin subir um "logo" com script e induzir
 * alguem a abrir a URL: o script rodava na origem do painel e lia o token em
 * `localStorage`, sequestrando a sessao de quem abrisse, super_admin
 * inclusive. Formato de imagem que nao executa nada resolve sem custo — quem
 * precisa de vetor exporta em PNG.
 */
const ALLOWED_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
}

/**
 * Assinatura real do arquivo (magic bytes).
 *
 * `file.mimetype` e o que o CLIENTE declara no form-data: qualquer coisa pode
 * chegar dizendo `image/png`. Conferir os primeiros bytes e o que garante que
 * o conteudo e mesmo imagem — sem isso, tirar o SVG da lista nao adiantaria
 * nada, bastaria enviar o SVG com o mimetype de PNG.
 *
 * A funcao mudou para `core/imagem.ts` em 05/09/2026, quando os anexos da
 * ordem de servico passaram a precisar da MESMA regra. Ver o cabecalho de la.
 */

const upload = multer({
  storage: multer.memoryStorage(),
  // Alem do tamanho do arquivo, os limites de ESTRUTURA do form.
  //
  // A falha corrigida no multer 2.2.0 (GHSA / CVE de agosto/2026) era DoS por
  // nome de campo profundamente aninhado: o pacote gastava CPU montando o
  // objeto antes de qualquer validacao nossa. A versao nova resolve; estes
  // limites tambem, e continuam valendo se um dia a versao regredir.
  //
  // `files: 1` nao e cosmetico: as rotas leem `req.file`, no singular. Sem o
  // teto, mandar cem arquivos faz o servidor ler todos na memoria para usar um.
  limits: {
    fileSize: 2 * 1024 * 1024, // 2 MB
    files: 1,          // as rotas leem `req.file`, no singular
    fields: 20,        // campos de texto junto do arquivo
    fieldNameSize: 100,
    parts: 25,
  },
  fileFilter: (_req, file, cb) => {
    // Primeira peneira, pela declaracao. A que vale e a dos magic bytes, no
    // handler — esta so evita ler 2 MB de algo obviamente errado.
    if (ALLOWED_MIME[file.mimetype]) cb(null, true)
    else cb(new Error('Formato nao permitido. Use png, jpg ou webp.'))
  },
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

/**
 * Campos que esta rota ainda grava em `tenant_settings`.
 *
 * Os `empresa_*` SAIRAM desta lista em 21/08/2026. Eles duplicavam, numa
 * segunda tabela, a mesma empresa que ja existia em `tenants` — e nada
 * mantinha as duas iguais. A geracao de contrato lia `tenants`; esta tela
 * gravava em `tenant_settings`. Corrigir o CNPJ aqui nao mudava o CNPJ do
 * contrato, sem aviso nenhum.
 *
 * Quem edita dados da empresa agora e o Cadastro da Empresa
 * (`PUT /api/empresa`, modulo empresa/), que grava em `tenants`. Esta rota
 * segue existindo para os parametros operacionais, que continuam morando aqui
 * porque outros modulos ja os leem daqui em producao.
 *
 * `empresa_*` que chegar neste PUT e IGNORADO em silencio — nao 422 — porque
 * o painel antigo pode estar em cache no navegador de alguem e enviar o
 * formulario inteiro. Ignorar e melhor que recusar o salvamento todo; gravar
 * seria pior que os dois, porque ressuscitaria a divergencia.
 */
const ALLOWED = [
  'timezone', 'moeda', 'dias_bloqueio', 'dias_notificacao',
  'texto_contrato', 'texto_fatura', 'texto_fatura_atraso',
  'texto_bot_whatsapp', 'bot_whatsapp_ativo',
  'hora_inicio_disparo', 'hora_fim_disparo',
  'chave_pix', 'pix_tipo', 'pix_beneficiario',
  'juros_atraso', 'multa_atraso',
  'google_analytics_id', 'google_tag_manager_id',
  'facebook_pixel_id', 'link_afiliado', 'newsletter_ativo',
] as const

/** Campos de empresa aceitos no corpo e descartados. Ver o comentario acima. */
const APOSENTADOS = [
  'empresa_nome', 'empresa_nome_fantasia', 'empresa_cnpj',
  'empresa_ie', 'empresa_im',
  'empresa_cpf_responsavel', 'empresa_responsavel',
  'empresa_email', 'empresa_email_financeiro',
  'empresa_telefone', 'empresa_whatsapp',
  'empresa_site', 'empresa_logo_url',
  'empresa_cep', 'empresa_endereco', 'empresa_numero',
  'empresa_complemento', 'empresa_bairro',
  'empresa_cidade', 'empresa_uf', 'empresa_pais',
] as const

const updateSchema = z.object(
  Object.fromEntries(
    [...ALLOWED, ...APOSENTADOS].map((f) => [f, z.unknown().optional()])
  ) as Record<string, z.ZodType<unknown>>
)

async function ensureExists(tenantId: bigint): Promise<void> {
  // SQL bruto evita drift entre schema Prisma e o banco real (algumas
  // colunas declaradas no schema podem nao existir nesta instalacao,
  // o que faz prisma.create() falhar mesmo passando so 3 campos).
  const existing = await prisma.$queryRaw<Array<{ id: bigint }>>`
    SELECT id FROM tenant_settings WHERE tenant_id = ${tenantId} LIMIT 1
  `
  if (!existing.length) {
    // Datas como parametro, e nao `NOW()`: as colunas sao sem fuso e o
    // container roda em America/Sao_Paulo, entao `NOW()` gravaria o relogio
    // local enquanto o resto do sistema grava UTC.
    const agora = new Date()
    await prisma.$executeRaw`
      INSERT INTO tenant_settings (tenant_id, created_at, updated_at)
      VALUES (${tenantId}, ${agora}, ${agora})
    `
  }
}

settingsRouter.get('/settings', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    await ensureExists(tenantId)
    const settings = await prisma.tenant_settings.findFirst({ where: { tenant_id: tenantId } })
    success(res, settings)
  } catch (e) { next(e) }
})

settingsRouter.put('/settings', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const input = updateSchema.parse(req.body ?? {})

    const data: Prisma.tenant_settingsUncheckedUpdateInput = { updated_at: new Date() }
    let hasFields = false
    for (const f of ALLOWED) {
      if (f in input && input[f] !== undefined) {
        ;(data as Record<string, unknown>)[f] = input[f] as unknown
        hasFields = true
      }
    }
    if (!hasFields) throw errors.unprocessable('Nenhum campo para atualizar.')

    await ensureExists(tenantId)
    await prisma.tenant_settings.updateMany({ where: { tenant_id: tenantId }, data })

    const settings = await prisma.tenant_settings.findFirst({ where: { tenant_id: tenantId } })
    success(res, settings, 'Configurações atualizadas.')
  } catch (e) { next(e) }
})

// POST /api/settings/logo - upload do logo da empresa (white-label)
// Form-data: logo=<file>. Retorna { url } e atualiza tenant_settings.empresa_logo_url
settingsRouter.post('/settings/logo', upload.single('logo'), async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const file = req.file
    if (!file) throw errors.unprocessable('Arquivo "logo" nao enviado.')

    // A extensao vem do CONTEUDO, nao do que o cliente declarou.
    const ext = formatoRealDaImagem(file.buffer)
    if (!ext) {
      throw errors.unprocessable('O arquivo enviado não e uma imagem PNG, JPG ou WebP.')
    }
    // Hash inclui tenant_id + secret + ext + conteudo, para nome opaco e
    // cache-bust automatico em re-uploads.
    const hash = crypto.createHash('sha256')
      .update(String(tenantId))
      .update(file.buffer)
      .digest('hex')
      .slice(0, 16)
    const filename = `${tenantId}-${hash}${ext}`
    const filepath = path.join(LOGOS_DIR, filename)

    // Remove logos antigos do mesmo tenant para nao acumular lixo
    try {
      for (const f of fs.readdirSync(LOGOS_DIR)) {
        if (f.startsWith(`${tenantId}-`) && f !== filename) {
          fs.unlinkSync(path.join(LOGOS_DIR, f))
        }
      }
    } catch { /* ignora erros de cleanup */ }

    fs.writeFileSync(filepath, file.buffer)
    const url = `/uploads/logos/${filename}`

    // Grava em `tenants.logo_url` — mesmo lugar do resto do cadastro da
    // empresa desde 21/08/2026. Antes ia para `tenant_settings.empresa_logo_url`,
    // e quatro modulos liam de la; ver o comentario sobre ALLOWED acima.
    await prisma.tenants.update({
      where: { id: tenantId },
      data: { logo_url: url, updated_at: new Date() },
    })

    success(res, { url, size: file.size, mime: file.mimetype }, 'Logo atualizado.')
  } catch (e) { next(e) }
})

// DELETE /api/settings/logo - remove logo do tenant
settingsRouter.delete('/settings/logo', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))

    try {
      for (const f of fs.readdirSync(LOGOS_DIR)) {
        if (f.startsWith(`${tenantId}-`)) fs.unlinkSync(path.join(LOGOS_DIR, f))
      }
    } catch { /* ignora */ }

    await prisma.tenants.update({
      where: { id: tenantId },
      data: { logo_url: null, updated_at: new Date() },
    })

    success(res, { url: null }, 'Logo removido.')
  } catch (e) { next(e) }
})

/**
 * O ICONE — mesma mecanica do logo, outra pergunta.
 *
 * O logo e a marca DENTRO do painel, e e horizontal. O icone e a marca ANTES
 * do painel: a aba do navegador, o atalho na tela do celular, o PWA. Reduzir
 * um logo de 900x219 a 32x32 da uma tira ilegivel — por isso sao dois campos,
 * e nao um redimensionamento.
 *
 * Quem entrega os dois ao navegador e `GET /api/marca`, que responde pelo
 * DOMINIO e nao pela sessao: a aba precisa da marca certa antes de existir
 * login. Ver `modules/marca/marca.routes.ts`.
 */
settingsRouter.post('/settings/icone', upload.single('icone'), async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const file = req.file
    if (!file) throw errors.unprocessable('Arquivo "icone" nao enviado.')

    const ext = formatoRealDaImagem(file.buffer)
    if (!ext) {
      throw errors.unprocessable('O arquivo enviado não e uma imagem PNG, JPG ou WebP.')
    }

    const url = gravarImagemDaEmpresa(ICONES_DIR, 'icones', tenantId, file.buffer, ext)
    await prisma.tenants.update({
      where: { id: tenantId },
      data: { icone_url: url, updated_at: new Date() },
    })

    success(res, { url, size: file.size, mime: file.mimetype }, 'Icone atualizado.')
  } catch (e) { next(e) }
})

settingsRouter.delete('/settings/icone', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    apagarImagensDaEmpresa(ICONES_DIR, tenantId)
    await prisma.tenants.update({
      where: { id: tenantId },
      data: { icone_url: null, updated_at: new Date() },
    })
    success(res, { url: null }, 'Icone removido.')
  } catch (e) { next(e) }
})

/**
 * PUXAR A MARCA DO SITE DA PROPRIA EMPRESA.
 *
 * O logo e o icone sempre existem — no site dela, publicados, nos tamanhos
 * certos. O que falta na hora do cadastro e a PESSOA com os arquivos na mao:
 * ela tem o endereco do site, e o resto esta "com o pessoal do marketing".
 *
 * Sem `site` no corpo, usa o que esta no cadastro da empresa. E, quando acha,
 * ja grava — pedir "agora salve" depois de mostrar o que achou seria um passo
 * a mais para dizer sim ao que a pessoa acabou de pedir.
 *
 * A busca em si, e o porque de cada limite (SSRF, redirect reconferido, teto
 * de bytes, formato pelos magic bytes), esta em `services/marca-do-site.ts`.
 */
const marcaDoSiteSchema = z.object({ site: z.string().max(255).optional().nullable() })

/** O site pedido no corpo, ou o do cadastro. Vazio nos dois e 422. */
async function siteAlvo(tenantId: bigint, pedido: string | null | undefined): Promise<string> {
  const doCorpo = (pedido ?? '').trim()
  if (doCorpo) return doCorpo

  const empresa = await prisma.tenants.findUnique({
    where: { id: tenantId },
    select: { site: true },
  })
  const doCadastro = (empresa?.site ?? '').trim()
  if (doCadastro) return doCadastro

  throw errors.unprocessable('Informe o site da empresa — ou preencha o campo Site no cadastro.')
}

/**
 * O que a tela recebe.
 *
 * `origem_logo` e `origem_icone` existem porque quem receber o logo errado
 * precisa saber QUAL imagem do site foi escolhida — sem isso a unica saida e
 * adivinhar, e o botao vira loteria.
 */
function respostaDaMarca(marca: MarcaDoSite, gravado: { logo_url?: string; icone_url?: string }) {
  return {
    site: marca.site,
    logo_url: gravado.logo_url ?? null,
    icone_url: gravado.icone_url ?? null,
    origem_logo: marca.logo?.origem ?? null,
    origem_icone: marca.icone?.origem ?? null,
    avisos: marca.avisos,
  }
}

settingsRouter.post('/settings/marca-do-site', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const input = marcaDoSiteSchema.parse(req.body ?? {})

    const marca = await buscarMarcaDoSite(await siteAlvo(tenantId, input.site))
    const gravado = await gravarMarcaDoSite(tenantId, marca)
    const achou = Boolean(gravado.logo_url ?? gravado.icone_url)

    success(
      res,
      respostaDaMarca(marca, gravado),
      achou ? 'Marca trazida do site.' : 'Nada foi encontrado no site.'
    )
  } catch (e) { next(e) }
})

/**
 * Grava o que veio do site, e devolve o que de fato foi gravado.
 *
 * Site sem logo (ou sem icone) nao apaga o que ja estava la: quem tinha o
 * arquivo certo enviado a mao perderia a marca por ter clicado num botao que
 * promete ACRESCENTAR.
 */
async function gravarMarcaDoSite(
  tenantId: bigint,
  marca: { logo: ArquivoDaMarca | null; icone: ArquivoDaMarca | null }
): Promise<{ logo_url?: string; icone_url?: string }> {
  const gravado: { logo_url?: string; icone_url?: string } = {}

  if (marca.logo) {
    gravado.logo_url = gravarImagemDaEmpresa(LOGOS_DIR, 'logos', tenantId, marca.logo.bytes, marca.logo.ext)
  }
  if (marca.icone) {
    gravado.icone_url = gravarImagemDaEmpresa(ICONES_DIR, 'icones', tenantId, marca.icone.bytes, marca.icone.ext)
  }
  if (gravado.logo_url || gravado.icone_url) {
    await prisma.tenants.update({
      where: { id: tenantId },
      data: { ...gravado, updated_at: new Date() },
    })
  }
  return gravado
}

/**
 * Grava a imagem da empresa e devolve a URL publica.
 *
 * O nome sai de `<empresa>-<hash do conteudo>`: opaco (nao revela quem e a
 * empresa para quem so viu a URL) e com troca de cache automatica — arquivo
 * novo, nome novo, sem `?v=` pendurado.
 */
function gravarImagemDaEmpresa(
  dir: string, prefixo: string, tenantId: bigint, buffer: Buffer, ext: string
): string {
  const hash = crypto.createHash('sha256')
    .update(String(tenantId))
    .update(buffer)
    .digest('hex')
    .slice(0, 16)
  const filename = `${tenantId}-${hash}${ext}`
  apagarImagensDaEmpresa(dir, tenantId, filename)
  fs.writeFileSync(path.join(dir, filename), buffer)
  return `/uploads/${prefixo}/${filename}`
}

/** Apaga o que ficou de envios anteriores desta empresa. */
function apagarImagensDaEmpresa(dir: string, tenantId: bigint, manter?: string): void {
  try {
    for (const f of fs.readdirSync(dir)) {
      if (f.startsWith(`${tenantId}-`) && f !== manter) fs.unlinkSync(path.join(dir, f))
    }
  } catch { /* faxina que falha nao pode derrubar o envio */ }
}
