/**
 * Sincronizacao dos CADASTROS vindos da plataforma de rastreamento:
 * clientes (groups), geocercas, catalogo de modelos e os aparelhos
 * (veiculo + rastreador + chip).
 *
 * ─── Por que esta separado das posicoes ───────────────────────────────
 * Posicao muda o tempo todo e tem job proprio de 120s
 * (`workers/sync-posicoes.ts`). Cadastro muda quando alguem digita: varrer
 * tudo a cada poucos minutos custaria caro para, na maioria das vezes, nao
 * achar nada. Sao ritmos diferentes, entao sao rotinas diferentes.
 *
 * ─── Por que saiu da rota ─────────────────────────────────────────────
 * Estava inteiro dentro de `POST /sync/execute`, e por isso so existia com
 * alguem clicando. Regra de negocio precisa ser chamavel por um worker — e o
 * job diario e exatamente esse chamador.
 *
 * ─── O QUE ESTA FUNCAO SOBRESCREVE (leia antes de agenda-la) ──────────
 * Todas as gravacoes passam por `somenteOPreenchido`, que descarta o que a
 * plataforma NAO informou: campo que ela deixou vazio preserva o valor local.
 * Mas o que ela informa **vence**. Quer dizer: se alguem corrigiu a mao o
 * telefone de um cliente aqui, e la o telefone antigo continua preenchido, a
 * proxima sincronizacao devolve o antigo.
 *
 * Enquanto isso acontecia so no clique, era escolha consciente de quem
 * clicava. Num job diario vira perda silenciosa e recorrente. Por isso a
 * rotina automatica nasce DESLIGADA (`WORKER_SYNC_CADASTROS=false`): ligar
 * significa declarar que a plataforma e a fonte da verdade desses campos, e
 * que ninguem edita cadastro pelo RASTOR. Para quem opera assim, ligar e
 * certo e resolve cadastro desatualizado por esquecimento.
 */

import { logger } from '../../utils/logger.js'
import { motivoDaFalha, type HttpClientResult } from '../../services/http-client.js'
import type { PlatformaDeRastreamento } from '../../services/tracking/tracking-platform.js'
import { gravarClientes, gravarDispositivos, gravarGeocercas } from './sync.routes.js'
import { sincronizarModelos } from '../device-models/device-models.service.js'

export interface ResultadoDosCadastros {
  clientes: { total: number; criados: number; atualizados: number }
  geocercas: { total: number; criadas: number; atualizadas: number; ignoradas: number }
  modelos: { total: number; criados: number; atualizados: number }
  veiculos: { total: number; criados: number; atualizados: number }
  rastreadores: { criados: number; atualizados: number }
  chips: { criados: number; atualizados: number }
  /**
   * Qual rastreador ficou em qual veiculo. Sai no resultado porque uma rodada
   * pode criar centenas destas — a primeira depois da correcao recupera todo o
   * parque de uma vez — e operacao desse tamanho nao pode acontecer calada.
   */
  montagens: { criadas: number; atualizadas: number }
  /** Chips cujo numero ja pertencia a outro chip e por isso nao foi copiado. */
  chips_linha_em_conflito: number
  /** Placas que ja pertenciam a outro veiculo daqui e por isso nao entraram. */
  veiculos_placa_em_conflito: number
  /**
   * Rastreadores que estao em ESTOQUE aqui e por isso nao foram remontados.
   *
   * Numero pequeno e importante: e a diferenca entre "a sincronizacao ignorou
   * este aparelho" e "a sincronizacao respeitou uma decisao de quem opera".
   */
  rastreadores_em_estoque: number
  /** Aparelhos sem grupo na plataforma: viraram rastreador, e nao veiculo. */
  rastreadores_sem_dono: number
  /** Documentos que ja pertenciam a outro cliente daqui e por isso nao entraram. */
  documentos_em_conflito: number
  /** Etapas que falharam, com o motivo. Uma etapa nao derruba as outras. */
  falhas: Array<{ etapa: string; motivo: string }>
  /**
   * Quantas etapas chegaram ao fim.
   *
   * Existe para separar "a plataforma nao tem nada" de "a plataforma nao
   * respondeu": as duas produzem zero em todos os contadores, e sem este
   * numero quem le o resultado nao consegue distinguir uma da outra. E o
   * `sync-cadastros` usa exatamente isto para decidir se atualiza
   * `ultima_sync` — ver o comentario la.
   */
  etapas_ok: number
}

