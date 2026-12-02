import { Router } from 'express'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { TrackingClientFactory } from '../../services/tracking/tracking-client-factory.js'
import { motivoDaFalha } from '../../services/http-client.js'
import {
  combinaComTermo,
  dadosDoDispositivo,
  somenteOPreenchido,
  type DispositivoMapeado,
} from './sync.mapeamento.js'
import { dadosDoCliente } from './sync.cliente.js'
import { placaEmConflito, documentoJaUsado } from './conflito-de-identidade.js'
import { dadosDaCerca, coordenadasEmJson } from './sync.geocerca.js'
import { chaveDoModeloLocal } from '../device-models/device-models.catalogo.js'
import { logger } from '../../utils/logger.js'
import { gravarPosicoes } from './sync.posicao.js'
import { sincronizarCadastros } from './sync.cadastros.js'
import { criarUsuarioNaPlataforma, lerPedido, descreverResultado } from './usuario-da-plataforma.js'

export const syncRouter = Router()
syncRouter.use('/sync', requireAuth, requireTenant, requireProfile('admin'))

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

async function getTenantConfig(tenantId: number) {
  const t = await prisma.tenants.findUnique({ where: { id: BigInt(tenantId) } })
  if (!t) throw errors.notFound('Tenant não encontrado.')
  return t
}

interface Contagem {
  veiculos_criados: number
  veiculos_atualizados: number
  rastreadores_criados: number
  rastreadores_atualizados: number
  chips_criados: number
  chips_atualizados: number
  montagens_criadas: number
  montagens_atualizadas: number
  /** Chips cujo numero ja pertencia a outro chip e por isso nao foi copiado. */
  chips_linha_em_conflito: number
  /** Placas que ja pertenciam a outro veiculo daqui e por isso nao foram copiadas. */
  veiculos_placa_em_conflito: number
  /**
   * Rastreadores que estao em ESTOQUE aqui e por isso nao foram remontados.
   *
   * Sai no relatorio da rodada, e nao so no codigo: uma recusa silenciosa
   * viraria "a sincronizacao nao fez nada com esse aparelho" — que e
   * indistinguivel de defeito. Ver o bloco da montagem, abaixo.
   */
  rastreadores_em_estoque: number
  /**
   * Aparelhos que chegaram SEM GRUPO e por isso nao viraram veiculo.
   *
   * Sai no relatorio porque a diferenca importa: "a plataforma tem 404 e o
   * RASTOR tem 400 veiculos" e uma pergunta que alguem vai fazer, e a resposta
   * e este numero — quatro rastreadores de prateleira, e nao quatro sumidos.
   */
  rastreadores_sem_dono: number
}

function contagemZerada(): Contagem {
  return {
    veiculos_criados: 0, veiculos_atualizados: 0,
    rastreadores_criados: 0, rastreadores_atualizados: 0,
    chips_criados: 0, chips_atualizados: 0,
    montagens_criadas: 0, montagens_atualizadas: 0,
    chips_linha_em_conflito: 0, veiculos_placa_em_conflito: 0,
    rastreadores_em_estoque: 0, rastreadores_sem_dono: 0,
  }
}

export interface ResultadoGravacao {
  mapeado: DispositivoMapeado
  /**
   * `null` quando o aparelho NAO virou veiculo — ver `semDono`, abaixo. E o
   * estado de um rastreador que chegou da plataforma sem pertencer a ninguem:
   * ele existe em `devices`, em estoque, e nao ha veiculo para apontar.
   */
  vehicle_id: number | null
  device_id: number | null
  chip_id: number | null
  acao: 'criado' | 'atualizado' | 'estoque'
}

/**
 * Grava um dispositivo da plataforma nas tres tabelas que ele alimenta.
 *
 * E o mesmo caminho da sincronizacao completa e da atualizacao de um
 * rastreador so, pelo nome — duas copias desta regra divergiriam na primeira
 * correcao feita em uma delas.
 *
 * Atualizacao nunca escreve nulo por cima (`somenteOPreenchido`): o que a
 * plataforma nao souber responder fica como esta no RASTOR. `status` e a
 * excecao proposital — `disabled` e a fonte da verdade sobre o veiculo estar
 * ativo, e vem preenchido em toda resposta.
 *
 * Cada registro sai daqui em duas camadas. Os campos DERIVADOS (placa, marca,
 * cor, ano, municipio) sao leitura do texto livre e existem para filtrar e
 * buscar; os campos ESPELHO (`nome_plataforma`, `descricao_plataforma`,
 * `contato_plataforma`, `categoria` no veiculo, e o bloco somente-leitura do
 * rastreador) guardam o valor exato que a plataforma devolveu, e sao o que faz
 * o relatorio do RASTOR bater com a tela dela. Nenhum dos dois substitui o
 * outro, e o espelho nao e editavel no painel — a proxima sincronizacao
 * sobrescreveria a correcao.
 */
/**
 * ETAPA 1 — o VEICULO do dispositivo.
 *
 * Em funcao propria desde 07/10/2026. `gravarDispositivo` tinha complexidade
 * 40 e 78 statements contra um teto de 10 e 30; as quatro etapas ja estavam
 * ali, separadas por comentario, e so faltava o nome. Nenhuma linha de logica
 * mudou — o que mudou e que agora da para ler a sequencia inteira em cinco
 * linhas, e cada etapa cabe na tela.
 */
