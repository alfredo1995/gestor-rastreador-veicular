/**
 * OS RECADOS DA ORDEM — o técnico escreve, o escritório responde.
 *
 * ─── O defeito que originou ───────────────────────────────────────────
 *
 * Pedido do dono em 06/10/2026: "tanto na vistoria quanto na conta de técnico,
 * ambos editam a MESMA mensagem. A intenção é o técnico mandar a mensagem dele,
 * e o auditor, admin, supervisor verem a mensagem e conseguirem responder."
 *
 * O que havia era UMA coluna de texto (`service_orders.observacoes`) com duas
 * pessoas digitando dentro. Não era falta de recurso: era PERDA DE DADO em
 * silêncio. O técnico escrevia "aguardando a peça chegar"; o escritório abria o
 * mesmo campo e escrevia a resposta por cima; o recado do técnico sumia sem
 * deixar vestígio, e ninguém ficava sabendo que tinha sumido. Campo único não
 * guarda conversa — guarda a última pessoa que clicou em Salvar.
 *
 * ─── Quem alcança o quê ───────────────────────────────────────────────
 *
 * Nada de controle de acesso mora aqui, de propósito. `/service-orders/:id`
 * inteiro já passa por `soODono(escopoDoTecnico, ...)` nas rotas: o instalador
 * só alcança a ordem DELE, por qualquer sub-rota — e isto é uma sub-rota. Uma
 * segunda checagem aqui seria uma segunda versão da mesma regra, que é
 * exatamente como uma delas acaba ficando para trás (ver
 * `memory/rede-de-baixo-esconde-rede-de-cima`).
 *
 * ─── O nome do autor fica gravado ─────────────────────────────────────
 *
 * Além do `user_id`. Conta de funcionário que sai da empresa é apagada ou
 * renomeada, e o recado precisa continuar dizendo quem o escreveu: a conversa é
 * o registro do que foi combinado em campo, e ela vale justamente depois.
 */
import type { RequestHandler } from 'express'
import type { AuthState } from '../../core/auth-context.js'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { success, errors } from '../../core/response.js'

const schema = z.object({
  // 2.000 caracteres é recado, não relatório. O limite existe porque este
  // texto é lido num cartão de celular; o que não cabe aqui é anexo ou
  // observação da ordem.
  texto: z.string().trim().min(1, 'Escreva a mensagem.').max(2000),
})

/**
 * A linha do banco como a tela a le — UMA vez, e nao uma em cada rota.
 *
 * `listar` e `criar` montavam este objeto separadamente, campo por campo. Duas
 * copias da mesma resposta e como uma delas fica para tras: a mensagem recem
 * enviada entra na tela pela resposta do POST e as antigas vem do GET, entao um
 * campo esquecido num dos dois lugares faz o balao RECEM criado desenhar
 * diferente do mesmo balao depois de recarregar — e e o tipo de diferenca que
 * se atribui a "cache" em vez de procurar no codigo.
 *
 * `do_tecnico` responde "quem escreveu foi o tecnico de campo?". A tela usa isto
 * para separar os dois lados da conversa, e o PERFIL DO AUTOR e o que decide —
 * nao o perfil de quem esta lendo agora.
 */
function paraTela(m: {
  id: bigint
  user_id: bigint | null
  autor_nome: string | null
  autor_perfil: string | null
  texto: string
  created_at: Date | null
}) {
  return {
    id: Number(m.id),
    user_id: m.user_id == null ? null : Number(m.user_id),
    autor_nome: m.autor_nome,
    autor_perfil: m.autor_perfil,
    texto: m.texto,
    created_at: m.created_at,
    do_tecnico: m.autor_perfil === 'instalador',
  }
}

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

/**
 * A ordem existe e e desta empresa? Sem isto, recado de ordem inexistente
 * entraria. Devolve tambem o ESTADO DA CONVERSA, que e o que decide se ainda se
 * pode escrever nela.
 */
async function exigirOrdem(id: number, tenantId: number) {
  const ordem = await prisma.service_orders.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
    select: {
      id: true,
      conversa_encerrada_em: true,
      conversa_encerrada_por: true,
      conversa_encerrada_nome: true,
    },
  })
  if (!ordem) throw errors.notFound('Ordem de serviço não encontrada.')
  return ordem
}

/** "07/10/2026 as 14:32" — a data do encerramento, como a pessoa a le. */
function quandoEncerrou(em: Date): string {
  const d = new Date(em)
  const dia = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
  const hora = d.toLocaleTimeString('pt-BR', {
    timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit',
  })
  return `${dia} às ${hora}`
}

/** O estado da conversa, do jeito que a tela precisa ler. */
function encerramentoDe(ordem: {
  conversa_encerrada_em: Date | null
  conversa_encerrada_por: bigint | null
  conversa_encerrada_nome: string | null
}) {
  if (!ordem.conversa_encerrada_em) return null
  return {
    em: ordem.conversa_encerrada_em,
    por_id: ordem.conversa_encerrada_por == null ? null : Number(ordem.conversa_encerrada_por),
    por_nome: ordem.conversa_encerrada_nome,
  }
}

