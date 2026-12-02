import { describe, it, expect } from 'vitest'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { codigoDe } from '../../test-support/sem-comentarios.js'
import { GATEWAYS, type CampoDeCredencial } from './registro.js'

/**
 * GATEWAY QUE DECIDE O AMBIENTE PELA URL TEM DE PEDIR A URL NA TELA.
 *
 * ─── O defeito que isto impede, achado em 15/09/2026 ─────────────────
 *
 * O dono trouxe a credencial de producao da Cora e a pergunta natural foi
 * "da para testar sem cobrar ninguem?". A resposta era NAO, e por um motivo
 * que nenhuma tela dizia.
 *
 * `carregarConfigCora` decide o ambiente assim:
 *
 *     const url = (integ.url ?? '').trim()
 *     stage: url.toLowerCase().includes('stage')
 *
 * Ou seja: **coluna em branco significa PRODUCAO**. E `registro.credenciais`
 * da Cora declarava tres campos — Client ID, certificado e chave —, sem `url`.
 * Como a tela de Cobrancas monta o formulario a partir dessa lista (v6.8.47) e
 * `credencial-do-tenant.ts` **recusa campo fora da declaracao**, nao havia
 * caminho nenhum, por tela, para gravar a URL de stage.
 *
 * O efeito e o pior que um gateway pode ter: a pessoa cola a credencial, clica
 * em emitir para conferir se funciona, e **a cobranca sai de verdade** —
 * contra o CPF que estiver no cadastro, com boleto registrado no banco e link
 * vivo. Nada quebra, nada avisa, e desfazer exige cancelar no gateway.
 *
 * O `inter` estava igual, pelo mesmo caminho: `sandbox` sai de `integ.url` e o
 * campo nao era pedido. Os dois ficaram de fora em 11/09/2026, no dia em que
 * os cinco gateways ganharam tela — `asaas` e `efi` declararam `url`, `cora` e
 * `inter` nao, e a divergencia nao produz erro em lugar nenhum.
 *
 * ─── Por que a guarda le o CARREGADOR, e nao uma lista minha ─────────
 *
 * Porque uma lista escrita a mao aqui seria uma terceira copia do mesmo fato,
 * e copia contra copia concorda quando as duas esquecem o mesmo gateway — foi
 * exatamente assim que o numero do endereco da empresa passou por cinco testes
 * verdes na v6.8.50. A pergunta e feita ao codigo que DECIDE: se o carregador
 * de credencial deriva uma bandeira de ambiente da coluna `url`, entao a tela
 * tem de oferecer aquele campo. Gateway novo nasce coberto.
 *
 * ─── O que ela de proposito NAO cobra ────────────────────────────────
 *
 * O Mercado Pago le `integ.url` tambem, e **nao** e cobrado: ali a url so
 * substitui a base, e quem separa teste de producao e a propria credencial (o
 * prefixo `TEST-`), como o proprio `ajuda` do campo diz. Exigir url dele seria
 * pedir ao operador um campo que nao muda nada — e campo que nao muda nada e o
 * comeco de "configurei e nao fez efeito", a familia de defeito mais cara
 * deste projeto.
 */

/** As bandeiras de ambiente que os carregadores derivam da coluna `url`. */
const BANDEIRAS_DE_AMBIENTE = ['stage', 'sandbox', 'homologacao'] as const

const RAIZ_BILLING = join(process.cwd(), 'src', 'services', 'billing')

/** Todo arquivo `.ts` de producao sob `services/billing`, inclusive em subpasta. */
function arquivosDeBilling(dir = RAIZ_BILLING, prefixo = 'src/services/billing'): string[] {
  const achados: string[] = []
  for (const nome of readdirSync(dir)) {
    const cheio = join(dir, nome)
    if (statSync(cheio).isDirectory()) {
      achados.push(...arquivosDeBilling(cheio, `${prefixo}/${nome}`))
      continue
    }
    if (!nome.endsWith('.ts') || nome.endsWith('.test.ts')) continue
    achados.push(`${prefixo}/${nome}`)
  }
  return achados
}

/**
 * O arquivo lê a coluna `url` E deriva dela uma bandeira de ambiente?
 *
 * As duas condicoes juntas, e nao cada uma por si: ler a url sem bandeira e o
 * caso do Mercado Pago (so troca a base), e uma bandeira sem a url seria
 * ambiente decidido por outra coisa — que nao e o que esta guarda cobra.
 */
function decideAmbientePelaUrl(codigo: string): boolean {
  if (!/integ\.url/.test(codigo)) return false
  return BANDEIRAS_DE_AMBIENTE.some((b) => new RegExp(`\\b${b}\\s*:`).test(codigo))
}