function vazio(): ResultadoDosCadastros {
  return {
    clientes: { total: 0, criados: 0, atualizados: 0 },
    geocercas: { total: 0, criadas: 0, atualizadas: 0, ignoradas: 0 },
    modelos: { total: 0, criados: 0, atualizados: 0 },
    veiculos: { total: 0, criados: 0, atualizados: 0 },
    rastreadores: { criados: 0, atualizados: 0 },
    chips: { criados: 0, atualizados: 0 },
    montagens: { criadas: 0, atualizadas: 0 },
    chips_linha_em_conflito: 0,
    veiculos_placa_em_conflito: 0,
    rastreadores_em_estoque: 0,
    rastreadores_sem_dono: 0,
    documentos_em_conflito: 0,
    falhas: [],
    etapas_ok: 0,
  }
}

/**
 * Roda uma etapa sem deixar que ela derrube a sincronizacao inteira.
 *
 * Uma etapa que falha e ocorrencia normal: a plataforma pode nao expor
 * geocercas, ou devolver erro so naquele recurso. Abortar tudo por causa de
 * uma faria a sincronizacao de 400 aparelhos depender de um endpoint que nem
 * todo cliente usa.
 */
async function etapa<T>(
  nome: string,
  resultado: ResultadoDosCadastros,
  fn: () => Promise<T>
): Promise<T | null> {
  try {
    const r = await fn()
    resultado.etapas_ok += 1
    return r
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    resultado.falhas.push({ etapa: nome, motivo })
    logger.warn({ etapa: nome, motivo }, 'sincronizacao de cadastros: etapa falhou')
    return null
  }
}

/**
 * Registra a etapa que nem chegou a rodar, porque a lista nao veio.
 *
 * ─── O defeito que isto existe para impedir ───────────────────────────
 *
 * Ate 30/08/2026 `listar` devolvia `null` em QUALQUER falha e quem chamava
 * escrevia `if (lista) { await etapa(...) }`. Uma resposta HTTP 401 pulava o
 * bloco inteiro sem registrar nada: o resultado saia com zero em todos os
 * contadores, `falhas: []` e `etapas_com_falha: 0`.
 *
 * Isso e indistinguivel de "a plataforma nao tem nada cadastrado" — e foi
 * exatamente assim que a APOLLOSAT passou 42 horas com o mapa congelado em
 * 28/08 16:32 enquanto TODA verificacao do vigia dizia OK. Pior: como
 * `sync-cadastros` atualizava `ultima_sync` mesmo assim, a verificacao
 * CRITICA `sincronizacao_atrasada` ficava verde por construcao.
 *
 * Uma etapa que nao rodou e uma etapa que FALHOU. O motivo vem de
 * `motivoDaFalha`, que le o corpo da resposta em vez de imprimir so o codigo
 * — quem for investigar precisa saber se foi credencial, permissao ou rede.
 */
function naoVeio(nome: string, resultado: ResultadoDosCadastros, motivo: string): void {
  resultado.falhas.push({ etapa: nome, motivo })
  logger.warn({ etapa: nome, motivo }, 'sincronizacao de cadastros: a lista nao veio')
}

/**
 * O que a plataforma devolveu, ou o MOTIVO de nao ter devolvido.
 *
 * Nao e `| null` de proposito: `null` obrigava quem chama a inventar um
 * motivo, e na pratica fazia o chamador simplesmente pular a etapa em
 * silencio. Com o motivo dentro do retorno, esquecer de trata-lo passa a ser
 * visivel — ver `naoVeio`.
 */
type Listagem =
  | { veio: true; itens: Array<Record<string, unknown>> }
  | { veio: false; motivo: string }

