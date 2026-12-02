import { escopoDoTecnico } from '../../core/escopo-do-dono.js'
import type { RequestHandler } from 'express'
import { z } from 'zod'
import { CHAVES_DE_TIPO, TIPOS_DE_SERVICO } from './tipo-de-servico.catalogo.js'
import * as svc from './service-orders.service.js'
import { caminhoDoAnexo, decodificarDataUrl } from './service-orders.anexos.js'
import { enfileirarNpsSeAusente } from '../nps/nps.routes.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { lerGeolocalizacao } from './geolocalizacao.js'

/** Gancho de conclusao: a pesquisa de satisfacao sai daqui, e nao do service. */
const enfileirarNps = (tenantId: number, orderId: bigint) =>
  enfileirarNpsSeAusente(BigInt(tenantId), orderId)

/**
 * A lista fechada sai do CATALOGO, e nao de uma copia escrita aqui.
 *
 * Ate 27/08/2026 eram duas listas independentes — esta e a da tela — e
 * `migracao` nao estava em nenhuma das duas. O resultado nao era "migracao vira
 * manutencao por descuido": era migracao IMPOSSIVEL de registrar, com o
 * operador empurrado para um rotulo que nao ativa a placa.
 *
 * `as [string, ...string[]]` porque `z.enum` exige ao menos um valor em tempo
 * de tipo, e o catalogo e um array comum. Ha guarda cobrando que as tres listas
 * continuem casando.
 */
const TIPO_SERVICO = z.enum(CHAVES_DE_TIPO as [string, ...string[]])

/**
 * FK opcional vinda de um `<select>`: `''` e "nenhum", e nao dado invalido.
 *
 * `z.coerce.number()` converte `''` em 0 e `.positive()` reprova — a tela
 * mostrava "Dados invalidos" apontando um campo que a pessoa tinha deixado
 * em branco de proposito. O `<select>` do HTML nao tem como mandar nulo: a
 * opcao vazia vale `''`. E o service JA trata `''` como LIMPAR o vinculo
 * (ver `coerceFKs`) — quem recusava era so este schema, antes de chegar la.
 *
 * Medido em producao em 06/10/2026, empresa de teste: editar pela Agenda uma
 * ordem SEM instalador respondia 422 em TODA tentativa (o modal manda sempre
 * `installer_id`), e nao havia como marcar a hora de uma ordem ainda sem
 * tecnico. Era metade do "nao consigo salvar a agenda".
 */
const fkOpcional = z.preprocess(
  (v) => (v === '' ? null : v),
  z.coerce.number().int().positive().nullable()
).optional()

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
  tipo_servico: z.string().optional(),
  client_id: z.coerce.number().int().positive().optional(),
})

const createSchema = z.object({
  tipo_servico: TIPO_SERVICO,
  client_id: z.coerce.number().int().positive(),
  vehicle_id: fkOpcional,
  device_id: fkOpcional,
  installer_id: fkOpcional,
  // Onde o servico foi prestado, e quem vendeu. Os dois sao opcionais: ordem
  // aberta a mao nao tem venda, e servico na casa do cliente nao tem ponto.
  // Forcar um valor produziria atribuicao inventada — que e o defeito que a
  // coluna corrige. Ver prisma/sql/2026-08-27-os-ponto-e-vendedor.sql.
  installation_point_id: fkOpcional,
  seller_id: fkOpcional,
  endereco: z.string().max(255).optional().nullable(),
  valor: z.coerce.number().nonnegative().optional().nullable(),
  data_agendada: z.string().optional().nullable(),
  // A HORA do atendimento, e a ausencia dela aqui foi um defeito de meses.
  //
  // `hora_agendada` existe na tabela desde 31/08/2026 e a tela da Agenda
  // sempre mandou o campo no PUT — mas ele nao estava neste schema, e zod
  // DESCARTA chave desconhecida em silencio. Resultado: a API respondia 200,
  // a tela dizia "OS atualizada", e o horario digitado nunca era gravado.
  // Ao recarregar voltava o valor antigo, e a unica coisa que escrevia a
  // coluna era `/agenda/reorder` com `08:00 + indice` — o que o cliente
  // relatou em 05/10/2026 como "a agenda se altera sozinho". Medido no banco
  // de producao no mesmo dia: 100 ordens, 7 com hora, todas semeadas na
  // empresa de teste; nenhuma empresa real tinha conseguido marcar hora.
  // String vazia LIMPA (vira null): e o que o <input type="time"> manda
  // quando o operador apaga o campo.
  hora_agendada: z.union([
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora deve estar no formato HH:MM.'),
    z.literal('').transform(() => null),
  ]).optional().nullable(),
  descricao_problema: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
})
/**
 * `status` pela edicao so anda entre os estados ABERTOS.
 *
 * Ate 16/09/2026 era `z.string()`: um PUT com `status: concluida` fechava a
 * ordem sem passar por `concluir()` — sem check-list, fotos, assinatura,
 * montagem, ativacao da placa nem comissao — e `cancelada` contornava o
 * DELETE, que e so de admin e supervisor. Concluir tem rota propria
 * (`/finish`), cancelar tambem (`DELETE`).
 */
