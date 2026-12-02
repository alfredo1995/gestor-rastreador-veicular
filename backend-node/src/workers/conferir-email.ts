/**
 * O E-MAIL AINDA AUTENTICA? — a pergunta que so a conexao responde.
 *
 * ─── O buraco que isto fecha ──────────────────────────────────────────
 *
 * O vigia ja acusa empresa SEM servidor de e-mail e integracao ativa com campo
 * em branco. Nenhuma das duas enxerga o caso mais comum depois que o sistema
 * esta funcionando: **o servidor esta cadastrado, completo, e para de aceitar
 * a credencial.** Senha trocada no provedor, conta suspensa por inadimplencia,
 * IP do servidor bloqueado por reputacao, certificado do relay vencido.
 *
 * Isso nao gera erro em lugar nenhum, e de proposito: falha de envio nunca
 * derruba a operacao que a originou (`envio-da-cobranca.ts`), porque a cobranca
 * existe no gateway e pode ser paga. O preco desse acerto e que o canal pode
 * morrer em silencio — e o primeiro sinal vira um cliente dizendo que nao
 * recebeu, semanas depois, quando ja e reclamacao e nao mais defeito.
 *
 * Em 25/08/2026 a configuracao errou de um jeito que ilustra isto: `secure`
 * marcado na porta 587. Todos os campos preenchidos, a tela dizendo
 * "configurado", as duas guardas do vigia em zero — e nenhum e-mail sairia.
 *
 * ─── Por que UMA conexao por SERVIDOR, e nao por empresa ──────────────
 *
 * Com o servidor da plataforma, todas as empresas sem SMTP proprio usam a
 * MESMA conta. Conferir empresa a empresa abriria N conexoes identicas ao
 * mesmo relay todo dia — que e, para o provedor, um padrao indistinguivel de
 * abuso. Agrupar por `identidadeDoServidor` faz o custo depender de quantos
 * servidores existem, e nao de quantos clientes o sistema tem.
 *
 * ─── Por que uma vez por dia, e nao a cada rodada do vigia ────────────
 *
 * O vigia roda a cada 10 minutos. Autenticar no relay 144 vezes por dia, sem
 * nada para enviar, e a definicao de trafego suspeito — e alguns provedores
 * bloqueiam por isso. Um dia e a granularidade certa para um problema que se
 * resolve em horario comercial.
 *
 * O intervalo e contado em memoria e zera no restart. E o comportamento
 * desejado: depois de um deploy vale conferir logo, porque deploy e quando a
 * configuracao muda.
 *
 * ─── O ponto cego, dito na cara ───────────────────────────────────────
 *
 * Se o canal de aviso do vigia for o proprio e-mail, o alerta de "o e-mail
 * parou" nao sai. Por isso o Telegram existe ao lado (`observabilidade/`), e
 * por isso este defeito tambem aparece na rota de saude, que um monitor
 * externo le sem depender de nenhum dos dois.
 */

import type { Transporter } from 'nodemailer'
import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import {
  configuracaoEfetiva, identidadeDoServidor, getTransporter,
} from '../services/email/email-service.js'

/** Uma conferencia por dia. Ver o cabecalho. */
const INTERVALO_MS = 24 * 60 * 60 * 1000

/**
 * Teto por conexao.
 *
 * Servidor que aceita a porta e nunca responde ao handshake deixaria o
 * `verify()` pendurado, e com ele a rodada inteira do vigia. Verificacao que
 * trava e pior que verificacao ausente: as outras seis param junto.
 */
const TIMEOUT_MS = 20_000

export interface ServidorConferido {
  /** `host:porta:modo:usuario`. Nunca a senha. */
  identidade: string
  /** Quantas empresas dependem deste servidor. */
  empresas: number
  ok: boolean
  erro?: string
}

interface Memoria {
  em: number
  resultado: ServidorConferido[]
}

let ultima: Memoria | null = null

/**
 * A rodada em andamento, quando ha uma.
 *
 * ─── O buraco que o intervalo sozinho nao fechava ─────────────────────
 * `ultima` so e gravada DEPOIS de todas as conexoes terminarem. Duas chamadas
 * que comecem antes disso passam as duas pela guarda de intervalo, e as duas
 * abrem conexao — que e exatamente o que o intervalo de 24h existe para
 * evitar: para o provedor, N autenticacoes identicas em sequencia sao
 * indistinguiveis de quem esta testando credencial, e alguns bloqueiam por
 * isso.
 *
 * Nao e hipotetico: a rota de saude e o vigia leem a mesma funcao, e o vigia
 * roda a cada 10 minutos. Bastava um monitor externo bater no `/health` no
 * instante em que o vigia acordasse.
 *
 * Quem chega no meio de uma rodada espera a que ja esta correndo, em vez de
 * comecar outra. Foi o ESLint (`require-atomic-updates`) que apontou —
 * classificado como "possivel condicao de corrida", e era.
 */
