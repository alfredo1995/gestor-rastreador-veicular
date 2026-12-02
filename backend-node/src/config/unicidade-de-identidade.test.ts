/**
 * Quem e quem: IMEI, placa, CPF/CNPJ e o id da plataforma nao se repetem.
 *
 * ─── O que esta guarda protege ────────────────────────────────────────
 * A vistoria de 27/08/2026 mediu DUAS colunas de identidade com restricao no
 * banco, em 76 tabelas: `chips.iccid` e `users.email`. Nao havia duplicata
 * nenhuma em producao — a disciplina de codigo tinha funcionado por 403
 * veiculos e 110 clientes — mas nada a garantia.
 *
 * ─── A parte que so um teste de COMPORTAMENTO pega ────────────────────
 * Conferir que o indice existe nao basta, porque a pergunta que importa nao e
 * "ha um unico?" e sim "ele recusa o que precisa recusar?". Um
 * `UNIQUE (tenant_id, placa)` cru existiria, apareceria no catalogo do banco,
 * e ainda assim aceitaria `ABC-1234` ao lado de `ABC1234`.
 *
 * Por isso metade destes testes INSERE de verdade: valor repetido, valor
 * repetido com outra pontuacao, nulo repetido, e o mesmo valor noutra empresa.
 *
 * O teste afirma sobre o SCHEMA EM USO, e nao sobre o arquivo de migracao:
 * migracao que nao rodou nao protege nada, e este projeto ja instalou banco
 * sem metade dos deltas por rodar so o `db push` — que, alias, REMOVE estes
 * indices, porque sao sobre expressao. Ver `prisma/sql/repetiveis/06`.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from './database.js'
import { ehViolacaoDeUnicidade } from './database.js'
import { mensagemDeDuplicado, textoDoAlvo } from '../core/registro-duplicado.js'

const MARCA = 'TESTE_UNICIDADE'

/** Os indices que a migracao criou, e o que cada um impede. */
const ESPERADOS = [
  ['uk_devices_imei', 'devices'],
  ['uk_vehicles_placa', 'vehicles'],
  ['uk_clients_cpf_cnpj', 'clients'],
  ['uk_vehicles_id_traccar', 'vehicles'],
  ['uk_chips_tenant_iccid', 'chips'],
  ['uk_chips_tenant_linha', 'chips'],
] as const

let tenantId: bigint
let vizinhoId: bigint

interface LinhaIndice { nome: string; tabela: string; definicao: string }

async function indicesDoBanco(): Promise<LinhaIndice[]> {
  return prisma.$queryRaw<LinhaIndice[]>`
    SELECT indexname AS nome, tablename AS tabela, indexdef AS definicao
      FROM pg_indexes
     WHERE schemaname = 'public'
  `
}

async function criarEmpresa(ordem: number): Promise<bigint> {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}-${ordem}`,
      cnpj: `92.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/000${ordem}-92`,
      email: `uniq.${sufixo}.${ordem}@unicidade-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  return t.id
}

const agora = () => new Date()

const novoVeiculo = (tenant: bigint, dados: Record<string, unknown>) =>
  prisma.vehicles.create({
    data: { tenant_id: tenant, marca: MARCA, modelo: 'TESTE', status: 'ativo',
      created_at: agora(), updated_at: agora(), ...dados },
  })

const novoCliente = (tenant: bigint, cpfCnpj: string | null) =>
  prisma.clients.create({
    data: { tenant_id: tenant, nome: `${MARCA} CLIENTE`, cpf_cnpj: cpfCnpj,
      status: 'ativo', created_at: agora(), updated_at: agora() },
  })

const novoRastreador = (tenant: bigint, imei: string) =>
  prisma.devices.create({
    data: { tenant_id: tenant, imei, status: 'estoque', created_at: agora(), updated_at: agora() },
  })

/**
 * Chip gravado DIRETO PELO PRISMA — de proposito.
 *
 * E o caminho da SINCRONIZACAO (`sync.routes.ts`), que nao passa pela rota de
 * chips e portanto nao encosta em `recusarSeJaExiste`. Criar pela API aqui
 * mediria a checagem em TypeScript pela terceira vez e deixaria o banco sem
 * prova nenhuma — que era exatamente o estado ate 29/09/2026 para a `linha`.
 */
