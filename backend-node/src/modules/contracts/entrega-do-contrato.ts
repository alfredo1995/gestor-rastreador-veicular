/**
 * ENTREGA DO CONTRATO — os dois lados que faltavam automatizar.
 *
 * ─── O que estava manual, e o que cada pedaco custava ─────────────────
 *
 * O percurso de 24/09/2026 mostrou o fluxo inteiro funcionando e com DUAS
 * pontas presas na mao de alguem:
 *
 *   1. **Envio.** `POST /contracts/:id/send-whatsapp` exigia que a pessoa
 *      DIGITASSE o telefone, e so falava WhatsApp. O cadastro do cliente ja
 *      tem `whatsapp`, `telefone` e `email` — digitar de novo e a chance de
 *      mandar contrato para o numero errado, e o e-mail simplesmente nao
 *      tinha por onde sair. Pior: a clausula 2a do contrato padrao PROMETE a
 *      entrega dos documentos por e-mail, entao o sistema assinava um
 *      compromisso que ele proprio nao tinha como cumprir.
 *
 *   2. **Recebimento.** A assinatura gravava, abria a ordem de instalacao e
 *      **nao avisava ninguem**. A empresa so descobria entrando em Contratos
 *      emitidos e olhando; o cliente ficava sem a via dele, a nao ser que
 *      guardasse o link. Um contrato assinado as 23h de sabado esperava
 *      alguem lembrar de conferir.
 *
 * ─── Por que um canal nao derruba o outro ─────────────────────────────
 *
 * Cada canal e tentado por conta propria e o resultado volta separado. Se o
 * envio fosse uma coisa so, um cliente sem e-mail cadastrado faria o botao
 * inteiro falhar — e o contrato nao iria nem pelo WhatsApp, que estava
 * disponivel. Quem opera precisa saber POR ONDE foi, e nao so que "deu certo".
 *
 * ─── "Enfileirado" e "enviado" nao sao a mesma palavra ────────────────
 *
 * WhatsApp entra em `whatsapp_queue` e quem entrega e o worker `fila-whatsapp`.
 * E-mail sai por SMTP na hora. Sao dois fatos diferentes e o resultado diz
 * qual e qual — a tela ja teve de desfazer essa confusao uma vez, e repeti-la
 * aqui faria alguem garantir a um cliente uma entrega que nao aconteceu.
 *
 * ─── O aviso nunca desfaz a assinatura ────────────────────────────────
 *
 * A assinatura e o ato juridico; avisar e consequencia. Se o SMTP da empresa
 * estiver fora do ar, o contrato continua assinado — a falha vira log, nunca
 * excecao que suba. Mesmo criterio de `os-da-assinatura.ts` e de
 * `registrarNoHistorico` na fila de WhatsApp.
 */
import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { sendEmail } from '../../services/email/email-service.js'
import { linkDeAssinatura, urlPublica } from '../../core/url-publica.js'
import { baseDoTenant } from '../../core/dominio-do-tenant.js'

/** O desfecho de UM canal. `detalhe` e o que a tela mostra. */
export interface ResultadoDoCanal {
  ok: boolean
  detalhe: string
}

export interface ResultadoDaEntrega {
  whatsapp: ResultadoDoCanal
  email: ResultadoDoCanal
  /** Para onde foi, mascarado — a tela confirma sem expor o cadastro inteiro. */
  destinos: { whatsapp: string | null; email: string | null }
}

/**
 * Linha de contrato com o cliente junto, no minimo que a entrega precisa.
 * Vem de `$queryRaw`, entao os campos chegam soltos e sem tipo.
 */
export interface ContratoParaEntrega {
  id: bigint | number
  token: string
  client_id: bigint | number | null
  client_nome: string | null
  client_whatsapp: string | null
  client_telefone: string | null
  client_email: string | null
  expires_at: Date | string | null
}

const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '')