async function listar(
  // `HttpClientResult`, e nao um tipo estrutural inventado aqui: e o que o
  // `TraccarService` realmente devolve, e usar o tipo de verdade dispensa o
  // `as never` que a primeira versao precisou para chamar `motivoDaFalha`.
  // Um `as never` num ponto assim e o mesmo pedido para o compilador parar de
  // olhar que escondeu o defeito da v6.8.34 por um dia inteiro.
  chamada: () => Promise<HttpClientResult>
): Promise<Listagem> {
  const r = await chamada()
  if (!r.success) {
    const codigo = r.http_code ? `HTTP ${r.http_code}` : 'sem resposta'
    const detalhe = motivoDaFalha(r)
    return { veio: false, motivo: detalhe && detalhe !== codigo ? `${codigo}: ${detalhe}` : codigo }
  }
  // Respondeu 2xx com algo que nao e lista. Nao e "vazio": e formato
  // inesperado, e trata-lo como vazio apagaria os cadastros daqui na
  // comparacao seguinte.
  if (!Array.isArray(r.data)) {
    return { veio: false, motivo: 'a plataforma respondeu, mas o corpo nao e uma lista' }
  }
  return { veio: true, itens: r.data as Array<Record<string, unknown>> }
}

/**
 * Traz os cadastros de UMA empresa.
 *
 * A ordem importa: o catalogo de modelos vem ANTES dos aparelhos, para que
 * cada rastreador ja encontre o seu modelo cadastrado e possa apontar para
 * ele. Trocar a ordem faz os aparelhos nascerem sem modelo e so ganharem
 * vinculo na sincronizacao seguinte.
 */
export async function sincronizarCadastros(
  traccar: PlatformaDeRastreamento,
  tenantId: number
): Promise<ResultadoDosCadastros> {
  const tid = BigInt(tenantId)
  const resultado = vazio()

  const grupos = await listar(() => traccar.listarGrupos())
  if (grupos.veio) {
    const itens = grupos.itens
    await etapa('clientes', resultado, async () => {
      const c = await gravarClientes(itens, tid)
      resultado.clientes = { total: itens.length, criados: c.criados, atualizados: c.atualizados }
      resultado.documentos_em_conflito = c.documentos_em_conflito
    })
  } else naoVeio('clientes', resultado, grupos.motivo)

  const cercas = await listar(() => traccar.listarGeocercas())
  if (cercas.veio) {
    const itens = cercas.itens
    await etapa('geocercas', resultado, async () => {
      const g = await gravarGeocercas(itens, tid)
      resultado.geocercas = {
        total: itens.length, criadas: g.criadas, atualizadas: g.atualizadas, ignoradas: g.ignoradas,
      }
    })
  } else naoVeio('geocercas', resultado, cercas.motivo)

  await sincronizarAparelhos(traccar, tenantId, tid, resultado)

  return resultado
}

/**
 * Modelos e aparelhos, que saem da MESMA lista.
 *
 * Separado por dois motivos: a lista alimenta duas etapas, e a ordem entre
 * elas importa (ver o cabecalho de `sincronizarCadastros`).
 */
async function sincronizarAparelhos(
  traccar: PlatformaDeRastreamento,
  tenantId: number,
  tid: bigint,
  resultado: ResultadoDosCadastros
): Promise<void> {
  const aparelhos = await listar(() => traccar.listarDispositivos())
  if (!aparelhos.veio) {
    // As DUAS etapas dependem desta lista. Registrar so uma faria o resultado
    // parecer meio bem-sucedido quando nenhuma das duas chegou a rodar.
    naoVeio('modelos', resultado, aparelhos.motivo)
    naoVeio('aparelhos', resultado, aparelhos.motivo)
    return
  }

  const itens = aparelhos.itens
  await etapa('modelos', resultado, async () => {
    const m = await sincronizarModelos(itens, tenantId)
    resultado.modelos = {
      total: m.modelos_na_plataforma, criados: m.criados, atualizados: m.atualizados,
    }
  })

  await etapa('aparelhos', resultado, async () => {
    const d = await gravarDispositivos(itens, tid)
    resultado.veiculos = {
      total: itens.length, criados: d.veiculos_criados, atualizados: d.veiculos_atualizados,
    }
    resultado.rastreadores = {
      criados: d.rastreadores_criados, atualizados: d.rastreadores_atualizados,
    }
    resultado.chips = { criados: d.chips_criados, atualizados: d.chips_atualizados }
    resultado.montagens = { criadas: d.montagens_criadas, atualizadas: d.montagens_atualizadas }
    resultado.chips_linha_em_conflito = d.chips_linha_em_conflito
    resultado.veiculos_placa_em_conflito = d.veiculos_placa_em_conflito
    resultado.rastreadores_em_estoque = d.rastreadores_em_estoque
    resultado.rastreadores_sem_dono = d.rastreadores_sem_dono
  })
}
