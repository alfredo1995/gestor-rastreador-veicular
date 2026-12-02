/**
 * O VIGIA: confere invariantes do sistema e denuncia quando quebram.
 *
 * ─── Por que isto existe ──────────────────────────────────────────────
 * Em 20/08/2026 foram encontrados OITO defeitos num dia. Nenhum tinha sido
 * denunciado por um sinal: todos apareceram porque alguem leu codigo ou olhou
 * uma tela. Antes disso, a fila de WhatsApp passou TRES MESES sem consumidor,
 * a sessao derrubava quem estava operando a cada hora, e 402 rastreadores
 * estavam instalados sem nenhum vinculo gravado.
 *
 * O que faltava nao era esforco de quem olha — era o sistema saber dizer que
 * esta errado. Cada verificacao aqui nasceu de um defeito REAL que ficou
 * invisivel, e existe para que aquele defeito especifico nunca mais dependa de
 * alguem reparar por acaso.
 *
 * ─── Por que so quatro ────────────────────────────────────────────────
 * Monitoramento barulhento e pior que nenhum: quem recebe alerta que quase
 * sempre nao e nada para de ler os alertas, e o dia em que for de verdade
 * passa batido. Cada verificacao abaixo precisa passar num teste antes de
 * entrar: quando ela acusa, alguem TEM de fazer alguma coisa.
 *
 * Verificacao que so informa vira grafico, nao alerta.
 */

import { prisma } from '../config/database.js'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'
import { avisarNoTelegram, telegramLigado } from '../observabilidade/telegram.js'
import { avisarPorEmail, emailLigado } from '../observabilidade/email.js'
import { atosQueAlcancamOCliente } from '../observabilidade/atos.js'
import {
  contarQuedaBruscaDeCadastro,
  detalharUltimaQueda,
} from './queda-brusca-de-cadastro.js'
import { certificadosVencendo, DIAS_DE_AVISO } from './certificados-de-gateway.js'
// O criterio de "integracao usavel" vem de la de proposito: ele vive ao lado
// de quem monta o cliente, e uma segunda copia divergiria no primeiro campo
// novo — dando alarme falso justamente onde o alarme precisa ser confiavel.
import { diagnosticarIntegracao } from '../modules/integrations/integrations.routes.js'
import { configDaPlataforma } from '../services/email/email-service.js'
import { servidoresDeEmailQuebrados } from './conferir-email.js'
import { webhooksDeCobrancaMudos } from './conferir-webhook-de-cobranca.js'
import { motivoQueOGatewayRecusa } from '../core/documento.js'

/**
 * `critico` quebra invariante e derruba a rota de saude para 503 — e o que um
 * monitor externo enxerga. `aviso` merece olhada, mas nao acorda ninguem: ele
 * NAO derruba a rota de saude e nao paga plantao.
 *
 * ─── O que "nao acorda ninguem" NAO quer dizer (27/08/2026) ───
 * Ate esta data, `avisarSePreciso` filtrava por `gravidade === 'critico'`
 * antes de decidir a quem contar. O efeito: verificacao `aviso` nao chegava
 * a NINGUEM. Nao ha tela que mostre o vigia (conferido), o log some no
 * primeiro `docker compose down -v`, e `GET /health/vigia` exige segredo e
 * existe para monitor externo — que so olha o 503, movido por `critico`.
 *
 * Eram QUATRO verificacoes mudas: certificado de gateway vencendo, empresa
 * sem SMTP, integracao ativa incompleta e e-mail que nao autentica. Todas
 * escritas com um "o que fazer" no `detalhe`, e esse texto nunca alcancou
 * quem faria. (`posicoes_paradas` escapava por acaso: o vigia do host, em
 * `scripts/vigia.sh`, tem a checagem de posicao dele proprio.)
 *
 * Achado ao entregar `rastreador_calado`, que nasceu com o mesmo destino:
 * media certo, aparecia na rota de saude e nao avisava o dono da frota.
 *
 * Agora `aviso` TAMBEM e entregue, pela mesma regra de nao repetir, e o
 * titulo separa os dois. O que continua valendo so para `critico` e o 503:
 * notificar e diferente de paginar.
 */
export type Gravidade = 'critico' | 'aviso'

export interface ResultadoDaVerificacao {
  nome: string
  gravidade: Gravidade
  ok: boolean
  /** Numero que a verificacao mediu. Zero e o esperado em todas. */
  valor: number
  /** O que fazer quando nao esta ok. Vai junto para quem le nao ter de deduzir. */
  detalhe: string
  /** Preenchido so quando a propria verificacao falhou ao rodar. */
  erro?: string
}

export interface Diagnostico {
  ok: boolean
  /** O que o canal de aviso fez nesta rodada. Sai no resultado do job. */
  aviso?: string
  criticos_quebrados: number
  avisos: number
  verificado_em: string
  verificacoes: ResultadoDaVerificacao[]
}

interface Verificacao {
  nome: string
  gravidade: Gravidade
  /** Devolve quantos casos ERRADOS existem. Zero significa saudavel. */
  contar: () => Promise<number>
  /** Texto mostrado quando o contador passa de zero. `n` e o valor medido. */
  detalhe: (n: number) => string
}

async function contarUm(sql: Promise<Array<{ n: bigint | number }>>): Promise<number> {
  const linhas = await sql
  return Number(linhas[0]?.n ?? 0)
}

/**
 * Banco ATIVO sem NENHUM usuario — o sintoma exato do "deploy zerou os acessos".
 *
 * Producao real nunca tem zero usuarios. Zero significa que a API conectou no
 * banco ERRADO ou VAZIO: o caso classico e `DB_PROVIDER` cair no MariaDB legado
 * (que hoje tem 0 usuarios) por um `.env` sem a linha. Os acessos NAO sumiram —
 * a API so esta lendo outro banco. Ate 28/09/2026 esse modo de falha era
 * SILENCIOSO — o painel mostrava "zero acessos" e ninguem sabia o porque, e
 * "ja aconteceu varias vezes". Aqui ele vira `critico`: derruba `/health` para
 * 503 (o vigia externo pega) e dispara Telegram/e-mail em ate 10 min. O default
 * de `DB_PROVIDER` ja e `postgres` (env.ts + compose); esta checagem e a rede
 * que torna a falha BARULHENTA se ela escapar por qualquer outro caminho.
 *
 * Fresh install tem 0 usuarios por alguns segundos ate o seed do deploy rodar;
 * o vigia roda a cada 10 min, entao nesse caso a janela ja passou.
 */
export async function contarBancoSemUsuarios(
  db: { users: { count: () => Promise<number> } }
): Promise<number> {
  return (await db.users.count()) === 0 ? 1 : 0
}

/**
 * Minutos de tolerancia antes de considerar a fila travada.
 *
 * O worker roda a cada 30s e a retentativa mais longa e de 20 min. Trinta
 * minutos parada significa que ninguem esta consumindo — nao que esta
 * ocupada.
 */
const FILA_TOLERANCIA_MIN = 30

/**
 * Posicao mais recente mais velha que isto significa sincronizacao parada.
 *
 * O job roda a cada 120s. Meia hora sem nenhuma posicao nova em NENHUM veiculo
 * nao e frota dormindo: e o worker morto, credencial vencida ou plataforma
 * fora do ar. Foi exatamente o caso de 19/08, que passou dois dias mostrando
 * posicao de anteontem sem nada avisar.
 */
const POSICOES_TOLERANCIA_MIN = 30

/**
 * A sincronizacao de cadastros roda uma vez por dia. Vinte e seis horas da
 * folga para o horario deslizar sem acusar falso.
 */
const SYNC_TOLERANCIA_HORAS = 26

/**
 * Dias sem o APARELHO reportar antes de chamar de rastreador calado.
 *
 * ─── Por que `posicoes_paradas` nao cobria isto ───────────────────────
 * Aquela verificacao pergunta se a EMPRESA teve alguma posicao gravada nos
 * ultimos 30 min, e a resposta vem de `updated_at`, que e a hora em que NOS
 * gravamos. Toda rodada regrava as 400 linhas com carimbo novo: medido em
 * 27/08/2026, os 400 `updated_at` cabiam dentro de 53 MILISSEGUNDOS. Um
 * rastreador morto ha um mes recebe carimbo tao fresco quanto o que acabou de
 * falar, e um unico veiculo reportando zera o alerta para os outros 399.
 *
 * Ou seja: `posicoes_paradas` responde "o job rodou?". Nada respondia "os
 * aparelhos estao falando?". Sao perguntas diferentes, e a segunda e a que o
 * cliente faz quando abre o mapa e nao acha o caminhao dele.
 *
 * Aqui a conta e por VEICULO e sai de `data_hora`, que e o relogio do
 * proprio rastreador.
 *
 * ─── Por que SETE dias ────────────────────────────────────────────────
 * Escolha do dono em 27/08/2026. Veiculo parado no patio de sexta a segunda,
 * equipamento em manutencao ou frota sazonal calam por dias sem nada de
 * errado — um limite curto acusaria operacao normal toda semana e o alerta
 * seria desligado no primeiro mes. Uma semana inteira sem reportar nao e mais
 * frota dormindo.
 *
 * Medido no dia em que entrou: 54 veiculos acima deste limite (42 deles ha
 * mais de 30 dias). O primeiro disparo nao vai ser zero, e isso e o passivo
 * que ninguem estava vendo, nao ruido da verificacao.
 */
const RASTREADORES_CALADOS_DIAS = 7

