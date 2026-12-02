/**
 * Geracao das faturas recorrentes.
 *
 * Estava dentro de `POST /automations/generate-invoices` e so acontecia se
 * alguem clicasse. Como e a mesma regra que o job diario precisa, virou funcao:
 * a rota continua existindo para o disparo manual e chama isto.
 *
 * ─── Por que rodar todo dia, e nao no dia 1 ───────────────────────────
 * A regra nao e "gerar no dia 1": e "todo cliente com placa ativada deve ter
 * uma fatura nesta competencia". A consulta exclui quem ja tem fatura da
 * competencia corrente, entao rodar de novo no dia seguinte nao duplica — so
 * alcanca quem entrou depois, ou quem ficou de fora porque o servico estava
 * parado no dia 1. Um job mensal que falha uma vez perde o mes inteiro; este
 * se conserta sozinho no dia seguinte.
 *
 * A idempotencia esta na consulta, nao em trava externa. E o que torna seguro
 * o job diario, o clique manual e um reinicio do container conviverem.
 *
 * ─── O que mudou em 26/08/2026 ────────────────────────────────────────
 * Quem seleciona deixou de ser `clients.valor_mensal > 0` e passou a ser
 * **ter placa comercialmente ativada**. Era o elo que faltava entre a etapa
 * "Ativacao" e a etapa "Faturamento" do fluxo: ate aqui um cliente com valor
 * cadastrado e nenhum equipamento no ar receberia cobranca, e um cliente
 * recem-ativado sem valor no cadastro nao receberia nada. Quanto se cobra sai
 * de `mensalidade.ts`, que tambem aplica o pro rata da clausula 12.2.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { parametros } from '../modules/empresa/empresa.parametros.js'
import { registrarAto } from '../observabilidade/atos.js'
import {
  calcularMensalidade, ehAnual,
  type Mensalidade, type Periodo,
} from '../modules/invoices/mensalidade.js'

export interface ResultadoDasFaturas {
  tenant_id: number
  geradas: number
  /** Dia de vencimento usado, em ISO curto — o que a tela mostra. */
  vencimento: string | null
  /** Por que nao gerou nada, quando o motivo nao e "nao havia cliente". */
  motivo?: string
  /**
   * Clientes que ESTAVAM elegiveis e ficaram de fora porque a periodicidade
   * deles nao e mensal. Ver `PERIODICIDADE_QUE_SEI_FATURAR`.
   */
  adiados_por_periodicidade?: Record<string, number>
  /**
   * Clientes com placa ativada que nao renderam fatura, e o porque. Sao os
   * casos que custam receita em silencio: placa no ar sem preco nenhum.
   */
  sem_cobranca?: Record<string, number>
  /** Quanto foi emitido, para o ensaio poder ser conferido sem abrir o banco. */
  total?: number
  /**
   * Placas que estao no ar SEM plano atribuido, e por isso derrubaram o
   * cliente inteiro para o valor do cadastro.
   *
   * A fatura sai — e sai pelo numero certo, porque `clients.valor_mensal` e o
   * que a empresa negociou. O que se perde e a RASTREABILIDADE do preco: a
   * cobranca deixa de ser explicavel a partir dos planos, e ninguem descobre
   * isso olhando a fatura, que fica igual a qualquer outra. Enquanto
   * `plan_vehicle` estiver sendo adotada este numero e o que diz o quanto
   * falta — e quando ele zerar, a adocao acabou.
   */
  placas_sem_plano?: string[]
}