/** Quais gateways do registro decidem ambiente pela url, segundo o codigo. */
function gatewaysQueDecidemPelaUrl(): string[] {
  const chaves = GATEWAYS.map((g) => g.chave)
  const decidem = new Set<string>()

  for (const relativo of arquivosDeBilling()) {
    const codigo = codigoDe(relativo)
    if (!decideAmbientePelaUrl(codigo)) continue

    // O dono do arquivo sai do CAMINHO: `cora/cora-config.ts` e da Cora,
    // `asaas-gateway.ts` e do Asaas. Casar pelo nome do arquivo evita uma
    // tabela de-para que envelheceria junto com a pasta.
    const dono = chaves.find((c) => relativo.toLowerCase().includes(c))
    if (dono) decidem.add(dono)
  }

  return [...decidem].sort()
}

/** A regra, aplicavel a qualquer lista de campos — e nao so a de hoje. */
function faltaOCampoUrl(credenciais: readonly CampoDeCredencial[]): boolean {
  return !credenciais.some((c) => c.campo === 'url')
}

/** Quem decide ambiente pela url e nao pede a url — a lista que tem de estar vazia. */
function gatewaysSemCampoUrl(chaves: readonly string[]): string[] {
  const faltando: string[] = []
  for (const chave of chaves) {
    const g = GATEWAYS.find((x) => x.chave === chave)
    if (g && faltaOCampoUrl(g.credenciais)) faltando.push(chave)
  }
  return faltando
}

describe('o ambiente do gateway precisa ser escolhivel pela tela', () => {
  // ─── A COLHEITA VEM ANTES DO RESULTADO ───────────────────────────
  // Guarda que varre zero arquivo tem o mesmo verde de guarda satisfeita, e
  // neste projeto isso ja aconteceu cinco vezes. Antes de afirmar qualquer
  // coisa sobre as listas, prove que o detector enxerga.
  it('varre os arquivos de billing e encontra os carregadores conhecidos', () => {
    const arquivos = arquivosDeBilling()
    expect(arquivos.length).toBeGreaterThan(10)
    expect(arquivos).toContain('src/services/billing/cora/cora-config.ts')
    expect(arquivos).toContain('src/services/billing/asaas-gateway.ts')
  })

  it('reconhece cora e inter como gateways que decidem ambiente pela url', () => {
    const decidem = gatewaysQueDecidemPelaUrl()
    expect(decidem).toContain('cora')
    expect(decidem).toContain('inter')
  })

  it('NAO acusa o mercadopago, que le a url sem decidir ambiente por ela', () => {
    // Este e o teste que prova que o detector discrimina. Sem ele, um detector
    // que dissesse "sim" para tudo passaria nos dois de cima.
    expect(gatewaysQueDecidemPelaUrl()).not.toContain('mercadopago')
  })

  it('todo gateway que decide ambiente pela url declara o campo url', () => {
    const decidem = gatewaysQueDecidemPelaUrl()
    expect(decidem.length).toBeGreaterThan(0)

    const semCampo = gatewaysSemCampoUrl(decidem)

    expect(
      semCampo,
      `${semCampo.join(', ')}: o carregador decide o ambiente pela coluna url e a tela nao pede esse campo. ` +
        `Coluna em branco vale PRODUCAO, entao a primeira cobranca de teste sai de verdade. ` +
        `Declare { campo: 'url' } em registro.credenciais desse gateway.`
    ).toEqual([])
  })

  it('a url e campo aberto, e nunca segredo', () => {
    // Segredo nao volta para a tela (`prepararParaEdicao`), entao a URL viraria
    // um campo que o operador nao consegue conferir nem corrigir — e ela e
    // justamente o que ele precisa LER para saber em que ambiente esta.
    for (const g of GATEWAYS) {
      const url = g.credenciais.find((c) => c.campo === 'url')
      if (url) expect(url.segredo, `${g.chave}: url nao pode ser segredo`).toBe(false)
    }
  })

  it('a ajuda do campo url avisa que em branco significa producao', () => {
    // O campo sozinho nao basta: quem nunca viu este codigo nao tem como
    // adivinhar que deixar em branco cobra de verdade. O aviso e metade da
    // correcao.
    for (const g of GATEWAYS) {
      const url = g.credenciais.find((c) => c.campo === 'url')
      if (!url) continue
      expect(
        (url.ajuda ?? '').toLowerCase(),
        `${g.chave}: a ajuda do campo url precisa dizer o que acontece com ele em branco`
      ).toContain('produ')
    }
  })

  // ─── A PROVA DE QUE ELA REPROVA ──────────────────────────────────
  it('reprova a lista de campos que a Cora tinha antes de 15/09/2026', () => {
    const comoEra: CampoDeCredencial[] = [
      { campo: 'api_key', rotulo: 'Client ID', segredo: false },
      { campo: 'api_secret', rotulo: 'Certificado (PEM)', segredo: true },
      { campo: 'token', rotulo: 'Chave privada (PEM)', segredo: true },
    ]
    expect(faltaOCampoUrl(comoEra)).toBe(true)

    const cora = GATEWAYS.find((g) => g.chave === 'cora')!
    expect(faltaOCampoUrl(cora.credenciais)).toBe(false)
  })
})