/**
 * ─── Por que `NOW() AT TIME ZONE 'UTC'` e nao `NOW()` ─────────────────
 *
 * As colunas de data sao `timestamp without time zone` e o Prisma grava UTC
 * nelas. O container roda com `TZ=America/Sao_Paulo`, entao `NOW()` devolve
 * timestamptz no fuso de Brasilia.
 *
 * Comparar os dois faz o Postgres ler a coluna naive COMO SE fosse horario de
 * Brasilia. O valor gravado 07:00 (que e 04:00 aqui) passa a valer 07:00
 * local: tres horas no FUTURO. Toda tolerancia ganhava 3h de brinde, e a
 * comparacao "mais novo que X" ficava sempre verdadeira.
 *
 * Medido em 21/08/2026 contra a base de producao — uma posicao de DUAS HORAS
 * atras era dada como fresca:
 *
 *   posicao_de_2h_atras > NOW() - interval '30 minutes'                  -> true
 *   posicao_de_2h_atras > (NOW() AT TIME ZONE 'UTC') - interval '30 min' -> false
 *
 * Tolerancia pretendida x real antes da correcao:
 *   posicoes_paradas        30 min -> 3h30
 *   fila_whatsapp_travada   30 min -> 3h30
 *   sincronizacao_atrasada  26h    -> 29h
 *
 * `posicoes_paradas` era o caso grave: nasceu do defeito de 19/08, em que o
 * mapa passou dois dias mostrando anteontem, e estava incapaz de acusar
 * justamente isso. Verificacao que nunca dispara e pior que verificacao que
 * nao existe, porque parece cobertura.
 *
 * Quem mexer aqui: NAO troque por `NOW()` achando que simplifica. O
 * `scripts/vigia.sh` ja fazia a conversao certa — a divergencia entre os dois
 * foi o que escondeu isto.
 */
/**
 * Quantos passos de bloqueio estao ativos numa regua ativa — SE a escrita
 * estiver travada.
 *
 * A trava chega por PARAMETRO, e nao lida de `env` aqui dentro, e o motivo e
 * concreto: a primeira versao lia direto do ambiente, e como
 * `TRACKING_SOMENTE_LEITURA` tem padrao `false` a suite roda com ela
 * DESLIGADA. O teste que devia provar a acusacao saia pela porta dos fundos e
 * passava sem exercitar nada — a guarda cega que este projeto ja pegou tres
 * vezes por outros caminhos (byte 0x08, prefixo de rota, item de menu).
 *
 * Com o parametro, o teste liga e desliga a trava e cobre os dois lados sem
 * depender do `.env` da maquina.
 */
export async function contarBloqueioTravadoPelaMetade(escritaTravada: boolean): Promise<number> {
  // Escrita liberada: nao ha meia-chave possivel.
  if (!escritaTravada) return 0
  return contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*) AS n
    FROM dunning_steps s
    JOIN dunning_rules r ON r.id = s.dunning_rule_id AND r.tenant_id = s.tenant_id
    WHERE s.acao = 'bloquear' AND s.ativo = 1 AND r.ativo = 1
  `)
}

/**
 * Empresas que o cadastro declara em modo `api` enquanto NINGUEM esta pedindo
 * posicao a plataforma.
 *
 * ─── A segunda meia-chave do sistema ──────────────────────────────────
 *
 * `bloqueio_travado_pela_metade` (v6.8.30) resolveu isto para o bloqueio. Esta
 * e a mesma familia, na sincronizacao — e ela ja cobrou tres dias de
 * diagnostico errado.
 *
 * A intencao "esta empresa sincroniza" mora em DOIS lugares:
 *
 *   tenants.modo_operacao = 'api'   no banco, visivel na tela de Integracoes
 *   WORKER_SYNC_POSICOES = true     no `.env`, invisivel para quem usa o painel
 *
 * Ligar so o primeiro e o caso que MENTE. A tela de Integracoes diz `api`, o
 * mapa mostra a ultima posicao conhecida com cara de atual, e `ultima_sync`
 * envelhece para sempre. `sincronizacao_atrasada` dispara — corretamente, e
 * apontando para o lugar errado: quem le vai conferir credencial da
 * plataforma, e a causa esta num arquivo do servidor.
 *
 * Foi exatamente o que aconteceu de 30/08 a 02/09/2026: alarme critico vermelho
 * por tres dias, certo pelo motivo errado, ate alguem tirar a empresa do modo
 * `api` — o que calou tres alarmes de uma vez sem nada ter sido consertado.
 *
 * Desde 05/10/2026 o critico irmao exige TAMBEM que nenhuma posicao tenha sido
 * gravada na janela, e nao so `ultima_sync` velha — entao neste estado ele
 * continua disparando (nada chega mesmo), mas deixou de disparar no estado em
 * que `sync-posicoes` esta trabalhando e so o cadastro esta desligado. Esta
 * verificacao segue sendo quem da o DIAGNOSTICO: o `.env`, nao a credencial.
 *
 * ─── Por que so `sync-posicoes`, e nao os tres workers ────────────────
 *
 * `WORKER_SYNC_CADASTROS` nasce DESLIGADO de proposito: ele sobrescreve
 * cadastro com o que a plataforma informa, e o agendador o classifica entre os
 * que AGEM. Exigi-lo aqui faria a verificacao disparar numa instalacao nova e
 * correta — alarme que nao corresponde a risco, que e o que ensina a ignorar
 * os outros treze.
 *
 * `sync-posicoes` e o oposto: nasce ligado, so faz GET, e o agendador diz por
 * que ele importa mais que os outros — "e o unico cuja ausencia faz o sistema
 * MOSTRAR informacao errada em vez de apenas deixar de agir". Mapa parado tem
 * exatamente a cara de mapa atual.
 *
 * ─── Por que so um sentido ────────────────────────────────────────────
 *
 * Worker ligado sem nenhuma empresa em `api` nao e acusado: nao ha o que
 * sincronizar e ninguem esta esperando nada. Como na irma, a verificacao e
 * para o estado que MENTE, e nao para todo estado incompleto.
 *
 * A trava chega por PARAMETRO pelo motivo escrito na irma: lida de `env` aqui
 * dentro, a suite rodaria sempre com o padrao e o caso principal sairia pela
 * porta dos fundos.
 */
/**
 * Quantos dias de historico a comparacao olha para tras.
 *
 * Catorze, e nao sete: a regua tem passos em D-3, D0, D+1, D+5, D+10, D+15 e
 * D+20, entao uma janela de uma semana pegaria so parte do ciclo e chamaria de
 * anomalia o pico normal do dia seguinte.
 */
const VOLUME_JANELA_DIAS = 14

/**
 * Quantas vezes acima do pior dia recente ja e anomalia.
 *
 * Tres, e nao dois: dobrar acontece por acaso quando um vencimento cai numa
 * segunda-feira. Triplicar, nao.
 */
const VOLUME_MULTIPLO = 3

/**
 * Piso, para a comparacao nao disparar com numero pequeno.
 *
 * Sem ele, um dia com 1 ato depois de uma semana com 0 seria "infinitas vezes
 * acima" — e o alarme tocaria toda vez que o sistema fizesse a primeira coisa
 * depois de um feriado. Dez e o menor numero que ja constrange alguem a olhar.
 */
const VOLUME_PISO = 10

/**
 * Atos que ALCANCARAM O CLIENTE hoje, se forem muito acima do normal recente.
 *
 * ─── O estado que isto acusa ──────────────────────────────────────────
 *
 * Entre 30/08 e 01/09/2026 sairam 32 cobrancas reais e 24 e-mails sobre um
 * preco que um script de simulacao tinha inventado. **Ninguem percebeu por
 * tres dias**, e quem percebeu foi a propria empresa cobrada — que avisou a
 * base de que aquilo era golpe.
 *
 * Nenhuma das quatorze verificacoes existentes podia pegar isso, e o motivo e
 * estrutural: elas medem estado QUEBRADO, e ali nada estava quebrado. A
 * emissao funcionou, o gateway aceitou, o e-mail saiu. Era **ato certo sobre
 * dado errado** — e a unica pista era o VOLUME.
 *
 * ─── Por que so o que alcanca o cliente ───────────────────────────────
 *
 * Criar mil faturas e reversivel com um UPDATE. Mandar mil e-mails nao se
 * desfaz. Contar os dois juntos faria o alarme tocar por trabalho interno e
 * ensinaria a ignora-lo — e ele existe para o dia em que o irreversivel
 * dispara sozinho.
 *
 * ─── Por que comparado, e nao um teto fixo ────────────────────────────
 *
 * Um teto fixo ("mais de 50 por dia") estaria errado nos dois sentidos: baixo
 * demais para uma empresa com mil clientes, alto demais para uma com dez. O
 * normal de cada instalacao e o que ela mesma fez nos ultimos dias.
 *
 * ─── O primeiro dia de verdade vai disparar, e esta certo ─────────────
 *
 * Quando a regua for ligada, ela falara com dezenas de clientes num dia depois
 * de uma semana de zero — e isto vai acusar. Nao e falso positivo: o dia em
 * que o sistema comeca a falar com a base e exatamente o dia em que alguem
 * deveria confirmar que era para falar. Dispara uma vez e some.
 */
export async function contarAtosEmVolumeAnomalo(alcancam: string[]): Promise<number> {
  if (alcancam.length === 0) return 0
  const linhas = await prisma.$queryRaw<Array<{ n: bigint }>>`
    WITH por_dia AS (
      SELECT tenant_id,
             -- criado_em ja e naive em UTC, como toda coluna de data deste
             -- banco. Um AT TIME ZONE aqui converteria DE NOVO e jogaria o
             -- corte do dia para outro horario — a armadilha dos tres relogios.
             criado_em::date AS dia,
             COUNT(*) AS atos
        FROM atos_do_sistema
       WHERE ok = true
         AND ato = ANY(${alcancam})
         AND criado_em > (NOW() AT TIME ZONE 'UTC') - (${VOLUME_JANELA_DIAS} || ' days')::interval
       GROUP BY 1, 2
    ),
    hoje AS (
      SELECT tenant_id, atos FROM por_dia
       WHERE dia = (NOW() AT TIME ZONE 'UTC')::date
    ),
    antes AS (
      -- O PIOR dia anterior, e nao a media: a media de treze zeros com um pico
      -- fica perto de zero, e ai qualquer dia normal viraria anomalia.
      SELECT tenant_id, MAX(atos) AS pico FROM por_dia
       WHERE dia < (NOW() AT TIME ZONE 'UTC')::date
       GROUP BY 1
    )
    SELECT COUNT(*) AS n
      FROM hoje h
      LEFT JOIN antes a ON a.tenant_id = h.tenant_id
     WHERE h.atos >= ${VOLUME_PISO}
       AND h.atos > COALESCE(a.pico, 0) * ${VOLUME_MULTIPLO}
  `
  return contarUm(Promise.resolve(linhas))
}

export async function contarSincronizacaoPrometidaEDesligada(posicoesLigado: boolean): Promise<number> {
  // Alguem esta pedindo posicao: a promessa do cadastro esta sendo cumprida.
  if (posicoesLigado) return 0
  return contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*) AS n
    FROM tenants
    WHERE modo_operacao = 'api' AND status = 'ativo'
  `)
}