/**
 * As periodicidades que este worker sabe transformar em fatura.
 *
 * ─── O defeito que originou esta lista ────────────────────────────────
 *
 * A consulta abaixo selecionava por `valor_mensal > 0` e, ate 26/08/2026,
 * NUNCA lia `clients.periodicidade`. Gerava mensal para todo mundo —
 * inclusive para quem esta marcado como anual, cujo `valor_mensal` guarda o
 * valor do ANO. Cobraria DOZE VEZES o devido, todo mes. Foi por isso que este
 * worker nasceu desligado.
 *
 * ─── A decisao, tomada pelo dono em 26/08/2026 ────────────────────────
 *
 * **Cliente anual recebe UMA fatura por ano.** A alternativa era doze faturas
 * de um doze avos; as duas eram defensaveis, e por isso a escolha nao podia
 * sair do codigo. Ela vive na JANELA da consulta: quem e anual so volta a ser
 * faturado depois de 12 meses.
 *
 * ─── Por que lista de PERMISSAO ───────────────────────────────────────
 *
 * No dia em que alguem cadastrar `trimestral`, o cliente fica de fora e
 * aparece no aviso — em vez de ser cobrado como mensal porque ninguem lembrou
 * de acrescentar mais um `if`.
 */
const PERIODICIDADE_QUE_SEI_FATURAR = new Set(['', 'mensal', 'anual'])

/**
 * O dia do vencimento no mes corrente.
 *
 * Era o dia 10 escrito no codigo, "como sempre foi". Passou a sair de
 * `dia_vencimento_padrao`, que estava no cadastro desde a v6.3.0 e ninguem
 * lia — a empresa configurava o dia 5 e a fatura vencia no 10, todo mes.
 *
 * Quem gera depois do dia do vencimento recebe fatura ja vencida, e isso
 * continua de proposito: a mensalidade daquele mes existe mesmo que a geracao
 * atrase, e a regua depende dessa data para saber ha quanto tempo esta aberta.
 *
 * Preso entre 1 e 28: com 30 ou 31 em fevereiro, o `Date` avanca para marco
 * sozinho e a fatura do mes sai vencendo no mes seguinte.
 */
function vencimentoDoMes(hoje: Date, diaConfigurado: unknown): Date {
  const dia = Math.min(Math.max(Number(diaConfigurado ?? 10), 1), 28)
  return new Date(hoje.getFullYear(), hoje.getMonth(), dia)
}

/**
 * A competencia que esta rodada cobre, por cliente.
 *
 * Em UTC, como todo o resto do calculo de dias — ver a nota em
 * `mensalidade.ts` sobre os tres relogios deste projeto.
 *
 * Mensal e o mes civil corrente. Anual sao doze meses a contar do inicio do
 * mes corrente, e nao o ano civil: quem fecha contrato em agosto e cobrado de
 * agosto a agosto, que e o que a clausula 13.1 chama de vigencia.
 */
function competencia(hoje: Date, periodicidade: string | null): Periodo {
  const ano = hoje.getFullYear()
  const mes = hoje.getMonth()
  const inicio = new Date(Date.UTC(ano, mes, 1))
  const fim = ehAnual(periodicidade)
    ? new Date(Date.UTC(ano + 1, mes, 1))
    : new Date(Date.UTC(ano, mes + 1, 1))
  return { inicio, fim }
}

/**
 * Por que NAO gerar agora, ou `null` para gerar.
 *
 * `manual: true` pula as duas travas de propósito: elas governam a ROTINA que
 * roda sozinha. Quem clicou em "Executar" na tela de Automacoes esta pedindo
 * explicitamente — barrar seria transformar uma preferencia sobre automacao em
 * proibicao de trabalhar.
 */
function motivoParaNaoGerar(
  cfg: Record<string, unknown>, hoje: Date, vencimento: Date, manual: boolean
): string | null {
  if (manual) return null

  if (cfg.gerar_fatura_automatica === false) return 'geracao automatica desligada'

  // Janela de antecedencia: com ela, a fatura nao nasce no dia 1 para ficar
  // trinta dias parada na tela do cliente — cobranca que aparece cedo demais e
  // cobranca que o cliente esquece. Zero desliga a janela.
  const antecedencia = Number(cfg.dias_antecedencia_geracao ?? 0)
  if (antecedencia <= 0) return null

  const abreEm = new Date(vencimento)
  abreEm.setDate(abreEm.getDate() - antecedencia)
  return hoje < abreEm
    ? `ainda fora da janela de ${antecedencia} dia(s) antes do vencimento`
    : null
}

interface Candidato {
  id: bigint
  nome: string
  valor_mensal: unknown
  desconto: unknown
  cpf_cnpj: string | null
  telefone: string | null
  created_at: Date | null
  periodicidade: string | null
  ja_faturado: bigint
}

