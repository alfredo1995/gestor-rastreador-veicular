import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { subirApi, tenantDeTeste, limparRateLimit, CREDENCIAIS, type ApiDeTeste } from '../test-support/api.js'
import { prisma } from '../config/database.js'
import { FAIXA_TRILHA } from '../test-support/enderecos-de-teste.js'

/**
 * A TRILHA DE AUDITORIA — quem fez o que, e quando.
 *
 * O que estes testes travam, e por que cada um existe:
 *
 *  1. acao que muda estado vira linha, com dono, empresa e registro. Sem isso
 *     "quem alterou este cadastro" volta a nao ter resposta.
 *  2. **a trilha guarda NOME de campo, nunca VALOR.** E a guarda mais
 *     importante do arquivo: no dia em que alguem "melhorar" o gravador
 *     copiando o corpo da requisicao, `PUT /integrations` passa a deixar
 *     `api_key` e `senha` em texto puro numa tabela que a tela mostra, e o CPF
 *     de um titular eliminado pela LGPD continua vivo aqui depois de a empresa
 *     ter respondido que apagou. Nada quebraria; a trilha so ficaria "mais
 *     completa".
 *  3. GET nao entra — senao a trilha vira log de navegacao e a acao de
 *     verdade fica enterrada.
 *  4. recusa de permissao (401/403) ENTRA: e evento de seguranca.
 *  5. erro de validacao e id inexistente NAO entram: sao ruido de digitacao.
 *  6. o login guarda quem entrou; a tentativa negada guarda contra qual conta.
 *  7. a leitura respeita a empresa — a trilha de uma nao aparece na outra.
 *
 * ─── Por que os testes esperam a linha ────────────────────────────────
 * A gravacao acontece DEPOIS da resposta, de proposito: antes dela nao se sabe
 * se a acao deu certo. O efeito e que a linha nao existe no instante em que o
 * cliente recebe o 200 — por isso `esperarLinhas`, e nao porque seja lento.
 */

/**
 * Marca das chamadas desta suite.
 *
 * A trilha grava TUDO que muda estado, inclusive o que as outras suites fazem
 * no mesmo banco. Sem uma marca, a limpeza levaria junto a trilha delas e as
 * assercoes contariam linha de terceiros. O IP serve porque `trust proxy` faz
 * `req.ip` devolver o ultimo item do `X-Forwarded-For` (ver core/ip-do-cliente.ts).
 */
// Faixa PROPRIA desta suite. Antes era `198.51.100.77`, que cai dentro do
// sorteio de `seguranca.rotas-publicas.test.ts` — as duas escreviam na mesma
// trilha e uma podia ver a linha da outra.
const MARCA_IP = `${FAIXA_TRILHA}.77`
const MARCA_CHIP = 'TESTE_TRILHA'

let api: ApiDeTeste
let tenantId: number
let chipId: bigint

const daSuite = () => prisma.trilha_de_auditoria.findMany({
  where: { ip: MARCA_IP }, orderBy: { id: 'desc' },
})

async function esperarLinhas(quantas: number) {
  for (let i = 0; i < 60; i++) {
    const linhas = await daSuite()
    if (linhas.length >= quantas) return linhas
    await new Promise((ok) => setTimeout(ok, 25))
  }
  return daSuite()
}

/**
 * Espera o MOTIVO, que nao e a mesma coisa que esperar a trilha.
 *
 * ─── O defeito, e ele derrubou o CI em 02/10/2026 ────────────────────
 *
 * `a trilha de um registro vem junto do motivo declarado` fazia o PUT,
 * chamava `esperarLinhas(1)` e ja lia o endereco. Mas a trilha e o motivo sao
 * gravados por middlewares DIFERENTES, cada um no proprio `res.on('finish')`,
 * com `void prisma.create()` solto — nao ha ordem entre os dois. Esperar a
 * linha da TRILHA e sair lendo da por certo que o MOTIVO ja chegou, e as
 * vezes ele nao chegou: `motivos.length` vinha 0.
 *
 * E a pior forma de teste instavel, porque o mesmo codigo da resultado
 * diferente a cada execucao: `047028c` passou e `9a4fe80` — que mudou um
 * `.md` e nada mais — reprovou. Com a maquina do CI mais lenta que a de
 * desenvolvimento, a janela abre com mais frequencia la.
 *
 * `motivos_de_acao` nao tem a marca de IP da trilha, entao a espera e pelo
 * registro — o chip desta suite, criado no `beforeEach`.
 */