async function gravarVeiculo(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  m: ReturnType<typeof dadosDoDispositivo>,
  c: Contagem,
  agora: Date
): Promise<{ vehicleId: bigint | null; acao: 'criado' | 'atualizado' | 'estoque'; semDono: boolean }> {
  let clientId: bigint | null = null
  if (m.group_id) {
    const cliente = await tx.clients.findFirst({
      where: { tenant_id: tenantId, id_externo: m.group_id }, select: { id: true },
    })
    if (cliente) clientId = cliente.id
  }

  const statusVeiculo = m.ativo ? 'ativo' : 'inativo'
  const dadosVeiculo = { ...m.veiculo, client_id: clientId }

  const veiculoExistente = await tx.vehicles.findFirst({
    where: { tenant_id: tenantId, id_traccar: BigInt(m.ext_id) }, select: { id: true },
  })

  // A PLACA de outro veiculo nao pode ser copiada para este.
  //
  // Mesma regra do conflito de linha do chip, logo abaixo, e pelo mesmo
  // motivo: desde 27/08/2026 a placa e UNICA por empresa, e a gravacao
  // duplicada violaria o indice DENTRO da transacao — que cobre a leva
  // inteira. Um aparelho com placa repetida derrubaria os 403 junto.
  //
  // E o caso e comum: na troca de rastreador, o aparelho novo costuma ser
  // cadastrado na plataforma antes de o antigo sair, e por alguns dias a
  // mesma placa aparece em dois dispositivos.
  //
  // A comparacao e a NORMALIZADA (a mesma expressao do indice), senao
  // `ABC-1234` passaria por aqui e explodiria la. A consulta enxerga o que
  // esta transacao ja gravou, entao pega tambem o caso de dois dispositivos
  // da MESMA leva trazendo a mesma placa.
  //
  // O veiculo entra SEM placa quando ha conflito: descarta-lo deixaria um
  // rastreador que reporta posicao invisivel no RASTOR. Veiculo sem placa ja e
  // estado suportado (91 dos 403) e aparece no filtro "Incompletos".
  if (await placaEmConflito(tx, tenantId, dadosVeiculo.placa, veiculoExistente?.id ?? null)) {
    dadosVeiculo.placa = null
    c.veiculos_placa_em_conflito++
  }

  /**
   * ─── O APARELHO QUE NAO E DE NINGUEM NAO VIRA VEICULO ───────────────
   *
   * A unidade da plataforma e o APARELHO; a do RASTOR e o veiculo. Ate
   * 31/08/2026 a traducao era um-para-um, e um rastreador parado na
   * prateleira virava um veiculo-fantasma: sem placa, sem marca, sem modelo,
   * sem cliente, com montagem ativa. A tela marcava zero rastreadores em
   * estoque enquanto havia quatro kits livres, e cliente novo nao tinha o que
   * montar.
   *
   * ─── Por que o GRUPO, e nao a placa nem o nome ──────────────────────
   *
   * Na plataforma o grupo E o cliente — e daqui mesmo que sai `clientId`,
   * logo acima. Aparelho sem grupo nao pertence a ninguem, e isso e
   * afirmacao ESTRUTURAL da origem, nao leitura de texto.
   *
   * Medido em producao antes de escolher, e o numero derrubou a regra obvia:
   * **67 aparelhos nao tem placa no nome e SAO veiculos de verdade** —
   * `TRATOR NH TT75`, `PA CARREGADEIRA`, `MINI ESCAVADEIRA`, `JD 6190M` —,
   * quase todos reportando posicao agora. Maquina agricola nao tem placa.
   * Uma regra por "sem placa" os teria transformado em estoque e sumido com
   * 67 veiculos ativos do painel.
   *
   * Pelo grupo, o corte e exato: **10 aparelhos sem grupo**, e sao exatamente
   * os 10 veiculos sem placa e sem cliente que ja existiam aqui — os 4
   * rastreadores de reserva e as 6 tags do produto irmao.
   *
   * ─── So a CRIACAO muda ──────────────────────────────────────────────
   *
   * Veiculo que ja existe continua sendo atualizado. Apagar os 10 seria
   * destrutivo, e o que fazer com as tags e pergunta do dono, nao decisao de
   * quem escreve a sincronizacao. O que esta regra impede e o proximo
   * fantasma nascer.
   */
  const semDono = !m.group_id

  let vehicleId: bigint | null = null
  let acao: 'criado' | 'atualizado' | 'estoque'
  if (veiculoExistente) {
    await tx.vehicles.update({
      where: { id: veiculoExistente.id },
      data: { ...somenteOPreenchido(dadosVeiculo), status: statusVeiculo, updated_at: agora },
    })
    vehicleId = veiculoExistente.id
    acao = 'atualizado'
    c.veiculos_atualizados++
  } else if (semDono) {
    // Nao cria veiculo: este aparelho entra como rastreador de estoque.
    acao = 'estoque'
    c.rastreadores_sem_dono++
  } else {
    const novo = await tx.vehicles.create({
      data: {
        tenant_id: tenantId, ...dadosVeiculo, status: statusVeiculo,
        id_traccar: BigInt(m.ext_id), created_at: agora, updated_at: agora,
      },
    })
    vehicleId = novo.id
    acao = 'criado'
    c.veiculos_criados++
  }

  return { vehicleId, acao, semDono }
}

/** ETAPA 2 — o CHIP que a plataforma diz estar neste aparelho. */
async function gravarChip(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  m: ReturnType<typeof dadosDoDispositivo>,
  c: Contagem,
  agora: Date
): Promise<bigint | null> {
  let chipId: bigint | null = null
  if (m.chip) {
    const { iccid, ...resto } = m.chip
    const chipExistente = await tx.chips.findFirst({
      where: { tenant_id: tenantId, iccid }, select: { id: true },
    })
    // O chip esta num rastreador em campo, nao em estoque.
    const dadosChip: Record<string, unknown> = { ...resto, status: 'em_uso', updated_at: agora }

    // A LINHA de outro chip nao pode ser copiada para este.
    //
    // O ICCID identifica o chip e ja e conferido acima. A linha nao era: se a
    // plataforma devolvesse o mesmo numero em dois dispositivos — troca de
    // chip mal registrada la, ou cadastro repetido — a sincronizacao gravaria
    // o numero nos dois, e o RASTOR passaria a ter duas linhas do cadastro
    // dizendo ser o mesmo telefone.
    //
    // Isto tambem e o que torna seguro por um indice unico depois: sem esta
    // checagem, a gravacao violaria o indice DENTRO da transacao, e como a
    // transacao cobre a leva inteira, um chip repetido derrubaria os 403
    // dispositivos junto. Prevenir aqui e melhor que sobreviver ao erro la.
    //
    // A consulta enxerga o que esta transacao ja gravou, entao pega tambem o
    // caso de dois dispositivos da MESMA leva trazendo o mesmo numero.
    if (typeof dadosChip.linha === 'string' && dadosChip.linha !== '') {
      const donoDaLinha = await tx.chips.findFirst({
        where: {
          tenant_id: tenantId,
          linha: dadosChip.linha as string,
          ...(chipExistente ? { id: { not: chipExistente.id } } : {}),
        },
        select: { id: true },
      })
      if (donoDaLinha) {
        // O resto do chip entra normalmente: perder o cadastro inteiro por
        // causa de um campo seria pior que ficar sem o numero.
        delete dadosChip.linha
        c.chips_linha_em_conflito++
      }
    }
    if (chipExistente) {
      await tx.chips.update({ where: { id: chipExistente.id }, data: somenteOPreenchido(dadosChip) })
      chipId = chipExistente.id
      c.chips_atualizados++
    } else {
      const novo = await tx.chips.create({
        data: { tenant_id: tenantId, iccid, ...dadosChip, created_at: agora },
      })
      chipId = novo.id
      c.chips_criados++
    }
  }

  return chipId
}

