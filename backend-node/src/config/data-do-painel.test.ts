/**
 * A DATA QUE APARECIA UM DIA ANTES.
 *
 * Em 03/09/2026, percorrendo o cadastro no painel de producao, montei um
 * conjunto escolhendo 03/09 e o cartao de Montar Veiculo exibiu **02/09**. O
 * banco tinha 03/09: quem errava era so a exibicao.
 *
 * A causa: a API serializa coluna DATE como `2026-09-03T00:00:00.000Z` —
 * meia-noite EM UTC. `toLocaleDateString('pt-BR')` sem fuso explicito mostra
 * esse instante no fuso de quem le, e no Brasil (-3h) ele cai no dia anterior.
 *
 * **E o pior tipo de defeito: nao ha erro, nao ha log, nada quebra.** So uma
 * data um dia atras num documento de instalacao, que confunde quem confere e
 * ninguem liga a fuso horario. Estava em SETE telas ao mesmo tempo, enquanto
 * outras quatro faziam certo — a diferenca vivia em copias soltas do mesmo
 * formatador.
 *
 * Esta suite guarda as duas metades:
 *
 *   1. o COMPORTAMENTO de `dataBr`, importando o arquivo do painel de verdade
 *      (nao uma copia da regra aqui, que divergiria no primeiro ajuste);
 *   2. a VARREDURA: nenhuma tela pode voltar a formatar data sem declarar de
 *      que tipo ela e.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentarios } from '../test-support/sem-comentarios.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_REPO = path.resolve(AQUI, '../../..')
const PAINEL = path.join(RAIZ_REPO, 'frontend', 'src')

/**
 * O instante que expoe o defeito: meia-noite de 03/09 em UTC.
 *
 * Em qualquer fuso negativo — todo o Brasil — este mesmo instante e o dia 2.
 */
const MEIA_NOITE_UTC = '2026-09-03T00:00:00.000Z'

/** Coluna DATE tambem chega assim, sem hora nenhuma, em algumas rotas. */
const SO_A_DATA = '2026-09-03'

function arquivosDe(dir: string, ext: string[], acc: string[] = []): string[] {
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entrada.name)
    if (entrada.isDirectory()) arquivosDe(p, ext, acc)
    else if (ext.some((e) => entrada.name.endsWith(e))) acc.push(p)
  }
  return acc
}

const relativo = (p: string) => path.relative(RAIZ_REPO, p).split(path.sep).join('/')

/**
 * Onde formatar SEM `timeZone: 'UTC'` esta CERTO, e por que.
 *
 * Todo campo aqui guarda hora de verdade — foi conferido no banco de producao
 * em 03/09/2026, e nao deduzido do schema: `expires_at` veio
 * `2026-09-27 22:37:12`, `respondido_em` e `data_indicacao` vieram
 * `2026-08-28 23:04:5x`. Para instante o fuso de quem le e o CORRETO: um
 * contrato assinado as 22h de 03/09 em Sao Paulo foi assinado no dia 3, e
 * forcar UTC diria dia 4 — o mesmo defeito no sentido contrario.
 *
 * A lista e por ARQUIVO e cobra que a excecao continue verdadeira: arquivo que
 * sai, ou que deixa de formatar data, reprova aqui em vez de virar comentario
 * velho.
 */
const INSTANTES: Record<string, string> = {
  'frontend/src/components/ConversaDaOrdem.jsx':
    'service_order_mensagens.created_at e o INSTANTE em que o recado foi escrito; a faixa de dia ("Hoje", "Ontem") compara com a meia-noite LOCAL de quem le, e forcar UTC jogaria o recado das 22h para o dia seguinte',
  'frontend/src/components/GerarContrato.jsx':
    'contracts.expires_at tem hora (medido: 22:37:12)',
  'frontend/src/pages/AssinarContrato.jsx':
    'contracts.expires_at tem hora',
  'frontend/src/pages/Auditoria.jsx':
    'trilha_de_auditoria: mostra data E hora, no fuso de quem le',
  'frontend/src/pages/Contracts.jsx':
    'new Date() (agora), created_at e assinado_em — todos instantes',
  'frontend/src/pages/Leads.jsx':
    'proxima_acao vem de um input datetime-local: a hora foi escolhida',
  'frontend/src/pages/Referrals.jsx':
    'data_indicacao e o instante da indicacao (medido: 23:04:58)',
  'frontend/src/pages/Tracking.jsx':
    'tracking_events.data_hora e o instante do evento; o agrupamento por dia compara com a meia-noite LOCAL, entao forcar UTC partiria o grupo errado',
  'frontend/src/utils/formatting.js':
    'e a implementacao de dataDoInstanteBr, o formatador de instante',
  'frontend/src/utils/planilha.js':
    'formata um Date que quem exporta construiu; hoje nenhuma tela passa Date',
}

