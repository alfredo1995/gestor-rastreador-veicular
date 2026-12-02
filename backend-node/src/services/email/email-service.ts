// EmailService - envio de email via SMTP usando nodemailer.
// Configuracao por tenant em tenant_integrations tipo='smtp':
//   - url       = host:port  (ex.: smtp.gmail.com:587)  ou apenas host
//   - usuario   = SMTP user
//   - senha     = SMTP password (decifra ENC: prefix)
//   - api_key   = remetente "from" (ex: "RASTOR <noreply@empresa.com>")
//   - config_extra = JSON {"secure":true,"port":465} opcional

import { createHash } from 'node:crypto'
import nodemailer, { Transporter } from 'nodemailer'
import { prisma } from '../../config/database.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { exigirDestinoPermitido, DestinoRecusado } from '../destino-permitido.js'

export interface EmailResult {
  success: boolean
  messageId?: string
  error?: string
}

interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from: string
}

/**
 * Por que a configuracao devolve TAMBEM o que falta.
 *
 * `loadConfig` devolvia `null` para quatro situacoes diferentes — linha
 * inexistente, linha inativa, servidor em branco, usuario ou senha ausentes —
 * e quem chamava so podia dizer "SMTP nao configurado". Numa tela de
 * diagnostico isso e quase inutil: a pessoa acabou de preencher o formulario e
 * a resposta nao diz o que ficou faltando.
 *
 * `faltando` lista NOMES de campo, nunca valores. E o suficiente para a tela
 * apontar o campo e insuficiente para vazar segredo em log ou em resposta.
 */
export interface DiagnosticoSmtp {
  cfg: SmtpConfig | null
  faltando: string[]
  /** De onde saiu a configuracao em uso. Ver `configDaPlataforma`. */
  origem: OrigemDoSmtp
}

export type OrigemDoSmtp = 'empresa' | 'plataforma' | 'nenhuma'

/**
 * O SERVIDOR DE E-MAIL DA PLATAFORMA — o que vale para quem nao tem o seu.
 *
 * ─── O problema que isto resolve ──────────────────────────────────────
 * Cada empresa cadastrava (ou nao) o proprio SMTP. Em 25/08/2026, na
 * producao, NENHUMA tinha: `whatsapp_history` em zero, fila vazia, nenhum
 * e-mail jamais enviado. E a regra comercial escrita em
 * `envio-da-cobranca.ts` promete "e-mail SEMPRE, sem custo".
 *
 * Empresa nova nascia muda, e continuava muda ate alguem lembrar de abrir uma
 * tela que ela nao sabe que existe.
 *
 * ─── Por que uma variavel de ambiente, e nao uma linha por empresa ────
 * Porque a credencial e UMA. Gravar a mesma senha em N linhas de
 * `tenant_integrations` significa N lugares para trocar no dia da rotacao — e
 * a empresa esquecida para de mandar e-mail sem ninguem notar, porque o
 * sintoma e silencio. Aqui existe um valor so, no `.env` do servidor, onde ja
 * moram `APP_KEY` e `JWT_SECRET`, e ele aceita o prefixo `ENC:`.
 *
 * ─── As mesmas variaveis do alerta do vigia, de proposito ─────────────
 * `SMTP_HOST/PORT/USER/PASS/FROM` ja existiam para o aviso que o vigia manda
 * a equipe (`observabilidade/email.ts`) — e nunca foram preenchidas em
 * producao, entao aquele canal tambem nunca funcionou. E o mesmo servidor da
 * mesma plataforma; duplicar em `SMTP_PADRAO_*` criaria duas verdades sobre a
 * mesma conta e a chance de rotacionar so uma delas.
 *
 * ─── `secure` vem da porta, e nao de mais um campo ────────────────────
 * 465 e TLS direto; qualquer outra e STARTTLS. Mesma deducao que
 * `observabilidade/email.ts` ja fazia, e uma variavel a menos para alguem
 * preencher errado — que foi exatamente o que aconteceu na primeira empresa a
 * configurar SMTP pela tela.
 *
 * O parametro existe para o teste poder passar valores; em producao usa o
 * ambiente.
 */