/** ETAPA 3 — o RASTREADOR. */
async function gravarRastreador(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  m: ReturnType<typeof dadosDoDispositivo>,
  c: Contagem,
  agora: Date,
  ctx: { chipId: bigint | null; semDono: boolean; modelosPorChave?: Map<string, bigint> }
): Promise<{ deviceId: bigint | null; emEstoque: boolean }> {
  const { chipId, semDono, modelosPorChave } = ctx
  let deviceId: bigint | null = null
  // O rastreador esta na PRATELEIRA, e nao num carro. Ver a nota grande no
  // bloco da montagem, mais abaixo.
  let emEstoque = false
  if (m.rastreador) {
    const { imei, ...resto } = m.rastreador
    const modeloId = modelosPorChave?.get(
      chaveDoModeloLocal(m.rastreador.fabricante, m.rastreador.modelo)
    )
    const dadosDevice = {
      ...resto,
      ...(modeloId ? { device_model_id: modeloId } : {}),
      com_chip: chipId ? 1 : 0,
      // Aparelho sem dono nasce na PRATELEIRA, e nao instalado: ele nao esta
      // em veiculo nenhum — nem existe veiculo para ele. Vale so na criacao;
      // aparelho que ja existe aqui conserva o que tem (ver `emEstoque`).
      status: semDono ? 'estoque' : 'instalado',
      updated_at: agora,
    }
    const devExistente = await tx.devices.findFirst({
      where: { tenant_id: tenantId, imei }, select: { id: true, status: true },
    })
    if (devExistente) {
      emEstoque = devExistente.status === 'estoque'
      if (emEstoque) c.rastreadores_em_estoque++
      // `status` sai do lote quando o aparelho esta em estoque: a plataforma
      // nao tem como saber se ele esta num carro ou numa gaveta, e sobrescrever
      // com 'instalado' apagaria o que uma PESSOA declarou. Todo o resto (IMEI,
      // modelo, ultima comunicacao) continua sendo atualizado normalmente — o
      // que a plataforma sabe de verdade nao esta em disputa.
      const { status: _status, ...semStatus } = dadosDevice
      void _status
      await tx.devices.update({
        where: { id: devExistente.id },
        data: {
          ...somenteOPreenchido(emEstoque ? semStatus : dadosDevice),
          com_chip: chipId ? 1 : 0,
        },
      })
      deviceId = devExistente.id
      c.rastreadores_atualizados++
    } else {
      const novo = await tx.devices.create({
        data: { tenant_id: tenantId, imei, ...dadosDevice, created_at: agora },
      })
      deviceId = novo.id
      c.rastreadores_criados++
    }
  }

  return { deviceId, emEstoque }
}

/**
 * Por que ESTE aparelho nao ganhou montagem — escrito no log, nao deduzido.
 *
 * Sao os dois casos legitimos de nao montar: aparelho sem grupo na plataforma
 * (nao pertence a ninguem, entra como estoque) e rastreador que uma PESSOA
 * marcou como `estoque` aqui — a decisao humana que a sincronizacao nao
 * desfaz. Sem a linha no log, as duas aparecem como "a montagem sumiu", que e
 * exatamente a confusao que o bloco abaixo existe para nao criar.
 */
function anotarPorQueNaoMontou(
  tenantId: bigint,
  vehicleId: bigint | null,
  deviceId: bigint | null,
  emEstoque: boolean
): void {
  if (deviceId === null) return
  if (vehicleId === null) {
    logger.info(
      { evento: 'rastreador_sem_dono', tenant_id: Number(tenantId), device_id: Number(deviceId) },
      'aparelho sem grupo na plataforma: entrou como rastreador de estoque, sem veiculo'
    )
    return
  }
  if (emEstoque) {
    logger.info(
      { evento: 'rastreador_em_estoque_preservado', tenant_id: Number(tenantId), device_id: Number(deviceId) },
      'rastreador esta em estoque no RASTOR: montagem nao recriada pela sincronizacao'
    )
  }
}

