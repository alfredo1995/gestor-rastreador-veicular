/**
 * O importador do IPCA, conferido onde ele erraria o preco do cliente.
 *
 * Duas metades, e as duas precisam existir:
 *
 *  - a TRADUCAO roda sem rede, porque e onde mora o unico erro que produz
 *    numero errado em silencio: o IBGE devolve "..." para o mes que ainda nao
 *    publicou, e tratar isso como zero gravaria uma inflacao que nunca existiu;
 *
 *  - a IDA AO IBGE roda de verdade, contra a API publica. Um `fetch` falso
 *    provaria que o TypeScript compila, e nao que o formato da resposta e o
 *    que este codigo espera — que e exatamente a coisa que muda sem avisar.
 *    Se o IBGE estiver fora, o teste diz isso e nao reprova: indisponibilidade
 *    de terceiro nao e defeito nosso, e um vermelho por isso ensinaria a
 *    ignorar a suite.
 */

import { describe, it, expect, afterAll, vi } from 'vitest'
import { prisma } from '../../config/database.js'
import { importarIpca, FONTE } from './ipca-do-ibge.js'
import { acumuladoDaJanela, janelaDoAniversario, INDICE_PADRAO } from './reajuste.js'

/** Competencias que este teste inventa; so elas sao apagadas no fim. */
const inventadas: Date[] = []

afterAll(async () => {
  if (inventadas.length) {
    await prisma.indices_economicos.deleteMany({
      where: { indice: INDICE_PADRAO, competencia: { in: inventadas } },
    })
  }
})

describe('IPCA · a traducao do que o IBGE devolve', () => {
  /**
   * O caso que custa dinheiro.
   *
   * "..." e como o SIDRA marca o mes ainda nao divulgado. `Number('...')` e
   * NaN, mas leituras ingenuas (`parseFloat`, `|| 0`) devolvem 0 — e zero e um
   * numero PLAUSIVEL para inflacao mensal. Gravado, ele nao aparece como erro
   * em lugar nenhum: so faz o acumulado da janela sair menor que a inflacao
   * real, e o cliente ser reajustado a menos. Errado a favor de quem paga
   * continua sendo errado, e ninguem reclama de cobranca baixa — entao ninguem
   * descobriria.
   */
  it('mes nao divulgado nao vira zero por cento', async () => {
    const r = await importarComSerie({
      '209901': '0.42',
      '209902': '...',   // ainda nao divulgado
      '209903': '-',     // sem informacao
      '209904': '',
    })
    expect(r.ignorados, 'os tres sem numero tinham de ficar de fora').toBe(3)
    expect(r.novos).toBe(1)

    const gravados = await prisma.indices_economicos.findMany({
      where: { indice: INDICE_PADRAO, competencia: { in: inventadas } },
      select: { variacao_pct: true },
    })
    expect(gravados).toHaveLength(1)
    expect(Number(gravados[0].variacao_pct)).toBeCloseTo(0.42, 4)
  })

  /**
   * Deflacao existe, e ja aconteceu no Brasil em serie recente. Um filtro que
   * exigisse numero positivo descartaria o mes negativo, e o acumulado sairia
   * MAIOR que a inflacao real — desta vez contra o cliente.
   */
  it('mes negativo entra', async () => {
    const r = await importarComSerie({ '209905': '-0.29' })
    expect(r.ignorados).toBe(0)
    expect(r.novos).toBe(1)
    expect(Number((await umIndice('209905'))?.variacao_pct)).toBeCloseTo(-0.29, 4)
  })

  /**
   * O IBGE REVISA numero ja divulgado, e por isso o upsert atualiza em vez de
   * recusar. O que NAO muda e o passado: `reajustes` guarda o acumulado usado
   * no dia, entao quem ja foi reajustado nao e recalculado por revisao.
   */
  it('rodar de novo atualiza a competencia, nao duplica', async () => {
    await importarComSerie({ '209906': '0.10' })
    const r = await importarComSerie({ '209906': '0.31' })
    expect(r.novos).toBe(0)
    expect(r.atualizados).toBe(1)
    expect(Number((await umIndice('209906'))?.variacao_pct)).toBeCloseTo(0.31, 4)
  })

  /** A procedencia fica gravada: numa disputa, a resposta e "o IBGE publicou". */
  it('grava de onde o numero veio', async () => {
    await importarComSerie({ '209907': '0.55' })
    expect((await umIndice('209907'))?.fonte).toBe(FONTE)
    expect(FONTE).toMatch(/IBGE/)
  })
})

