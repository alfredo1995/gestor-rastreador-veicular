/**
 * As ligacoes centrais do negocio sao garantidas pelo BANCO, e nao so pelo
 * codigo.
 *
 * ─── O que esta guarda protege ────────────────────────────────────────
 *
 * A vistoria de 26/08/2026 mediu 3 chaves estrangeiras em 76 tabelas.
 * Veiculo→cliente, montagem→rastreador, fatura→cliente, pagamento→fatura: nada
 * disso era garantido pelo banco. Nao havia nenhum orfao em producao — a
 * disciplina de codigo tinha funcionado — mas bastava um caminho de escrita
 * novo para ela falhar em silencio.
 *
 * O teste afirma sobre o SCHEMA em uso, e nao sobre o arquivo de migracao:
 * migracao que nao rodou nao protege nada, e foi por rodar so o `db push`
 * (que ignora a pasta `prisma/sql/`) que este projeto ja instalou um banco sem
 * metade dos deltas.
 *
 * ─── Por que o ON DELETE tambem e cobrado ─────────────────────────────
 *
 * A FK certa com a acao errada e pior que FK nenhuma. `CASCADE` num vinculo
 * que envolve dinheiro apagaria pagamento junto com a fatura, em silencio;
 * `RESTRICT` num filho descartavel travaria uma tela que funciona hoje.
 * A escolha de cada uma esta escrita em
 * `prisma/sql/2026-08-26-chaves-estrangeiras.sql`, e aqui ela vira contrato.
 */

import { describe, it, expect, afterAll } from 'vitest'
import { prisma } from './database.js'

/** O que a migracao criou, e por que. Espelha a tabela do arquivo SQL. */
const ESPERADAS: Array<[filho: string, coluna: string, pai: string, acao: string]> = [
  // Filhos que so existem por causa do pai, e cujo pai o codigo apaga.
  ['device_assignments', 'vehicle_id', 'vehicles', 'CASCADE'],
  ['device_assignments', 'device_id', 'devices', 'CASCADE'],
  ['geofence_vehicles', 'geofence_id', 'geofences', 'CASCADE'],
  ['geofence_vehicles', 'vehicle_id', 'vehicles', 'CASCADE'],
  ['service_order_items', 'service_order_id', 'service_orders', 'CASCADE'],
  ['service_order_photos', 'service_order_id', 'service_orders', 'CASCADE'],
  ['service_order_checklists', 'service_order_id', 'service_orders', 'CASCADE'],
  ['dunning_steps', 'dunning_rule_id', 'dunning_rules', 'CASCADE'],

  // Vinculo opcional: a montagem continua valendo sem o chip.
  ['device_assignments', 'chip_id', 'chips', 'SET NULL'],

  // DINHEIRO e POSSE. Apagar aqui destroi historico contabil.
  ['vehicles', 'client_id', 'clients', 'RESTRICT'],
  ['invoices', 'client_id', 'clients', 'RESTRICT'],
  ['contracts', 'client_id', 'clients', 'RESTRICT'],
  ['payments', 'invoice_id', 'invoices', 'RESTRICT'],
  ['dunning_executions', 'invoice_id', 'invoices', 'RESTRICT'],

  // AS LIGACOES DO FLUXO (26/08/2026). SET NULL nas duas primeiras porque o
  // filho e um FATO que aconteceu no mundo: a ordem de servico e o tecnico que
  // foi ate o cliente, e a montagem e o equipamento parafusado no carro.
  // Nenhuma exclusao de papel pode apaga-los.
  ['service_orders', 'contract_id', 'contracts', 'SET NULL'],
  ['device_assignments', 'service_order_id', 'service_orders', 'SET NULL'],

  // O plano da placa. CASCADE no veiculo (a linha so existe para dar preco a
  // ele, e lixo com preco dentro e pior que lixo: a fatura soma o que
  // encontra); RESTRICT no que envolve dinheiro. Na pratica os dois RESTRICT
  // nunca disparam — cliente o sistema INATIVA, e `plans.softDelete` so troca
  // o status. Sao para o dia em que alguem escrever o DELETE achando que e
  // inofensivo.
  ['plan_vehicle', 'vehicle_id', 'vehicles', 'CASCADE'],
  ['plan_vehicle', 'client_id', 'clients', 'RESTRICT'],
  ['plan_vehicle', 'plan_id', 'plans', 'RESTRICT'],
]

const LETRA_PARA_ACAO: Record<string, string> = {
  a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL', d: 'SET DEFAULT',
}

interface LinhaFk { filho: string; coluna: string; pai: string; acao: string }

async function chavesDoBanco(): Promise<LinhaFk[]> {
  return prisma.$queryRaw<LinhaFk[]>`
    SELECT c.conrelid::regclass::text  AS filho,
           a.attname                   AS coluna,
           c.confrelid::regclass::text AS pai,
           c.confdeltype               AS acao
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      CROSS JOIN LATERAL unnest(c.conkey) AS ck(attnum)
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ck.attnum
     WHERE c.contype = 'f' AND n.nspname = 'public'
  `
}

afterAll(async () => { await prisma.$disconnect() })

describe('chaves estrangeiras', () => {
  it('o extrator enxerga — o banco devolveu chaves de verdade', async () => {
    // Sem esta afirmacao, um erro na consulta devolveria lista vazia e todos
    // os `toContainEqual` abaixo falhariam por motivo errado — ou, pior, um
    // teste de ausencia passaria achando que nao ha nada.
    const achadas = await chavesDoBanco()
    expect(achadas.length).toBeGreaterThanOrEqual(ESPERADAS.length)
  })

  it.each(ESPERADAS)(
    '%s.%s referencia %s com ON DELETE %s',
    async (filho, coluna, pai, acao) => {
      const achadas = await chavesDoBanco()
      const fk = achadas.find((f) => f.filho === filho && f.coluna === coluna && f.pai === pai)

      expect(fk, `${filho}.${coluna} -> ${pai} nao existe no banco. ` +
        'Rode `npm run db:migrar` — `prisma db push` sozinho NAO aplica prisma/sql/.').toBeDefined()
      expect(LETRA_PARA_ACAO[fk!.acao], `${filho}.${coluna} tem ON DELETE errado`).toBe(acao)
    }
  )

  it('as que ficaram de FORA continuam fora — sao decisao, nao esquecimento', async () => {
    const achadas = await chavesDoBanco()
    // `devices.device_model_id` e `contracts.template_id` foram deixadas de
    // fora porque o codigo APAGA modelo de rastreador e modelo de contrato
    // pela tela: um RESTRICT ali barraria fluxo que funciona hoje. Se alguem
    // criar essas FKs sem antes decidir o que acontece com os filhos, este
    // teste avisa — e a conversa acontece antes do incidente, nao depois.
    const foraDeProposito = [
      ['devices', 'device_model_id'],
      ['contracts', 'template_id'],
    ]
    for (const [filho, coluna] of foraDeProposito) {
      const fk = achadas.find((f) => f.filho === filho && f.coluna === coluna)
      expect(fk, `${filho}.${coluna} ganhou FK — decida antes o que acontece ` +
        'com os filhos quando o pai for apagado pela tela.').toBeUndefined()
    }
  })
})