/** ETAPA 4 — o vinculo chip -> rastreador e a MONTAGEM no veiculo. */
async function gravarMontagem(
  tx: Prisma.TransactionClient,
  ctx: {
    tenantId: bigint
    m: ReturnType<typeof dadosDoDispositivo>
    c: Contagem
    agora: Date
    vehicleId: bigint | null
    deviceId: bigint | null
    chipId: bigint | null
    emEstoque: boolean
  }
): Promise<void> {
  const { tenantId, m, c, agora, vehicleId, deviceId, chipId, emEstoque } = ctx
  // O chip que a plataforma diz estar DENTRO deste aparelho.
  //
  // O vinculo existe como coluna em `chips` (uk_chips_device garante um chip
  // por rastreador) e ate aqui so era preenchido a mao, na tela de Chips. Mas
  // a plataforma ja sabe: o `icc` vem no proprio dispositivo. Deixar isso de
  // fora obrigava a refazer a mao 376 vezes o que a origem informa.
  //
  // O `updateMany` antes existe pelo UNIQUE: se OUTRO chip apontava para este
  // rastreador — troca de chip em campo, por exemplo —, ele solta primeiro,
  // senao a gravacao inteira falha por chave duplicada.
  if (chipId !== null && deviceId !== null) {
    await tx.chips.updateMany({
      where: { tenant_id: tenantId, device_id: deviceId, id: { not: chipId } },
      data: { device_id: null, updated_at: agora },
    })
    await tx.chips.update({
      where: { id: chipId },
      data: { device_id: deviceId, updated_at: agora },
    })
  }

  // A MONTAGEM: qual rastreador esta em qual veiculo.
  //
  // Ate aqui esta funcao gravava o veiculo, o rastreador e o chip, ligava
  // chip -> rastreador logo acima, e ia embora sem ligar rastreador ->
  // VEICULO. Como `devices` nao tem coluna de veiculo, `device_assignments` e
  // a UNICA fonte desse vinculo: sem a linha, ele nao existe em lugar nenhum.
  //
  // O estrago em producao: 403 veiculos e 403 rastreadores `instalado`, boa
  // parte comunicando agora, e UMA montagem — a unica feita a mao na tela. A
  // tela "Montar Veiculo" mostrava 1 de 403 e parecia nao estar carregando.
  //
  // Pior que a tela vazia: `available` oferece para montar todo veiculo sem
  // vinculo ativo, entao os 402 apareciam como disponiveis. Montar um deles de
  // novo poria o mesmo IMEI ou chip em duas montagens.
  //
  // Nao ha adivinhacao aqui: veiculo e rastreador saem do MESMO dispositivo da
  // plataforma, no mesmo `m`. A plataforma sempre soube o par; era o RASTOR
  // que nao anotava.
  //
  // ─── O RASTREADOR QUE ESTA NA PRATELEIRA ────────────────────────────
  //
  // `estoque` e uma afirmacao que so uma PESSOA consegue fazer: a plataforma
  // ve o aparelho, mas nao tem como saber se ele esta num carro ou numa
  // gaveta. Quando alguem desmonta o conjunto (`vehicle-assembly.destroy`), o
  // rastreador volta para `estoque` e a montagem vira `removido`.
  //
  // Sem esta guarda, a rodada seguinte da sincronizacao desfazia isso: o
  // bloco abaixo nao acha montagem ativa, cria uma nova, e o aparelho volta a
  // `instalado`. **O estoque voltava a zero sozinho, sem ninguem entender por
  // que** — e a decisao de quem operou era apagada em silencio.
  //
  // Medido em 31/08/2026: a empresa 2 tinha 4 rastreadores de reserva que a
  // sincronizacao havia arquivado como veiculos sem placa. Liberados a mao no
  // mesmo dia, eles voltariam para "instalado" na primeira rodada bem
  // sucedida.
  //
  // ─── Por que a decisao humana ganha aqui ────────────────────────────
  //
  // `device_assignments` e fato do RASTOR, e nao da plataforma — esta escrito
  // no CLAUDE.md, e e a mesma divisao de sempre: a plataforma e a fonte da
  // verdade do DISPOSITIVO, o RASTOR e a do NEGOCIO. A sincronizacao criar
  // montagem foi um CONSERTO de migracao (403 aparelhos e uma montagem so),
  // nao uma autoridade permanente: ela preenche lacuna, nao derruba escolha.
  //
  // O criterio e o status do rastreador, e nao a existencia de uma montagem
  // `removido`, porque as duas remocoes sao diferentes: a de uma PESSOA poe o
  // aparelho em `estoque`; a que a propria sincronizacao faz logo abaixo, ao
  // resolver conflito de troca em campo, NAO mexe no status. Usar a linha
  // `removido` como marca impediria o caso legitimo de um aparelho voltar
  // para um veiculo onde ja esteve.
  //
  // O preco, dito na cara: rastreador que esta de fato instalado mas que
  // alguem deixou marcado como `estoque` aqui nao sera remontado pela
  // sincronizacao. Errar para esse lado e melhor — o aparelho aparece como
  // disponivel e alguem repara, enquanto o erro contrario esconde equipamento
  // para sempre, que e o defeito que este bloco existe para nao repetir.
  // Sem veiculo nao ha o que montar. O TypeScript exigiu esta guarda ao
  // `vehicle_id` virar anulavel — e ela e a mesma decisao: aparelho de
  // prateleira nao tem montagem porque nao esta em carro nenhum.
  anotarPorQueNaoMontou(tenantId, vehicleId, deviceId, emEstoque)

  if (deviceId !== null && vehicleId !== null && !emEstoque) {
    // Troca em campo e o caso normal, e ela chega aqui como conflito: o mesmo
    // rastreador aparecendo noutro veiculo, ou este veiculo com outro
    // rastreador. Soltar antes mantem no maximo um vinculo ativo de cada lado
    // — mesma precaucao que o bloco de chip acima toma pelo UNIQUE.
    const soltos = await tx.device_assignments.updateMany({
      where: {
        tenant_id: tenantId,
        status: 'ativo',
        OR: [
          { device_id: deviceId, vehicle_id: { not: vehicleId } },
          { vehicle_id: vehicleId, device_id: { not: deviceId } },
        ],
      },
      data: { status: 'removido', data_remocao: agora, updated_at: agora },
    })
    c.montagens_atualizadas += soltos.count

    // Idempotente de proposito: a sincronizacao roda de novo todo dia, e sem
    // esta busca cada rodada empilharia uma montagem nova para o mesmo par.
    const jaMontado = await tx.device_assignments.findFirst({
      where: { tenant_id: tenantId, vehicle_id: vehicleId, device_id: deviceId, status: 'ativo' },
      select: { id: true },
    })

    if (jaMontado) {
      // Existe (montagem feita a mao, ou rodada anterior): so acerta o chip,
      // que pode ter sido trocado no aparelho.
      await tx.device_assignments.update({
        where: { id: jaMontado.id },
        data: { chip_id: chipId, updated_at: agora },
      })
      c.montagens_atualizadas++
    } else {
      await tx.device_assignments.create({
        data: {
          tenant_id: tenantId,
          vehicle_id: vehicleId,
          device_id: deviceId,
          chip_id: chipId,
          // A data que a plataforma informa. Sem ela fica nulo em vez de
          // "hoje": o rastreador foi instalado quando foi, e carimbar a data
          // da sincronizacao inventaria um fato que ninguem verificou.
          data_instalacao: m.rastreador?.data_instalacao ?? null,
          status: 'ativo',
          // `ativado_em` fica NULO DE PROPOSITO — e a regra, nao um esquecimento.
          //
          // `status='ativo'` aqui significa "montagem montada, nao removida", e
          // NAO "cobranca iniciada". Quem inicia cobranca e a ATIVACAO comercial
          // (`ativado_em`), que o worker de faturas exige (`ativado_em IS NOT
          // NULL`). Sincronizar traz o que a plataforma sabe; ATIVAR e decisao
          // de gestao — pela conclusao de OS ou pela tela Montar Veiculo
          // (`POST /vehicle-assembly/ativar`). Setar `ativado_em` aqui faria o
          // simples ato de sincronizar gerar cobranca automatica: foi o que
          // aconteceu com a empresa 65 (DRIVE) em 28/09/2026, ativada por SQL na
          // mao, prestes a faturar sem ninguem decidir. `estoque-nao-mente.test`
          // trava esta invariante.
          created_at: agora,
          updated_at: agora,
        },
      })
      c.montagens_criadas++
    }
  }
}