/**
 * Quem entra na rodada.
 *
 * ─── A mudanca central de 26/08/2026 ─────────────────────────────────
 *
 * O `EXISTS` de `device_assignments` e o elo ativacao -> faturamento. Antes a
 * condicao era `c.valor_mensal > 0`, que respondia "este cliente tem preco?" e
 * nunca "este cliente esta sendo atendido?". As duas perguntas divergem nos
 * dois sentidos, e os dois aconteciam:
 *
 *   - preco sem placa ativada  -> cobrava servico que nao esta no ar;
 *   - placa ativada sem preco  -> nao cobrava servico que esta no ar.
 *
 * O preco saiu daqui de proposito: quem responde quanto e `mensalidade.ts`,
 * porque a resposta pode vir do plano de cada placa, do cadastro do cliente,
 * ou ser "nada, e aqui esta o motivo" — que a consulta nao teria como dizer.
 *
 * ─── A janela de "ja foi cobrado" ────────────────────────────────────
 *
 * Prefere `periodo_inicio`, que diz a COMPETENCIA de verdade. Cai para
 * `vencimento` so nas faturas anteriores a esta versao, que nasceram sem a
 * coluna: sem o fallback elas seriam invisiveis e a competencia sairia de novo.
 */
async function candidatos(id: bigint, inicioDoMes: Date, umAnoAtras: Date): Promise<Candidato[]> {
  return prisma.$queryRaw<Candidato[]>`
    SELECT c.id, c.nome, c.valor_mensal, c.desconto, c.cpf_cnpj, c.telefone, c.created_at,
           c.periodicidade,
           (SELECT COUNT(*) FROM invoices i2 WHERE i2.client_id = c.id AND i2.tenant_id = ${id}) AS ja_faturado
    FROM clients c
    WHERE c.tenant_id = ${id} AND c.status = 'ativo'
      AND EXISTS (
        SELECT 1 FROM device_assignments da
          JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
         WHERE da.tenant_id = ${id}
           AND da.status = 'ativo'
           AND da.ativado_em IS NOT NULL
           AND v.client_id = c.id
      )
      AND NOT EXISTS (
        -- A JANELA DEPENDE DA PERIODICIDADE, e por isso ela entrou na consulta.
        --
        -- Para o anual, "ja tem fatura neste mes?" geraria uma fatura por MES
        -- do valor do ANO: a exclusao mensal nao alcanca a fatura emitida em
        -- janeiro quando chega fevereiro.
        --
        -- 12 meses menos um dia, e nao 12 cheios: o aniversario da fatura cai
        -- no mesmo dia do ano seguinte, e uma janela de 12 meses exatos o
        -- excluiria por algumas horas, empurrando a cobranca para o mes
        -- seguinte — todo ano um mes mais tarde.
        SELECT 1 FROM invoices inv
         WHERE inv.tenant_id = ${id}
           AND inv.client_id = c.id
           AND inv.status != 'cancelado'
           AND (CASE WHEN inv.periodo_inicio IS NOT NULL THEN inv.periodo_inicio
                     ELSE inv.vencimento END) >= (
                 CASE WHEN lower(trim(coalesce(c.periodicidade,''))) = 'anual'
                      THEN ${umAnoAtras}
                      ELSE ${inicioDoMes}
                 END)
      )
  `
}

/**
 * O que a cobranca diz ao cliente.
 *
 * Diz o pro rata em voz alta quando ele acontece. Uma primeira fatura menor do
 * que a mensalidade combinada, sem explicacao, gera ligacao para o suporte —
 * e uma MAIOR, no mes seguinte, gera reclamacao de aumento que nao houve.
 */
function descricao(periodo: Periodo, m: Mensalidade): string {
  const mes = periodo.inicio.toISOString().slice(0, 7).split('-').reverse().join('/')
  const proporcional = m.linhas.some((l) => l.dias_cobrados < m.dias_do_periodo)
  if (!proporcional) return `Mensalidade ${mes}`
  const dias = Math.max(...m.linhas.map((l) => l.dias_cobrados))
  return `Mensalidade ${mes} (proporcional, ${dias} de ${m.dias_do_periodo} dias)`
}

