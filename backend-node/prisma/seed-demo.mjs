/**
 * Seed de DEMONSTRACAO — popula o tenant informado com dados coerentes entre si
 * para o dashboard sair do zero (MRR, churn, funil, NPS, indicacoes, agenda,
 * cobrancas, faturamento por mes, ranking de vendedores).
 *
 * NAO usar em producao. Roda so no tenant alvo e apaga os dados de demo
 * anteriores desse tenant antes de recriar, para ser idempotente.
 *
 *   node prisma/seed-demo.mjs           # tenant 1
 *   node prisma/seed-demo.mjs --tenant 2
 *   node prisma/seed-demo.mjs --wipe    # so limpa, nao recria
 */

/**
 * Carrega o `.env` ANTES de qualquer coisa.
 *
 * Sem esta linha, `DB_PROVIDER` nao chega ao processo quando o script e
 * chamado direto (`node prisma/seed-base.mjs`), e `cliente.mjs` cai no padrao
 * `mysql`. O Prisma, por sua vez, LE o `.env` sozinho e resolve a
 * `DATABASE_URL` — entao a conexao FUNCIONA, contra o MariaDB, e o script
 * relata sucesso. Foi assim que em 21/08/2026 um seed "concluido" nao criou
 * nada no PostgreSQL, que e o banco de producao.
 *
 * O mesmo cuidado esta em prisma/migrar.mjs e explicado em cliente.mjs.
 */
import 'dotenv/config'
import { clientePrisma, bancoEmUso } from './cliente.mjs'
import { cpfComDigitos, cnpjComDigitos } from './documento-ficticio.mjs'

const prisma = await clientePrisma()

const argv = process.argv.slice(2)
const TENANT_ID = BigInt(Number(argv[argv.indexOf('--tenant') + 1]) || 1)
const WIPE_ONLY = argv.includes('--wipe')
const DEMO_EMAIL_DOMAIN = 'demo.rastor.local'

