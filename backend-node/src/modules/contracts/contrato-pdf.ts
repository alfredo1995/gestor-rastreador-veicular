/**
 * O contrato assinado, fechado em PDF.
 *
 * ─── O buraco ────────────────────────────────────────────────────────
 *
 * A vistoria de 26/08/2026 registrou: o registro de aceite era completo e
 * defensavel — data, IP, nome e CPF do signatario —, mas o DOCUMENTO existia
 * apenas como texto numa coluna. Para uso juridico faltava o artefato fechado:
 * uma coisa que se anexa a um processo, se manda por e-mail, se imprime.
 *
 * ─── Por que gerado sob demanda, e nao guardado em disco ─────────────
 *
 * Porque `contracts.conteudo` JA E o retrato congelado: o texto e gravado com
 * as variaveis substituidas no momento da geracao e nunca mais muda. Guardar o
 * PDF ao lado criaria uma segunda copia da mesma verdade, que precisa de
 * backup proprio, entra na retencao da LGPD e pode divergir do texto se alguem
 * mexer numa e nao na outra.
 *
 * O preco dessa escolha e que duas geracoes poderiam sair diferentes se o
 * renderizador mudasse. Por isso o rodape carrega a **impressao SHA-256 do
 * conteudo**: qualquer copia do documento se prova vinda do mesmo texto, sem
 * depender de o PDF ser byte a byte identico. E o que se cita numa disputa.
 *
 * ─── Por que pdfkit, e nao um navegador sem tela ─────────────────────
 *
 * Escolha do dono em 26/08/2026. Puppeteer renderizaria HTML com CSS e daria
 * um resultado mais bonito, ao custo de ~150 MB de Chromium dentro de um
 * container que hoje tem 153 MB inteiro — e de um processo de navegador por
 * geracao. pdfkit e JS puro, sem binario nativo.
 *
 * ─── O que este renderizador cobre, e o que nao ──────────────────────
 *
 * O modelo e Markdown. Sao tratados: titulos, negrito, listas, separadores e
 * TABELAS — que nao sao enfeite, e onde moram mensalidade, vencimento e forma
 * de pagamento. Nao sao tratados: imagem, link e aninhamento profundo de
 * lista, que o modelo de contrato nao usa.
 */

import PDFDocument from 'pdfkit'
import { createHash } from 'node:crypto'
import { pngDaAssinatura } from './assinatura-desenhada.js'

export interface DadosDoContrato {
  /** Texto do contrato, com as variaveis ja substituidas. */
  conteudo: string
  empresa: string
  /** Identificador que aparece no cabecalho. */
  referencia: string
  status: string
  assinado_em?: Date | null
  assinatura_nome?: string | null
  assinatura_cpf?: string | null
  assinatura_ip?: string | null
  /**
   * O traco de proprio punho, em data URL de PNG, quando houve.
   *
   * ─── Por que ele entra no PDF, e nao so no banco ───────────────────
   *
   * Porque o PDF e o documento que sai daqui — e o que vai para o processo,
   * para o e-mail do cliente, para a mesa de quem vai discutir o contrato. Um
   * bloco de metadados prova tanto quanto antes, mas quem le um contrato
   * procura a assinatura no lugar onde ela sempre esteve.
   *
   * ─── O que ele NAO faz ─────────────────────────────────────────────
   *
   * Nao entra na impressao SHA-256 do rodape, que e do `conteudo` — do TEXTO
   * do contrato. Misturar a imagem ali mudaria o significado da impressao (que
   * hoje responde "este texto e aquele texto?") e quebraria a conferencia de
   * todo contrato ja emitido. O traco acrescenta; a prova continua sendo nome,
   * CPF, data e IP.
   */
  assinatura_imagem?: string | null
  /**
   * Onde qualquer pessoa confere esta impressao. Impresso no bloco de
   * assinatura.
   *
   * Sem ele o rodape carrega um hexadecimal que ninguem sabe onde checar — e a
   * impressao era justamente o que pagava a decisao de NAO guardar o PDF.
   * Opcional para o renderizador seguir testavel sem ambiente configurado.
   */
  url_de_conferencia?: string | null
}

const MARGEM = 50
const LARGURA = 595.28 - MARGEM * 2 // A4 retrato