/** Toda formatacao de data do painel, com o arquivo e a linha. */
function formatacoesDeData(): Array<{ arquivo: string; linha: number; codigo: string }> {
  const achados: Array<{ arquivo: string; linha: number; codigo: string }> = []
  for (const caminho of arquivosDe(PAINEL, ['.js', '.jsx'])) {
    const codigo = semComentarios(fs.readFileSync(caminho, 'utf8'))
    for (const [i, linha] of codigo.split(String.fromCharCode(10)).entries()) {
      if (linha.includes('toLocaleDateString')) {
        achados.push({ arquivo: relativo(caminho), linha: i + 1, codigo: linha.trim() })
      }
    }
  }
  return achados
}

const semFusoExplicito = (codigo: string) => !codigo.includes("timeZone: 'UTC'")

describe('data do painel: coluna DATE nao pode aparecer um dia antes', () => {
  it('dataBr mostra o DIA gravado, em qualquer fuso de quem le', async () => {
    const { dataBr } = await import('../../../frontend/src/utils/formatting.js')

    expect(dataBr(MEIA_NOITE_UTC)).toBe('03/09/2026')
    expect(dataBr(SO_A_DATA)).toBe('03/09/2026')
  })

  /**
   * A PROVA DE QUE O FUSO EXPLICITO E O QUE RESOLVE.
   *
   * Nao depende do fuso da maquina que roda a suite — o fuso entra na propria
   * afirmacao. Sem isto, o teste de cima passaria numa maquina em UTC e o
   * defeito continuaria vivo para quem usa o painel no Brasil.
   */
  it('o MESMO instante, lido em Sao Paulo sem forcar o fuso, e o dia ANTERIOR', () => {
    const ingenuo = new Date(MEIA_NOITE_UTC).toLocaleDateString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
    })

    expect(ingenuo).toBe('02/09/2026')
  })

  it('dataDoInstanteBr continua no fuso de quem le — e ali isso e o certo', async () => {
    const { dataDoInstanteBr } = await import('../../../frontend/src/utils/formatting.js')

    // Um contrato assinado as 22h em Sao Paulo (01h do dia seguinte em UTC)
    // pertence ao dia 3. Forcar UTC aqui diria dia 4.
    const vinteEDuasHorasEmSaoPaulo = '2026-09-04T01:00:00.000Z'
    const emUtc = new Date(vinteEDuasHorasEmSaoPaulo).toLocaleDateString('pt-BR', {
      timeZone: 'UTC',
    })

    expect(emUtc).toBe('04/09/2026')
    expect(dataDoInstanteBr(vinteEDuasHorasEmSaoPaulo)).not.toBe(emUtc)
  })

  it('valor vazio nao vira "Invalid Date"', async () => {
    const { dataBr, dataDoInstanteBr } = await import('../../../frontend/src/utils/formatting.js')

    for (const vazio of [null, undefined, '']) {
      expect(dataBr(vazio)).toBe('—')
      expect(dataBr(vazio, '-')).toBe('-')
      expect(dataDoInstanteBr(vazio)).toBe('—')
    }
  })

  /**
   * AFIRMA SOBRE A COLHEITA ANTES DO RESULTADO.
   *
   * Varredura que nao encontra arquivo nenhum tem o mesmo verde de varredura
   * satisfeita — e neste projeto guarda cega ja passou quatro vezes. Aqui:
   * conta as formatacoes achadas e exige que as telas do defeito estejam
   * entre elas.
   */
  it('a varredura enxerga o painel, e distingue os dois casos', () => {
    const achados = formatacoesDeData()
    const arquivos = new Set(achados.map((a) => a.arquivo))

    expect(achados.length).toBeGreaterThan(12)

    // As telas do defeito NAO aparecem mais: elas chamam `dataBr` agora, e nao
    // formatam nada por conta propria. Cobrar a presenca delas aqui foi o meu
    // primeiro erro ao escrever esta guarda — a colheita tem de ser provada
    // pelo que ficou, e nao pelo que a correcao esvaziou.
    for (const conhecido of [
      'frontend/src/utils/formatting.js',
      'frontend/src/pages/Contracts.jsx',
      'frontend/src/pages/Agenda.jsx',
    ]) {
      expect(arquivos, `a varredura perdeu ${conhecido}`).toContain(conhecido)
    }

    // E precisa saber separar: se `semFusoExplicito` estivesse quebrado, um dos
    // dois lados sairia vazio e a guarda ficaria verde sem olhar nada.
    expect(achados.filter((a) => semFusoExplicito(a.codigo)).length).toBeGreaterThan(0)
    expect(achados.filter((a) => !semFusoExplicito(a.codigo)).length).toBeGreaterThan(0)
  })

  it('nenhuma tela formata data sem dizer se e DIA ou INSTANTE', () => {
    const naoDeclarados = formatacoesDeData()
      .filter((a) => semFusoExplicito(a.codigo))
      .filter((a) => !(a.arquivo in INSTANTES))
      .map((a) => `${a.arquivo}:${a.linha}  ${a.codigo}`)

    expect(
      naoDeclarados,
      'Data formatada sem `timeZone: \'UTC\'` num arquivo que nao esta em ' +
      'INSTANTES. Coluna DATE (vencimento, competencia, data_instalacao, ' +
      'data_agendada) aparece UM DIA ANTES no Brasil: use `dataBr` de ' +
      'utils/formatting. Se o campo tem hora de verdade, use ' +
      '`dataDoInstanteBr` e declare o arquivo em INSTANTES com o motivo. ' +
      naoDeclarados.join(' | ')
    ).toEqual([])
  })

  it('nenhuma excecao de INSTANTES esta vencida', () => {
    const porArquivo = new Map<string, boolean>()
    for (const a of formatacoesDeData()) {
      if (semFusoExplicito(a.codigo)) porArquivo.set(a.arquivo, true)
    }

    const vencidas = Object.keys(INSTANTES)
      .filter((arquivo) => !porArquivo.has(arquivo))
      .sort()

    expect(
      vencidas,
      'Arquivo declarado em INSTANTES que nao formata mais data no fuso local. ' +
      'Tire da lista: excecao que sobra depois de o codigo mudar e o comentario ' +
      'velho que manda procurar o que nao ha. ' + vencidas.join(', ')
    ).toEqual([])
  })

  /**
   * A guarda enxerga o defeito? Com o trecho exato de 03/09/2026 plantado num
   * arquivo NAO declarado, ela precisa acusar.
   */
  it('acusa o defeito original quando ele volta', () => {
    const defeito =
      "{item.data_instalacao ? new Date(item.data_instalacao).toLocaleDateString('pt-BR') : '-'}"

    expect(defeito.includes('toLocaleDateString')).toBe(true)
    expect(semFusoExplicito(defeito)).toBe(true)
    expect('frontend/src/pages/VehicleAssembly.jsx' in INSTANTES).toBe(false)
  })

  /**
   * As quatro telas que faziam certo mantinham cada uma a SUA copia de
   * `dataBr`. Foi por serem copias que as outras sete puderam divergir.
   */
  it('o formatador vive num lugar so', () => {
    const copias: string[] = []
    for (const caminho of arquivosDe(PAINEL, ['.js', '.jsx'])) {
      const rel = relativo(caminho)
      if (rel === 'frontend/src/utils/formatting.js') continue
      const codigo = semComentarios(fs.readFileSync(caminho, 'utf8'))
      if (/const\s+(dataBr|dataDoInstanteBr)\s*=/.test(codigo)) copias.push(rel)
    }

    expect(
      copias,
      'Copia local de dataBr. Importe de utils/formatting: eram quatro copias, ' +
      'e as telas que nao tinham copia nenhuma mostravam a data um dia antes. ' +
      copias.join(', ')
    ).toEqual([])
  })
})

