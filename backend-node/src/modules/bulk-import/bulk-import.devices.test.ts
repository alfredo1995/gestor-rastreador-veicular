import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * A PLANILHA DE RASTREADORES OFERECIA UMA COLUNA QUE NAO EXISTE (17/09/2026).
 *
 * A tela de Importacao em lote lista "Nº Série" (`numero_serie`), o campo
 * passava pela lista de permitidos do backend e ia direto para o INSERT — mas
 * `devices` nao tem essa coluna. Resultado: TODA linha com o numero de serie
 * preenchido virava erro, e quem importa nao tinha como saber por que.
 *
 * A coluna equivalente e `identificador`. Renomear so na tela resolveria pela
 * metade: as planilhas ja distribuidas continuariam chegando com o cabecalho
 * antigo. Por isso o backend trata `numero_serie` (e `serie`) como APELIDO.
 */

const MARCA = 'TESTE_IMPORT_DEVICES'

let api: ApiDeTeste
let tokenSuper: string
let tenantId: bigint

beforeAll(async () => {
  api = await subirApi()
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}`, cnpj: `97.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-97`,
      email: `import.${sufixo}@devices-teste.local`, status: 'ativo', plano: 'basico',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tenantId = t.id

  const s = await prisma.users.findFirst({ where: { perfil: 'super_admin' }, select: { id: true } })
  if (!s) throw new Error('semente sem super_admin')
  tokenSuper = await encode({ sub: Number(s.id), tenant_id: null, perfil: 'super_admin' })
}, 60_000)

afterAll(async () => {
  if (tenantId) {
    await prisma.devices.deleteMany({ where: { tenant_id: tenantId } })
    await prisma.tenants.deleteMany({ where: { id: tenantId } })
  }
  await api.encerrar()
})

const importar = (rows: Array<Record<string, unknown>>) =>
  api.post('/api/admin/bulk-import',
    { tenant_id: Number(tenantId), entity: 'devices', rows }, { token: tokenSuper })

describe('importar rastreadores em lote', () => {
  it('o numero de serie da planilha entra em `identificador`, e nao vira erro', async () => {
    const imei = `8600${String(Date.now()).slice(-9)}`
    const r = await importar([{ imei, modelo: 'GT06N', numero_serie: 'SN-00417' }])

    expect(r.status, r.texto.slice(0, 250)).toBe(200)
    // Ate 17/09/2026: `errors: 1`, com "column numero_serie does not exist".
    expect(r.json.data.errors, JSON.stringify(r.json.data.errorDetails)).toBe(0)
    expect(r.json.data.imported).toBe(1)

    const d = await prisma.devices.findFirstOrThrow({
      where: { tenant_id: tenantId, imei }, select: { identificador: true, modelo: true },
    })
    expect(d.identificador).toBe('SN-00417')
    expect(d.modelo).toBe('GT06N')
  })

  it('coluna que nao existe nem tem apelido continua sendo ignorada, sem quebrar a linha', async () => {
    const imei = `8601${String(Date.now()).slice(-9)}`
    const r = await importar([{ imei, coluna_inventada: 'qualquer coisa' }])

    expect(r.status).toBe(200)
    expect(r.json.data.errors).toBe(0)
    expect(await prisma.devices.count({ where: { tenant_id: tenantId, imei } })).toBe(1)
  })
})
