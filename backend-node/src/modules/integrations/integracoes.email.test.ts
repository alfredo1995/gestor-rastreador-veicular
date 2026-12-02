import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { diagnosticarIntegracao } from './integrations.routes.js'
import { getTransporter, verificarSmtp, configDaPlataforma } from '../../services/email/email-service.js'

/**
 * Servidor de e-mail da empresa: o que estava salvo x o que funciona.
 *
 * ─── Por que este arquivo existe ──────────────────────────────────────
 * Ate 24/08/2026 dava para cadastrar SMTP e NAO havia como conferir: a rota
 * de teste nao conhecia o tipo `smtp` e caia em "teste nao implementado". A
 * empresa preenchia servidor, usuario e senha, a tela dizia "configurado", e o
 * primeiro sinal de que nada disso funcionava vinha dias depois — uma fatura
 * que o cliente jurava nao ter recebido.
 *
 * Os dois defeitos cobertos aqui tem a mesma forma, que e a forma cara: **o
 * sintoma de errado e igual ao sintoma de certo**.
 */

let api: ApiDeTeste
let tenantId: bigint

const REMETENTE = 'RASTOR Teste <naoresponda@exemplo.invalido>'

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())
})

afterAll(async () => {
  // Outras suites perguntam se ha e-mail configurado para este tenant. Deixar
  // a linha viva mudaria a resposta delas conforme a ordem de execucao.
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId, tipo: 'smtp' } })
  await api.encerrar()
})

/** Grava o SMTP PELA ROTA — e a rota que cifra, e e a cifragem que se testa. */
async function gravarSmtp(campos: Record<string, unknown>) {
  const r = await api.post('/api/integrations', { tipo: 'smtp', status: 'ativo', ...campos })
  expect([200, 201], `gravar devolveu ${r.status}`).toContain(r.status)
  return r.json.data
}

describe('diagnostico de integracao — ativa nao quer dizer usavel', () => {
  const base = { url: null, usuario: null, api_key: null, token: null, senha: null, config_extra: null }

  it('acusa o WhatsApp ativo e sem credencial nenhuma', () => {
    // Sem `api_key` e sem `token` nao ha o que tentar, e a tela precisa dizer
    // isso — ate aqui ela so via `status`, e `ativo` virava "configurado".
    const d = diagnosticarIntegracao({ ...base, tipo: 'whatsapp', url: '' })
    expect(d.completa).toBe(false)
    expect(d.falta).toContain('token')
  })

  it('aceita o token gravado em api_key — o campo que me enganou na auditoria', () => {
    // A unica integracao de producao (ZapMax, empresa 1) tem a credencial em
    // `api_key` e a coluna `token` vazia. Olhando so `token`, conclui que ela
    // estava inerte; ela funciona. Se este diagnostico repetisse o meu erro,
    // marcaria como incompleta uma integracao boa e poria alerta na tela de
    // quem nao tem nada para resolver.
    const d = diagnosticarIntegracao({
      ...base, tipo: 'whatsapp', api_key: 'token-do-zapmax', url: '',
      config_extra: JSON.stringify({ provedor: 'zapmax' }),
    })
    expect(d.completa).toBe(true)
    expect(d.falta).toEqual([])
  })

  it('cobra a URL do WPPConnect e NAO cobra a do ZapMax', () => {
    const wpp = diagnosticarIntegracao({
      ...base, tipo: 'whatsapp', api_key: 'abc', config_extra: JSON.stringify({ provedor: 'wppconnect' }),
    })
    expect(wpp.falta, 'WPPConnect roda no servidor da empresa: sem URL nao ha onde falar').toContain('url')

    const zap = diagnosticarIntegracao({
      ...base, tipo: 'whatsapp', api_key: 'abc', config_extra: JSON.stringify({ provedor: 'zapmax' }),
    })
    expect(zap.completa, 'ZapMax tem endereco fixo: exigir URL faria parecer quebrado').toBe(true)
  })

  it('nomeia cada campo que falta no SMTP', () => {
    expect(diagnosticarIntegracao({ ...base, tipo: 'smtp' }).falta).toEqual(['servidor', 'usuario', 'senha'])
    expect(
      diagnosticarIntegracao({ ...base, tipo: 'smtp', url: 'smtp.x:587', usuario: 'u' }).falta
    ).toEqual(['senha'])
    expect(
      diagnosticarIntegracao({ ...base, tipo: 'smtp', url: 'smtp.x:587', usuario: 'u', senha: 'p' }).completa
    ).toBe(true)
  })

  it('devolve null — e nao "incompleta" — para tipo que nao modela', () => {
    // Chutar `false` poria alerta vermelho numa integracao possivelmente
    // perfeita. Alerta que ninguem pode resolver e alerta que ninguem le.
    const d = diagnosticarIntegracao({ ...base, tipo: 'captureservices' })
    expect(d.completa).toBeNull()
    expect(d.falta).toEqual([])
  })
})

