import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, limparRateLimit, CREDENCIAIS, type ApiDeTeste } from '../test-support/api.js'
import { itensDa } from '../test-support/contrato-crud.js'
import { prisma } from '../config/database.js'

/**
 * A barra de busca, nas duas coisas que ela errava.
 *
 * ─── 1. Maiusculas ────────────────────────────────────────────────────
 * O `contains` do Prisma vira `LIKE '%termo%'`, e os bancos discordam: o
 * MariaDB compara sem diferenciar maiusculas, o PostgreSQL diferencia. No
 * corte de banco de 19/08/2026 a busca de TODAS as listagens passou a exigir a
 * grafia exata, em silencio — a tela nao da erro, so devolve "nenhum
 * resultado" para um nome que existe.
 *
 * E o pior caso e o normal: o cadastro grava em MAIUSCULAS e gente digita em
 * minusculas.
 *
 * ─── 2. Modelos de rastreador ─────────────────────────────────────────
 * Ali a busca nunca chegou ao banco. O schema do zod nao declarava `search`, e
 * o zod descarta chave desconhecida sem reclamar: `?search=X` entrava e sumia.
 * Digitar filtrava nada e a tela nao dizia nada.
 *
 * Os testes rodam contra o banco ATIVO, entao o de maiusculas so tem valor
 * real no PostgreSQL — no MariaDB ele passaria mesmo com o defeito. E de
 * proposito: e a suite em matriz que cobre o par.
 */
