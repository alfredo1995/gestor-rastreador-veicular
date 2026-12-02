/**
 * Direitos do titular: ver o que o sistema tem sobre uma pessoa, e apagar.
 *
 * ─── Por que ELIMINAR nao e DELETE ────────────────────────────────────
 *
 * Apagar a linha do cliente arrastaria fatura, nota fiscal e contrato
 * assinado — documentos que a lei manda guardar e que nao sao do titular
 * apagar. O que a LGPD pede e que a pessoa deixe de ser IDENTIFICAVEL, e nao
 * que o historico do negocio desapareca.
 *
 * Entao sao dois movimentos diferentes:
 *
 *   ANONIMIZAR  o cadastro do cliente: nome, CPF, telefone, e-mail e endereco
 *               saem; a linha fica, e com ela a integridade das faturas.
 *   APAGAR      o que so serve para identificar ou seguir a pessoa: posicoes,
 *               mensagens enviadas, fotos da instalacao, respostas de NPS.
 *
 * O que fica, fica COM MOTIVO, e a resposta diz qual — prometer eliminacao
 * total e depois manter a nota fiscal seria pior do que explicar antes.
 *
 * ─── Por que a resposta e sempre um relatorio ─────────────────────────
 *
 * Porque o titular tem direito a saber o que foi feito, e a empresa precisa
 * conseguir provar que fez. Uma chamada que devolve `{ ok: true }` nao serve
 * para nenhum dos dois.
 */

import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { CATALOGO, NAO_ELIMINAVEIS, POR_TABELA } from './dados-pessoais.catalogo.js'

/** Marca visivel no lugar do que foi removido. */
const ANONIMO = '[TITULAR ELIMINADO]'

/**
 * O cadastro depois da eliminacao — a lista do que DEIXA de identificar a
 * pessoa. Um campo esquecido aqui e um CPF que continua no banco depois de a
 * empresa ter respondido que apagou.
 */
// Funcao, e nao objeto: `new Date()` numa constante de modulo congela o
// instante em que o processo subiu, e o `updated_at` sairia com a hora do
// deploy em vez da hora da eliminacao.
const cadastroAnonimo = (): Record<string, unknown> => ({
  nome: ANONIMO, nome_fantasia: null, cpf_cnpj: null,
  email: null, email_secundario: null, telefone: null, whatsapp: null,
  endereco: null, complemento: null, bairro: null, cep: null,
  // Acrescentados em 17/09/2026. Todos sao dado pessoal e todos ficavam para
  // tras — a empresa respondia ao titular que apagou, e o telefone do contato
  // de emergencia, a cidade e o usuario na plataforma continuavam no banco. O
  // proprio catalogo desta pasta ja listava `cidade` como dado pessoal.
  telefone_fixo: null, contato_emergencia: null, telefone_emergencia: null,
  numero_endereco: null, cidade: null, estado: null,
  referencia: null, usuario_plataforma: null,
  // O id do pagador no gateway aponta para um cadastro COM nome e documento do
  // lado de la. Mantido o historico de cobranca (que a lei manda guardar), mas
  // sem o ponteiro que reidentifica a pessoa.
  provider_customer_id: null,
  status: 'cancelado', updated_at: new Date(),
})

/**
 * As formas em que o MESMO telefone aparece no banco.
 *
 * Do cadastro vem com mascara; das filas e do historico vem so digitos, com ou
 * sem o 55 do pais. Todas apontam para a mesma pessoa.
 */
export function variacoesDeNumero(brutos: Array<string | null | undefined>): string[] {
  const saida = new Set<string>()
  for (const bruto of brutos) {
    if (!bruto) continue
    const limpo = bruto.trim()
    if (limpo) saida.add(limpo)
    const digitos = limpo.replace(/\D/g, '')
    if (!digitos) continue
    saida.add(digitos)
    if (digitos.startsWith('55')) saida.add(digitos.slice(2))
    else saida.add(`55${digitos}`)
  }
  return [...saida]
}