// PRNG deterministico (LCG) — mesma saida a cada execucao
let _seed = 20260812
const rnd = () => ((_seed = (_seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const pick = (arr) => arr[Math.floor(rnd() * arr.length)]
const int = (min, max) => min + Math.floor(rnd() * (max - min + 1))
const chance = (p) => rnd() < p

const NOMES = ['Ana Paula Souza', 'Carlos Eduardo Lima', 'Marina Ferreira', 'Roberto Alves', 'Juliana Castro', 'Fernando Ribeiro', 'Patricia Gomes', 'Ricardo Nunes', 'Camila Barbosa', 'Thiago Martins', 'Leticia Ramos', 'Bruno Cardoso', 'Sandra Pereira', 'Marcelo Dias', 'Vanessa Rocha', 'Gustavo Teixeira', 'Renata Moreira', 'Anderson Pinto', 'Cristina Lopes', 'Rodrigo Freitas', 'Bianca Azevedo', 'Leandro Correia', 'Tatiane Machado', 'Vinicius Cunha', 'Priscila Monteiro', 'Diego Fonseca', 'Aline Duarte', 'Rafael Siqueira', 'Monica Vieira', 'Felipe Andrade']
const EMPRESAS = ['Transportes Aurora', 'Log Express Cargas', 'Frota Sul Servicos', 'Rapido Bandeirantes', 'Delta Distribuidora', 'Via Norte Transportes', 'Prime Locadora', 'Nova Rota Logistica', 'Cargo Master', 'Sao Jorge Transportes', 'Alfa Frotas', 'Horizonte Mudancas']
const CIDADES = [['Sao Paulo', 'SP'], ['Campinas', 'SP'], ['Guarulhos', 'SP'], ['Santo Andre', 'SP'], ['Osasco', 'SP'], ['Rio de Janeiro', 'RJ'], ['Belo Horizonte', 'MG'], ['Curitiba', 'PR'], ['Porto Alegre', 'RS'], ['Salvador', 'BA']]
const MARCAS = [['Fiat', ['Strada', 'Toro', 'Argo', 'Fiorino']], ['Volkswagen', ['Gol', 'Saveiro', 'Delivery', 'Amarok']], ['Chevrolet', ['Onix', 'S10', 'Montana']], ['Ford', ['Ka', 'Ranger', 'Cargo']], ['Toyota', ['Corolla', 'Hilux']], ['Honda', ['Civic', 'CG 160']], ['Mercedes-Benz', ['Sprinter', 'Accelo']], ['Renault', ['Kwid', 'Master']]]
const CORES = ['BRANCO', 'PRATA', 'PRETO', 'CINZA', 'VERMELHO', 'AZUL']
const OPERADORAS = ['Vivo', 'Claro', 'TIM', 'Algar']

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const placa = () => `${LETRAS[int(0, 25)]}${LETRAS[int(0, 25)]}${LETRAS[int(0, 25)]}${int(0, 9)}${LETRAS[int(0, 25)]}${int(0, 9)}${int(0, 9)}`
/**
 * CPF e CNPJ com o DIGITO VERIFICADOR CERTO.
 *
 * Ate 31/08/2026 os dois ultimos digitos eram sorteados, entao ~99% dos
 * documentos da demonstracao nao fechavam a conta — e o cliente de demonstracao
 * seria impossivel de cobrar. Ver `prisma/documento-ficticio.mjs`.
 */
const cpf = () => {
  const d = cpfComDigitos(`${int(100, 999)}${int(100, 999)}${int(100, 999)}`)
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

const cnpj = () => {
  const d = cnpjComDigitos(`${int(10, 99)}${int(100, 999)}${int(100, 999)}0001`)
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
}
const fone = () => `11${int(90000, 99999)}${int(1000, 9999)}`

const NOW = new Date()
const HOJE = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate())
/** inicio do mes, i meses atras (0 = mes corrente) */
const mesAtras = (i) => new Date(NOW.getFullYear(), NOW.getMonth() - i, 1)
/** data aleatoria dentro do mes de `ref`, limitada a hoje */
function diaNoMes(ref) {
  const ultimo = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate()
  const d = new Date(ref.getFullYear(), ref.getMonth(), int(1, ultimo), int(8, 18), int(0, 59))
  return d > NOW ? new Date(NOW.getTime() - int(1, 72) * 3600e3) : d
}
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

async function wipe() {
  const t = TENANT_ID
  // filhos antes dos pais
  await prisma.dunning_executions.deleteMany({ where: { tenant_id: t } })
  await prisma.dunning_steps.deleteMany({ where: { tenant_id: t } })
  await prisma.dunning_rules.deleteMany({ where: { tenant_id: t } })
  await prisma.nps_responses.deleteMany({ where: { tenant_id: t } })
  await prisma.referrals.deleteMany({ where: { tenant_id: t } })
  await prisma.payouts.deleteMany({ where: { tenant_id: t } })
  await prisma.support_tickets.deleteMany({ where: { tenant_id: t } })
  await prisma.client_leads.deleteMany({ where: { tenant_id: t } })
  await prisma.$executeRaw`DELETE FROM plan_vehicle WHERE tenant_id = ${t}`
  await prisma.service_orders.deleteMany({ where: { tenant_id: t } })
  await prisma.invoices.deleteMany({ where: { tenant_id: t } })
  await prisma.expenses.deleteMany({ where: { tenant_id: t } })
  // Estes tres faltavam, e cada um trava o seed inteiro num `P2003` quando a
  // empresa de demo ja tem o dado: `contracts` aponta para `clients`, e
  // `device_assignments` e `geofence_vehicles` apontam para `vehicles`
  // (alem de `devices` e `chips`, apagados logo abaixo). Enquanto faltaram,
  // bastava um contrato gerado uma vez para `npm run db:semear:demo` nunca
  // mais rodar — e a suite depende dele para ter placa na empresa de teste.
  await prisma.contracts.deleteMany({ where: { tenant_id: t } })
  await prisma.device_assignments.deleteMany({ where: { tenant_id: t } })
  // `geofence_vehicles` nao tem tenant_id: o recorte vem pela placa.
  await prisma.$executeRaw`DELETE FROM geofence_vehicles WHERE vehicle_id IN (SELECT id FROM vehicles WHERE tenant_id = ${t})`
  await prisma.vehicles.deleteMany({ where: { tenant_id: t } })
  await prisma.clients.deleteMany({ where: { tenant_id: t } })
  await prisma.devices.deleteMany({ where: { tenant_id: t } })
  await prisma.chips.deleteMany({ where: { tenant_id: t } })
  await prisma.sellers.deleteMany({ where: { tenant_id: t } })
  await prisma.installers.deleteMany({ where: { tenant_id: t } })
  // usuarios criados por este seed (identificados pelo dominio de email)
  await prisma.users.deleteMany({ where: { tenant_id: t, email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` } } })
  console.log('  dados de demo anteriores removidos')
}

async function main() {
  const tenant = await prisma.tenants.findUnique({ where: { id: TENANT_ID } })
  if (!tenant) throw new Error(`tenant ${TENANT_ID} nao existe`)
  console.log(`seed demo -> tenant ${TENANT_ID} (${tenant.empresa_nome})`)

  await wipe()
  if (WIPE_ONLY) return

  // ── plano de plataforma (alimenta a barra "uso de veiculos / limite") ──
  const platPlan = await prisma.platform_plans.findFirst({ where: { max_veiculos: { gte: 200 } }, orderBy: { max_veiculos: 'asc' } })
  if (platPlan) {
    await prisma.tenants.update({ where: { id: TENANT_ID }, data: { platform_plan_id: platPlan.id, modo_operacao: 'manual' } })
  }

  /**
   * Plano e modelo de rastreador SO DA EMPRESA QUE ESTA SENDO SEMEADA.
   *
   * Ate 17/09/2026 as duas consultas varriam a tabela inteira, sem
   * `tenant_id`. O seed entao dava, a empresa 1, plano e modelo de OUTRA
   * empresa — e nao so como texto:
   *
   *   - `plan_vehicle` nasce com `tenant_id` da empresa 1 e `plan_id` de
   *     outra. E o dashboard calcula MRR a partir dali, ou seja, com o preco
   *     de terceiros (ver `memory/mrr-le-o-plano-da-placa.md`);
   *   - `devices.device_model_id` aponta para modelo alheio;
   *   - e o campo TEXTO `client_leads.plano` guarda o nome copiado.
   *
   * O estrago apareceu de um jeito que ninguem ligaria ao seed: a guarda de
   * isolamento multi-tenant acusou **`GET /leads` devolvendo dado da empresa
   * B**. Nao devolvia. O que havia era um plano residual chamado "Plano
   * ISOLAMENTO_TESTE", sobra de um fixture cuja limpeza falhou, que o seed
   * sorteou e copiou para onze leads da empresa 1 — e a guarda procura essa
   * palavra no texto da resposta. Alarme falso que custa a mesma investigacao
   * que um vazamento de verdade.
   *
   * Vazio e ERRO, e nao silencio: semear sem plano produziria demonstracao sem
   * receita, e a causa (seed-base nao rodou) so apareceria muito depois.
   */
  const planos = await prisma.plans.findMany({ where: { tenant_id: TENANT_ID }, orderBy: { id: 'asc' } })
  if (!planos.length) throw new Error(`empresa ${TENANT_ID} nao tem planos — rode o seed-base antes`)
  const modelos = await prisma.device_models.findMany({ where: { tenant_id: TENANT_ID }, take: 6 })

  // ── equipe: vendedores e instaladores (com user vinculado) ──
  const VENDEDORES = ['Marcos Antunes', 'Elaine Prado', 'Douglas Serra', 'Natalia Beltrao']
  const sellers = []
  for (let i = 0; i < VENDEDORES.length; i++) {
    const nome = VENDEDORES[i]
    const user = await prisma.users.create({
      data: {
        tenant_id: TENANT_ID, nome, email: `vendedor${i + 1}@${DEMO_EMAIL_DOMAIN}`,
        // hash de "Demo@2025" (bcrypt cost 12)
        senha: '$2b$12$Ck8KVQhCJ0AZQeQU2eKMuOaNGVfsIiZtHYYm8dGqXKZ.zYIhZ8Aeq',
        telefone: fone(), perfil: 'vendedor', comissao: 5, status: 'ativo',
        created_at: mesAtras(11), updated_at: NOW,
      },
    })
    sellers.push(await prisma.sellers.create({
      data: {
        tenant_id: TENANT_ID, user_id: user.id, nome, telefone: fone(),
        cidade: pick(CIDADES)[0], comissao: [5, 6, 4.5, 7][i],
        // meta em MRR novo por mes — a operacao fecha ~5 clientes/mes a ~R$140
        meta_mensal: [280, 320, 240, 360][i], status: 'ativo',
        created_at: mesAtras(11), updated_at: NOW,
      },
    }))
  }

  const INSTALADORES = ['Wagner Souto', 'Ivan Belarmino', 'Paulo Sergio Reis']
  const installers = []
  for (let i = 0; i < INSTALADORES.length; i++) {
    const nome = INSTALADORES[i]
    const user = await prisma.users.create({
      data: {
        tenant_id: TENANT_ID, nome, email: `instalador${i + 1}@${DEMO_EMAIL_DOMAIN}`,
        senha: '$2b$12$Ck8KVQhCJ0AZQeQU2eKMuOaNGVfsIiZtHYYm8dGqXKZ.zYIhZ8Aeq',
        telefone: fone(), perfil: 'instalador', status: 'ativo',
        created_at: mesAtras(11), updated_at: NOW,
      },
    })
    installers.push(await prisma.installers.create({
      data: {
        tenant_id: TENANT_ID, user_id: user.id, nome, telefone: fone(),
        cidade: pick(CIDADES)[0], valor_instalacao: [80, 90, 75][i],
        codigo: `INST-${String(i + 1).padStart(3, '0')}`, status: 'ativo',
        created_at: mesAtras(11), updated_at: NOW,
      },
    }))
  }
  console.log(`  equipe: ${sellers.length} vendedores, ${installers.length} instaladores`)

  // ── clientes distribuidos nos ultimos 12 meses (curva de crescimento) ──
  const POR_MES = [3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 9, 5] // [11 meses atras ... mes corrente]
  const clients = []
  let seqNome = 0
  for (let mi = 0; mi < POR_MES.length; mi++) {
    const ref = mesAtras(11 - mi)
    for (let k = 0; k < POR_MES[mi]; k++) {
      const pj = chance(0.3)
      const nome = pj ? `${pick(EMPRESAS)} ${int(1, 99)}` : NOMES[seqNome++ % NOMES.length]
      const [cidade, uf] = pick(CIDADES)
      const criado = diaNoMes(ref)
      const qtdVeic = pj ? int(2, 5) : int(1, 2)
      const plano = pick(planos)
      const valorMensal = Math.round(Number(plano.valor) * qtdVeic * 100) / 100
      const vendedor = pick(sellers)

      // status: maioria ativo; alguns cancelados (churn) e inadimplentes
      let status = 'ativo'
      let atualizado = criado
      const idade = 11 - mi // quantos meses o cliente tem de casa
      if (idade >= 2 && chance(0.11)) {
        status = 'cancelado'
        // cancela em algum mes posterior a entrada
        atualizado = diaNoMes(mesAtras(Math.max(0, idade - int(1, Math.max(1, idade)))))
        if (atualizado < criado) atualizado = new Date(criado.getTime() + 86400e3 * 30)
      } else if (chance(0.09)) {
        status = 'inadimplente'
        atualizado = diaNoMes(mesAtras(int(0, 1)))
      }

      clients.push(await prisma.clients.create({
        data: {
          tenant_id: TENANT_ID, nome,
          nome_fantasia: pj ? nome.split(' ').slice(0, 2).join(' ') : null,
          cpf_cnpj: pj ? cnpj() : cpf(),
          whatsapp: fone(), telefone: fone(),
          email: `cliente${clients.length + 1}@${DEMO_EMAIL_DOMAIN}`,
          endereco: `Rua ${pick(['das Flores', 'Sao Joao', 'Brasil', 'XV de Novembro', 'Amazonas'])}`,
          numero_endereco: String(int(10, 1999)), bairro: pick(['Centro', 'Jardim America', 'Vila Nova', 'Santa Maria']),
          cidade, estado: uf, cep: `${int(10000, 99999)}-${int(100, 999)}`, pais: 'Brasil',
          tipo_cadastro: 'completo',
          forma_pagamento: pick(['pix', 'boleto', 'cartao']),
          periodicidade: 'mensal',
          valor_mensal: valorMensal,
          desconto: chance(0.15) ? 10 : 0,
          quant_veiculos: qtdVeic,
          vendedor_id: vendedor.user_id,
          referral_code: `IND${String(clients.length + 1).padStart(4, '0')}`,
          status, created_at: criado, updated_at: atualizado,
        },
      }).then((c) => ({ ...c, _plano: plano, _qtdVeic: qtdVeic, _criado: criado, _vendedor: vendedor })))
    }
  }
  console.log(`  clientes: ${clients.length} (${clients.filter((c) => c.status === 'ativo').length} ativos, ${clients.filter((c) => c.status === 'cancelado').length} cancelados, ${clients.filter((c) => c.status === 'inadimplente').length} inadimplentes)`)

  // ── veiculos + vinculo com plano (alimenta "planos mais vendidos") ──
  let veiculos = 0
  for (const c of clients) {
    for (let v = 0; v < c._qtdVeic; v++) {
      const [marca, mods] = pick(MARCAS)
      const ano = String(int(2015, 2025))
      const veh = await prisma.vehicles.create({
        data: {
          tenant_id: TENANT_ID, client_id: c.id, placa: placa(), marca, modelo: pick(mods),
          cor: pick(CORES), ano, ano_fabricacao: ano, ano_modelo: ano,
          municipio: c.cidade, uf: c.estado,
          tipo: chance(0.12) ? 'moto' : 'carro', combustivel: pick(['FLEX', 'DIESEL', 'GASOLINA']),
          status: c.status === 'cancelado' ? 'cancelado' : 'ativo',
          created_at: c._criado, updated_at: c.updated_at,
        },
      })
      veiculos++
      await prisma.$executeRaw`
        INSERT INTO plan_vehicle (tenant_id, vehicle_id, plan_id, client_id, vendedor_id, created_at, updated_at)
        VALUES (${TENANT_ID}, ${veh.id}, ${c._plano.id}, ${c.id}, ${c._vendedor.user_id}, ${c._criado}, ${c._criado})`
    }
  }
  console.log(`  veiculos: ${veiculos}`)

  // ── estoque: rastreadores e chips ──
  for (let i = 0; i < 45; i++) {
    const mod = modelos.length ? pick(modelos) : null
    await prisma.devices.create({
      data: {
        tenant_id: TENANT_ID, imei: `86${int(100000000000, 999999999999)}`,
        identificador: `RT-${String(i + 1).padStart(4, '0')}`,
        device_model_id: mod?.id ?? null, modelo: mod?.nome ?? 'GT06N',
        fabricante: pick(['Concox', 'Suntech', 'Queclink', 'Coban']),
        tecnologia: pick(['4G', '2G', 'LTE-M']),
        fornecedor: pick(['TechRastro Ltda', 'GPS Import', 'Rastreadores BR']),
        valor: int(90, 260), status: i < 28 ? 'estoque' : 'instalado',
        data_compra: diaNoMes(mesAtras(int(0, 8))),
        created_at: mesAtras(int(0, 10)), updated_at: NOW,
      },
    })
  }
  for (let i = 0; i < 40; i++) {
    await prisma.chips.create({
      data: {
        tenant_id: TENANT_ID, iccid: `8955${int(1000000000000000, 9999999999999999)}`,
        numero: fone(), telefone: fone(), operadora: pick(OPERADORAS),
        fornecedor: 'Distribuidora M2M', valor: int(8, 25),
        pacote_dados: pick(['10MB', '50MB', '100MB', '500MB']), apn: 'virtueyes.com.br',
        status: i < 24 ? 'disponivel' : 'em_uso',
        created_at: mesAtras(int(0, 10)), updated_at: NOW,
      },
    })
  }
  console.log('  estoque: 45 rastreadores (28 livres), 40 chips (24 disponiveis)')

  // ── faturas: historico pago por mes + pendentes/atrasadas ──
  let invoices = 0
  let atrasadas = 0
  const invoicesPendentes = []
  for (const c of clients) {
    const inicio = new Date(c._criado.getFullYear(), c._criado.getMonth(), 1)
    const fim = c.status === 'cancelado' ? new Date(c.updated_at.getFullYear(), c.updated_at.getMonth(), 1) : mesAtras(0)
    for (let d = new Date(inicio); d <= fim; d.setMonth(d.getMonth() + 1)) {
      const venc = new Date(d.getFullYear(), d.getMonth(), Math.min(10, 28))
      const mesCorrente = d.getFullYear() === NOW.getFullYear() && d.getMonth() === NOW.getMonth()
      let status = 'pago'
      let pagoEm = new Date(venc.getTime() + int(-4, 3) * 86400e3)
      if (mesCorrente) {
        // vencimento e dia 10: passado esse ponto a maior parte ja compensou,
        // o restante fica em aberto (vira inadimplencia do mes)
        status = chance(0.85) ? 'pago' : 'pendente'
        if (pagoEm > NOW) pagoEm = new Date(NOW.getTime() - int(1, 48) * 3600e3)
      } else if (c.status === 'inadimplente' && chance(0.5)) {
        status = 'pendente' // deixa rastro de atraso nos meses recentes
      }
      const inv = await prisma.invoices.create({
        data: {
          tenant_id: TENANT_ID, client_id: c.id, valor: c.valor_mensal,
          status, vencimento: venc, cpf_cliente: c.cpf_cnpj, telefone_cliente: c.whatsapp,
          recorrente: 1, created_at: new Date(d.getFullYear(), d.getMonth(), 1, 9, 0),
          updated_at: status === 'pago' ? pagoEm : venc,
        },
      })
      invoices++
      if (status === 'pendente' && venc < HOJE) { atrasadas++; invoicesPendentes.push(inv) }
    }
  }
  console.log(`  faturas: ${invoices} (${atrasadas} vencidas em aberto)`)

  // ── ordens de servico: instalacao na entrada + manutencoes + agenda de hoje ──
  const TIPOS = ['instalacao', 'manutencao', 'retirada', 'revisao']
  let os = 0
  let numOs = 1000
  for (const c of clients) {
    // instalacao no mes de entrada
    const inst = new Date(c._criado.getTime() + int(1, 5) * 86400e3)
    const concl = new Date(inst.getTime() + int(60, 240) * 60e3)
    await prisma.service_orders.create({
      data: {
        tenant_id: TENANT_ID, numero_os: `OS${++numOs}`, tipo_servico: 'instalacao',
        client_id: c.id, installer_id: pick(installers).id,
        endereco: `${c.endereco}, ${c.numero_endereco} - ${c.cidade}/${c.estado}`,
        valor: int(80, 180), data_agendada: inst, hora_agendada: `${String(int(8, 17)).padStart(2, '0')}:00`,
        data_inicio: inst, data_conclusao: concl, status: 'concluida',
        created_at: inst, updated_at: concl,
      },
    })
    os++
    // manutencoes eventuais
    if (chance(0.35)) {
      const abertura = diaNoMes(mesAtras(int(0, 3)))
      const concluida = chance(0.7)
      await prisma.service_orders.create({
        data: {
          tenant_id: TENANT_ID, numero_os: `OS${++numOs}`, tipo_servico: pick(TIPOS.slice(1)),
          client_id: c.id, installer_id: pick(installers).id,
          endereco: `${c.cidade}/${c.estado}`, valor: int(50, 140),
          data_agendada: abertura, hora_agendada: `${String(int(8, 17)).padStart(2, '0')}:00`,
          descricao_problema: pick(['Rastreador sem sinal', 'Bloqueio nao responde', 'Revisao preventiva', 'Troca de chip']),
          status: concluida ? 'concluida' : pick(['aberta', 'agendada', 'em_andamento']),
          created_at: abertura,
          updated_at: concluida ? new Date(abertura.getTime() + int(90, 300) * 60e3) : abertura,
        },
      })
      os++
    }
  }
  // agenda de hoje (card "Agenda Hoje")
  const ativos = clients.filter((c) => c.status !== 'cancelado')
  for (let i = 0; i < 6; i++) {
    const c = pick(ativos)
    const hora = 8 + i * 2
    const quando = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate(), hora, 0)
    await prisma.service_orders.create({
      data: {
        tenant_id: TENANT_ID, numero_os: `OS${++numOs}`, tipo_servico: pick(TIPOS),
        client_id: c.id, installer_id: pick(installers).id,
        endereco: `${c.endereco}, ${c.numero_endereco} - ${c.cidade}/${c.estado}`,
        valor: int(80, 180), data_agendada: quando, hora_agendada: `${String(hora).padStart(2, '0')}:00`,
        descricao_problema: pick(['Instalacao nova', 'Revisao contratual', 'Troca de equipamento']),
        status: i < 2 ? 'em_andamento' : 'agendada',
        created_at: new Date(HOJE.getTime() - int(1, 5) * 86400e3), updated_at: NOW,
      },
    })
    os++
  }
  console.log(`  ordens de servico: ${os} (6 agendadas para hoje)`)

  // ── despesas por categoria (alimenta lucro e CAC) ──
  // Escala calibrada para a receita da base (~R$ 7-8k/mes com 55 clientes):
  // o total mensal fica em ~R$ 6k, deixando margem positiva.
  const DESPESAS = [
    ['Aluguel da sede', 'aluguel', 1000], ['Folha de pagamento', 'salarios', 2000],
    ['Campanhas Google/Meta', 'marketing', 380], ['Comissoes de vendas', 'comissao', 320],
    ['Energia e internet', 'infraestrutura', 220], ['Compra de rastreadores', 'equipamentos', 580],
    ['Plano de dados M2M', 'telefonia', 280], ['Contabilidade', 'servicos', 270],
  ]
  let despesas = 0
  for (let mi = 11; mi >= 0; mi--) {
    const ref = mesAtras(mi)
    for (const [descricao, categoria, base] of DESPESAS) {
      const valor = Math.round(base * (0.9 + rnd() * 0.25) * 100) / 100
      const data = new Date(ref.getFullYear(), ref.getMonth(), int(1, 25))
      await prisma.expenses.create({
        data: {
          tenant_id: TENANT_ID, descricao, categoria, valor,
          data: data > NOW ? NOW : data,
          fornecedor: pick(['Fornecedor Alfa', 'Servicos Beta', 'Gama Ltda']),
          status: mi === 0 && chance(0.4) ? 'pendente' : 'pago',
          created_at: data > NOW ? NOW : data, updated_at: data > NOW ? NOW : data,
        },
      })
      despesas++
    }
  }
  console.log(`  despesas: ${despesas} lancamentos em 12 meses`)

  // ── funil de vendas (leads) ──
  const ESTAGIOS = [['novo', 14], ['qualificado', 9], ['proposta', 7], ['negociacao', 5], ['ganho', 11], ['perdido', 6]]
  let leads = 0
  for (const [estagio, qtd] of ESTAGIOS) {
    for (let i = 0; i < qtd; i++) {
      const [cidade, uf] = pick(CIDADES)
      const criado = diaNoMes(mesAtras(int(0, 2)))
      const [marca, mods] = pick(MARCAS)
      await prisma.client_leads.create({
        data: {
          tenant_id: TENANT_ID, nome: pick(NOMES), cpf_cnpj: cpf(),
          telefone: fone(), whatsapp: fone(), email: `lead${++leads}@${DEMO_EMAIL_DOMAIN}`,
          cidade, estado: uf, veiculo_marca: marca, veiculo_modelo: pick(mods),
          veiculo_ano: String(int(2016, 2025)), veiculo_quantidade: int(1, 4),
          plano: pick(planos).nome, vendedor_id: pick(sellers).user_id,
          estagio, origem: pick(['site', 'indicacao', 'whatsapp', 'instagram', 'google_ads', 'telefone']),
          valor_estimado: Math.round((int(39, 400) + rnd() * 60) * 100) / 100,
          status: estagio === 'ganho' ? 'convertido' : estagio === 'perdido' ? 'perdido' : 'novo',
          motivo_perda: estagio === 'perdido' ? pick(['preco', 'concorrente', 'sem_resposta', 'desistiu']) : null,
          proxima_acao: ['novo', 'qualificado', 'proposta', 'negociacao'].includes(estagio)
            ? new Date(HOJE.getTime() + int(1, 10) * 86400e3) : null,
          data_conversao: estagio === 'ganho' ? new Date(criado.getTime() + int(3, 20) * 86400e3) : null,
          created_at: criado, updated_at: criado,
        },
      })
    }
  }
  console.log(`  funil: ${leads} leads em 6 estagios`)

  // ── NPS (ultimos 3 meses) ──
  let nps = 0
  for (const c of ativos) {
    if (!chance(0.55)) continue
    // distribuicao realista: maioria promotor, alguns neutros/detratores
    const r = rnd()
    const nota = r < 0.62 ? int(9, 10) : r < 0.83 ? int(7, 8) : int(1, 6)
    const quando = diaNoMes(mesAtras(int(0, 2)))
    await prisma.nps_responses.create({
      data: {
        tenant_id: TENANT_ID, client_id: c.id,
        token: `nps-${c.id}-${++nps}-${int(100000, 999999)}`,
        nota,
        comentario: nota >= 9 ? pick(['Atendimento excelente', 'Rastreamento preciso, recomendo', 'Instalacao rapida'])
          : nota >= 7 ? pick(['Atende bem, mas o app poderia melhorar', 'Bom custo-beneficio'])
          : pick(['Demora no suporte', 'Equipamento apresentou falha', 'Cobranca em duplicidade']),
        whatsapp_enviado: 1, respondido_em: quando, created_at: quando,
      },
    })
  }
  console.log(`  NPS: ${nps} respostas nos ultimos 3 meses`)

  // ── indicacoes (referrals) ──
  let refs = 0
  for (const c of ativos) {
    if (!chance(0.22)) continue
    const convertida = chance(0.45)
    const quando = diaNoMes(mesAtras(int(0, 2)))
    const indicado = pick(ativos)
    if (indicado.id === c.id) continue
    await prisma.referrals.create({
      data: {
        tenant_id: TENANT_ID, indicador_client_id: c.id,
        indicado_client_id: convertida ? indicado.id : null,
        codigo_usado: c.referral_code, status: convertida ? 'convertido' : 'pendente',
        recompensa_valor: convertida ? pick([30, 50, 80]) : 0,
        recompensa_aplicada: convertida && chance(0.6) ? 1 : 0,
        data_indicacao: quando,
        data_conversao: convertida ? new Date(quando.getTime() + int(2, 25) * 86400e3) : null,
        created_at: quando, updated_at: quando,
      },
    })
    refs++
  }
  console.log(`  indicacoes: ${refs}`)

  // ── regua de cobranca + execucoes sobre as faturas atrasadas ──
  const regra = await prisma.dunning_rules.create({
    data: {
      tenant_id: TENANT_ID, nome: 'Regua padrao', descricao: 'Lembrete, vencimento e pos-vencimento',
      ativo: 1, is_default: 1, created_at: mesAtras(6), updated_at: NOW,
    },
  })
  const passos = []
  const PASSOS = [
    [-3, 'whatsapp', 'notificar', 'Sua fatura vence em 3 dias'],
    [0, 'whatsapp', 'notificar', 'Sua fatura vence hoje'],
    [3, 'whatsapp', 'notificar', 'Fatura em atraso ha 3 dias'],
    [7, 'email', 'notificar', 'Fatura em atraso ha 7 dias'],
    [15, 'whatsapp', 'bloquear', 'Servico sujeito a bloqueio'],
  ]
  for (let i = 0; i < PASSOS.length; i++) {
    const [dias, canal, acao, assunto] = PASSOS[i]
    passos.push(await prisma.dunning_steps.create({
      data: {
        tenant_id: TENANT_ID, dunning_rule_id: regra.id, ordem: i + 1, dias_offset: dias,
        canal, acao, assunto, mensagem: `${assunto}. Acesse o portal para regularizar.`,
        ativo: 1, created_at: mesAtras(6), updated_at: NOW,
      },
    }))
  }
  let execs = 0
  for (const inv of invoicesPendentes) {
    const diasAtraso = Math.floor((HOJE - new Date(inv.vencimento)) / 86400e3)
    for (const p of passos) {
      if (p.dias_offset > diasAtraso) continue
      await prisma.dunning_executions.create({
        data: {
          tenant_id: TENANT_ID, invoice_id: inv.id, dunning_step_id: p.id,
          executado_em: new Date(new Date(inv.vencimento).getTime() + p.dias_offset * 86400e3),
          status: chance(0.92) ? 'sucesso' : 'falha',
          detalhes: chance(0.92) ? `Enviado via ${p.canal}` : 'Numero invalido',
        },
      })
      execs++
    }
  }
  console.log(`  cobranca: 1 regua, ${passos.length} passos, ${execs} execucoes`)

  // ── repasses de comissao (payouts) ──
  let payouts = 0
  for (let mi = 2; mi >= 0; mi--) {
    const ref = mesAtras(mi)
    for (const s of sellers) {
      const total = Math.round((int(800, 4200) + rnd() * 300) * 100) / 100
      const pago = mi > 0
      await prisma.payouts.create({
        data: {
          tenant_id: TENANT_ID, tipo: 'vendedor', pessoa_id: s.id, pessoa_origem: 'seller',
          pessoa_nome: s.nome, periodo: ym(ref), valor_total: total,
          valor_pago: pago ? total : 0, status: pago ? 'pago' : 'pendente',
          forma_pagamento: pago ? pick(['pix', 'transferencia']) : null, ciclo: 'mensal',
          data_pagamento: pago ? new Date(ref.getFullYear(), ref.getMonth() + 1, 5) : null,
          created_at: new Date(ref.getFullYear(), ref.getMonth(), 28), updated_at: NOW,
        },
      })
      payouts++
    }
  }
  console.log(`  repasses: ${payouts}`)

  // ── tickets de suporte ──
  let tickets = 0
  for (const c of ativos) {
    if (!chance(0.18)) continue
    const aberto = chance(0.45)
    const criado = diaNoMes(mesAtras(int(0, 1)))
    await prisma.support_tickets.create({
      data: {
        tenant_id: TENANT_ID, client_id: c.id,
        assunto: pick(['Rastreador offline', 'Duvida na fatura', 'Solicitar 2a via', 'App nao atualiza posicao', 'Agendar manutencao']),
        descricao: 'Chamado gerado automaticamente para demonstracao do painel.',
        prioridade: pick(['baixa', 'media', 'alta']),
        status: aberto ? pick(['aberto', 'em_andamento']) : 'fechado',
        created_at: criado, updated_at: aberto ? criado : new Date(criado.getTime() + int(2, 48) * 3600e3),
      },
    })
    tickets++
  }
  console.log(`  tickets: ${tickets}`)

  console.log('\nseed concluido.')
}

main()
  .catch((e) => { console.error('FALHOU:', e); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