export function configDaPlataforma(vars: {
  SMTP_HOST?: string
  SMTP_PORT?: number
  SMTP_USER?: string
  SMTP_PASS?: string
  SMTP_FROM?: string
} = env): SmtpConfig | null {
  const host = (vars.SMTP_HOST ?? '').trim()
  const user = (vars.SMTP_USER ?? '').trim()
  const pass = vars.SMTP_PASS ?? ''
  // Os tres juntos, ou nada: servidor sem credencial nao conecta, e uma
  // configuracao pela metade aqui viraria um "e-mail configurado" que falha em
  // toda empresa de uma vez.
  if (!host || !user || !pass) return null

  const port = vars.SMTP_PORT ?? 587
  return {
    host, port, secure: port === 465, user, pass,
    from: (vars.SMTP_FROM ?? '').trim() || user,
  }
}

async function carregarConfig(tenantId: bigint): Promise<DiagnosticoSmtp> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'smtp', status: 'ativo' },
  })
  if (!integ) {
    // Sem servidor proprio, vale o da plataforma. A empresa que cadastrar o
    // dela passa a usar o dela — a linha propria SEMPRE ganha, porque quem a
    // cadastrou quis mandar do proprio dominio.
    const plataforma = configDaPlataforma()
    if (plataforma) return { cfg: plataforma, faltando: [], origem: 'plataforma' }
    return { cfg: null, faltando: ['integracao'], origem: 'nenhuma' }
  }

  // Daqui para baixo a empresa TEM linha propria, e ela responde por si.
  //
  // Cair no servidor da plataforma quando a linha esta pela metade seria pior
  // que falhar: a tela mostraria o cadastro da empresa, o e-mail sairia por
  // outro remetente, e ninguem entenderia por que o cliente recebeu de um
  // dominio que nao e o dela.

  const url = (integ.url ?? '').trim()
  if (!url) return { cfg: null, faltando: ['servidor'], origem: 'empresa' }

  // Aceita "host:port" ou "host" (porta vem do config_extra)
  let host = url
  let port = 587
  let secure = false
  if (url.includes(':')) {
    const [h, p] = url.split(':')
    host = (h ?? '').trim()
    if (p) {
      const n = Number(p)
      if (Number.isFinite(n) && n > 0) port = n
    }
  }
  if (port === 465) secure = true

  // Override via config_extra
  try {
    const extra = integ.config_extra ? JSON.parse(integ.config_extra) : null
    if (extra && typeof extra === 'object') {
      if (typeof (extra as Record<string, unknown>).port === 'number') port = (extra as Record<string, unknown>).port as number
      if (typeof (extra as Record<string, unknown>).secure === 'boolean') secure = (extra as Record<string, unknown>).secure as boolean
    }
  } catch { /* ignora json invalido */ }

  const user = integ.usuario ?? ''
  const pass = maybeDecrypt(integ.senha ?? '', env.APP_KEY)

  // `api_key` guarda o REMETENTE, e a rota de integracoes cifra esse campo
  // junto com senha e token (`ENCRYPTED_FIELDS`). Sem decifrar aqui, o `from`
  // sairia como o literal `ENC:...` — e o servidor SMTP recusaria a mensagem,
  // ou ela partiria com remetente ilegivel. O sintoma seria "o e-mail nao
  // chega", sem nada no caminho apontando para um campo cifrado.
  //
  // Estava assim desde que o servico existe e nunca apareceu porque **nenhuma
  // empresa tinha SMTP configurado**: o defeito esperava a primeira.
  const from = maybeDecrypt(integ.api_key ?? '', env.APP_KEY).trim() || user

  const faltando: string[] = []
  if (!user) faltando.push('usuario')
  if (!pass) faltando.push('senha')
  if (faltando.length > 0) return { cfg: null, faltando, origem: 'empresa' }

  return { cfg: { host, port, secure, user, pass, from }, faltando: [], origem: 'empresa' }
}