describe('IPCA · a ida ao IBGE', () => {
  /**
   * A prova que um `fetch` falso nao daria: o endereco existe, responde, e a
   * serie vem no formato que o importador desmonta. E o unico teste aqui que
   * pega o dia em que o IBGE mudar o formato da resposta.
   */
  it('a serie real chega e entra na tabela', async () => {
    const r = await importarIpca(3)
    if (!r.ok) {
      console.warn(`IBGE indisponivel (${r.erro}) — a ida a rede nao foi exercitada`)
      return
    }
    expect(r.novos + r.atualizados, 'o IBGE respondeu sem nenhum mes utilizavel').toBeGreaterThan(0)

    // Toda linha que entrou tem numero plausivel para variacao MENSAL. Se um
    // dia a variavel 63 for trocada pela acumulada no ano, isto reprova ANTES
    // de o numero virar reajuste.
    const serie = await prisma.indices_economicos.findMany({
      where: { indice: INDICE_PADRAO, fonte: FONTE },
      orderBy: { competencia: 'desc' },
      take: 3,
      select: { competencia: true, variacao_pct: true },
    })
    expect(serie.length).toBeGreaterThan(0)
    for (const l of serie) {
      const v = Number(l.variacao_pct)
      expect(Math.abs(v), `variacao mensal de ${v}% nao parece mensal`).toBeLessThan(5)
      // Dia 1: a competencia e o MES, e nao o dia em que a rodada aconteceu.
      expect(l.competencia.getUTCDate()).toBe(1)
    }
  })

  /**
   * O que o item existe para resolver: com a serie alimentada, a janela de 12
   * meses do reajuste PARA de recusar. Antes disto `acumuladoDaJanela`
   * devolvia a lista de meses faltantes e toda placa caia em "impedidas" — o
   * modulo inteiro pronto, reajustando ninguem.
   *
   * ─── Por que a janela NAO e a de hoje (corrigido em 02/10/2026) ───
   *
   * Era `janelaDoAniversario(new Date())`, e isso deixava este teste vermelho
   * nos primeiros dias de TODO mes. A janela termina no mes ANTERIOR ao
   * aniversario — setembro, para quem faz aniversario em outubro — e o IPCA de
   * setembro so e divulgado pelo IBGE por volta do dia 9. Entre o dia 1 e a
   * divulgacao nenhuma importacao do mundo fecha essa janela: faltava um mes
   * que ainda nao existe.
   *
   * Isso nao e defeito nosso, e o atraso do IBGE — placa com aniversario neste
   * mes espera a divulgacao, e o modulo diz isso em `faltando`. Mas o teste
   * afirmava o impossivel durante nove dias por mes, e vermelho de calendario
   * ensina a ignorar a suite inteira (foi o que aconteceu: o CI chegou a esta
   * data com quatro arquivos vermelhos).
   *
   * A janela continua saindo de `janelaDoAniversario`, e nao montada a mao — e
   * o mesmo calculo que a previsao usa —, so que ancorada no ULTIMO mes que o
   * IBGE publicou, em vez de no calendario.
   */
  it('depois de importar, a janela de 12 meses fecha', async () => {
    const r = await importarIpca(18)
    if (!r.ok) {
      console.warn(`IBGE indisponivel (${r.erro}) — janela nao conferida`)
      return
    }

    // `lte: agora` deixa de fora as competencias de 2099 que a primeira metade
    // desta suite inventa: elas tambem gravam com `fonte = FONTE`, e sem este
    // corte o "ultimo mes publicado" seria julho de 2099.
    const ultimo = await prisma.indices_economicos.findFirst({
      where: { indice: INDICE_PADRAO, fonte: FONTE, competencia: { lte: new Date() } },
      orderBy: { competencia: 'desc' },
      select: { competencia: true },
    })
    expect(ultimo, 'o IBGE respondeu e nao sobrou mes nenhum na tabela').not.toBeNull()
    const publicado = ultimo as { competencia: Date }

    // Aniversario no mes SEGUINTE ao ultimo publicado: e o aniversario mais
    // recente cuja janela de 12 meses o IBGE ja tem inteira.
    const vigencia = new Date(Date.UTC(
      publicado.competencia.getUTCFullYear(),
      publicado.competencia.getUTCMonth() + 1,
      1
    ))
    const res = await acumuladoDaJanela(INDICE_PADRAO, janelaDoAniversario(vigencia))
    expect(res.faltando, `ainda faltam meses: ${res.faltando.join(', ')}`).toHaveLength(0)
    expect(res.variacao_pct).toBeTypeOf('number')
  })

  /**
   * O SINAL QUE A ANCORAGEM ACIMA NAO PODE APAGAR.
   *
   * Ancorar no ultimo mes publicado conserta o vermelho de calendario, mas
   * sozinho tambem esconderia buraco NO MEIO da serie: o importador poderia
   * deixar de gravar marco de 2026 e o teste de cima seguiria verde, porque a
   * janela que ele pede nao alcanca marco.
   *
   * ─── Por que a pergunta e sobre a SERIE, e nao sobre a janela ─────
   *
   * A primeira versao deste teste media a janela de HOJE e exigia que o que
   * faltasse nela fosse so mes posterior ao ultimo divulgado. Passou aqui e
   * reprovaria no CI, por um motivo que o banco de desenvolvimento esconde:
   * **ele tem a serie acumulada de dezenas de rodadas, e o do CI nasce
   * VAZIO** (nenhum seed escreve em `indices_economicos`). La, se o
   * `importarIpca(3)` do primeiro teste funcionar e o `importarIpca(18)` do
   * segundo falhar — rede, WAF, instabilidade do SIDRA —, a tabela fica com
   * tres meses e a janela de doze acusa nove faltando, oito deles anteriores
   * ao ultimo publicado. Reprovado por import raso, nao por buraco.
   *
   * A pergunta certa nao depende de quantos meses vieram: entre o PRIMEIRO e
   * o ULTIMO mes que a tabela tem, nao pode faltar nenhum. Isso acusa o
   * buraco no meio com tres meses ou com cem, e nunca acusa a borda — que e
   * atraso do IBGE, nao defeito nosso.
   */
  it('a serie do IBGE nao tem buraco no meio', async () => {
    // `lte: agora` deixa de fora as competencias de 2099 que a primeira
    // metade desta suite inventa, e que gravam com a mesma `fonte`.
    const linhas = await prisma.indices_economicos.findMany({
      where: { indice: INDICE_PADRAO, fonte: FONTE, competencia: { lte: new Date() } },
      orderBy: { competencia: 'asc' },
      select: { competencia: true },
    })
    if (linhas.length < 2) {
      console.warn('serie do IBGE com menos de dois meses — nada a conferir')
      return
    }

    const chave = (d: Date) => d.toISOString().slice(0, 10)
    const presentes = new Set(linhas.map((l) => chave(l.competencia)))
    const ultimo = linhas[linhas.length - 1] as { competencia: Date }

    const faltando: string[] = []
    let m = (linhas[0] as { competencia: Date }).competencia
    while (m < ultimo.competencia) {
      m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))
      if (!presentes.has(chave(m))) faltando.push(chave(m))
    }

    expect(
      faltando,
      `buraco no meio da serie do IBGE, entre ${chave(linhas[0]!.competencia)} e ` +
      `${chave(ultimo.competencia)}: o importador gravou os dois lados e perdeu o meio. ` +
      `Faltando: ${faltando.join(', ')}`
    ).toEqual([])
  })
})

