import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * TODO LINK QUE VAI AO CLIENTE FINAL PRECISA TER UMA TELA DO OUTRO LADO.
 *
 * ─── O defeito que este arquivo generaliza ────────────────────────────
 *
 * O sistema monta quatro links e os manda por WhatsApp e e-mail para gente
 * que NAO tem login: fatura, pesquisa de satisfacao, indicacao e assinatura de
 * contrato. Cada um e uma promessa — "clique aqui" — e a promessa se cumpre
 * numa rota do painel que alguem precisa ter criado.
 *
 * Nada ligava as duas pontas, e o resultado apareceu duas vezes em 25/08/2026:
 *
 *   - `linkDeAssinatura` apontava para `/api/contracts/sign/...`, a rota da
 *     API, que responde JSON. E, como o dominio vinha do corpo da requisicao e
 *     ninguem o mandava, o cliente recebia um caminho relativo — texto, nao
 *     link. O contrato podia ser assinado por `curl` e por mais ninguem.
 *   - `linkDaFatura` apontava para `/portal/faturas/:id`, uma rota que o painel
 *     NAO servia: quem clicava em "pague sua fatura" caia no login de um
 *     sistema onde nunca teve conta. Pior, o endereco era o id SEQUENCIAL da
 *     fatura — mesmo com a pagina no ar, trocar um digito abriria a cobranca
 *     de outro cliente. Corrigido no mesmo dia: a pagina existe e o link
 *     carrega token.
 *
 * Os dois falham do mesmo jeito silencioso: o backend responde 200, a mensagem
 * sai, o log fica limpo, e quem clica vai parar em outro lugar. Quem descobre
 * e o cliente.
 *
 * ─── O que se verifica ────────────────────────────────────────────────
 *
 * Para cada link publico declarado em `core/url-publica.ts`, o `App.jsx` tem
 * de declarar uma rota com o mesmo caminho estatico. O nome do parametro nao
 * importa (`:token` x `:code`); o prefixo, sim.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')

const ler = (p: string) => fs.readFileSync(path.join(RAIZ, p), 'utf8')

/**
 * Links que ainda NAO tem tela, com o motivo.
 *
 * Existe pelo mesmo motivo da lista `SEM_DADO_PESSOAL` do levantamento de
 * privacidade: sem ela, o jeito mais facil de calar o alerta seria afrouxar o
 * detector — e ai o proximo link orfao passaria junto. Cada linha e uma
 * decisao registrada, com data, e nao uma excecao.
 */
const SEM_TELA_AINDA: Record<string, string> = {
  // Vazia desde 25/08/2026. O unico morador era `/portal/faturas`, e ele saiu
  // no mesmo dia em que entrou: a pagina publica da fatura passou a existir
  // (`/portal/fatura/:token`, frontend/src/pages/FaturaPublica.jsx) e o link
  // deixou de carregar o id sequencial da fatura, que era adivinhavel.
  //
  // Vazia NAO significa inutil: e aqui que entra o proximo link que nascer sem
  // tela, com a data e o motivo. Lista de excecao so vale enquanto custa
  // escrever a linha.
}

/**
 * Endereços de `url-publica.ts` que NAO vao para uma pessoa.
 *
 * Nem toda URL publica e um link que alguem clica. `urlDeWebhookDeCobranca`
 * entrou em 12/09/2026 (v6.8.48) e vai no corpo da COBRANCA, para o gateway
 * chamar de volta — exigir tela do painel para ela e a pergunta errada, e a
 * guarda reprovava por isso.
 *
 * NAO cabe em `SEM_TELA_AINDA`: aquela lista diz "ainda", e promete que a tela
 * nasce um dia. Esta diz "nunca" — e a diferenca importa, porque uma excecao
 * com o motivo errado vira, na proxima leitura, uma tarefa que ninguem deveria
 * fazer. E o mesmo vocabulario que `rotas-com-tela.test.ts` ja usa para
 * webhook, bot e health: portas para outro programa.
 *
 * O valor delas nao e menor — e OUTRO, e esta cobrado abaixo: elas precisam
 * casar com uma rota que a API sirva.
 */
const PARA_OUTRO_PROGRAMA: Record<string, string> = {
  '/api/webhooks/cobranca': 'o gateway chama de volta; quem responde e a API, e nao o painel',
}

/** Os caminhos que `core/url-publica.ts` promete, sem o parametro final. */
function linksDeclarados(): Array<{ helper: string; prefixo: string }> {
  const fonte = ler('backend-node/src/core/url-publica.ts')
  const saida: Array<{ helper: string; prefixo: string }> = []
  // export const linkX = (...) => urlPublica(`/portal/algo/${...}`)
  for (const m of fonte.matchAll(/export const (\w+)\s*=[^=]*=>\s*urlPublica\(`([^`$]*)/g)) {
    const prefixo = (m[2] ?? '').replace(/\/+$/, '')
    if (prefixo) saida.push({ helper: m[1]!, prefixo })
  }
  return saida
}

/** As rotas publicas que o painel declara. */
function rotasDoPainel(): string[] {
  const app = ler('frontend/src/App.jsx')
  return [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]!)
}

