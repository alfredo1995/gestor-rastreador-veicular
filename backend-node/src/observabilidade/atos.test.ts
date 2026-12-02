import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { prisma } from '../config/database.js'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { semComentarios } from '../test-support/sem-comentarios.js'
import { registrarAto, ATOS, atosQueAlcancamOCliente, type TipoDeAto } from './atos.js'

/**
 * O livro-razao dos atos externos.
 *
 * ─── O buraco que ele fecha ───────────────────────────────────────────
 *
 * Entre 30/08 e 01/09/2026 o RASTOR emitiu 32 cobrancas reais e disparou 24
 * e-mails para clientes de uma empresa de verdade, sobre um preco que um script
 * de simulacao tinha inventado. Ninguem percebeu por TRES DIAS, e quem percebeu
 * foi a propria empresa — que avisou a base de que aquilo era golpe.
 *
 * A pergunta "o que este sistema fez para fora ontem?" nao tinha onde ser
 * respondida:
 *
 *   trilha_de_auditoria   so HTTP — worker nao faz requisicao, nao entra
 *   job_runs              se o job rodou, com o numero agregado
 *   logger.info(...)      morre no primeiro `docker compose down -v`
 *   vigia                 so estado QUEBRADO; cobrar preco errado nao e
 *                         estado quebrado, e ato certo sobre dado errado
 *
 * ─── O teste que importa mais que os outros ───────────────────────────
 *
 * `quemOrdenou` decide, sem parametro, se o ato foi de uma PESSOA ou de um
 * WORKER — e le isso do `AsyncLocalStorage` montado em `middleware/auth.ts`.
 * Se o contexto nao atravessasse a rota, um clique humano seria gravado como
 * worker: atribuicao errada e SILENCIOSA, que e pior que campo vazio, e
 * apagaria justamente a distincao que o incidente tornou cara.
 *
 * Por isso um dos testes passa por uma ROTA de verdade, autenticado, e nao
 * chama a funcao direto. Este projeto ja publicou um modulo inteiro que
 * respondia 403 para todo mundo com 17 testes de regra verdes.
 */

let api: ApiDeTeste
let tenantId: number
let clienteId: bigint
let contratoId: bigint

const MARCA = String(Date.now()).slice(-9)

async function atosDoTeste(ato?: TipoDeAto) {
  return prisma.atos_do_sistema.findMany({
    where: { tenant_id: BigInt(tenantId), ...(ato ? { ato } : {}) },
    orderBy: { id: 'desc' },
    take: 5,
  })
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()

  const agora = new Date()
  const c = await prisma.clients.create({
    data: {
      tenant_id: BigInt(tenantId),
      nome: `ATO TESTE ${MARCA}`,
      telefone: '18999990000',
      status: 'ativo',
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })
  clienteId = c.id

  const k = await prisma.contracts.create({
    data: {
      tenant_id: BigInt(tenantId),
      client_id: clienteId,
      conteudo: 'Contrato de teste do livro-razao.',
      token: `ato-teste-${MARCA}`,
      status: 'pendente',
      expires_at: new Date(Date.now() + 30 * 86_400_000),
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })
  contratoId = k.id
})

afterAll(async () => {
  await prisma.atos_do_sistema.deleteMany({ where: { cliente_id: clienteId } })
  await prisma.whatsapp_queue.deleteMany({ where: { tenant_id: BigInt(tenantId), cliente_nome: { contains: MARCA } } })
  await prisma.contracts.deleteMany({ where: { id: contratoId } })
  await prisma.clients.deleteMany({ where: { id: clienteId } })
  api.encerrar()
})

describe('o catalogo', () => {
  it('todo ato do catalogo e registrado em algum lugar do codigo', () => {
    const raiz = path.join(process.cwd(), 'src')
    const arquivos: string[] = []
    const varrer = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) varrer(p)
        else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) arquivos.push(p)
      }
    }
    varrer(raiz)

    // Afirma sobre a COLHEITA antes do resultado: guarda que varre zero
    // arquivo tem o mesmo verde de guarda satisfeita, e ja nasceu cega quatro
    // vezes neste projeto.
    expect(arquivos.length, 'nao varreu arquivo nenhum').toBeGreaterThan(100)

    const codigo = arquivos
      .filter((p) => !p.includes(`observabilidade${path.sep}atos.ts`))
      .map((p) => semComentarios(fs.readFileSync(p, 'utf8')))
      .join('\n')

    const semRegistro = (Object.keys(ATOS) as TipoDeAto[]).filter((a) => !codigo.includes(`'${a}'`))
    expect(
      semRegistro,
      'ato declarado no catalogo que nenhuma linha registra. Ou nasce o ponto ' +
      'que o grava, ou ele sai do catalogo — entrada morta faz o resumo diario ' +
      'prometer uma contagem que nunca sai de zero:\n  ' + semRegistro.join('\n  ')
    ).toEqual([])
  })

  it('os que alcancam o cliente sao os marcados, e nao todos', () => {
    const alcancam = atosQueAlcancamOCliente()
    expect(alcancam.length).toBeGreaterThan(0)
    expect(alcancam.length, 'se todos alcancam, o eixo nao separa nada').toBeLessThan(
      Object.keys(ATOS).length
    )
    expect(alcancam).toContain('cobranca_emitida')
    // Fatura criada NAO sai do sistema — foi a distancia de dois dias entre as
    // 96 faturas de 28/08 e as 32 cobrancas que chegaram aos clientes.
    expect(alcancam).not.toContain('fatura_criada')
  })
})