const novoChip = (tenant: bigint, dados: Record<string, unknown>) =>
  prisma.chips.create({
    data: { tenant_id: tenant, status: 'disponivel', created_at: agora(), updated_at: agora(), ...dados },
  })

/** Executa e devolve o erro, ou null se passou. */
async function recusa(fn: () => Promise<unknown>): Promise<unknown | null> {
  try {
    await fn()
    return null
  } catch (e) {
    return e
  }
}

beforeAll(async () => {
  tenantId = await criarEmpresa(1)
  vizinhoId = await criarEmpresa(2)
})

afterAll(async () => {
  const ids = [tenantId, vizinhoId]
  await prisma.chips.deleteMany({ where: { tenant_id: { in: ids } } })
  await prisma.vehicles.deleteMany({ where: { tenant_id: { in: ids } } })
  await prisma.devices.deleteMany({ where: { tenant_id: { in: ids } } })
  await prisma.clients.deleteMany({ where: { tenant_id: { in: ids } } })
  await prisma.tenants.deleteMany({ where: { id: { in: ids } } })
})

describe('os indices existem no banco em uso', () => {
  it('o extrator enxerga — o banco devolveu indices de verdade', async () => {
    // Sem esta afirmacao, uma consulta quebrada devolveria lista vazia e as
    // verificacoes abaixo falhariam por motivo errado.
    const achados = await indicesDoBanco()
    expect(achados.length).toBeGreaterThan(50)
  })

  it.each(ESPERADOS)('%s existe em %s', async (nome, tabela) => {
    const achados = await indicesDoBanco()
    const idx = achados.find((i) => i.nome === nome)
    expect(idx, `${nome} nao existe. Rode 'npm run db:migrar' — 'prisma db push' ` +
      'sozinho NAO aplica prisma/sql/, e ainda REMOVE indice sobre expressao.').toBeDefined()
    expect(idx!.tabela).toBe(tabela)
    expect(idx!.definicao, `${nome} deixou de ser UNIQUE`).toContain('UNIQUE')
  })

  it('todos comecam por tenant_id — unico global vazaria dado entre empresas', async () => {
    const achados = await indicesDoBanco()
    for (const [nome] of ESPERADOS) {
      const def = achados.find((i) => i.nome === nome)?.definicao ?? ''
      // Um unico global responderia "este documento ja existe" para um valor
      // que esta na base de OUTRA empresa: bastaria tentar cadastrar CPFs para
      // descobrir quem e cliente de quem, sem nunca ter acesso ao dado.
      expect(def, `${nome} precisa ser por empresa`).toMatch(/\(\s*tenant_id\s*,/)
    }
  })

  it('os quatro de texto comparam o valor NORMALIZADO', async () => {
    const achados = await indicesDoBanco()
    // O indice cru existiria, apareceria no catalogo, e aceitaria ABC-1234 ao
    // lado de ABC1234. A prova de comportamento esta mais abaixo; esta aqui
    // impede que alguem "simplifique" o indice sem rodar aquela.
    const normalizados = [
      'uk_devices_imei',
      'uk_vehicles_placa',
      'uk_clients_cpf_cnpj',
      'uk_chips_tenant_linha',
    ]
    for (const nome of normalizados) {
      const def = achados.find((i) => i.nome === nome)?.definicao ?? ''
      expect(def, `${nome} voltou a comparar a coluna crua`).toContain('regexp_replace')
    }
  })

  /**
   * `uk_chips_tenant_iccid` fica DE FORA da lista acima, e isso e decisao, nao
   * esquecimento: 5 chips em producao guardam identificador TrackMax
   * hexadecimal no lugar do ICCID. Normalizar por `[^0-9]` apagaria as letras
   * deles e faria dois identificadores diferentes colidirem — o indice
   * recusaria cadastro legitimo. A rota ja exige so digito no ICCID novo; o
   * passivo antigo continua editavel de proposito (ver chips.routes.ts).
   */
  it('o unico de ICCID compara a coluna crua, e continua UNIQUE', async () => {
    const achados = await indicesDoBanco()
    const def = achados.find((i) => i.nome === 'uk_chips_tenant_iccid')?.definicao ?? ''
    expect(def).toContain('UNIQUE')
    expect(def, 'normalizar o ICCID colidiria os 5 identificadores hexadecimais do parque')
      .not.toContain('regexp_replace')
  })
})

describe('placa', () => {
  it('recusa a mesma placa na mesma empresa', async () => {
    await novoVeiculo(tenantId, { placa: 'UNQ1A11' })
    const erro = await recusa(() => novoVeiculo(tenantId, { placa: 'UNQ1A11' }))
    expect(erro, 'a segunda placa igual entrou').not.toBeNull()
    expect(ehViolacaoDeUnicidade(erro)).toBe(true)
  })

  /** O teste que separa esta entrega de um `UNIQUE` cru. */
  it('recusa a mesma placa com pontuacao diferente', async () => {
    await novoVeiculo(tenantId, { placa: 'UNQ2B22' })
    const erro = await recusa(() => novoVeiculo(tenantId, { placa: 'unq-2b22' }))
    expect(erro, 'ABC-1234 entrou ao lado de ABC1234 — o indice esta comparando o valor cru')
      .not.toBeNull()
  })

  it('mas aceita a mesma placa em OUTRA empresa', async () => {
    await novoVeiculo(tenantId, { placa: 'UNQ3C33' })
    // Duas transportadoras podem atender o mesmo veiculo — e durante uma troca
    // de fornecedor, ao mesmo tempo.
    const erro = await recusa(() => novoVeiculo(vizinhoId, { placa: 'UNQ3C33' }))
    expect(erro, 'unico global barraria cliente novo ate o antigo apagar o registro').toBeNull()
  })

  it('aceita quantos veiculos SEM placa quiser', async () => {
    // 91 dos 403 veiculos em producao nao tem placa: maquina pesada,
    // implemento, equipamento.
    await novoVeiculo(tenantId, { placa: null })
    const erro = await recusa(() => novoVeiculo(tenantId, { placa: null }))
    expect(erro, 'o indice precisa ser parcial: 91 veiculos reais nao tem placa').toBeNull()
  })
})

describe('IMEI e documento', () => {
  it('recusa o mesmo IMEI, com ou sem pontuacao', async () => {
    await novoRastreador(tenantId, '860111222333444')
    expect(await recusa(() => novoRastreador(tenantId, '860111222333444'))).not.toBeNull()
    expect(await recusa(() => novoRastreador(tenantId, '860.111.222.333444'))).not.toBeNull()
  })

  it('recusa o mesmo CPF/CNPJ com e sem mascara', async () => {
    await novoCliente(tenantId, '11222333000181')
    const erro = await recusa(() => novoCliente(tenantId, '11.222.333/0001-81'))
    expect(erro, 'o mesmo CNPJ entrou duas vezes so por causa da mascara').not.toBeNull()
  })

  it('aceita varios clientes SEM documento', async () => {
    // 9 dos 110 clientes em producao nao tem documento.
    await novoCliente(tenantId, null)
    expect(await recusa(() => novoCliente(tenantId, null))).toBeNull()
  })
})

describe('id do aparelho na plataforma', () => {
  /**
   * A duplicata aqui nao gera erro, gera SUMICO: `mapaDeVeiculos` monta um Map
   * com o id da plataforma como chave, e a segunda linha sobrescreve a
   * primeira. Um dos veiculos para de receber posicao, sem log e sem alerta,
   * com o mapa mostrando a ultima posicao conhecida como se fosse atual.
   */
  it('recusa dois veiculos apontando para o mesmo aparelho', async () => {
    await novoVeiculo(tenantId, { placa: 'UNQ4D44', id_traccar: BigInt(987001) })
    const erro = await recusa(() =>
      novoVeiculo(tenantId, { placa: 'UNQ5E55', id_traccar: BigInt(987001) }))
    expect(erro, 'dois veiculos no mesmo aparelho: um deles pararia de receber posicao')
      .not.toBeNull()
  })

  it('aceita veiculo sem vinculo com a plataforma', async () => {
    await novoVeiculo(tenantId, { placa: 'UNQ6F66', id_traccar: null })
    expect(await recusa(() =>
      novoVeiculo(tenantId, { placa: 'UNQ7G77', id_traccar: null }))).toBeNull()
  })
})

/**
 * O chip, e o caminho que a rota nao cobre.
 *
 * A auditoria de isolamento de 29/09/2026 apontou a dedup de chip como
 * checagem so-de-codigo. Medindo, metade ja estava resolvida — o ICCID tem
 * indice desde 20/08 — e a outra metade nao: a LINHA era defendida por duas
 * checagens em TypeScript, `recusarSeJaExiste` na rota e `donoDaLinha` no
 * sync, e nada no banco.
 *
 * Duas checagens em dois arquivos parecem cinto e suspensorio, mas sao a
 * mesma camada: qualquer caminho novo — importacao em massa, script de
 * migracao, um `tx.chips.create` numa entrega futura — nasce desprotegido, e
 * o defeito aparece meses depois, quando o comando por SMS for para um numero
 * que dois chips do cadastro dizem ser deles.
 *
 * Por isso TODO teste daqui grava direto pelo Prisma: e o unico jeito de a
 * pergunta ser "o banco recusa?" em vez de "o `if` ainda esta la?".
 */
describe('chip: ICCID e linha', () => {
  it('recusa o mesmo ICCID na mesma empresa, mesmo por fora da rota', async () => {
    await novoChip(tenantId, { iccid: '89550000000000090001' })
    const erro = await recusa(() => novoChip(tenantId, { iccid: '89550000000000090001' }))
    expect(erro, 'o sync grava por aqui: sem o indice, o segundo chip entrava')
      .not.toBeNull()
    expect(ehViolacaoDeUnicidade(erro)).toBe(true)
  })

  it('mas aceita o mesmo ICCID em OUTRA empresa', async () => {
    await novoChip(tenantId, { iccid: '89550000000000090002' })
    // O SIM pode trocar de dono, e durante a troca as duas empresas o tem no
    // cadastro. Unico global barraria a segunda ate a primeira apagar.
    expect(await recusa(() => novoChip(vizinhoId, { iccid: '89550000000000090002' })))
      .toBeNull()
  })

  it('recusa a mesma linha na mesma empresa', async () => {
    await novoChip(tenantId, { iccid: '89550000000000090003', linha: '5511900000901' })
    const erro = await recusa(() =>
      novoChip(tenantId, { iccid: '89550000000000090004', linha: '5511900000901' }))
    expect(erro, 'duas linhas do cadastro dizendo ser o mesmo telefone').not.toBeNull()
  })

  /**
   * O teste que separa esta entrega de um `UNIQUE` cru.
   *
   * Cuidado ao mexer aqui: a mascara antiga da tela — `(11) 98755-2412` — NAO
   * serve de exemplo, e a primeira versao deste teste usou ela e falhou com
   * razao. Ela normaliza para 11 digitos, e a forma internacional que a tela
   * grava hoje tem 13 (`55` na frente): sao numeros diferentes depois de tirar
   * a pontuacao, e nenhum indice deveria junta-los. O que o indice normalizado
   * resolve e a PONTUACAO sobre os mesmos digitos.
   */
  it('recusa a mesma linha escrita com separadores', async () => {
    await novoChip(tenantId, { iccid: '89550000000000090005', linha: '5511900000902' })
    const erro = await recusa(() =>
      novoChip(tenantId, { iccid: '89550000000000090006', linha: '55-11-90000.0902' }))
    expect(erro, '"55-11-90000.0902" entrou ao lado de 5511900000902 — o indice compara o valor cru')
      .not.toBeNull()
  })

  it('aceita quantos chips SEM linha quiser', async () => {
    // 4 dos 403 chips em producao nao tem numero: chip novo, ainda sem ativar
    // na operadora. Indice cheio impediria cadastrar o segundo.
    await novoChip(tenantId, { iccid: '89550000000000090007', linha: null })
    expect(await recusa(() =>
      novoChip(tenantId, { iccid: '89550000000000090008', linha: null }))).toBeNull()
  })

  it('e aceita a mesma linha em OUTRA empresa', async () => {
    await novoChip(tenantId, { iccid: '89550000000000090009', linha: '5511900000903' })
    expect(await recusa(() =>
      novoChip(vizinhoId, { iccid: '89550000000000090010', linha: '5511900000903' })))
      .toBeNull()
  })
})

describe('a mensagem que o usuario le', () => {
  /**
   * Sem isto a recusa cairia no 500 do middleware e a pessoa leria "Estamos
   * passando por uma instabilidade... acione o suporte tecnico" — esperaria,
   * tentaria de novo e ligaria para o suporte por causa de um campo repetido.
   */
  it('a violacao real vira mensagem sobre o CAMPO, e nao sobre instabilidade', async () => {
    await novoVeiculo(tenantId, { placa: 'UNQ8H88' })
    const erro = await recusa(() => novoVeiculo(tenantId, { placa: 'UNQ8H88' }))
    const msg = mensagemDeDuplicado(erro)

    expect(msg).toContain('placa')
    expect(msg.toLowerCase()).not.toContain('instabilidade')
    // A pessoa digitou com hifen, recebeu "ja existe", e vai encontrar na lista
    // um texto diferente do que digitou. Sem o aviso, conclui que o sistema
    // errou.
    expect(msg, 'a mensagem precisa avisar que pontuacao nao separa um registro do outro')
      .toMatch(/hifen|ponto|maiuscula|digito/i)
  })

  it('a linha repetida vira mensagem sobre a LINHA, com o aviso de mascara', async () => {
    await novoChip(tenantId, { iccid: '89550000000000090011', linha: '5511900000904' })
    const erro = await recusa(() =>
      novoChip(tenantId, { iccid: '89550000000000090012', linha: '5511900000904' }))
    const msg = mensagemDeDuplicado(erro)

    expect(msg.toLowerCase()).toContain('linha')
    expect(msg.toLowerCase()).not.toContain('instabilidade')
    expect(msg, 'sem o aviso, quem digitou com mascara nao encontra o chip na lista')
      .toMatch(/digito|mascara/i)
  })

  it('restricao desconhecida ainda diz "ja existe", e nomeia a restricao', () => {
    // Ultimo galho: melhor anunciar como duplicata do que como falha do
    // sistema — e o alvo sai junto para quem for investigar.
    const msg = mensagemDeDuplicado({ code: 'P2002', meta: { target: 'coisa_nova_qualquer' } })
    expect(msg).toContain('Ja existe')
    expect(msg).toContain('coisa_nova_qualquer')
  })

  it('entende tambem o formato do MariaDB, que manda a lista de colunas', () => {
    // O projeto roda os dois bancos: tratar so o formato do PostgreSQL faria a
    // mensagem certa aparecer num e sumir no outro.
    const msg = mensagemDeDuplicado({ code: 'P2002', meta: { target: ['tenant_id', 'placa'] } })
    expect(msg).toContain('placa')
  })

  /**
   * A forma que o PostgreSQL REALMENTE devolve para indice sobre expressao,
   * capturada do erro de verdade em 27/08/2026 — e nao inventada. A primeira
   * versao do catalogo indexava pelo NOME do indice e nunca casaria com isto:
   * toda violacao cairia na frase generica, e um teste com alvo sintetico
   * teria passado verde.
   */
  it('entende a definicao de expressao quebrada nas virgulas', () => {
    const alvoReal = [
      'tenant_id',
      'upper(regexp_replace(placa::text',
      "'[^A-Za-z0-9]'::text",
      "''::text",
      "'g'::text))",
    ]
    expect(textoDoAlvo({ meta: { target: alvoReal } })).toContain('placa')
    expect(mensagemDeDuplicado({ code: 'P2002', meta: { target: alvoReal } })).toContain('placa')
  })
})