async function clienteOuFalha(tenantId: number, clientId: number) {
  const c = await prisma.clients.findFirst({
    where: { id: BigInt(clientId), tenant_id: BigInt(tenantId) },
  })
  if (!c) throw errors.notFound('Cliente não encontrado.')
  return c
}

/** Os registros ligados ao cliente, em uma ida so ao banco por tabela. */
async function registrosDoTitular(tid: bigint, cid: bigint, idsDeVeiculo: bigint[]) {
  const [ordens, faturas, contratos, nps, posicoes] = await Promise.all([
    prisma.service_orders.findMany({
      where: { tenant_id: tid, client_id: cid },
      select: { id: true, numero_os: true, tipo_servico: true, endereco: true,
        assinatura_nome: true, data_conclusao: true, status: true },
    }),
    prisma.invoices.findMany({
      where: { tenant_id: tid, client_id: cid },
      select: { id: true, valor: true, vencimento: true, status: true },
    }),
    prisma.contracts.findMany({
      where: { tenant_id: tid, client_id: cid },
      select: { id: true, status: true, assinado_em: true, assinatura_nome: true },
    }),
    prisma.nps_responses.findMany({
      where: { tenant_id: tid, client_id: cid },
      select: { id: true, nota: true, comentario: true, respondido_em: true },
    }),
    idsDeVeiculo.length
      ? prisma.last_positions.count({ where: { tenant_id: tid, vehicle_id: { in: idsDeVeiculo } } })
      : Promise.resolve(0),
  ])
  return { ordens, faturas, contratos, nps, posicoes }
}

/**
 * As mensagens sao achadas pelo NUMERO, e nao por `client_id`: a fila nao
 * guarda o id do cliente. O texto vai junto porque e ele, e nao so o numero,
 * que faz da fila um dado pessoal — costuma trazer valor e vencimento.
 */
async function mensagensDoTitular(tid: bigint, numeros: string[]) {
  if (!numeros.length) return []
  return prisma.whatsapp_queue.findMany({
    where: { tenant_id: tid, numero: { in: numeros } },
    select: { id: true, numero: true, texto: true, status: true, created_at: true },
    take: 500,
  })
}

/**
 * Tudo que o sistema guarda sobre a pessoa, em um objeto so.
 *
 * Serve para os dois direitos que costumam vir juntos: o de ACESSO ("o que
 * voces tem sobre mim") e o de PORTABILIDADE ("me entreguem"). Por isso sai
 * como dado estruturado, e nao como texto para ler na tela.
 */
export async function dossieDoTitular(tenantId: number, clientId: number) {
  const cliente = await clienteOuFalha(tenantId, clientId)
  const tid = BigInt(tenantId)
  const cid = BigInt(clientId)

  const veiculos = await prisma.vehicles.findMany({
    where: { tenant_id: tid, client_id: cid },
    select: { id: true, placa: true, marca: true, modelo: true },
  })

  const { ordens, faturas, contratos, nps, posicoes } =
    await registrosDoTitular(tid, cid, veiculos.map((v) => v.id))
  const mensagens = await mensagensDoTitular(
    tid, [cliente.telefone, cliente.whatsapp].filter(Boolean) as string[]
  )

  return {
    gerado_em: new Date(),
    aviso:
      'Este e o conteudo que o sistema guarda sobre o titular. A empresa contratante ' +
      'e a controladora destes dados; o RASTOR os processa por conta dela.',
    cadastro: {
      nome: cliente.nome,
      cpf_cnpj: cliente.cpf_cnpj,
      email: cliente.email,
      telefone: cliente.telefone,
      whatsapp: cliente.whatsapp,
      endereco: cliente.endereco,
      cidade: cliente.cidade,
      cep: cliente.cep,
      status: cliente.status,
      cadastrado_em: cliente.created_at,
    },
    veiculos,
    ordens_de_servico: ordens,
    faturas,
    contratos,
    pesquisas_de_satisfacao: nps,
    mensagens_enviadas: mensagens,
    posicoes_guardadas: posicoes,
    onde_mais_pode_haver_dado: CATALOGO
      .filter((t) => t.segue_o_cliente)
      .map((t) => ({ tabela: t.tabela, finalidade: t.finalidade })),
  }
}