describe('a listagem diz o que falta, e continua sem dizer o segredo', () => {
  it('marca incompleta a linha sem senha e nomeia o campo', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'usuario@exemplo.invalido' })

    const r = await api.get('/api/integrations')
    expect(r.status).toBe(200)
    const linha = (r.json.data as Array<Record<string, unknown>>).find((l) => l.tipo === 'smtp')
    expect(linha, 'a integracao gravada precisa aparecer na listagem').toBeTruthy()
    expect(linha!.completa).toBe(false)
    expect(linha!.falta).toEqual(['senha'])
  })

  it('NAO devolve senha, token nem api_key — mesmo agora que a consulta os traz', async () => {
    // Regressao do proprio refactor: para decidir `completa`, a consulta passou
    // a selecionar os campos cifrados. Devolver a linha inteira por descuido
    // vazaria as credenciais de maior valor do sistema para qualquer admin.
    await gravarSmtp({
      url: 'smtp.exemplo.invalido:587',
      usuario: 'usuario@exemplo.invalido',
      senha: 'senha-que-nao-pode-vazar-123',
      api_key: REMETENTE,
    })

    const r = await api.get('/api/integrations')
    const linha = (r.json.data as Array<Record<string, unknown>>).find((l) => l.tipo === 'smtp')!
    expect(Object.keys(linha)).not.toContain('senha')
    expect(Object.keys(linha)).not.toContain('token')
    expect(Object.keys(linha)).not.toContain('api_key')
    expect(JSON.stringify(linha)).not.toContain('senha-que-nao-pode-vazar-123')
    expect(linha.completa).toBe(true)
  })
})

describe('o remetente cifrado — o defeito que esperava a primeira empresa', () => {
  it('decifra o remetente antes de usar, em vez de mandar ENC: no From', async () => {
    // `api_key` guarda o remetente e a rota de integracoes o cifra junto com
    // senha e token. O servico lia o campo SEM decifrar: o e-mail sairia com
    // `From: ENC:...` e o servidor recusaria. Como nenhuma empresa tinha SMTP,
    // isso nunca apareceu.
    await gravarSmtp({
      url: 'smtp.exemplo.invalido:587',
      usuario: 'usuario@exemplo.invalido',
      senha: 'senha-forte-de-teste',
      api_key: REMETENTE,
    })

    const gravado = await prisma.tenant_integrations.findFirst({ where: { tenant_id: tenantId, tipo: 'smtp' } })
    expect(gravado?.api_key, 'a rota tem de cifrar — se parar de cifrar, este teste perde o sentido')
      .toMatch(/^ENC:/)

    const t = await getTransporter(tenantId)
    expect(t, 'com servidor, usuario e senha, o transporter tem de existir').toBeTruthy()
    expect(t!.from).toBe(REMETENTE)
    expect(t!.from).not.toMatch(/^ENC:/)
  })

  it('troca de senha invalida o transporter em cache', async () => {
    // A chave do cache era host:porta:usuario. Trocar a senha e mandar testar
    // reusaria a conexao antiga: o teste passaria com a credencial VELHA e
    // diria que a nova esta boa.
    await gravarSmtp({
      url: 'smtp.exemplo.invalido:587', usuario: 'usuario@exemplo.invalido', senha: 'primeira-senha',
    })
    const antes = await getTransporter(tenantId)

    await gravarSmtp({
      url: 'smtp.exemplo.invalido:587', usuario: 'usuario@exemplo.invalido', senha: 'segunda-senha',
    })
    const depois = await getTransporter(tenantId)

    expect(antes).toBeTruthy()
    expect(depois).toBeTruthy()
    expect(depois!.transporter, 'senha nova exige conexao nova').not.toBe(antes!.transporter)
  })

  it('trocar o modo de seguranca tambem invalida o cache', async () => {
    /**
     * O caso REAL, de 25/08/2026, na primeira empresa a configurar SMTP.
     *
     * Ela marcou "conexao segura desde o inicio" na porta 587 — que e onde a
     * seguranca entra DEPOIS, com STARTTLS. O teste falhou com
     * `wrong version number`, ela desmarcou a caixa, testou de novo... e
     * falhou IDENTICO: host, porta, usuario e senha nao mudaram, entao a
     * chave do cache era a mesma e o transporter velho, com `secure: true`,
     * voltou.
     *
     * O desfecho natural seria concluir que o servidor ou a credencial estao
     * errados, com a configuracao ja correta na tela. `secure` e justamente o
     * campo que mais se erra na primeira tentativa — o proprio formulario
     * avisa sobre ele.
     */
    await gravarSmtp({
      url: 'smtp.exemplo.invalido:587', usuario: 'usuario@exemplo.invalido',
      senha: 'mesma-senha', config_extra: JSON.stringify({ port: 587, secure: true }),
    })
    const comTls = await getTransporter(tenantId)

    await gravarSmtp({
      url: 'smtp.exemplo.invalido:587', usuario: 'usuario@exemplo.invalido',
      senha: 'mesma-senha', config_extra: JSON.stringify({ port: 587, secure: false }),
    })
    const semTls = await getTransporter(tenantId)

    expect(comTls).toBeTruthy()
    expect(semTls).toBeTruthy()
    expect(semTls!.transporter, 'mudar `secure` exige conexao nova').not.toBe(comTls!.transporter)
    // E a conexao nova tem de estar mesmo no modo novo — objetos diferentes
    // com a MESMA opcao nao resolveriam nada.
    const opcoes = (t: unknown) => (t as { options?: { secure?: boolean } }).options?.secure
    expect(opcoes(comTls!.transporter)).toBe(true)
    expect(opcoes(semTls!.transporter)).toBe(false)
  })
})

