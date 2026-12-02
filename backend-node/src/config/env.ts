import 'dotenv/config'
import { z } from 'zod'
import { maybeDecrypt } from '../core/crypto.js'

/**
 * Carrega .env, decifra valores ENC: com APP_KEY, valida shape via Zod.
 * Falha duro no boot se algo critico estiver ausente ou invalido.
 */

const rawAppKey = process.env.APP_KEY ?? ''
if (!rawAppKey.startsWith('base64:')) {
  throw new Error('APP_KEY ausente ou em formato invalido (esperado base64:...)')
}

function decryptIfNeeded(value: string | undefined): string | undefined {
  if (!value) return value
  return maybeDecrypt(value, rawAppKey)
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  APP_KEY: z.string().startsWith('base64:'),

  /**
   * A URL por onde o CLIENTE FINAL alcanca este sistema, sem barra no fim.
   *
   * SEM DEFAULT de proposito. Ate 21/08/2026 tres lugares montavam link com
   * `https://painel.rastor.com.br` escrito no meio do codigo — a mensagem da
   * regua de cobranca, o convite do NPS e o link de indicacao —, e os tres vao
   * para o cliente final. Numa segunda instalacao o cliente receberia o link
   * do painel da PRIMEIRA empresa, com o texto valido e a pagina abrindo
   * normalmente. Um padrao aqui repetiria o mesmo estrago em silencio; recusar
   * o boot obriga quem instala a declarar o dominio dele.
   *
   * Ver core/url-publica.ts.
   */
  APP_URL: z.string().url('APP_URL precisa ser uma URL completa, ex.: https://painel.suaempresa.com.br'),

  // `DATABASE_URL` (MariaDB) SAIU deste contrato em 29/09/2026, junto com o
  // banco que ela apontava.
  //
  // Deixa-la aqui como opcional nao era meio-termo inofensivo: o
  // `contrato-de-ambiente.test` compara o que ESTE arquivo declara com o que o
  // `docker-compose.yml` repassa ao container, e a mesma remocao que apagou o
  // MariaDB tirou a variavel do compose. A suite ficou vermelha no CI dizendo
  // "o container nunca recebe esta variavel" — e estava certa.
  //
  // Sair daqui e seguro porque nada em `src/` a le (o `superRefine` abaixo
  // recusa `DB_PROVIDER=mysql` de vez). Quem ainda a le e
  // `prisma/schema.prisma`, o type-base MySQL, e o `prisma generate` do
  // Dockerfile a busca no `process.env` sem passar por este contrato.

  /**
   * URL do PostgreSQL. Obrigatoria quando `DB_PROVIDER=postgres` — a checagem
   * cruzada esta no `superRefine` abaixo.
   *
   * Ficava fora deste arquivo: so `prisma/schema.postgres.prisma` a lia, via
   * `env("DATABASE_URL_POSTGRES")`. Faltando ou com erro de digitacao, a API
   * subia SAUDAVEL — health verde, container up — e quebrava na primeira
   * consulta. O contrato deste arquivo e falhar no boot; ela estava de fora
   * dele.
   */
  DATABASE_URL_POSTGRES: z.string().optional(),

  /**
   * Onde ficam os arquivos enviados (logo da empresa, anexo de repasse).
   *
   * Estava escrita direto em dois modulos como `/app/storage/uploads`, o
   * caminho de DENTRO do container. Fora do container — instalacao sem Docker,
   * ou volume montado noutro lugar — os dois escreviam na raiz do disco.
   */
  UPLOADS_DIR: z.string().default('/app/storage/uploads'),

  // PostgreSQL e o UNICO banco desde 28/09/2026 — o MariaDB foi removido.
  //
  // Ate 28/09 o default era `mysql`, e isso era um ALCAPAO: um `.env` que
  // perdesse a linha `DB_PROVIDER` subia a API no MariaDB LEGADO (vazio, sem
  // escrita) EM SILENCIO, e o sintoma era "um update PERDEU todos os acessos" —
  // varias vezes. O `superRefine` abaixo agora RECUSA `mysql` no boot: o banco
  // nem existe mais, entao aceitar o valor so reabriria o alcapao. O tipo
  // continua um enum de dois por causa do codigo de dialeto que compara com
  // 'mysql'; quem decide e a recusa, nao o tipo.
  DB_PROVIDER: z.enum(['mysql', 'postgres']).default('postgres'),

  JWT_SECRET: z.string().min(16),
  JWT_TTL_MINUTES: z.coerce.number().int().positive().default(60),
  JWT_REFRESH_TTL_MINUTES: z.coerce.number().int().positive().default(2880),

  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),

  HTTP_TLS_VERIFY_DEFAULT: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),

  /**
   * Permite requisicao de saida para a rede interna (loopback, 10/8, 192.168,
   * metadados da nuvem). Existe para desenvolvimento contra um servico local.
   * Em producao deve ficar false: ver services/destino-permitido.ts.
   */
  HTTP_PERMITIR_REDE_INTERNA: z
    .string()
    .default('false')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),

  PLATE_API_TOKEN: z.string().default(''),
  DB_UPDATE_TOKEN: z.string().default(''),

  /**
   * Trava global de escrita na plataforma de rastreamento.
   *
   * Ligada, o cliente Traccar/TrackMax recusa qualquer metodo que nao seja GET
   * — nenhum PUT, POST ou DELETE sai, venha de tela, de automacao ou de bug.
   *
   * Existe porque a plataforma nao tem desfazer: `PUT` la e substituicao total
   * do objeto, e um payload incompleto zera o vinculo do dispositivo com o
   * cliente em silencio, com resposta 200. Ao apontar o sistema para uma base
   * REAL — homologacao contra a conta de um cliente, por exemplo — esta trava
   * e o que garante que so leitura acontece, sem depender de ninguem lembrar.
   *
   * O ideal continua sendo a conta de integracao ter `deviceReadonly: true` na
   * propria plataforma. Esta variavel e a trava do lado de ca, para quando nao
   * se controla a conta.
   */
  TRACKING_SOMENTE_LEITURA: z
    .string()
    .default('false')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),

  /**
   * Aceita notificacao de pagamento de empresa que NAO cadastrou o token do
   * webhook. Existe so para quem ja estava em producao recebendo assim e
   * precisa de tempo para cadastrar — nao para ficar ligada: com ela, um POST
   * com o `provider_id` certo marca fatura como paga sem pagamento nenhum.
   */
  WEBHOOK_PAGAMENTO_SEM_TOKEN: z
    .string()
    .default('false')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),

  // ── Agendador (src/workers/agendador.ts) ────────────────────────────
  //
  // Cada job tem a sua chave porque eles tem riscos MUITO diferentes.
  //
  // A fila de WhatsApp so entrega o que o sistema ja decidiu enviar, e para
  // empresa nenhuma sem integracao ativa — nao ha como ela produzir mensagem
  // sozinha. Vem ligada.
  //
  // A regua de cobranca e a geracao de faturas AGEM: uma cobra e bloqueia
  // rastreador, a outra cria fatura em nome da empresa. Numa base de cliente
  // real isso e irreversivel, e a primeira rodada alcanca todo o passivo de
  // uma vez. Vem desligadas — ligar e decisao de quem opera, com a base
  // conferida, e nao efeito colateral de um deploy.

  WORKER_FILA_WHATSAPP: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_FILA_WHATSAPP_SEGUNDOS: z.coerce.number().int().min(10).default(30),

  // So faz GET na plataforma: nao altera nada na base do cliente, e sem ele
  // o mapa mostra a ultima posicao que alguem sincronizou a mao — em 19/08
  // eram dois dias de atraso, sem nada na tela avisando. Vem ligado.
  WORKER_SYNC_POSICOES: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_SYNC_POSICOES_SEGUNDOS: z.coerce.number().int().min(30).default(120),

  // So LE a plataforma e grava numa tabela nossa. `tracking_events` estava em
  // ZERO em 27/08/2026, com tela que a le desde a v6.8.6 e nada que a
  // escrevesse — e tela de eventos vazia tem a cara de "nao houve evento".
  // Vem ligado, como o job de posicoes.
  WORKER_SYNC_EVENTOS: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  // Quinze minutos: nada no sistema AGE sobre evento (nao ha alerta nem regra),
  // a frota nao cabe numa URL so — sao ~6 requisicoes por rodada —, e a
  // plataforma ja se mostrou saturada. A marca d'agua garante que o atraso nao
  // perde nada. Ver `workers/sync-eventos.ts`.
  WORKER_SYNC_EVENTOS_SEGUNDOS: z.coerce.number().int().min(60).default(900),

  // Termina o que outra parte do sistema JA DECIDIU e nao conseguiu concluir —
  // a escrita na plataforma que falhou porque ela estava fora. Nao decide nada
  // por conta propria, e por isso vem ligado, como `fila-whatsapp`.
  //
  // E sobe INERTE em producao: com `TRACKING_SOMENTE_LEITURA` ligada nada e
  // enfileirado (a recusa da trava nao gera repique — ver
  // `modules/sync/fila-de-repique.ts`), entao a fila nasce e continua vazia.
  WORKER_FILA_PLATAFORMA: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  // Dois minutos. Quem manda no ritmo e o backoff de cada linha (1, 5, 20, 60
  // min); o worker so olha se ha algo cuja hora chegou, numa consulta indexada
  // que quase sempre volta vazia.
  WORKER_FILA_PLATAFORMA_SEGUNDOS: z.coerce.number().int().min(30).default(120),

  // So CONTA linha: nao altera nada, nao chama ninguem de fora, e sem ele o
  // sistema volta a depender de alguem reparar por acaso. Vem ligado.
  WORKER_VIGIA: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_VIGIA_SEGUNDOS: z.coerce.number().int().min(60).default(600),

  /**
   * Segredo da rota `GET /health/vigia`.
   *
   * Sem ele a rota responde 404, e nao 403: quem nao tem o segredo nem fica
   * sabendo que ela existe. O diagnostico conta quantos veiculos e quantas
   * mensagens a empresa tem — numero de negocio, que nao vai para rota
   * publica.
   */
  VIGIA_TOKEN: z.string().optional(),

  /**
   * Sentry. SEM DEFAULT de proposito: vazio significa desligado, e o modulo
   * `observabilidade/sentry.ts` nem chama o `init` — nada de instrumentacao,
   * nada de rede, nada de custo.
   *
   * O que ele cobre e o que o VIGIA nao cobre: excecao nao tratada e 500. Os
   * oito defeitos de 20/08 nao eram desse tipo — nenhum lancou nada — e por
   * isso os dois existem, cada um de um lado.
   */
  SENTRY_DSN: z.string().optional(),

  /**
   * Canal de OPERACAO: o vigia avisa aqui quando uma invariante quebra.
   *
   * Separado da fila de WhatsApp de proposito. Aquela e do PRODUTO — fala com
   * o cliente final, pela integracao de cada empresa. Esta fala com quem cuida
   * do sistema, e se a fila do produto quebrar, o aviso disso nao pode
   * depender dela.
   *
   * Sem os dois preenchidos nao ha chamada de rede: o diagnostico fica no log
   * e nada mais acontece.
   *
   * NAO cobre sistema fora do ar — API caida nao manda nada, e silencio parece
   * "tudo bem". Esse caso e do monitor externo em `/api/health`.
   */
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),

  /**
   * SMTP para o aviso do vigia por e-mail — o canal que alcanca a EQUIPE.
   *
   * O bot do Telegram fala com UMA pessoa. Sem isto, um incidente de
   * madrugada acorda so quem configurou o bot. `ALERTA_EMAILS` e a lista
   * separada por virgula.
   *
   * Faltando qualquer um dos quatro, o canal fica inerte: nenhuma conexao.
   * A porta decide o modo — 465 e SSL direto, 587 e STARTTLS.
   */
  SMTP_HOST: z.string().optional(),
  /**
   * VAZIO tem de virar AUSENTE, e nao zero.
   *
   * O `docker-compose.yml` enumera as variaveis uma a uma e passa
   * `${SMTP_PORT:-}` — que, sem valor no .env, chega como STRING VAZIA. Com
   * `z.coerce.number()` isso vira 0, o `.positive()` recusa, e o processo NAO
   * SOBE. Foi o que derrubou a producao em 20/08: a validacao de ambiente e a
   * primeira coisa que roda, entao o erro nao aparece como falha de e-mail —
   * aparece como API em restart infinito.
   *
   * Vale para toda variavel NUMERICA opcional passada pelo compose. As de
   * texto nao sofrem: string vazia e um valor valido para elas.
   */
  SMTP_PORT: z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : v),
    z.coerce.number().int().positive().optional()
  ),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** Remetente. Vazio usa o proprio SMTP_USER. */
  SMTP_FROM: z.string().optional(),
  ALERTA_EMAILS: z.string().optional(),


  // ESCREVE no cadastro: o que a plataforma informa vence o que foi digitado
  // aqui. No clique isso e escolha de quem clicou; num job diario seria perda
  // silenciosa. Ligar e declarar que a plataforma e a fonte da verdade.
  WORKER_SYNC_CADASTROS: z
    .string()
    .default('false')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_SYNC_CADASTROS_HORARIO: z.string().regex(/^\d{1,2}:\d{2}$/).default('04:00'),

  WORKER_REGUA_COBRANCA: z
    .string()
    .default('false')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  /** Horario local do disparo diario, HH:MM. */
  WORKER_REGUA_HORARIO: z.string().regex(/^\d{1,2}:\d{2}$/).default('09:00'),

  WORKER_FATURAS_RECORRENTES: z
    .string()
    .default('false')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_FATURAS_HORARIO: z.string().regex(/^\d{1,2}:\d{2}$/).default('06:00'),
  /**
   * Quando o job de ALCANCE da emissao roda.
   *
   * 07:30 fica entre `conferir-cobrancas` (07:00) e a `regua-cobranca`
   * (09:00), e a ordem importa: a regua manda "pague por aqui", e o link so
   * paga se a cobranca ja existir. Emitir depois dela deixaria a mensagem
   * apontando para uma pagina que ainda nao tem boleto — que e exatamente o
   * que 5 clientes reais receberam em 30/08/2026.
   */
  WORKER_EMISSAO_HORARIO: z.string().regex(/^\d{1,2}:\d{2}$/).default('07:30'),

  /**
   * Confere no gateway o status das cobrancas em aberto.
   *
   * So LE — nao registra pagamento, nao cobra, nao bloqueia nada. Corrige o
   * status da fatura quando o webhook nao chegou, e webhook se perde: entrega
   * falha, endpoint fora do ar num deploy, token trocado sem avisar o gateway.
   * Sem ele, o cliente paga e a regua continua perseguindo quem ja pagou.
   *
   * Vem LIGADO por isso: o risco de rodar e uma consulta a mais na API do
   * gateway; o risco de nao rodar e cobrar cliente adimplente.
   */
  WORKER_CONFERIR_COBRANCAS: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_CONFERIR_COBRANCAS_HORARIO: z.string().regex(/^\d{1,2}:\d{2}$/).default('07:00'),

  /**
   * Descarte de dado pessoal vencido (LGPD).
   *
   * Vem LIGADO e mesmo assim nao apaga nada: todos os prazos de retencao
   * nascem em zero no cadastro da empresa, e zero significa "nao apaga". Ele
   * so passa a agir no dia em que alguem define um prazo — e nesse dia agir e
   * exatamente o que se espera dele.
   *
   * As 03:00, ANTES do backup das 03:15: assim o backup do dia ja sai sem o
   * que foi descartado, em vez de guardar por mais um ciclo o dado que
   * deveria ter sumido.
   */
  WORKER_RETENCAO: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_RETENCAO_HORARIO: z.string().regex(/^\d{1,2}:\d{2}$/).default('03:00'),

  /**
   * Serie do IPCA, lida do IBGE.
   *
   * Vem LIGADO, e pela mesma razao de `sync-posicoes`: a ausencia dele NAO e
   * neutra. `indices_economicos` vazia nao produz erro nenhum - ela faz cada
   * placa cair em "impedidas", e a tela de reajuste fica dizendo que faltam
   * meses. O reajuste existe e nao reajusta ninguem, em silencio.
   *
   * Ele nao AGE sobre cliente: so busca numero publico e grava numa tabela de
   * referencia. Quem muda quanto alguem paga continua sendo uma pessoa, placa
   * a placa, na tela de reajuste.
   *
   * As 08:00 porque o IBGE divulga de manha, e uma vez por dia porque a serie
   * e MENSAL - pedir de hora em hora seria bater no IBGE 24 vezes para ler o
   * mesmo numero.
   */
  WORKER_IPCA: z
    .string()
    .default('true')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
  WORKER_IPCA_HORARIO: z.string().regex(/^\d{1,2}:\d{2}$/).default('08:00'),

  /**
   * A fatura recorrente ja nasce com cobranca no gateway?
   *
   * NASCE DESLIGADO, e a razao e dinheiro: emitir custa por documento, e a
   * primeira execucao alcancaria de uma vez todas as faturas ja abertas — 96
   * em 28/08/2026. Mesma regra que manteve `faturas-recorrentes` desligado ate
   * o dono decidir.
   *
   * Desligado, o worker de faturas segue criando a fatura e o cliente paga
   * como combinar com a empresa. Ligado, cada fatura ganha PIX e boleto, e o
   * link que a regua manda passa a permitir pagar — que era a promessa que a
   * mensagem fazia sem o sistema cumprir.
   */
  FATURAS_EMITEM_COBRANCA: z
    .string()
    .default('false')
    .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())),
}).superRefine((v, ctx) => {
  // MariaDB foi removido em 28/09/2026. `DB_PROVIDER=mysql` nao sobe mais: o
  // banco nem existe, e aceitar o valor reabriria o alcapao do "deploy perdeu
  // os acessos". Recusa no boot, em alto e bom som, em vez de connection error
  // cifrado depois.
  if (v.DB_PROVIDER === 'mysql') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DB_PROVIDER'],
      message: 'DB_PROVIDER=mysql nao e mais suportado: o MariaDB foi removido em 28/09/2026. Use postgres.',
    })
  }
  // O banco escolhido precisa ter URL. Sem esta checagem, `DB_PROVIDER=postgres`
  // com `DATABASE_URL_POSTGRES` ausente sobe a API inteira e so falha na
  // primeira consulta — health verde, container up, sistema quebrado.
  if (v.DB_PROVIDER === 'postgres' && !v.DATABASE_URL_POSTGRES) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DATABASE_URL_POSTGRES'],
      message: 'DB_PROVIDER=postgres exige DATABASE_URL_POSTGRES preenchida.',
    })
  }
})