/** A impressao do TEXTO — nao do PDF. E ela que identifica o documento. */
export function impressaoDoConteudo(conteudo: string): string {
  return createHash('sha256').update(conteudo, 'utf8').digest('hex')
}

export function gerarPdfDoContrato(dados: DadosDoContrato): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGEM, bufferPages: true })
    const pedacos: Buffer[] = []
    doc.on('data', (p: Buffer) => pedacos.push(p))
    doc.on('end', () => resolve(Buffer.concat(pedacos)))
    doc.on('error', reject)

    try {
      cabecalho(doc, dados)
      corpo(doc, dados.conteudo)
      blocoDeAssinatura(doc, dados)
      rodapeEmTodasAsPaginas(doc, dados)
      doc.end()
    } catch (e) {
      reject(e as Error)
    }
  })
}

type Doc = PDFKit.PDFDocument

function cabecalho(doc: Doc, dados: DadosDoContrato): void {
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#444')
     .text(dados.empresa.toUpperCase(), { align: 'left' })
  doc.font('Helvetica').fontSize(8).fillColor('#666')
     .text(`Documento ${dados.referencia}`, { align: 'left' })
  doc.moveDown(0.6)
  doc.moveTo(MARGEM, doc.y).lineTo(MARGEM + LARGURA, doc.y).strokeColor('#ccc').stroke()
  doc.moveDown(0.8)
  doc.fillColor('#000')
}

/** Percorre o Markdown linha a linha; tabela e tratada em bloco. */
function corpo(doc: Doc, conteudo: string): void {
  const linhas = conteudo.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  while (i < linhas.length) {
    const linha = linhas[i] ?? ''

    if (linha.trim().startsWith('|')) {
      const bloco: string[] = []
      while (i < linhas.length && (linhas[i] ?? '').trim().startsWith('|')) {
        bloco.push(linhas[i] ?? '')
        i++
      }
      desenharTabela(doc, bloco)
      continue
    }

    escreverLinha(doc, linha)
    i++
  }
}