async function esperarMotivos(registroId: bigint, quantos: number) {
  const meus = () => prisma.motivos_de_acao.findMany({
    where: { entidade: 'chips', registro_id: String(registroId) },
    orderBy: { id: 'desc' },
  })
  for (let i = 0; i < 60; i++) {
    const linhas = await meus()
    if (linhas.length >= quantos) return linhas
    await new Promise((ok) => setTimeout(ok, 25))
  }
  return meus()
}

/** Da tempo de a gravacao NAO acontecer, para o teste do que nao deve entrar. */
const respirar = () => new Promise((ok) => setTimeout(ok, 400))

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

beforeEach(async () => {
  const agora = new Date()
  const c = await prisma.chips.create({
    data: {
      tenant_id: BigInt(tenantId), iccid: `8955${Date.now()}`.slice(0, 20),
      operadora: MARCA_CHIP, status: 'disponivel', created_at: agora, updated_at: agora,
    },
  })
  chipId = c.id
  await prisma.trilha_de_auditoria.deleteMany({ where: { ip: MARCA_IP } })
})

afterAll(async () => {
  await prisma.trilha_de_auditoria.deleteMany({ where: { ip: MARCA_IP } })
  await prisma.chips.deleteMany({ where: { operadora: MARCA_CHIP } })
  await limparRateLimit()
  await api.encerrar()
})

/**
 * A ORDEM EM `app.ts` E O QUE FAZ A TRILHA COBRIR TUDO.
 *
 * O gravador nao e chamado por nenhuma rota: ele esta montado ANTES delas, e e
 * essa unica linha que garante que a rota escrita amanha ja nasce auditada.
 * Movida para baixo das rotas publicas — um `api.use` acrescentado no lugar
 * errado basta —, o login, o webhook do gateway e a assinatura de contrato
 * saem da trilha **sem nada quebrar**: as rotas continuam respondendo 200 e a
 * unica diferenca e o silencio na auditoria.
 *
 * Guarda de texto, e nao de comportamento, de proposito: o que se quer travar
 * e a POSICAO da linha, e nao o efeito de uma chamada especifica.
 */
describe('o gravador esta montado antes de todas as rotas', () => {
  const app = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../app.ts'), 'utf8'
  )

  it('a linha existe — sem ela nao ha trilha nenhuma', () => {
    expect(app).toContain('api.use(registrarNaTrilha)')
  })

  it('vem antes do primeiro router montado', () => {
    // ─── Mede o CORPO de createApp, e nao o arquivo inteiro ─────────────
    //
    // Desde 28/09/2026 os `api.use(<x>Router)` moram em `montarRotasPublicas`
    // e `montarRotasAutenticadas`, DECLARADAS acima de `createApp` e CHAMADAS
    // dentro dele. Procurar no arquivo todo passou a comparar a declaracao (la
    // em cima) com a chamada do gravador (aqui embaixo) e reprovava um arquivo
    // em que a ordem de execucao estava certa. O que importa e a ordem em que
    // `createApp` monta as coisas — e e so isso que se olha aqui.
    const inicio = app.indexOf('export function createApp')
    expect(inicio, 'createApp sumiu de app.ts').toBeGreaterThan(-1)
    const corpo = app.slice(inicio)

    const gravador = corpo.indexOf('api.use(registrarNaTrilha)')
    // Router montado direto no corpo, OU um grupo inteiro montado de uma vez.
    // Os dois contam: acrescentar `montarRotasPublicas(api)` antes do gravador
    // tira da trilha exatamente as rotas que mais importam nela.
    const primeiraRota = corpo.search(/api\.use\(\w+Router\)|montarRotas\w+\(api\)/)
    expect(primeiraRota, 'createApp nao monta rota nenhuma — o extrator cegou').toBeGreaterThan(-1)
    expect(gravador, 'a linha do gravador sumiu de createApp').toBeGreaterThan(-1)
    expect(gravador).toBeLessThan(primeiraRota)
  })
})