/**
 * Dias de antecedencia com que a cobranca sem meio de pagamento e acusada.
 *
 * A janela natural da regua nao serve para alertar: o primeiro passo e D-3, e
 * uma verificacao que so acusasse dentro da janela avisaria no MESMO dia em
 * que a mensagem errada sairia — tarde demais para emitir a cobranca que
 * falta. A emissao anda devagar de proposito (o WAF do gateway corta a rodada
 * no primeiro 403, e ela retoma so na rodada seguinte), entao uma fila de
 * dezenas leva DIAS para vazar. Dez dias sao o menor prazo em que da para
 * fazer alguma coisa a respeito.
 */
export const ANTECEDENCIA_SEM_COMO_PAGAR_DIAS = 10

/**
 * Faturas que a regua VAI cobrar e que ninguem consegue pagar.
 *
 * ─── O estado que isto acusa ─────────────────────────────────────────
 *
 * A fatura existe, aparece na tela, entra no total do mes — e nao tem cobranca
 * no gateway. A pagina publica que a mensagem da regua manda abrir responde
 * sem PIX, sem boleto e sem linha digitavel.
 *
 * Desde 31/08/2026 a regua RECUSA cobrar essas faturas (ver `temComoPagar` em
 * `dunning.worker.ts`), e e justamente por isso que esta verificacao precisa
 * existir: com a recusa, o defeito deixou de chegar ao cliente e passou a nao
 * chegar a NINGUEM. A rodada relata menos passos, o que se parece com um dia
 * de pouco movimento. **Trocar "o cliente recebe promessa falsa" por "ninguem
 * fica sabendo" nao seria conserto, seria mudanca de esconderijo.**
 *
 * ─── Por que `aviso` e nao `critico` ─────────────────────────────────
 *
 * Nao ha crenca falsa em lugar nenhum depois da recusa, e ha caminho de volta
 * automatico: `emitir-cobrancas` roda todo dia e vai preenchendo a fila. O que
 * se perde e tempo, e o alerta existe para dar tempo — por isso a antecedencia
 * acima. Fatura que a regua ainda nao alcanca nao e acusada: ela tem semanas
 * para ser emitida, e acusa-la todo dia ensinaria a ignorar o alerta.
 *
 * Empresa com a regua DESLIGADA nao conta, pelo mesmo motivo de
 * `bloqueio_travado_pela_metade`: sem regua ativa ninguem sera cobrado, e nao
 * ha promessa a cumprir.
 */
/**
 * Faturas que o gateway NUNCA vai aceitar, por causa do cadastro do cliente.
 *
 * ─── Por que nao e uma consulta SQL, como as vizinhas ─────────────────
 *
 * O criterio inclui o DIGITO VERIFICADOR, e ele nao se escreve em SQL sem
 * reimplementar a conta — que e exatamente o que nao pode divergir. A regra
 * vem de `core/documento.ts`, a MESMA que a emissao usa para nao gastar
 * requisicao com elas (`separarAsQueNaoPodemSair`). Se as duas discordassem, o
 * alarme apontaria faturas que saem, ou ficaria mudo sobre as que nao saem.
 *
 * O volume permite: sao as faturas em aberto de uma empresa, nao a tabela toda.
 *
 * ─── A mesma isencao da emissao ───────────────────────────────────────
 *
 * Cliente que ja tem `provider_customer_id` nao conta, mesmo com documento
 * ruim: o pagador ja existe no gateway e o documento nao e reenviado. Sem esta
 * linha o vigia acusaria cobranca que o gateway aceita — e alarme que nao
 * corresponde a risco e o que ensina a ignorar os outros doze.
 */
export async function contarFaturasBloqueadasPeloCadastro(): Promise<number> {
  const pendentes = await prisma.invoices.findMany({
    where: {
      status: { in: ['pendente', 'atrasado'] },
      client_id: { not: null },
      OR: [{ provider_id: null }, { provider_id: '' }],
    },
    select: { client_id: true },
  })
  if (pendentes.length === 0) return 0

  const ids = [...new Set(pendentes.map((f) => f.client_id).filter((x): x is bigint => x !== null))]
  const clientes = await prisma.clients.findMany({
    where: { id: { in: ids } },
    select: { id: true, cpf_cnpj: true, provider_customer_id: true },
  })
  const bloqueado = new Map(
    clientes.map((c) => [
      c.id.toString(),
      !c.provider_customer_id && motivoQueOGatewayRecusa(c.cpf_cnpj) !== null,
    ])
  )

  return pendentes.filter((f) => f.client_id && bloqueado.get(f.client_id.toString())).length
}

