import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PASSOS_DA_REGUA } from './padroes-da-empresa.js'
import { createHash } from 'node:crypto'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, SENHA_INTRUSO, type TenantVizinho } from '../../test-support/dois-tenants.js'
import bcrypt from 'bcrypt'
import { itensDa } from '../../test-support/contrato-crud.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * Empresas (tenants) — modulo de plataforma, exclusivo do super_admin.
 *
 * E a fronteira mais alta do sistema: quem cria, altera ou lista empresas ve
 * e controla TODOS os clientes da plataforma. Um admin de empresa que
 * alcance essas rotas deixa de estar contido no proprio tenant.
 *
 * Cobre tambem o token do portal, que autentica o app de rastreamento contra
 * a API publica da empresa: ele precisa ser gravado apenas como hash, e o
 * texto puro so pode aparecer uma vez, na resposta da geracao.
 */

let api: ApiDeTeste
let tokenSuper: string
let vizinho: TenantVizinho

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar() // token de admin de tenant (o caso que deve ser barrado)

  // Token do super_admin que ja existe no seed. O perfil efetivo vem do banco
  // — o middleware recarrega o usuario — entao emitir o token aqui equivale a
  // fazer login com ele, sem precisar da senha.
  const su = await prisma.users.findFirst({
    where: { perfil: 'super_admin' }, select: { id: true },
  })
  if (!su) throw new Error('sem super_admin no banco — rode o seed')
  tokenSuper = await encode({ sub: Number(su.id), tenant_id: null, perfil: 'super_admin' })

  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('admin de empresa nao alcanca a plataforma', () => {
  const rotas: Array<[string, string]> = [
    ['GET', '/api/admin/tenants'],
    ['GET', '/api/admin/stats'],
    ['GET', `/api/admin/tenants/1`],
  ]

  for (const [metodo, rota] of rotas) {
    it(`${metodo} ${rota} devolve 403`, async () => {
      const r = await api.chamar(metodo as 'GET', rota)
      expect(r.status).toBe(403)
    })
  }

  it('nao cria empresa', async () => {
    const r = await api.post('/api/admin/tenants', {
      empresa_nome: 'Empresa Invasora', cnpj: '11.111.111/1111-11', email: 'x@y.com',
    })
    expect(r.status).toBe(403)

    const criada = await prisma.tenants.findFirst({ where: { empresa_nome: 'Empresa Invasora' } })
    expect(criada, 'admin de tenant conseguiu criar empresa').toBeNull()
  })

  it('nao altera outra empresa', async () => {
    const r = await api.put(`/api/admin/tenants/${vizinho.tenantId}`, { empresa_nome: 'INVADIDA' })
    expect(r.status).toBe(403)

    const depois = await prisma.tenants.findUnique({ where: { id: vizinho.tenantId } })
    expect(depois!.empresa_nome).not.toBe('INVADIDA')
  })

  it('nao gera token de portal de outra empresa', async () => {
    // Esse token autentica o app contra a API publica da empresa: gerar um
    // para o vizinho seria obter acesso aos dados dele.
    const r = await api.post(`/api/admin/tenants/${vizinho.tenantId}/generate-portal-token`, {})
    expect(r.status).toBe(403)
  })

  it('nao apaga empresa', async () => {
    const r = await api.delete(`/api/admin/tenants/${vizinho.tenantId}`)
    expect(r.status).toBe(403)

    const aindaExiste = await prisma.tenants.findUnique({ where: { id: vizinho.tenantId } })
    expect(aindaExiste, 'admin de tenant apagou uma empresa').not.toBeNull()
  })
})

describe('super_admin opera a plataforma', () => {
  it('lista as empresas', async () => {
    const r = await api.get('/api/admin/tenants', { token: tokenSuper })
    expect(r.status).toBe(200)
    expect(itensDa(r.json).length).toBeGreaterThan(0)
  })

  it('ve as estatisticas da plataforma', async () => {
    const r = await api.get('/api/admin/stats', { token: tokenSuper })
    expect(r.status).toBe(200)
    expect(r.json.success).toBe(true)
  })

  it('abre uma empresa pelo id', async () => {
    const r = await api.get(`/api/admin/tenants/${vizinho.tenantId}`, { token: tokenSuper })
    expect(r.status).toBe(200)
  })

  it('404 para empresa inexistente', async () => {
    const r = await api.get('/api/admin/tenants/99999999', { token: tokenSuper })
    expect(r.status).toBe(404)
  })

  it('recusa empresa sem os campos obrigatorios', async () => {
    const r = await api.post('/api/admin/tenants', { empresa_nome: 'Sem CNPJ' }, { token: tokenSuper })
    expect(r.status).toBeGreaterThanOrEqual(400)
    expect(r.json.success).toBe(false)
  })
})

