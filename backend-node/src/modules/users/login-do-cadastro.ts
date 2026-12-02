/**
 * O LOGIN QUE NASCE COM O CADASTRO DE CAMPO — a porta inversa.
 *
 * ─── Por que existe (09/10/2026) ──────────────────────────────────────
 *
 * A pessoa existe duas vezes: a CONTA (`users`, o login) e o CADASTRO
 * (`installers` / `sellers`, quem recebe a OS ou a comissao). Desde
 * 26/09/2026, criar a CONTA ja cria ou adota o cadastro — e o que
 * `cadastro-de-campo.ts` faz, e por isso nao ha hoje nenhum usuario com
 * perfil instalador ou vendedor sem cadastro.
 *
 * O caminho contrario nunca existiu, e e o mais usado: a empresa cadastra o
 * tecnico ou o vendedor PRIMEIRO, quando ele entra, e so depois alguem lembra
 * de dar acesso. Medido em producao em 09/10/2026: **8 dos 16 vendedores e 9
 * dos 21 instaladores nao tem login**. Sem login o tecnico nao abre o celular
 * e o vendedor nao ve as proprias comissoes — e nada na tela de cadastro
 * sugere que falta alguma coisa, porque o cadastro esta completo: quem esta
 * incompleto e a PESSOA.
 *
 * ─── Por que as conferencias vem antes da transacao ───────────────────
 *
 * Sao duas, e as duas recusam: e-mail ja usado nesta empresa e senha fraca.
 * Descobrir isso DEPOIS de gravar o cadastro deixaria o operador com um 422 na
 * tela e um vendedor ja criado — ele corrige o e-mail, salva de novo, e nasce
 * o segundo cadastro da mesma pessoa. Conferidas antes, e com a gravacao das
 * duas linhas na MESMA transacao, ou nascem as duas ou nao nasce nenhuma.
 *
 * O `bcrypt.hash` tambem fica de fora da transacao, de proposito: ele custa
 * ~100ms de CPU, e segurar uma transacao aberta por isso prende conexao do
 * pool a toa.
 */

import bcrypt from 'bcrypt'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { igual } from '../../core/busca.js'
import { campoDeSenha, motivoDeSenhaFraca } from '../../core/senha.js'

/**
 * O login como o cadastro de campo o aceita: so e-mail e senha.
 *
 * Nome, telefone e o percentual de comissao NAO vem daqui — sao os do proprio
 * cadastro que esta sendo salvo. Dois lugares para digitar o nome da mesma
 * pessoa divergiriam na primeira correcao, e a tela de Usuarios passaria a
 * mostrar um nome e a de Vendedores, outro.
 *
 * O perfil tambem nao vem do corpo: ele e decidido pela TELA (instalador em
 * Instaladores, vendedor em Vendedores). Aceita-lo do cliente deixaria o
 * formulario de vendedor criar um admin.
 */
export const loginDoCadastroSchema = z.object({
  email: z.string().email().max(255),
  senha: campoDeSenha(),
})

export type LoginDoCadastro = z.infer<typeof loginDoCadastroSchema>

/** O pedido traz login para valer? Objeto vazio e "nao quero criar acesso". */
export function temLogin(bruto: unknown): boolean {
  if (!bruto || typeof bruto !== 'object') return false
  const { email, senha } = bruto as { email?: unknown; senha?: unknown }
  return typeof email === 'string' && email.trim() !== '' &&
    typeof senha === 'string' && senha !== ''
}

export interface LoginPreparado {
  email: string
  senhaHash: string
}

/**
 * Confere o que pode recusar, e devolve o hash — tudo FORA da transacao.
 *
 * `motivoDeSenhaFraca` recebe o contexto (nome e e-mail) porque a parte da
 * politica que compara a senha com o proprio dado da conta nao cabe no Zod:
 * la um campo nao enxerga os irmaos dele. E a mesma conferencia que
 * `users.service` faz na tela de Usuarios — importada, e nao copiada.
 */
export async function prepararLogin(
  bruto: unknown,
  tenantId: number,
  dono: { nome: string },
): Promise<LoginPreparado> {
  const login = loginDoCadastroSchema.parse(bruto)

  const motivo = motivoDeSenhaFraca(login.senha, { email: login.email, nome: dono.nome })
  if (motivo) throw errors.unprocessable(motivo, { senha: [motivo] })

  const existente = await prisma.users.findFirst({
    where: { email: igual(login.email), tenant_id: BigInt(tenantId) },
    select: { id: true, nome: true },
  })
  if (existente) {
    throw errors.unprocessable(
      `O e-mail ${login.email} já é o login de "${existente.nome}". ` +
      'Use outro e-mail — ou, se for a mesma pessoa, ligue a conta a este cadastro ' +
      'salvando-a uma vez na tela de Usuários.',
      { email: ['E-mail já em uso.'] }
    )
  }

  return { email: login.email, senhaHash: await bcrypt.hash(login.senha, 12) }
}

export interface GravarLogin {
  tenantId: number
  perfil: 'instalador' | 'vendedor'
  nome: string
  telefone?: unknown
  /** So para o vendedor: o percentual que a conta carrega. */
  comissao?: unknown
}

/**
 * Grava a conta dentro da transacao de quem chama, e devolve o `id`.
 *
 * `must_change_password` fica em 0: a senha foi escolhida por quem cadastrou e
 * entregue a pessoa. Marcar troca obrigatoria aqui faria o tecnico bater numa
 * tela de troca de senha que o aplicativo ainda nao tem.
 */
export async function gravarLogin(
  tx: Prisma.TransactionClient,
  preparado: LoginPreparado,
  dados: GravarLogin,
): Promise<bigint> {
  const agora = new Date()
  const conta = await tx.users.create({
    data: {
      tenant_id: BigInt(dados.tenantId),
      nome: dados.nome,
      email: preparado.email,
      senha: preparado.senhaHash,
      telefone: typeof dados.telefone === 'string' && dados.telefone !== '' ? dados.telefone : null,
      perfil: dados.perfil,
      comissao: Number(dados.comissao ?? 0),
      status: 'ativo',
      created_at: agora,
      updated_at: agora,
    } as Prisma.usersUncheckedCreateInput,
    select: { id: true },
  })
  return conta.id
}
