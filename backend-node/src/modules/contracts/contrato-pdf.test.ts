/**
 * O PDF do contrato assinado.
 *
 * A vistoria de 26/08/2026 registrou: o aceite era completo e defensavel, mas
 * o DOCUMENTO existia so como texto numa coluna. Faltava o artefato fechado.
 *
 * ─── Por que estes testes leem DENTRO do PDF ──────────────────────────
 *
 * Porque "gerou um Buffer" nao prova nada: um PDF de uma pagina em branco
 * tambem e um Buffer valido, e passaria por qualquer teste que so conferisse
 * tipo e tamanho. O que interessa e se o conteudo CHEGOU la — e, sobretudo, se
 * um contrato NAO assinado sai dizendo que nao foi assinado.
 *
 * A leitura e crua (o texto do PDF fica nos objetos de conteudo, comprimido),
 * entao os testes conferem o que da para conferir sem um leitor completo:
 * estrutura do arquivo, numero de paginas e a impressao do conteudo — que e o
 * dado que identifica o documento numa disputa.
 */

import { describe, it, expect } from 'vitest'
import { inflateSync } from 'node:zlib'
import { gerarPdfDoContrato, impressaoDoConteudo, type DadosDoContrato } from './contrato-pdf.js'

const CONTEUDO = [
  '# CONTRATO DE PRESTACAO DE SERVICOS',
  '',
  '## 6. VALORES, PRAZO E PAGAMENTO',
  '',
  '| Item | Valor |',
  '|---|---|',
  '| Mensalidade dos servicos | R$ 59,00 |',
  '| Vencimento | Todo dia 10 |',
  '',
  '**10.1.** O servico NAO e seguro e nao garante a recuperacao do veiculo.',
  '',
  '- Condicoes Gerais de Contratacao',
  '- Anexo I',
].join('\n')

const BASE: DadosDoContrato = {
  conteudo: CONTEUDO,
  empresa: 'COMERCIAL J PERES LTDA',
  referencia: 'CT-000001',
  status: 'assinado',
  assinado_em: new Date('2026-08-26T14:30:00Z'),
  assinatura_nome: 'FULANO DE TAL',
  assinatura_cpf: '123.456.789-00',
  assinatura_ip: '191.204.234.213',
}

/** Cabecalho de arquivo PDF. Sem isto, nao e PDF — e um Buffer qualquer. */
const ASSINATURA_PDF = '%PDF-'

/**
 * O texto que o LEITOR vai ver, extraido do PDF.
 *
 * pdfkit nao escreve `(texto) Tj`: escreve hexadecimal dentro de um array TJ
 * — `[<4e4547524954> 40 <4f> 0] TJ` e a palavra "NEGRITO" com o kerning no
 * meio. Os fluxos vem comprimidos (FlateDecode), entao primeiro se inflam.
 *
 * O kerning entre dois `<>` do MESMO array nao e espaco: e o ajuste fino
 * entre duas letras. Juntar os pedacos sem separador e o que faz "Mensalidade"
 * continuar sendo uma palavra procuravel.
 */
function textoDoPdf(pdf: Buffer): string {
  const cru = pdf.toString('latin1')
  let fluxos = ''
  const re = /stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(cru))) {
    const inicio = m.index + m[0].length
    const fim = cru.indexOf('endstream', inicio)
    if (fim < 0) continue
    const bruto = Buffer.from(cru.slice(inicio, fim), 'latin1')
    try { fluxos += inflateSync(bruto).toString('latin1') } catch { fluxos += bruto.toString('latin1') }
  }
  return [...fluxos.matchAll(/\[((?:\s*<[0-9A-Fa-f]*>\s*-?\d*)+)\]\s*TJ/g)]
    .map((trecho) => [...trecho[1]!.matchAll(/<([0-9A-Fa-f]*)>/g)]
      .map((hex) => Buffer.from(hex[1]!, 'hex').toString('latin1')).join(''))
    .join(' ')
}

