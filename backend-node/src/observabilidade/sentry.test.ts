import { describe, it, expect } from 'vitest'
import { sentryLigado, reportarErro } from './sentry.js'
import { env } from '../config/env.js'

/**
 * A promessa deste modulo e ser INERTE sem DSN.
 *
 * Vale testar porque a falha seria silenciosa nos dois sentidos: ligado sem
 * querer, manda dado de cliente para fora sem ninguem pedir; desligado sem
 * querer, o painel fica vazio e todo mundo conclui que nao ha erro nenhum.
 *
 * A suite roda sem `SENTRY_DSN`, entao o caminho exercitado AQUI e o desligado —
 * que e exatamente o estado em que o sistema esta hoje em producao.
 *
 * ─── O outro caminho tem arquivo proprio desde 08/09/2026 ────────────
 *
 * Este cabecalho dizia que o caminho LIGADO nao era exercitado, e isso era
 * verdade: o unico que importa — o que vai valer no dia em que o DSN existir —
 * nunca tinha rodado. `sentry.ligado.test.ts` o exercita contra um coletor HTTP
 * local, num processo separado (o `init` roda no topo do modulo, e o SDK guarda
 * estado global que `resetModules` nao desfaz).
 *
 * O DSN e so um endereco: se o envelope chega no coletor local, chegaria no
 * Sentry de verdade. Nao ha conta, nao ha rede externa, e a prova e a mesma.
 */

describe('sentry — inerte sem DSN', () => {
  it('nao liga quando SENTRY_DSN nao esta definido', () => {
    // Se este teste falhar com DSN presente no ambiente, nao e defeito: e o
    // ambiente que mudou. A afirmacao e sobre a relacao entre os dois.
    expect(sentryLigado()).toBe(Boolean(env.SENTRY_DSN))
  })

  it('reportarErro nao lanca com o modulo desligado', () => {
    if (env.SENTRY_DSN) return
    expect(() => reportarErro(new Error('erro de teste'))).not.toThrow()
    expect(() => reportarErro(new Error('com contexto'), { rota: '/api/x' })).not.toThrow()
  })

  // O `try/catch` dentro de `reportarErro` continua descoberto, e de proposito:
  // ele so corre com o modulo LIGADO e com o SDK falhando, e forjar essa falha
  // exigiria injetar a funcao de captura so para o teste ver — desenhar o
  // codigo para o teste, e nao para o problema.
  //
  // O que NAO esta mais descoberto e o caminho ligado em si: ver
  // `sentry.ligado.test.ts`.

  it('nao aceita valor nao-Error sem quebrar', () => {
    // `catch` pega qualquer coisa: string, objeto, undefined.
    expect(() => reportarErro('texto solto')).not.toThrow()
    expect(() => reportarErro(undefined)).not.toThrow()
    expect(() => reportarErro({ algo: 'estranho' })).not.toThrow()
  })
})
