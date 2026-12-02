import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * O SENTRY LIGADO — EXERCITADO CONTRA UM COLETOR DE VERDADE.
 *
 * ─── Por que este arquivo existe ──────────────────────────────────────
 *
 * `sentry.test.ts` prova que o modulo e INERTE sem DSN, e ele mesmo declara o
 * limite: *"a suite roda sem `SENTRY_DSN`, entao o caminho exercitado aqui e o
 * desligado"*. Ou seja: **o caminho que importa — o que vai valer no dia em que
 * o DSN existir — nunca rodou uma vez.**
 *
 * Isso e exatamente a forma de defeito que este projeto colheu cinco vezes em
 * 08/09/2026: configuracao que parece ligada e nao esta. Colar o DSN e ver o
 * painel do Sentry vazio seria indistinguivel de "nao houve erro nenhum" — e o
 * painel vazio e justamente o resultado que se espera de um sistema saudavel.
 *
 * ─── Como se prova sem uma conta ──────────────────────────────────────
 *
 * O DSN e so um endereco. Um servidor HTTP local em `127.0.0.1` faz as vezes do
 * Sentry: se o envelope chegar nele, chegaria no Sentry de verdade. Nao ha
 * conta, nao ha rede externa, e a prova e a mesma.
 *
 * ─── Por que processo FILHO, e nao `vi.resetModules()` ────────────────
 *
 * `sentry.ts` chama `Sentry.init` no TOPO do modulo — de proposito, para o SDK
 * instrumentar `http` e `express` antes de eles serem carregados. Num teste, o
 * modulo ja foi avaliado sem DSN antes de qualquer coisa que eu faca, e o SDK
 * guarda estado global que `resetModules` nao desfaz.
 *
 * Um processo separado e o unico jeito de exercitar a inicializacao como ela
 * acontece de verdade: do zero, com a variavel presente desde o comeco.
 */

/** O que o coletor recebeu. */
interface Recebido {
  caminho: string
  corpo: string
}

let servidor: http.Server
let recebidos: Recebido[] = []
let porta = 0

beforeAll(async () => {
  servidor = http.createServer((req, res) => {
    const pedacos: Buffer[] = []
    req.on('data', (c) => pedacos.push(c))
    req.on('end', () => {
      recebidos.push({ caminho: req.url ?? '', corpo: Buffer.concat(pedacos).toString('utf8') })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"id":"aceito-pelo-coletor-de-teste"}')
    })
  })

  await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  porta = (servidor.address() as AddressInfo).port
})

afterAll(async () => {
  await new Promise<void>((resolve) => servidor.close(() => resolve()))
})

/**
 * Roda um trecho num processo NOVO, com o DSN apontando para o coletor.
 *
 * O `tsx` carrega TypeScript direto — sem ele seria preciso construir o
 * projeto antes, e um teste que depende de build passa a falhar por um motivo
 * que nao e o dele.
 */
async function rodarComDsn(codigo: string): Promise<{ saida: string; erro: string; status: number }> {
  const { spawn } = await import('node:child_process')

  return new Promise((resolve) => {
    const filho = spawn(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', codigo],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          SENTRY_DSN: `http://chavedeteste@127.0.0.1:${porta}/42`,
          NODE_ENV: 'test',
          // O modulo importa `config/env.js`, que exige as obrigatorias. Sem
          // isto o processo morre na validacao e o teste acusaria o Sentry por
          // um defeito que nao e dele.
          APP_KEY: process.env.APP_KEY ?? 'base64:Zm9vYmFyMTIzNDU2Nzg5MGFiY2RlZmdoaWprbG1ub3A=',
          JWT_SECRET: process.env.JWT_SECRET ?? 'segredo-de-teste-com-mais-de-16-chars',
          APP_URL: process.env.APP_URL ?? 'http://localhost:5173',
          CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS ?? 'http://localhost:5173',
        },
      },
    )

    let saida = ''
    let erro = ''
    filho.stdout.on('data', (d) => (saida += d))
    filho.stderr.on('data', (d) => (erro += d))
    filho.on('close', (status) => resolve({ saida, erro, status: status ?? -1 }))
  })
}