/**
 * Quem esta agindo, nas tres formas em que este modulo grava autor.
 *
 * As tres colunas de autor (`user_id`/`autor_nome`/`autor_perfil` da mensagem,
 * e `conversa_encerrada_por`/`_nome` da ordem) eram montadas campo a campo em
 * cada rota, com o mesmo `req.auth?.userId == null ? null : BigInt(...)`
 * repetido. Duas copias e como uma fica para tras: a conta apagada depois
 * precisa que o NOME tenha sido gravado junto do id, e esquecer isso num dos
 * lugares so aparece meses depois, quando o recado antigo passa a dizer
 * "usuario 14" em vez do nome de quem escreveu.
 */
function autorDaAcao(req: { auth?: AuthState }): {
  id: bigint | null
  nome: string | null
  perfil: string | null
} {
  const a = req.auth
  return {
    id: a?.userId == null ? null : BigInt(a.userId),
    nome: a?.user?.nome ?? null,
    perfil: a?.perfil ?? null,
  }
}

export const listar: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const ordem = await exigirOrdem(id, tenantId)
    const linhas = await prisma.service_order_mensagens.findMany({
      where: { tenant_id: BigInt(tenantId), service_order_id: BigInt(id) },
      orderBy: { id: 'asc' },
    })
    // Objeto, e nao a lista crua: a tela precisa saber, na MESMA resposta, se
    // ainda pode escrever. Perguntar em duas chamadas abriria a janela em que a
    // caixa de texto aparece numa conversa que acabou de ser encerrada.
    success(res, {
      mensagens: linhas.map(paraTela),
      encerrada: encerramentoDe(ordem),
    })
  } catch (e) { next(e) }
}

export const criar: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const { texto } = schema.parse(req.body ?? {})
    const ordem = await exigirOrdem(id, tenantId)
    // CONVERSA ENCERRADA NAO RECEBE RECADO — de ninguem, inclusive de quem a
    // encerrou. A recusa diz QUEM fechou e QUANDO: "nao pode" sem o porque faz
    // a pessoa achar que a tela quebrou e tentar de novo.
    if (ordem.conversa_encerrada_em) {
      const quem = ordem.conversa_encerrada_nome ?? 'o escritório'
      throw errors.unprocessable(
        `Conversa encerrada por ${quem} em ${quandoEncerrou(ordem.conversa_encerrada_em)}. ` +
        'Para responder, reabra a conversa.'
      )
    }
    const autor = autorDaAcao(req)
    const criada = await prisma.service_order_mensagens.create({
      data: {
        tenant_id: BigInt(tenantId),
        service_order_id: BigInt(id),
        user_id: autor.id,
        autor_nome: autor.nome,
        autor_perfil: autor.perfil,
        texto,
      },
    })
    success(res, paraTela(criada), 'Mensagem enviada.')
  } catch (e) { next(e) }
}

/**
 * ENCERRAR e REABRIR a conversa.
 *
 * Pedido do dono em 07/10/2026: "a parte da mensagem e para encerrar a conversa
 * e nao poder mais mandar mensagem".
 *
 * ─── Quem pode, e por que nao e o tecnico ─────────────────────────────
 *
 * So gestao (admin e supervisor), travado na ROTA. Encerrar e dizer "o
 * combinado acabou" — e, se o tecnico pudesse fechar, ele calaria o escritorio
 * no meio de uma pendencia; e o unico ato desta tela em que um lado decide
 * pelos dois.
 *
 * ─── Por que reabrir existe ───────────────────────────────────────────
 *
 * Porque encerrar por engano, sem volta, seria pior que nao ter o botao: a
 * ordem perderia o unico canal entre o campo e o escritorio por um clique
 * errado. Reabrir volta as tres colunas para nulo; o historico de quem fechou e
 * quando fica na trilha de auditoria, nao aqui.
 */
export const encerrar: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const ordem = await exigirOrdem(id, tenantId)
    // Encerrar o que ja esta encerrado NAO e erro: duas pessoas podem clicar no
    // mesmo minuto. O que seria errado e reescrever o carimbo e trocar o nome
    // de quem fechou pela segunda pessoa a clicar.
    if (ordem.conversa_encerrada_em) {
      success(res, encerramentoDe(ordem), 'A conversa já estava encerrada.')
      return
    }
    const agora = new Date()
    const autor = autorDaAcao(req)
    await prisma.service_orders.update({
      where: { id: BigInt(id) },
      data: {
        conversa_encerrada_em: agora,
        conversa_encerrada_por: autor.id,
        conversa_encerrada_nome: autor.nome,
        updated_at: agora,
      },
    })
    success(res, {
      em: agora,
      por_id: autor.id == null ? null : Number(autor.id),
      por_nome: autor.nome,
    }, 'Conversa encerrada. Ninguém escreve mais nela até ser reaberta.')
  } catch (e) { next(e) }
}

export const reabrir: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    await exigirOrdem(id, tenantId)
    await prisma.service_orders.update({
      where: { id: BigInt(id) },
      data: {
        conversa_encerrada_em: null,
        conversa_encerrada_por: null,
        conversa_encerrada_nome: null,
        updated_at: new Date(),
      },
    })
    success(res, null, 'Conversa reaberta.')
  } catch (e) { next(e) }
}
