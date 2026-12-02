/**
 * Agendador em processo — o relogio que faltava.
 *
 * ─── Por que dentro da API, e nao no crontab do host ──────────────────
 * O crontab do host viveria fora do repositorio, fora do build e fora do
 * `git archive` que publica o sistema: ninguem lendo o codigo saberia que ele
 * existe, e um servidor novo nasceria sem ele — que e exatamente como estas
 * tarefas ficaram tres meses sem rodar. Dentro do processo, o agendador sobe
 * junto com a API, e desligar e uma variavel de ambiente, nao um `crontab -e`.
 *
 * O que se abre mao: se um dia a API rodar em mais de uma replica, cada uma
 * teria seu relogio. Hoje e um container so. Quando deixar de ser, a resposta
 * e uma trava no banco — e nao voltar para o crontab.
 *
 * ─── A janela dos jobs diarios ────────────────────────────────────────
 * O tick e de um minuto e cada job diario tem um horario alvo. Ele dispara na
 * primeira passagem em que o relogio local ja passou do alvo, contanto que
 * ainda esteja dentro da JANELA_DIARIA_MINUTOS e o dia ainda nao tenha
 * rodado.
 *
 * A janela existe por causa do reinicio. Sem ela, subir o container as 09:05
 * perderia a regua daquele dia inteiro; com ela, o job ainda pega. E ela e
 * FECHADA — em vez de "rodou hoje?" pura — para que um deploy as 15h nao
 * dispare de uma vez a cobranca da manha, o que seria a pior surpresa
 * possivel: mensagem em massa para cliente real, sem ninguem esperando.
 *
 * ─── Fuso ─────────────────────────────────────────────────────────────
 * O horario alvo e lido no fuso do PROCESSO. Em producao o container roda com
 * `TZ=America/Sao_Paulo` (e com `tzdata` instalado — ja faltou uma vez, e o
 * sistema passou a trabalhar em UTC sem avisar). Sem isso, "09:00" seria 06:00
 * da manha no Brasil.
 */

import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'
import { prisma } from '../config/database.js'
import { processarFilaDeTodosOsTenants, somarResultados } from './fila-whatsapp.js'
import { gerarFaturasDeTodosOsTenants } from './faturas-recorrentes.js'
import { sincronizarPosicoesDeTodosOsTenants, somarPosicoes } from './sync-posicoes.js'
import { sincronizarCadastrosDeTodosOsTenants, somarCadastros } from './sync-cadastros.js'
import { lerEventosDeTodosOsTenants, somarEventos } from './sync-eventos.js'
import { drenarFilaDeTodosOsTenants, somarFilaDePlataforma } from './fila-plataforma.js'
import { conferirCobrancasDeTodosOsTenants, somarConferencia } from './conferir-cobrancas.js'
import { aplicarRetencaoDeTodosOsTenants, somarRetencao, podarHistoricoDeRodadas } from './retencao-de-dados.js'
import { vigiar } from './vigia.js'
import { importarIpca } from '../modules/reajuste/ipca-do-ibge.js'
import { emitirCobrancasDeTodosOsTenants, somarEmissoes } from './emissao-das-recorrentes.js'
import { registrarExecucao, carregarUltimasRodadas, limparRodadasAntigas } from './registro-de-execucoes.js'
import { runWorker } from '../modules/dunning/dunning.worker.js'
import { blockClientDevices } from '../modules/dunning/dunning.bloqueio.js'

/**
 * O tick e o passo mais fino do agendador: nenhum job pode rodar mais amiude
 * do que ele. Por isso 10s e nao um minuto — `WORKER_FILA_WHATSAPP_SEGUNDOS`
 * aceita a partir de 10, e com tick de um minuto qualquer valor abaixo disso
 * viraria silenciosamente 60s. Para os jobs diarios, olhar o relogio seis
 * vezes por minuto nao custa nada: `diaAtendido` impede a repeticao.
 */
const TICK_MS = 10_000
const JANELA_DIARIA_MINUTOS = 55

export interface EstadoDoJob {
  nome: string
  ligado: boolean
  /** "a cada 30s" ou "diariamente as 09:00". */
  agendamento: string
  rodando: boolean
  execucoes: number
  ultima_execucao: string | null
  ultimo_resultado: unknown
  ultimo_erro: string | null
}