/** O vencimento deste cliente, ja com a carencia da primeira fatura. */
function vencimentoDoCliente(c: Candidato, vencimento: Date, carencia: number): Date {
  // CARENCIA DA PRIMEIRA FATURA. Cliente que assinou ontem nao recebe cobranca
  // hoje porque o dia do vencimento chegou: a carencia empurra o vencimento
  // dele para depois. So vale na PRIMEIRA — da segunda em diante ele entra no
  // ciclo normal da empresa.
  if (carencia <= 0 || Number(c.ja_faturado) !== 0 || !c.created_at) return vencimento
  const comCarencia = new Date(c.created_at)
  comCarencia.setDate(comCarencia.getDate() + carencia)
  return comCarencia > vencimento ? comCarencia : vencimento
}

export interface OpcoesDaGeracao {
  manual?: boolean
  /**
   * Ensaio: calcula tudo e NAO grava.
   *
   * Existe porque a primeira execucao deste worker alcanca o passivo inteiro
   * de uma vez e nao tem desfazer — e porque ligar sem ensaiar ja custou caro
   * neste projeto. Ver `memory/simular-antes-de-ligar-worker.md`.
   */
  ensaio?: boolean
}

/** O que a rodada precisa saber para cada cliente, junto num lugar so. */
interface ContextoDaRodada {
  tenantId: number
  hoje: Date
  vencimento: Date
  carencia: number
  ensaio: boolean
}

/** O placar da rodada: o que saiu, e o que NAO saiu com o motivo. */
interface ContaDaRodada {
  adiados: Record<string, number>
  semCobranca: Record<string, number>
  /** Placas no ar sem plano — o preco caiu para o cadastro do cliente. */
  semPlano: string[]
  geradas: number
  total: number
}

/**
 * Percorre os candidatos e emite a fatura de quem tem o que cobrar.
 *
 * Separada de `gerarFaturasDoTenant` porque aquela decide SE a rodada
 * acontece — parametro da empresa, dia do mes, antecedencia — e esta decide
 * QUANTO cada cliente deve. Juntas passavam do teto de complexidade, e a
 * mistura escondia o que importa: as duas unicas saidas sem cobranca (a
 * periodicidade que o worker nao sabe faturar, e o valor zerado) ficavam a
 * trinta linhas uma da outra, no meio da montagem do INSERT.
 */
async function faturarCada(
  clientes: Candidato[], ctx: ContextoDaRodada
): Promise<ContaDaRodada> {
  const conta: ContaDaRodada = { adiados: {}, semCobranca: {}, semPlano: [], geradas: 0, total: 0 }

  for (const c of clientes) {
    // Periodicidade que este worker nao sabe faturar sai daqui SEM cobranca e
    // COM registro. Gerar mensal para um contrato anual cobra doze vezes o
    // devido — e o erro so aparece na fatura do cliente.
    const periodicidade = String(c.periodicidade ?? '').trim().toLowerCase()
    if (!PERIODICIDADE_QUE_SEI_FATURAR.has(periodicidade)) {
      conta.adiados[periodicidade] = (conta.adiados[periodicidade] ?? 0) + 1
      continue
    }

    const periodo = competencia(ctx.hoje, c.periodicidade)
    const m = await calcularMensalidade(ctx.tenantId, c, periodo)

    if (m.valor <= 0) {
      const motivo = m.motivo ?? 'valor calculado zerado'
      conta.semCobranca[motivo] = (conta.semCobranca[motivo] ?? 0) + 1
      continue
    }

    // O fallback nao pode passar em silencio: a fatura sai correta e
    // indistinguivel de uma cobrada pelo plano. Ver `placas_sem_plano`.
    if (m.placas_sem_plano?.length) conta.semPlano.push(...m.placas_sem_plano)

    conta.geradas++
    conta.total += m.valor
    if (ctx.ensaio) continue

    // Sequencial: sao poucas por mes e o custo de paralelizar nao se paga.
    await gravarFatura(c, m, periodo, ctx)
  }

  return conta
}