/**
 * Telefone valido para WhatsApp: DDD + numero.
 *
 * Dez digitos e o fixo com DDD, onze e o celular. Abaixo disso nao e numero,
 * e enfileirar mesmo assim so produz linha parada na fila com erro do
 * provedor daqui a quatro tentativas.
 */
function telefoneUtil(v: unknown): string | null {
  const d = soDigitos(v)
  return d.length >= 10 && d.length <= 13 ? d : null
}

/** E-mail util e o que tem arroba e ponto depois dela. Nao valida alem disso:
 *  recusar endereco esquisito que o servidor aceitaria seria pior. */
function emailUtil(v: unknown): string | null {
  const e = String(v ?? '').trim()
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null
}

/** Mascara para a resposta: confirma o destino sem copiar o cadastro. */
function mascarar(valor: string, tipo: 'telefone' | 'email'): string {
  if (tipo === 'telefone') return `${valor.slice(0, 4)}…${valor.slice(-2)}`
  const [antes = '', dominio = ''] = valor.split('@')
  return `${antes.slice(0, 2)}…@${dominio}`
}

/**
 * Duas grafias do mesmo nome, para comparar.
 *
 * Quem assina digita o proprio nome a mao na pagina publica: "Joao da Silva"
 * e "JOAO DA SILVA " sao a mesma pessoa, e tratar como diferentes faria o
 * aviso dizer "Joao da Silva assinou em nome de JOAO DA SILVA" — que e o
 * defeito que esta funcao existe para evitar, so que disfarcado.
 */
function mesmoNome(a: string, b: string): boolean {
  const normal = (v: string) =>
    v
      .normalize('NFD')
      // \u0300-\u036f = os acentos que o NFD separou da letra. Escrito
      // escapado de proposito: o intervalo literal sao marcas COMBINANTES,
      // invisiveis no editor e faceis de quebrar numa edicao seguinte.
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  return normal(a) !== '' && normal(a) === normal(b)
}

/**
 * O aviso da assinatura, em UMA frase que nao se repete.
 *
 * O texto dizia sempre "X assinou o contrato #N em nome de Y". Quando o
 * cliente e o signatario sao a mesma pessoa — que e o caso comum, porque a
 * pagina publica ja chega com o nome do cadastro preenchido — isso vira
 * "CLIENTE X assinou em nome de CLIENTE X". Medido em producao em
 * 24/09/2026, no contrato #6.
 *
 * O "em nome de" carrega informacao REAL e nao pode sumir: e como a empresa
 * descobre que quem assinou foi o socio, o procurador ou o gerente, e nao o
 * titular do cadastro. Ele so precisa aparecer quando ha diferenca.
 */
export function textoDoAviso(nome: string, referencia: string, assinadoPor: string): string {
  const fim = 'A ordem de instalacao foi aberta.'
  return mesmoNome(nome, assinadoPor)
    ? `${nome} assinou o contrato ${referencia}. ${fim}`
    : `${nome} assinou o contrato ${referencia}, por ${assinadoPor}. ${fim}`
}

function dataBr(v: Date | string | null): string {
  if (!v) return '?'
  const d = v instanceof Date ? v : new Date(String(v))
  return Number.isNaN(d.getTime()) ? '?' : d.toLocaleDateString('pt-BR')
}

// ============================================================
// 1. ENVIO DO LINK AO CLIENTE
// ============================================================

function textoDoConvite(nome: string, url: string, expira: string): string {
  return (
    `Ola ${nome}!\n\n` +
    `Seu contrato esta disponivel para assinatura digital.\n` +
    `Acesse o link abaixo para visualizar e assinar:\n\n` +
    `${url}\n\n` +
    `O link expira em ${expira}.`
  )
}

/**
 * Enfileira o WhatsApp e manda o e-mail, cada um por si.
 *
 * `destinos` permite sobrescrever o cadastro — quem assina as vezes e outra
 * pessoa da empresa, e obrigar a editar o cliente para mandar um contrato
 * seria pior. Vazio significa "usa o que esta cadastrado".
 */
