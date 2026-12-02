import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * OS CABECALHOS DE SEGURANCA PRECISAM ALCANCAR O QUE O NAVEGADOR PEDE.
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 * O vhost do container declarava `X-Content-Type-Options`, `X-Frame-Options`,
 * `Referrer-Policy` e `Permissions-Policy` no nivel `server`, o que da a
 * impressao de valerem para o site inteiro. Nao valiam, por causa de uma regra
 * do nginx que nao perdoa:
 *
 *   "These directives are inherited from the previous configuration level
 *    IF AND ONLY IF there are no add_header directives defined on the
 *    current level."
 *
 * Quatro locations declaravam `add_header` proprio — todas por `Cache-Control`
 * — e com isso DESCARTAVAM os quatro herdados:
 *
 *   location /            o index.html do painel
 *   location /assets/     o bundle do React
 *   location /uploads/    imagem enviada por usuario
 *   location = /sw.js     o service worker
 *
 * O efeito e o inverso do que a configuracao aparentava: o documento do painel
 * ia SEM `X-Frame-Options` (emoldurar o painel e roubar clique passava a ser
 * possivel) e `/uploads/` ia SEM `nosniff` — que e justamente onde ele mais
 * importa, porque e o unico caminho que serve conteudo vindo de fora. Os
 * cabecalhos so chegavam ao que ninguem pede: pagina de erro e `deny all`.
 *
 * ─── Por que um teste, e nao so a correcao ────────────────────────────
 * A correcao (um snippet incluido em cada location) e invisivel: quem
 * acrescentar amanha uma location com `expires` e `add_header Cache-Control`
 * reabre exatamente o mesmo buraco, sem nada quebrar e sem nada avisar. E o
 * tipo de defeito que so aparece quando alguem vai conferir cabecalho a mao —
 * e conferencia a mao nao acontece.
 *
 * Ele afirma sobre a COLHEITA antes do resultado: conta as locations lidas e
 * exige que as quatro conhecidas estejam entre elas. Guarda que varre zero
 * arquivo tem o mesmo verde de guarda satisfeita, e isso ja aconteceu quatro
 * vezes neste projeto.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')
const VHOST = path.join(RAIZ, 'docker', 'nginx', 'conf.d', 'rastor.conf')
const SNIPPET = path.join(RAIZ, 'docker', 'nginx', 'conf.d', 'snippets', 'seguranca.conf')

const INCLUDE = 'include /etc/nginx/conf.d/snippets/seguranca.conf;'

/** Uma location do vhost: o cabecalho dela e o corpo, sem comentarios. */
interface Location {
  cabecalho: string
  corpo: string
}

/**
 * Le as locations de um vhost.
 *
 * Sem parser de nginx: as locations deste arquivo nao aninham, entao casar do
 * `{` ate o `}` na coluna da abertura basta. Comentario sai ANTES da busca —
 * uma location comentada nao serve conteudo nenhum, e um `add_header` dentro
 * de comentario nao protege coisa alguma.
 */
function locationsDe(texto: string): Location[] {
  const semComentario = texto
    .split(/\r?\n/)
    .filter((l) => !/^\s*#/.test(l))
    .join('\n')

  const achadas: Location[] = []
  const re = /^(\s*location[^\n{]*)\{([\s\S]*?)^\s*\}/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(semComentario)) !== null) {
    achadas.push({ cabecalho: (m[1] ?? '').trim(), corpo: m[2] ?? '' })
  }
  return achadas
}

const vhost = fs.readFileSync(VHOST, 'utf8')
const snippet = fs.readFileSync(SNIPPET, 'utf8')
const locations = locationsDe(vhost)