export async function contarCobrancaSemComoPagar(): Promise<number> {
  return contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*) AS n
    FROM invoices i
    WHERE i.status IN ('pendente', 'atrasado')
      AND i.client_id IS NOT NULL
      -- A mesma lista de temComoPagar (dunning.worker.ts), do lado do banco. As
      -- duas precisam concordar: aqui ela decide o alarme, la a cobranca.
      AND COALESCE(NULLIF(TRIM(i.provider_id), ''), NULLIF(TRIM(i.link_boleto), ''),
                   NULLIF(TRIM(i.linha_digitavel), ''), NULLIF(TRIM(i.qr_code), ''),
                   NULLIF(TRIM(i.pdf), '')) IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM payment_links pl
        WHERE pl.invoice_id = i.id AND pl.tenant_id = i.tenant_id AND pl.status = 'ativo'
      )
      -- So o que a regua ATIVA daquela empresa vai alcancar, com antecedencia.
      AND EXISTS (
        SELECT 1
        FROM dunning_steps s
        JOIN dunning_rules r ON r.id = s.dunning_rule_id AND r.tenant_id = s.tenant_id
        WHERE s.tenant_id = i.tenant_id AND s.ativo = 1 AND r.ativo = 1
          AND i.vencimento >= CURRENT_DATE - s.dias_offset
          -- O ::int nao e enfeite: o Prisma liga o parametro como BIGINT, e
          -- a soma date + bigint nao existe no PostgreSQL — a verificacao
          -- inteira estourava. Pego pelo teste, antes de virar alarme quebrado.
          AND i.vencimento <= CURRENT_DATE - s.dias_offset + (${ANTECEDENCIA_SEM_COMO_PAGAR_DIAS})::int
      )
  `)
}

const VERIFICACOES: Verificacao[] = [
  {
    nome: 'rastreador_instalado_sem_veiculo',
    gravidade: 'critico',
    // O defeito de 20/08: 403 rastreadores `instalado` e UMA montagem gravada.
    // A tela "Montar Veiculo" mostrava 1 de 403 e parecia nao carregar.
    //
    // A pergunta e feita pelo lado do RASTREADOR, e nao do veiculo, e a
    // diferenca importa. Veiculo cadastrado antes de instalar o aparelho e
    // operacao normal — perguntar dali acusaria trabalho em andamento todo dia.
    // Ja rastreador marcado como INSTALADO sem estar montado em lugar nenhum e
    // contradicao: alguem disse que ele esta em campo e o sistema nao sabe
    // onde. Nao ha estado legitimo em que isso seja verdade.
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM devices d
        WHERE d.status = 'instalado'
          AND NOT EXISTS (
            SELECT 1 FROM device_assignments da
            WHERE da.device_id = d.id AND da.tenant_id = d.tenant_id AND da.status = 'ativo'
          )
      `),
    detalhe: (n) =>
      `${n} rastreador(es) marcado(s) como instalado sem montagem ativa — o sistema nao sabe ` +
      `em que veiculo eles estao. Rode a sincronizacao de cadastros ou confira Montar Veiculo.`,
  },
  {
    nome: 'ordem_de_servico_sem_dono_no_celular',
    gravidade: 'aviso',
    // O defeito de 29/09/2026, achado rodando o roteiro operacional na empresa
    // de teste: a ordem foi atribuida ao instalador 18, e o tecnico logado
    // nunca a viu. A lista dele nao trazia, e a conferencia de transmissao
    // respondia 404.
    //
    // Nada estava quebrado. INSTALADOR e um cadastro; quem abre a ordem no
    // celular e um LOGIN. Os dois so se encontram por `installers.user_id`, e
    // atribuir a um cadastro sem esse vinculo produz uma ordem que pessoa
    // nenhuma consegue abrir. A tela deixa atribuir e nao avisa; o escopo do
    // tecnico, corretamente, esconde o que nao e dele. As duas metades
    // certas, e o trabalho parado.
    //
    // MEDIDO EM 29/09/2026: 8 instaladores sem login em producao, e a empresa
    // 2 — a que de fato opera — com os TRES sem nenhum. Nao ha usuario de
    // perfil instalador ali para vincular: criar o acesso e decisao de quem
    // manda na empresa, e nao conserto de banco.
    //
    // POR QUE AVISO, E NAO CRITICO, e por que a pergunta e feita pelo lado da
    // ORDEM: cadastro de instalador sem login e legitimo — ha quem registre o
    // tecnico so para relatorio e agenda, sem dar acesso ao sistema. O
    // problema nasce no instante em que uma ORDEM ABERTA e entregue a ele.
    // Perguntar pelo lado do cadastro acusaria empresa nenhuma errada todo
    // dia, e o alarme seria desligado ([[alarme-repetido-desliga-o-verdadeiro]]).
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM service_orders so
        JOIN installers i ON i.id = so.installer_id AND i.tenant_id = so.tenant_id
        WHERE i.user_id IS NULL
          -- Ordem ja encerrada nao tem trabalho parado: alguem a fechou pelo
          -- painel, e cobrar acesso de celular agora seria acusar o passado.
          AND so.status NOT IN ('concluida', 'cancelada')
      `),
    detalhe: (n) =>
      `${n} ordem(ns) de servico aberta(s) atribuida(s) a instalador SEM LOGIN — nenhum tecnico ` +
      `consegue abrir no celular, e a tela nao avisa. Em Instaladores, vincule o cadastro a um ` +
      `usuario de perfil instalador (ou crie o acesso em Usuarios); enquanto isso, a ordem so anda ` +
      `pelo painel.`,
  },
  {
    nome: 'fila_whatsapp_travada',
    gravidade: 'critico',
    // O defeito de 19/08: a fila recebia mensagem da regua, do NPS e da agenda,
    // e ninguem lia. Tres meses.
    // So conta empresa que TEM integracao ativa, e a razao e a regra que este
    // arquivo inteiro segue: alerta que quem recebe nao pode resolver vira
    // alerta que ninguem le.
    //
    // Mensagem enfileirada para empresa SEM integracao nao e "o consumidor
    // parou" — e configuracao que nunca existiu. Ficaria acusando todo dia,
    // para sempre, sem acao possivel, e em pouco tempo o alerta inteiro
    // perderia credibilidade. Isso apareceu ao rodar contra a base de teste:
    // 527 mensagens presas, nenhuma com para onde ir.
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM whatsapp_queue q
        WHERE q.status = 'pendente'
          AND (q.proxima_tentativa IS NULL OR q.proxima_tentativa < (NOW() AT TIME ZONE 'UTC'))
          AND q.created_at < (NOW() AT TIME ZONE 'UTC') - (${FILA_TOLERANCIA_MIN} || ' minutes')::interval
          AND EXISTS (
            SELECT 1 FROM tenant_integrations i
            WHERE i.tenant_id = q.tenant_id AND i.tipo = 'whatsapp' AND i.status = 'ativo'
          )
      `),
    detalhe: (n) =>
      `${n} mensagem(ns) esperando ha mais de ${FILA_TOLERANCIA_MIN} min em empresa COM integracao ativa. ` +
      `O consumidor da fila parou — confira o job fila-whatsapp.`,
  },
  {
    /**
     * Empresa em API SEM credencial da plataforma: cadastro pela metade.
     *
     * Nasceu junto com o padrao "empresa nova opera em API" (01/10/2026). Sem
     * esta separacao, toda empresa recem-cadastrada cairia no critico
     * `sincronizacao_atrasada` — que manda conferir o job e a credencial, e o
     * job esta certo: o que falta e o endereco da plataforma. Alarme critico
     * que repete com diagnostico errado e como nenhum: ensina a ignorar a
     * lista inteira.
     */
    nome: 'empresa_em_api_sem_plataforma',
    gravidade: 'aviso',
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM tenants
        WHERE modo_operacao = 'api' AND status = 'ativo'
          AND (api_url IS NULL OR api_url = '')
      `),
    detalhe: (n) =>
      `${n} empresa(s) em modo API sem o endereco da plataforma cadastrado. ` +
      `Elas nao sincronizam nada ate alguem preencher URL, usuario e senha em Empresa > Plataforma de Rastreamento.`,
  },
  {
    nome: 'sincronizacao_atrasada',
    gravidade: 'critico',
    /**
     * A empresa em modo API esta recebendo ALGUMA coisa da plataforma?
     *
     * ─── Por que isto nao pergunta mais por `ultima_sync` ─────────────
     *
     * Ate 05/10/2026 a conta era `tenants.ultima_sync` mais velha que 26h. Quem
     * escreve essa coluna e o `sync-cadastros` — e ele nasce DESLIGADO de
     * proposito, por ser o unico job que sobrescreve cadastro com o que a
     * plataforma informa. Ou seja: a coluna nao podia avancar sozinha, e o
     * critico ficou VERMELHO POR CONSTRUCAO.
     *
     * Medido em producao em 05/10/2026, no dia em que isto foi trocado: as tres
     * empresas acusadas (2, 63, 65) estavam com posicao gravada ha MINUTOS pelo
     * `sync-posicoes`. Nada estava quebrado. O unico critico do vigia era falso,
     * e `WORKER_SYNC_CADASTROS=false` no `.env` da VPS garantia que continuasse.
     *
     * Alarme que nao pode voltar ao verde nao adiciona ruido: ele desliga a
     * leitura das outras vinte verificacoes. E a mesma licao de 30/08 a
     * 02/09/2026, quando este nome exato ficou vermelho tres dias e o "conserto"
     * foi tirar a empresa do modo `api` — calando TRES alarmes sem consertar
     * nada. Ver `sincronizacao-prometida-e-desligada.test.ts`.
     *
     * ─── O que ela pergunta agora ─────────────────────────────────────
     *
     * Vale como sincronizacao viva QUALQUER das duas pontas: `ultima_sync`
     * recente (alguem rodou o cadastro, pelo job ou pelo botao de
     * Sincronizacao) OU posicao gravada na janela (o `sync-posicoes`, que nasce
     * ligado e so faz GET). So e vermelho quem nao tem NENHUMA das duas — que e
     * a assinatura de credencial morta ou plataforma fora do ar, o diagnostico
     * que o texto sempre prometeu.
     *
     * ─── Por que exige veiculo ativo ──────────────────────────────────
     *
     * Sem esse filtro, empresa recem-cadastrada em modo API — que desde
     * 01/10/2026 e o PADRAO de quem contrata — nasceria critica no primeiro dia,
     * antes de ter um veiculo sequer. Alarme que nao corresponde a risco e
     * exatamente o que esta verificacao acabou de parar de ser. Mesmo criterio
     * de `empresa_em_api_sem_plataforma` e de `rastreador_calado`.
     *
     * ─── Por que nao duplica `posicoes_paradas` ───────────────────────
     *
     * Aquela e AVISO em 30 minutos, e serve para avisar cedo; esta e CRITICO em
     * 26 horas, e so sobra quando o dia inteiro passou sem ninguem agir. Degrau
     * de gravidade sobre a mesma evidencia, e nao dois criticos contando o
     * mesmo problema — a conta do placar continua honesta.
     */
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM tenants t
        WHERE t.modo_operacao = 'api'
          AND t.status = 'ativo'
          AND t.api_url IS NOT NULL AND t.api_url <> ''
          -- Tem o que reportar: empresa sem veiculo ativo nao prova nada sobre
          -- a plataforma, e acusa-la seria alarme do primeiro dia.
          AND EXISTS (
            SELECT 1 FROM vehicles v WHERE v.tenant_id = t.id AND v.status = 'ativo'
          )
          AND (t.ultima_sync IS NULL OR t.ultima_sync < (NOW() AT TIME ZONE 'UTC') - (${SYNC_TOLERANCIA_HORAS} || ' hours')::interval)
          AND NOT EXISTS (
            SELECT 1 FROM last_positions p
            WHERE p.tenant_id = t.id
              AND p.updated_at > (NOW() AT TIME ZONE 'UTC') - (${SYNC_TOLERANCIA_HORAS} || ' hours')::interval
          )
      `),
    detalhe: (n) =>
      `${n} empresa(s) em modo API com veiculo ativo e SEM nada vindo da plataforma ha mais de ` +
      `${SYNC_TOLERANCIA_HORAS}h — nem cadastro sincronizado, nem uma posicao gravada. ` +
      `A credencial da plataforma e o primeiro lugar a olhar (Empresa > Plataforma de Rastreamento): ` +
      `senha trocada e usuario removido param tudo de uma vez. Se a credencial vale, confira o job ` +
      `sync-posicoes em Observabilidade. O mapa dessas empresas esta mostrando o passado.`,
  },
  {
    nome: 'certificado_de_gateway_vencendo',
    gravidade: 'aviso',
    /**
     * O certificado do Banco Inter vale 1 ANO e nao renova no lugar: vencido,
     * exige gerar aplicacao nova no Internet Banking. A Cora tem certificado
     * por ambiente, com o mesmo prazo.
     *
     * Ou seja: a cobranca para num dia futuro **sem ninguem ter mexido em
     * nada**. E a pior forma de defeito catalogada aqui — o sintoma e "parou",
     * sem causa, e a investigacao comeca procurando o que mudou quando nada
     * mudou. Pior ainda: certificado vencido falha no handshake TLS e aparece
     * como "socket hang up", que nao parece problema de credencial.
     *
     * `aviso` e nao `critico` de proposito: enquanto ha prazo, nada esta
     * quebrado, e derrubar a rota de saude por isso acordaria alguem sem
     * motivo. O que se ganha e TEMPO de agendar o acesso ao banco.
     */
    contar: async () => (await certificadosVencendo()).length,
    detalhe: (n) =>
      `${n} certificado(s) de gateway vencem em ate ${DIAS_DE_AVISO} dias (ou ja venceram). ` +
      `O do Banco Inter NAO renova no lugar: e preciso gerar nova aplicacao no Internet Banking. ` +
      `Confira o log 'certificado_ilegivel' tambem — PEM colado pela metade nao entra nesta conta.`,
  },
  {
    nome: 'empresa_sem_smtp',
    gravidade: 'aviso',
    /**
     * Empresa com cliente e SEM servidor de e-mail configurado.
     *
     * ─── Por que isto e uma verificacao, e nao um detalhe de cadastro ──
     * Porque o sistema PROMETE e-mail. `envio-da-cobranca.ts` diz, na regra
     * comercial escrita em codigo: "E-MAIL SEMPRE, e sem custo". A regua de
     * cobranca, o NPS, o link de assinatura de contrato e a indicacao dependem
     * do mesmo canal.
     *
     * Sem SMTP nada disso sai — e nao sai EM SILENCIO, porque falha de envio
     * nunca derruba a operacao que a originou (e nao deve derrubar mesmo: a
     * cobranca existe no gateway e pode ser paga). O resultado e um sistema que
     * parece inteiro e no qual o cliente final nunca e avisado de nada.
     *
     * Conferido em 25/08/2026 na producao: NENHUMA das duas empresas tinha
     * linha `smtp`, `whatsapp_history` estava em zero e a fila nunca recebeu
     * uma mensagem. O ERP de cobranca nunca falou com um cliente.
     *
     * ─── Por que so empresa COM cliente ───────────────────────────────
     * Mesma regra que `fila_whatsapp_travada` segue: alerta que quem recebe
     * nao pode resolver vira alerta que ninguem le. Empresa recem-criada, ou
     * sandbox sem cliente nenhum, nao tem a quem escrever — cobra-la de SMTP
     * seria acusar todo dia uma coisa que nao e problema.
     *
     * `aviso` e nao `critico`: falta configuracao, nao ha invariante
     * quebrada, e derrubar a rota de saude por um campo em branco acordaria
     * alguem que so pode agir no horario comercial.
     */
    contar: () => {
      // Havendo servidor da plataforma, NENHUMA empresa esta sem e-mail: quem
      // nao cadastrou o proprio usa o dela (email-service.configDaPlataforma).
      // Sem esta saida, a verificacao acusaria todas as empresas para sempre,
      // e um alerta que nunca zera e um alerta que se aprende a ignorar —
      // levando as outras seis junto.
      if (configDaPlataforma()) return Promise.resolve(0)
      return contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM tenants t
        WHERE t.status = 'ativo'
          AND EXISTS (SELECT 1 FROM clients c WHERE c.tenant_id = t.id AND c.status = 'ativo')
          AND NOT EXISTS (
            SELECT 1 FROM tenant_integrations i
            WHERE i.tenant_id = t.id AND i.tipo = 'smtp' AND i.status = 'ativo'
          )
      `)
    },
    detalhe: (n) =>
      `${n} empresa(s) com cliente e sem SMTP ativo. A emissao de cobranca promete e-mail SEMPRE ` +
      `e a regua depende dele: sem servidor de e-mail o cliente final nunca e avisado, e nada ` +
      `no caminho acusa isso. Resolve-se de duas formas: SMTP_HOST/USER/PASS no .env do servidor, ` +
      `que vale para TODAS as empresas de uma vez, ou Integracoes > SMTP em cada uma.`,
  },
  {
    nome: 'integracao_ativa_incompleta',
    gravidade: 'aviso',
    /**
     * Integracao marcada como ATIVA que nao tem como funcionar.
     *
     * `status = 'ativo'` e escolha de quem cadastrou; nao prova que os campos
     * obrigatorios foram preenchidos. Uma linha ativa sem credencial e uma
     * linha ativa funcionando sao IDENTICAS para quem olha a lista — foi o que
     * enganou a auditoria de 24/08/2026 e o que a coluna `completa` da tela
     * passou a resolver. Aqui a mesma pergunta e feita sozinha, todo dia, sem
     * depender de alguem abrir a tela.
     *
     * O criterio NAO e reescrito aqui: vem de `diagnosticarIntegracao`, que
     * vive ao lado de quem monta o cliente. Duas copias divergiriam no
     * primeiro campo novo — e a copia errada e justamente a que da o alarme
     * falso.
     *
     * Tipo que o diagnostico nao modela devolve `completa: null` e NAO entra
     * na conta. Chutar "incompleta" para o que nao se sabe avaliar poria
     * alerta vermelho numa integracao talvez perfeita.
     */
    contar: async () => {
      const linhas = await prisma.tenant_integrations.findMany({
        where: { status: 'ativo' },
        select: {
          tipo: true, url: true, usuario: true,
          api_key: true, token: true, senha: true, config_extra: true,
        },
      })
      return linhas.filter((l) => diagnosticarIntegracao(l).completa === false).length
    },
    detalhe: (n) =>
      `${n} integracao(oes) marcada(s) como ATIVA sem os campos obrigatorios. Ela aparece ` +
      `configurada na tela e nao envia nada. Abra Integracoes e veja a coluna que diz o que falta.`,
  },
  {
    nome: 'email_nao_autentica',
    gravidade: 'aviso',
    /**
     * O servidor de e-mail esta cadastrado, completo — e recusando a conexao.
     *
     * As duas verificacoes acima enxergam AUSENCIA: empresa sem servidor, e
     * campo obrigatorio em branco. Nenhuma delas ve o caso que aparece depois
     * que o sistema ja esta funcionando — senha trocada no provedor, conta
     * suspensa, IP bloqueado por reputacao, ou simplesmente `secure` marcado na
     * porta errada. Nesse estado a tela diz "configurado", as duas guardas
     * ficam em zero, e nenhum e-mail sai.
     *
     * Uma conexao por SERVIDOR distinto, uma vez por dia. Ver
     * `workers/conferir-email.ts` para as duas decisoes e o ponto cego.
     *
     * `aviso`, e nao `critico`: nada esta corrompido e ninguem resolve isto de
     * madrugada — a acao e falar com o provedor. Mesmo criterio do certificado
     * de gateway vencendo.
     */
    contar: () => servidoresDeEmailQuebrados(),
    detalhe: (n) =>
      `${n} servidor(es) de e-mail recusando a conexao. As empresas que dependem dele nao ` +
      `estao avisando ninguem — e nada mais no sistema acusa isso, porque falha de envio nao ` +
      `derruba a operacao. Procure 'email_nao_autentica' no log para o motivo que o servidor deu.`,
  },
  {
    nome: 'webhook_de_cobranca_mudo',
    gravidade: 'critico',
    /**
     * O gateway de pagamento parou de nos avisar quando alguem paga.
     *
     * Achado em 30/08/2026 na conta do Asaas desta instalacao:
     * `enabled: false, interrupted: true`. O gateway tinha desistido de
     * entregar em algum momento e ficado desligado desde entao.
     *
     * **E um estado que MENTE**, na mesma familia de
     * `bloqueio_travado_pela_metade`: a empresa acredita que a baixa acontece
     * sozinha, o cliente paga, e a fatura fica pendente para sempre — com a
     * regua perseguindo quem ja pagou. Nao ha erro em lugar nenhum porque nao
     * ha nem requisicao: o silencio E o defeito.
     *
     * `critico` por isso, e nao por urgencia de madrugada: e dinheiro que
     * entrou e o sistema nao viu, e cada dia parado e mais cliente cobrado
     * indevidamente.
     *
     * Nao confunda com "nao consegui verificar": gateway que nao sabe
     * responder entra em `naoVerificaveis` e NAO conta aqui. Somar os dois
     * repetiria o defeito que este mesmo dia corrigiu na sincronizacao, onde
     * "recusado" e "vazio" tinham a mesma cara.
     *
     * Uma consulta por dia. Ver `workers/conferir-webhook-de-cobranca.ts`.
     */
    contar: () => webhooksDeCobrancaMudos(),
    detalhe: (n) =>
      `${n} gateway(s) de cobranca nao vao avisar quando o cliente pagar. A fatura fica ` +
      `pendente para sempre e a regua continua cobrando quem ja pagou. Procure ` +
      `'webhook_de_cobranca_mudo' no log para o motivo, e reative a notificacao no painel do ` +
      `gateway — testar o nosso endpoint nao resolve, porque o que esta desligado e o remetente.`,
  },
  {
    nome: 'cobranca_sem_como_pagar',
    gravidade: 'aviso',
    /**
     * Medido em 31/08/2026 na empresa 2: 92 faturas pendentes, **63 sem
     * cobranca nenhuma no gateway**, todas vencendo em 10/09 — com a regua
     * programada para o primeiro toque em 07/09. Duas delas nunca seriam
     * emitidas: o Asaas recusava por CPF/CNPJ ausente e invalido, todo dia.
     */
    contar: () => contarCobrancaSemComoPagar(),
    detalhe: (n) =>
      `${n} fatura(s) que a regua vai cobrar nos proximos ${ANTECEDENCIA_SEM_COMO_PAGAR_DIAS} dias nao tem PIX, ` +
      `boleto nem linha digitavel: a pagina do cliente abre sem forma de pagamento, e por isso a regua ` +
      `NAO as esta cobrando. Confira o log de 'cobrancas_emitidas' — recusa por CPF/CNPJ do cliente nao se ` +
      `resolve sozinha e precisa de correcao no cadastro; o resto sai na rodada diaria de emitir-cobrancas.`,
  },
  {
    nome: 'cobranca_bloqueada_pelo_cadastro',
    gravidade: 'aviso',
    /**
     * A fatura nao sai, e ESPERAR nao resolve.
     *
     * Irma de `cobranca_sem_como_pagar`, e a diferenca entre as duas e a acao.
     * Aquela conta fatura que ainda nao foi emitida — a maioria sai sozinha na
     * rodada diaria, e o alarme e sobre o PRAZO. Esta conta a que o gateway
     * recusa por causa do documento do cliente: **nenhuma rodada futura
     * resolve**, e sem alguem corrigir o cadastro ela fica parada para sempre.
     *
     * Medido em 31/08/2026 na empresa 2: das 68 faturas sem cobranca, OITO
     * tinham cliente com documento que o Asaas recusa — seis com o campo vazio,
     * duas com o digito verificador errado. Ate aquele dia elas eram tentadas
     * todo dia e a falha se misturava, no mesmo agregado, com as recusas
     * temporarias. Nada dizia que aquelas oito eram diferentes.
     *
     * Por que existe mesmo com a emissao ja pulando essas faturas: pular impede
     * o desperdicio, e nao avisa ninguem. Sem esta verificacao, a fatura sai da
     * fila em silencio e o efeito e o mesmo de antes — dinheiro que nao entra
     * sem que nada acuse.
     *
     * `aviso`, e nao critico: nenhum estado MENTE aqui. A fatura aparece como
     * pendente e ela esta pendente mesmo. O que falta e alguem saber por que.
     */
    contar: () => contarFaturasBloqueadasPeloCadastro(),
    detalhe: (n) =>
      `${n} fatura(s) nao podem ser cobradas enquanto o CPF/CNPJ do cliente nao for corrigido: ` +
      `o gateway recusa documento ausente ou com digito verificador errado, e a recusa e ` +
      `PERMANENTE — nenhuma rodada futura resolve. A emissao ja parou de gastar requisicao com ` +
      `elas; procure 'emissao_impedida_pelo_cadastro' no log para o numero de cada fatura, e ` +
      `corrija o cadastro do cliente.`,
  },
  {
    nome: 'posicoes_paradas',
    gravidade: 'aviso',
    // O defeito de 19/08: o mapa passou dois dias mostrando onde os veiculos
    // estavam anteontem. Mapa parado tem a mesma cara de mapa atual.
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM tenants t
        WHERE t.modo_operacao = 'api'
          AND EXISTS (SELECT 1 FROM last_positions p WHERE p.tenant_id = t.id)
          AND NOT EXISTS (
            SELECT 1 FROM last_positions p
            WHERE p.tenant_id = t.id
              AND p.updated_at > (NOW() AT TIME ZONE 'UTC') - (${POSICOES_TOLERANCIA_MIN} || ' minutes')::interval
          )
      `),
    detalhe: (n) =>
      `${n} empresa(s) sem nenhuma posicao nova ha mais de ${POSICOES_TOLERANCIA_MIN} min. ` +
      `O mapa esta mostrando o passado sem avisar quem olha.`,
  },
  {
    nome: 'rastreador_calado',
    /**
     * `aviso`, e nao `critico`: nada esta corrompido, o resto do sistema
     * funciona, e ninguem vai a campo trocar rastreador de madrugada. A acao
     * e abrir uma OS de manutencao. Mesmo criterio de `posicoes_paradas` e do
     * certificado vencendo.
     */
    gravidade: 'aviso',
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM last_positions p
        JOIN vehicles v ON v.id = p.vehicle_id AND v.tenant_id = p.tenant_id
        JOIN tenants t ON t.id = p.tenant_id
        -- Empresa em modo manual nao tem plataforma alimentando posicao, e
        -- empresa suspensa deixa de ser sincronizada: nos dois casos o dado
        -- envelhece por desenho, e acusar seria alarme que nunca zera.
        WHERE t.modo_operacao = 'api'
          AND t.status = 'ativo'
          -- O CRUZAMENTO COM O VEICULO, que e o que separa defeito de
          -- cadastro: equipamento retirado, contrato encerrado ou veiculo
          -- vendido para de reportar de proposito. Sem isto, cada baixa
          -- viraria um alerta permanente e a lista so cresceria.
          --
          -- Aviso de quem mediu: em 27/08/2026 os 400 veiculos estavam TODOS
          -- como ativo, entao este filtro nao tirava nenhum dos 54. Ele
          -- protege o futuro, e nao o presente — e enquanto ninguem inativar
          -- veiculo nenhum, a lista vai continuar contando equipamento que
          -- talvez ja nao exista.
          AND v.status = 'ativo'
          AND (
            p.data_hora IS NULL
            -- data_hora e a hora do APARELHO, nao a da nossa gravacao;
            -- usar updated_at aqui devolveria zero para sempre.
            OR p.data_hora <= (NOW() AT TIME ZONE 'UTC') - (${RASTREADORES_CALADOS_DIAS} || ' days')::interval
          )
      `),
    detalhe: (n) =>
      `${n} rastreador(es) de veiculo ativo sem reportar ha mais de ${RASTREADORES_CALADOS_DIAS} dias. ` +
      `O mapa mostra a ultima posicao conhecida deles como se fosse atual. ` +
      `Confira em Rastreamento > Mapa/Posicoes, coluna ULTIMA POSICAO: ou o equipamento ` +
      `parou (abrir OS de manutencao) ou o veiculo saiu de operacao e o cadastro nao acompanhou.`,
  },
  {
    nome: 'escrita_na_plataforma_perdida',
    /**
     * `aviso`: nada esta corrompido e o resto do sistema funciona. Mas a acao
     * e humana e nao pode esperar, porque o desfecho tipico e um cliente que
     * PAGOU e continua sem ver o proprio veiculo.
     *
     * ─── Por que esta verificacao existe ──────────────────────────────
     * `fila_de_sincronizacao` (27/08/2026) insiste sozinha com a plataforma
     * quando ela cai. Depois de 5 tentativas com backoff, ela desiste e marca
     * a linha como `erro`.
     *
     * Sem esta verificacao, essa desistencia seria SILENCIOSA — uma linha num
     * `logger.warn` que ninguem le e uma tabela que ninguem abre. A fila teria
     * trocado "a escrita se perde no log" por "a escrita se perde na fila",
     * que e o mesmo defeito num lugar mais arrumado.
     *
     * Conta so o que desistiu de vez. Item ainda pendente, mesmo com quatro
     * falhas, e a fila funcionando: e para isso que o backoff existe.
     */
    gravidade: 'aviso',
    contar: () =>
      contarUm(prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n
        FROM fila_de_sincronizacao
        WHERE status = 'erro'
          -- Janela de sete dias: sem ela o numero so cresce, e alarme que
          -- nunca zera e alarme que se aprende a ignorar — junto com os
          -- outros nove, que e o estrago real.
          AND updated_at > (NOW() AT TIME ZONE 'UTC') - INTERVAL '7 days'
      `),
    detalhe: (n) =>
      `${n} escrita(s) na plataforma dadas por perdidas nos ultimos 7 dias, depois de esgotar as ` +
      `tentativas. O caso que mais dói: cliente que pagou e continua suspenso. ` +
      `Confira em fila_de_sincronizacao (status='erro'): a coluna 'erro' tem o motivo que a plataforma deu, ` +
      `e 'operacao' + 'alvo' dizem o que precisa ser refeito a mao.`,
  },
  {
    nome: 'bloqueio_travado_pela_metade',
    /**
     * `critico`: a empresa acredita que suspendeu quem nao paga, e a pessoa
     * segue com o rastreamento inteiro. Nao ha erro em lugar nenhum — a regua
     * roda, o passo executa, `dunning_executions` grava, e a tela mostra uma
     * execucao. So que na plataforma nao acontece nada.
     *
     * ─── As duas chaves ───────────────────────────────────────────────
     *
     * Bloquear exige as DUAS ligadas:
     *
     *   dunning_steps.ativo = 1  no passo de acao `bloquear`
     *   TRACKING_SOMENTE_LEITURA = false  no ambiente
     *
     * Ligar so a primeira e o caso perigoso: o passo passa a EXECUTAR, e a
     * trava faz `dunning.bloqueio` contar `travado` e devolver
     * `plataforma_somente_leitura`. Esse status NAO conta como falha, e com
     * razao — a recusa e deliberada, e soma-la a `fail` mandaria procurar
     * defeito numa integracao que esta boa. Mas o efeito colateral e que a
     * suspensao vira um nao-evento silencioso.
     *
     * ─── Por que nao e o contrario ────────────────────────────────────
     *
     * Destravar a escrita e deixar o passo desligado nao e acusado aqui: sem o
     * passo, nenhum bloqueio e tentado, e nao ha ilusao de que algo aconteceu.
     * A verificacao existe para o estado que MENTE, e nao para todo estado
     * incompleto.
     *
     * ─── Por que ela nasce em zero ────────────────────────────────────
     *
     * Em 28/08/2026 as duas chaves foram ligadas juntas, de proposito. A
     * verificacao existe para o dia em que um deploy, um `.env` restaurado de
     * backup ou alguem mexendo na tela devolver UMA delas — e ninguem notar,
     * porque nada quebra.
     */
    gravidade: 'critico',
    contar: () => contarBloqueioTravadoPelaMetade(env.TRACKING_SOMENTE_LEITURA),
    detalhe: (n) =>
      `${n} passo(s) de bloqueio ATIVO(s) com TRACKING_SOMENTE_LEITURA ligada. ` +
      `A regua vai executar o passo, gravar a execucao e NAO suspender ninguem na plataforma: ` +
      `o cliente inadimplente continua com o rastreamento inteiro e o painel diz que foi bloqueado. ` +
      `Ou desligue o passo em Cobranca > Regua, ou ponha TRACKING_SOMENTE_LEITURA=false no .env da VPS ` +
      `e recrie a api — as duas chaves andam juntas.`,
  },
  {
    nome: 'atos_em_volume_anomalo',
    /**
     * `aviso`, e a gravidade e uma escolha desconfortavel.
     *
     * O que ela acusa ja custou caro, mas ela tambem e a UNICA verificacao do
     * sistema que pode estar olhando para trabalho legitimo: uma campanha de
     * cobranca no dia do vencimento e exatamente isto — muitos atos alcancando
     * clientes de uma vez.
     *
     * `critico` obrigaria a explicar o alarme toda vez que a empresa fizesse o
     * trabalho dela, e em duas semanas ninguem leria mais nenhum dos quinze.
     * `aviso` diz "olhe isto hoje", que e a acao certa: o dado para decidir
     * esta em `atos_do_sistema`, e a decisao e de quem conhece o negocio.
     *
     * As outras quatorze medem estado QUEBRADO. Esta e a primeira que mede
     * ato CERTO — e foi a falta dela que deixou 32 cobrancas com preco
     * inventado passarem tres dias sem ninguem notar.
     */
    gravidade: 'aviso',
    contar: () => contarAtosEmVolumeAnomalo(atosQueAlcancamOCliente()),
    detalhe: (n) =>
      `${n} empresa(s) falaram com o cliente hoje muito acima do normal delas — mais de ` +
      `${VOLUME_MULTIPLO}x o pior dia dos ultimos ${VOLUME_JANELA_DIAS}. Nada esta quebrado: e ato certo ` +
      `sobre dado possivelmente errado, que foi o que ninguem viu por tres dias em 01/09/2026, quando 32 ` +
      `cobrancas com preco inventado chegaram a clientes reais. ` +
      `Confira em Observabilidade, ou em atos_do_sistema: o campo 'ordenante' diz se uma PESSOA pediu ou ` +
      `se a maquina decidiu sozinha, e 'ato' diz o que saiu. Se foi voce que mandou, ignore.`,
  },
  {
    nome: 'sincronizacao_prometida_e_desligada',
    /**
     * `aviso`, e nao critico, apesar de o efeito ser grave.
     *
     * Neste estado `sincronizacao_atrasada` (critico) ja esta disparando, e ela
     * e quem carrega a urgencia. Um segundo critico sobre a MESMA situacao
     * contaria o problema duas vezes e faria o placar mentir para cima.
     *
     * O que esta linha acrescenta nao e urgencia: e o DIAGNOSTICO. As duas tem
     * acao oposta, que e o criterio deste projeto para separar verificacoes
     * (mesma razao de `cobranca_sem_como_pagar` x
     * `cobranca_bloqueada_pelo_cadastro`):
     *
     *   sincronizacao_atrasada          a plataforma nao responde  -> conferir credencial
     *   sincronizacao_prometida...      ninguem esta perguntando   -> conferir o .env
     *
     * Sem ela, quem recebe o alerta vai investigar a plataforma — e foi o que
     * custou tres dias em 30/08.
     */
    gravidade: 'aviso',
    contar: () => contarSincronizacaoPrometidaEDesligada(env.WORKER_SYNC_POSICOES),
    detalhe: (n) =>
      `${n} empresa(s) com modo_operacao = 'api' e WORKER_SYNC_POSICOES desligado no .env. ` +
      `A tela de Integracoes diz que a plataforma manda nesta empresa, e ninguem esta pedindo posicao: ` +
      `o mapa mostra a ultima posicao conhecida com cara de atual e ultima_sync envelhece para sempre. ` +
      `Decida de que lado esta a decisao — ou WORKER_SYNC_POSICOES=true no .env da VPS e recrie a api, ` +
      `ou passe a empresa para modo manual em Empresas. As duas chaves andam juntas.`,
  },
  {
    nome: 'queda_brusca_de_cadastro',
    /**
     * `critico`, e a escolha e diferente das outras.
     *
     * As dezesseis anteriores medem estado QUEBRADO ou ato certo sobre dado
     * suspeito. Esta mede AUSENCIA — e ausencia de cadastro nao se conserta
     * sozinha nem espera: o que existe para recuperar sao os backups, e eles
     * giram. Em 03/09/2026 a janela entre a exclusao e o alarme foi de quase
     * doze horas, e so nao custou os 403 veiculos porque um backup manual
     * tinha sido feito minutos antes, por acaso.
     *
     * Um `aviso` aqui seria lido no dia seguinte, que e depois de o backup do
     * dia ter sido tirado JA SEM os registros.
     */
    gravidade: 'critico',
    contar: () => contarQuedaBruscaDeCadastro(prisma),
    detalhe: () => detalharUltimaQueda(),
  },
  {
    nome: 'banco_ativo_sem_usuarios',
    // O sintoma "deploy zerou os acessos". Producao nunca tem 0 usuarios; zero
    // e a API lendo o banco ERRADO (MariaDB legado por DB_PROVIDER). `critico`
    // porque, se e verdade, o sistema esta inteiro inacessivel — 503 e a
    // resposta honesta, e o vigia externo alarma. Ver contarBancoSemUsuarios.
    gravidade: 'critico',
    contar: () => contarBancoSemUsuarios(prisma),
    detalhe: () =>
      'o banco ATIVO nao tem NENHUM usuario. Quase sempre e a API lendo o banco ERRADO ' +
      '(ex.: DB_PROVIDER=mysql ou .env sem DB_PROVIDER -> MariaDB legado vazio). Os acessos ' +
      'NAO sumiram: confira DB_PROVIDER e DATABASE_URL_POSTGRES no .env e RECRIE a api.',
  },
  {
    nome: 'webhook_pagamento_fail_open',
    // Achado B1 da auditoria de isolamento (29/09/2026). Com
    // WEBHOOK_PAGAMENTO_SEM_TOKEN ligado, um POST forjado de pagamento (com um
    // provider_id real) marca fatura como PAGA sem pagamento — tira o cliente
    // da regua e desbloqueia o rastreador. O default e `false`; a flag existe
    // so como ponte transitoria. `aviso` (nao `critico`): nao derruba o
    // sistema, mas nao pode ficar LIGADA em silencio — era o unico jeito de
    // ela passar despercebida depois de esquecida ligada.
    gravidade: 'aviso',
    contar: () => Promise.resolve(env.WEBHOOK_PAGAMENTO_SEM_TOKEN ? 1 : 0),
    detalhe: () =>
      'WEBHOOK_PAGAMENTO_SEM_TOKEN esta LIGADO: notificacao de pagamento e aceita SEM token ' +
      'da empresa, e um POST forjado pode marcar fatura como paga. Desligue (false) no .env e ' +
      'RECRIE a api assim que a empresa cadastrar o token do webhook.',
  },
]