interface Job {
  nome: string
  ligado: boolean
  agendamento: string
  executar: () => Promise<unknown>
  /** Segundos entre execucoes, para jobs de intervalo. */
  cadaSegundos?: number
  /** Horario alvo "HH:MM", para jobs diarios. */
  horario?: string
  // estado
  rodando: boolean
  execucoes: number
  ultimaExecucao: Date | null
  ultimoResultado: unknown
  ultimoErro: string | null
  /** Para jobs de intervalo: quando rodou pela ultima vez. */
  proximoEm: number
  /** Para jobs diarios: dia civil ja atendido, formato YYYY-MM-DD. */
  diaAtendido: string | null
}

let jobs: Job[] = []
let timer: NodeJS.Timeout | null = null
/** Subida em andamento. Quem chamar junto recebe ESTA. */
let subida: Promise<void> | null = null
/** Sobe a cada iniciar/parar; invalida subidas que ficaram para tras. */
let geracao = 0

function diaLocal(d: Date): string {
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mes}-${dia}`
}

/** Minutos desde a meia-noite local. `HH:MM` invalido vira -1 e nunca dispara. */
function minutosDoHorario(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!m) return -1
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return -1
  return h * 60 + min
}

/**
 * Decide se um job diario deve rodar agora.
 * Fora da janela, ou com o dia ja atendido, nao roda — ver a nota no topo.
 */
function jobDiarioVenceu(job: Job, agora: Date): boolean {
  if (!job.horario) return false
  const alvo = minutosDoHorario(job.horario)
  if (alvo < 0) return false
  const hoje = diaLocal(agora)
  if (job.diaAtendido === hoje) return false
  const minutosAgora = agora.getHours() * 60 + agora.getMinutes()
  return minutosAgora >= alvo && minutosAgora < alvo + JANELA_DIARIA_MINUTOS
}

/**
 * Roda um job, protegendo contra sobreposicao.
 *
 * A trava importa: uma fila de mil mensagens com pausa entre envios leva mais
 * do que o tick de um minuto. Sem `rodando`, o tick seguinte comecaria uma
 * segunda rodada sobre a mesma fila — e ainda que a reserva do lote impeca o
 * envio duplicado, seriam duas rodadas disputando banco e provedor a toa.
 */
async function rodar(job: Job, agora: Date): Promise<void> {
  if (job.rodando) {
    logger.warn({ job: job.nome }, 'agendador: rodada anterior ainda em andamento, pulando')
    return
  }
  job.rodando = true
  const comecou = Date.now()
  const iniciadoEm = new Date()

  let resultado: unknown = null
  let erro: string | null = null
  try {
    resultado = await job.executar()
    logger.info({ job: job.nome, ms: Date.now() - comecou, resultado }, 'agendador: job concluido')
  } catch (e) {
    erro = e instanceof Error ? e.message : String(e)
    logger.error({ err: e, job: job.nome }, 'agendador: job falhou')
  }

  anotarDesfecho(job, resultado, erro, agora)

  // Fora do banco, a rodada some no proximo restart — foi o que fez a tela de
  // Sincronizacao afirmar "nunca rodou" sobre um job que tinha rodado.
  // Depois de `anotarDesfecho` e sem `await`: o registro e consequencia do
  // trabalho, nunca o contrario, e `registrarExecucao` ja engole os proprios
  // erros.
  void registrarExecucao({
    nome: job.nome,
    diaAtendido: job.horario ? diaLocal(agora) : null,
    iniciadoEm,
    concluidoEm: new Date(),
    ok: erro === null,
    resultado,
    erro,
  })
}

/**
 * Fecha a rodada no estado do job. Sincrona de proposito: enquanto ela roda
 * ninguem mais mexe no job, e e o unico ponto que baixa `rodando`.
 */
function anotarDesfecho(job: Job, resultado: unknown, erro: string | null, agora: Date): void {
  job.ultimoResultado = erro ? null : resultado
  job.ultimoErro = erro
  job.rodando = false
  job.execucoes++
  job.ultimaExecucao = new Date()
  // O dia e marcado DEPOIS de terminar, mesmo em falha. Repetir uma cobranca
  // por causa de um erro seria pior do que pular um dia — quem precisa saber
  // ve o erro em GET /automations/workers.
  if (job.horario) job.diaAtendido = diaLocal(agora)
  if (job.cadaSegundos) job.proximoEm = Date.now() + job.cadaSegundos * 1000
}

function tick(): void {
  const agora = new Date()
  for (const job of jobs) {
    if (!job.ligado || job.rodando) continue
    const vence = job.cadaSegundos ? Date.now() >= job.proximoEm : jobDiarioVenceu(job, agora)
    if (vence) void rodar(job, agora)
  }
}

const ESTADO_INICIAL = {
  rodando: false,
  execucoes: 0,
  ultimaExecucao: null,
  ultimoResultado: null,
  ultimoErro: null,
  proximoEm: 0,
  diaAtendido: null,
} as const

/** Job que repete em intervalo fixo. */
function aCada(
  nome: string,
  ligado: boolean,
  segundos: number,
  executar: () => Promise<unknown>
): Job {
  return { ...ESTADO_INICIAL, nome, ligado, cadaSegundos: segundos, agendamento: `a cada ${segundos}s`, executar }
}

/** Job que roda uma vez por dia, no horario local. */
function diariamenteAs(
  nome: string,
  ligado: boolean,
  horario: string,
  executar: () => Promise<unknown>
): Job {
  return { ...ESTADO_INICIAL, nome, ligado, horario, agendamento: `diariamente as ${horario}`, executar }
}

/**
 * Os jobs, e por que cada um nasce como nasce.
 *
 * LIGADOS sao os que apenas LEEM ou ENTREGAM o que ja foi decidido:
 *  - `fila-whatsapp` so envia o que a regua, o NPS e a agenda enfileiraram, e
 *    nao faz nada para empresa sem integracao ativa.
 *  - `sync-posicoes` so faz GET na plataforma. E o unico cuja ausencia faz o
 *    sistema MOSTRAR informacao errada em vez de apenas deixar de agir: mapa
 *    parado tem exatamente a cara de mapa atual.
 *  - `sync-eventos` idem: so faz GET e grava em tabela nossa. Tela de eventos
 *    vazia tambem tem a cara de "nao houve evento".
 *  - `fila-plataforma` so TERMINA o que a regua ou a tela ja decidiram e a
 *    plataforma recusou por estar fora. Nao decide nada por conta propria.
 *  - `vigia` so CONTA linha: nao altera nada e nao chama ninguem de fora.
 *  - `ipca` so LE uma API publica e alimenta uma tabela de referencia. A
 *    ausencia dele tambem nao e neutra: serie vazia faz o reajuste recusar
 *    TODA placa, sem erro nenhum.
 *
 * DESLIGADOS sao os que AGEM, e cuja primeira execucao alcanca todo o passivo
 * de uma vez, sem desfazer:
 *  - `sync-cadastros` sobrescreve cadastro com o que a plataforma informa.
 *  - `regua-cobranca` cobra, bloqueia rastreador e cancela cliente.
 *  - `faturas-recorrentes` cria fatura em nome da empresa.
 */
function montarJobs(): Job[] {
  return [
    aCada('fila-whatsapp', env.WORKER_FILA_WHATSAPP, env.WORKER_FILA_WHATSAPP_SEGUNDOS,
      async () => somarResultados(await processarFilaDeTodosOsTenants())),

    aCada('sync-posicoes', env.WORKER_SYNC_POSICOES, env.WORKER_SYNC_POSICOES_SEGUNDOS,
      async () => somarPosicoes(await sincronizarPosicoesDeTodosOsTenants())),

    // So LE a plataforma e grava em `tracking_events`, que estava em ZERO ate
    // 27/08/2026 — com tela lendo dela desde a v6.8.6. Nasce ligado pelo mesmo
    // motivo do job de posicoes: a ausencia dele nao e neutra, porque uma tela
    // de eventos vazia tem a cara de "nao houve evento".
    aCada('sync-eventos', env.WORKER_SYNC_EVENTOS, env.WORKER_SYNC_EVENTOS_SEGUNDOS,
      async () => somarEventos(await lerEventosDeTodosOsTenants())),

    // ENTREGA o que ja foi decidido: a escrita na plataforma que falhou porque
    // ela estava fora. Nao decide bloquear nem excluir nada — so termina o que
    // a regua ou a tela ja mandaram. Sobe inerte enquanto
    // `TRACKING_SOMENTE_LEITURA` estiver ligada, porque a recusa da trava nao
    // enfileira nada.
    aCada('fila-plataforma', env.WORKER_FILA_PLATAFORMA, env.WORKER_FILA_PLATAFORMA_SEGUNDOS,
      async () => somarFilaDePlataforma(await drenarFilaDeTodosOsTenants())),

    // So LE, e por isso nasce ligado. Sem ele o sistema volta a depender de
    // alguem reparar por acaso — que foi como os oito defeitos de 20/08
    // apareceram.
    aCada('vigia', env.WORKER_VIGIA, env.WORKER_VIGIA_SEGUNDOS, vigiar),

    diariamenteAs('sync-cadastros', env.WORKER_SYNC_CADASTROS, env.WORKER_SYNC_CADASTROS_HORARIO,
      async () => somarCadastros(await sincronizarCadastrosDeTodosOsTenants())),

    diariamenteAs('regua-cobranca', env.WORKER_REGUA_COBRANCA, env.WORKER_REGUA_HORARIO,
      rodarReguaDeCobranca),

    /**
     * O ALCANCE da emissao: cobranca para fatura que ja existe e nao tem.
     *
     * ─── Por que existe, alem do que ja sai com a fatura nova ─────────
     *
     * A emissao dentro de `faturas-recorrentes` (abaixo) cobre a fatura que
     * NASCE — e continua ali de proposito, pelo motivo escrito la. O que ela
     * nao cobre e o passivo: fatura que ja existe sem cobranca so voltaria a
     * ter uma se o job de faturamento rodasse, e rodar o faturamento GERA
     * fatura nova.
     *
     * Medido em 30/08/2026: 92 faturas pendentes e 16 com cobranca. Para
     * alcancar as outras 76 era preciso ligar a geracao — que, rodando antes
     * do dia 1o, criaria faturas vencendo no dia 10 do mes CORRENTE, ou seja
     * ja vencidas, e o Asaas recusa boleto no passado. Um estado do qual nao
     * se sai.
     *
     * Governado por `FATURAS_EMITEM_COBRANCA`, o mesmo interruptor: ele
     * significa "esta instalacao pode emitir", e nao "emitir junto com
     * faturar". Emitir custa por documento, e por isso nasce desligado.
     */
    diariamenteAs('emitir-cobrancas', env.FATURAS_EMITEM_COBRANCA, env.WORKER_EMISSAO_HORARIO,
      async () => somarEmissoes(await emitirCobrancasDeTodosOsTenants())),

    diariamenteAs('faturas-recorrentes', env.WORKER_FATURAS_RECORRENTES, env.WORKER_FATURAS_HORARIO,
      async () => {
        const rs = await gerarFaturasDeTodosOsTenants()
        const geradas = rs.reduce((a, r) => a + r.geradas, 0)

        // A cobranca sai LOGO DEPOIS de faturar, e no mesmo job de proposito:
        // fatura sem cobranca e uma fatura que o cliente nao consegue pagar, e
        // foi assim que 96 nasceram em 28/08. Job separado abriria uma janela
        // — de horas ou de dias, se o segundo falhasse — em que a regua ja
        // estaria mandando 'pague por aqui' com um link que nao paga.
        //
        // Governada por `FATURAS_EMITEM_COBRANCA`, que nasce DESLIGADA porque
        // emitir custa por documento.
        const e = somarEmissoes(await emitirCobrancasDeTodosOsTenants())
        return { empresas: rs.length, geradas, cobrancas_emitidas: e.emitidas, cobrancas_falhas: e.falhas }
      }),

    // So LE o gateway e corrige status. Nasce ligado, e ANTES da regua
    // (07:00 contra 09:00) de proposito: conferir depois de cobrar significa
    // descobrir que o cliente ja tinha pago DEPOIS de mandar a cobranca.
    // So LE uma API publica (IBGE) e grava numa tabela de REFERENCIA. Nasce
    // ligado pelo motivo de `sync-posicoes`: a falta dele nao e neutra -
    // serie vazia faz TODA placa cair em "impedidas" e o reajuste some sem
    // erro nenhum. Nao muda o que ninguem paga: quem aplica e uma pessoa,
    // placa a placa.
    diariamenteAs('ipca', env.WORKER_IPCA, env.WORKER_IPCA_HORARIO,
      async () => {
        const r = await importarIpca()
        // Falha de rede nao derruba a rodada (o importador nao lanca), mas
        // tambem nao pode passar por sucesso: sem o throw, o registro de
        // execucoes marcaria verde um dia em que o IBGE esteve fora.
        if (!r.ok) throw new Error(r.erro ?? 'falha ao ler o IPCA')
        return { novos: r.novos, atualizados: r.atualizados, ignorados: r.ignorados }
      }),

    diariamenteAs('conferir-cobrancas', env.WORKER_CONFERIR_COBRANCAS, env.WORKER_CONFERIR_COBRANCAS_HORARIO,
      async () => somarConferencia(await conferirCobrancasDeTodosOsTenants())),

    // Descarta dado pessoal vencido. Nasce ligado e INERTE: todos os prazos
    // de retencao comecam em zero no cadastro da empresa, e zero significa
    // "nao apaga". Roda as 03:00, ANTES do backup das 03:15, para o backup
    // do dia ja sair sem o que foi descartado.
    diariamenteAs('retencao-de-dados', env.WORKER_RETENCAO, env.WORKER_RETENCAO_HORARIO,
      async () => {
        const porEmpresa = somarRetencao(await aplicarRetencaoDeTodosOsTenants())
        // A poda de `job_runs` vai junto e NAO e por empresa: a tabela e
        // global (nao tem tenant_id). Chamada uma vez por rodada, e nao
        // dentro do laco das empresas, senao apagaria a mesma coisa N vezes
        // e so a primeira relataria numero diferente de zero.
        //
        // Ela nao existia ate 08/09/2026 e a tabela crescia para sempre —
        // 3.200 linhas por dia, medido em producao. Passou a importar quando
        // `job_runs` deixou de ser so memoria do agendador e virou a fonte da
        // tela de duracao dos workers: sem teto, a tela ficaria mais lenta na
        // mesma medida em que o historico ficasse mais util.
        return { ...porEmpresa, rodadas_de_worker_podadas: await podarHistoricoDeRodadas() }
      }),
  ]
}

/**
 * Regua de cobranca de todas as empresas que tem regra ativa.
 *
 * So entram empresas com `dunning_rules` ativa: sem regra o worker nao teria o
 * que fazer, e consultar faturas de quem nunca configurou a regua e varredura
 * pura. `dry_run` false — o job existe para agir; quem quer ensaiar usa o
 * botao da tela.
 */
async function rodarReguaDeCobranca(): Promise<{ empresas: number; avaliadas: number; passos: number; sem_como_pagar: number }> {
  const comRegra = await prisma.dunning_rules.findMany({
    where: { ativo: 1 },
    select: { tenant_id: true },
    distinct: ['tenant_id'],
  })

  let avaliadas = 0
  let passos = 0
  // Faturas que tinham passo hoje e nao foram cobradas por nao terem como ser
  // pagas. Sobe ate aqui porque o registro da rodada e o unico lugar onde
  // "poucos passos" e "muitos clientes de fora" podem ser distinguidos depois.
  let semComoPagar = 0
  for (const r of comRegra) {
    try {
      const res = await runWorker(r.tenant_id, false, blockClientDevices)
      avaliadas += res.total_invoices_avaliadas
      passos += res.total_passos_executados
      semComoPagar += res.sem_como_pagar
    } catch (e) {
      logger.error({ err: e, tenant_id: Number(r.tenant_id) }, 'regua de cobranca: empresa falhou')
    }
  }
  return { empresas: comRegra.length, avaliadas, passos, sem_como_pagar: semComoPagar }
}

/**
 * Sobe o agendador. Chamado por `server.ts`, nunca por `app.ts` — os testes
 * montam o app e nao devem ganhar um timer disparando em segundo plano.
 */
export function iniciarAgendador(): Promise<void> {
  // Voo unico, o mesmo desenho de `vigiar()`.
  //
  // A funcao virou assincrona para ler o historico antes do primeiro tick, e
  // isso abriu duas corridas. Sem a trava, duas chamadas passariam por
  // `if (timer)` — que ainda e null —, as duas esperariam o historico e as
  // duas criariam um `setInterval`: a segunda sobrescreve a referencia da
  // primeira, que segue disparando para sempre sem ninguem para para-la, e
  // todo job passa a rodar em dobro.
  //
  // Devolver a promessa em andamento, em vez de retornar cedo, importa: quem
  // chamou junto quer o agendador NO AR, e um `return` imediato faria parecer
  // que ja estava. Apontado pelo eslint (`require-atomic-updates`) — a mesma
  // regra que hoje ja tinha achado uma corrida de verdade no vigia.
  if (timer) return Promise.resolve()
  if (subida) return subida

  const minhaGeracao = ++geracao
  const emVoo = montarEAgendar(minhaGeracao).finally(() => {
    subida = null
  })
  subida = emVoo
  return emVoo
}

async function montarEAgendar(minhaGeracao: number): Promise<void> {
  jobs = montarJobs()

  const ligados = jobs.filter((j) => j.ligado)
  if (ligados.length === 0) {
    logger.warn('agendador: nenhum job ligado — nada sera executado automaticamente')
  }
  for (const j of jobs) {
    logger.info({ job: j.nome, ligado: j.ligado, agendamento: j.agendamento }, 'agendador: job registrado')
  }

  // A hidratacao vem ANTES do primeiro tick, e por isso esta funcao virou
  // async. Se o timer comecasse junto, um restart dentro da janela diaria
  // (04:00-04:55) poderia disparar o job diario no intervalo entre o boot e a
  // leitura do historico — que e exatamente o caso que a persistencia veio
  // impedir. Dez segundos de tick e tempo de sobra para perder a corrida.
  await hidratarDoHistorico()

  // Alguem parou o agendador, ou mandou iniciar de novo, enquanto liamos o
  // historico. Nos dois casos esta subida perdeu a validade.
  if (timer || geracao !== minhaGeracao) return

  timer = setInterval(tick, TICK_MS)
  // Nao segura o processo vivo por si so: no shutdown o `server.close` manda.
  timer.unref()
}

/**
 * Devolve aos jobs o que eles ja sabiam antes do restart.
 *
 * `ultimaExecucao` e so para a tela nao mentir. `diaAtendido` e o que impede
 * a repeticao do job diario — sem ele, um restart as 04:30 refaz a rodada das
 * 04:00, e na `regua-cobranca` isso e a mesma cobranca saindo duas vezes.
 *
 * `execucoes` NAO e restaurado de proposito: ele conta rodadas desta subida
 * do processo, e e assim que se le "o worker esta vivo e trabalhando".
 */
async function hidratarDoHistorico(): Promise<void> {
  const rodadas = await carregarUltimasRodadas(jobs.map((j) => j.nome))
  if (rodadas.size === 0) return

  const hoje = diaLocal(new Date())
  for (const job of jobs) {
    const ultima = rodadas.get(job.nome)
    if (!ultima) continue
    job.ultimaExecucao = ultima.concluidoEm
    // So vale para HOJE: marca de ontem nao pode bloquear a rodada de hoje.
    if (job.horario && ultima.diaAtendido === hoje) job.diaAtendido = hoje
  }

  logger.info(
    { jobs: [...rodadas.keys()] },
    'agendador: historico de rodadas recuperado do banco'
  )
  // Poda aqui e nao num job proprio: e uma vez por boot, custa uma consulta e
  // dispensa mais uma entrada na lista de jobs.
  void limparRodadasAntigas()
}

export function pararAgendador(): void {
  // Invalida qualquer subida em voo: sem isto, uma inicializacao que ainda
  // esta lendo o historico criaria o timer DEPOIS deste parar.
  geracao++
  if (timer) clearInterval(timer)
  timer = null
}

/** Estado dos jobs para `GET /automations/workers`. */
export function estadoDosJobs(): EstadoDoJob[] {
  return jobs.map((j) => ({
    nome: j.nome,
    ligado: j.ligado,
    agendamento: j.agendamento,
    rodando: j.rodando,
    execucoes: j.execucoes,
    ultima_execucao: j.ultimaExecucao ? j.ultimaExecucao.toISOString() : null,
    ultimo_resultado: j.ultimoResultado,
    ultimo_erro: j.ultimoErro,
  }))
}

/** Exportado so para o teste: decide se um job diario vence agora. */
export const _paraTeste = { jobDiarioVenceu, minutosDoHorario, diaLocal, JANELA_DIARIA_MINUTOS }
