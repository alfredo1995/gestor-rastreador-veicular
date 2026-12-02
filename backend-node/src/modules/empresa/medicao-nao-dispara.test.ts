import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * OS CODIGOS DE MEDICAO SAO ANOTACAO — e o rotulo tem de continuar dizendo isso.
 *
 * ─── O defeito ────────────────────────────────────────────────────────
 *
 * `google_analytics_id`, `google_tag_manager_id` e `facebook_pixel_id` estao
 * no cadastro da empresa, salvam, e a secao "Marketing" os chamava de
 * "rastreadores de audiencia do site e do portal do cliente". Medido em
 * 01/10/2026: nao havia `gtag`, `fbq` nem GTM em pagina nenhuma — nem no
 * painel, nem no portal, nem na landing de indicacao. Campo que salva com
 * sucesso parece campo que funciona, e nao havia como o operador descobrir.
 *
 * ─── Por que `parametros-lidos.test.ts` nao pegou ─────────────────────
 *
 * Aquela guarda exige que a chave apareca em ALGUM arquivo fora do catalogo.
 * As tres aparecem — na lista `ALLOWED` de `settings.routes.ts`, que e o
 * permissivo do PUT. Ou seja: a guarda foi satisfeita por uma lista de
 * permissao, e nao por alguem USANDO o valor. Ela mesma avisa que e "grosseira
 * de proposito"; este arquivo e a parte fina que faltava.
 *
 * ─── Por que o certo nao foi "injetar o script" ───────────────────────
 *
 * A CSP do painel e `script-src 'self'`, e isso e carga: o token da sessao
 * vive em `localStorage`, entao qualquer script de terceiro na origem do
 * painel o le. Ver `docker/nginx/conf.d/snippets/seguranca.conf`.
 *
 * Restringir a CSP por CAMINHO nao contem o risco, porque `localStorage` e por
 * ORIGEM: liberar GTM so em `/portal/indique/` deixaria o script de terceiro
 * rodando na mesma origem que guarda o token de quem esta logado — basta um
 * operador abrir um link de indicacao da propria empresa.
 *
 * Medir audiencia aqui custa, portanto, aceitar que um terceiro possa ler a
 * sessao de todo mundo. Isso e decisao do dono, nao ajuste de campo.
 *
 * ─── O que esta guarda faz, exatamente ────────────────────────────────
 *
 * Amarra as duas pontas para que nao possam divergir em silencio:
 *
 *   1. Se alguem IMPLEMENTAR a medicao (gtag/fbq/GTM no frontend), o teste
 *      reprova — e obriga a tirar "anotacao" do rotulo, que passaria a mentir
 *      ao contrario.
 *   2. Se alguem tirar "anotacao" do rotulo SEM implementar, reprova tambem.
 *
 * Qualquer das duas direcoes e trabalho legitimo. O que nao pode e uma andar
 * sem a outra.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_REPO = path.resolve(AQUI, '../../../..')
const FRONTEND = path.join(RAIZ_REPO, 'frontend', 'src')
const CATALOGO = path.join(AQUI, 'empresa.catalogo.ts')

/** As tres chaves que o catalogo guarda e ninguem dispara. */
const CHAVES = ['google_analytics_id', 'google_tag_manager_id', 'facebook_pixel_id']

/**
 * O que, no frontend, significaria "a medicao foi implementada".
 *
 * Nomes de API, nao de host: quem implementa chama `gtag(`, `fbq(` ou empurra
 * no `dataLayer`. Procurar `googletagmanager.com` acharia so o `<script src>`,
 * e deixaria passar uma implementacao que monte a URL por concatenacao.
 */
const SINAIS_DE_MEDICAO = [
  /\bgtag\s*\(/,
  /\bfbq\s*\(/,
  /\bdataLayer\b/,
  /googletagmanager\.com/,
  /connect\.facebook\.net/,
]

function arquivosDoFrontend(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) arquivosDoFrontend(p, acc)
    else if (/\.(jsx?|tsx?)$/.test(e.name)) acc.push(p)
  }
  return acc
}

describe('codigos de medicao: anotacao, e o rotulo diz', () => {
  /**
   * Afirma sobre a COLHEITA antes do resultado: varredura que nao achou
   * arquivo nenhum passaria por "nao ha medicao" justamente quando o caminho
   * esta errado. Ver [[vigia-que-mede-o-proprio-carimbo]].
   */
  it('a varredura encontrou o frontend', () => {
    const achados = arquivosDoFrontend(FRONTEND)
    expect(achados.length, `nao achei fontes em ${FRONTEND}`).toBeGreaterThan(50)
  })

  it('nenhuma pagina do frontend dispara GA, GTM ou Pixel', () => {
    const culpados: string[] = []
    for (const arq of arquivosDoFrontend(FRONTEND)) {
      const src = fs.readFileSync(arq, 'utf8')
      for (const sinal of SINAIS_DE_MEDICAO) {
        if (sinal.test(src)) culpados.push(`${path.relative(RAIZ_REPO, arq)} (${sinal.source})`)
      }
    }
    expect(
      culpados,
      'a medicao foi implementada: tire "anotacao" do rotulo e da descricao em ' +
      'empresa.catalogo.ts, e confira a CSP em docker/nginx (script-src \'self\')'
    ).toEqual([])
  })

  it('o catalogo chama os tres de anotacao', () => {
    const src = fs.readFileSync(CATALOGO, 'utf8')
    for (const chave of CHAVES) {
      const i = src.indexOf(`chave: '${chave}'`)
      expect(i, `${chave} saiu do catalogo`).toBeGreaterThan(-1)
      // O rotulo vem depois da chave, na mesma linha do objeto do campo.
      const linha = src.slice(i, src.indexOf('\n', i))
      expect(linha, `${chave} precisa dizer "anotação" no rotulo enquanto nada o dispara`)
        .toContain('anotação')
    }
  })
})
