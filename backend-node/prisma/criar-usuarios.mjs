/**
 * Cria contas do painel, BLOQUEADAS ate um administrador definir a senha.
 *
 * ─── Por que a conta nasce sem senha utilizavel ───────────────────────
 *
 * `must_change_password = 1` faz o login RECUSAR a conta
 * (`auth.service.ts`): "esta conta precisa de uma senha definida pelo
 * administrador antes do primeiro acesso". Definir a senha na tela de Usuarios
 * e o que limpa a marca e libera o acesso.
 *
 * Entao este script nao inventa senha, nao imprime senha e nao deixa senha em
 * lugar nenhum. Ele cria a IDENTIDADE; quem libera o acesso e uma pessoa, na
 * tela, uma conta por vez. O importador de plataformas ja errou isso uma vez —
 * criava todo mundo com a MESMA senha, escrita no repositorio.
 *
 * ─── Uma conta por PESSOA, e nao por funcao ───────────────────────────
 *
 * Decisao do dono em 25/08/2026. `financeiro@empresa` responde "o financeiro
 * deu baixa na fatura"; `joao@empresa` responde QUEM deu — que e a pergunta
 * que a trilha de auditoria existe para responder. E senha compartilhada nao
 * se revoga quando alguem sai da empresa.
 *
 * ─── Uso ──────────────────────────────────────────────────────────────
 *
 *   node prisma/criar-usuarios.mjs --tenant 2 --lista
 *   node prisma/criar-usuarios.mjs --tenant 2
 *
 * As pessoas ficam em PESSOAS, abaixo. Reexecutar NAO recria quem ja existe
 * (casa por e-mail) e NAO mexe em conta ja liberada.
 */

import 'dotenv/config'
import { clientePrisma, bancoEmUso } from './cliente.mjs'

const prisma = await clientePrisma()
const SO_LISTAR = process.argv.includes('--lista')
const agora = new Date()

const iTenant = process.argv.indexOf('--tenant')
const TENANT = iTenant >= 0 ? Number(process.argv[iTenant + 1]) : null
if (!TENANT) {
  console.log('informe a empresa:  node prisma/criar-usuarios.mjs --tenant 2')
  process.exit(1)
}

/**
 * As pessoas. `perfil` decide o que ela ve no menu — ver Perfis de Usuario no
 * CLAUDE.md:
 *
 *   admin       acesso total dentro da empresa
 *   financeiro  faturas, contas a pagar, baixas, fluxo de caixa
 *   supervisor  acompanhamento de vendas e instalacoes
 *   vendedor    cadastro de clientes, funil, comissoes
 *   instalador  ordens de servico (e o perfil do aplicativo)
 *   suporte     chamados
 *
 * E-mail e a chave: e por ele que a pessoa entra, e e ele que este script usa
 * para nao criar a mesma pessoa duas vezes.
 */
const PESSOAS = [
  // { nome: 'FULANO DE TAL', email: 'fulano@empresa.com.br', perfil: 'financeiro', telefone: '' },
]

if (PESSOAS.length === 0) {
  console.log(
    'Nenhuma pessoa na lista.\n\n' +
    'Preencha `PESSOAS` neste arquivo com nome, e-mail e perfil de cada uma.\n' +
    'Perfis: admin, financeiro, supervisor, vendedor, instalador, suporte.'
  )
  process.exit(0)
}

const PERFIS = ['admin', 'financeiro', 'supervisor', 'vendedor', 'instalador', 'suporte']

const empresa = await prisma.tenants.findUnique({
  where: { id: BigInt(TENANT) },
  select: { id: true, empresa_nome: true, nome_fantasia: true },
})
if (!empresa) { console.log(`empresa ${TENANT} nao existe.`); process.exit(1) }

console.log(`banco: ${bancoEmUso()}`)
console.log(`empresa: ${empresa.nome_fantasia || empresa.empresa_nome}`)
console.log(SO_LISTAR ? '(modo lista — nada é gravado)\n' : '')

let criados = 0
let jaExistiam = 0

for (const p of PESSOAS) {
  const email = String(p.email ?? '').trim().toLowerCase()
  const nome = String(p.nome ?? '').trim()

  if (!email || !nome) { console.log(`! linha sem nome ou e-mail: ${JSON.stringify(p)}`); continue }
  if (!PERFIS.includes(p.perfil)) {
    console.log(`! ${nome}: perfil "${p.perfil}" nao existe. Use um de: ${PERFIS.join(', ')}`)
    continue
  }

  // O e-mail e unico no sistema INTEIRO, e nao por empresa: duas contas com o
  // mesmo e-mail deixariam o login sem saber em qual entrar.
  // eslint-disable-next-line no-await-in-loop
  const existe = await prisma.users.findFirst({
    where: { email },
    select: { id: true, tenant_id: true, perfil: true, must_change_password: true },
  })

  if (existe) {
    const ondeEsta = Number(existe.tenant_id) === TENANT ? 'nesta empresa' : `na empresa ${existe.tenant_id}`
    const situacao = existe.must_change_password === 1 ? 'aguardando senha' : 'liberada'
    console.log(`- ${nome} <${email}>: ja existe ${ondeEsta} (perfil ${existe.perfil}, ${situacao}) — nao mexo`)
    jaExistiam++
    continue
  }

  if (SO_LISTAR) {
    console.log(`~ criaria ${nome} <${email}> — perfil ${p.perfil}`)
    criados++
    continue
  }

  // A senha gravada e um hash que NAO corresponde a senha nenhuma. Nao e
  // seguranca por obscuridade: o login recusa a conta antes de comparar hash,
  // por causa de `must_change_password`. O campo e NOT NULL, e precisa de
  // algum valor — este e o valor que nao abre porta nenhuma.
  // eslint-disable-next-line no-await-in-loop
  await prisma.users.create({
    data: {
      tenant_id: BigInt(TENANT),
      nome,
      email,
      telefone: p.telefone ?? null,
      senha: '$2b$12$conta.sem.senha.definida.pelo.administrador.aguardando',
      perfil: p.perfil,
      status: 'ativo',
      must_change_password: 1,
      created_at: agora,
      updated_at: agora,
    },
  })
  console.log(`+ ${nome} <${email}> — perfil ${p.perfil} — BLOQUEADA ate definir a senha`)
  criados++
}

console.log(
  `\n${criados} conta(s) ${SO_LISTAR ? 'seriam criadas' : 'criadas'}, ${jaExistiam} ja existiam.\n\n` +
  'NENHUMA delas entra ainda. Para liberar: painel › Equipe › Usuários, abrir a\n' +
  'pessoa e definir a senha — é isso que limpa `must_change_password` e libera o\n' +
  'acesso. Faça uma por vez, e entregue a senha à pessoa por um canal que não\n' +
  'seja esta conversa nem um arquivo do repositório.'
)

await prisma.$disconnect()