/**
 * Cria a fatura e registra o ato — os dois lados do mesmo fato.
 *
 * Separado de `faturarCada` para o laco continuar sendo so a TRIAGEM: quem le
 * aquele bloco esta perguntando "quem entra e quem fica de fora", e a montagem
 * das quinze colunas da fatura respondia outra pergunta no meio do caminho.
 * Mesmo desenho de `apurar`/comissionar na v6.8.27.
 */
async function gravarFatura(
  c: Candidato, m: Mensalidade, periodo: Periodo, ctx: ContextoDaRodada
): Promise<void> {
  const nova = await prisma.invoices.create({
    data: {
      tenant_id: BigInt(ctx.tenantId),
      client_id: c.id,
      valor: m.valor,
      vencimento: vencimentoDoCliente(c, ctx.vencimento, ctx.carencia),
      periodo_inicio: periodo.inicio,
      periodo_fim: periodo.fim,
      descricao: descricao(periodo, m),
      status: 'pendente',
      cpf_cliente: c.cpf_cnpj,
      telefone_cliente: c.telefone,
      recorrente: 1,
      created_at: new Date(),
      updated_at: new Date(),
    },
    select: { id: true },
  })

  /**
   * ─── A fatura ainda nao saiu, e registra-la aqui e o ponto ──────────
   * Criar fatura nao alcanca ninguem: quem alcanca e a emissao, que roda
   * noutro job. Essa distancia foi de DOIS DIAS em 28/08/2026 — 96 faturas
   * criadas num dia, 32 cobrancas chegando aos clientes a partir do outro.
   *
   * Sem o ato aqui, a unica pergunta respondivel seria "o que ja saiu", e a
   * janela para reparar antes de sair continuaria sendo cega.
   *
   * Quem chama so chega aqui fora do ensaio (`ctx.ensaio` sai no `continue`
   * la em cima) — simulacao que escreve deixa de ser simulacao.
   */
  await registrarAto({
    tenantId: ctx.tenantId,
    ato: 'fatura_criada',
    entidade: 'invoices',
    registroId: nova.id,
    clienteId: c.id,
    valor: m.valor,
    ok: true,
    resumo: m.placas_sem_plano?.length
      ? `${m.placas_sem_plano.length} placa(s) sem plano, cobradas pelo cadastro do cliente`
      : 'pelo preco por placa',
    porConta: 'faturas-recorrentes',
  })
}