describe('registrarAto', () => {
  it('grava o ato, e sem sessao a autoria e do worker', async () => {
    await registrarAto({
      tenantId,
      ato: 'fatura_criada',
      entidade: 'invoices',
      registroId: 12345,
      clienteId,
      valor: 99.9,
      ok: true,
      resumo: 'teste do livro-razao',
      porConta: 'suite',
    })

    const [ato] = await atosDoTeste('fatura_criada')
    expect(ato, 'o ato nao foi gravado').toBeTruthy()
    expect(ato?.ordenante).toBe('worker:suite')
    expect(ato?.usuario_id).toBeNull()
    expect(ato?.entidade).toBe('invoices')
    expect(ato?.registro_id).toBe('12345')
    expect(Number(ato?.valor)).toBe(99.9)
    expect(ato?.ok).toBe(true)
  })

  it('trunca o resumo em vez de estourar a coluna', async () => {
    await registrarAto({
      tenantId,
      ato: 'cobranca_cancelada',
      clienteId,
      ok: true,
      resumo: 'x'.repeat(500),
      porConta: 'suite',
    })
    const [ato] = await atosDoTeste('cobranca_cancelada')
    expect(ato?.resumo?.length).toBe(200)
  })

  /**
   * O ato JA ACONTECEU quando esta funcao roda. Deixar o registro derrubar a
   * operacao faria o sistema desfazer — ou repetir — trabalho que deu certo,
   * so porque a anotacao nao coube.
   */
  it('nunca lanca, mesmo com dado que o banco recusa', async () => {
    const antes = (await atosDoTeste()).length
    await expect(
      registrarAto({
        tenantId,
        // Passa do VarChar(40) da coluna. O cast e proposital: o tipo impede
        // isto no codigo, e o teste precisa exercitar a falha mesmo assim.
        ato: 'a'.repeat(80) as TipoDeAto,
        clienteId,
        ok: true,
        porConta: 'suite',
      })
    ).resolves.toBeUndefined()
    expect((await atosDoTeste()).length, 'gravou lixo em vez de recusar').toBe(antes)
  })
})

describe('a autoria atravessa a rota', () => {
  /**
   * O teste central deste arquivo. Se o `AsyncLocalStorage` nao chegasse ao
   * ponto que grava, TUDO seria registrado como worker — e a pergunta "uma
   * pessoa pediu isto, ou a maquina decidiu sozinha?" ficaria sem resposta,
   * que e exatamente o que faltou no incidente.
   */
  it('ato disparado por rota autenticada fica no nome do usuario', async () => {
    const r = await api.post(`/api/contracts/${contratoId}/send-whatsapp`, { telefone: '18999990000' })
    expect(r.status, `send-whatsapp devolveu ${r.status}: ${JSON.stringify(r.json)?.slice(0, 200)}`).toBe(200)

    const [ato] = await atosDoTeste('contrato_enviado')
    expect(ato, 'a rota nao registrou o ato').toBeTruthy()
    expect(
      ato?.ordenante,
      'um clique humano foi gravado como worker: o contexto de sessao nao atravessou a rota'
    ).toBe('usuario')
    expect(ato?.usuario_id, 'sem o id, "usuario" nao responde QUEM').not.toBeNull()
  })

  /**
   * O resumo aponta e NUNCA copia. Sem isso a tabela vira uma segunda copia do
   * cadastro, que sobreviveria ao titular que a LGPD mandou eliminar — o mesmo
   * motivo pelo qual a trilha de auditoria guarda nome de campo e nunca valor.
   */
  it('o resumo nao carrega o telefone do cliente', async () => {
    const [ato] = await atosDoTeste('contrato_enviado')
    expect(ato?.resumo ?? '').not.toContain('18999990000')
    expect(JSON.stringify(ato), 'dado de contato vazou para o livro-razao').not.toContain('18999990000')
  })
})