/*
 * `aguardando_peca` entrou em 06/10/2026, e a ausencia dele era um estado
 * INALCANCAVEL: o painel conta esse status no resumo, a lista de Ordens o
 * oferece como filtro, a tela da Agenda o pinta com cor propria e o app do
 * tecnico tambem — mas nenhuma porta da API conseguia GRAVA-LO. Quem
 * escolhesse "Aguardando peca" na Agenda levava "Dados invalidos", e uma
 * ordem que por acaso estivesse nesse estado nao podia ser salva nem para
 * corrigir a observacao (o modal reenvia o status atual).
 *
 * Ele e um estado ABERTO, nao um desfecho: nao desvia de `concluir()` nem do
 * cancelamento, e `exigirOrdemAberta` continua deixando a ordem ser editada.
 */
const STATUS_EDITAVEL = z.enum(['aberta', 'agendada', 'em_andamento', 'aguardando_peca'])
const updateSchema = createSchema.partial().extend({ status: STATUS_EDITAVEL.optional() })

/**
 * Campos da ordem que so a GESTAO altera.
 *
 * `valor` entra no fechamento do tecnico (payouts soma `so.valor` das
 * concluidas), `seller_id` decide quem recebe a comissao da ativacao, e
 * `installer_id`/`client_id`/`installation_point_id` mudam a quem a ordem e
 * atribuida. O instalador usa a edicao para o que e de campo — endereco, data,
 * observacao, veiculo — e ate 16/09/2026 tambem podia apontar a comissao para
 * outro vendedor ou aumentar o valor do proprio servico.
 */
/*
 * `data_agendada` e `hora_agendada` entraram em 06/10/2026, por decisao do
 * dono: "do lado do tecnico o botao editar deve servir apenas para ele mudar o
 * status e adicionar a observacao dele".
 *
 * Remarcar visita e combinar com o CLIENTE, e quem fala com o cliente e o
 * escritorio — um tecnico que empurra a propria agenda muda o compromisso de
 * terceiro sem ninguem avisar. A tela ja esconde os dois campos para ele; esta
 * linha e o que torna a regra verdadeira, porque tela escondida nao e trava
 * (ver `memory/testar-a-regra-nao-testa-a-porta`).
 *
 * O que ele continua podendo: status e observacao — exatamente o que o pedido
 * descreve — alem de iniciar e concluir a ordem, que tem portas proprias.
 */
const CAMPOS_DA_GESTAO = [
  'valor', 'seller_id', 'installer_id', 'client_id', 'installation_point_id',
  'data_agendada', 'hora_agendada',
] as const

function recusarCamposDaGestao(req: { auth?: { perfil: string } }, input: Record<string, unknown>): void {
  if (req.auth?.perfil !== 'instalador') return
  const proibidos = CAMPOS_DA_GESTAO.filter((f) => input[f] !== undefined)
  if (proibidos.length) throw errors.forbidden(`Perfil sem permissão para alterar: ${proibidos.join(', ')}.`)
}