async function loadConfig(tenantId: bigint): Promise<SmtpConfig | null> {
  const { cfg, origem } = await carregarConfig(tenantId)
  // O servidor que a EMPRESA cadastrou passa pela mesma trava de SSRF das
  // integracoes HTTP. O nodemailer abre TCP direto, sem `httpRequest`, e ate
  // 16/09/2026 um admin gravava `mariadb:3306` ou um IP da rede do Docker e
  // usava o "testar" como varredor de portas — a mensagem de erro dizia se a
  // porta estava aberta. O servidor da PLATAFORMA (env) fica de fora: e
  // configurado por quem opera o servidor, e pode legitimamente ser interno.
  if (cfg && origem === 'empresa') {
    try {
      await exigirDestinoPermitido(`http://${cfg.host}:${cfg.port}/`)
    } catch (e) {
      if (e instanceof DestinoRecusado) return null
      throw e
    }
  }
  return cfg
}

/**
 * A configuracao que VALE para esta empresa — a dela ou a da plataforma.
 *
 * Exportada para quem precisa saber POR QUAL servidor o e-mail sairia sem
 * mandar nada: a conferencia diaria (`workers/conferir-email.ts`) usa isto para
 * agrupar as empresas por servidor e abrir UMA conexao por servidor distinto,
 * em vez de uma por empresa.
 */
export function configuracaoEfetiva(tenantId: bigint): Promise<DiagnosticoSmtp> {
  return carregarConfig(tenantId)
}

/**
 * Identidade do servidor, para saber que duas empresas usam o MESMO.
 *
 * Sem a senha: ela nao distingue servidor, e uma impressao que a carrega
 * acabaria em log de diagnostico no primeiro `console.log` de alguem.
 */
export function identidadeDoServidor(cfg: SmtpConfig): string {
  return `${cfg.host}:${cfg.port}:${cfg.secure ? 'tls' : 'starttls'}:${cfg.user}`
}

const transporterCache = new Map<string, Transporter>()