let emAndamento: Promise<ServidorConferido[]> | null = null

/** Zera a memoria do intervalo. So para teste. */
export function _esquecerConferencia(): void {
  ultima = null
  emAndamento = null
}

/** Assinatura minima do `verify`, para o teste nao falar com a rede. */
export type Verificador = (t: Transporter) => Promise<void>

const verificarDeVerdade: Verificador = async (t) => {
  await Promise.race([
    t.verify(),
    new Promise<never>((_, rejeitar) =>
      setTimeout(() => rejeitar(new Error(`sem resposta em ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS)
    ),
  ])
}

/**
 * As empresas que precisam de e-mail, agrupadas pelo servidor que usariam.
 *
 * So empresa ATIVA e COM CLIENTE: as demais nao tem a quem escrever, e
 * conferir o servidor delas seria gastar conexao para produzir um alerta que
 * ninguem precisa resolver — a mesma regra de `empresa_sem_smtp`.
 */
async function porServidor(): Promise<Map<string, { tenantId: bigint; empresas: number }>> {
  const empresas = await prisma.$queryRaw<Array<{ id: bigint }>>`
    SELECT t.id
    FROM tenants t
    WHERE t.status = 'ativo'
      AND EXISTS (SELECT 1 FROM clients c WHERE c.tenant_id = t.id AND c.status = 'ativo')
  `

  const grupos = new Map<string, { tenantId: bigint; empresas: number }>()
  for (const e of empresas) {
    // Sequencial de proposito: sao leituras de configuracao, e disparar todas
    // de uma vez abriria uma consulta por empresa ativa no mesmo instante.
    const { cfg } = await configuracaoEfetiva(e.id)
    // Sem configuracao nenhuma nao ha o que conferir: quem acusa esse caso e
    // `empresa_sem_smtp`. Duas verificacoes gritando o mesmo seria ruido.
    if (!cfg) continue
    const identidade = identidadeDoServidor(cfg)
    const ja = grupos.get(identidade)
    if (ja) ja.empresas += 1
    else grupos.set(identidade, { tenantId: e.id, empresas: 1 })
  }
  return grupos
}

/**
 * Abre uma conexao com cada servidor distinto e diz quais recusaram.
 *
 * `agora` e `verificar` entram por parametro para o teste poder andar no tempo
 * e nao falar com a rede.
 */
export function conferirServidoresDeEmail(
  opts: { agora?: number; verificar?: Verificador; forcar?: boolean } = {}
): Promise<ServidorConferido[]> {
  const agora = opts.agora ?? Date.now()
  if (!opts.forcar && ultima && agora - ultima.em < INTERVALO_MS) {
    return Promise.resolve(ultima.resultado)
  }
  // Ja ha uma rodada aberta: espera aquela. `forcar` nao fura a fila — ele
  // existe para ignorar o INTERVALO, e nao para abrir uma segunda leva de
  // conexoes ao mesmo relay.
  if (emAndamento) return emAndamento

  emAndamento = rodar(agora, opts.verificar)
  // O `finally` limpa a marca ganhando ou perdendo: rodada que falhou e
  // deixou a marca de pe travaria a verificacao para sempre, e o sintoma
  // seria o mesmo de "esta tudo bem" — silencio.
  return emAndamento.finally(() => { emAndamento = null })
}

/** O trabalho de fato. Sempre chamada por `conferirServidoresDeEmail`. */
async function rodar(
  agora: number,
  verificarInformado?: Verificador
): Promise<ServidorConferido[]> {
  const opts = { verificar: verificarInformado }
  const grupos = await porServidor()
  const resultado: ServidorConferido[] = []
  const verificar = opts.verificar ?? verificarDeVerdade

  for (const [identidade, { tenantId, empresas }] of grupos) {
    // Uma conexao de cada vez, e NAO em paralelo. Abrir todas juntas seria,
    // para um relay que atende varios servidores nossos, uma rajada de
    // autenticacoes simultaneas — o padrao que este arquivo inteiro existe
    // para evitar.
    const t = await getTransporter(tenantId)
    if (!t) {
      // A configuracao existia ao agrupar e sumiu ao montar: alguem apagou a
      // linha no meio da rodada. Nao e falha do servidor.
      continue
    }
    try {
      await verificar(t.transporter)
      resultado.push({ identidade, empresas, ok: true })
    } catch (e: unknown) {
      const err = e as { message?: string }
      resultado.push({ identidade, empresas, ok: false, erro: err.message ?? 'erro desconhecido' })
      logger.warn(
        { evento: 'email_nao_autentica', servidor: identidade, empresas, erro: err.message },
        'servidor de e-mail recusou a conexao'
      )
    }
  }

  ultima = { em: agora, resultado }
  return resultado
}

/** Quantos servidores estao recusando. Zero e o esperado. */
export async function servidoresDeEmailQuebrados(): Promise<number> {
  return (await conferirServidoresDeEmail()).filter((s) => !s.ok).length
}