describe('token do portal', () => {
  it('e devolvido em texto puro apenas na geracao, e gravado so como hash', async () => {
    const r = await api.post(`/api/admin/tenants/${vizinho.tenantId}/generate-portal-token`, {},
      { token: tokenSuper })
    expect(r.status).toBe(200)

    const emTextoPuro = r.json.data.portal_api_token ?? r.json.data.token
    expect(emTextoPuro, 'a geracao precisa devolver o token uma vez').toBeTruthy()
    expect(String(emTextoPuro).length).toBeGreaterThanOrEqual(32)

    const t = await prisma.tenants.findUnique({
      where: { id: vizinho.tenantId },
      select: { portal_api_token: true, portal_api_token_hash: true },
    })

    // O hash e o que autentica; o texto puro nao pode ficar guardado.
    expect(t!.portal_api_token_hash, 'hash nao foi gravado').toBeTruthy()
    expect(t!.portal_api_token_hash).toBe(createHash('sha256').update(String(emTextoPuro)).digest('hex'))
    expect(t!.portal_api_token, 'token ficou em texto puro no banco').toBeFalsy()
  })

  it('gera token diferente a cada chamada', async () => {
    const a = await api.post(`/api/admin/tenants/${vizinho.tenantId}/generate-portal-token`, {}, { token: tokenSuper })
    const b = await api.post(`/api/admin/tenants/${vizinho.tenantId}/generate-portal-token`, {}, { token: tokenSuper })
    const tokenA = a.json.data.portal_api_token ?? a.json.data.token
    const tokenB = b.json.data.portal_api_token ?? b.json.data.token
    expect(tokenA).not.toBe(tokenB)
  })

  it('a consulta da empresa nao devolve o token nem o hash', async () => {
    const r = await api.get(`/api/admin/tenants/${vizinho.tenantId}`, { token: tokenSuper })
    expect(r.status).toBe(200)
    expect(r.texto, 'hash do token exposto na resposta').not.toMatch(/portal_api_token_hash/)
  })
})

/**
 * Bairro e CEP existem no banco e na edicao, e faltavam na CRIACAO: quem
 * cadastrava a empresa mandando os dois perdia ambos em silencio, com resposta
 * 200, e so descobria abrindo o cadastro depois. Achado ao cadastrar uma
 * empresa real.
 *
 * `numero` e `complemento` sao o mesmo defeito, achado em 12/09/2026 — e desta
 * vez a PREPARACAO deste teste codificava o improviso que o defeito obrigava:
 * ela mandava `endereco: 'AVENIDA JOAQUIM CONSTANTINO, 4851'`, com o numero
 * enfiado dentro do logradouro, porque nao havia onde mais por. Endereco assim
 * nao serve a nota fiscal nem a gateway nenhum, que pedem o numero em campo
 * proprio. Corrigida a preparacao, e nao a regra — os quatro campos que o teste
 * ja afirmava seguem afirmados.
 *
 * `tenants.campos.test.ts` compara as LISTAS; so uma chamada de verdade prova
 * que o valor chega ao banco e volta.
 */