export interface ResultadoDaEliminacao {
  cliente_id: number
  motivo: string
  anonimizado: boolean
  apagado: Record<string, number>
  mantido: Array<{ tabela: string; motivo: string }>
}

/**
 * Elimina o que pode ser eliminado, anonimiza o resto, e diz o que ficou.
 *
 * `motivo` e obrigatorio e com minimo real: eliminacao sem motivo registrado e
 * indistinguivel de erro de operacao seis meses depois. Mesma decisao da baixa
 * manual de cobranca.
 */
export async function eliminarTitular(
  tenantId: number,
  clientId: number,
  usuarioId: number,
  motivo: string
): Promise<ResultadoDaEliminacao> {
  const cliente = await clienteOuFalha(tenantId, clientId)
  if (motivo.trim().length < 10) {
    throw errors.unprocessable(
      'Descreva o motivo da eliminacao (mínimo 10 caracteres). Sem ele, o registro ' +
      'não distingue pedido do titular de erro de operacao.'
    )
  }

  const tid = BigInt(tenantId)
  const cid = BigInt(clientId)
  // As filas e o historico guardam o numero como o PROVEDOR mandou (so
  // digitos, as vezes com o 55 na frente), e o cadastro guarda como a pessoa
  // digitou — "(11) 98765-4321". Procurar so pela forma do cadastro deixava a
  // conversa inteira no banco e a resposta ao titular dizia que apagou
  // (17/09/2026).
  const numeros = variacoesDeNumero([cliente.telefone, cliente.whatsapp])

  const veiculos = await prisma.vehicles.findMany({
    where: { tenant_id: tid, client_id: cid }, select: { id: true },
  })
  const idsDeVeiculo = veiculos.map((v) => v.id)

  const apagado = await apagarEAnonimizar(tid, cid, idsDeVeiculo, numeros, {
    usuarioId, motivo: motivo.trim(), statusAnterior: cliente.status ?? null,
  })

  // QUEM eliminou dado de quem passou a ficar em `trilha_de_auditoria` desde
  // 25/08/2026 (a rota anota o total apagado e o motivo). Este registro fica
  // como a segunda copia: e o unico lugar que detalha o apagado TABELA A
  // TABELA, e sobrevive a esta ser a acao que menos pode perder rastro.
  logger.warn({
    evento: 'lgpd_eliminacao_de_titular',
    tenant_id: tenantId, cliente_id: clientId, usuario_id: usuarioId,
    apagado,
  }, 'dado pessoal de titular eliminado a pedido')

  return {
    cliente_id: clientId,
    motivo: motivo.trim(),
    anonimizado: true,
    apagado,
    // Dito, e nao escondido: prometer eliminacao total e manter a nota fiscal
    // seria pior do que explicar antes.
    mantido: [
      ...NAO_ELIMINAVEIS,
      {
        tabela: 'service_orders',
        motivo: 'A ordem fica como prova do servico; o que identificava o titular saiu.',
      },
    ],
  }
}

/**
 * Tudo em UMA transacao: eliminacao pela metade e o pior estado possivel —
 * a empresa respondeu ao titular que apagou, e metade do dado ficou.
 */