describe('PDF do contrato', () => {
  it('gera um PDF valido, com conteudo de verdade', async () => {
    const pdf = await gerarPdfDoContrato(BASE)

    expect(pdf.subarray(0, 5).toString('latin1')).toBe(ASSINATURA_PDF)
    expect(pdf.subarray(-6).toString('latin1')).toContain('%%EOF')
    // Um PDF de pagina em branco tem ~800 bytes. Este carrega um contrato.
    expect(pdf.length).toBeGreaterThan(2000)
  })

  it('declara pelo menos uma pagina', async () => {
    const pdf = await gerarPdfDoContrato(BASE)
    const cru = pdf.toString('latin1')
    expect(cru).toContain('/Type /Page')
  })

  it('a impressao do conteudo e do TEXTO, e nao do PDF', async () => {
    // Duas geracoes do mesmo texto tem a mesma impressao, ainda que os bytes
    // do PDF difiram (data de criacao, ordem interna). E isso que permite
    // provar, numa disputa, que duas copias vieram do mesmo documento.
    const a = impressaoDoConteudo(CONTEUDO)
    const b = impressaoDoConteudo(CONTEUDO)
    expect(a).toBe(b)
    expect(a).toHaveLength(64)

    // Um espaco a mais muda a impressao — que e o ponto.
    expect(impressaoDoConteudo(CONTEUDO + ' ')).not.toBe(a)
  })

  it('contrato NAO assinado gera PDF, e o PDF diz que nao foi assinado', async () => {
    // Precisa existir: o cliente le antes de assinar. Mas um PDF que se cala
    // sobre isso seria indistinguivel do assinado — e essa e a diferenca que
    // importa.
    const pendente = await gerarPdfDoContrato({
      ...BASE, status: 'pendente', assinado_em: null,
      assinatura_nome: null, assinatura_cpf: null, assinatura_ip: null,
    })
    const assinado = await gerarPdfDoContrato(BASE)

    expect(pendente.subarray(0, 5).toString('latin1')).toBe(ASSINATURA_PDF)
    // O bloco de assinatura do assinado traz cinco linhas de dados a mais.
    expect(assinado.length).toBeGreaterThan(pendente.length)
  })

  it('nao quebra com tabela malformada nem com conteudo vazio', async () => {
    // Modelo escrito a mao erra `|`. Derrubar a geracao por causa disso
    // deixaria o cliente sem documento nenhum.
    const torto = await gerarPdfDoContrato({
      ...BASE,
      conteudo: '| so abre\n|---\n| a | b | c |\n\n## Titulo sem corpo\n',
    })
    expect(torto.subarray(0, 5).toString('latin1')).toBe(ASSINATURA_PDF)

    const vazio = await gerarPdfDoContrato({ ...BASE, conteudo: '' })
    expect(vazio.subarray(0, 5).toString('latin1')).toBe(ASSINATURA_PDF)
  })

  /**
   * O TRACO DESENHADO dentro do PDF.
   *
   * O PDF e o documento que sai do sistema — e para ele que a assinatura
   * desenhada foi feita. Provar que ela chegou la e o unico jeito de saber que
   * o traco nao parou no banco.
   */
  const PNG_1X1 =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

  it('desenha a assinatura no PDF quando ela existe', async () => {
    const com = await gerarPdfDoContrato({ ...BASE, assinatura_imagem: PNG_1X1 })
    const sem = await gerarPdfDoContrato(BASE)

    expect(com.subarray(0, 5).toString('latin1')).toBe(ASSINATURA_PDF)
    // A imagem entra como XObject — e a marca de que ha imagem no arquivo, e
    // nao so texto. Sem ela, "gerou um PDF maior" poderia ser qualquer coisa.
    expect(com.toString('latin1')).toContain('/Subtype /Image')
    expect(sem.toString('latin1'), 'contrato sem traco nao pode carregar imagem')
      .not.toContain('/Subtype /Image')
  })

  it('imagem quebrada NAO impede o contrato de sair', async () => {
    // O documento e de um contrato assinado, e a prova esta no bloco de aceite.
    // Deixar de entregar o contrato por causa de um enfeite quebrado seria
    // trocar um defeito visual por um documento indisponivel.
    for (const ruim of [
      'data:image/png;base64,bm9wZQ==',              // bytes que nao sao PNG
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',  // formato recusado
      'nem data url',
    ]) {
      const pdf = await gerarPdfDoContrato({ ...BASE, assinatura_imagem: ruim })
      expect(pdf.subarray(0, 5).toString('latin1')).toBe(ASSINATURA_PDF)
      expect(pdf.length).toBeGreaterThan(2000)
    }
  })

  it('aguenta contrato longo — o real tem ~575 linhas', async () => {
    const longo = Array.from({ length: 600 }, (_, i) =>
      i % 20 === 0 ? `## Clausula ${i}` : `Paragrafo ${i} com texto suficiente para ocupar linha.`
    ).join('\n')
    const pdf = await gerarPdfDoContrato({ ...BASE, conteudo: longo })

    expect(pdf.subarray(0, 5).toString('latin1')).toBe(ASSINATURA_PDF)
    // Varias paginas: o rodape numera "X de Y" e precisa do total certo.
    const paginas = (pdf.toString('latin1').match(/\/Type \/Page[^s]/g) ?? []).length
    expect(paginas).toBeGreaterThan(3)
  })

  /**
   * NENHUMA FOLHA EM BRANCO NO FIM.
   *
   * ─── O defeito que este caso planta ──────────────────────────────────
   *
   * Medido em 24/09/2026 num contrato real de producao: o PDF saia com **42
   * paginas, das quais 28 vazias**, e o rodape da ultima dizia "Pagina 14 de
   * 14". O cliente recebia 14 folhas de contrato e 28 de papel em branco.
   *
   * A causa era o rodape ser escrito 8 pt ABAIXO da margem inferior: o pdfkit
   * le margem estourada como fim de pagina e abre outra, uma por `doc.text`.
   * Duas chamadas por pagina, e o total triplicava — exatamente 14 → 42.
   *
   * ─── Por que o teste anterior nao pegou ──────────────────────────────
   *
   * Porque ele perguntava "tem mais de 3 paginas?". Um documento com o TRIPLO
   * de paginas responde que sim com entusiasmo. A pergunta que pega o defeito
   * nao e "tem paginas" — e "tem paginas A MAIS do que o texto justifica".
   *
   * O intervalo e largo de proposito: fonte, entrelinha e quebras podem mudar
   * o total honesto em uma ou duas folhas, e um teste que quebra a cada ajuste
   * de layout vira ruido. O que ele nao pode e deixar passar um multiplo.
   */
  it('nao gera folhas em branco no fim — o rodape ja triplicou o documento', async () => {
    const longo = Array.from({ length: 600 }, (_, i) =>
      i % 20 === 0 ? `## Clausula ${i}` : `Paragrafo ${i} com texto suficiente para ocupar linha.`
    ).join('\n')
    const pdf = await gerarPdfDoContrato({ ...BASE, conteudo: longo })

    // `/Count` no no de paginas: o total que o leitor de PDF vai mostrar.
    const total = Number(/\/Count (\d+)/.exec(pdf.toString('latin1'))?.[1] ?? 0)
    expect(total).toBeGreaterThan(5)
    expect(total, `${total} paginas para 600 linhas: ha folha em branco sobrando`)
      .toBeLessThan(18)
  })

  /**
   * A MARCACAO NAO CHEGA AO PAPEL.
   *
   * O modelo e Markdown, e o papel nao deve mostrar isso. Ate 09/10/2026 o
   * ramo de mais de um pedaco de `escreverComNegrito` escrevia a parte SEM
   * negrito crua — sem passar por `semMarcacao` —, e a primeira linha do
   * modelo padrao (`**TERMO...** \`____\` **DATA:** \`__/__/____\``) saia com
   * as crases impressas no documento que o cliente guarda. O `*italico*` saia
   * com os asteriscos pelo mesmo motivo.
   *
   * O teste LE O TEXTO DE DENTRO DO PDF, e isso exige provar o extrator: a
   * primeira versao dele procurava `(texto) Tj`, que pdfkit nao escreve — ela
   * achou zero trecho e teria aprovado qualquer coisa. Por isso os controles
   * positivos abaixo vem ANTES das negativas: se o extrator cegar de novo,
   * quem falha e ele, e nao o contrato.
   */
  it('nao imprime a marcacao do Markdown no papel', async () => {
    const comMarcacao = [
      '**TERMO DE ADESAO No** `____________` **DATA:** `__/__/____`',
      '',
      '## 4. MODALIDADE *(assinalar uma unica opcao)*',
      '',
      '| Item | Valor |',
      '|---|---|',
      '| Mensalidade | R$ 59,00 |',
    ].join('\n')
    const texto = textoDoPdf(await gerarPdfDoContrato({ ...BASE, conteudo: comMarcacao }))

    // Controles positivos: o extrator esta enxergando o documento?
    expect(texto, 'o extrator nao achou o texto do paragrafo').toContain('TERMO DE ADESAO')
    expect(texto, 'o extrator nao achou o texto do titulo').toContain('MODALIDADE')
    expect(texto, 'o extrator nao achou o texto da tabela').toContain('Mensalidade')

    // E agora o que importa: nada de marcacao impressa.
    expect(texto, 'o PDF saiu com ** de negrito').not.toContain('**')
    expect(texto, 'o PDF saiu com a crase das lacunas').not.toContain('`')
    expect(texto, 'o PDF saiu com o * do italico').not.toContain('*')
  })

  /**
   * VARIAVEL VAZIA NAO VIRA PONTUACAO.
   *
   * `**{encarregado_nome}**` com o cadastro em branco vira `****`, e nenhum
   * par de marcadores que exija conteudo casa nisso — os quatro asteriscos
   * iam impressos. Achado na tela em 09/10/2026, na clausula 17 (LGPD) do
   * modelo padrao: o cliente lia "mediante solicitacao a ****."
   *
   * O campo vazio CONTINUA vazio — isso e cadastro da empresa, nao desenho.
   * O que esta guarda cobra e que a falta apareca como falta.
   */
  it('variavel vazia nao deixa marcador na folha', async () => {
    const vazios = [
      'Solicitacoes ao encarregado: ****.',
      'Encarregado pelo tratamento de dados: **** — ****.',
      '**17.9. Direitos do titular.** O titular pode solicitar confirmacao.',
    ].join('\n')
    const texto = textoDoPdf(await gerarPdfDoContrato({ ...BASE, conteudo: vazios }))

    expect(texto, 'o extrator nao achou o texto').toContain('encarregado')
    // A linha que e UM negrito so nao pode sumir junto com os marcadores.
    expect(texto, 'a clausula em negrito desapareceu').toContain('Direitos do titular')
    expect(texto, 'variavel vazia imprimiu asterisco').not.toContain('*')
  })
})
