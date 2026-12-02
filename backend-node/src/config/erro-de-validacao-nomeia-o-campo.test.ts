/**
 * A FAIXA VERMELHA TEM DE DIZER QUAL CAMPO.
 *
 * ─── O defeito que esta guarda existe para impedir ────────────────────
 *
 * A API recusa nomeando o campo — `{ errors: { imei: ["Required"] } }` — e a
 * tela mostrava `Object.values(errors)[0]`, que **descarta a chave**. O usuario
 * lia a palavra `Required`, sozinha e em ingles, sem saber a que campo ela se
 * referia. E nenhum campo tinha asterisco, entao a mensagem nao apontava para
 * lugar nenhum.
 *
 * ─── Por que uma GUARDA, e nao so a correcao ──────────────────────────
 *
 * Porque isto ja foi corrigido uma vez e voltou. A linha do tempo:
 *
 *   03/09/2026  achado no cadastro de empresa — o dono clicava Salvar e "nao
 *               acontecia nada", com seis campos faltando no fim do modal.
 *               Corrigido em `Tenants.jsx`.
 *   08/09/2026  o MESMO sintoma no cadastro de rastreador. A varredura mostrou
 *               que a correcao tinha ficado numa copia so, e que outras vinte
 *               telas seguiam com o defeito intacto.
 *
 * Entre as duas datas nada acusou, porque `Object.values(errors)[0]` **nao da
 * erro**: ele devolve uma string, a tela pinta a faixa vermelha, e tudo parece
 * ter funcionado. Sem esta guarda, a terceira vez e questao de tempo — basta
 * alguem copiar o bloco de `catch` de uma tela antiga para uma tela nova.
 *
 * ─── Por que remover comentario antes de procurar ─────────────────────
 *
 * Os comentarios da propria correcao CITAM `Object.values(errors)[0]`, para
 * preservar o motivo. Uma guarda que acusasse a documentacao que a explica
 * seria desligada por barulho no primeiro dia — foi a licao de
 * `alarme-que-nunca-zera` na v6.8.42.
 */
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
// A peca de verdade, e nao uma copia das frases dela.
import { traduzir } from '../../../frontend/src/utils/erroDeValidacao.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentarios } from '../test-support/sem-comentarios.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')
const PAINEL = path.resolve(RAIZ, 'frontend/src')
const CASA = 'frontend/src/utils/erroDeValidacao.js'

function arquivosDe(dir: string, acc: string[] = []): string[] {
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entrada.name)
    if (entrada.isDirectory()) arquivosDe(p, acc)
    else if (entrada.name.endsWith('.js') || entrada.name.endsWith('.jsx')) acc.push(p)
  }
  return acc
}

const relativo = (p: string) => path.relative(RAIZ, p).split(path.sep).join('/')

/**
 * Quem descarta a chave do erro, fora de comentario.
 *
 * Casa as duas formas que existiam no painel: `Object.values(errors)[0]` e
 * `Object.values(errors).flat()[0]`. As duas devolvem a MENSAGEM sem o nome do
 * campo — que e o defeito, independentemente do encadeamento.
 */
const DESCARTA_A_CHAVE = /Object\.values\(\s*errors\s*\)/

function quemDescartaAChave(): string[] {
  const achados: string[] = []
  for (const caminho of arquivosDe(PAINEL)) {
    const codigo = semComentarios(fs.readFileSync(caminho, 'utf8'))
    if (DESCARTA_A_CHAVE.test(codigo)) achados.push(relativo(caminho))
  }
  return achados.sort()
}