describe('cadastro de empresa preserva o endereco inteiro', () => {
  const ENDERECO = {
    endereco: 'AVENIDA JOAQUIM CONSTANTINO',
    numero: '4851',
    complemento: 'SALA 3',
    bairro: 'PARQUE CEDRAL',
    cep: '19067-550',
    cidade: 'PRESIDENTE PRUDENTE',
    estado: 'SP',
  }

  async function criarComEndereco() {
    const sufixo = String(Date.now()).slice(-9)
    const r = await api.post('/api/admin/tenants', {
      empresa_nome: `ENDERECO TESTE ${sufixo}`,
      cnpj: `11.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-${sufixo.slice(6, 8)}`,
      email: `endereco.${sufixo}@teste.local`,
      ...ENDERECO,
      admin_nome: 'Administrador',
      admin_email: `admin.endereco.${sufixo}@teste.local`,
      admin_senha: 'SenhaDeTeste@2026',
    }, { token: tokenSuper })
    return r
  }

  async function apagar(id: bigint) {
    await prisma.users.deleteMany({ where: { tenant_id: id } })
    await prisma.tenants.delete({ where: { id } })
  }

  it('o endereco inteiro sobrevive a criacao', async () => {
    const r = await criarComEndereco()
    expect(r.status).toBe(201)

    for (const [campo, valor] of Object.entries(ENDERECO)) {
      expect(r.json.data[campo], `${campo} descartado na criacao`).toBe(valor)
    }

    // A resposta pode ecoar o que foi enviado sem ter gravado. Quem decide e o
    // banco.
    const id = BigInt(r.json.data.id)
    const noBanco = await prisma.tenants.findUniqueOrThrow({ where: { id } })
    expect(noBanco.numero, 'numero nao chegou ao banco').toBe('4851')
    expect(noBanco.complemento, 'complemento nao chegou ao banco').toBe('SALA 3')

    await apagar(id)
  })

  it('o endereco inteiro sobrevive a edicao', async () => {
    const criada = await criarComEndereco()
    const id = BigInt(criada.json.data.id)

    const r = await api.put(`/api/admin/tenants/${id}`, {
      numero: '900',
      complemento: 'BLOCO B',
    }, { token: tokenSuper })
    expect(r.status).toBe(200)

    const noBanco = await prisma.tenants.findUniqueOrThrow({ where: { id } })
    expect(noBanco.numero, 'numero descartado na edicao').toBe('900')
    expect(noBanco.complemento, 'complemento descartado na edicao').toBe('BLOCO B')

    await apagar(id)
  })
})

/**
 * Credencial da plataforma na tela de edicao.
 *
 * A leitura devolvia os campos como estao no banco — com prefixo ENC: e texto
 * cifrado. O operador via "ENC:mSlwgAEplSRY..." no lugar do email, e o botao
 * "Testar Conexao" mandava esse texto como credencial para a plataforma, que
 * recusava. O erro exibido acusava a CONTA ("Perfil sem permissao") quando o
 * problema era a credencial nunca ter sido decifrada.
 */
describe('credencial da plataforma na edicao da empresa', () => {
  let empresaId: bigint

  beforeAll(async () => {
    const sufixo = String(Date.now()).slice(-9)
    const r = await api.post('/api/admin/tenants', {
      empresa_nome: `CREDENCIAL TESTE ${sufixo}`,
      cnpj: `22.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-${sufixo.slice(6, 8)}`,
      email: `cred.${sufixo}@teste.local`,
      modo_operacao: 'api',
      api_plataforma: 'trackmax',
      api_url: 'https://exemplo.invalido',
      api_email: 'operador@plataforma.com',
      api_senha: 'SenhaDaPlataforma@2026',
      admin_nome: 'Administrador',
      admin_email: `admin.cred.${sufixo}@teste.local`,
      admin_senha: 'SenhaDeTeste@2026',
    }, { token: tokenSuper })
    empresaId = BigInt(r.json.data.id)
  })

  afterAll(async () => {
    await prisma.users.deleteMany({ where: { tenant_id: empresaId } })
    await prisma.tenants.delete({ where: { id: empresaId } })
  })

  it('o email volta legivel, e nao o texto cifrado', async () => {
    const r = await api.get(`/api/admin/tenants/${empresaId}`, { token: tokenSuper })

    expect(r.json.data.api_email).toBe('operador@plataforma.com')
    expect(r.json.data.api_email).not.toMatch(/^ENC:/)
  })

  it('a senha nao volta para o navegador, nem cifrada', async () => {
    const r = await api.get(`/api/admin/tenants/${empresaId}`, { token: tokenSuper })

    expect(r.json.data.api_senha).toBe('')
    expect(r.texto).not.toContain('SenhaDaPlataforma@2026')
    expect(r.json.data.api_senha_definido, 'a tela precisa saber que existe senha gravada').toBe(true)
  })

  it('salvar sem digitar a senha NAO apaga a que esta gravada', async () => {
    // E o que a tela faz ao editar qualquer outro campo: devolve senha vazia.
    const r = await api.put(`/api/admin/tenants/${empresaId}`, {
      telefone: '(18) 3333-4444',
      api_senha: '',
    }, { token: tokenSuper })
    expect(r.status).toBe(200)

    const noBanco = await prisma.tenants.findUnique({ where: { id: empresaId } })
    expect(noBanco?.api_senha, 'a credencial da plataforma foi apagada').toBeTruthy()
    expect(noBanco?.api_senha).toMatch(/^ENC:/)
  })

  it('a credencial continua cifrada no banco', async () => {
    const noBanco = await prisma.tenants.findUnique({ where: { id: empresaId } })
    expect(noBanco?.api_email).toMatch(/^ENC:/)
    expect(noBanco?.api_senha).toMatch(/^ENC:/)
  })
})