async function gravarDispositivo(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  bruto: Record<string, unknown>,
  c: Contagem,
  /**
   * Modelo cadastrado por chave (fabricante + nome normalizados). Sem ele o
   * rastreador guarda o modelo so como TEXTO e o cadastro de Modelos fica ao
   * lado, sem ninguem apontando para ele — a coluna "aparelhos" de cada modelo
   * mostrava zero com 402 rastreadores no parque.
   */
  modelosPorChave?: Map<string, bigint>
): Promise<ResultadoGravacao> {
  const m = dadosDoDispositivo(bruto)
  const agora = new Date()

  const { vehicleId, acao, semDono } = await gravarVeiculo(tx, tenantId, m, c, agora)
  const chipId = await gravarChip(tx, tenantId, m, c, agora)
  const { deviceId, emEstoque } = await gravarRastreador(
    tx, tenantId, m, c, agora, { chipId, semDono, modelosPorChave }
  )
  await gravarMontagem(tx, { tenantId, m, c, agora, vehicleId, deviceId, chipId, emEstoque })

  return {
    mapeado: m,
    vehicle_id: vehicleId === null ? null : Number(vehicleId),
    device_id: deviceId === null ? null : Number(deviceId),
    chip_id: chipId === null ? null : Number(chipId),
    acao,
  }
}

/**
 * Grava os clientes que vieram dos grupos da plataforma.
 *
 * A versao anterior gravava `nome` e o id externo, e mais nada: os 109
 * clientes de producao ficaram sem CPF/CNPJ, endereco, telefone e cobranca
 * enquanto a plataforma devolvia tudo isso preenchido. A leitura dos campos
 * vive em `sync.cliente.ts`, com as regras de texto livre da origem.
 *
 * Atualizacao nunca escreve nulo por cima (`somenteOPreenchido`), e e
 * importante ser exato sobre o que isso protege: o campo que a plataforma NAO
 * sabe fica como esta aqui — whatsapp, nome fantasia, vendedor, desconto. O
 * campo que ela sabe DIFERENTE e sobrescrito, porque nele a plataforma e a
 * fonte da verdade e sincronizar e justamente espelha-la (mesma regra do sync
 * de veiculos). Quem corrigir um telefone so no RASTOR vai ve-lo voltar na
 * proxima sincronizacao; a correcao precisa ser feita na origem.
 *
 * `status` fica de fora da lista de campos: quem inativa um cliente aqui esta
 * dizendo algo que a plataforma nao tem como contradizer.
 */
/**
 * Grava UM grupo da plataforma como cliente.
 *
 * Fora do laco porque a funcao de cima ja estava no teto de tamanho — e porque
 * a regra que interessa cabe inteira aqui: casar pelo id externo, e nao copiar
 * documento que ja e de outro cliente.
 */
async function gravarUmCliente(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  g: Record<string, unknown>
): Promise<{ acao: 'criado' | 'atualizado'; documentoEmConflito: boolean }> {
  const extId = Number(g.id ?? 0)
  const dados = dadosDoCliente(g)
  const agora = new Date()

  const existente = await tx.clients.findFirst({
    where: { tenant_id: tenantId, id_externo: extId },
    select: { id: true },
  })

  // Documento que ja pertence a OUTRO cliente daqui nao e copiado.
  //
  // Sem esta guarda, dois grupos da plataforma com o mesmo CNPJ fariam o banco
  // recusar a segunda escrita — e, como todo o laco roda numa transacao so, a
  // rodada INTEIRA seria perdida, e nao apenas aquela linha. O cliente entra
  // sem documento, visivel e corrigivel. Ver `conflito-de-identidade.ts`.
  let documentoEmConflito = false
  if (dados.cpf_cnpj && await documentoJaUsado(tx, tenantId, dados.cpf_cnpj, existente?.id ?? null)) {
    dados.cpf_cnpj = null
    documentoEmConflito = true
  }

  if (existente) {
    await tx.clients.update({
      where: { id: existente.id },
      data: { ...somenteOPreenchido({ ...dados }), updated_at: agora },
    })
    return { acao: 'atualizado', documentoEmConflito }
  }

  await tx.clients.create({
    data: {
      tenant_id: tenantId, ...dados, id_externo: extId, status: 'ativo',
      created_at: agora, updated_at: agora,
    },
  })
  return { acao: 'criado', documentoEmConflito }
}

export async function gravarClientes(
  grupos: Array<Record<string, unknown>>,
  tenantId: bigint
): Promise<{ criados: number; atualizados: number; documentos_em_conflito: number }> {
  let criados = 0
  let atualizados = 0
  /** Documentos que ja pertenciam a outro cliente daqui e por isso nao entraram. */
  let documentosEmConflito = 0

  await prisma.$transaction(async (tx) => {
    for (const g of grupos) {
      // Sequencial de proposito: e uma transacao so, e as escritas precisam
      // enxergar o que as anteriores gravaram — e o que faz a guarda de
      // documento pegar dois grupos repetidos da MESMA leva.
      const r = await gravarUmCliente(tx, tenantId, g)
      if (r.acao === 'criado') criados++
      else atualizados++
      if (r.documentoEmConflito) documentosEmConflito++
    }
    // Uma base real tem centenas de grupos e cada um faz duas consultas: com o
    // padrao de 5s a importacao morre no meio por tempo, e nao por dado.
  }, { timeout: 120_000, maxWait: 10_000 })

  return { criados, atualizados, documentos_em_conflito: documentosEmConflito }
}

