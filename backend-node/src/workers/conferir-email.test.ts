import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { prisma } from '../config/database.js'
import { conferirServidoresDeEmail, _esquecerConferencia } from './conferir-email.js'

/**
 * A CONFERENCIA DIARIA DO SERVIDOR DE E-MAIL.
 *
 * ─── O caso que ela existe para pegar ─────────────────────────────────
 * Servidor cadastrado, todos os campos preenchidos, tela dizendo
 * "configurado" — e recusando a conexao. Senha trocada no provedor, conta
 * suspensa, IP bloqueado, ou `secure` na porta errada (o erro real de
 * 25/08/2026). Nesse estado as outras duas guardas do vigia ficam em ZERO,
 * porque elas enxergam ausencia, nao recusa.
 *
 * ─── O que os testes travam ───────────────────────────────────────────
 *  1. servidor que recusa e ACUSADO, com o motivo que ele deu;
 *  2. servidor que aceita NAO e acusado — alerta que nunca zera vira ruido;
 *  3. empresas que usam o MESMO servidor viram UMA conexao, e nao N;
 *  4. a conferencia nao se repete antes de 24h — 144 autenticacoes por dia
 *     sem nada a enviar e, para o provedor, indistinguivel de abuso.
 *
 * O verificador entra por parametro: um teste que abrisse conexao de verdade
 * dependeria da internet e do humor de um relay de terceiro.
 */

let api: ApiDeTeste
let tenantId: number

/** Servidor que "aceita". */
const aceita = async () => { /* verify() sem erro */ }
/** Servidor que recusa, com a mensagem que o provedor daria. */
const recusa = async () => { throw new Error('535 5.7.8 Authentication credentials invalid') }

async function gravarSmtp(campos: Record<string, unknown>) {
  const r = await api.post('/api/integrations', { tipo: 'smtp', status: 'ativo', ...campos })
  expect([200, 201], `gravar devolveu ${r.status}`).toContain(r.status)
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

beforeEach(async () => {
  _esquecerConferencia()
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: BigInt(tenantId), tipo: 'smtp' } })
})

afterAll(async () => {
  _esquecerConferencia()
  // Outras suites perguntam se ha e-mail configurado para este tenant: deixar
  // a linha viva mudaria a resposta delas conforme a ordem de execucao.
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: BigInt(tenantId), tipo: 'smtp' } })
  await api.encerrar()
})