describe('a colheita', () => {
  it('leu o vhost e achou as locations', () => {
    expect(locations.length).toBeGreaterThanOrEqual(8)
  })

  it('as quatro que causaram o defeito estao entre as lidas', () => {
    // Se um dia estes nomes mudarem, o teste falha e obriga a reler o vhost —
    // que e melhor do que passar verde sobre um arquivo que ele nao entende
    // mais.
    const alvos = ['location /uploads/ ', 'location = /sw.js ', 'location ~* ^/assets/', 'location /']
    for (const alvo of alvos) {
      const achou = locations.some((l) => (l.cabecalho + ' ').startsWith(alvo))
      expect(achou, `nao achei "${alvo}" no vhost`).toBe(true)
    }
  })
})

describe('cabecalhos de seguranca no vhost do container', () => {
  it('toda location com add_header proprio inclui o snippet', () => {
    const faltando = locations
      .filter((l) => /add_header/.test(l.corpo) && !l.corpo.includes(INCLUDE))
      // `/api/` e a excecao declarada: quem responde ali e o Node. Ver o teste
      // abaixo, que cobra o OUTRO lado da mesma regra.
      .filter((l) => !l.cabecalho.startsWith('location /api/'))
      .map((l) => l.cabecalho)

    expect(faltando, `estas locations descartam os cabecalhos herdados: ${faltando.join(', ')}`).toEqual([])
  })

  it('a API descarta o cabecalho que vem do Node, para nao sair em duplicidade', () => {
    // ─── O OUTRO SENTIDO DA MESMA REGRA ──────────────────────────────
    //
    // O teste acima cobre a location que tem `add_header` proprio e por isso
    // DESCARTA os herdados. Este cobre o inverso, que passou despercebido de
    // 05/09 a 08/09/2026: `location /api/` nao declara `add_header` nenhum,
    // entao HERDA os cinco do nivel `server` — ao lado dos que o `helmet` ja
    // mandou. O comentario do vhost afirmava justamente que isso nao
    // acontecia.
    //
    // Medido em producao, em `/api/health`:
    //
    //   x-frame-options: SAMEORIGIN                      (helmet)
    //   x-frame-options: SAMEORIGIN                      (nginx, herdado)
    //   referrer-policy: no-referrer                     (helmet)
    //   referrer-policy: strict-origin-when-cross-origin (nginx, herdado)
    //
    // A `Referrer-Policy` saia com valores CONFLITANTES, e vale a ultima: o
    // `no-referrer` do helmet — o mais rigoroso, e o certo para uma API — era
    // rebaixado em silencio pelo cabecalho do painel.
    //
    // `proxy_hide_header` descarta o que vem do Node e deixa so o do nginx,
    // fazendo do snippet a fonte unica de verdade para o site inteiro.
    const api = locations.find((l) => l.cabecalho.startsWith('location /api/'))
    expect(api, 'location /api/ sumiu do vhost').toBeDefined()

    // Exatamente os que o snippet declara E o helmet tambem manda. Os que so o
    // helmet manda (HSTS, X-DNS-Prefetch-Control) passam intactos: nao ha o
    // que duplicar neles.
    for (const cabecalho of ['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy']) {
      expect(
        api?.corpo ?? '',
        `location /api/ precisa de "proxy_hide_header ${cabecalho};" — sem ele o ` +
          'cabecalho sai duas vezes, uma do helmet e outra herdada do nivel server.',
      ).toMatch(new RegExp(`proxy_hide_header\\s+${cabecalho}\\s*;`, 'i'))
    }
  })

  it('a location que serve o painel inclui o snippet', () => {
    // A mais importante das quatro, afirmada em separado: e o DOCUMENTO, e e
    // sobre ele que CSP e X-Frame-Options agem.
    const painel = locations.find((l) => l.cabecalho.replace(/\s+/g, ' ') === 'location /')
    expect(painel, 'location / sumiu do vhost').toBeDefined()
    expect(painel?.corpo ?? '').toContain(INCLUDE)
  })

  it('a pasta de uploads inclui o snippet', () => {
    // O cabecalho vem sem o `{`, entao a comparacao e EXATA — `startsWith`
    // pegaria tambem `/uploads/payouts/` e `/uploads/ordens/`, que sao os dois
    // blocos de `deny all` e nao servem arquivo nenhum.
    const uploads = locations.find((l) => l.cabecalho.replace(/\s+/g, ' ') === 'location /uploads/')
    expect(uploads, 'location /uploads/ sumiu do vhost').toBeDefined()
    expect(uploads?.corpo ?? '').toContain(INCLUDE)
  })

  it('enxerga uma location que esqueca o include', () => {
    // A prova de que os testes acima nao passam por nao saber olhar. Sem isto,
    // "0 problemas" seria indistinguivel de "nao sei procurar".
    const plantado = [
      '    location /nova/ {',
      '        expires 1h;',
      '        add_header Cache-Control "public";',
      '    }',
      '',
    ].join('\n')

    const achadas = locationsDe(plantado)
    expect(achadas).toHaveLength(1)
    expect(/add_header/.test(achadas[0]?.corpo ?? '')).toBe(true)
    expect((achadas[0]?.corpo ?? '').includes(INCLUDE)).toBe(false)
  })
})