export async function getTransporter(tenantId: bigint): Promise<{ transporter: Transporter; from: string } | null> {
  const cfg = await loadConfig(tenantId)
  if (!cfg) return null
  // A SENHA entra na chave (como impressao, nunca em claro). Sem ela, trocar a
  // senha na tela e mandar testar reusaria o transporter antigo: o teste
  // passaria com a credencial VELHA e diria que a nova esta boa. Teste que
  // aprova o que nao foi exercitado e o defeito que este projeto mais repete.
  //
  // `secure` entrou na chave em 25/08/2026, pelo MESMO motivo — e o caso e
  // pior, porque e o campo que mais se erra na primeira tentativa. A primeira
  // empresa a configurar SMTP marcou "conexao segura desde o inicio" na porta
  // 587, que e onde a seguranca entra depois (STARTTLS). O teste falhou com
  // `wrong version number`, ela desmarcou, testou de novo — e falhou
  // IDENTICO, porque host, porta, usuario e senha nao tinham mudado e o
  // transporter velho, com `secure: true`, veio do cache.
  //
  // O desfecho seria concluir que o servidor ou a senha estao errados, quando
  // a configuracao ja estava certa. Todo campo que muda o COMPORTAMENTO da
  // conexao pertence a esta chave; se um dia entrar mais um, ele entra aqui
  // junto.
  const impressao = createHash('sha256').update(cfg.pass).digest('hex').slice(0, 12)
  const cacheKey = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${impressao}`
  let transporter = transporterCache.get(cacheKey)
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass },
      // Este servico manda texto e HTML montados aqui, nunca anexo. Com as
      // duas travas ligadas, o nodemailer recusa ler arquivo do disco ou
      // buscar URL ao montar a mensagem — entao um `path`/`href` que apareca
      // num anexo por engano, ou por dado de tenant, nao vira leitura de
      // arquivo do servidor nem requisicao de saida.
      disableFileAccess: true,
      disableUrlAccess: true,
    })
    transporterCache.set(cacheKey, transporter)
  }
  return { transporter, from: cfg.from }
}

export async function sendEmail(
  tenantId: bigint,
  to: string,
  subject: string,
  text: string,
  html?: string
): Promise<EmailResult> {
  try {
    const t = await getTransporter(tenantId)
    if (!t) return { success: false, error: 'SMTP nao configurado para este tenant.' }
    const info = await t.transporter.sendMail({
      from: t.from,
      to,
      subject,
      text,
      html: html ?? `<pre style="font-family:Arial,sans-serif;font-size:14px">${text}</pre>`,
    })
    return { success: true, messageId: info.messageId }
  } catch (e: unknown) {
    const err = e as { message?: string }
    return { success: false, error: err.message ?? 'Erro desconhecido no envio.' }
  }
}

export async function isEmailConfigured(tenantId: bigint): Promise<boolean> {
  const cfg = await loadConfig(tenantId)
  return cfg != null
}

export interface ResultadoDoTesteSmtp {
  success: boolean
  message: string
  /** Nomes de campo que faltam. Vazio quando a configuracao esta completa. */
  faltando: string[]
  /** `true` so quando uma mensagem REAL foi aceita pelo servidor. */
  enviou: boolean
}

/**
 * Prova que o SMTP da empresa funciona — e diz em qual altura falhou.
 *
 * ─── Por que ha dois niveis ───────────────────────────────────────────
 * `verify()` abre a conexao e autentica: pega host errado, porta errada, TLS
 * incompativel e senha invalida. Nao pega o que so aparece na hora de mandar —
 * remetente que o servidor recusa (relay negado, dominio nao verificado), que
 * e justamente o defeito que o campo cifrado produzia.
 *
 * Por isso o envio de verdade e OPCIONAL e sob demanda: mandar sempre encheria
 * a caixa de quem so quer conferir a senha, e nunca mandar deixaria a metade
 * mais cara do problema fora do teste. Mesmo criterio ja usado no WhatsApp com
 * provedor sem endpoint de status.
 */
/** Traduz os nomes de campo para uma frase que a tela possa mostrar. */
function explicarFaltas(faltando: string[]): string {
  const comoDizer: Record<string, string> = {
    integracao: 'nao ha servidor de e-mail cadastrado (ou ele esta inativo)',
    servidor: 'falta o endereco do servidor',
    usuario: 'falta o usuario',
    senha: 'falta a senha',
  }
  return faltando.map((f) => comoDizer[f] ?? f).join(' e ')
}

export async function verificarSmtp(tenantId: bigint, destino?: string): Promise<ResultadoDoTesteSmtp> {
  const { cfg, faltando, origem } = await carregarConfig(tenantId)

  // Dito em toda resposta, e nao so quando falha: quem testa precisa saber
  // POR QUAL servidor o e-mail saiu. Sem isso, uma empresa que nunca
  // cadastrou nada veria "Conexao OK" e concluiria que o SMTP dela funciona.
  const deQuem = origem === 'plataforma' ? ' [servidor da plataforma]' : ''

  if (!cfg) {
    return {
      success: false,
      faltando,
      enviou: false,
      message: `E-mail não configurado: ${explicarFaltas(faltando)}.`,
    }
  }

  const t = await getTransporter(tenantId)
  if (!t) {
    return { success: false, faltando: [], enviou: false, message: 'Não foi possível montar a conexao SMTP.' }
  }

  try {
    await t.transporter.verify()
  } catch (e: unknown) {
    const err = e as { message?: string }
    return {
      success: false,
      faltando: [],
      enviou: false,
      message: `O servidor ${cfg.host}:${cfg.port}${deQuem} recusou a conexao: ${err.message ?? 'erro desconhecido'}`,
    }
  }

  if (!destino) {
    return {
      success: true,
      faltando: [],
      enviou: false,
      message:
        `Conexao e senha OK em ${cfg.host}:${cfg.port}${deQuem} (remetente ${cfg.from}). ` +
        `Para provar o envio, refaca o teste informando um e-mail de destino.`,
    }
  }

  const envio = await sendEmail(
    tenantId,
    destino,
    'RASTOR: teste do servidor de e-mail',
    'Se voce recebeu esta mensagem, o servidor de e-mail da sua empresa esta configurado corretamente no RASTOR.'
  )

  return {
    success: envio.success,
    faltando: [],
    enviou: envio.success,
    message: envio.success
      ? `Mensagem enviada para ${destino} com remetente ${cfg.from}. Confira a caixa de entrada.`
      : `Conexao OK, mas o envio falhou: ${envio.error ?? 'erro desconhecido'}`,
  }
}