/**
 * O AGENDAMENTO QUE ANDAVA TRES HORAS A CADA SALVAR.
 *
 * Relato de 08/10/2026, repetindo um de 07/10: "o agendamento fica trocando o
 * horario". O campo e a **Proxima Acao do lead** — o unico
 * `<input type="datetime-local">` do painel, e o que a vendedora chama de
 * agendamento.
 *
 * `client_leads.proxima_acao` e `timestamp without time zone`, e o container
 * da API roda em `TZ=America/Sao_Paulo` (os dois medidos em producao em
 * 08/10). Digitar 14:30 gravava `17:30Z`, que e o instante CERTO. O defeito
 * estava na LEITURA: a tela recortava o ISO em 16 caracteres e mostrava
 * "17:30" — a hora de Greenwich. E salvar de novo lia esse 17:30 como hora
 * local e gravava `20:30Z`: **+3h por Salvar, sem erro, sem log**.
 *
 * A ficha do lead exibia o valor certo ao lado (ela usa `dataDoInstanteBr`),
 * entao duas telas do mesmo lead discordavam em tres horas — e um dado que
 * muda sozinho a cada visita nao parece defeito de fuso, parece sistema
 * corrompendo agendamento.
 *
 * Esta suite guarda as duas metades, como a de cima:
 *   1. o COMPORTAMENTO de `paraCampoDeData` no tipo `datetime-local`;
 *   2. a VARREDURA: ninguem pode voltar a recortar o ISO a mao e apagar o
 *      fuso antes de a funcao poder olhar para ele.
 */