/**
 * Na CRIACAO, o instalador nao define o que vira dinheiro.
 *
 * A trava acima so valia na edicao, e o instalador pode criar ordem. Ate
 * 17/09/2026 ele abria uma "manutencao" com `valor: 5000` em nome dele —
 * manutencao nao exige montagem — concluia na hora, e o valor entrava no
 * fechamento dele (payouts soma `so.valor` das concluidas).
 *
 * Aqui so `valor` e `seller_id`, e nao a lista inteira: sem `client_id` nao se
 * abre ordem, e `installer_id`/ponto sao a atribuicao que ele precisa informar
 * para a ordem aparecer na agenda. Na instalacao, o valor padrao da empresa
 * continua sendo aplicado pelo service quando o campo vem vazio.
 */
const CAMPOS_DE_DINHEIRO_NA_CRIACAO = ['valor', 'seller_id'] as const

function recusarDinheiroNaCriacao(req: { auth?: { perfil: string } }, input: Record<string, unknown>): void {
  if (req.auth?.perfil !== 'instalador') return
  const proibidos = CAMPOS_DE_DINHEIRO_NA_CRIACAO.filter((f) => input[f] !== undefined && input[f] !== null)
  if (proibidos.length) throw errors.forbidden(`Perfil sem permissão para definir: ${proibidos.join(', ')}.`)
}

const itemSchema = z.object({
  descricao: z.string().min(1).max(255),
  valor: z.coerce.number().nonnegative().optional().nullable(),
  quantidade: z.coerce.number().int().min(1).optional().nullable(),
})
const removeItemSchema = z.object({ item_id: z.coerce.number().int().positive() })
const removePhotoSchema = z.object({ photo_id: z.coerce.number().int().positive() })

const checklistSchema = z.object({
  forma: z.enum(['carro', 'moto']),
  // Omitido = 'antes'. O padrao preserva o comportamento de todo cliente que ja
  // manda este corpo — app do tecnico instalado, integracao, teste antigo — e
  // e o valor certo: ate 27/08/2026 so existia a passagem de chegada.
  momento: z.enum(['antes', 'depois']).optional().default('antes'),
  respostas: z.array(z.object({
    chave: z.string().min(1).max(60),
    // 0 nao funciona · 1 funciona · 2 nao se aplica. Ver checklist.catalogo.ts.
    status: z.coerce.number().int().min(0).max(2),
    observacao: z.string().max(500).optional().nullable(),
  })).min(1),
})

const finishSchema = z.object({
  observacoes: z.string().optional().nullable(),
  assinatura_nome: z.string().max(150).optional().nullable(),
  /**
   * Dia em que a prestacao passa a valer. Ausente = hoje, que e o caso comum.
   *
   * O formato e conferido aqui porque `diaInformadoComoData` monta a data
   * pelos pedacos: "19/09/2026" viraria `Date(Invalid)` e gravaria NULL sem
   * ninguem perceber. As regras de NEGOCIO (quem pode, que datas fazem
   * sentido) ficam em `ativacao-comercial.conferirAtivacaoInformada`, porque
   * valem por qualquer porta que conclua a ordem.
   */
  ativado_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de ativacao deve ser AAAA-MM-DD.').optional().nullable(),
})

const assinaturaSchema = z.object({
  /** Data URL do canvas. Alternativa ao multipart, ver service-orders.anexos.ts. */
  imagem: z.string().min(1).optional(),
  nome: z.string().max(150).optional().nullable(),
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

export const list: RequestHandler = async (req, res, next) => {
  try {
    const params = listSchema.parse(req.query)
    // O tecnico ve as ordens DELE — e, sem vinculo com o cadastro, nenhuma.
    // Ver `core/escopo-do-dono.ts` ("Sem vinculo, ve NADA").
    const escopo = await escopoDoTecnico(req)
    if (escopo.restrito && escopo.dono === null) {
      paginated(res, [], 0, params.page, params.per_page, { counts: {} })
      return
    }
    const installer_id = escopo.restrito ? escopo.dono : null
    const r = await svc.list({ tenantId: tid(req), ...params, installer_id })
    paginated(res, r.items as unknown[], r.total, params.page, params.per_page, { counts: r.counts })
  } catch (e) { next(e) }
}
export const show: RequestHandler = async (req, res, next) => {
  try { success(res, await svc.show(Number(req.params.id), tid(req))) } catch (e) { next(e) }
}
export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    recusarDinheiroNaCriacao(req, input)
    // Ordem aberta PELO tecnico e dele. Sem isto ele criaria a ordem para um
    // colega e, com o escopo acima, nao a veria mais depois de salvar.
    const escopo = await escopoDoTecnico(req)
    if (escopo.restrito) {
      if (escopo.dono === null) throw errors.forbidden('Seu usuário não esta ligado a um cadastro de instalador. Peca ao administrador.')
      ;(input as Record<string, unknown>).installer_id = Number(escopo.dono)
    }
    success(res, await svc.create(input as Record<string, unknown>, tid(req)), 'Ordem de serviço criada com sucesso.', 201)
  } catch (e) { next(e) }
}
export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    recusarCamposDaGestao(req, input)
    success(res, await svc.update(Number(req.params.id), tid(req), input as Record<string, unknown>), 'Ordem de serviço atualizada com sucesso.')
  } catch (e) { next(e) }
}
/** Reabrir exige MOTIVO: e ele que a tela de Auditoria mostra depois. */
const reabrirSchema = z.object({
  motivo: z.string().trim().min(5, 'Descreva em poucas palavras por que a ordem esta sendo reaberta.').max(500),
})