describe('o que vira linha', () => {
  it('alterar um registro grava quem, o que e sobre qual registro', async () => {
    const r = await api.put(`/api/chips/${chipId}`, { observacao: 'trilha' }, { ip: MARCA_IP })
    expect(r.status).toBe(200)

    const [linha] = await esperarLinhas(1)
    expect(linha).toBeDefined()
    expect(linha!.metodo).toBe('PUT')
    expect(linha!.entidade).toBe('chips')
    expect(linha!.registro_id).toBe(String(chipId))
    expect(linha!.acao).toBe('alterar')
    expect(linha!.status_http).toBe(200)
    expect(Number(linha!.tenant_id)).toBe(tenantId)
    expect(linha!.usuario_id).not.toBeNull()
    // Congelado no momento da acao — o usuario pode ser renomeado depois.
    expect(linha!.usuario_nome).toBeTruthy()
    expect(linha!.perfil).toBe('admin')
  })

  it('recusa de permissao entra, porque e evento de seguranca', async () => {
    // Token de `admin` numa rota de `super_admin`.
    const r = await api.post('/api/admin/tenants', { nome: 'X' }, { ip: MARCA_IP })
    expect(r.status).toBe(403)

    const [linha] = await esperarLinhas(1)
    expect(linha!.status_http).toBe(403)
    expect(linha!.entidade).toBe('tenants')
    // `admin` e prefixo de quem pode, nao a coisa sobre a qual se agiu.
    expect(linha!.rota).toBe('/admin/tenants')
  })
})

describe('o que NAO vira linha', () => {
  it('leitura nao entra — a trilha nao e log de navegacao', async () => {
    const r = await api.get('/api/chips', { ip: MARCA_IP })
    expect(r.status).toBe(200)
    await respirar()
    expect(await daSuite()).toHaveLength(0)
  })

  it('id inexistente nao entra — 404 e erro de digitacao, nao acao', async () => {
    const r = await api.put('/api/chips/99999999', { observacao: 'x' }, { ip: MARCA_IP })
    expect(r.status).toBeGreaterThanOrEqual(400)
    await respirar()
    expect(await daSuite()).toHaveLength(0)
  })
})

/**
 * A GUARDA PRINCIPAL DESTE ARQUIVO.
 *
 * Se um dia ela falhar, a leitura correta nao e "ajustar o teste": e que a
 * trilha passou a copiar conteudo de requisicao, e com isso virou (a) um
 * deposito de credencial em texto puro e (b) uma copia do cadastro que a
 * eliminacao de titular nao alcanca.
 */
describe('a trilha guarda NOME de campo, nunca VALOR', () => {
  it('o valor enviado nao aparece em nenhuma coluna da linha', async () => {
    const segredo = 'SEGREDOxDExTESTExNAOxPODExAPARECER'
    const cpfFalso = '39053344705'

    const r = await api.put(
      `/api/chips/${chipId}`,
      { observacao: `${segredo} ${cpfFalso}`, apelido: segredo },
      { ip: MARCA_IP }
    )
    expect(r.status).toBe(200)

    const [linha] = await esperarLinhas(1)
    expect(linha).toBeDefined()

    // O NOME do campo esta la — e o que responde "o que foi mexido".
    expect(linha!.campos).toContain('observacao')

    // E o conteudo nao esta em lugar nenhum da linha.
    const tudo = JSON.stringify(linha)
    expect(tudo).not.toContain(segredo)
    expect(tudo).not.toContain(cpfFalso)
  })

  it('corpo vazio nao inventa campo', async () => {
    await api.put(`/api/chips/${chipId}`, {}, { ip: MARCA_IP })
    const [linha] = await esperarLinhas(1)
    expect(linha!.campos).toBeNull()
  })
})

