/**
 * Worker dos eventos — a leitura que nao se conserta sozinha.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 * `tracking_events` estava em ZERO linhas em 27/08/2026, com tela que a le
 * desde a v6.8.6 e nenhuma linha de codigo que a escrevesse. Um alarme de
 * corte de energia (`powerCut`) — que e o evento que costuma anteceder um
 * furto — acontecia na plataforma e o RASTOR nunca ficava sabendo.
 *
 * ─── Por que ele nasce LIGADO ─────────────────────────────────────────
 * Ele so LE a plataforma e grava numa tabela nossa. Nao escreve nada na base
 * do cliente, nao age sobre ninguem, e a trava de somente leitura nem o
 * alcanca — como `sync-posicoes`, que nasce ligado pelo mesmo motivo.
 *
 * E, como aquele, a ausencia dele nao e neutra: uma tela de eventos vazia tem
 * exatamente a cara de "nao houve evento".
 *
 * ─── Por que 15 minutos, e nao 2 ──────────────────────────────────────
 * Nada no sistema AGE sobre evento hoje: nao ha alerta, nao ha regra, nao ha
 * notificacao. Sao para consulta e para prova depois do fato. Ler de dois em
 * dois minutos gastaria seis requisicoes por rodada (a frota nao cabe numa URL
 * so — ver `sync.evento.ts`) contra uma plataforma que ja se mostrou saturada:
 * na madrugada de 27/08 ela recusou conexao 211 vezes em 9h.
 *
 * A quinze minutos sao ~576 requisicoes por dia, na mesma ordem de grandeza do
 * job de posicoes. E o atraso nao custa nada, porque a marca d'agua garante
 * que nada se perde no intervalo — so chega mais tarde.
 *
 * ─── Por que nao ha repique na fila para isto ─────────────────────────
 * Uma rodada que falha nao avanca a marca d'agua, entao a rodada seguinte
 * refaz a MESMA janela sozinha. Uma linha em `fila_de_sincronizacao` nao
 * anteciparia nada e criaria uma segunda coisa capaz de disparar a mesma
 * leitura. Ver o comentario de `OPERACOES` em `modules/sync/fila-de-repique.ts`.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { TraccarClientFactory } from '../services/tracking/traccar-client-factory.js'
import { sincronizarEventosDoTenant, type ResultadoDosEventos } from '../modules/sync/sync.evento.js'

/**
 * Le os eventos de UMA empresa.
 *
 * Nao lanca: plataforma fora do ar e ocorrencia normal num job que roda o dia
 * inteiro, e derrubar a rodada por causa de uma empresa deixaria as outras sem
 * ler.
 */
export async function lerEventosDoTenant(tenantId: number): Promise<ResultadoDosEventos> {
  const base: ResultadoDosEventos = {
    tenant_id: tenantId, recebidos: 0, gravados: 0, descartados: 0, descartados_por_tipo: {},
    sem_veiculo: 0, repetidos: 0, ate: null, alcancou_o_presente: true,
  }
  try {
    const svc = await TraccarClientFactory.forTenant(tenantId)
    if (!svc) return base
    return await sincronizarEventosDoTenant(tenantId, svc)
  } catch (e) {
    return { ...base, erro: e instanceof Error ? e.message : String(e) }
  }
}

/** Percorre as empresas em modo `api`. Quem esta em modo manual nao tem o que ler. */
export async function lerEventosDeTodosOsTenants(): Promise<ResultadoDosEventos[]> {
  const empresas = await prisma.tenants.findMany({
    where: { modo_operacao: 'api', status: 'ativo' },
    select: { id: true },
  })

  const resultados: ResultadoDosEventos[] = []
  for (const e of empresas) {
    // Sequencial, pelo mesmo motivo dos outros jobs de sincronizacao: cada
    // empresa fala com uma plataforma externa.
    const r = await lerEventosDoTenant(Number(e.id))
    if (r.erro) logger.warn({ tenant_id: r.tenant_id, erro: r.erro }, 'eventos: empresa falhou')
    resultados.push(r)
  }
  return resultados
}

/**
 * Soma para o log e para a tela de status dos workers.
 *
 * `descartados_por_tipo` e somado e sai junto DE PROPOSITO. E o que faz um
 * tipo novo que a plataforma comece a emitir aparecer, em vez de ser cortado
 * em silencio pela lista de permissao — corte calado se le como "cobrimos
 * tudo". Mesma razao pela qual `atrasados` sai: empresa que nao alcancou o
 * presente esta se recuperando de uma interrupcao, e isso precisa ser visivel.
 */
export function somarEventos(rs: ResultadoDosEventos[]) {
  const porTipo: Record<string, number> = {}
  for (const r of rs) {
    for (const [tipo, n] of Object.entries(r.descartados_por_tipo)) {
      porTipo[tipo] = (porTipo[tipo] ?? 0) + n
    }
  }
  return {
    empresas: rs.length,
    gravados: rs.reduce((a, r) => a + r.gravados, 0),
    repetidos: rs.reduce((a, r) => a + r.repetidos, 0),
    sem_veiculo: rs.reduce((a, r) => a + r.sem_veiculo, 0),
    descartados_por_tipo: porTipo,
    atrasados: rs.filter((r) => !r.alcancou_o_presente).map((r) => r.tenant_id),
    falharam: rs.filter((r) => r.erro).map((r) => r.tenant_id),
  }
}