function escreverLinha(doc: Doc, linha: string): void {
  const t = linha.trim()

  if (t === '') { doc.moveDown(0.45); return }
  if (/^-{3,}$/.test(t)) {
    doc.moveDown(0.3)
    doc.moveTo(MARGEM, doc.y).lineTo(MARGEM + LARGURA, doc.y).strokeColor('#ddd').stroke()
    doc.moveDown(0.5)
    return
  }

  const titulo = /^(#{1,4})\s+(.*)$/.exec(t)
  if (titulo) {
    const nivel = (titulo[1] ?? '').length
    const tamanho = [15, 12.5, 11, 10][nivel - 1] ?? 10
    quebrarSePreciso(doc, 40)
    doc.moveDown(nivel === 1 ? 0.5 : 0.7)
    doc.font('Helvetica-Bold').fontSize(tamanho).fillColor('#000')
    doc.text(semMarcacao(titulo[2] ?? ''), { width: LARGURA })
    doc.moveDown(0.25)
    return
  }

  const item = /^[-*]\s+(.*)$/.exec(t)
  if (item) {
    doc.font('Helvetica').fontSize(9.5).fillColor('#000')
    doc.text(`•  ${semMarcacao(item[1] ?? '')}`, { width: LARGURA, indent: 10, align: 'justify' })
    return
  }

  doc.fontSize(9.5).fillColor('#000')
  escreverComNegrito(doc, t)
}

/**
 * Escreve respeitando `**negrito**`, `*italico*` e `` `lacuna` ``.
 *
 * O contrato usa negrito para marcar o que a lei exige em destaque — clausula
 * de multa, aviso de que NAO e seguro. Achatar tudo em texto simples apagaria
 * exatamente o que precisa saltar aos olhos de quem assina.
 *
 * Os outros dois entraram em 09/10/2026, por um motivo que nao e estetico: o
 * ramo de MAIS DE UM PEDACO escrevia a parte sem negrito CRUA — sem passar por
 * `semMarcacao`. A primeira linha do modelo padrao e
 * `**TERMO DE ADESAO No** \`____\` **DATA:** \`____/____\``, e as crases saiam
 * impressas no documento que o cliente guarda. Italico e crase agora tem
 * tratamento proprio, e o que sobra passa pela limpeza.
 */
function escreverComNegrito(doc: Doc, texto: string): void {
  // `**` ANTES de `*` na alternancia: invertido, `**x**` casaria como um
  // italico vazio e o negrito do contrato viraria asterisco impresso.
  //
  // E `*` (zero ou mais) dentro dos marcadores, nao `+`: a VARIAVEL PODE VIR
  // VAZIA. `**{encarregado_nome}**` com o cadastro em branco vira `****`, que
  // nenhum par com `[^*]+` casa — e os quatro asteriscos iam impressos na
  // clausula da LGPD. Medido em 09/10/2026 no modelo padrao.
  const pedacos = texto
    .split(/(\*\*[^*\n]*\*\*|\*[^*\n]*\*|`[^`\n]*`)/g)
    .filter((p) => p !== '')
    .map((parte) => {
      if (parte.startsWith('**') && parte.endsWith('**') && parte.length >= 4) {
        return { fonte: 'Helvetica-Bold', texto: parte.slice(2, -2) }
      }
      if (parte.startsWith('*') && parte.endsWith('*') && parte.length >= 2) {
        return { fonte: 'Helvetica-Oblique', texto: parte.slice(1, -1) }
      }
      // A crase do modelo envolve LACUNA para preencher a mao (`____/____`).
      // Em monoespacado ela continua parecendo uma lacuna, sem o caractere.
      if (parte.startsWith('`') && parte.endsWith('`') && parte.length >= 2) {
        return { fonte: 'Courier', texto: parte.slice(1, -1) }
      }
      return { fonte: 'Helvetica', texto: semMarcacao(parte) }
    })
    // O marcador vazio sai da lista ANTES de `continued` ser calculado: um
    // pedaco em branco no meio nao desenha nada e ainda assim consumiria a
    // vez, e um em branco no FIM deixaria o anterior com `continued: true`
    // esperando uma continuacao que nunca vem — o paragrafo seguinte colaria
    // nele.
    .filter((p) => p.texto !== '')

  // Zero pedacos, e nao "um": uma linha que e UM negrito so ("**17.9.
  // Direitos do titular.**") tem um pedaco, e cair no texto simples aqui
  // apagaria o destaque. So quando nao sobrou nada — linha feita so de
  // marcador vazio — e que o caminho simples vale.
  if (pedacos.length === 0) {
    doc.font('Helvetica').text(semMarcacao(texto), { width: LARGURA, align: 'justify' })
    return
  }
  pedacos.forEach((p, idx) => {
    doc.font(p.fonte).text(p.texto, {
      width: LARGURA,
      align: 'justify',
      continued: idx < pedacos.length - 1,
    })
  })
  doc.font('Helvetica')
}

/**
 * Tira a marcacao de um trecho que vai para um lugar sem estilo — celula de
 * tabela, titulo. O `*` solto entrou junto com o italico: ate 09/10/2026
 * `*(assinalar uma unica opcao)*` chegava ao papel com os asteriscos.
 */
function semMarcacao(texto: string): string {
  return texto.replace(/\*\*/g, '').replace(/\*/g, '').replace(/`/g, '').trim()
}

/**
 * Desenha a tabela de verdade, com colunas e linhas.
 *
 * Nao e capricho: as tabelas do modelo carregam mensalidade, dia de vencimento,
 * forma de pagamento e prazo de vigencia. Achatadas em texto corrido, viram uma
 * sopa de `|` que ninguem assina com seguranca.
 */
function desenharTabela(doc: Doc, bloco: string[]): void {
  const linhas = bloco
    .map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => semMarcacao(c)))
    // A linha de separacao do Markdown (|---|---|) nao e conteudo.
    .filter((cels) => !cels.every((c) => /^:?-{2,}:?$/.test(c.trim()) || c.trim() === ''))

  if (linhas.length === 0) return

  const colunas = Math.max(...linhas.map((l) => l.length))
  const largura = LARGURA / colunas
  doc.moveDown(0.3)

  linhas.forEach((celulas, idx) => {
    const alturas = celulas.map((c) =>
      doc.font('Helvetica').fontSize(8.5).heightOfString(c || ' ', { width: largura - 8 })
    )
    const alturaLinha = Math.max(14, ...alturas) + 6
    quebrarSePreciso(doc, alturaLinha + 10)

    const topo = doc.y
    if (idx === 0) doc.rect(MARGEM, topo, LARGURA, alturaLinha).fillColor('#f0f0f0').fill()

    celulas.forEach((celula, c) => {
      doc.font(idx === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor('#000')
      doc.text(celula || '', MARGEM + c * largura + 4, topo + 4, {
        width: largura - 8, height: alturaLinha - 4,
      })
    })

    doc.rect(MARGEM, topo, LARGURA, alturaLinha).strokeColor('#ccc').lineWidth(0.5).stroke()
    doc.y = topo + alturaLinha
  })
  doc.moveDown(0.5)
  doc.fillColor('#000').fontSize(9.5)
}