/** Ultimo diagnostico, para a rota de saude nao ter de refazer as consultas. */
let ultimo: Diagnostico | null = null

/**
 * QUANDO avisar — a parte que decide se o alerta sobrevive ao primeiro dia.
 *
 * O vigia roda a cada 10 min. Avisar em toda rodada em que algo esta errado
 * daria seis mensagens por hora dizendo a mesma coisa, e em duas horas ninguem
 * mais le. Alerta repetido nao e mais seguranca: e menos, porque ensina a
 * ignorar.
 *
 * Entao avisa em TRES momentos, e so neles:
 *
 *   1. quando PASSA de saudavel para quebrado
 *   2. quando MUDA o conjunto do que esta quebrado — invariante nova quebrando
 *      enquanto outra ja estava e informacao nova, nao repeticao
 *   3. um lembrete a cada 6h enquanto continuar quebrado, para nao cair no
 *      esquecimento silencioso, que e o problema original
 *
 * E avisa a VOLTA ao normal, porque saber que resolveu vale tanto quanto saber
 * que quebrou — sem isso, quem recebeu o alerta fica sem saber se ainda precisa
 * agir.
 */
const LEMBRETE_HORAS = 6

interface EstadoDoAviso {
  /** Nomes dos criticos quebrados, ordenados: a "assinatura" do problema. */
  assinatura: string
  ultimoAvisoEm: number
}