describe('barra de busca', () => {
  let api: ApiDeTeste
  let tenantId: number
  const criados: Record<'clientes' | 'modelos' | 'faturas' | 'ordens' | 'chamados', bigint[]> = {
    clientes: [], modelos: [], faturas: [], ordens: [], chamados: [],
  }

  // Sufixo unico para nao colidir com o que ja existe no banco de teste.
  const marca = `ZZBUSCA${String(Date.now()).slice(-7)}`

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
    const agora = new Date()

    const cliente = await prisma.clients.create({
      data: {
        tenant_id: BigInt(tenantId),
        nome: `${marca} DA SILVA`,   // como o cadastro grava: tudo maiusculo
        status: 'ativo',
        created_at: agora,
        updated_at: agora,
      },
    })
    criados.clientes.push(cliente.id)

    // Um registro de cada listagem que busca pelo nome do cliente via JOIN.
    const doCliente = { tenant_id: BigInt(tenantId), client_id: cliente.id, created_at: agora, updated_at: agora }
    criados.faturas.push((await prisma.invoices.create({
      data: { ...doCliente, valor: 10, status: 'pendente' },
    })).id)
    criados.ordens.push((await prisma.service_orders.create({
      data: { ...doCliente, status: 'aberta' },
    })).id)
    criados.chamados.push((await prisma.support_tickets.create({
      data: { ...doCliente, assunto: 'ZZBUSCA CHAMADO' },
    })).id)

    const modelo = await prisma.device_models.create({
      data: {
        tenant_id: BigInt(tenantId),
        nome: `${marca}-V1`,
        fabricante: 'TrackMax',
        status: 'ativo',
        created_at: agora,
        updated_at: agora,
      },
    })
    criados.modelos.push(modelo.id)
  })

  afterAll(async () => {
    // Os filhos primeiro: apagar o cliente antes deixaria fatura, OS e chamado
    // apontando para quem nao existe mais.
    await prisma.invoices.deleteMany({ where: { id: { in: criados.faturas } } })
    await prisma.service_orders.deleteMany({ where: { id: { in: criados.ordens } } })
    await prisma.support_tickets.deleteMany({ where: { id: { in: criados.chamados } } })
    await prisma.clients.deleteMany({ where: { id: { in: criados.clientes } } })
    await prisma.device_models.deleteMany({ where: { id: { in: criados.modelos } } })
    await api.encerrar()
  })

  /**
   * O campo de um item, em lista — e nao `itens.map(...)` escrito dentro do
   * `it`. Aqui cada `it` ja mora dentro de dois `describe`, entao um `map`
   * inline e o QUARTO nivel de callback aninhado: o `max-nested-callbacks`
   * acusava, e com razao — a asserção some no meio da cadeia.
   */
  const campos = (itens: Array<Record<string, unknown>>, chave: string) =>
    itens.map((i) => i[chave])

  async function buscar(recurso: string, termo: string): Promise<Array<Record<string, unknown>>> {
    const r = await api.get(`/api/${recurso}?search=${encodeURIComponent(termo)}&per_page=100`)
    expect(r.status, `${recurso}?search=${termo}`).toBe(200)
    return itensDa(r.json) as Array<Record<string, unknown>>
  }

  describe('clientes', () => {
    it('acha digitando em MAIUSCULAS', async () => {
      const itens = await buscar('clients', marca)
      expect(campos(itens, 'nome')).toContain(`${marca} DA SILVA`)
    })

    it('acha digitando em minusculas — era o que o PostgreSQL nao achava', async () => {
      const itens = await buscar('clients', marca.toLowerCase())
      expect(campos(itens, 'nome')).toContain(`${marca} DA SILVA`)
    })

    it('acha digitando com as letras trocadas', async () => {
      const misto = marca.slice(0, 4).toLowerCase() + marca.slice(4)
      const itens = await buscar('clients', misto)
      expect(campos(itens, 'nome')).toContain(`${marca} DA SILVA`)
    })

    it('continua separando: termo que nao existe devolve lista vazia', async () => {
      // Sem isto, "acha sempre" passaria nos testes acima por acidente.
      expect(await buscar('clients', `${marca}INEXISTENTE`)).toHaveLength(0)
    })
  })

  describe('login e duplicidade — comparacao exata de e-mail', () => {
    // Aqui o estrago do PostgreSQL e maior que na busca, porque atinge
    // identidade: `email = 'X'` deixou de achar 'x'. Duas consequencias, e as
    // duas silenciosas.
    // Os dois testes de login gastam tentativa no contador de rate limit, que
    // e do IP e vale para a suite inteira. Sem limpar, uma suite vizinha que
    // faca login esbarra no limite e falha por um motivo que nao tem nada a
    // ver com ela — foi o que aconteceu com a de Empresas na primeira
    // execucao, e o erro nao apontava para aqui.
    beforeEach(() => limparRateLimit())
    afterAll(() => limparRateLimit())

    it('entra com o e-mail digitado em MAIUSCULAS', async () => {
      // O teclado do celular capitaliza a primeira letra sozinho. Antes do
      // corte de banco isso funcionava; depois, virava "Credenciais
      // invalidas" — indistinguivel de senha errada, entao o usuario ia
      // procurar a senha em vez de reportar o defeito.
      const r = await api.post('/api/auth/login', {
        email: CREDENCIAIS.admin.email.toUpperCase(),
        senha: CREDENCIAIS.admin.senha,
      }, { token: null })
      expect(r.status).toBe(200)
      expect(r.json.data.access_token).toBeTruthy()
    })

    it('e continua recusando quem nao existe', async () => {
      // Sem isto, "aceita qualquer coisa" passaria no teste acima.
      const r = await api.post('/api/auth/login', {
        email: 'NAO-EXISTE@rastor.com.br',
        senha: CREDENCIAIS.admin.senha,
      }, { token: null })
      expect(r.status).toBe(401)
    })

    it('a checagem de duplicidade enxerga o mesmo e-mail com outra grafia', async () => {
      // "Joao@x.com" e "joao@x.com" sao a mesma caixa de entrada. Sem isto a
      // tela diz que esta livre e o cadastro duplica.
      const email = `dup.${Date.now()}@isolamento-teste.local`
      const agora = new Date()
      const c = await prisma.clients.create({
        data: { tenant_id: BigInt(tenantId), nome: 'ZZDUP TESTE', email, status: 'ativo', created_at: agora, updated_at: agora },
      })
      criados.clientes.push(c.id)

      const r = await api.get(`/api/clients/check-duplicate?field=email&value=${encodeURIComponent(email.toUpperCase())}`)
      expect(r.status).toBe(200)
      expect(r.json.data.exists).toBe(true)
    })
  })

  describe('listagens que montam SQL na mao', () => {
    // Faturas, Ordens de Servico e Chamados nao usam o `contains` do Prisma:
    // montam a consulta como texto, com JOIN no cliente. Por isso ficaram de
    // fora quando a busca das outras telas foi corrigida — e continuaram
    // exigindo a grafia exata no PostgreSQL depois que o resto ja funcionava.
    //
    // Todas as tres procuram pelo NOME DO CLIENTE, que e justamente o campo
    // gravado em maiusculas pelo cadastro.
    const casos = [
      { recurso: 'invoices',        nome: 'Faturas' },
      { recurso: 'service-orders',  nome: 'Ordens de servico' },
      { recurso: 'support-tickets', nome: 'Chamados' },
    ]

    for (const caso of casos) {
      it(`${caso.nome}: acha pelo nome do cliente em minusculas`, async () => {
        const itens = await buscar(caso.recurso, marca.toLowerCase())
        expect(itens.length, `${caso.recurso} nao achou o registro`).toBeGreaterThan(0)
      })

      it(`${caso.nome}: termo inexistente devolve lista vazia`, async () => {
        expect(await buscar(caso.recurso, `${marca}INEXISTENTE`)).toHaveLength(0)
      })
    }
  })

  describe('modelos de rastreador', () => {
    it('a busca filtra — antes o parametro era descartado em silencio', async () => {
      const itens = await buscar('device-models', marca)
      expect(campos(itens, 'nome')).toContain(`${marca}-V1`)
      expect(itens).toHaveLength(1)
    })

    it('acha em minusculas', async () => {
      const itens = await buscar('device-models', marca.toLowerCase())
      expect(campos(itens, 'nome')).toContain(`${marca}-V1`)
    })

    it('acha pelo fabricante, e nao so pelo nome', async () => {
      const itens = await buscar('device-models', 'trackmax')
      expect(itens.length).toBeGreaterThan(0)
      expect(campos(itens, 'id').map(String)).toContain(String(criados.modelos[0]))
    })

    it('os cartoes contadores nao mudam com a busca', async () => {
      // Eles mostram a distribuicao do cadastro inteiro; se acompanhassem a
      // busca, "TODOS" viraria o numero de resultados e a tela perderia a
      // referencia de quantos existem.
      //
      // A comparacao e contra a contagem SEM busca, e nao contra um numero
      // escolhido a dedo: o teste roda em bancos com cadastros diferentes, e
      // esperar "mais de um" so passava onde ja havia catalogo.
      const semBusca = await api.get('/api/device-models')
      const comBusca = await api.get(`/api/device-models?search=${marca}`)
      expect(Number(comBusca.json.meta.counts.todos)).toBe(Number(semBusca.json.meta.counts.todos))
    })

    it('`%` digitado e procurado como texto, nao como curinga', async () => {
      // `%` sozinho casa com tudo no LIKE: sem escapar, digitar `%` devolveria
      // o catalogo inteiro em vez de "nada encontrado".
      const itens = await buscar('device-models', '%')
      expect(itens).toHaveLength(0)
    })

    it('termo que nao existe devolve lista vazia', async () => {
      expect(await buscar('device-models', `${marca}INEXISTENTE`)).toHaveLength(0)
    })
  })
})