describe('links publicos: quem recebe o link encontra uma tela', () => {
  const declarados = linksDeclarados()
  const rotas = rotasDoPainel()

  it('o detector enxerga os links — senao o arquivo inteiro e teatro', () => {
    // Regex quebrado faria o `for` abaixo nao iterar, e a suite passaria verde
    // sem ter conferido nada. Mesmo cuidado da guarda de dado pessoal.
    expect(declarados.length).toBeGreaterThanOrEqual(4)
    expect(declarados.map((d) => d.helper)).toContain('linkDeAssinatura')
    expect(rotas.length).toBeGreaterThan(10)
  })

  for (const { helper, prefixo } of linksDeclarados()) {
    if (PARA_OUTRO_PROGRAMA[prefixo]) continue

    it(`${helper} (${prefixo}) tem rota no painel`, () => {
      const temRota = rotas.some((r) => r === prefixo || r.startsWith(`${prefixo}/`))
      if (SEM_TELA_AINDA[prefixo]) {
        // Excecao registrada: o teste cobra que ela continue verdadeira. No dia
        // em que a tela nascer, esta linha falha e a excecao sai da lista.
        expect(temRota, `${prefixo} ganhou tela — tire-o de SEM_TELA_AINDA`).toBe(false)
        return
      }
      expect(temRota, `${helper} manda o cliente para ${prefixo}, e o painel nao serve essa rota`).toBe(true)
    })
  }
})

describe('o link de assinatura nao volta a apontar para a API', () => {
  const contratos = ler('backend-node/src/modules/contracts/contracts.routes.ts')

  it('nenhum link de assinatura e montado com o caminho da API', () => {
    // O texto que ia por WhatsApp continha `/api/contracts/sign/` — a rota que
    // responde JSON. Quem colasse no navegador via `{"success":true,...}`.
    expect(contratos).not.toContain("'/api/contracts/sign/' +")
    expect(contratos).not.toContain('`/api/contracts/sign/${')
  })

  it('o dominio nao volta a vir do corpo da requisicao', () => {
    // `base_url` continua aceito para nao quebrar integracao antiga, mas nao
    // pode voltar a DECIDIR para onde o cliente vai.
    expect(contratos).not.toContain('input.base_url ??')
  })
})

/**
 * O ENDERECO QUE VAI PARA A MAQUINA TAMBEM PRECISA LEVAR A ALGUM LUGAR.
 *
 * Tirar o webhook da cobranca de tela nao pode virar tirar de conferencia. O
 * erro dele e mais silencioso que o do link de pessoa: o gateway entrega a
 * notificacao a um 404, desiste depois de algumas tentativas, e a partir dai o
 * cliente PAGA e a fatura fica pendente para sempre, com a regua perseguindo
 * quem ja pagou. Foi o incidente de 28/08/2026, e passou dias sem sintoma.
 *
 * Ninguem ligava as duas pontas: o endereco e montado em `url-publica.ts` e a
 * rota vive em `webhooks.routes.ts`. Renomear uma sem a outra compila, passa
 * na suite, e so aparece quando um cliente reclama de cobranca ja paga.
 */
describe('endereco para outro programa: a API atende quem for chamado', () => {
  const rotasDaApi = (() => {
    const dir = path.join(RAIZ, 'backend-node/src/modules')
    const caminhos: string[] = []
    const varrer = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name)
        if (e.isDirectory()) varrer(full)
        else if (e.name.endsWith('.routes.ts')) {
          const fonte = fs.readFileSync(full, 'utf8')
          for (const m of fonte.matchAll(/\.(?:get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
            caminhos.push(m[1]!)
          }
        }
      }
    }
    varrer(dir)
    return caminhos
  })()

  it('a varredura enxerga as rotas da API', () => {
    // Sem isto, um regex quebrado faria todo o bloco abaixo passar por vazio.
    expect(rotasDaApi.length).toBeGreaterThan(100)
    expect(Object.keys(PARA_OUTRO_PROGRAMA).length).toBeGreaterThan(0)
  })

  for (const [prefixo, motivo] of Object.entries(PARA_OUTRO_PROGRAMA)) {
    it(`${prefixo} e servido pela API (${motivo})`, () => {
      // O helper monta o endereco completo, com `/api`; a rota e declarada sem
      // ele, porque o router inteiro e montado sob `/api`.
      const semApi = prefixo.replace(/^\/api/, '')
      const atendida = rotasDaApi.some((r) => r === semApi || r.startsWith(`${semApi}/`))
      expect(
        atendida,
        `${prefixo} e enviado para um programa de fora, e nenhuma rota da API ` +
        'responde nesse caminho. Quem chamar recebe 404 — e no caso do webhook ' +
        'de cobranca isso significa fatura paga que fica pendente para sempre.'
      ).toBe(true)
    })
  }

  it('nenhuma excecao de PARA_OUTRO_PROGRAMA esta vencida', () => {
    const declarados = linksDeclarados().map((d) => d.prefixo)
    const orfas = Object.keys(PARA_OUTRO_PROGRAMA).filter((p) => !declarados.includes(p))
    expect(
      orfas,
      'Excecao que deixou de ser verdade: o endereco saiu de url-publica.ts. ' +
      'Tire da lista. ' + orfas.join(', ')
    ).toEqual([])
  })
})
