import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../config/database.js'
import { env } from '../config/env.js'
import { baseDoTenant, normalizarDominioProprio, esquecerDominiosDoTenant } from './dominio-do-tenant.js'
import { linkDaFatura, linkDeConferencia } from './url-publica.js'

/**
 * O DOMINIO PROPRIO PRECISA CHEGAR AO LINK, E O INVALIDO NAO PODE CHEGAR.
 *
 * Ate 24/09/2026 `tenants.dns_rastor` era gravado pela tela e lido por
 * ninguem: a empresa cadastrava o dominio dela, nao dava erro, e todo link
 * continuava saindo no dominio da instalacao. Este arquivo cobra as duas
 * metades do conserto — a que faz o dominio valer, e a que impede um dominio
 * digitado errado de virar link quebrado na mao do cliente.
 */

const APP = env.APP_URL.replace(/\/+$/, '')

describe('o que conta como dominio proprio', () => {
  it('aceita o que a tela sugere, sem esquema', () => {
    // O placeholder do campo e exatamente assim (`Tenants.jsx`). Exigir
    // `https://` faria metade dos cadastros cair no fallback em silencio.
    expect(normalizarDominioProprio('rastor.empresa.com.br')).toBe('https://rastor.empresa.com.br')
  })

  it('aceita com esquema, barra no fim e maiusculas', () => {
    expect(normalizarDominioProprio('  https://Painel.Empresa.COM.br/  ')).toBe('https://painel.empresa.com.br')
  })

  it('aceita porta', () => {
    expect(normalizarDominioProprio('painel.empresa.com.br:8443')).toBe('https://painel.empresa.com.br:8443')
  })

  it('recusa http — nao promove a https por conta propria', () => {
    // Promover seria decidir que existe certificado do outro lado. Quem
    // escreveu http por engano nunca saberia do engano.
    expect(normalizarDominioProprio('http://painel.empresa.com.br')).toBeNull()
  })

  it('recusa o valor QUASE certo, que e o perigoso', () => {
    // Nenhum destes quebra nada na hora de salvar; todos produziriam link que
    // abre em 404 — ou nem abre — na mao do cliente.
    expect(normalizarDominioProprio('painel.empresa.com.br/painel')).toBeNull()
    expect(normalizarDominioProprio('https://painel.empresa.com.br/faturas')).toBeNull()
    expect(normalizarDominioProprio('painel empresa com br')).toBeNull()
    expect(normalizarDominioProprio('usuario@painel.empresa.com.br')).toBeNull()
    expect(normalizarDominioProprio('empresa')).toBeNull()
  })

  it('vazio e nao-texto viram nada, e nao excecao', () => {
    for (const v of ['', '   ', null, undefined, 42, {}]) {
      expect(normalizarDominioProprio(v)).toBeNull()
    }
  })
})

describe('a base publica de uma empresa', () => {
  /**
   * Empresa propria, criada e apagada aqui.
   *
   * A primeira versao deste teste trocava o `dns_rastor` da empresa do seed —
   * e o vitest roda os arquivos em paralelo. Qualquer outro teste que lesse o
   * cadastro daquela empresa no mesmo segundo veria um dominio inventado, e
   * falharia por motivo nenhum, de vez em quando. Fixture propria nao tem esse
   * horario.
   */
  let tenantId: bigint

  beforeAll(async () => {
    const sufixo = String(Date.now()).slice(-8)
    const t = await prisma.tenants.create({
      data: {
        empresa_nome: `DOMINIO_PROPRIO_TESTE ${sufixo}`,
        cnpj: `98.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-98`,
        email: `dominio.${sufixo}@dominio-teste.local`,
        status: 'ativo',
        plano: 'basico',
        created_at: new Date(),
        updated_at: new Date(),
      },
      select: { id: true },
    })
    tenantId = t.id
  })

  afterAll(async () => {
    await prisma.tenants.delete({ where: { id: tenantId } })
    esquecerDominiosDoTenant()
  })

  const gravar = async (valor: string | null) => {
    await prisma.tenants.update({ where: { id: tenantId }, data: { dns_rastor: valor } })
    // O cache vive 60s; sem isto o teste leria o valor do caso anterior.
    esquecerDominiosDoTenant()
  }

  it('sem empresa, vale o dominio da instalacao', async () => {
    expect(await baseDoTenant(null)).toBe(APP)
    expect(await baseDoTenant(undefined)).toBe(APP)
  })

  it('empresa sem dominio proprio continua no dominio da instalacao', async () => {
    await gravar(null)
    expect(await baseDoTenant(tenantId)).toBe(APP)
  })

  it('empresa com dominio proprio: o link sai com a marca dela', async () => {
    await gravar('painel.empresadoteste.com.br')
    const base = await baseDoTenant(tenantId)

    expect(base).toBe('https://painel.empresadoteste.com.br')
    // O que o cliente recebe por WhatsApp, e o que vai impresso no PDF.
    expect(linkDaFatura('abc123', base)).toBe('https://painel.empresadoteste.com.br/portal/fatura/abc123')
    expect(linkDeConferencia(null, base)).toBe('https://painel.empresadoteste.com.br/portal/conferir')
  })

  it('dominio invalido NAO vira link: cai no dominio da instalacao', async () => {
    // O pior desfecho possivel aqui seria honrar o que foi digitado: o cliente
    // receberia um link que nao abre, e ninguem ligaria uma coisa a outra.
    await gravar('empresa com espaco')
    expect(await baseDoTenant(tenantId)).toBe(APP)
  })

  it('empresa que nao existe nao derruba o envio', async () => {
    // Chamado no meio da cobranca: erro aqui nao pode virar mensagem que
    // deixou de sair.
    expect(await baseDoTenant(999_999_999)).toBe(APP)
  })
})