function quebrarSePreciso(doc: Doc, espaco: number): void {
  if (doc.y + espaco > doc.page.height - MARGEM - 30) doc.addPage()
}

/**
 * O que transforma o texto num documento assinado.
 *
 * Contrato PENDENTE tambem gera PDF — serve para o cliente ler antes —, mas
 * sai dizendo que nao foi assinado. Um PDF que se cala sobre isso seria
 * indistinguivel do assinado, e e a diferenca que importa.
 */
/**
 * O que o bloco de aceite registra, em ordem.
 *
 * Separado de `blocoDeAssinatura` porque aquela funcao ja estava no teto de
 * complexidade e porque estas linhas sao o CONTEUDO da prova — o que se le
 * numa disputa — enquanto la em cima esta so o desenho.
 */
function linhasDoAceite(dados: DadosDoContrato): Array<[string, string]> {
  const linhas: Array<[string, string]> = [
    ['Assinado por', dados.assinatura_nome ?? '-'],
    ['CPF informado', dados.assinatura_cpf ?? '-'],
    ['Data e hora', dados.assinado_em!.toISOString().replace('T', ' ').slice(0, 19) + ' (UTC)'],
    ['Endereco de origem', dados.assinatura_ip ?? '-'],
    ['Impressao do conteudo (SHA-256)', impressaoDoConteudo(dados.conteudo)],
  ]
  // O endereco vem de quem chama, e nao de `url-publica` importada aqui: este
  // modulo e so o renderizador, e segue testavel sem ambiente configurado.
  // Sem ele, a impressao acima e um hexadecimal que ninguem sabe onde conferir.
  if (dados.url_de_conferencia) {
    linhas.push(['Confira este documento em', dados.url_de_conferencia])
  }
  return linhas
}

function blocoDeAssinatura(doc: Doc, dados: DadosDoContrato): void {
  quebrarSePreciso(doc, 150)
  doc.moveDown(1.2)
  doc.moveTo(MARGEM, doc.y).lineTo(MARGEM + LARGURA, doc.y).strokeColor('#333').lineWidth(1).stroke()
  doc.moveDown(0.7)

  const assinado = dados.status === 'assinado' && !!dados.assinado_em
  doc.font('Helvetica-Bold').fontSize(11).fillColor(assinado ? '#0a5c36' : '#8a6d0b')
  doc.text(assinado ? 'ASSINATURA ELETRONICA REGISTRADA' : 'DOCUMENTO NAO ASSINADO', { width: LARGURA })
  doc.moveDown(0.4)
  doc.font('Helvetica').fontSize(9).fillColor('#000')

  if (!assinado) {
    doc.text(
      'Este documento ainda nao recebeu aceite. Nao possui valor de contrato assinado ' +
      'e serve apenas para leitura previa.',
      { width: LARGURA, align: 'justify' }
    )
    return
  }

  desenharOTraco(doc, dados)

  for (const [rotulo, valor] of linhasDoAceite(dados)) {
    doc.font('Helvetica-Bold').text(`${rotulo}: `, { continued: true })
    doc.font('Helvetica').fontSize(rotulo.startsWith('Impressao') ? 7.5 : 9).text(valor)
    doc.fontSize(9)
  }
}

/**
 * A assinatura desenhada, acima das linhas do aceite.
 *
 * ─── Por que o traco vem ANTES dos metadados ─────────────────────────
 *
 * Porque e nessa ordem que um contrato se le: a assinatura sobre a linha, e
 * embaixo quem assinou. Invertido, o traco viraria rodape do rodape.
 *
 * ─── Por que nada aqui pode derrubar o PDF ───────────────────────────
 *
 * `pngDaAssinatura` ja devolve `null` para imagem que nao confere, e o
 * `try/catch` cobre o resto: PNG bem formado no cabecalho e corrompido no meio
 * faz o pdfkit lancar la dentro. Este documento e de um contrato ASSINADO, e a
 * prova esta nas linhas logo abaixo — deixar de entregar o contrato inteiro
 * por causa de uma imagem quebrada seria trocar um defeito visual por um
 * documento indisponivel. Quando o traco nao sai, o PDF sai sem ele, e o
 * aceite continua dizendo tudo o que sempre disse.
 */