async function apagarEAnonimizar(
  tid: bigint,
  cid: bigint,
  idsDeVeiculo: bigint[],
  numeros: string[],
  registro: { usuarioId: number; motivo: string; statusAnterior: string | null }
): Promise<Record<string, number>> {
  const apagado: Record<string, number> = {}

  await prisma.$transaction(async (tx) => {
    // 1. O que revela a rotina. Primeiro, porque e o mais sensivel.
    if (idsDeVeiculo.length) {
      const onde = { tenant_id: tid, vehicle_id: { in: idsDeVeiculo } }
      apagado.last_positions = (await tx.last_positions.deleteMany({ where: onde })).count
      apagado.position_history = (await tx.position_history.deleteMany({ where: onde })).count
    }

    // 2. O que foi dito a pessoa, e o que ela disse.
    if (numeros.length) {
      const onde = { tenant_id: tid, numero: { in: numeros } }
      apagado.whatsapp_queue = (await tx.whatsapp_queue.deleteMany({ where: onde })).count
      apagado.sms_queue = (await tx.sms_queue.deleteMany({ where: onde })).count
    }
    apagado.nps_responses = (await tx.nps_responses.deleteMany({
      where: { tenant_id: tid, client_id: cid },
    })).count

    // O HISTORICO do que foi conversado, que ficava inteiro (17/09/2026).
    // `whatsapp_queue` e `sms_queue` sao a fila — o que ainda nao saiu. O que
    // JA foi trocado com a pessoa mora em `whatsapp_history` e nas mensagens
    // de suporte, e o catalogo desta pasta marca as duas como "segue o
    // cliente".
    if (numeros.length) {
      apagado.whatsapp_history = (await tx.whatsapp_history.deleteMany({
        where: { tenant_id: tid, numero: { in: numeros } },
      })).count
    }
    const tickets = await tx.support_tickets.findMany({
      where: { tenant_id: tid, client_id: cid }, select: { id: true },
    })
    if (tickets.length) {
      apagado.support_messages = (await tx.support_messages.deleteMany({
        where: { tenant_id: tid, ticket_id: { in: tickets.map((t) => t.id) } },
      })).count
      // O chamado FICA (e registro de atendimento prestado), sem o texto que
      // a pessoa escreveu.
      await tx.support_tickets.updateMany({
        where: { tenant_id: tid, client_id: cid },
        data: { descricao: ANONIMO },
      })
    }
    // As anotacoes internas sobre a pessoa.
    apagado.client_notes = (await tx.client_notes.deleteMany({
      where: { tenant_id: tid, client_id: cid },
    })).count

    // 3. As fotos da instalacao — mostram o veiculo e onde o aparelho ficou.
    //    A OS em si FICA: e a prova de que o servico foi prestado. Sai o que
    //    identifica quem recebeu.
    const ordens = await tx.service_orders.findMany({
      where: { tenant_id: tid, client_id: cid }, select: { id: true },
    })
    if (ordens.length) {
      apagado.service_order_photos = (await tx.service_order_photos.deleteMany({
        where: { tenant_id: tid, service_order_id: { in: ordens.map((o) => o.id) } },
      })).count
      await tx.service_orders.updateMany({
        where: { tenant_id: tid, client_id: cid },
        data: { endereco: ANONIMO, assinatura: null, assinatura_nome: ANONIMO },
      })
    }

    // 4. O cadastro e ANONIMIZADO, e nao apagado: apagar arrastaria fatura e
    //    contrato, que a lei manda guardar.
    await tx.clients.update({ where: { id: cid }, data: cadastroAnonimo() })

    await tx.client_status_history.create({
      data: {
        tenant_id: tid, client_id: cid, user_id: BigInt(registro.usuarioId),
        status_anterior: registro.statusAnterior, status_novo: 'cancelado',
        motivo: `Eliminacao a pedido do titular (LGPD): ${registro.motivo}`,
        created_at: new Date(),
      },
    })
  })

  return apagado
}

/** O levantamento inteiro, para a tela de privacidade. */
export function catalogoParaTela() {
  return CATALOGO.map((t) => ({
    ...t,
    // A tela mostra o prazo em uso, e destaca quando ele e "nao apaga".
    retencao_ativa: t.retencao_dias > 0,
    // EXISTE mecanismo de descarte por prazo para esta tabela?
    //
    // Sem isto a tela mostrava "Retencao (dias)" nas 22 e se lia como 22
    // interruptores desligados. Sao seis. Nas outras o criterio nao e tempo —
    // e o fim da relacao —, e um numero ali seria promessa que nada cumpre.
    tem_descarte_por_prazo: t.descarte !== null,
    parametro_de_descarte: t.descarte,
  }))
}

export { POR_TABELA }