describe('a recusa de validacao nomeia o campo', () => {
  it('a varredura enxerga o painel', () => {
    // A COLHEITA ANTES DO RESULTADO. Varredura que nao le arquivo nenhum tem o
    // mesmo verde de varredura satisfeita — a cegueira que este projeto ja
    // pagou quatro vezes (byte 0x08 na v6.6.3, prefixo de rota na v6.8.6,
    // item de menu na v6.8.5, trava do `.env` na v6.8.30).
    const arquivos = arquivosDe(PAINEL).map(relativo)
    expect(arquivos.length, 'nao li arquivo nenhum do painel').toBeGreaterThan(50)

    // E as telas que TINHAM o defeito estao entre as varridas — sem isto, um
    // filtro quebrado passaria por "nenhum problema".
    for (const tela of [
      'frontend/src/components/CrudPage.jsx',
      'frontend/src/pages/Vehicles.jsx',
      'frontend/src/pages/PlatformPlans.jsx',
      'frontend/src/pages/Tenants.jsx',
    ]) {
      expect(arquivos, `${tela} ficou fora da varredura`).toContain(tela)
    }
  })

  it('nenhuma tela descarta o nome do campo', () => {
    expect(
      quemDescartaAChave(),
      'Esta tela mostra a mensagem do validador SEM o nome do campo. O usuario le ' +
        '"Required", em ingles e sozinho, sem saber o que preencher — e nenhum campo ' +
        `tem asterisco, entao a mensagem nao aponta para lugar nenhum. Use ` +
        `\`erroAoSalvar\` de ${CASA}, que nomeia CADA campo recusado.`,
    ).toEqual([])
  })

  it('a peca compartilhada existe e nomeia TODOS os campos, nao so o primeiro', () => {
    const fonte = fs.readFileSync(path.resolve(RAIZ, CASA), 'utf8')
    const codigo = semComentarios(fonte)

    for (const exportado of ['traduzir', 'rotulosDe', 'mensagemDeRecusa', 'erroAoSalvar']) {
      expect(codigo, `${CASA} nao exporta \`${exportado}\``).toContain('export function ' + exportado)
    }

    // Percorre as chaves, e nao pega uma so: com seis campos faltando, corrigir
    // um de cada vez sao seis viagens ate o fim do modal.
    expect(codigo, 'a mensagem voltou a mostrar um campo so').toContain('Object.keys(errors')

    // A traducao precisa cobrir o `Required` cru, que e o texto exato que o Zod
    // produz para campo ausente e o que apareceu nas duas vezes.
    expect(codigo).toContain("'Required'")
  })

  it('o CrudPage extrai o rotulo do proprio formulario, sem mapa a mao', () => {
    const codigo = semComentarios(
      fs.readFileSync(path.resolve(RAIZ, 'frontend/src/components/CrudPage.jsx'), 'utf8'),
    )
    // O mapa sai de `formFields`, que e a MESMA declaracao que desenha a tela.
    // Um mapa escrito a mao foi o que impediu a correcao de 03/09 de viajar:
    // leva-la adiante custaria manter vinte mapas.
    expect(codigo, 'o CrudPage nao deriva o rotulo de formFields').toContain('rotulosDe(formFields)')
  })

  it('o formulario mostra quais campos sao obrigatorios', () => {
    const codigo = semComentarios(
      fs.readFileSync(path.resolve(RAIZ, 'frontend/src/components/CrudPage.jsx'), 'utf8'),
    )
    // 44 campos do painel declaram `required: true` e nenhum mostrava isso: o
    // formulario sabia o que era obrigatorio e nao contava. O `required` do
    // HTML no input nao resolve — o Salvar e um `onClick`, entao o navegador
    // nunca chega a validar.
    expect(
      codigo,
      'o rotulo do CrudPage voltou a esconder o asterisco de campo obrigatorio',
    ).toContain("{field.required && ' *'}")
  })
})

describe('a guarda enxerga o defeito', () => {
  /**
   * Sem isto, "nenhuma tela descarta o nome do campo" seria indistinguivel de
   * "nao sei procurar". Os dois trechos sao as formas EXATAS que estavam no
   * painel ate 08/09/2026.
   */
  it('reprova as duas formas que existiam, e nao reprova a correta', () => {
    const comoEstavaNoCrudPage = `
      const errors = err.response?.data?.errors
      if (errors) {
        const firstErr = Object.values(errors)[0]
        setFormError(Array.isArray(firstErr) ? firstErr[0] : firstErr)
      }
    `
    const comoEstavaEmVehicles = `
      if (errors) { setFormError(Object.values(errors).flat()[0]) }
    `
    const corrigido = `
      setFormError(erroAoSalvar(err, rotulosDe(formFields)))
    `

    expect(DESCARTA_A_CHAVE.test(semComentarios(comoEstavaNoCrudPage))).toBe(true)
    expect(DESCARTA_A_CHAVE.test(semComentarios(comoEstavaEmVehicles))).toBe(true)
    expect(DESCARTA_A_CHAVE.test(semComentarios(corrigido))).toBe(false)
  })

  it('nao acusa a documentacao que explica o defeito', () => {
    // O comentario da correcao CITA o trecho de proposito, para preservar o
    // motivo. Se a guarda o acusasse, seria desligada por barulho.
    const soComentario = `
      // Antes daqui saia \`Object.values(errors)[0]\`, que descarta a chave.
      /* Object.values(errors).flat()[0] tambem descartava. */
      setFormError(erroAoSalvar(err, rotulos))
    `
    expect(DESCARTA_A_CHAVE.test(semComentarios(soComentario))).toBe(false)
  })
})