/**
 * O SERVIDOR DA PLATAFORMA — o que vale para quem nao cadastrou o proprio.
 *
 * Em 25/08/2026, na producao, NENHUMA empresa tinha SMTP: nenhum e-mail
 * jamais saiu, enquanto `envio-da-cobranca.ts` promete "e-mail SEMPRE". A
 * saida foi um servidor unico no ambiente (`SMTP_*`), herdado por toda empresa
 * sem linha propria.
 *
 * `configDaPlataforma` recebe os valores por parametro justamente para poder
 * ser exercitada: `env` e congelado no import, e um teste que dependesse dele
 * so rodaria no ambiente de quem o configurou.
 */
describe('servidor de e-mail da plataforma', () => {
  const completo = {
    SMTP_HOST: 'smtp.exemplo.invalido', SMTP_PORT: 587,
    SMTP_USER: 'plataforma@exemplo.invalido', SMTP_PASS: 'segredo',
  }

  it('host, usuario e senha juntos, ou nao vale', () => {
    // Meio configurado seria pior que nada: viraria um "e-mail configurado"
    // que falha em TODA empresa de uma vez.
    expect(configDaPlataforma({})).toBeNull()
    expect(configDaPlataforma({ ...completo, SMTP_HOST: '' })).toBeNull()
    expect(configDaPlataforma({ ...completo, SMTP_USER: '  ' })).toBeNull()
    expect(configDaPlataforma({ ...completo, SMTP_PASS: '' })).toBeNull()
    expect(configDaPlataforma(completo)).not.toBeNull()
  })

  it('`secure` sai da PORTA, e nao de mais um campo para errar', () => {
    // 465 e TLS direto; 587 e STARTTLS. Uma variavel a menos e um erro a
    // menos — foi exatamente esse campo que a primeira empresa marcou errado.
    expect(configDaPlataforma({ ...completo, SMTP_PORT: 465 })!.secure).toBe(true)
    expect(configDaPlataforma({ ...completo, SMTP_PORT: 587 })!.secure).toBe(false)
    expect(configDaPlataforma({ ...completo, SMTP_PORT: undefined })!.port).toBe(587)
  })

  it('sem remetente proprio, o remetente e o usuario', () => {
    expect(configDaPlataforma(completo)!.from).toBe(completo.SMTP_USER)
    expect(configDaPlataforma({ ...completo, SMTP_FROM: 'RASTOR <x@y.invalido>' })!.from)
      .toBe('RASTOR <x@y.invalido>')
  })

  it('a linha da EMPRESA ganha do servidor da plataforma', async () => {
    // Quem cadastrou o proprio servidor quis mandar do proprio dominio. Herdar
    // o da plataforma faria o cliente receber de um remetente que nao e o da
    // empresa dele, sem nada na tela explicando.
    await gravarSmtp({
      url: 'smtp.daempresa.invalido:587', usuario: 'empresa@daempresa.invalido',
      senha: 'senha-da-empresa', api_key: REMETENTE,
    })
    const t = await getTransporter(tenantId)
    expect(t!.from).toBe(REMETENTE)
    await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId, tipo: 'smtp' } })
  })
})

describe('o teste do SMTP diz em que altura falhou', () => {
  it('sem integracao nenhuma, explica que nao ha servidor cadastrado', async () => {
    await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId, tipo: 'smtp' } })
    const r = await verificarSmtp(tenantId)
    expect(r.success).toBe(false)
    expect(r.enviou).toBe(false)
    expect(r.faltando).toEqual(['integracao'])
    expect(r.message).toMatch(/nao ha servidor de e-mail cadastrado/i)
  })

  it('faltando a senha, nomeia a senha em vez de "nao configurado"', async () => {
    await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'usuario@exemplo.invalido' })
    const r = await verificarSmtp(tenantId)
    expect(r.success).toBe(false)
    expect(r.faltando).toEqual(['senha'])
    expect(r.message).toMatch(/falta a senha/i)
  })

  it('a rota de teste conhece o tipo smtp — nao cai mais no "nao implementado"', async () => {
    const criada = await gravarSmtp({ url: 'smtp.exemplo.invalido:587', usuario: 'usuario@exemplo.invalido' })

    const r = await api.post(`/api/integrations/${criada.id}/test`, {})
    expect(r.status).toBe(200)
    expect(r.json.data.tipo).toBe('smtp')
    expect(r.json.data.success).toBe(false)
    expect(
      r.json.data.message,
      'a mensagem tem de apontar o campo; "teste nao implementado" era a resposta antiga'
    ).not.toMatch(/nao implementado/i)
    expect(r.json.data.message).toMatch(/senha/i)
  })
})