const decrypted = {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  LOG_LEVEL: process.env.LOG_LEVEL,
  APP_KEY: rawAppKey,
  APP_URL: process.env.APP_URL,
  DATABASE_URL_POSTGRES: process.env.DATABASE_URL_POSTGRES,
  UPLOADS_DIR: process.env.UPLOADS_DIR,
  DB_PROVIDER: process.env.DB_PROVIDER,
  JWT_SECRET: decryptIfNeeded(process.env.JWT_SECRET),
  JWT_TTL_MINUTES: process.env.JWT_TTL_MINUTES,
  JWT_REFRESH_TTL_MINUTES: process.env.JWT_REFRESH_TTL_MINUTES,
  CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS,
  HTTP_TLS_VERIFY_DEFAULT: process.env.HTTP_TLS_VERIFY_DEFAULT,
  HTTP_PERMITIR_REDE_INTERNA: process.env.HTTP_PERMITIR_REDE_INTERNA,
  PLATE_API_TOKEN: decryptIfNeeded(process.env.PLATE_API_TOKEN),
  DB_UPDATE_TOKEN: process.env.DB_UPDATE_TOKEN,
  TRACKING_SOMENTE_LEITURA: process.env.TRACKING_SOMENTE_LEITURA,
  WEBHOOK_PAGAMENTO_SEM_TOKEN: process.env.WEBHOOK_PAGAMENTO_SEM_TOKEN,
  WORKER_FILA_WHATSAPP: process.env.WORKER_FILA_WHATSAPP,
  WORKER_FILA_WHATSAPP_SEGUNDOS: process.env.WORKER_FILA_WHATSAPP_SEGUNDOS,
  WORKER_SYNC_POSICOES: process.env.WORKER_SYNC_POSICOES,
  WORKER_SYNC_POSICOES_SEGUNDOS: process.env.WORKER_SYNC_POSICOES_SEGUNDOS,
  WORKER_SYNC_EVENTOS: process.env.WORKER_SYNC_EVENTOS,
  WORKER_SYNC_EVENTOS_SEGUNDOS: process.env.WORKER_SYNC_EVENTOS_SEGUNDOS,
  WORKER_FILA_PLATAFORMA: process.env.WORKER_FILA_PLATAFORMA,
  WORKER_FILA_PLATAFORMA_SEGUNDOS: process.env.WORKER_FILA_PLATAFORMA_SEGUNDOS,
  WORKER_VIGIA: process.env.WORKER_VIGIA,
  WORKER_VIGIA_SEGUNDOS: process.env.WORKER_VIGIA_SEGUNDOS,
  VIGIA_TOKEN: process.env.VIGIA_TOKEN,
  SENTRY_DSN: process.env.SENTRY_DSN,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_USER: process.env.SMTP_USER,
  // Aceita ENC:, como JWT_SECRET e PLATE_API_TOKEN. Desde 25/08/2026 esta
  // senha nao serve so ao alerta do vigia: e o servidor de e-mail da
  // PLATAFORMA, usado por toda empresa que nao cadastrou o proprio
  // (services/email/email-service.ts). Uma senha de producao a mais em texto
  // puro no .env, agora com alcance sobre o cliente final, nao se justifica.
  SMTP_PASS: decryptIfNeeded(process.env.SMTP_PASS),
  SMTP_FROM: process.env.SMTP_FROM,
  ALERTA_EMAILS: process.env.ALERTA_EMAILS,
  WORKER_SYNC_CADASTROS: process.env.WORKER_SYNC_CADASTROS,
  WORKER_SYNC_CADASTROS_HORARIO: process.env.WORKER_SYNC_CADASTROS_HORARIO,
  WORKER_REGUA_COBRANCA: process.env.WORKER_REGUA_COBRANCA,
  WORKER_REGUA_HORARIO: process.env.WORKER_REGUA_HORARIO,
  WORKER_FATURAS_RECORRENTES: process.env.WORKER_FATURAS_RECORRENTES,
  WORKER_FATURAS_HORARIO: process.env.WORKER_FATURAS_HORARIO,
  WORKER_EMISSAO_HORARIO: process.env.WORKER_EMISSAO_HORARIO,
  WORKER_CONFERIR_COBRANCAS: process.env.WORKER_CONFERIR_COBRANCAS,
  WORKER_CONFERIR_COBRANCAS_HORARIO: process.env.WORKER_CONFERIR_COBRANCAS_HORARIO,
  WORKER_RETENCAO: process.env.WORKER_RETENCAO,
  WORKER_RETENCAO_HORARIO: process.env.WORKER_RETENCAO_HORARIO,
  WORKER_IPCA: process.env.WORKER_IPCA,
  WORKER_IPCA_HORARIO: process.env.WORKER_IPCA_HORARIO,
  FATURAS_EMITEM_COBRANCA: process.env.FATURAS_EMITEM_COBRANCA,
}

const parsed = schema.safeParse(decrypted)
if (!parsed.success) {
  console.error('Variaveis de ambiente invalidas:', parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const env = parsed.data
export type Env = typeof env