/**
 * POST /sync/clients — traz so os clientes.
 *
 * A sincronizacao completa varre dispositivos e posicoes e leva minutos; quem
 * quer conferir o cadastro dos clientes depois de corrigi-lo na plataforma nao
 * precisa esperar por isso.
 */
syncRouter.post('/sync/clients', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tenant = await getTenantConfig(tenantId)
    if (tenant.modo_operacao !== 'api') {
      throw errors.unprocessable('Empresa configurada em modo manual.')
    }

    const traccar = await TrackingClientFactory.forTenant(tenantId)
    if (!traccar) {
      throw errors.unprocessable('Plataforma de rastreamento não configurada para este tenant.')
    }

    const resposta = await traccar.listarGrupos()
    if (!resposta.success || !Array.isArray(resposta.data)) {
      throw errors.unprocessable(`Falha ao consultar a plataforma: HTTP ${resposta.http_code ?? '?'}`)
    }

    const grupos = resposta.data as Array<Record<string, unknown>>
    const c = await gravarClientes(grupos, BigInt(tenantId))
    success(res, {
      total: grupos.length,
      criados: c.criados,
      atualizados: c.atualizados,
    }, `${grupos.length} cliente(s) lidos da plataforma: ${c.criados} novo(s), ${c.atualizados} atualizado(s).`)
  } catch (e) { next(e) }
})

/**
 * Grava a leva inteira de dispositivos numa transacao so.
 *
 * Existia apenas dentro do `/sync/execute`, e por isso reimportar os
 * rastreadores exigia rodar a sincronizacao completa — groups, devices E
 * posicoes, minutos de varredura — mesmo quando so os dispositivos tinham
 * mudado. Extraida, serve aos dois casos sem duplicar a regra.
 */
export async function gravarDispositivos(
  brutos: Array<Record<string, unknown>>,
  tenantId: bigint
): Promise<Contagem> {
  const c = contagemZerada()
  const modelosPorChave = await mapaDeModelos(Number(tenantId))
  await prisma.$transaction(async (tx) => {
    for (const d of brutos) await gravarDispositivo(tx, tenantId, d, c, modelosPorChave)
  }, {
    // O padrao do Prisma e 5s. Uma base real tem centenas de dispositivos e
    // cada um faz varias consultas: com o padrao, a importacao morre no meio
    // por tempo e nao por dado, e a mensagem ("Transaction already closed")
    // nao ajuda ninguem a entender.
    timeout: 120_000,
    maxWait: 10_000,
  })
  return c
}

/**
 * Grava as geocercas que vieram da plataforma.
 *
 * A cerca e reconhecida pelo `id_externo`; sem ele, cada sincronizacao criaria
 * copias novas das mesmas 21 cercas.
 *
 * Cerca cuja area nao da para ler NAO entra: melhor uma cerca a menos, contada
 * no resultado, do que um circulo de raio zero em algum lugar do mapa. Os
 * campos que sao decisao de quem opera — alerta de entrada, de saida,
 * velocidade maxima, status — nao sao tocados na atualizacao: a plataforma nao
 * sabe deles.
 */
export async function gravarGeocercas(
  brutas: Array<Record<string, unknown>>,
  tenantId: bigint
): Promise<{ criadas: number; atualizadas: number; ignoradas: number }> {
  let criadas = 0
  let atualizadas = 0
  let ignoradas = 0
  const agora = new Date()

  await prisma.$transaction(async (tx) => {
    for (const bruta of brutas) {
      const c = dadosDaCerca(bruta)
      if (!c) { ignoradas++; continue }

      const daPlataforma = {
        nome: c.nome,
        descricao: c.descricao,
        tipo: c.tipo,
        coordenadas: coordenadasEmJson(c),
        area_plataforma: c.area_plataforma,
        raio: c.raio,
        cor: c.cor,
      }

      const existente = await tx.geofences.findFirst({
        where: { tenant_id: tenantId, id_externo: c.id_externo },
        select: { id: true },
      })

      if (existente) {
        await tx.geofences.update({
          where: { id: existente.id },
          data: { ...daPlataforma, updated_at: agora },
        })
        atualizadas++
      } else {
        await tx.geofences.create({
          data: {
            tenant_id: tenantId, id_externo: c.id_externo, ...daPlataforma,
            status: 'ativo', created_at: agora, updated_at: agora,
          },
        })
        criadas++
      }
    }
  }, { timeout: 120_000, maxWait: 10_000 })

  return { criadas, atualizadas, ignoradas }
}

/**
 * Os modelos cadastrados, por chave de comparacao, para ligar cada rastreador
 * ao seu. Uma consulta so: o catalogo tem dezenas de linhas e a leva, centenas
 * de aparelhos.
 */
async function mapaDeModelos(tenantId: number): Promise<Map<string, bigint>> {
  const modelos = await prisma.device_models.findMany({
    where: { OR: [{ tenant_id: BigInt(tenantId) }, { tenant_id: null }] },
    select: { id: true, nome: true, modelo: true, fabricante: true },
  })
  const mapa = new Map<string, bigint>()
  for (const m of modelos) {
    // `nome` e o rotulo e `modelo` a variante; o catalogo do seed preencheu so
    // `modelo`, entao os dois viram chave.
    for (const candidato of [m.nome, m.modelo]) {
      if (!candidato) continue
      const chave = chaveDoModeloLocal(m.fabricante, candidato)
      if (!mapa.has(chave)) mapa.set(chave, m.id)
    }
  }
  return mapa
}

/** POST /sync/geofences — traz so as geocercas. */
syncRouter.post('/sync/geofences', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tenant = await getTenantConfig(tenantId)
    if (tenant.modo_operacao !== 'api') {
      throw errors.unprocessable('Empresa configurada em modo manual.')
    }
    const traccar = await TrackingClientFactory.forTenant(tenantId)
    if (!traccar) throw errors.unprocessable('Plataforma de rastreamento não configurada para este tenant.')

    const resposta = await traccar.listarGeocercas()
    if (!resposta.success || !Array.isArray(resposta.data)) {
      throw errors.unprocessable(`Falha ao consultar a plataforma: HTTP ${resposta.http_code ?? '?'}`)
    }
    const brutas = resposta.data as Array<Record<string, unknown>>
    const r = await gravarGeocercas(brutas, BigInt(tenantId))
    success(res, { total: brutas.length, ...r },
      `${brutas.length} geocerca(s) lidas: ${r.criadas} nova(s), ${r.atualizadas} atualizada(s)` +
      (r.ignoradas ? `, ${r.ignoradas} sem area legivel.` : '.'))
  } catch (e) { next(e) }
})