describe('agendamento do painel: instante nao pode aparecer em outra hora', () => {
  /** 17:30 em UTC e 14:30 no Brasil — o deslocamento que o defeito mostrava. */
  const INSTANTE = '2026-10-09T17:30:00.000Z'

  it('devolve a hora do RELOGIO de quem le, e nao a de Greenwich', async () => {
    const { paraCampoDeData } = await import('../../../frontend/src/utils/formatting.js')
    const d = new Date(INSTANTE)
    const dd = (n: number) => String(n).padStart(2, '0')
    const esperado = `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}T${dd(d.getHours())}:${dd(d.getMinutes())}`

    // Escrito a partir do fuso de quem roda o teste, de proposito: no CI (UTC)
    // os dois lados valem 17:30 e o caso nao prova nada — por isso ele vem
    // acompanhado do caso de ida-e-volta abaixo, que reprova em QUALQUER fuso.
    expect(paraCampoDeData(INSTANTE, 'datetime-local')).toBe(esperado)
  })

  it('ida e volta nao desloca: o que o campo mostra, relido, e o MESMO instante', async () => {
    const { paraCampoDeData } = await import('../../../frontend/src/utils/formatting.js')

    // O ciclo real: a API devolve o instante, o campo mostra hora de parede, a
    // pessoa salva sem tocar em nada e o navegador converte de volta. Era aqui
    // que os +3h entravam, e este caso reprova em qualquer fuso, inclusive UTC.
    const noCampo = paraCampoDeData(INSTANTE, 'datetime-local')
    expect(new Date(noCampo).toISOString()).toBe(INSTANTE)
  })

  it('o defeito original: recortar o ISO devolvia a hora errada', () => {
    // O que a tela fazia. Em fuso negativo — todo o Brasil — nao bate com o
    // relogio de quem le, e e exatamente o que a pessoa via.
    const recortado = INSTANTE.slice(0, 16)
    expect(recortado).toBe('2026-10-09T17:30')
    if (new Date(INSTANTE).getTimezoneOffset() !== 0) {
      expect(new Date(recortado).toISOString()).not.toBe(INSTANTE)
    }
  })

  it('hora de parede sem fuso passa intacta, e nao ganha deslocamento', async () => {
    const { paraCampoDeData } = await import('../../../frontend/src/utils/formatting.js')
    // E o valor que o proprio formulario acabou de digitar: converter aqui
    // seria inventar um deslocamento que ninguem pediu.
    expect(paraCampoDeData('2026-10-09T14:30', 'datetime-local')).toBe('2026-10-09T14:30')
  })

  it('coluna de DIA CIVIL continua recortada do ISO em UTC', async () => {
    const { paraCampoDeData } = await import('../../../frontend/src/utils/formatting.js')
    // A excecao do `datetime-local` nao pode ter vazado para `date`/`month`:
    // dia civil guarda meia-noite UTC, e converter jogaria o dia para tras.
    expect(paraCampoDeData(MEIA_NOITE_UTC, 'date')).toBe('2026-09-03')
    expect(paraCampoDeData(MEIA_NOITE_UTC, 'month')).toBe('2026-09')
    expect(paraCampoDeData(SO_A_DATA, 'date')).toBe('2026-09-03')
  })

  /**
   * A varredura. O defeito sobreviveu a `paraCampoDeData` existir porque a
   * tela recortava ANTES de chamar a funcao: `String(lead.proxima_acao)
   * .slice(0, 16)` apagava o `Z`, e sem o `Z` nem a funcao certa tem como
   * saber que aquele valor e um instante.
   */
  it('nenhuma tela recorta instante a mao antes de passar pela funcao', () => {
    const suspeitos: string[] = []
    for (const caminho of arquivosDe(PAINEL, ['.js', '.jsx'])) {
      const rel = relativo(caminho)
      if (rel === 'frontend/src/utils/formatting.js') continue
      const codigo = semComentarios(fs.readFileSync(caminho, 'utf8'))
      // `.slice(0, 16)` so serve para cortar um ISO no minuto. Qualquer outro
      // recorte (10, 7, 5) e dia civil e esta coberto pela suite de cima.
      if (/\.slice\(\s*0\s*,\s*16\s*\)/.test(codigo)) suspeitos.push(rel)
    }

    expect(
      suspeitos,
      'Recorte de ISO em 16 caracteres fora de utils/formatting. Isso apaga o ' +
      'fuso e faz o campo mostrar a hora de Greenwich: era o agendamento do ' +
      'lead abrindo 3h adiante e andando mais 3h a cada Salvar. Use ' +
      "paraCampoDeData(valor, 'datetime-local'). " + suspeitos.join(', ')
    ).toEqual([])
  })
})