export async function enviarLinkAoCliente(
  tenantId: number,
  contrato: ContratoParaEntrega,
  destinos: { telefone?: string | null; email?: string | null } = {}
): Promise<ResultadoDaEntrega> {
  const nome = String(contrato.client_nome ?? '')
  const url = linkDeAssinatura(String(contrato.token), await baseDoTenant(tenantId))
  const expira = dataBr(contrato.expires_at)
  const texto = textoDoConvite(nome, url, expira)

  const telefone =
    telefoneUtil(destinos.telefone) ??
    telefoneUtil(contrato.client_whatsapp) ??
    telefoneUtil(contrato.client_telefone)
  const email = emailUtil(destinos.email) ?? emailUtil(contrato.client_email)

  const resultado: ResultadoDaEntrega = {
    whatsapp: { ok: false, detalhe: 'Cliente sem WhatsApp ou telefone no cadastro.' },
    email: { ok: false, detalhe: 'Cliente sem e-mail no cadastro.' },
    destinos: {
      whatsapp: telefone ? mascarar(telefone, 'telefone') : null,
      email: email ? mascarar(email, 'email') : null,
    },
  }

  if (telefone) {
    try {
      await prisma.whatsapp_queue.create({
        data: {
          tenant_id: BigInt(tenantId),
          numero: telefone,
          cliente_nome: nome,
          texto,
          status: 'pendente',
          created_at: new Date(),
        },
      })
      resultado.whatsapp = { ok: true, detalhe: 'Enfileirado — quem entrega e o worker da fila.' }
    } catch (e) {
      resultado.whatsapp = { ok: false, detalhe: falha(e) }
    }
  }

  if (email) {
    const r = await sendEmail(
      BigInt(tenantId),
      email,
      'Seu contrato esta pronto para assinatura',
      texto
    )
    resultado.email = r.success
      ? { ok: true, detalhe: 'Enviado.' }
      : { ok: false, detalhe: r.error ?? 'Falha no envio.' }
  }

  return resultado
}

// ============================================================
// 2. AVISO DA ASSINATURA — os dois lados
// ============================================================

/**
 * O que precisa estar gravado ANTES de responder ao cliente que assinou.
 *
 * Sao duas escritas no banco local, rapidas: o alerta no painel da empresa e a
 * via do cliente na fila de WhatsApp. Ficam aqui, e nao junto dos e-mails,
 * porque sao o registro DURAVEL do aviso — se o processo cair no instante
 * seguinte, a empresa ainda ve no sino que o contrato chegou.
 *
 * Nada aqui pode derrubar a assinatura: ver o cabecalho do arquivo.
 */
export async function registrarChegadaDoContrato(
  tenantId: number,
  contrato: ContratoParaEntrega,
  assinadoPor: string
): Promise<void> {
  const nome = String(contrato.client_nome ?? 'cliente')
  const referencia = `#${String(contrato.id)}`

  try {
    await prisma.notifications.create({
      data: {
        tenant_id: BigInt(tenantId),
        client_id: contrato.client_id == null ? null : BigInt(String(contrato.client_id)),
        tipo: 'sistema',
        // `canal` repete `tipo` por compatibilidade: o dashboard filtra por
        // canal e a rota de criar notificacao ja fazia a mesma copia.
        canal: 'sistema',
        assunto: `Contrato ${referencia} assinado`,
        mensagem: textoDoAviso(nome, referencia, assinadoPor),
        status: 'pendente',
        created_at: new Date(),
      },
    })
  } catch (e) {
    avisoFalhou('notificacao_de_assinatura_falhou', tenantId, contrato, e)
  }

  // A via do cliente pelo MESMO link: depois de assinado ele abre o contrato
  // assinado, com o botao de PDF. Nao ha segundo endereco para guardar, e o
  // cliente ja tem esse link no historico da conversa.
  const telefone =
    telefoneUtil(contrato.client_whatsapp) ?? telefoneUtil(contrato.client_telefone)
  if (telefone) {
    try {
      await prisma.whatsapp_queue.create({
        data: {
          tenant_id: BigInt(tenantId),
          numero: telefone,
          cliente_nome: nome,
          texto:
            `Contrato assinado com sucesso, ${nome}!\n\n` +
            `Sua via fica neste mesmo link, e la tem o botao para baixar o PDF:\n\n` +
            `${linkDeAssinatura(String(contrato.token), await baseDoTenant(tenantId))}\n\n` +
            `Guarde este link.`,
          status: 'pendente',
          created_at: new Date(),
        },
      })
    } catch (e) {
      avisoFalhou('via_do_cliente_nao_enfileirada', tenantId, contrato, e)
    }
  }
}

