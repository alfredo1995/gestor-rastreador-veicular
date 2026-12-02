/* global process, console */
/**
 * ENSAIO DO BOTAO "Conferir agora" — conjunto ficticio montado, ponta a ponta.
 *
 * ─── O que este script monta, e por que tudo isso e necessario ────────
 *
 * O teste de transmissao da ordem de servico depende de uma CORRENTE, e cada
 * elo que falta produz uma resposta diferente na tela (`transmissao.ts` tem
 * sete estados so para isso). Para ver o botao no estado que interessa —
 * "Transmitindo" e "Local confere"/"Local divergente" — e preciso ter:
 *
 *   1. uma placa                          senao: sem_veiculo
 *   2. rastreador + chip MONTADOS nela     senao: sem_montagem
 *   3. a empresa em modo API               senao: sem_plataforma
 *   4. a placa com par na plataforma       senao: sem_vinculo
 *   5. a plataforma respondendo posicao     senao: plataforma_indisponivel
 *   6. uma coordenada do ATENDIMENTO        senao: sem_referencia no local
 *
 * Montar isso a mao pela tela leva uns quinze minutos e erra em algum passo;
 * e o ensaio precisa ser repetivel, porque a conferencia de local tem tres
 * desfechos para olhar (confere, divergente, sem referencia).
 *
 * ─── Onde ele aceita rodar ────────────────────────────────────────────
 *
 * Duas travas, e nenhuma e decorativa:
 *
 *   - o BANCO precisa estar marcado como descartavel (a mesma marca que a
 *     suite de testes exige). O script aponta a empresa para uma plataforma em
 *     `127.0.0.1` e cria placa que nao existe: em producao isso e sujeira no
 *     cadastro de alguem, e pior, e uma empresa que para de falar com a
 *     plataforma de verdade.
 *   - a EMPRESA precisa estar marcada como sandbox (`exigir-sandbox.mjs`).
 *
 * ─── Uso ──────────────────────────────────────────────────────────────
 *
 *   node scripts/plataforma-de-mentira.mjs            # num terminal
 *   node scripts/ensaio-do-teste-de-transmissao.mjs   # noutro
 *
 * Depois abra a ordem que ele imprime, no painel, e aperte "Conferir agora".
 * Para ver a divergencia de local, reinicie a plataforma de mentira com
 * `--longe` e aperte de novo.
 *
 *   --tenant 1        empresa (padrao 1, RASTOR Demo)
 *   --porta 8099      porta da plataforma de mentira
 *   --limpar          apaga o que o ensaio criou e devolve a empresa ao modo manual
 */
import 'dotenv/config'
import { clientePrisma, bancoEmUso } from '../prisma/cliente.mjs'
import { exigirSandbox } from './exigir-sandbox.mjs'
import { bancoEstaMarcado, destinoLegivel } from './banco-de-teste.mjs'
import { cpfComDigitos } from '../prisma/documento-ficticio.mjs'