/*
 * ─── O MOTIVO TAMBEM PRECISA ESTAR EM PORTUGUES ───────────────────────
 *
 * Achado em 08/09/2026, no cadastro de vendedor: comissao de 150% foi recusada
 * com "Comissão (%): Number must be less than or equal to 100". O NOME do
 * campo ja vinha traduzido — era a correcao do mesmo dia funcionando —, e o
 * MOTIVO chegava cru, em ingles, num painel inteiro em portugues.
 *
 * Estes testes nao comparam com uma copia das frases: eles pedem as mensagens
 * ao PROPRIO Zod, que e quem as produz em producao. Assim a guarda reprova no
 * dia em que uma atualizacao do Zod mudar o texto — que e exatamente o dia em
 * que a traducao para de casar e volta a vazar ingles sem nada acusar.
 */
describe('o motivo da recusa chega em portugues', () => {
  const zod = z

  /** Pede ao Zod a mensagem real de uma recusa. */
  function mensagemDoZod(schema: z.ZodTypeAny, valor: unknown): string {
    const r = schema.safeParse(valor)
    expect(r.success, 'o valor de teste PASSOU — nao ha recusa para traduzir').toBe(false)
    if (r.success) return ''
    return r.error.issues[0]!.message
  }

  const CASOS: Array<{ nome: string; schema: z.ZodTypeAny; valor: unknown; esperado: string }> = [
    { nome: 'campo ausente', schema: zod.string(), valor: undefined, esperado: 'obrigatório' },
    { nome: 'teto numerico', schema: zod.number().max(100), valor: 150, esperado: 'no máximo 100' },
    { nome: 'piso numerico', schema: zod.number().min(0), valor: -5, esperado: 'no mínimo 0' },
    { nome: 'menor que', schema: zod.number().lt(10), valor: 10, esperado: 'precisa ser menor que 10' },
    { nome: 'maior que', schema: zod.number().gt(0), valor: 0, esperado: 'precisa ser maior que 0' },
    { nome: 'tipo errado', schema: zod.number(), valor: 'abc', esperado: 'precisa ser um número' },
    { nome: 'e-mail', schema: zod.string().email(), valor: 'nao-e-email', esperado: 'e-mail inválido' },
    { nome: 'minimo de texto', schema: zod.string().min(12), valor: 'curta', esperado: 'mínimo 12 caracteres' },
    { nome: 'maximo de texto', schema: zod.string().max(3), valor: 'texto longo', esperado: 'máximo 3 caracteres' },
  ]

  // A COLHEITA, antes do resultado: se `traduzir` nao for importavel, ou se o
  // Zod deixar de recusar, os testes abaixo passariam sobre o nada.
  it('a peca traduz, e o Zod recusa de verdade', () => {
    expect(typeof traduzir).toBe('function')
    for (const caso of CASOS) {
      expect(mensagemDoZod(caso.schema, caso.valor).length, caso.nome).toBeGreaterThan(0)
    }
  })

  it.each(CASOS)('traduz a recusa de $nome', ({ schema, valor, esperado }) => {
    expect(traduzir(mensagemDoZod(schema, valor))).toBe(esperado)
  })

  it('nenhuma recusa do Zod escapa em ingles', () => {
    // As palavras que denunciam texto nao traduzido. Nao e lista de mensagens
    // (que envelheceria): e o vocabulario que so aparece quando a traducao
    // nao casou e a frase crua passou inteira.
    const INGLES = /\b(Number|Required|Invalid|Expected|String|must|greater|less|than|characters?)\b/
    for (const caso of CASOS) {
      const traduzida = traduzir(mensagemDoZod(caso.schema, caso.valor))
      expect(INGLES.test(traduzida), `"${caso.nome}" vazou ingles: ${traduzida}`).toBe(false)
    }
  })

  it('mensagem escrita a mao no backend passa inteira', () => {
    // Nem tudo e do Zod. `motivoDeSenhaFraca` e o aviso de documento duplicado
    // ja vem em portugues e explicam o que "obrigatorio" nao explicaria —
    // traduzir por cima destruiria a explicacao.
    const propria = 'Ja existe um rastreador com este IMEI nesta empresa.'
    expect(traduzir(propria)).toBe(propria)
  })
})
