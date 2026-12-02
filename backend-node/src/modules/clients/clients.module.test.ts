import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { testarContratoDeListagem, itensDa } from '../../test-support/contrato-crud.js'
import { prisma } from '../../config/database.js'

/**
 * Clientes e o modulo central do CRM: 14 endpoints, e quase todo o resto do
 * sistema referencia um cliente. O contrato comum cobre auth, escopo de tenant
 * e paginacao; abaixo ficam as regras proprias do modulo.
 */

testarContratoDeListagem({ nome: 'clientes', rota: '/api/clients', tabela: 'clients' })

describe('clientes — regras do modulo', () => {
  let api: ApiDeTeste
  let tenantId: number

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })
  afterAll(() => api.encerrar())

  /**
   * O EXCLUIDO SAI DA LISTA, MAS CONTINUA CONSULTAVEL.
   *
   * Excluir cliente e baixa logica: a linha fica, porque fatura, veiculo e
   * ordem de servico apontam para ela. Ate 18/09/2026 a listagem nao filtrava,
   * entao quem clicava em Excluir via o cliente continuar ali — e a edicao
   * dele responde 403. Quem usa conclui que o botao nao funcionou, clica de
   * novo, e "falha" de novo.
   *
   * O cartao "Excluidos" manda `status=excluido` e precisa continuar levando a
   * eles: sumir de vez seria trocar um defeito por outro, o de nao haver como
   * conferir o que foi excluido.
   */
  it('cliente excluido sai da listagem padrao e volta com o filtro', async () => {
    const agora = new Date()
    const sufixo = String(Date.now()).slice(-9)
    const alvo = await prisma.clients.create({
      data: {
        tenant_id: BigInt(tenantId),
        nome: `EXCLUIDO DA LISTA ${sufixo}`,
        status: 'excluido',
        created_at: agora, updated_at: agora,
      },
      select: { id: true, nome: true },
    })

    try {
      const padrao = await api.get('/api/clients?per_page=1000')
      expect(padrao.status).toBe(200)
      const nomes = (itensDa(padrao.json) as any[]).map((c) => c.nome)
      expect(nomes, 'o cliente excluido continuou na listagem padrao')
        .not.toContain(alvo.nome)

      const filtrado = await api.get('/api/clients?status=excluido&per_page=1000')
      expect(filtrado.status).toBe(200)
      const doFiltro = (itensDa(filtrado.json) as any[]).map((c) => c.nome)
      expect(doFiltro, 'o filtro de excluidos deixou de achar o excluido')
        .toContain(alvo.nome)
    } finally {
      await prisma.clients.delete({ where: { id: alvo.id } })
    }
  })

  it('filtra por status', async () => {
    const r = await api.get('/api/clients?status=ativo')
    expect(r.status).toBe(200)
    for (const c of itensDa(r.json) as any[]) {
      if (c.status) expect(c.status).toBe('ativo')
    }
  })

  it('busca por nome encontra o proprio registro', async () => {
    const alvo = await prisma.clients.findFirst({
      where: { tenant_id: BigInt(tenantId) },
      select: { id: true, nome: true },
    })
    if (!alvo) return
    const termo = alvo.nome.split(' ')[0]!
    const r = await api.get(`/api/clients?search=${encodeURIComponent(termo)}`)
    expect(r.status).toBe(200)
    const nomes = (itensDa(r.json) as any[]).map((c) => String(c.nome ?? ''))
    expect(nomes.some((n) => n.toLowerCase().includes(termo.toLowerCase()))).toBe(true)
  })

  /**
   * A CHECAGEM DE DUPLICIDADE, COM O FORMATO QUE A TELA REALMENTE MANDA.
   *
   * O teste que estava aqui lia o CPF **do banco** e o devolvia ao endpoint sem
   * alterar. Ele sempre enviava o formato ARMAZENADO — entao a divergencia era
   * impossivel de detectar por construcao, e ficou verde por meses sobre uma
   * checagem que nunca encontrou nada.
   *
   * O que a tela faz de verdade (`Clients.jsx`): grava com mascara e consulta
   * com `digits`. Sao formatos DIFERENTES, e a comparacao era literal.
   *
   * Ele tambem tinha um `if (!existente) return` — num banco sem cliente com
   * documento, passava sem afirmar nada. A fixture abaixo e criada aqui, entao
   * nao ha caminho em que este teste se satisfaca sem exercitar a regra.
   */
  const DOC_MASCARADO = '555.444.333-22'
  const DOC_DIGITOS = '55544433322'

  async function limparFixtureDeDocumento() {
    await prisma.$executeRaw`
      DELETE FROM clients
       WHERE tenant_id = ${BigInt(tenantId)}
         AND regexp_replace(cpf_cnpj, '[^0-9]', '', 'g') = ${DOC_DIGITOS}
    `
  }

  it('acha o duplicado quando a tela consulta so com digitos', async () => {
    await limparFixtureDeDocumento()
    // Gravado COM mascara, que e como a tela grava.
    await prisma.clients.create({
      data: {
        tenant_id: BigInt(tenantId),
        nome: 'FIXTURE DUPLICIDADE POR FORMATO',
        cpf_cnpj: DOC_MASCARADO,
        status: 'ativo',
      },
    })

    try {
      // Consultado SO COM DIGITOS, que e como a tela consulta.
      const r = await api.get(`/api/clients/check-duplicate?field=cpf_cnpj&value=${DOC_DIGITOS}`)
      expect(r.status).toBe(200)
      expect(
        r.json.data.exists,
        'A checagem nao encontrou um documento que EXISTE. A tela manda so os ' +
          'digitos e o banco guarda com mascara: comparando literal, ela responde ' +
          '"nao ha duplicata" para todo cliente cadastrado pelo painel.',
      ).toBe(true)
    } finally {
      await limparFixtureDeDocumento()
    }
  })

  it('acha o duplicado no sentido inverso — gravado sem mascara, consultado com', async () => {
    await limparFixtureDeDocumento()
    await prisma.clients.create({
      data: {
        tenant_id: BigInt(tenantId),
        nome: 'FIXTURE DUPLICIDADE POR FORMATO INVERSO',
        cpf_cnpj: DOC_DIGITOS,
        status: 'ativo',
      },
    })

    try {
      const r = await api.get(
        `/api/clients/check-duplicate?field=cpf_cnpj&value=${encodeURIComponent(DOC_MASCARADO)}`,
      )
      expect(r.status).toBe(200)
      // A importacao em lote e a sincronizacao gravam sem mascara. Cobrir so um
      // sentido deixaria metade da base fora da checagem.
      expect(r.json.data.exists).toBe(true)
    } finally {
      await limparFixtureDeDocumento()
    }
  })

  it('nao acusa duplicidade para documento inedito', async () => {
    // A guarda contra o oposto: normalizar dos dois lados nao pode virar
    // "acusa tudo". Sem este, trocar a comparacao por um `true` fixo passaria.
    const r = await api.get('/api/clients/check-duplicate?field=cpf_cnpj&value=000.000.000-00')
    expect(r.status).toBe(200)
    expect(r.json.data.exists).toBe(false)
  })

  it('nao acusa o proprio cliente ao editar', async () => {
    await limparFixtureDeDocumento()
    const proprio = await prisma.clients.create({
      data: {
        tenant_id: BigInt(tenantId),
        nome: 'FIXTURE DUPLICIDADE EXCLUDE',
        cpf_cnpj: DOC_MASCARADO,
        status: 'ativo',
      },
    })

    try {
      // Sem `exclude_id`, abrir o proprio cadastro e salvar acusaria o cliente
      // de ser duplicata de si mesmo — e a normalizacao, que agora ENCONTRA o
      // registro, e justamente o que torna esse risco real.
      const r = await api.get(
        `/api/clients/check-duplicate?field=cpf_cnpj&value=${DOC_DIGITOS}&exclude_id=${proprio.id}`,
      )
      expect(r.status).toBe(200)
      expect(r.json.data.exists).toBe(false)
    } finally {
      await limparFixtureDeDocumento()
    }
  })

  it('recusa campo fora do permitido na checagem de duplicidade', async () => {
    const r = await api.get('/api/clients/check-duplicate?field=senha&value=x')
    expect(r.status).toBeGreaterThanOrEqual(400)
  })

  it('404 para cliente inexistente', async () => {
    const r = await api.get('/api/clients/99999999')
    expect(r.status).toBe(404)
  })

  it('recusa criacao sem os campos obrigatorios', async () => {
    const r = await api.post('/api/clients', { telefone: '11999999999' })
    expect(r.status).toBeGreaterThanOrEqual(400)
    expect(r.json.success).toBe(false)
  })


  /**
   * A CAIXA DO CADASTRO, no servidor.
   *
   * A tela ja digitava em maiusculas; o servidor passou a garantir em
   * 28/09/2026, porque a tela nao e a unica porta: a conversao de lead, a
   * importacao de planilha e a API criam cliente pelo mesmo servico. O que
   * este teste guarda e o par — o que SOBE para maiusculas e o que NAO PODE
   * subir: `status` e `forma_pagamento` sao codigos que o proprio sistema
   * compara (`status === 'ativo'`), e em maiusculas nenhuma comparacao bate.
   */
  it('grava o cadastro em caixa alta, menos e-mail e codigo de opcao', async () => {
    const sufixo = String(Date.now()).slice(-9)
    const r = await api.post('/api/clients', {
      nome: 'José da Silva Ação',
      cidade: 'São Paulo',
      email: `Jose.Silva.${sufixo}@Empresa.COM.BR`,
      forma_pagamento: 'pix',
    })
    expect(r.status, r.texto.slice(0, 200)).toBe(201)
    const id = r.json.data.id

    const lido = await api.get(`/api/clients/${id}`)
    expect(lido.json.data.nome).toBe('JOSE DA SILVA ACAO')
    expect(lido.json.data.cidade).toBe('SAO PAULO')
    expect(lido.json.data.email).toBe(`jose.silva.${sufixo}@empresa.com.br`)
    expect(lido.json.data.forma_pagamento).toBe('pix')
    expect(lido.json.data.status).toBe('ativo')

    // A edicao segue a mesma regra: sem isto, corrigir a cidade depois
    // devolveria a caixa mista que a criacao tinha acabado de tirar.
    const editado = await api.put(`/api/clients/${id}`, { cidade: 'Ribeirão Preto' })
    expect(editado.status, editado.texto.slice(0, 200)).toBe(200)
    const relido = await api.get(`/api/clients/${id}`)
    expect(relido.json.data.cidade).toBe('RIBEIRAO PRETO')

    await prisma.clients.delete({ where: { id: BigInt(id) } })
  })

  it('nao aceita id de outro tenant na consulta direta', async () => {
    const outro = await prisma.clients.findFirst({
      where: { tenant_id: { not: BigInt(tenantId) } },
      select: { id: true },
    })
    if (!outro) return
    const r = await api.get(`/api/clients/${outro.id}`)
    expect([403, 404]).toContain(r.status)
  })
})
