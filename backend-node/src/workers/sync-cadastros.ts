/**
 * Worker dos cadastros — clientes, geocercas, modelos e aparelhos.
 *
 * ─── Por que diario, e nao a cada minuto ──────────────────────────────
 * Cadastro muda quando alguem digita. Varrer a plataforma inteira de poucos em
 * poucos minutos gastaria requisicao para, quase sempre, nao achar nada. As
 * posicoes, que mudam sozinhas, tem job proprio de 120s.
 *
 * ─── Por que nasce DESLIGADO ──────────────────────────────────────────
 * Diferente do job de posicoes, este ESCREVE no cadastro. A gravacao preserva
 * o que a plataforma nao informou, mas o que ela informa vence — entao um
 * telefone corrigido a mao aqui volta ao valor antigo se la ele continuar
 * preenchido. No clique isso e escolha de quem clicou; num job diario vira
 * perda silenciosa e recorrente.
 *
 * Ligar (`WORKER_SYNC_CADASTROS=true`) e declarar: "a plataforma e a fonte da
 * verdade destes campos, ninguem edita cadastro pelo RASTOR". Para quem opera
 * assim, e o certo — resolve cadastro desatualizado por esquecimento.
 * Detalhes do que e sobrescrito em `modules/sync/sync.cadastros.ts`.
 *
 * ─── O repique, e por que so a partir DAQUI ───────────────────────────
 * Uma empresa que falha na rodada diaria vai para `fila_de_sincronizacao` e e
 * retentada em minutos, em vez de esperar as proximas 24h — um timeout de dez
 * segundos custava um dia inteiro de cadastro parado.
 *
 * O enfileiramento fica na varredura de TODAS as empresas, e nao em
 * `sincronizarCadastrosDoTenant`, que e compartilhada com a rota
 * `POST /sync/execute`. A diferenca importa: ligar este worker e uma
 * declaracao da empresa ("a plataforma manda nestes campos, ninguem edita
 * cadastro pelo RASTOR"). Um clique de admin na tela nao e essa declaracao —
 * e um ato pontual, e transformar a falha dele numa rotina de fundo faria o
 * sistema sobrescrever cadastro sem ninguem ter autorizado.
 *
 * Pelo mesmo motivo, o drenador confere a variavel de novo antes de executar:
 * o repique nao pode reintroduzir pelas costas o que alguem acabou de
 * desligar. Ver `workers/fila-plataforma.ts`.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { TraccarClientFactory } from '../services/tracking/traccar-client-factory.js'
import { sincronizarCadastros, type ResultadoDosCadastros } from '../modules/sync/sync.cadastros.js'
import { enfileirar, OPERACOES } from '../modules/sync/fila-de-repique.js'

export interface ResultadoDaEmpresa {
  tenant_id: number
  /** Ausente quando a empresa nao tem cliente de rastreamento montavel. */
  cadastros?: ResultadoDosCadastros
  sem_integracao: boolean
  erro?: string
}

/**
 * Sincroniza os cadastros de UMA empresa.
 *
 * Nao lanca: num job que roda todo dia, plataforma fora do ar e ocorrencia
 * normal, e derrubar a rodada por causa de uma empresa deixaria as outras sem
 * atualizar.
 */
export async function sincronizarCadastrosDoTenant(tenantId: number): Promise<ResultadoDaEmpresa> {
  try {
    const traccar = await TraccarClientFactory.forTenant(tenantId)
    if (!traccar) return { tenant_id: tenantId, sem_integracao: true }

    const cadastros = await sincronizarCadastros(traccar, tenantId)

    // `ultima_sync` e o que a tela de Sincronizacao mostra, e e TAMBEM o que a
    // verificacao critica `sincronizacao_atrasada` do vigia mede.
    //
    // ─── Por que a condicao ───────────────────────────────────────────
    //
    // Ate 30/08/2026 esta gravacao era incondicional. Com a credencial da
    // plataforma recusada (HTTP 401), NENHUMA etapa rodava e mesmo assim o
    // marcador avancava: o vigia via "sincronizou ha 3h" e dizia OK enquanto
    // a APOLLOSAT estava ha 42 horas sem uma posicao nova. A verificacao
    // critica ficava verde por construcao — ela media o carimbo, e o carimbo
    // era posto por quem nao tinha sincronizado nada.
    //
    // Marcar so quando ALGUMA etapa chegou ao fim faz o carimbo voltar a
    // significar o que o nome dele promete. Rodada parcial continua marcando:
    // a plataforma pode legitimamente nao expor geocercas, e exigir as quatro
    // etapas faria o alarme tocar para quem esta bem.
    if (cadastros.etapas_ok > 0) {
      await prisma.tenants.update({
        where: { id: BigInt(tenantId) },
        data: { ultima_sync: new Date(), updated_at: new Date() },
      })
    }

    return { tenant_id: tenantId, cadastros, sem_integracao: false }
  } catch (e) {
    return {
      tenant_id: tenantId,
      sem_integracao: false,
      erro: e instanceof Error ? e.message : String(e),
    }
  }
}

/** Percorre as empresas em modo `api`. Quem esta em modo manual nao tem o que buscar. */
export async function sincronizarCadastrosDeTodosOsTenants(): Promise<ResultadoDaEmpresa[]> {
  const empresas = await prisma.tenants.findMany({
    where: { modo_operacao: 'api', status: 'ativo' },
    select: { id: true },
  })

  const resultados: ResultadoDaEmpresa[] = []
  for (const e of empresas) {
    // Sequencial: cada empresa conversa com uma plataforma externa, e disparar
    // todas juntas so aumenta a chance de esbarrar no limite do outro lado.
    const r = await sincronizarCadastrosDoTenant(Number(e.id))
    if (r.erro) {
      logger.warn({ tenant_id: r.tenant_id, erro: r.erro }, 'cadastros: empresa falhou')
      await enfileirar({ tenantId: r.tenant_id, operacao: OPERACOES.CADASTROS, origem: 'worker:sync-cadastros' })
    }
    resultados.push(r)
  }
  return resultados
}

/** Soma para o log e para a tela de status dos workers. */
export function somarCadastros(rs: ResultadoDaEmpresa[]) {
  const soma = (fn: (c: ResultadoDosCadastros) => number) =>
    rs.reduce((a, r) => a + (r.cadastros ? fn(r.cadastros) : 0), 0)

  return {
    empresas: rs.length,
    clientes: soma((c) => c.clientes.criados + c.clientes.atualizados),
    geocercas: soma((c) => c.geocercas.criadas + c.geocercas.atualizadas),
    modelos: soma((c) => c.modelos.criados + c.modelos.atualizados),
    veiculos: soma((c) => c.veiculos.criados + c.veiculos.atualizados),
    rastreadores: soma((c) => c.rastreadores.criados + c.rastreadores.atualizados),
    etapas_com_falha: soma((c) => c.falhas.length),
    falharam: rs.filter((r) => r.erro).map((r) => r.tenant_id),
  }
}