// GET /sync/status
syncRouter.get('/sync/status', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tenant = await getTenantConfig(tenantId)
    if (tenant.modo_operacao !== 'api') {
      success(res, {
        modo: 'manual',
        message: 'Esta empresa opera em modo manual. Sincronização desabilitada.',
        connected: false,
      })
      return
    }

    const traccar = await TrackingClientFactory.forTenant(tenantId)
    const [vehicles, clients, devices] = await prisma.$transaction([
      prisma.vehicles.count({ where: { tenant_id: BigInt(tenantId) } }),
      prisma.clients.count({ where: { tenant_id: BigInt(tenantId) } }),
      prisma.devices.count({ where: { tenant_id: BigInt(tenantId) } }),
    ])

    success(res, {
      modo: 'api',
      plataforma: tenant.api_plataforma,
      url: tenant.api_url,
      porta: tenant.api_porta,
      ultima_sync: tenant.ultima_sync,
      connected: traccar !== null,
      counts: { vehicles, clients, devices },
    })
  } catch (e) { next(e) }
})

// POST /sync/test
syncRouter.post('/sync/test', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tenant = await getTenantConfig(tenantId)
    if (tenant.modo_operacao !== 'api') {
      throw errors.unprocessable('Empresa configurada em modo manual.')
    }

    const traccar = await TrackingClientFactory.forTenant(tenantId)
    if (!traccar) {
      success(res, { connected: false, message: 'Falha ao montar cliente de rastreamento (config incompleta).' })
      return
    }

    const result = await traccar.listarDispositivos()
    const count = result.success && Array.isArray(result.data) ? (result.data as unknown[]).length : 0
    success(res, {
      connected: result.success,
      message: result.success
        ? `Conectado! ${count} dispositivos encontrados na plataforma.`
        : `Falha na conexao: HTTP ${result.http_code ?? '?'}`,
      devices_count: count,
    })
  } catch (e) { next(e) }
})

/**
 * POST /sync/device — atualiza UM rastreador, procurado pelo nome.
 *
 * A sincronizacao completa varre centenas de dispositivos e leva minutos; para
 * conferir um veiculo especifico depois de mexer nele na plataforma isso e caro
 * demais, e na pratica ninguem roda. Aqui se digita "SHI4E74" (ou o IMEI, ou o
 * ICCID) e so aquele registro e reimportado.
 *
 * Termo ambiguo nao escolhe sozinho: devolve os candidatos para quem pediu
 * decidir, porque gravar o veiculo errado por cima e pior do que nao gravar.
 */
syncRouter.post('/sync/device', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const body = (req.body ?? {}) as Record<string, unknown>
    const termo = String(body.nome ?? body.termo ?? body.placa ?? '').trim()
    if (!termo) {
      throw errors.unprocessable('Informe o nome, a placa ou o IMEI do rastreador.')
    }

    const tenant = await getTenantConfig(tenantId)
    if (tenant.modo_operacao !== 'api') {
      throw errors.unprocessable('Empresa configurada em modo manual.')
    }

    const traccar = await TrackingClientFactory.forTenant(tenantId)
    if (!traccar) {
      throw errors.unprocessable('Plataforma de rastreamento não configurada para este tenant.')
    }

    const resposta = await traccar.listarDispositivos()
    if (!resposta.success || !Array.isArray(resposta.data)) {
      throw errors.unprocessable(`Falha ao consultar a plataforma: HTTP ${resposta.http_code ?? '?'}`)
    }

    const lista = resposta.data as Array<Record<string, unknown>>
    const exatos = lista.filter((d) => combinaComTermo(d, termo) === 'exato')
    const achados = exatos.length ? exatos : lista.filter((d) => combinaComTermo(d, termo) === 'parcial')

    if (!achados.length) {
      throw errors.notFound(`Nenhum rastreador com "${termo}" na plataforma.`)
    }
    if (achados.length > 1) {
      success(res, {
        encontrados: achados.length,
        candidatos: achados.slice(0, 20).map((d) => ({
          nome: String(d.name ?? ''),
          unique_id: String(d.uniqueId ?? ''),
          imei: String(d.imeiequipamento ?? ''),
        })),
        message: `${achados.length} rastreadores combinam com "${termo}". Refine a busca.`,
      })
      return
    }

    const c = contagemZerada()
    const gravado = await prisma.$transaction(
      (tx) => gravarDispositivo(tx, BigInt(tenantId), achados[0]!, c),
      { timeout: 30_000, maxWait: 10_000 }
    )

    success(res, {
      message: `Rastreador ${gravado.mapeado.nome} ${gravado.acao === 'criado' ? 'importado' : 'atualizado'}.`,
      ...gravado,
    })
  } catch (e) { next(e) }
})

