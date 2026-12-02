import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { esquecerMarcas } from './marca.routes.js'

/**
 * A ABA PRECISA MOSTRAR A MARCA DE QUEM ABRIU O ENDERECO.
 *
 * E, tao importante quanto: precisa mostrar a do RASTOR para qualquer endereco
 * que ninguem declarou. Um `Host` forjado nao pode virar uma forma de
 * descobrir o nome de empresa nenhuma — o que esta rota revela e o que a
 * propria empresa tornou publico ao apontar o dominio dela para ca.
 */
describe('a marca do dominio', () => {
  let api: ApiDeTeste
  let tenantId: bigint
  const DOMINIO = 'painel.marcadeteste.com.br'

  beforeAll(async () => {
    api = await subirApi()
    const sufixo = String(Date.now()).slice(-8)
    const t = await prisma.tenants.create({
      data: {
        empresa_nome: `MARCA_TESTE LTDA ${sufixo}`,
        nome_fantasia: 'Marca de Teste',
        cnpj: `97.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-97`,
        email: `marca.${sufixo}@marca-teste.local`,
        status: 'ativo',
        plano: 'basico',
        dns_rastor: DOMINIO,
        logo_url: '/uploads/logos/1-abc.png',
        icone_url: '/uploads/icones/1-def.png',
        created_at: new Date(),
        updated_at: new Date(),
      },
      select: { id: true },
    })
    tenantId = t.id
    esquecerMarcas()
  })

  afterAll(async () => {
    await prisma.tenants.delete({ where: { id: tenantId } })
    esquecerMarcas()
    await api.encerrar()
  })

  it('no dominio da empresa, devolve o nome, o logo e o icone dela', async () => {
    const r = await api.get('/api/marca', { token: null, headers: { host: DOMINIO } })

    expect(r.status).toBe(200)
    expect(r.json.data.proprio).toBe(true)
    // O nome FANTASIA vem na frente da razao social: e o nome pelo qual o
    // cliente conhece a empresa, e a aba e onde ele o procura.
    expect(r.json.data.nome).toBe('Marca de Teste')
    expect(r.json.data.icone_url).toBe('/uploads/icones/1-def.png')
    expect(r.json.data.logo_url).toBe('/uploads/logos/1-abc.png')
  })

  it('num dominio que ninguem declarou, devolve a marca do RASTOR', async () => {
    const r = await api.get('/api/marca', { token: null, headers: { host: 'painel.rastor.com.br' } })

    expect(r.status).toBe(200)
    expect(r.json.data.proprio).toBe(false)
    expect(r.json.data.nome).toBe('RASTOR')
  })

  it('Host forjado nao revela empresa nenhuma', async () => {
    // O cabecalho e falsificavel, e continua valendo nada: so o dominio que a
    // propria empresa cadastrou devolve o nome dela.
    for (const host of ['marcadeteste.com.br', 'painel.marcadeteste.com.br.evil.test', 'evil.test']) {
      const r = await api.get('/api/marca', { token: null, headers: { host } })
      expect(r.json.data.proprio, `${host} devolveu marca de empresa`).toBe(false)
      expect(r.json.data.nome).toBe('RASTOR')
    }
  })

  it('o manifesto do PWA nasce com o nome e o icone da empresa', async () => {
    const r = await api.get('/api/marca/manifest.webmanifest', { token: null, headers: { host: DOMINIO } })

    expect(r.status).toBe(200)
    expect(r.json.short_name).toBe('Marca de Teste')
    expect(r.json.icons.map((i: { src: string }) => i.src)).toEqual([
      '/uploads/icones/1-def.png',
      '/uploads/icones/1-def.png',
    ])
  })

  it('empresa sem icone proprio mantem os icones do RASTOR, e nao uma lista vazia', async () => {
    // Manifesto com `icons: []` faz o navegador recusar a instalacao inteira:
    // trocaria "icone errado" por "nao da para instalar".
    await prisma.tenants.update({ where: { id: tenantId }, data: { icone_url: null } })
    esquecerMarcas()

    const r = await api.get('/api/marca/manifest.webmanifest', { token: null, headers: { host: DOMINIO } })

    expect(r.json.icons.length).toBe(2)
    expect(r.json.icons[0].src).toBe('/icon-192.png')
  })
})