export async function gerarFaturasDoTenant(
  tenantId: number,
  opcoes: OpcoesDaGeracao = {}
): Promise<ResultadoDasFaturas> {
  const id = BigInt(tenantId)
  const hoje = new Date()
  // ─── A JANELA E EM UTC, COMO A COMPETENCIA QUE ELA COMPARA ──────────
  //
  // Estes dois valores sao o limite do "ja foi cobrado" da consulta, e sao
  // comparados com `invoices.periodo_inicio` — gravado por `competencia()`,
  // que usa `Date.UTC`. Ate 18/09/2026 eles eram montados com os componentes
  // LOCAIS, e a regua dos dois lados era diferente.
  //
  // O estrago, com o `TZ=America/Sao_Paulo` que o CI e a producao usam: a
  // fatura da competencia guarda o dia 1 as 00:00 UTC, e o limite virava o dia
  // 1 as 03:00 UTC. A fatura ficava ABAIXO do limite, sumia do `NOT EXISTS` e
  // o cliente entrava na rodada de novo — segunda fatura da MESMA competencia,
  // a cada execucao. E como ela nasce vencida (dia de vencimento ja passado),
  // ela ainda fazia `reativarAposPagamento` recusar: quem pagava continuava
  // suspenso, porque "outra fatura continua vencida" era a duplicata.
  //
  // E a mesma licao da nota dos tres relogios em `invoices/mensalidade.ts`:
  // os dois lados da comparacao precisam da mesma regua.
  const inicioDoMes = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), 1))
  // Um ano menos um dia — ver o comentario dentro da consulta.
  const umAnoAtras = new Date(Date.UTC(
    hoje.getUTCFullYear() - 1, hoje.getUTCMonth(), hoje.getUTCDate() + 1
  ))

  // QUATRO PARAMETROS QUE ESTAVAM NO CADASTRO E NINGUEM LIA.
  //
  // O mais grave e `dia_vencimento_padrao`: o dia 10 estava escrito aqui, e a
  // guarda `parametros-lidos.test.ts` nao o pegou porque a chave APARECE em
  // `variaveisDaEmpresa` — mencionada, e nao obedecida. A empresa configurava
  // vencimento no dia 5 e a fatura saia no dia 10, todo mes.
  const cfg = await parametros(tenantId, [
    'gerar_fatura_automatica', 'dias_antecedencia_geracao',
    'dia_vencimento_padrao', 'carencia_primeira_fatura_dias',
  ])

  const vencimento = vencimentoDoMes(hoje, cfg.dia_vencimento_padrao)
  const recusa = motivoParaNaoGerar(cfg, hoje, vencimento, opcoes.manual === true)
  if (recusa) return { tenant_id: tenantId, geradas: 0, vencimento: null, motivo: recusa }

  const clientes = await candidatos(id, inicioDoMes, umAnoAtras)
  const carencia = Number(cfg.carencia_primeira_fatura_dias ?? 0)

  const conta = await faturarCada(clientes, {
    tenantId, hoje, vencimento, carencia, ensaio: opcoes.ensaio === true,
  })
  const { adiados, semCobranca, semPlano, geradas, total } = conta

  avisar(tenantId, adiados, semCobranca, semPlano)

  return {
    tenant_id: tenantId,
    geradas,
    total: Math.round(total * 100) / 100,
    vencimento: vencimento.toISOString().slice(0, 10),
    ...(Object.keys(adiados).length > 0 ? { adiados_por_periodicidade: adiados } : {}),
    ...(Object.keys(semCobranca).length > 0 ? { sem_cobranca: semCobranca } : {}),
    ...(semPlano.length > 0 ? { placas_sem_plano: semPlano } : {}),
  }
}

/**
 * `warn`, e nao `info`: sao clientes ATENDIDOS que nao foram cobrados. Passar
 * despercebido e receita que nao entra — e, ao contrario de um erro, isso nao
 * quebra nada e ninguem repara.
 */
function avisar(
  tenantId: number, adiados: Record<string, number>,
  semCobranca: Record<string, number>, semPlano: string[]
): void {
  if (semPlano.length > 0) {
    logger.warn(
      { evento: 'faturas_preco_fora_do_plano', tenant_id: tenantId, placas: semPlano },
      'placa no ar sem plano atribuido — a cobranca saiu do cadastro do cliente'
    )
  }
  if (Object.keys(adiados).length > 0) {
    logger.warn(
      { evento: 'faturas_adiadas_por_periodicidade', tenant_id: tenantId, adiados },
      'clientes com periodicidade que o worker nao sabe faturar ficaram sem fatura'
    )
  }
  if (Object.keys(semCobranca).length > 0) {
    logger.warn(
      { evento: 'faturas_sem_cobranca', tenant_id: tenantId, motivos: semCobranca },
      'clientes com placa ativada nao renderam fatura — placa no ar sem preco'
    )
  }
}

/**
 * Roda a geracao para todas as empresas ativas.
 *
 * A lista sai de `tenants` com status ativo: aqui nao da para partir de uma
 * fila, porque o trabalho e justamente descobrir quem ainda NAO tem fatura.
 */
export async function gerarFaturasDeTodosOsTenants(
  opcoes: OpcoesDaGeracao = {}
): Promise<ResultadoDasFaturas[]> {
  const empresas = await prisma.tenants.findMany({
    where: { status: 'ativo' },
    select: { id: true },
  })

  const resultados: ResultadoDasFaturas[] = []
  for (const e of empresas) {
    try {
      resultados.push(await gerarFaturasDoTenant(Number(e.id), opcoes))
    } catch (err) {
      logger.error({ err, tenant_id: Number(e.id) }, 'faturas recorrentes: empresa falhou')
    }
  }
  return resultados
}