let estadoDoAviso: EstadoDoAviso | null = null

/** Exportado para o teste: zera a memoria entre casos. */
export function _zerarMemoriaDeAviso(): void {
  estadoDoAviso = null
}

/**
 * Titulo que diz de que TIPO e o problema sem obrigar a abrir a lista.
 *
 * Importa porque as duas gravidades chegam pelo MESMO canal: "invariante
 * quebrada" pede alguem agora, "aviso" pede alguem hoje. Sem a distincao no
 * titulo, a primeira semana de avisos ensinaria a tratar as duas igual — e a
 * proxima invariante de verdade seria lida com a mesma pressa que um
 * certificado vencendo em 30 dias.
 */
function tituloDoAviso(quebrados: ResultadoDaVerificacao[]): string {
  const criticos = quebrados.filter((v) => v.gravidade === 'critico').length
  const avisos = quebrados.length - criticos
  if (criticos === 0) return `RASTOR — ${avisos} aviso(s)`
  if (avisos === 0) return `RASTOR — ${criticos} invariante(s) quebrada(s)`
  return `RASTOR — ${criticos} invariante(s) quebrada(s) e ${avisos} aviso(s)`
}

function montarMensagem(diag: Diagnostico, quebrados: ResultadoDaVerificacao[]): string {
  // A gravidade vai em CADA linha, e nao so no titulo: numa mensagem
  // mista, o titulo diz que ha das duas e nao diz qual e qual.
  const linhas = quebrados.map((v) => `• [${v.gravidade}] ${v.nome}: ${v.detalhe}`)
  return [
    tituloDoAviso(quebrados),
    '',
    ...linhas,
    '',
    `Verificado em ${diag.verificado_em}`,
  ].join('\n')
}