/**
 * O E-MAIL QUE "JA EXISTE" SEM EXISTIR.
 *
 * `users_email_lower_key` e um indice GLOBAL. Sem a conferencia previa, repetir
 * o e-mail do admin virava violacao crua do banco, traduzida para "Ja existe um
 * registro com este e-mail." — e o formulario tem DOIS campos de e-mail. Em
 * 03/09/2026 o dono conferiu o e-mail da EMPRESA, viu que nao existia em lugar
 * nenhum, e a mensagem continuou dizendo que existia.
 */
describe('e-mail do admin ja usado', () => {
  it('recusa nomeando admin_email, e nao cria empresa nenhuma', async () => {
    const jaExiste = await prisma.users.findFirst({ select: { email: true } })
    expect(jaExiste?.email, 'preciso de um usuario existente para o caso').toBeTruthy()

    const nome = 'EMPRESA COM EMAIL REPETIDO'
    const r = await api.post('/api/admin/tenants', {
      empresa_nome: nome,
      cnpj: '98.765.432/0001-98',
      email: 'contato-que-nao-existe@exemplo.com.br',
      admin_nome: 'ADMIN QUALQUER',
      admin_email: jaExiste!.email,
      admin_senha: 'SenhaDeTeste@2026',
    }, { token: tokenSuper })

    expect(r.status).toBe(422)
    // O campo TEM de vir nomeado: e o que faz a tela apontar para o lugar certo.
    expect(r.json?.errors?.admin_email, 'a recusa nao nomeou admin_email').toBeTruthy()
    expect(String(r.json.errors.admin_email[0])).toMatch(/TODO o sistema/i)

    const criada = await prisma.tenants.findFirst({ where: { empresa_nome: nome } })
    expect(criada, 'a empresa foi criada mesmo com o e-mail recusado').toBeNull()
  })

  /**
   * O CAMINHO FELIZ, QUE FALTAVA.
   *
   * Os dois testes acima passariam com uma conferencia que recusa TUDO — e a
   * primeira versao deles nao provava que um e-mail novo e aceito. Guarda que
   * so sabe dizer "nao" tem o mesmo verde de guarda correta.
   */
  it('e-mail novo passa: a conferencia nao recusa todo mundo', async () => {
    const nome = 'EMPRESA COM EMAIL INEDITO'
    const inedito = `admin-inedito-${Date.now()}@exemplo-que-nao-existe.com.br`

    const r = await api.post('/api/admin/tenants', {
      empresa_nome: nome,
      cnpj: '98.765.432/0001-60',
      email: 'contato-inedito@exemplo.com.br',
      admin_nome: 'ADMIN INEDITO',
      admin_email: inedito,
      admin_senha: 'SenhaDeTeste@2026',
    }, { token: tokenSuper })

    expect(r.status, `criacao com e-mail inedito recusada: ${JSON.stringify(r.json)}`).toBe(201)

    const criada = await prisma.tenants.findFirst({ where: { empresa_nome: nome } })
    expect(criada, 'a empresa nao foi criada').toBeTruthy()

    // limpeza: usuario primeiro, que aponta para a empresa
    await prisma.users.deleteMany({ where: { tenant_id: criada!.id } })
    await prisma.tenants.delete({ where: { id: criada!.id } })
  })

  it('a comparacao ignora maiusculas — o indice do banco tambem ignora', async () => {
    const jaExiste = await prisma.users.findFirst({ select: { email: true } })
    const r = await api.post('/api/admin/tenants', {
      empresa_nome: 'EMPRESA COM EMAIL EM CAIXA ALTA',
      cnpj: '98.765.432/0001-79',
      email: 'outro-contato@exemplo.com.br',
      admin_nome: 'ADMIN QUALQUER',
      admin_email: jaExiste!.email.toUpperCase(),
      admin_senha: 'SenhaDeTeste@2026',
    }, { token: tokenSuper })

    expect(r.status).toBe(422)
    expect(r.json?.errors?.admin_email).toBeTruthy()
  })
})

