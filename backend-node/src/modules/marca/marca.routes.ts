import { Router } from 'express'
import { prisma } from '../../config/database.js'
import { success } from '../../core/response.js'
import { normalizarDominioProprio } from '../../core/dominio-do-tenant.js'
import { limitarRotaPublica, LIMITES } from '../../middleware/public-rate-limit.js'

/**
 * A MARCA QUE A ABA MOSTRA — antes de existir login.
 *
 * ─── O que faltava ───────────────────────────────────────────────────
 *
 * Desde 24/09/2026 a empresa pode ter dominio proprio (`tenants.dns_rastor`),
 * e o logo dela ja aparecia DENTRO do painel — barra lateral, topo, NPS,
 * indicacao, fatura publica. Mas a aba do navegador dizia "Rastor -
 * Rastreamento Veicular", o icone era o do RASTOR e o atalho instalado no
 * celular tambem: tudo isso vive em `index.html` e `manifest.json`, que sao
 * arquivos ESTATICOS, iguais para todo mundo, servidos antes de qualquer
 * chamada autenticada.
 *
 * Quem abria o painel no dominio da propria empresa via, na aba, a marca de
 * outra. Em white-label esse e o detalhe que denuncia tudo — e e o unico
 * pedaco da tela que o usuario nao consegue atribuir a "ainda nao configurei".
 *
 * ─── Por que pelo DOMINIO, e nao pela sessao ─────────────────────────
 *
 * Porque a pergunta e feita ANTES do login: na tela de entrada nao ha token,
 * nao ha empresa, e e justamente ali que a aba ja precisa estar certa. O
 * dominio e a unica coisa que o navegador sabe nesse momento.
 *
 * **Isso nao transforma o `Host` em autenticacao.** O cabecalho e falsificavel
 * e continua nao valendo nada: a empresa de uma sessao sai do JWT, sempre. O
 * que esta rota devolve — nome, logo e icone — e o que aquela empresa
 * DECLAROU publico ao apontar o proprio dominio para ca, e ja aparece na tela
 * de login de quem abrir o endereco. Nao ha aqui nada que o dominio nao
 * revelasse por si.
 *
 * Host desconhecido recebe a marca do RASTOR, e nao um erro: e o que
 * `painel.rastor.com.br` e qualquer endereco novo devem ver.
 */
export const marcaRouter = Router()

marcaRouter.use('/marca', limitarRotaPublica(LIMITES.marca))

/** A marca do proprio RASTOR — o que se ve sem dominio de empresa nenhum. */
const PADRAO = {
  nome: 'RASTOR',
  titulo: 'Rastor - Rastreamento Veicular',
  logo_url: null as string | null,
  icone_url: null as string | null,
  proprio: false,
}

type Marca = typeof PADRAO

/**
 * Quanto tempo a resposta fica lembrada, por dominio.
 *
 * Toda carga do painel faz esta chamada, inclusive a de quem so abriu a tela
 * de login. Sem o cache, isso e uma consulta ao banco por aba aberta; com
 * ele, uma por minuto por dominio. Mesmo raciocinio (e mesmo preco: a troca
 * demora ate um minuto para aparecer) de `core/dominio-do-tenant.ts`.
 */
const LEMBRAR_POR_MS = 60_000
const lembradas = new Map<string, { marca: Marca; ate: number }>()

/** Esquece o que foi lembrado. Existe para o teste — ver o arquivo ao lado. */
export function esquecerMarcas(): void {
  lembradas.clear()
}

/**
 * A empresa cujo dominio proprio e este, se houver.
 *
 * Varre as empresas que TEM dominio declarado, em vez de comparar no SQL, e a
 * razao e que o campo e texto livre digitado a mao: `empresa.com.br`,
 * `https://empresa.com.br` e `https://Empresa.com.br/` sao a mesma coisa e
 * so `normalizarDominioProprio` sabe disso. Comparar no banco exigiria que
 * todo mundo tivesse digitado igual — e quem digita errado nao recebe erro,
 * recebe a marca de outro.
 *
 * A varredura e barata porque o `where` ja descarta quem nao tem dominio: sao
 * as empresas white-label, nao todas. E o resultado fica lembrado por um
 * minuto.
 */
async function marcaDoDominio(host: string): Promise<Marca> {
  const alvo = normalizarDominioProprio(host)
  if (!alvo) return PADRAO

  const empresas = await prisma.tenants.findMany({
    where: { dns_rastor: { not: null } },
    select: { empresa_nome: true, nome_fantasia: true, dns_rastor: true, logo_url: true, icone_url: true },
  })

  for (const e of empresas) {
    if (normalizarDominioProprio(e.dns_rastor) !== alvo) continue
    const nome = (e.nome_fantasia ?? '').trim() || e.empresa_nome
    return {
      nome,
      titulo: nome,
      logo_url: e.logo_url,
      icone_url: e.icone_url,
      proprio: true,
    }
  }
  return PADRAO
}

/** A marca deste endereco, com cache por dominio. */
async function marcaDaRequisicao(host: string): Promise<Marca> {
  const chave = host.toLowerCase()
  const lembrada = lembradas.get(chave)
  if (lembrada && lembrada.ate > Date.now()) return lembrada.marca

  let marca = PADRAO
  try {
    marca = await marcaDoDominio(chave)
  } catch {
    // Banco fora do ar nao pode impedir o painel de abrir: sem marca propria
    // a tela entra com a do RASTOR, que e exatamente o comportamento antigo.
    marca = PADRAO
  }

  lembradas.set(chave, { marca, ate: Date.now() + LEMBRAR_POR_MS })
  return marca
}

marcaRouter.get('/marca', async (req, res, next) => {
  try {
    success(res, await marcaDaRequisicao(req.hostname))
  } catch (e) { next(e) }
})

/**
 * O manifesto do PWA, montado na hora.
 *
 * `public/manifest.json` continua existindo e continua sendo o do RASTOR: ele
 * e o que responde quando esta rota nao e alcancada. Aqui o painel troca o
 * `<link rel="manifest">` por este endereco quando o dominio tem dono — e o
 * atalho instalado no celular passa a nascer com o nome e o icone certos.
 *
 * Sem icone proprio cadastrado, os icones continuam os do RASTOR: manifesto
 * com `icons: []` faz o navegador recusar a instalacao inteira, o que seria
 * trocar "icone errado" por "nao da para instalar".
 */
marcaRouter.get('/marca/manifest.webmanifest', async (req, res, next) => {
  try {
    const marca = await marcaDaRequisicao(req.hostname)
    const icones = marca.icone_url
      ? [
          { src: marca.icone_url, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: marca.icone_url, sizes: '512x512', type: 'image/png', purpose: 'any' },
        ]
      : [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        ]

    res.type('application/manifest+json').json({
      name: marca.titulo,
      short_name: marca.nome,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#FFFFFF',
      theme_color: '#007AFF',
      lang: 'pt-BR',
      icons: icones,
    })
  } catch (e) { next(e) }
})