const argv = process.argv.slice(2)
const opcao = (nome, padrao) => {
  const i = argv.indexOf(`--${nome}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : padrao
}

const TENANT = BigInt(Number(opcao('tenant', 1)))
const PORTA = String(opcao('porta', 8099))
const LIMPAR = argv.includes('--limpar')

/**
 * As chaves do ensaio sao FIXAS, e nao derivadas da data.
 *
 * Chave com `Date.now()` cria um conjunto novo a cada execucao: em tres
 * ensaios ha tres placas, tres rastreadores e tres ordens, e qual delas abrir
 * passa a ser adivinhacao. Fixa, a segunda rodada reaproveita o que existe — e
 * o proprio reaproveitamento exercita os indices unicos.
 */
const PLACA = 'ENS9T21'
const IMEI = '860000000000921'
const ICCID = '89550000000000000921'
const LINHA = '62900000921'

/** A oficina do ensaio, em Goiania. A plataforma de mentira usa o mesmo ponto. */
const OFICINA = { latitude: -16.6799, longitude: -49.2550, precisao_m: 12 }

const prisma = await clientePrisma()
const agora = new Date()

async function recusarSeBancoNaoEDescartavel() {
  if (await bancoEstaMarcado(prisma)) return
  console.error('')
  console.error('RECUSADO: este banco nao esta marcado como descartavel.')
  console.error(`  destino: ${destinoLegivel()} (${bancoEmUso()})`)
  console.error('')
  console.error('  O ensaio aponta a empresa para uma plataforma em 127.0.0.1 e cria')
  console.error('  placa, rastreador e chip que nao existem. Num banco de verdade isso')
  console.error('  suja o cadastro de alguem E faz a empresa parar de falar com a')
  console.error('  plataforma real ate alguem notar.')
  console.error('')
  console.error('  Se este banco for descartavel mesmo:')
  console.error('    npm run test:marcar-banco -- --banco <nome>')
  console.error('')
  await prisma.$disconnect()
  process.exit(1)
}

async function limpar() {
  const veiculo = await prisma.vehicles.findFirst({
    where: { tenant_id: TENANT, placa: PLACA }, select: { id: true },
  })
  if (veiculo) {
    const ordens = await prisma.service_orders.findMany({
      where: { tenant_id: TENANT, vehicle_id: veiculo.id }, select: { id: true },
    })
    // As fotos primeiro: ha chave estrangeira para a ordem, e apagar a ordem
    // antes falharia em vez de limpar.
    await prisma.service_order_photos.deleteMany({
      where: { tenant_id: TENANT, service_order_id: { in: ordens.map((o) => o.id) } },
    })
    await prisma.device_assignments.deleteMany({ where: { tenant_id: TENANT, vehicle_id: veiculo.id } })
    await prisma.service_orders.deleteMany({ where: { tenant_id: TENANT, vehicle_id: veiculo.id } })
    await prisma.vehicles.delete({ where: { id: veiculo.id } })
  }
  await prisma.chips.deleteMany({ where: { tenant_id: TENANT, iccid: ICCID } })
  await prisma.devices.deleteMany({ where: { tenant_id: TENANT, imei: IMEI } })
  // Modo manual de volta: deixar a empresa apontada para 127.0.0.1 seria pior
  // que a sujeira no cadastro — ela responderia "plataforma indisponivel" em
  // toda tela de rastreamento depois de o ensaio acabar.
  await prisma.tenants.update({
    where: { id: TENANT },
    data: { modo_operacao: 'manual', api_url: null, api_porta: null },
  })
  console.log(`ensaio removido da empresa ${TENANT} e modo manual restaurado.`)
}

async function montar() {
  // ── 1. cliente ──────────────────────────────────────────────────────
  let cliente = await prisma.clients.findFirst({
    where: { tenant_id: TENANT, nome: 'CLIENTE DO ENSAIO DE TRANSMISSAO' },
    select: { id: true },
  })
  if (!cliente) {
    cliente = await prisma.clients.create({
      data: {
        tenant_id: TENANT,
        nome: 'CLIENTE DO ENSAIO DE TRANSMISSAO',
        // CPF com digito verificador valido: o cadastro recusa numero invalido,
        // e um dado que nao passaria pela tela nao serve para ensaiar a tela.
        cpf_cnpj: cpfComDigitos('921000921'),
        telefone: '62900000921',
        cidade: 'Goiania',
        status: 'ativo',
        created_at: agora, updated_at: agora,
      },
      select: { id: true },
    })
  }

  // ── 2. placa, com par na plataforma ─────────────────────────────────
  let veiculo = await prisma.vehicles.findFirst({
    where: { tenant_id: TENANT, placa: PLACA }, select: { id: true },
  })
  if (!veiculo) {
    veiculo = await prisma.vehicles.create({
      data: {
        tenant_id: TENANT, client_id: cliente.id, placa: PLACA,
        marca: 'FIAT', modelo: 'STRADA', ano: '2022', cor: 'BRANCA',
        // `tipo_veiculo` decide o modelo de check-list sugerido (carro/moto).
        tipo_veiculo: 'CAMINHONETE', status: 'ativo',
        // O par na plataforma. Sem ele a medicao para em `sem_vinculo` — que e
        // um estado legitimo, mas nao o que este ensaio quer mostrar.
        id_traccar: BigInt(921),
        created_at: agora, updated_at: agora,
      },
      select: { id: true },
    })
  } else {
    await prisma.vehicles.update({ where: { id: veiculo.id }, data: { id_traccar: BigInt(921) } })
  }

  // ── 3. rastreador e chip ────────────────────────────────────────────
  let device = await prisma.devices.findFirst({
    where: { tenant_id: TENANT, imei: IMEI }, select: { id: true },
  })
  if (!device) {
    device = await prisma.devices.create({
      data: {
        tenant_id: TENANT, imei: IMEI, modelo: 'ST310U', fabricante: 'SUNTECH',
        valor: 320, status: 'instalado', created_at: agora, updated_at: agora,
      },
      select: { id: true },
    })
  }

  let chip = await prisma.chips.findFirst({
    where: { tenant_id: TENANT, iccid: ICCID }, select: { id: true },
  })
  if (!chip) {
    chip = await prisma.chips.create({
      data: {
        tenant_id: TENANT, iccid: ICCID, numero: LINHA, linha: LINHA,
        operadora: 'VIVO', apn: 'zap.vivo.com.br', status: 'em_uso',
        device_id: device.id, created_at: agora, updated_at: agora,
      },
      select: { id: true },
    })
  }

  // ── 4. a ordem de servico ───────────────────────────────────────────
  let ordem = await prisma.service_orders.findFirst({
    where: { tenant_id: TENANT, vehicle_id: veiculo.id, tipo_servico: 'instalacao' },
    select: { id: true },
  })
  const dadosDaOrdem = {
    client_id: cliente.id,
    vehicle_id: veiculo.id,
    device_id: device.id,
    endereco: 'Av. Anhanguera, 1000 - Setor Central, Goiania - GO',
    descricao_problema: 'Instalacao de rastreador — ensaio do teste de transmissao.',
    // A coordenada do ATENDIMENTO, que e a referencia da conferencia de local.
    //
    // Gravada como a da assinatura porque e ali que a ordem guarda o ponto do
    // fechamento (`geolocalizacao.ts`). A IMAGEM da assinatura fica de fora de
    // proposito: ela nao participa da comparacao, e inventar um desenho de
    // punho de alguem — mesmo ficticio — nao acrescenta nada ao ensaio.
    assinatura_latitude: OFICINA.latitude,
    assinatura_longitude: OFICINA.longitude,
    assinatura_precisao_m: OFICINA.precisao_m,
    // Aberta: ordem encerrada MEDE e nao regrava, entao o ensaio nao veria o
    // resultado aparecer na linha da OS.
    status: 'aberta',
    updated_at: agora,
  }
  if (!ordem) {
    ordem = await prisma.service_orders.create({
      data: {
        tenant_id: TENANT, tipo_servico: 'instalacao', ...dadosDaOrdem, created_at: agora,
      },
      select: { id: true },
    })
  } else {
    await prisma.service_orders.update({
      where: { id: ordem.id },
      data: {
        ...dadosDaOrdem,
        // Zera a medicao anterior: ensaio que comeca com o quadro preenchido
        // nao mostra o botao FAZENDO nada.
        transmissao_status: null, transmissao_detalhe: null, transmissao_em: null,
        transmissao_local_status: null, transmissao_distancia_m: null,
        transmissao_latitude: null, transmissao_longitude: null,
      },
    })
  }

  // ── 5. a montagem: rastreador + chip + placa ────────────────────────
  const montagem = await prisma.device_assignments.findFirst({
    where: { tenant_id: TENANT, vehicle_id: veiculo.id, status: 'ativo' },
    select: { id: true },
  })
  if (!montagem) {
    await prisma.device_assignments.create({
      data: {
        tenant_id: TENANT, device_id: device.id, chip_id: chip.id, vehicle_id: veiculo.id,
        service_order_id: ordem.id, status: 'ativo',
        data_instalacao: agora, created_at: agora, updated_at: agora,
      },
    })
  }

  // ── 6. a empresa falando com a plataforma de mentira ────────────────
  //
  // `buildBaseUrl` descarta a porta que estiver na URL e usa `api_porta`, entao
  // as duas vao separadas. `api_token` fica vazio: a plataforma de mentira nao
  // confere credencial, e gravar um token de faz-de-conta cifrado no banco so
  // acrescentaria um passo que nao se esta ensaiando.
  await prisma.tenants.update({
    where: { id: TENANT },
    data: {
      modo_operacao: 'api',
      api_plataforma: 'traccar-v6',
      api_url: 'http://127.0.0.1',
      api_porta: PORTA,
      api_verify_tls: 0,
    },
  })

  console.log('')
  console.log(`ensaio montado na empresa ${TENANT} (${bancoEmUso()} em ${destinoLegivel()})`)
  console.log('')
  console.log(`  placa          ${PLACA}   (id_traccar 921)`)
  console.log(`  rastreador     IMEI ${IMEI}`)
  console.log(`  chip           ICCID ${ICCID}  (linha ${LINHA})`)
  console.log(`  ordem          #${ordem.id}  instalacao, aberta`)
  console.log(`  atendimento    ${OFICINA.latitude}, ${OFICINA.longitude}  (+-${OFICINA.precisao_m} m)`)
  console.log(`  plataforma     http://127.0.0.1:${PORTA}`)
  console.log('')
  console.log('  A API precisa de HTTP_PERMITIR_REDE_INTERNA=true para falar com 127.0.0.1')
  console.log('  (trava de destino interno, services/destino-permitido.ts).')
  console.log('')
  console.log(`  Abra a ordem #${ordem.id} no painel, aba de campo, e aperte "Conferir agora".`)
  console.log('')
}

await recusarSeBancoNaoEDescartavel()
await exigirSandbox(prisma, Number(TENANT), 'criar placa, rastreador e chip ficticios')

if (LIMPAR) await limpar()
else await montar()

await prisma.$disconnect()