// POST /sync/execute
syncRouter.post('/sync/execute', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tid_bn = BigInt(tenantId)
    const tenant = await getTenantConfig(tenantId)
    if (tenant.modo_operacao !== 'api') {
      throw errors.unprocessable('Empresa configurada em modo manual.')
    }

    const traccar = await TrackingClientFactory.forTenant(tenantId)
    if (!traccar) {
      throw errors.unprocessable('Plataforma de rastreamento não configurada para este tenant.')
    }

    // Cadastros: a MESMA funcao que o job diario usa
    // (modules/sync/sync.cadastros.ts). Este clique existe para quem quer
    // trazer agora, e para quem mantem a rotina automatica desligada.
    const results: Record<string, unknown> = {}
    const c = await sincronizarCadastros(traccar, tenantId)

    results.groups = { total: c.clientes.total, created: c.clientes.criados, updated: c.clientes.atualizados, label: 'Clientes (Groups)' }
    results.geofences = { total: c.geocercas.total, created: c.geocercas.criadas, updated: c.geocercas.atualizadas, ignored: c.geocercas.ignoradas, label: 'Geocercas' }
    results.modelos = { total: c.modelos.total, created: c.modelos.criados, updated: c.modelos.atualizados, label: 'Modelos de rastreador' }
    results.devices = { total: c.veiculos.total, created: c.veiculos.criados, updated: c.veiculos.atualizados, label: 'Veiculos' }
    results.rastreadores = { criados: c.rastreadores.criados, atualizados: c.rastreadores.atualizados, label: 'Rastreadores' }
    results.chips = { criados: c.chips.criados, atualizados: c.chips.atualizados, label: 'Chips (SIM cards)' }
    // `created`/`updated` (e nao `criadas`/`atualizadas`) porque e o que a tela
    // le para mostrar o numero; com a chave em portugues o painel exibiria a
    // linha sem contagem nenhuma, que e como `rastreadores` aparece hoje.
    results.montagens = {
      created: c.montagens.criadas,
      updated: c.montagens.atualizadas,
      label: 'Montagens (rastreador no veiculo)',
    }
    // Aparece so quando houve conflito: linha zerada em toda rodada normal
    // viraria ruido e faria ninguem ler quando importasse.
    if (c.chips_linha_em_conflito > 0) {
      results.chips_linha_em_conflito = {
        total: c.chips_linha_em_conflito,
        label: 'Chips cujo numero ja pertencia a outro chip (numero nao copiado)',
      }
    }
    if (c.veiculos_placa_em_conflito > 0) {
      results.veiculos_placa_em_conflito = {
        total: c.veiculos_placa_em_conflito,
        label: 'Veiculos cuja placa ja pertencia a outro veiculo (placa nao copiada)',
      }
    }
    if (c.falhas.length > 0) results.falhas = c.falhas

    // 3. positions -> last_positions
    //
    // Mesma gravacao que o job automatico usa (workers/sync-posicoes.ts).
    // Este clique continua existindo para quem quer ver o mapa atualizar
    // agora, sem esperar o proximo tick.
    const posRes = await traccar.getPositions()
    let posicoesVieram = false
    if (posRes.success && Array.isArray(posRes.data)) {
      try {
        const r = await gravarPosicoes(posRes.data as Array<Record<string, unknown>>, tid_bn)
        results.positions = {
          total: r.recebidas, synced: r.gravadas, sem_veiculo: r.sem_veiculo, label: 'Posicoes',
        }
        posicoesVieram = true
      } catch (err) {
        results.positions = { status: 'error', message: err instanceof Error ? err.message : String(err) }
      }
    } else {
      // Nao veio lista de posicoes. Antes isto nao aparecia em lugar nenhum:
      // a resposta simplesmente nao trazia a linha, o que se le como "nao
      // havia posicao nova" — e nao como "a plataforma recusou".
      results.positions = { status: 'error', message: motivoDaFalha(posRes), label: 'Posicoes' }
    }

    // ─── O carimbo e a mensagem so valem se algo ACONTECEU ──────────────
    //
    // Ate 30/08/2026 as duas linhas abaixo eram incondicionais: com a
    // plataforma recusando a credencial (HTTP 401), esta rota respondia
    // "Sincronizacao concluida." com `synced_at` de agora e carimbava
    // `ultima_sync`. Quem clicou viu sucesso, nada tinha vindo, e a
    // verificacao CRITICA do vigia — que mede esse carimbo — ficava verde
    // por mais 26 horas.
    //
    // E o clique e pior que o job nisso: o job so engana o vigia, o clique
    // engana uma PESSOA que estava justamente investigando.
    const algoVeio = c.etapas_ok > 0 || posicoesVieram

    if (algoVeio) {
      await prisma.tenants.update({
        where: { id: tid_bn },
        data: { ultima_sync: new Date(), updated_at: new Date() },
      })
    }

    success(res, {
      message: algoVeio
        ? 'Sincronização concluída.'
        : 'A plataforma não respondeu nada. Nenhum dado foi trazido — veja `falhas` para o motivo.',
      ok: algoVeio,
      results,
      // `null` quando nada veio: uma data aqui seria lida como "sincronizou
      // agora", que e exatamente o oposto do que aconteceu.
      synced_at: algoVeio ? new Date().toISOString().replace('T', ' ').slice(0, 19) : null,
    })
  } catch (e) { next(e) }
})

/**
 * POST /sync/platform-user — cria na plataforma o usuario que o CLIENTE usa.
 *
 * Ate 28/08/2026 `createUser` existia no cliente Traccar e **nenhuma linha o
 * chamava**. Na pratica, quando uma empresa entrava, alguem criava o usuario a
 * mao na plataforma e nada ligava os dois lados.
 *
 * A senha vem de quem esta na tela e o RASTOR nao a guarda: ela atravessa para
 * a plataforma e sai da memoria. Nao ha coluna, log nem fila que a retenha —
 * e por isso esta escrita, ao contrario das outras, NAO entra na fila de
 * repique (ver `usuario-da-plataforma.ts`).
 */
syncRouter.post('/sync/platform-user', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const pedido = lerPedido((req.body ?? {}) as Record<string, unknown>)
    if ('erro' in pedido) throw errors.unprocessable(pedido.erro)

    const tenant = await getTenantConfig(tenantId)
    if (tenant.modo_operacao !== 'api') {
      throw errors.unprocessable(
        'Esta empresa esta em modo manual: ela não tem plataforma de rastreamento onde criar o usuário.'
      )
    }

    // Cliente de OUTRA empresa nao entra. Sem isto, o id vindo do corpo
    // vincularia veiculos alheios ao usuario — o defeito que `core/vinculos.ts`
    // documenta em sete modulos.
    if (pedido.client_id) {
      const dono = await prisma.clients.findFirst({
        where: { id: BigInt(pedido.client_id), tenant_id: BigInt(tenantId) },
        select: { id: true },
      })
      if (!dono) throw errors.unprocessable('Cliente não encontrado nesta empresa.')
    }

    const traccar = await TraccarClientFactory.forTenant(tenantId)
    if (!traccar) throw errors.unprocessable('Integração com a plataforma incompleta — confira a tela de Empresas.')

    const r = await criarUsuarioNaPlataforma(traccar, tenantId, pedido)
    if (!r.ok) throw errors.unprocessable(r.detalhe ?? 'Não foi possível criar o usuário na plataforma.')

    success(res, {
      usuario_id: r.usuario_id, vinculados: r.vinculados, sem_vinculo: r.sem_vinculo,
    }, descreverResultado(r, Boolean(pedido.client_id)))
  } catch (e) { next(e) }
})