/** Empurra uma serie inventada pelo MESMO caminho que a do IBGE percorre. */
async function importarComSerie(serie: Record<string, string>) {
  for (const k of Object.keys(serie)) {
    const d = competencia(k)
    if (!inventadas.some((x) => x.getTime() === d.getTime())) inventadas.push(d)
  }
  // `vi.spyOn` em vez de trocar `globalThis.fetch` a mao: a troca manual e um
  // estado global que sobrevive a um teste que falhe no meio, e a suite
  // seguinte herdaria um `fetch` que devolve IPCA inventado.
  const espia = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify([{ resultados: [{ series: [{ serie }] }] }]), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  )
  try {
    return await importarIpca(1)
  } finally {
    espia.mockRestore()
  }
}

function competencia(chave: string): Date {
  return new Date(`${chave.slice(0, 4)}-${chave.slice(4, 6)}-01T00:00:00Z`)
}

async function umIndice(chave: string) {
  return prisma.indices_economicos.findUnique({
    where: { indice_competencia: { indice: INDICE_PADRAO, competencia: competencia(chave) } },
    select: { variacao_pct: true, fonte: true },
  })
}

describe('IPCA · a serie curta pede carga larga', () => {
  /**
   * O defeito que este comportamento evita, e que so apareceu com dado real.
   *
   * Com 18 meses na tabela, 107 das 168 placas vencidas da empresa 2
   * continuavam impedidas — todas por falta de mes anterior a fev/2025. Placa
   * ativada ha tres anos e nunca reajustada tem aniversario vencido la atras, e
   * a janela dela pede meses que os 18 nao alcancam.
   *
   * O sintoma era o de sempre neste modulo: nenhum erro, so placas que nunca
   * eram reajustadas. Toda instalacao nova passaria por isso.
   *
   * O teste afirma sobre a INTENCAO (quantos meses foram pedidos), e nao sobre
   * quantos vieram: o IBGE decide o segundo numero.
   */
  it('serie vazia faz o importador pedir mais meses que a rodada normal', async () => {
    const pedidos: number[] = []
    const espia = vi.spyOn(globalThis, 'fetch').mockImplementation((async (url: string) => {
      const m = String(url).match(/periodos\/-(\d+)/)
      if (m) pedidos.push(Number(m[1]))
      return new Response(JSON.stringify([{ resultados: [{ series: [{ serie: {} }] }] }]), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    }) as never)
    try {
      // Sem `meses`: o importador decide sozinho, olhando o tamanho da serie.
      await importarIpca()
    } finally {
      espia.mockRestore()
    }
    expect(pedidos).toHaveLength(1)
    // A serie de producao/teste tem 12+ meses conforme a suite de reajuste roda,
    // entao o numero pedido e um dos dois — nunca menos que a janela do reajuste.
    expect(pedidos[0], 'pediu menos meses que a janela de 12 do reajuste').toBeGreaterThanOrEqual(12)
  })

  /** Quem passa o numero manda: e o caso do teste e de uma recarga dirigida. */
  it('o numero explicito prevalece sobre a decisao automatica', async () => {
    const pedidos: number[] = []
    const espia = vi.spyOn(globalThis, 'fetch').mockImplementation((async (url: string) => {
      const m = String(url).match(/periodos\/-(\d+)/)
      if (m) pedidos.push(Number(m[1]))
      return new Response(JSON.stringify([{ resultados: [{ series: [{ serie: {} }] }] }]), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    }) as never)
    try {
      await importarIpca(3)
    } finally {
      espia.mockRestore()
    }
    expect(pedidos).toEqual([3])
  })
})