/**
 * Os e-mails da assinatura — DEPOIS da resposta ao cliente.
 *
 * SMTP e uma chamada de rede que pode demorar segundos ou travar. Esperar por
 * ela antes de responder faria o botao "Assinar contrato" ficar girando na
 * mao do cliente por causa do servidor de e-mail da empresa — e, no pior caso,
 * estourar o tempo da requisicao DEPOIS de a assinatura ja estar gravada, que
 * e a aparencia exata de "nao funcionou" para quem acabou de assinar.
 */
export async function enviarEmailsDaAssinatura(
  tenantId: number,
  contrato: ContratoParaEntrega,
  assinadoPor: string,
  emailDaEmpresa: string | null
): Promise<void> {
  const nome = String(contrato.client_nome ?? 'cliente')
  const referencia = `#${String(contrato.id)}`
  const base = await baseDoTenant(tenantId)
  const linkDoCliente = linkDeAssinatura(String(contrato.token), base)
  // A empresa vai para o PAINEL, e nao para o link publico: la ela tem o PDF
  // autenticado, o cadastro do cliente e a ordem que acabou de abrir.
  const linkDaEmpresa = urlPublica('/contracts', base)

  const daEmpresa = emailUtil(emailDaEmpresa)
  if (daEmpresa) {
    const r = await sendEmail(
      BigInt(tenantId),
      daEmpresa,
      `Contrato ${referencia} assinado por ${nome}`,
      // Mesma regra da notificacao: a linha "assinado por" so entra quando
      // ha diferenca. Repetir o nome do cliente ali nao informa nada e faz o
      // aviso parecer gerado por engano.
      `${textoDoAviso(nome, referencia, assinadoPor)}\n\n` +
        `O contrato assinado e a ordem de instalacao estao no painel:\n${linkDaEmpresa}\n`
    )
    if (!r.success) {
      logger.warn(
        { evento: 'email_de_assinatura_a_empresa_falhou', tenant_id: tenantId, contrato_id: String(contrato.id), erro: r.error },
        'contrato assinado, mas a empresa nao foi avisada por e-mail'
      )
    }
  }

  const doCliente = emailUtil(contrato.client_email)
  if (doCliente) {
    const r = await sendEmail(
      BigInt(tenantId),
      doCliente,
      'Contrato assinado — sua via',
      `Contrato assinado com sucesso, ${nome}!\n\n` +
        `Sua via fica neste mesmo link, e la tem o botao para baixar o PDF:\n\n${linkDoCliente}\n\n` +
        `Guarde este link.`
    )
    if (!r.success) {
      logger.warn(
        { evento: 'via_do_cliente_por_email_falhou', tenant_id: tenantId, contrato_id: String(contrato.id), erro: r.error },
        'contrato assinado, mas a via do cliente nao saiu por e-mail'
      )
    }
  }
}

function falha(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function avisoFalhou(
  evento: string,
  tenantId: number,
  contrato: ContratoParaEntrega,
  e: unknown
): void {
  logger.warn(
    { evento, tenant_id: tenantId, contrato_id: String(contrato.id), erro: falha(e) },
    'contrato assinado, mas um dos avisos nao foi gravado'
  )
}