export const reabrir: RequestHandler = async (req, res, next) => {
  try {
    const input = reabrirSchema.parse(req.body ?? {})
    const ordem = await svc.reabrir(Number(req.params.id), tid(req), input.motivo, req.auth?.userId)
    success(res, ordem, 'Ordem de serviço reaberta.')
  } catch (e) { next(e) }
}

export const finish: RequestHandler = async (req, res, next) => {
  try {
    const input = finishSchema.parse(req.body ?? {})
    const ordem = await svc.concluir(
      Number(req.params.id), tid(req),
      { ...input, perfil: req.auth?.perfil },
      (id) => enfileirarNps(tid(req), id)
    )
    success(res, ordem, 'Ordem de serviço concluída com sucesso.')
  } catch (e) { next(e) }
}

/** O que ainda falta para esta OS poder ser concluida. */
export const pendencias: RequestHandler = async (req, res, next) => {
  try {
    const lista = await svc.pendenciasParaConcluir(Number(req.params.id), tid(req))
    success(res, { pode_concluir: lista.length === 0, pendencias: lista })
  } catch (e) { next(e) }
}
// `cancel` saiu em 25/08/2026: era identica a `destroy` (abaixo), que serve
// `DELETE /service-orders/:id`. Duas funcoes com o mesmo corpo divergem na
// primeira correcao feita so numa delas.
export const destroy: RequestHandler = async (req, res, next) => {
  try { await svc.cancel(Number(req.params.id), tid(req)); success(res, null, 'Ordem de serviço cancelada.') } catch (e) { next(e) }
}
export const addItem: RequestHandler = async (req, res, next) => {
  try {
    const input = itemSchema.parse(req.body)
    const item = await svc.addItem(Number(req.params.id), tid(req), {
      descricao: input.descricao,
      valor: input.valor ?? undefined,
      quantidade: input.quantidade ?? undefined,
    })
    success(res, item, 'Item adicionado.', 201)
  } catch (e) { next(e) }
}
export const removeItem: RequestHandler = async (req, res, next) => {
  try {
    const itemId = req.params.itemId
      ? Number(req.params.itemId)
      : removeItemSchema.parse(req.body ?? {}).item_id
    await svc.removeItem(Number(req.params.id), tid(req), itemId)
    success(res, null, 'Item removido.')
  } catch (e) { next(e) }
}
/**
 * Os tipos de servico que a empresa pode abrir.
 *
 * Sai do catalogo com o EFEITO junto, e nao so o rotulo: a tela usa isso para
 * avisar, na hora de escolher, que aquele tipo inicia a cobranca. Escolher
 * "instalacao" quando era "manutencao" grava uma data de ativacao que vira
 * fatura — e o operador nao tinha como saber disso pela tela.
 */
export const tiposDeServico: RequestHandler = (_req, res, next) => {
  try {
    success(res, TIPOS_DE_SERVICO)
  } catch (e) { next(e) }
}

/** Modelo de check-list desta OS (carro ou moto) com os itens a responder. */
export const checklistModelo: RequestHandler = async (req, res, next) => {
  try {
    const pedida = z.enum(['carro', 'moto']).optional().parse(req.query.forma || undefined)
    success(res, await svc.modeloParaOrdem(Number(req.params.id), tid(req), pedida))
  } catch (e) { next(e) }
}

