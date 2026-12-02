import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../test-support/api.js'
import { prisma } from '../config/database.js'
import { FAIXA_IP_DO_CLIENTE } from '../test-support/enderecos-de-teste.js'

/**
 * DE QUEM E O IP QUE O SISTEMA CONTA.
 *
 * ─── O defeito que este arquivo trava ─────────────────────────────────
 * A fila de producao tem DOIS proxies:
 *
 *     cliente → nginx do HOST → container rastor-web → container da API
 *
 * e `app.set('trust proxy', ...)` estava em `1`. O Express descartava so o
 * socket e devolvia o ULTIMO item do `X-Forwarded-For` — o endereco que o
 * rastor-web anexou. Resultado: **toda requisicao de producao vinha de
 * `172.18.0.1`**, o gateway do Docker.
 *
 * O limite de login e por IP (5 a cada 5 minutos). Com um IP so para o mundo
 * inteiro, cinco senhas erradas de qualquer pessoa travavam o login de TODAS
 * as empresas — o freio contra forca bruta virava o caminho para derrubar o
 * painel.
 *
 * ─── Por que ninguem tinha visto ──────────────────────────────────────
 * Porque o IP nunca aparecia em lugar nenhum: ele so era usado para CONTAR.
 * Quem apareceu com ele foi a trilha de auditoria, em 25/08/2026, na primeira
 * linha que gravou em producao.
 *
 * Por isso o teste confere pela trilha: ela e o unico lugar onde o valor
 * resolvido fica gravado e observavel.
 *
 * ─── Por que o cabecalho do teste tem dois enderecos ──────────────────
 * `X-Forwarded-For: "<cliente>, 172.18.0.1"` e exatamente o que a API recebe
 * em producao — conferido no log do container. O primeiro e o cliente de
 * verdade; o segundo foi anexado pelo rastor-web ao falar com a API.
 *
 * Com `trust proxy: 1` este teste devolveria `172.18.0.1` e falharia. E essa a
 * unica coisa que ele existe para impedir.
 */

const CLIENTE = '191.204.234.213'
const GATEWAY_DO_DOCKER = '172.18.0.1'

/**
 * O endereco que o cliente INVENTA a esquerda da cadeia.
 *
 * Vem da faixa desta suite, e nao da 203.0.113 que usava antes: aquela e do
 * `auth.ratelimit`, cujo gerador percorre `.1` ate `.250` e grava na trilha
 * a cada login. Os dois testes se derrubavam em rodada cheia — este afirmava
 * que nao havia linha com o endereco, e o vizinho acabava de escrever uma.
 */
const INVENTADO = `${FAIXA_IP_DO_CLIENTE}.9`

let api: ApiDeTeste

const linhasDe = (ip: string) =>
  prisma.trilha_de_auditoria.findMany({ where: { ip }, orderBy: { id: 'desc' } })

async function esperarLinha(ip: string) {
  for (let i = 0; i < 60; i++) {
    const linhas = await linhasDe(ip)
    if (linhas.length) return linhas[0]
    await new Promise((ok) => setTimeout(ok, 25))
  }
  return null
}

async function limpar() {
  await prisma.trilha_de_auditoria.deleteMany({
    where: { ip: { in: [CLIENTE, GATEWAY_DO_DOCKER, INVENTADO] } },
  })
}

beforeAll(async () => {
  api = await subirApi()
  await limpar()
})

afterAll(async () => {
  await limpar()
  await api.encerrar()
})

describe('o IP atravessa os dois proxies', () => {
  it('devolve o do cliente, e nao o do ultimo proxy', async () => {
    // Sem token: a resposta e 401, que a trilha grava (recusa e evento de
    // seguranca). Nao mexe em dado nenhum — o que se quer aqui e so o IP.
    await api.post('/api/clients', { nome: 'IP' }, {
      token: null,
      headers: { 'x-forwarded-for': `${CLIENTE}, ${GATEWAY_DO_DOCKER}` },
    })

    const linha = await esperarLinha(CLIENTE)
    expect(linha, `nenhuma linha com o IP do cliente (${CLIENTE})`).not.toBeNull()
    expect(linha!.ip).toBe(CLIENTE)
    expect(await linhasDe(GATEWAY_DO_DOCKER)).toHaveLength(0)
  })

  it('endereco inventado pelo cliente continua sendo ignorado', async () => {
    // Um proxy a mais do que a fila real: o primeiro item foi escrito por quem
    // chamou. Ele nao pode virar o IP contado, senao trocar o cabecalho a cada
    // tentativa apaga o rate limit.
    await api.post('/api/clients', { nome: 'IP' }, {
      token: null,
      headers: { 'x-forwarded-for': `${INVENTADO}, ${CLIENTE}, ${GATEWAY_DO_DOCKER}` },
    })

    const linha = await esperarLinha(CLIENTE)
    expect(linha!.ip).toBe(CLIENTE)
    expect(await linhasDe(INVENTADO)).toHaveLength(0)
  })
})
