/**
 * O painel nao guarda a propria lista de gateways de cobranca.
 *
 * ─── O defeito que originou esta guarda (11/09/2026) ──────────────────
 *
 * `Tenants.jsx` trazia a lista escrita a mao, com TRES opcoes:
 *
 *     { value: 'asaas',       label: 'Asaas' }
 *     { value: 'mercadopago', label: 'MercadoPago' }
 *     { value: 'paytrackmax', label: 'PayTrackMax' }
 *
 * O registro (`services/billing/registro.ts`) tem CINCO, e nenhum se chama
 * `paytrackmax`. As duas listas divergiram nos DOIS sentidos ao mesmo tempo:
 *
 *   - Efi, Cora e Inter tinham adaptador escrito, ligado e testado desde
 *     23/08/2026 e **nao eram escolhiveis por tela nenhuma**;
 *   - `paytrackmax` era escolhivel e nao existe: quem escolhesse recebia
 *     `Gateway "paytrackmax" nao existe no RASTOR` — uma recusa sobre a opcao
 *     que o proprio painel acabou de oferecer, com cara de defeito do sistema.
 *
 * Nada quebrava: o `select` tinha opcoes plausiveis, o valor gravava, e o erro
 * so aparecia na hora de emitir. Por isso a guarda e de TEXTO — nenhum teste
 * de comportamento reprova uma lista desatualizada.
 *
 * ─── O que ela afirma ─────────────────────────────────────────────────
 *
 * Nenhum arquivo do painel monta uma lista propria: um arquivo pode citar UM
 * gateway (a tela de Integracoes mostra a origem da credencial do Asaas), mas
 * dois ou mais literais no mesmo arquivo e o comeco de uma segunda lista.
 *
 * E as chaves vem do REGISTRO, e nao copiadas para ca: uma guarda com a propria
 * copia da lista envelheceria exatamente como o painel envelheceu.
 *
 * Como as outras guardas de texto deste projeto, afirma sobre a COLHEITA antes
 * do resultado — guarda que varre zero arquivo tem o mesmo verde de guarda
 * satisfeita, e ja nasceu cega quatro vezes aqui.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { semComentarios } from '../test-support/sem-comentarios.js'
import { CHAVES_DE_GATEWAY } from '../services/billing/registro.js'

const PAINEL = join(process.cwd(), '..', 'frontend', 'src')

/** Todo `.jsx`/`.js` do painel, recursivamente. */
function arquivosDoPainel(pasta: string = PAINEL): string[] {
  const achados: string[] = []
  for (const entrada of readdirSync(pasta, { withFileTypes: true })) {
    const caminho = join(pasta, entrada.name)
    if (entrada.isDirectory()) achados.push(...arquivosDoPainel(caminho))
    else if (/\.(jsx?|tsx?)$/.test(entrada.name)) achados.push(caminho)
  }
  return achados
}

/**
 * Quais chaves de gateway aparecem como LITERAL de string neste codigo.
 *
 * Exige as aspas de proposito: sem elas, `inter` casaria dentro de
 * `interval`, `interno` e `setInterval` — e a guarda acusaria meio painel.
 */
function chavesCitadas(codigo: string): string[] {
  const limpo = semComentarios(codigo)
  return CHAVES_DE_GATEWAY.filter((chave) =>
    new RegExp(`['"\`]${chave}['"\`]`).test(limpo)
  )
}

/** O bloco exato que existia em `Tenants.jsx` ate 11/09/2026. */
const DEFEITO_ORIGINAL = `
  { key: 'integ_billing_tipo', label: 'Gateway', type: 'select', options: [
    { value: '', label: 'Nenhum' },
    { value: 'asaas', label: 'Asaas' },
    { value: 'mercadopago', label: 'MercadoPago' },
    { value: 'paytrackmax', label: 'PayTrackMax' },
  ]},
`

describe('o painel nao guarda a propria lista de gateways', () => {
  it('a colheita existe — ha arquivos do painel, e o componente do gateway esta entre eles', () => {
    expect(existsSync(PAINEL), 'frontend/src nao encontrado').toBe(true)

    const arquivos = arquivosDoPainel()
    expect(arquivos.length).toBeGreaterThan(50)

    // O arquivo que resolveu o defeito TEM de estar sendo varrido. Sem esta
    // linha, renomea-lo faria a guarda seguir verde varrendo os outros.
    expect(
      arquivos.some((a) => a.endsWith('GatewayDeCobranca.jsx')),
      'o componente que substituiu a lista escrita a mao sumiu do painel'
    ).toBe(true)
  })

  it('a guarda enxerga — o bloco que existia em Tenants.jsx e reprovado', () => {
    // Sem isto, "0 problemas" seria indistinguivel de "nao sei olhar".
    expect(chavesCitadas(DEFEITO_ORIGINAL).length).toBeGreaterThanOrEqual(2)
  })

  it('o defeito nao volta: nenhum arquivo do painel cita dois gateways', () => {
    const culpados = arquivosDoPainel()
      .map((caminho) => ({ caminho, chaves: chavesCitadas(readFileSync(caminho, 'utf8')) }))
      .filter((a) => a.chaves.length >= 2)

    expect(
      culpados.map((c) => `${c.caminho} cita ${c.chaves.join(', ')}`),
      'lista de gateways escrita a mao no painel — ela diverge do registro, e ja divergiu'
    ).toEqual([])
  })

  it('o gateway fantasma nao volta: o painel nao oferece paytrackmax', () => {
    // Nao esta no registro, entao `chavesCitadas` nunca o veria. Ele merece
    // linha propria porque foi ELE que chegou a producao sendo escolhivel.
    const culpados = arquivosDoPainel().filter((caminho) =>
      /['"`]paytrackmax['"`]/.test(semComentarios(readFileSync(caminho, 'utf8')))
    )
    expect(culpados, 'paytrackmax nao existe em `registro.ts` e nao pode ser oferecido').toEqual([])
  })

  it('a lista chega do backend: o componente pede o catalogo em vez de declara-lo', () => {
    const componente = semComentarios(
      readFileSync(join(PAINEL, 'components', 'GatewayDeCobranca.jsx'), 'utf8')
    )
    expect(componente).toMatch(/disponiveis/)
    expect(chavesCitadas(componente), 'o componente voltou a declarar gateways').toEqual([])
  })
})