/**
 * Entrega em todos os canais ligados.
 *
 * Basta UM ter saido para considerar avisado: se o e-mail entrou e o Telegram
 * caiu, a informacao chegou em alguem, e repetir na proxima rodada so somaria
 * ruido. Se NENHUM saiu, nao conta como avisado — a proxima tenta de novo.
 *
 * Os dois em paralelo: um SMTP lento nao pode atrasar a mensagem do outro.
 */
async function entregar(assunto: string, texto: string): Promise<boolean> {
  const resultados = await Promise.all([
    telegramLigado() ? avisarNoTelegram(texto) : Promise.resolve(false),
    emailLigado() ? avisarPorEmail(assunto, texto) : Promise.resolve(false),
  ])
  return resultados.some(Boolean)
}

/**
 * Decide e envia. Devolve o que fez, para o resultado do job dizer.
 *
 * Nunca lanca: o aviso e um efeito do diagnostico, e nao o contrario.
 */
async function avisarSePreciso(diag: Diagnostico): Promise<string> {
  // Os DOIS canais pela mesma regra. Quem decide quando avisar e o vigia; o
  // canal so entrega. Telegram alcanca quem configurou o bot; e-mail alcanca a
  // equipe (suporte) — nao e redundancia, e gente diferente.
  if (!telegramLigado() && !emailLigado()) return 'nenhum canal configurado'

  // TODO o que esta quebrado, e nao so o critico — ver o comentario de
  // `Gravidade`. O 503 continua saindo so de `critico`, e nao e decidido aqui.
  const quebrados = diag.verificacoes.filter((v) => !v.ok)
  const agora = Date.now()

  if (quebrados.length === 0) {
    if (!estadoDoAviso) return 'nada a avisar'
    // Voltou ao normal depois de ter avisado: fecha o assunto.
    estadoDoAviso = null
    const texto = 'RASTOR — tudo normalizado. Nenhuma invariante quebrada.'
    const enviado = await entregar('RASTOR normalizado', texto)
    return enviado ? 'avisou normalizacao' : 'falhou ao avisar normalizacao'
  }

  const assinatura = quebrados.map((v) => v.nome).sort().join(',')
  const mudou = !estadoDoAviso || estadoDoAviso.assinatura !== assinatura
  const vencido =
    estadoDoAviso && agora - estadoDoAviso.ultimoAvisoEm > LEMBRETE_HORAS * 3600_000

  if (!mudou && !vencido) return 'ja avisado, sem novidade'

  const enviado = await entregar(tituloDoAviso(quebrados), montarMensagem(diag, quebrados))
  // A memoria so avanca se a mensagem SAIU. Se o envio falhou, a proxima
  // rodada tenta de novo em vez de considerar avisado o que ninguem recebeu.
  //
  // O eslint acusa `require-atomic-updates` aqui, e estava CERTO: `vigiar()`
  // tem dois chamadores — o agendador, de 10 em 10 min, e a rota de saude, que
  // o monitor externo bate de 5 em 5. Se as duas rodadas se cruzassem, as duas
  // liam `estadoDoAviso` vazio, as duas decidiam "mudou" e as duas mandavam a
  // mesma mensagem. Alerta duplicado e o defeito que este arquivo inteiro
  // existe para evitar.
  //
  // A corrida foi FECHADA na fonte: `vigiar()` agora e de voo unico (ver o
  // fim do arquivo), entao nao ha duas execucoes deste trecho ao mesmo tempo.
  // A regra e estatica e nao enxerga essa garantia — por isso o silencio
  // abaixo e pontual, e vale so enquanto o voo unico existir.
  // eslint-disable-next-line require-atomic-updates
  if (enviado) estadoDoAviso = { assinatura, ultimoAvisoEm: agora }
  return enviado ? (mudou ? 'avisou problema novo' : 'avisou lembrete') : 'falhou ao avisar'
}

