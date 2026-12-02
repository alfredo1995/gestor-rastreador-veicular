import { request } from 'undici'
import { exigirDestinoPermitido } from './destino-permitido.js'
import { formatoRealDaImagem } from '../core/imagem.js'
import { logger } from '../utils/logger.js'

/**
 * PUXAR O LOGO E O ICONE DO SITE DA PROPRIA EMPRESA.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * Para o painel sair com a marca da empresa faltavam dois arquivos, e eles
 * SEMPRE existem — no site dela, publicados, nos tamanhos certos, feitos por
 * quem desenhou a marca. O que nao existe e a pessoa com os arquivos na mao na
 * hora do cadastro: ela tem o endereco do site, e o resto esta "com o pessoal
 * do marketing".
 *
 * Um site publicado ja declara as duas coisas em tags padronizadas:
 * `<link rel="icon">` (e `apple-touch-icon`) dizem o icone, e o logo e um
 * `<img>` com "logo" no caminho. Ler isso e trabalho de dez segundos que
 * ninguem deveria fazer a mao — e que, feito a mao, atrasa justamente o
 * primeiro dia da empresa no sistema.
 *
 * ─── O risco que isto abre, e onde ele para ───────────────────────────
 *
 * A URL vem do CADASTRO, ou seja, de um admin de empresa qualquer. Buscar uma
 * URL escolhida por quem usa o sistema e o caminho classico de SSRF: a API
 * roda na rede do Docker, ao lado do banco, e o endereco de metadados da nuvem
 * (169.254.169.254) devolve credencial sem pedir senha.
 *
 * Por isso toda busca daqui passa por `exigirDestinoPermitido` — a mesma trava
 * das integracoes —, e **cada redirecionamento passa de novo**. Redirect e o
 * furo obvio da versao ingenua: o site responde 302 para `http://127.0.0.1` e
 * a segunda requisicao ja nao foi conferida por ninguem.
 *
 * Os outros limites: 2 MB por download (o mesmo teto do envio manual de
 * imagem), e o formato conferido pelos BYTES, nunca pelo `Content-Type` que o
 * outro lado declarou. SVG fica de fora pela mesma razao do envio manual — ele
 * e XML e pode conter `<script>`, e o arquivo e servido na mesma origem do
 * painel.
 *
 * Houve um teto separado de 1 MB para o HTML. Ele saiu porque o endereco pode
 * apontar direto para a imagem (ver `buscarMarcaDoSite`), e ai o teto que vale
 * e o da imagem — a constante ficou sem nenhum uso, dizendo aqui em cima que o
 * HTML era cortado em 1 MB quando nunca mais foi.
 */

const LIMITE_IMAGEM = 2 * 1024 * 1024
const MAXIMO_DE_REDIRECTS = 3

export interface ArquivoDaMarca {
  /** De onde veio, para a tela poder dizer o que pegou. */
  origem: string
  bytes: Buffer
  ext: string
}

export interface MarcaDoSite {
  site: string
  logo: ArquivoDaMarca | null
  icone: ArquivoDaMarca | null
  /** O que NAO deu para trazer, e por que. Vai para a tela. */
  avisos: string[]
}

/** Completa o endereco digitado, que quase nunca vem com esquema. */
export function normalizarSite(bruto: string): string | null {
  const texto = (bruto ?? '').trim()
  if (!texto) return null
  const comEsquema = /^https?:\/\//i.test(texto) ? texto : `https://${texto}`
  try {
    const u = new URL(comEsquema)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (!u.hostname.includes('.')) return null
    return u.toString()
  } catch {
    return null
  }
}