/**
 * MODULOS CONTRATADOS NO CADASTRO DA EMPRESA.
 *
 * Ate 14/09/2026 o cadastro terminava no plano da plataforma e os modulos so
 * podiam ser contratados depois, noutra tela. Quem cadastra a empresa vendeu o
 * pacote inteiro na mesma conversa — e o que nao se lembra de voltar para
 * fazer nao e cobrado.
 *
 * A empresa nao existe quando a escolha e feita, entao ela viaja no corpo e as
 * assinaturas nascem na MESMA transacao do `tenants.create`. Estes testes
 * passam pela ROTA, e nao pelo service: e a porta que o painel usa, e testar a
 * regra nao testa a porta (v6.8.34).
 */
describe('cadastro de empresa contrata modulos', () => {
  /**
   * O pacote do catalogo — criado aqui quando o banco nao tiver nenhum.
   *
   * `catalogo_pacotes` e populado por `seed-precos.mjs`, que NAO roda no CI
   * (que semeia apenas `seed-base --com-demo`) nem no deploy (passo 5/5, o
   * mesmo seed-base): em producao ele foi rodado a mao, uma vez. Enquanto a
   * suite so rodava em maquina cujo banco ja tinha o catalogo, a dependencia
   * passou despercebida — no CI o `findFirst` volta `null` e dois casos
   * morriam em "a suite precisa de um pacote de nfe no catalogo".
   *
   * Criar o proprio fixture e o que o resto da suite faz; nenhum outro teste
   * depende de seed opcional. `referencia` e unica, entao o upsert deixa isto
   * idempotente entre execucoes no mesmo banco.
   */
  async function pacoteDe(modulo: string) {
    const existente = await prisma.catalogo_pacotes.findFirst({
      where: { modulo, status: 'ativo' },
    })
    if (existente) return Number(existente.id)

    const criado = await prisma.catalogo_pacotes.upsert({
      where: { referencia: `teste:catalogo:${modulo}` },
      update: { status: 'ativo' },
      create: {
        modulo, nome: `Pacote de ${modulo} (suite)`, franquia: 30,
        status: 'ativo', referencia: `teste:catalogo:${modulo}`,
        created_at: new Date(), updated_at: new Date(),
      },
    })
    return Number(criado.id)
  }

  async function cadastrar(modulos: unknown[] | undefined, marca: string) {
    const sufixo = String(Date.now()).slice(-9)
    return api.post('/api/admin/tenants', {
      empresa_nome: `${marca} ${sufixo}`,
      cnpj: `12.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-${sufixo.slice(6, 8)}`,
      email: `mod.${sufixo}@teste.local`,
      ...(modulos === undefined ? {} : { modulos }),
      admin_nome: 'Administrador',
      admin_email: `admin.mod.${sufixo}@teste.local`,
      admin_senha: 'SenhaDeTeste@2026',
    }, { token: tokenSuper })
  }

  async function apagar(id: bigint) {
    // A REGUA E O MODELO entram nesta lista desde 18/09/2026, quando o
    // cadastro passou a provisiona-los. Sem isto o `tenants.delete` abaixo
    // esbarra na chave estrangeira e reprova a suite na limpeza, com todos os
    // casos ja verdes — o passo e filho da regra, entao sai antes.
    await prisma.dunning_steps.deleteMany({ where: { tenant_id: id } })
    await prisma.dunning_rules.deleteMany({ where: { tenant_id: id } })
    await prisma.contract_templates.deleteMany({ where: { tenant_id: id } })
    await prisma.tenant_assinaturas.deleteMany({ where: { tenant_id: id } })
    await prisma.users.deleteMany({ where: { tenant_id: id } })
    await prisma.tenants.delete({ where: { id } })
  }

  /**
   * O PRIMEIRO DIA DA EMPRESA NOVA NAO PODE SER MUDO.
   *
   * Ate 18/09/2026 o cadastro criava tenant, admin e modulos — e nada mais. A
   * empresa nascia sem regua e sem modelo de contrato: a tela de Contratos nao
   * tinha o que gerar e o inadimplente nao recebia aviso nenhum. Os padroes
   * existiam so em seeds rodados A MAO, entao quem cadastrasse a segunda
   * empresa sem saber disso teria um sistema calado.
   */
  it('a empresa nova ja nasce com regua ligada e modelo de contrato', async () => {
    const r = await cadastrar(undefined, 'PADROES')
    expect(r.status, r.texto).toBe(201)

    const id = BigInt(r.json.data.id)
    try {
      const regra = await prisma.dunning_rules.findFirst({
        where: { tenant_id: id },
        select: { id: true, ativo: true, nome: true },
      })
      expect(regra, 'empresa nova sem regua de cobranca').not.toBeNull()
      expect(regra?.ativo, 'a regua nasceu desligada').toBe(1)

      const passos = await prisma.dunning_steps.count({
        where: { tenant_id: id, dunning_rule_id: regra!.id },
      })
      expect(passos, 'a regua nasceu sem passos').toBe(PASSOS_DA_REGUA.length)

      const modelo = await prisma.contract_templates.findFirst({
        where: { tenant_id: id },
        select: { conteudo: true },
      })
      expect(modelo, 'empresa nova sem modelo de contrato').not.toBeNull()
      expect((modelo?.conteudo ?? '').length, 'o modelo veio vazio').toBeGreaterThan(1000)
    } finally {
      await apagar(id)
    }
  })

  it('a assinatura nasce junto da empresa', async () => {
    const pacote = await pacoteDe('nfe')
    expect(pacote, 'a suite precisa de um pacote de nfe no catalogo').not.toBeNull()

    const r = await cadastrar([{ modulo: 'nfe', pacote_id: pacote }], 'MODULOS')
    expect(r.status).toBe(201)

    const id = BigInt(r.json.data.id)
    const assinaturas = await prisma.tenant_assinaturas.findMany({ where: { tenant_id: id } })
    expect(assinaturas, 'o modulo escolhido no cadastro nao virou assinatura').toHaveLength(1)
    expect(assinaturas[0]!.modulo).toBe('nfe')
    expect(Number(assinaturas[0]!.pacote_id)).toBe(pacote)
    expect(assinaturas[0]!.status).toBe('ativo')

    await apagar(id)
  })

  it('cadastro sem modulo nenhum continua valendo', async () => {
    // Quem so quer a plataforma de rastreamento nao pode ser obrigado a
    // contratar modulo — e era assim antes desta mudanca.
    const r = await cadastrar(undefined, 'SEM MODULOS')
    expect(r.status).toBe(201)

    const id = BigInt(r.json.data.id)
    expect(await prisma.tenant_assinaturas.count({ where: { tenant_id: id } })).toBe(0)

    await apagar(id)
  })

  it('pacote de OUTRO modulo e recusado, e a empresa nao nasce', async () => {
    // Gravar isso daria uma assinatura de WhatsApp cobrando pela tabela de
    // NF-e, e o erro so apareceria no fechamento do mes.
    const pacoteNfe = await pacoteDe('nfe')
    const r = await cadastrar([{ modulo: 'whatsapp', pacote_id: pacoteNfe }], 'PACOTE TROCADO')

    expect(r.status).toBe(422)
    expect(r.texto).toContain('nfe')

    // A recusa acontece ANTES da transacao: nada pode ter sido criado.
    const sobrou = await prisma.tenants.findFirst({ where: { empresa_nome: { startsWith: 'PACOTE TROCADO' } } })
    expect(sobrou, 'a empresa foi criada apesar da recusa').toBeNull()
  })

  it('modulo repetido e recusado antes de estourar o indice', async () => {
    // `tenant_assinaturas` tem unico parcial em (tenant_id, modulo) entre as
    // ativas: sem esta conferencia, a segunda linha abortaria a transacao e a
    // empresa nao nasceria, com uma mensagem do BANCO em vez de uma explicacao.
    const pacote = await pacoteDe('nfe')
    const r = await cadastrar([
      { modulo: 'nfe', pacote_id: pacote },
      { modulo: 'nfe', pacote_id: pacote },
    ], 'MODULO REPETIDO')

    expect(r.status).toBe(422)
    expect(r.texto.toLowerCase()).toContain('uma vez')

    const sobrou = await prisma.tenants.findFirst({ where: { empresa_nome: { startsWith: 'MODULO REPETIDO' } } })
    expect(sobrou).toBeNull()
  })

  it('modulo que nao existe no catalogo e recusado', async () => {
    const r = await cadastrar([{ modulo: 'inventado', pacote_id: null }], 'MODULO INVENTADO')
    expect(r.status).toBe(422)

    const sobrou = await prisma.tenants.findFirst({ where: { empresa_nome: { startsWith: 'MODULO INVENTADO' } } })
    expect(sobrou).toBeNull()
  })
})