function desenharOTraco(doc: Doc, dados: DadosDoContrato): void {
  const png = pngDaAssinatura(dados.assinatura_imagem ?? null)
  if (!png) return

  const ALTURA = 60
  const LARGURA_MAX = 200

  try {
    // Espaco para a imagem, a linha e o rotulo — senao o traco cai numa pagina
    // e a linha que ele assina, na seguinte.
    quebrarSePreciso(doc, ALTURA + 40)
    doc.moveDown(0.4)

    const topo = doc.y
    // `fit` e nao `width`: a proporcao do canvas depende de quanto a pessoa
    // desenhou, e esticar uma assinatura a deforma — que e exatamente o que
    // nao se pode fazer com o traco de alguem.
    doc.image(png, MARGEM, topo, { fit: [LARGURA_MAX, ALTURA] })
    doc.y = topo + ALTURA

    doc.moveTo(MARGEM, doc.y).lineTo(MARGEM + LARGURA_MAX + 40, doc.y)
       .strokeColor('#333').lineWidth(0.5).stroke()
    doc.moveDown(0.25)
    doc.font('Helvetica').fontSize(7.5).fillColor('#666')
       .text('Assinatura do contratante, tracada no ato do aceite', MARGEM, doc.y, { width: LARGURA })
    doc.moveDown(0.6)
    doc.fillColor('#000').fontSize(9)
  } catch {
    // Ver o cabecalho: o contrato sai sem o traco, e nunca deixa de sair.
    doc.fillColor('#000').fontSize(9)
  }
}

/**
 * Numero de pagina e impressao do conteudo em TODA pagina.
 *
 * Pagina solta de contrato circula. Sem "3 de 12" nao da para saber se falta
 * folha, e sem a impressao nao da para provar que aquela folha veio deste
 * documento. `bufferPages` existe para isso: so no fim se sabe o total.
 *
 * ─── A margem zerada, e o defeito que ela conserta ───────────────────
 *
 * Medido em 24/09/2026 num contrato real de producao: o PDF saia com **42
 * paginas, das quais 28 em branco**, e o rodape da ultima dizia "Pagina 14 de
 * 14". Um contrato de 14 folhas chegava ao cliente com 28 folhas vazias atras.
 *
 * A causa esta em escrever o rodape ABAIXO da margem inferior (`height -
 * MARGEM + 8`, que cai 8 pt dentro dela). O pdfkit trata margem estourada como
 * fim de pagina e abre uma nova — uma por `doc.text`, duas por pagina, o que
 * da exatamente o triplo: 14 viram 42. `lineBreak: false` nao evita, porque
 * ele so impede a quebra de LINHA, nao a de PAGINA.
 *
 * Zerar `margins.bottom` durante o rodape diz ao pdfkit que ali embaixo ainda
 * e esta pagina. E restaurado logo depois porque `doc` continua sendo o mesmo
 * objeto — deixar zerado seria trocar um defeito visivel por um invisivel.
 */
function rodapeEmTodasAsPaginas(doc: Doc, dados: DadosDoContrato): void {
  const impressao = impressaoDoConteudo(dados.conteudo).slice(0, 16)
  const faixa = doc.bufferedPageRange()
  for (let i = 0; i < faixa.count; i++) {
    doc.switchToPage(faixa.start + i)

    const margemDeBaixo = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    const y = doc.page.height - MARGEM + 8
    doc.font('Helvetica').fontSize(7).fillColor('#888')
    doc.text(`${dados.referencia} · conteudo ${impressao}`, MARGEM, y, { width: LARGURA * 0.7, lineBreak: false })
    doc.text(`Pagina ${i + 1} de ${faixa.count}`, MARGEM + LARGURA * 0.7, y, {
      width: LARGURA * 0.3, align: 'right', lineBreak: false,
    })
    doc.page.margins.bottom = margemDeBaixo
  }
}