describe('conferencia do servidor de e-mail', () => {
  it('servidor que recusa e acusado, com o motivo que ele deu', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'u@exemplo.invalido', senha: 's' })

    const r = await conferirServidoresDeEmail({ verificar: recusa, forcar: true })
    const meu = r.find((s) => s.identidade.includes('smtp.exemplo.invalido'))

    expect(meu, 'o servidor cadastrado tem de aparecer na conferencia').toBeDefined()
    expect(meu!.ok).toBe(false)
    // O motivo importa tanto quanto o alerta: "recusou" sem o texto do
    // provedor manda o operador adivinhar entre senha, conta e reputacao.
    expect(meu!.erro).toContain('Authentication credentials invalid')
  })

  it('servidor que aceita nao vira alerta', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'u@exemplo.invalido', senha: 's' })

    const r = await conferirServidoresDeEmail({ verificar: aceita, forcar: true })
    expect(r.filter((s) => !s.ok)).toHaveLength(0)
  })

  it('a identidade do servidor NAO carrega a senha', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'u@exemplo.invalido', senha: 'senha-secreta' })

    const r = await conferirServidoresDeEmail({ verificar: aceita, forcar: true })
    // A identidade vai para log e para a mensagem do alerta. Uma impressao que
    // carregue a senha acaba no primeiro log de diagnostico de alguem.
    expect(JSON.stringify(r)).not.toContain('senha-secreta')
    expect(r.some((s) => s.identidade.includes('smtp.exemplo.invalido:587'))).toBe(true)
  })

  it('empresas com o MESMO servidor viram uma conexao so', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'u@exemplo.invalido', senha: 's' })

    let conexoes = 0
    const contando = async () => { conexoes += 1 }
    const r = await conferirServidoresDeEmail({ verificar: contando, forcar: true })

    // Uma chamada por SERVIDOR distinto — nunca mais de uma por identidade.
    expect(conexoes).toBe(r.length)
    expect(new Set(r.map((s) => s.identidade)).size).toBe(r.length)
  })

  it('nao repete antes de 24h, e repete depois', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'u@exemplo.invalido', senha: 's' })

    let conexoes = 0
    const contando = async () => { conexoes += 1 }
    const inicio = 1_700_000_000_000

    await conferirServidoresDeEmail({ verificar: contando, agora: inicio })
    const depoisDaPrimeira = conexoes
    expect(depoisDaPrimeira).toBeGreaterThan(0)

    // Meio dia depois: nada de novo. 144 autenticacoes por dia sem ter o que
    // enviar e, para o provedor, o padrao de quem esta testando credencial.
    await conferirServidoresDeEmail({ verificar: contando, agora: inicio + 12 * 3600_000 })
    expect(conexoes).toBe(depoisDaPrimeira)

    // Passado o dia, confere de novo.
    await conferirServidoresDeEmail({ verificar: contando, agora: inicio + 25 * 3600_000 })
    expect(conexoes).toBeGreaterThan(depoisDaPrimeira)
  })

  /**
   * O buraco que o intervalo de 24h sozinho NAO fechava.
   *
   * `ultima` so e gravada depois de todas as conexoes terminarem. Duas
   * chamadas que comecem antes disso passam as duas pela guarda e abrem
   * conexao as duas — anulando na pratica a garantia de "uma conexao por
   * servidor por dia" que este arquivo inteiro existe para sustentar.
   *
   * E acontece de verdade: a rota de saude e o vigia chamam a mesma funcao, e
   * o vigia acorda a cada 10 minutos. Bastava um monitor externo bater no
   * `/health` no instante errado.
   *
   * Quem apontou foi o ESLint, com `require-atomic-updates`. Era erro de lint
   * e era defeito.
   */
  it('duas chamadas ao mesmo tempo abrem UMA rodada, e nao duas', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'u@exemplo.invalido', senha: 's' })

    let conexoes = 0
    const devagar = async () => {
      conexoes += 1
      // Segura a rodada aberta tempo suficiente para a segunda chamada
      // chegar. Sem a espera, a primeira terminaria antes e o teste passaria
      // mesmo com o defeito de volta.
      await new Promise((r) => setTimeout(r, 30))
    }

    const [a, b] = await Promise.all([
      conferirServidoresDeEmail({ verificar: devagar, forcar: true }),
      conferirServidoresDeEmail({ verificar: devagar, forcar: true }),
    ])

    expect(conexoes, 'a segunda chamada abriu conexao propria').toBe(a.length)
    // As duas recebem o MESMO resultado: quem chegou no meio esperou a rodada
    // que ja corria, em vez de comecar outra.
    expect(b).toEqual(a)
  })

  it('rodada que falha nao deixa a verificacao travada para sempre', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'u@exemplo.invalido', senha: 's' })

    // `porServidor` falhando (banco fora, por exemplo) rejeita a promessa da
    // rodada. Se a marca de "em andamento" ficasse de pe, toda chamada futura
    // devolveria a mesma falha — e o sintoma seria silencio, igual ao de
    // "esta tudo bem".
    const explode = async () => { throw new Error('535 recusou') }
    const r1 = await conferirServidoresDeEmail({ verificar: explode, forcar: true })
    expect(r1.some((s) => !s.ok)).toBe(true)

    let conexoes = 0
    const contando = async () => { conexoes += 1 }
    await conferirServidoresDeEmail({ verificar: contando, forcar: true })
    expect(conexoes, 'a rodada seguinte nao aconteceu').toBeGreaterThan(0)
  })
})