/** Resolve um caminho relativo (`assets/img/logo.png`) contra a pagina. */
function absoluta(href: string, base: string): string | null {
  try {
    const u = new URL(href, base)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

const EXTENSAO_ACEITA = /\.(png|jpe?g|webp)(\?|#|$)/i

/**
 * Os icones declarados pela pagina, do maior para o menor.
 *
 * O `sizes="512x512"` e a declaracao do proprio site, e vale mais que qualquer
 * palpite; quando ele falta, o numero no nome do arquivo
 * (`favicon-192x192.png`) resolve. Sem nenhum dos dois vale 0 e fica por
 * ultimo — ainda e melhor que nada.
 *
 * `.ico` e `.svg` ficam de fora: o primeiro nao e formato que o envio aceita,
 * e o segundo executa script na origem do painel.
 */
/** O valor de um atributo da tag, em minusculas. Vazio quando nao ha. */
function atributo(tag: string, nome: string): string {
  const m = new RegExp(`\\b${nome}\\s*=\\s*["']?([^"'>]*)`, 'i').exec(tag)
  return (m?.[1] ?? '').trim().toLowerCase()
}

function iconeDaTag(tag: string, base: string): { url: string; tamanho: number } | null {
  if (!atributo(tag, 'rel').includes('icon')) return null

  const href = atributo(tag, 'href')
  if (!href || !EXTENSAO_ACEITA.test(href)) return null

  const url = absoluta(href, base)
  if (!url) return null

  // O `sizes` do proprio site vale mais que palpite; sem ele, o numero no nome
  // do arquivo (`favicon-192x192.png`) resolve; sem os dois, fica por ultimo.
  const declarado = /^(\d+)x\d+/.exec(atributo(tag, 'sizes'))?.[1]
  const noNome = /(\d{2,4})x\d{2,4}/.exec(href)?.[1]
  return { url, tamanho: Number(declarado ?? noNome ?? 0) }
}

export function iconesDeclarados(html: string, base: string): string[] {
  const achados: Array<{ url: string; tamanho: number }> = []

  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const achado = iconeDaTag(m[0], base)
    if (achado) achados.push(achado)
  }

  return achados
    .sort((a, b) => b.tamanho - a.tamanho)
    .map((a) => a.url)
    .filter((url, i, todos) => todos.indexOf(url) === i)
}

/**
 * Os candidatos a logo, do mais provavel ao menos.
 *
 * Pontua em vez de aceitar o primeiro: um site tipico tem varios `<img>` com
 * "logo" no nome — o do topo, o do rodape, o de celular, o da imagem de
 * compartilhamento. `-mobile` e `og-image` perdem pontos de proposito: o
 * primeiro e uma versao reduzida, e o segundo e um cartao de 1200x630 com
 * texto, que ficaria ridiculo na barra lateral.
 */
const PONTOS: Array<[RegExp, number]> = [
  [/logo/, 3],
  [/mobile/, -2],
  [/og[-_]image/, -3],
  [/icon|favicon/, -2],
]

/**
 * Quanto este `<img>` parece ser O logo da empresa.
 *
 * Fora de `logosDeclarados` porque e a unica parte que muda quando um site
 * novo engana a escolha — e a que o teste exercita. Misturada ao laco, cada
 * regra nova somava um ramo na mesma funcao.
 */
function notaDeLogo(tag: string, src: string): number {
  const caminho = src.toLowerCase()
  const alt = /\balt\s*=\s*["']([^"']*)/i.exec(tag)?.[1]?.toLowerCase() ?? ''
  const classe = /\bclass\s*=\s*["']([^"']*)/i.exec(tag)?.[1]?.toLowerCase() ?? ''

  let nota = PONTOS.reduce((soma, [padrao, peso]) => (padrao.test(caminho) ? soma + peso : soma), 0)
  if (alt.includes('logo')) nota += 1
  if (classe.includes('logo')) nota += 1
  // O logo do RODAPE costuma ser a versao para fundo escuro, e num painel de
  // fundo claro ela some. Sem esta linha ele ganhava do logo do topo pelo
  // proprio nome da classe (`footer__logo` casa "logo" e somava um ponto), que
  // e o oposto do que a classe informa.
  if (tag.toLowerCase().includes('footer')) nota -= 2
  return nota
}

export function logosDeclarados(html: string, base: string): string[] {
  const achados: Array<{ url: string; nota: number; ordem: number }> = []
  let ordem = 0

  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0]
    const src = /\bsrc\s*=\s*["']([^"']+)/i.exec(tag)?.[1]
    if (!src || !EXTENSAO_ACEITA.test(src)) continue

    const url = absoluta(src, base)
    if (!url) continue

    const nota = notaDeLogo(tag, src)
    if (nota > 0) achados.push({ url, nota, ordem: ordem++ })
  }

  return achados
    .sort((a, b) => b.nota - a.nota || a.ordem - b.ordem)
    .map((a) => a.url)
    .filter((url, i, todos) => todos.indexOf(url) === i)
}

/**
 * GET com a trava de destino aplicada A CADA salto.
 *
 * O `undici` nao segue redirect sozinho, e aqui isso e vantagem: seguir sem
 * reconferir seria oferecer a trava e deixar a porta dos fundos aberta.
 */
async function buscar(url: string, limite: number): Promise<{ bytes: Buffer; url: string } | null> {
  let atual = url
  for (let salto = 0; salto <= MAXIMO_DE_REDIRECTS; salto++) {
    await exigirDestinoPermitido(atual)

    const res = await request(atual, {
      method: 'GET',
      headers: { 'User-Agent': 'RASTOR/1.0 (marca do site)', Accept: '*/*' },
      headersTimeout: 15_000,
      bodyTimeout: 15_000,
    })

    const destino = res.headers.location
    if (res.statusCode >= 300 && res.statusCode < 400 && destino) {
      const proximo = absoluta(Array.isArray(destino) ? destino[0]! : destino, atual)
      if (!proximo) return null
      atual = proximo
      continue
    }

    if (res.statusCode !== 200) return null

    const bytes = await lerAteOLimite(res.body, limite)
    return bytes ? { bytes, url: atual } : null
  }
  return null
}

/**
 * Le o corpo PARANDO no limite.
 *
 * Em pedacos, e nao de uma vez, para parar ANTES de carregar tudo na memoria:
 * quem responde e um site de fora, e `content-length` e promessa dele, nao
 * fato. `null` quando estourou.
 */
async function lerAteOLimite(
  corpo: AsyncIterable<Buffer | Uint8Array> & { destroy: () => void },
  limite: number
): Promise<Buffer | null> {
  const pedacos: Buffer[] = []
  let total = 0
  for await (const pedaco of corpo) {
    const b = Buffer.isBuffer(pedaco) ? pedaco : Buffer.from(pedaco)
    total += b.length
    if (total > limite) {
      corpo.destroy()
      return null
    }
    pedacos.push(b)
  }
  return Buffer.concat(pedacos)
}

/** Baixa o primeiro candidato que for mesmo uma imagem. */
async function primeiraImagemValida(candidatos: string[]): Promise<ArquivoDaMarca | null> {
  for (const url of candidatos.slice(0, 5)) {
    try {
      const r = await buscar(url, LIMITE_IMAGEM)
      if (!r) continue
      // O formato sai dos BYTES. `Content-Type` e declaracao do outro lado, e e
      // exatamente o que nao se pode acreditar ao gravar um arquivo que sera
      // servido na origem do painel.
      const ext = formatoRealDaImagem(r.bytes)
      if (ext) return { origem: r.url, bytes: r.bytes, ext }
    } catch (e) {
      logger.debug({ url, err: e }, 'candidato a marca recusado')
    }
  }
  return null
}

/**
 * Quando o endereco aponta para UMA IMAGEM, e nao para uma pagina.
 *
 * ─── O caso real que trouxe isto (24/09/2026) ─────────────────────────
 *
 * A primeira empresa com dominio proprio publicava quatro versoes do logo, e
 * todas eram texto branco sobre transparencia — feitas para o site dela, que e
 * escuro. No painel, claro, o logo sumia. Ela entao subiu ao servidor um
 * `logo-fundo-preto.png`, **sem referencia-lo em pagina nenhuma**, e mandou o
 * endereco do arquivo.
 *
 * O extrator de pagina nao acharia nunca: ele le o que o HTML DECLARA, e ali
 * continuava o logo antigo. Aceitar o endereco do arquivo custa estas poucas
 * linhas e cobre o caso em que a pessoa sabe exatamente qual imagem quer — que
 * e o caso de quem acabou de exportar o arquivo certo.
 *
 * Logo ou icone se decide pelo NOME: quem manda `.../favicon-512.png` esta
 * mandando um icone, e gravar isso como logo poria um quadrado na barra
 * lateral sem ninguem ter pedido.
 */
export function marcaDeUmaImagem(
  pagina: { bytes: Buffer; url: string }
): { logo: ArquivoDaMarca | null; icone: ArquivoDaMarca | null } | null {
  const ext = formatoRealDaImagem(pagina.bytes)
  if (!ext) return null

  const arquivo: ArquivoDaMarca = { origem: pagina.url, bytes: pagina.bytes, ext }
  const pareceIcone = /icon|favicon/i.test(new URL(pagina.url).pathname)
  return pareceIcone ? { logo: null, icone: arquivo } : { logo: arquivo, icone: null }
}

/**
 * Le o site e devolve o que achou. Nao grava nada — quem grava e a rota.
 *
 * Nunca lanca por causa do SITE: endereco que nao responde, HTML sem tag
 * nenhuma ou imagem que nao e imagem viram AVISO, e a tela mostra o que
 * faltou. O unico erro que sobe e o destino recusado, porque ali a pessoa
 * precisa saber que o endereco foi barrado de proposito, e nao que o site
 * esta fora do ar.
 */
export async function buscarMarcaDoSite(siteBruto: string): Promise<MarcaDoSite> {
  const site = normalizarSite(siteBruto)
  if (!site) throw new Error('Endereco de site invalido. Ex.: suaempresa.com.br')

  const avisos: string[] = []
  // O teto da IMAGEM, e nao o do HTML: o endereco pode apontar direto para um
  // arquivo (ver `marcaDeUmaImagem`), e o do logo da primeira empresa real tem
  // 535 KB. Pagina de verdade nao chega perto disso.
  const pagina = await buscar(site, LIMITE_IMAGEM)
  if (!pagina) {
    return {
      site,
      logo: null,
      icone: null,
      avisos: ['O site nao respondeu, ou respondeu algo que nao e uma pagina.'],
    }
  }

  // O endereco aponta para a IMAGEM, e nao para a pagina.
  const direta = marcaDeUmaImagem(pagina)
  if (direta) return { site, ...direta, avisos }

  const html = pagina.bytes.toString('utf8')
  const icone = await primeiraImagemValida(iconesDeclarados(html, pagina.url))
  const logo = await primeiraImagemValida(logosDeclarados(html, pagina.url))

  if (!icone) avisos.push('Nao achei icone quadrado no site (link rel="icon" em PNG, JPG ou WebP).')
  if (!logo) avisos.push('Nao achei logo no site (imagem com "logo" no nome).')

  return { site, logo, icone, avisos }
}