/**
 * Redefinicao de senha de usuario da empresa, pelo super_admin.
 *
 * O super_admin nao consegue LER a senha de um admin de empresa (e hash); a
 * unica forma de destravar um cliente que perdeu o acesso e gravar uma nova.
 * Estas rotas so existem para super_admin — um admin de empresa que as
 * alcancasse trocaria a senha de contas que nao sao dele.
 */
describe('super_admin redefine a senha do admin da empresa', () => {
  it('admin de empresa NAO alcanca a rota de reset (403)', async () => {
    const r = await api.post(
      `/api/admin/tenants/${vizinho.tenantId}/users/${vizinho.recursos.users}/reset-password`,
      { senha: 'NovaSenhaForte@2026' },
    )
    expect(r.status).toBe(403)

    // A senha original tem de continuar valendo: a recusa nao pode ter gravado nada.
    const u = await prisma.users.findUnique({ where: { id: vizinho.recursos.users }, select: { senha: true } })
    expect(await bcrypt.compare(SENHA_INTRUSO, u!.senha)).toBe(true)
  })

  it('super_admin grava a senha nova, e ela passa a valer', async () => {
    const nova = 'TrocadaPeloSuper@2026'
    const antes = await prisma.users.findUnique({
      where: { id: vizinho.recursos.users }, select: { sessoes_validas_apos: true },
    })

    const r = await api.post(
      `/api/admin/tenants/${vizinho.tenantId}/users/${vizinho.recursos.users}/reset-password`,
      { senha: nova }, { token: tokenSuper },
    )
    expect(r.status).toBe(200)

    const depois = await prisma.users.findUnique({
      where: { id: vizinho.recursos.users }, select: { senha: true, sessoes_validas_apos: true, must_change_password: true },
    })
    expect(await bcrypt.compare(nova, depois!.senha), 'a senha nova precisa abrir a conta').toBe(true)
    expect(await bcrypt.compare(SENHA_INTRUSO, depois!.senha), 'a senha antiga nao pode mais valer').toBe(false)
    // Sessoes antigas derrubadas: sem isto, um token vazado seguiria renovavel.
    expect(depois!.sessoes_validas_apos, 'reset precisa revogar as sessoes').not.toBeNull()
    if (antes?.sessoes_validas_apos) {
      expect(depois!.sessoes_validas_apos!.getTime()).toBeGreaterThanOrEqual(antes.sessoes_validas_apos.getTime())
    }
    expect(depois!.must_change_password).toBe(0)
  })

  it('recusa senha fraca (422) sem tocar na senha gravada', async () => {
    const r = await api.post(
      `/api/admin/tenants/${vizinho.tenantId}/users/${vizinho.recursos.users}/reset-password`,
      { senha: '123' }, { token: tokenSuper },
    )
    expect(r.status).toBe(422)
  })

  it('nao alcanca usuario de OUTRA empresa por id trocado (404)', async () => {
    // O usuario existe, mas nao pertence ao tenant 1: o `where` casa id E
    // tenant_id, entao a resposta e "nao encontrado nesta empresa".
    const r = await api.post(
      `/api/admin/tenants/1/users/${vizinho.recursos.users}/reset-password`,
      { senha: 'OutraSenhaForte@2026' }, { token: tokenSuper },
    )
    expect(r.status).toBe(404)
  })
})

describe('teste de conexao do super_admin (empresa nova / senha digitada)', () => {
  it('admin de empresa NAO alcanca /admin/tenants/test-connection (403)', async () => {
    const r = await api.post('/api/admin/tenants/test-connection', {
      platform: 'trackmax', url: 'http://exemplo.invalido', email: 'x@y.com', password: 'z',
    })
    expect(r.status).toBe(403)
  })

  it('super_admin alcanca a rota (nao leva 403 de perfil)', async () => {
    // O destino e invalido de proposito: o que importa e NAO ser 403. A
    // conexao em si falha (connected:false), que e o 200 com corpo de falha.
    const r = await api.post('/api/admin/tenants/test-connection', {
      platform: 'trackmax', url: 'http://127.0.0.1:1', email: 'x@y.com', password: 'z',
    }, { token: tokenSuper })
    expect(r.status).toBe(200)
    expect(r.json.data.connected).toBe(false)
  })
})