export const saveChecklist: RequestHandler = async (req, res, next) => {
  try {
    const input = checklistSchema.parse(req.body ?? {})
    const lista = await svc.salvarChecklist(
      Number(req.params.id), tid(req), input.forma, input.respostas, input.momento
    )
    success(res, lista, 'Checklist salvo.')
  } catch (e) { next(e) }
}

/**
 * Responde 200 mesmo quando o rastreador nao esta falando.
 *
 * "O aparelho esta mudo" e uma MEDICAO bem-sucedida, nao um erro da chamada.
 * Devolver 4xx faria o axios da tela cair no `catch`, e o tecnico veria um
 * aviso generico de falha em vez do diagnostico — que e justamente o unico
 * valor desta rota. O veredito vem no corpo, em `status` e `transmitindo`.
 */
export const conferirTransmissao: RequestHandler = async (req, res, next) => {
  try {
    const r = await svc.conferirTransmissao(Number(req.params.id), tid(req))
    success(res, r, r.mensagem)
  } catch (e) { next(e) }
}

export const addPhoto: RequestHandler = async (req, res, next) => {
  try {
    const file = (req as unknown as { file?: { mimetype: string; buffer: Buffer } }).file
    if (!file) throw errors.unprocessable('Envie a imagem no campo "file".')
    const descricao = typeof req.body?.descricao === 'string' ? req.body.descricao.slice(0, 255) : null
    const geo = lerGeolocalizacao(req.body as Record<string, unknown> | undefined)
    // Na foto o momento e OPCIONAL, e fica nulo quando o tecnico nao
    // classificou: ele fotografa o painel amassado na chegada e o rastreador
    // escondido na saida, mas tambem a nota fiscal e o chassi, que nao sao nem
    // uma coisa nem outra. Ver a coluna em checklist-antes-e-depois.sql.
    const momento = req.body?.momento === 'antes' || req.body?.momento === 'depois'
      ? req.body.momento
      : null
    const photo = await svc.anexarFoto(Number(req.params.id), tid(req), file, { descricao, geo, momento })
    success(res, photo, 'Foto adicionada.', 201)
  } catch (e) { next(e) }
}

/** Entrega o arquivo. Passa pela API porque o nginx nega a pasta — ver anexos. */
export const getPhoto: RequestHandler = async (req, res, next) => {
  try {
    const foto = await svc.fotoDaOrdem(Number(req.params.id), tid(req), Number(req.params.photoId))
    res.sendFile(caminhoDoAnexo(foto.arquivo))
  } catch (e) { next(e) }
}

export const removePhoto: RequestHandler = async (req, res, next) => {
  try {
    // O id da foto passou a caber tambem na URL. No corpo do DELETE ele
    // dependia de o cliente HTTP mandar body em DELETE, que varios nao mandam.
    const photoId = req.params.photoId
      ? Number(req.params.photoId)
      : removePhotoSchema.parse(req.body ?? {}).photo_id
    await svc.removerFoto(Number(req.params.id), tid(req), photoId)
    success(res, null, 'Foto removida.')
  } catch (e) { next(e) }
}

export const setAssinatura: RequestHandler = async (req, res, next) => {
  try {
    const input = assinaturaSchema.parse(req.body ?? {})
    const file = (req as unknown as { file?: { mimetype: string; buffer: Buffer } }).file
    const imagem = file ?? (input.imagem ? decodificarDataUrl(input.imagem) : null)
    if (!imagem) throw errors.unprocessable('Envie a assinatura como imagem.')
    const geo = lerGeolocalizacao(req.body as Record<string, unknown> | undefined)
    const ordem = await svc.registrarAssinatura(Number(req.params.id), tid(req), imagem, input.nome, geo)
    success(res, ordem, 'Assinatura registrada.')
  } catch (e) { next(e) }
}

export const getAssinatura: RequestHandler = async (req, res, next) => {
  try {
    const ordem = await svc.findOrFail(Number(req.params.id), tid(req))
    res.sendFile(caminhoDoAnexo(ordem.assinatura))
  } catch (e) { next(e) }
}