export function ultimoDiagnostico(): Diagnostico | null {
  return ultimo
}

/**
 * Rodada em voo. Enquanto houver uma, todo chamador recebe ELA.
 *
 * `vigiar()` tem dois chamadores que nao se conhecem: o agendador (10 em 10
 * min) e `GET /health/vigia`, que o monitor externo bate de 5 em 5. Quando se
 * cruzam — e cruzam, os intervalos nao sao multiplos e nada os alinha —, sem
 * isto aconteciam duas coisas ruins:
 *
 *   1. as consultas rodavam duas vezes de graca;
 *   2. pior, as duas rodadas liam `estadoDoAviso` no mesmo instante, as duas
 *      concluiam "problema novo" e as duas mandavam a MESMA mensagem.
 *
 * O item 2 e o defeito que este arquivo inteiro existe para evitar: quem
 * recebe alerta repetido para de ler alerta. Foi apontado pelo eslint
 * (`require-atomic-updates`) e ficou tres dias sem ser visto porque o erro
 * derrubava o passo de lint no CI — e, com o lint vermelho, a suite nunca
 * chegava a rodar.
 *
 * Voo unico, e nao trava com espera: se ja ha diagnostico sendo feito, o
 * segundo chamador quer exatamente aquele resultado, nao um novo.
 */
let rodadaEmVoo: Promise<Diagnostico> | null = null

export function vigiar(): Promise<Diagnostico> {
  if (rodadaEmVoo) return rodadaEmVoo
  const rodada = executarRodada().finally(() => {
    rodadaEmVoo = null
  })
  rodadaEmVoo = rodada
  return rodada
}

/**
 * Roda todas as verificacoes.
 *
 * Uma que falha NAO derruba as outras: se a consulta da fila quebrar, ainda
 * interessa saber dos veiculos. A verificacao quebrada entra como nao-ok, com
 * o motivo — deixar de rodar e um estado tao ruim quanto acusar problema.
 */
async function executarRodada(): Promise<Diagnostico> {
  const verificacoes: ResultadoDaVerificacao[] = []

  for (const v of VERIFICACOES) {
    try {
      const valor = await v.contar()
      verificacoes.push({
        nome: v.nome,
        gravidade: v.gravidade,
        ok: valor === 0,
        valor,
        detalhe: valor === 0 ? 'ok' : v.detalhe(valor),
      })
    } catch (e) {
      verificacoes.push({
        nome: v.nome,
        gravidade: v.gravidade,
        ok: false,
        valor: -1,
        detalhe: 'a propria verificacao falhou — o estado real e desconhecido',
        erro: e instanceof Error ? e.message : String(e),
      })
    }
  }

  const criticos = verificacoes.filter((v) => !v.ok && v.gravidade === 'critico')
  const avisos = verificacoes.filter((v) => !v.ok && v.gravidade === 'aviso')

  const diag: Diagnostico = {
    ok: criticos.length === 0,
    criticos_quebrados: criticos.length,
    avisos: avisos.length,
    verificado_em: new Date().toISOString(),
    verificacoes,
  }

  // O log e o canal que sempre existe, mesmo sem Sentry nem e-mail
  // configurados. `error` para critico de proposito: e o nivel que qualquer
  // coletor de log futuro vai filtrar primeiro.
  if (criticos.length > 0) {
    logger.error(
      { evento: 'vigia_critico', quebrados: criticos.map((c) => ({ nome: c.nome, valor: c.valor, detalhe: c.detalhe })) },
      `vigia: ${criticos.length} invariante(s) do sistema quebrada(s)`
    )
  } else if (avisos.length > 0) {
    logger.warn(
      { evento: 'vigia_aviso', avisos: avisos.map((a) => ({ nome: a.nome, valor: a.valor, detalhe: a.detalhe })) },
      `vigia: ${avisos.length} aviso(s)`
    )
  } else {
    logger.info({ evento: 'vigia_ok' }, 'vigia: nenhum problema')
  }

  // O aviso vem DEPOIS do log: se ele falhar, o diagnostico ja esta registrado.
  diag.aviso = await avisarSePreciso(diag)

  ultimo = diag
  return diag
}

/** Exportado para o teste conferir a lista sem depender de banco. */
export const _paraTeste = {
  VERIFICACOES, FILA_TOLERANCIA_MIN, POSICOES_TOLERANCIA_MIN, SYNC_TOLERANCIA_HORAS,
  RASTREADORES_CALADOS_DIAS, tituloDoAviso, montarMensagem,
}
