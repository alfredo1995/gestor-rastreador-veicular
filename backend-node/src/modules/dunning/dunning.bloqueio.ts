/**
 * Suspensao do RASTREAMENTO, para a acao `bloquear` da regua de cobranca.
 *
 * ─── O que este "bloqueio" e, e o que ele nao e ───────────────────────
 *
 * Poe `disabled: true` no dispositivo da plataforma. O efeito e que o cliente
 * inadimplente PARA DE SER RASTREADO — deixa de ver o veiculo no mapa. E a
 * suspensao do servico que ele paga.
 *
 * O VEICULO CONTINUA ANDANDO. Nada aqui corta motor. Quem corta e
 * `POST /tracking/command` com `engineStop`, que e outro caminho, manual, e o
 * unico dos tres "bloqueios" do sistema com consequencia fisica. O terceiro,
 * `POST /automations/marcar-inadimplentes`, so muda um rotulo no CRM.
 *
 * Os tres ja se chamaram a mesma coisa na tela. Ver o cabecalho de
 * `automations.routes.ts`.
 *
 * Mora fora de `dunning.worker.ts` de proposito: o worker recebe o bloqueador
 * como parametro (`BloqueadorDeDispositivos`) para nao depender da plataforma
 * de rastreamento — e o que o torna testavel sem rede. Aqui fica a
 * implementacao de verdade, que fala com o Traccar/TrackMax.
 *
 * Mora fora de `dunning.routes.ts` porque agora tem dois chamadores: a rota
 * `POST /dunning/run`, que o admin dispara na tela, e o job diario do
 * agendador. Duplicar seria manter dois bloqueios que divergem no primeiro
 * ajuste.
 *
 * A trava `TRACKING_SOMENTE_LEITURA` vale aqui como em todo o resto: com ela
 * ligada o cliente Traccar recusa o PUT e o retorno vira falha — de proposito,
 * porque em base de cliente real nao se escreve sem alguem decidir.
 */

import { prisma } from '../../config/database.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import { enfileirarSeRepetivel, OPERACOES } from '../sync/fila-de-repique.js'
import type { HttpClientResult } from '../../services/http-client.js'
import { registrarAto } from '../../observabilidade/atos.js'

/**
 * Suspende ou reativa o rastreamento dos veiculos do cliente.
 *
 * `suspender: false` existe porque a regua OFERECIA o passo "Desbloquear" na
 * tela e o worker o ignorava — caia em `NADA_A_FAZER`, sem erro e sem registro.
 * Quem configurasse a regua para reativar o cliente depois do pagamento veria
 * o passo "executado" no log e o cliente continuaria sem enxergar o proprio
 * veiculo. Suspender sem reativar e pior do que nao suspender.
 */
export async function blockClientDevices(
  tenantId: bigint,
  clientId: bigint | null,
  log: (msg: string) => void,
  suspender = true
): Promise<string> {
  if (!clientId) return suspender ? 'simulado_bloquear' : 'simulado_desbloquear'
  // Pega vehicles do cliente que tem id_traccar
  const vehicles = await prisma.vehicles.findMany({
    where: { tenant_id: tenantId, client_id: clientId, id_traccar: { not: null } },
    select: { id: true, placa: true, id_traccar: true },
  })
  if (vehicles.length === 0) {
    log('cliente sem veiculo com id_traccar')
    return suspender ? 'simulado_bloquear' : 'simulado_desbloquear'
  }
  const svc = await TraccarClientFactory.forTenant(Number(tenantId))
  if (!svc) {
    log('Traccar nao configurado')
    return 'sem_integracao_traccar'
  }
  const contagem = { ok: 0, fail: 0, travado: 0 }
  for (const v of vehicles) {
    if (!v.id_traccar) continue
    await umDispositivo({ svc, tenantId, v, suspender, log, contagem })
  }
  const status = statusFinal({ ...contagem, suspender })

  /**
   * ─── O ato mais grave que este sistema pratica ──────────────────────
   * Suspender rastreamento tira do cliente o servico que ele paga para ver.
   * `dunning_executions` ja guarda o passo da REGUA que disparou isto; o
   * livro-razao guarda o FATO, que tambem acontece pela tela e pela
   * reativacao vinda de pagamento — caminhos que nao passam pela regua e nao
   * deixariam linha nenhuma.
   *
   * `ok` e sobre a PLATAFORMA, e nao sobre a intencao: com
   * `TRACKING_SOMENTE_LEITURA` ligada o RASTOR decide bloquear e nada
   * acontece do outro lado. Gravar isso como sucesso repetiria, no
   * livro-razao, exatamente a mentira que `bloqueio_travado_pela_metade`
   * existe para denunciar.
   */
  await registrarAto({
    tenantId,
    ato: suspender ? 'rastreamento_bloqueado' : 'rastreamento_reativado',
    entidade: 'clients',
    registroId: clientId,
    clienteId: clientId,
    ok: contagem.ok > 0,
    resumo: `${contagem.ok} de ${vehicles.length} aparelho(s) — ${status}`,
    porConta: 'regua-de-cobranca',
  })

  return status
}