describe('login', () => {
  it('quem entrou fica com dono e empresa, mesmo sendo rota publica', async () => {
    await limparRateLimit()
    const r = await api.post('/api/auth/login', CREDENCIAIS.admin, { token: null, ip: MARCA_IP })
    expect(r.status).toBe(200)

    const [linha] = await esperarLinhas(1)
    expect(linha!.acao).toBe('login')
    expect(linha!.status_http).toBe(200)
    // Sem a anotacao da rota, o evento mais consultado da trilha seria anonimo:
    // em `/auth/login` nao existe `req.auth` quando o gravador roda.
    expect(linha!.usuario_id).not.toBeNull()
    expect(Number(linha!.tenant_id)).toBe(tenantId)
    expect(linha!.resumo).toContain(CREDENCIAIS.admin.email)
  })

  it('tentativa negada diz contra QUAL conta — e nunca a senha', async () => {
    await limparRateLimit()
    const r = await api.post(
      '/api/auth/login',
      { email: CREDENCIAIS.admin.email, senha: 'senha-errada-de-proposito' },
      { token: null, ip: MARCA_IP }
    )
    expect(r.status).toBe(401)

    const [linha] = await esperarLinhas(1)
    expect(linha!.status_http).toBe(401)
    expect(linha!.resumo).toContain(CREDENCIAIS.admin.email)
    expect(JSON.stringify(linha)).not.toContain('senha-errada-de-proposito')
    // Nao ha dono: atribuir a empresa pelo e-mail digitado seria acreditar no
    // que quem tentou entrar escreveu. Ver auditoria.routes.ts.
    expect(linha!.usuario_id).toBeNull()

    await limparRateLimit()
  })
})

describe('leitura da trilha', () => {
  it('a listagem devolve a acao recem-feita, paginada', async () => {
    await api.put(`/api/chips/${chipId}`, { observacao: 'para ler' }, { ip: MARCA_IP })
    await esperarLinhas(1)

    const r = await api.get(`/api/auditoria?entidade=chips&registro_id=${chipId}`)
    expect(r.status).toBe(200)
    expect(r.json.meta.current_page).toBe(1)
    expect(r.json.data.length).toBeGreaterThan(0)
    expect(r.json.data[0].entidade).toBe('chips')
  })

  it('a trilha de um registro vem junto do motivo declarado', async () => {
    await api.put(
      `/api/chips/${chipId}`,
      { status: 'inativo', motivo_tipo: 'inadimplente', motivo_detalhe: 'tres faturas' },
      { ip: MARCA_IP }
    )
    await esperarLinhas(1)
    // A trilha ja chegou; o motivo e gravacao SEPARADA e pode estar a
    // caminho. Sem esta linha o teste afirma sobre o que ainda nao existe.
    await esperarMotivos(chipId, 1)

    const r = await api.get(`/api/auditoria/chips/${chipId}`)
    expect(r.status).toBe(200)
    expect(r.json.data.acoes.length).toBeGreaterThan(0)
    // `motivos_de_acao` responde o "por que", que a trilha nao guarda.
    expect(r.json.data.motivos.length).toBeGreaterThan(0)
    expect(r.json.data.motivos[0].motivo_tipo).toBe('inadimplente')

    await prisma.motivos_de_acao.deleteMany({ where: { entidade: 'chips', registro_id: String(chipId) } })
  })

  it('os filtros saem do que existe, e nao de lista escrita a mao', async () => {
    await api.put(`/api/chips/${chipId}`, { observacao: 'filtros' }, { ip: MARCA_IP })
    await esperarLinhas(1)

    const r = await api.get('/api/auditoria/filtros')
    expect(r.status).toBe(200)
    expect(r.json.data.entidades.some((e: { valor: string }) => e.valor === 'chips')).toBe(true)
    expect(r.json.data.acoes.some((a: { valor: string }) => a.valor === 'alterar')).toBe(true)
  })

  it('perfil sem permissao nao le a trilha', async () => {
    // A trilha diz quem fez o que; nas maos erradas ela vira vigilancia entre
    // colegas em vez de prestacao de contas.
    const { encode } = await import('../core/jwt.js')
    const vendedor = await prisma.users.findFirst({
      where: { tenant_id: BigInt(tenantId), perfil: 'vendedor', status: 'ativo' },
      select: { id: true },
    })
    if (!vendedor) return // o seed pode nao ter vendedor; sem ele o teste nao se aplica
    const token = await encode({ sub: Number(vendedor.id), tenant_id: tenantId, perfil: 'vendedor' })
    const r = await api.get('/api/auditoria', { token })
    expect(r.status).toBe(403)
  })
})