describe('sentry com DSN — o caminho que hoje nunca roda', () => {
  it('LIGA quando o DSN existe', async () => {
    recebidos = []

    const r = await rodarComDsn(`
      const { sentryLigado } = await import('./src/observabilidade/sentry.ts')
      console.log('LIGADO=' + sentryLigado())
    `)

    expect(r.erro, `o processo filho reclamou:\n${r.erro}`).not.toMatch(/Cannot find|SyntaxError/)
    expect(r.saida, 'o modulo nao ligou mesmo com DSN presente').toContain('LIGADO=true')
  }, 60_000)

  it('o erro CHEGA no coletor — nao basta chamar captureException', async () => {
    recebidos = []

    const r = await rodarComDsn(`
      const Sentry = await import('@sentry/node')
      const { reportarErro } = await import('./src/observabilidade/sentry.ts')

      reportarErro(new Error('defeito-inventado-para-o-teste'), { rota: '/api/exemplo' })

      // \`flush\` e o que separa "chamei" de "chegou". Sem ele o processo morre
      // antes do envio, e o teste passaria verde sobre um Sentry que nao manda
      // nada — que e a cegueira que este arquivo existe para fechar.
      const enviou = await Sentry.flush(15000)
      console.log('FLUSH=' + enviou)
    `)

    expect(r.saida, `saida do filho:\n${r.saida}\n${r.erro}`).toContain('FLUSH=true')

    // O coletor pode receber o corpo logo depois de o filho sair.
    await new Promise((r2) => setTimeout(r2, 500))

    expect(recebidos.length, 'nada chegou ao coletor').toBeGreaterThan(0)

    const tudo = recebidos.map((x) => x.corpo).join('\n')
    expect(tudo, 'o envelope nao carrega a mensagem do erro').toContain('defeito-inventado-para-o-teste')

    // O caminho do envelope carrega o id do projeto do DSN — a prova de que o
    // SDK leu o DSN e nao um padrao qualquer.
    expect(recebidos.some((x) => x.caminho.includes('/42/')), 'o id do projeto do DSN nao foi usado').toBe(true)
  }, 60_000)

  it('o CONTEXTO extra viaja junto — e o corpo da requisicao NAO', async () => {
    recebidos = []

    await rodarComDsn(`
      const Sentry = await import('@sentry/node')
      const { reportarErro } = await import('./src/observabilidade/sentry.ts')
      reportarErro(new Error('com-contexto'), { rota: '/api/clients', tenant_id: 7 })
      await Sentry.flush(15000)
    `)

    await new Promise((r) => setTimeout(r, 500))
    const tudo = recebidos.map((x) => x.corpo).join('\n')

    // O contexto e o que faz o painel do Sentry servir para alguma coisa: sem
    // rota e empresa, todo erro parece o mesmo.
    expect(tudo).toContain('/api/clients')
    expect(tudo).toContain('com-contexto')

    // `sendDefaultPii: false` — o SDK nao pode mandar cabecalho nem corpo, que
    // carregam CPF, endereco e o proprio Authorization. Aqui nao ha requisicao
    // nenhuma, entao a afirmacao e sobre a configuracao chegar ate o envelope.
    expect(tudo).not.toMatch(/authorization|x-tenant-token/i)
  }, 60_000)

  it('EXCECAO NAO TRATADA tambem chega — e e o caso que o vigia nao cobre', async () => {
    recebidos = []

    // Sem `flush` de proposito: o `init` instala um tratador de
    // `uncaughtException` que envia antes de o processo morrer. Se isto falhar,
    // significa que "exceção não tratada de produção" continua morrendo no log
    // — que e a promessa central do modulo.
    const r = await rodarComDsn(`
      await import('./src/observabilidade/sentry.ts')
      setTimeout(() => { throw new Error('estourou-sem-ninguem-pegar') }, 10)
      await new Promise((r) => setTimeout(r, 20000))
    `)

    await new Promise((r2) => setTimeout(r2, 500))
    const tudo = recebidos.map((x) => x.corpo).join('\n')

    expect(
      tudo,
      `nada chegou. O processo saiu com ${r.status}. Se este teste falhar, o Sentry ` +
        'nao esta cobrindo excecao nao tratada — que e o unico flanco que ele existe ' +
        'para cobrir, ja que 500 tratado passa por reportarErro.',
    ).toContain('estourou-sem-ninguem-pegar')
  }, 60_000)
})