/** ok, falha da plataforma e recusa nossa — ver `statusFinal`. */
interface Contagem { ok: number; fail: number; travado: number }

/**
 * Uma tentativa, num aparelho.
 *
 * Fora da funcao principal porque ela ja estava no teto de tamanho, e porque
 * o que interessa aqui e a diferenca entre os tres desfechos.
 *
 * ─── O adiamento, que e novo ──────────────────────────────────────────
 * Antes, uma falha da plataforma morria numa linha de log: o `disabled` nunca
 * era aplicado e nada tentava de novo. Na madrugada de 27/08/2026 a plataforma
 * recusou conexao 211 vezes em 9h — uma regua rodando ali teria registrado
 * `rastreador_falha` para a base inteira e deixado todo mundo rastreado, com a
 * empresa acreditando que suspendeu quem nao paga.
 *
 * Agora a intencao vai para `fila_de_sincronizacao` e um worker insiste com
 * backoff. **O status devolvido nao muda por causa disso**: continua sendo
 * falha, porque a suspensao de fato nao aconteceu. Trocar "falhou" por "vai
 * tentar depois" em `dunning_executions` faria quem le o historico acreditar
 * que o bloqueio saiu.
 */
async function umDispositivo(p: {
  svc: { safeUpdateDeviceAttrs: (id: string, attrs: Record<string, unknown>) => Promise<HttpClientResult> }
  tenantId: bigint
  v: { placa: string | null; id_traccar: number | bigint | null }
  suspender: boolean
  log: (msg: string) => void
  contagem: Contagem
}): Promise<void> {
  const { svc, tenantId, v, suspender, log, contagem } = p
  const alvo = String(v.id_traccar)
  try {
    const r = await svc.safeUpdateDeviceAttrs(alvo, { disabled: suspender })
    if (r.success) {
      contagem.ok++
      log(`device ${alvo} placa ${v.placa ?? '-'} disabled=${suspender}`)
      return
    }
    // A trava e recusa NOSSA, e por isso nao vai para a fila: ela nao melhora
    // com o tempo, e represar bloqueios faria o dia de desliga-la virar uma
    // avalanche sobre clientes reais. Ver o cabecalho de `fila-de-repique.ts`.
    if (String(r.error ?? '').includes('TRACKING_SOMENTE_LEITURA')) {
      contagem.travado++
      log(`device ${alvo} nao escrito: trava de somente leitura ligada`)
      return
    }
    contagem.fail++
    await enfileirarSeRepetivel(r, {
      tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo,
      carga: { disabled: suspender }, origem: 'regua-de-cobranca',
    })
    log(`device ${alvo} falha: ${r.error ?? r.http_code}`)
  } catch (e: unknown) {
    contagem.fail++
    const err = e as { message?: string }
    // Excecao aqui e sempre rede ou processo: `safeUpdateDeviceAttrs` devolve
    // falha como dado e nao lanca por erro HTTP. Repetivel, entao.
    await enfileirarSeRepetivel(
      { success: false, http_code: 0, data: '', error: err.message ?? 'excecao' },
      { tenantId, operacao: OPERACOES.DEVICE_ATRIBUTOS, alvo,
        carga: { disabled: suspender }, origem: 'regua-de-cobranca' }
    )
    log(`device ${alvo} excecao: ${err.message ?? '-'}`)
  }
}

/**
 * Traduz a contagem no status que vai para `dunning_executions` e para a tela.
 *
 * Fora da funcao principal porque ela ja estava no teto de tamanho — e porque
 * a regra e o que interessa aqui: `travado` NAO conta como falha. Somado a
 * ela, virava "Suspensao falhou" e mandava procurar defeito numa integracao
 * que esta boa; a trava e recusa nossa, deliberada.
 */
function statusFinal(
  { ok, fail, travado, suspender }: { ok: number; fail: number; travado: number; suspender: boolean }
): string {
  if (ok > 0 && fail === 0 && travado === 0) {
    return suspender ? 'rastreador_bloqueado' : 'rastreamento_reativado'
  }
  if (ok > 0) return suspender ? 'rastreador_parcial' : 'reativacao_parcial'
  if (travado > 0 && fail === 0) return 'plataforma_somente_leitura'
  return suspender ? 'rastreador_falha' : 'reativacao_falha'
}