describe('o snippet', () => {
  const linhaDe = (nome: string): string | undefined =>
    snippet.split(/\r?\n/).find((l) => l.trim().startsWith(`add_header ${nome}`))

  it('declara os seis cabecalhos, sempre', () => {
    for (const h of [
      'X-Content-Type-Options',
      'X-Frame-Options',
      'Referrer-Policy',
      'Permissions-Policy',
      'Content-Security-Policy',
      // Entrou em 09/09/2026: o helmet ja mandava HSTS, mas so em `/api/` — e
      // `/api/` e a unica location que NAO inclui este snippet. O documento do
      // painel e o bundle iam sem HSTS sob HTTPS, deixando aberta a janela do
      // primeiro acesso em HTTP.
      'Strict-Transport-Security',
    ]) {
      const linha = linhaDe(h)
      expect(linha, `${h} nao esta no snippet`).toBeDefined()
      // `always` faz valer tambem em 403/404/502 — que e quando parte deles
      // mais serve.
      expect((linha ?? '').trim().endsWith('always;'), `${h} sem "always"`).toBe(true)
    }
  })

  it('o HSTS dura pelo menos um ano e nao entra na lista de preload', () => {
    const hsts = linhaDe('Strict-Transport-Security') ?? ''
    // max-age curto reabre a janela cedo demais; um ano e o piso recomendado.
    const maxAge = Number(/max-age=(\d+)/.exec(hsts)?.[1] ?? 0)
    expect(maxAge, 'HSTS com max-age menor que um ano').toBeGreaterThanOrEqual(31536000)
    // `preload` e irreversivel por meses e passaria a exigir HTTPS de TODO
    // subdominio futuro de rastor.com.br — decisao que nao se toma num snippet.
    expect(hsts, 'HSTS nao deve declarar preload').not.toContain('preload')
  })

  it('a CSP nao devolve com uma mao o que tira com a outra', () => {
    const csp = linhaDe('Content-Security-Policy') ?? ''
    const scriptSrc = /script-src ([^;"]*)/.exec(csp)?.[1] ?? ''
    expect(scriptSrc.trim().length, 'nao achei script-src na CSP').toBeGreaterThan(0)

    // `'unsafe-inline'` ou `'unsafe-eval'` em script-src anulam a politica
    // inteira: com qualquer um dos dois, um script injetado volta a executar e
    // o token em localStorage volta a poder ser levado embora. O build do Vite
    // nao precisa de nenhum dos dois — conferido no bundle de public/assets,
    // que nao tem script inline, `eval` nem `new Function`.
    expect(scriptSrc).not.toContain('unsafe-inline')
    expect(scriptSrc).not.toContain('unsafe-eval')

    // Sem estes dois a politica tem porta dos fundos conhecida: plugin
    // embutido, e `<base>` injetado redirecionando todo caminho relativo.
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
  })
})
