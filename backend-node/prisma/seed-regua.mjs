/**
 * Seed da REGUA DE COBRANCA padrao.
 *
 * ─── Por que ela nao existia ──────────────────────────────────────────
 *
 * Em 25/08/2026 o levantamento mostrou `dunning_rules` = 0 em producao. Nao
 * era esquecimento de codigo: a regua ACONTECE com o cliente final — manda
 * WhatsApp, manda e-mail e pode suspender o rastreamento — e "quando avisar,
 * quando bloquear, por qual canal" e decisao comercial, nao padrao tecnico.
 * Este arquivo existe porque o dono decidiu, e registra QUAL decisao foi.
 *
 * ─── Por que e um seed, e nao um delta SQL ────────────────────────────
 *
 * Mesma razao de `seed-precos.mjs`: cadencia de cobranca muda. Delta e
 * historico e nao se reescreve; este arquivo e a regua VIGENTE, e roda de novo
 * quando ela mudar. Cada passo e identificado pelo par (regua, dias_offset) e
 * atualizado no lugar, em vez de duplicado.
 *
 * ─── O que ele NAO faz ────────────────────────────────────────────────
 *
 * **Nao liga a regua.** Ela nasce `ativo = 0`, por decisao de 25/08/2026. O
 * agendador so roda quem tem `ativo = 1`, e com `dry_run: false` — ou seja,
 * regua ligada MANDA MENSAGEM DE VERDADE para cliente real. Quem liga e uma
 * pessoa, na tela, depois de ler os textos.
 *
 * **Nao mexe em regua que ja exista com outro nome.** Empresa que montou a
 * propria nao tem a dela sobrescrita por um script.
 *
 * **Nao apaga passo que alguem tenha acrescentado a mao** — so cuida dos
 * offsets que ele mesmo declara.
 *
 *   node prisma/seed-regua.mjs                # todas as empresas ativas
 *   node prisma/seed-regua.mjs --tenant 2     # so uma
 *   node prisma/seed-regua.mjs --lista        # mostra o que faria, sem gravar
 */

import 'dotenv/config'
import { clientePrisma, bancoEmUso } from './cliente.mjs'

const prisma = await clientePrisma()
const SO_LISTAR = process.argv.includes('--lista')
const agora = new Date()

const iTenant = process.argv.indexOf('--tenant')
const TENANT_ALVO = iTenant >= 0 ? Number(process.argv[iTenant + 1]) : null

/** O nome identifica a regua deste seed. Regua com outro nome nao e tocada. */
const NOME_DA_REGUA = 'Régua padrão'

/**
 * A cadência escolhida em 25/08/2026 ("padrão do setor").
 *
 * ─── Por que WhatsApp na maioria e e-mail em D+10 ─────────────────────
 * WhatsApp é lido; e-mail fica registrado. Os toques que servem para LEMBRAR
 * vão por WhatsApp; o de D+10, que é o primeiro com cara de cobrança formal,
 * vai por e-mail porque é o que deixa prova escrita e endereçada.
 *
 * SMS ficou de fora: a APOLLOSAT não tem integração de SMS ativa, e passo por
 * canal não configurado falha toda vez e enche o histórico de erro — o mesmo
 * motivo pelo qual o passo de suspensão nasce desligado.
 *
 * ─── As variáveis são só estas cinco ──────────────────────────────────
 * `{cliente_nome}` `{valor}` `{vencimento}` `{numero}` `{link}`
 * (ver `montarVariaveis` em dunning.worker.ts). Nome fora dessa lista NÃO é
 * substituído: `renderMessage` devolve o próprio `{fulano}` para o cliente
 * ler. Já aconteceu com `{telefone}`, que nunca casou com `{numero}`.
 *
 * `{link}` abre a fatura no portal público, com token por fatura — endereço
 * adivinhável para dado financeiro foi corrigido em 25/08/2026.
 */
/**
 * O dia da suspensão, e o dia do aviso que promete o prazo.
 *
 * ─── Por que sair de uma constante, e não do texto ────────────────────
 *
 * O aviso de D+15 dizia "será suspenso em **5 dias**" com o número escrito à
 * mão, e a suspensão está em D+25 — são DEZ. O comentário daquele passo diz,
 * com todas as letras, "o aviso diz o que vai acontecer E quando": a intenção
 * estava certa e o número, errado. Provavelmente o bloqueio era D+20 quando o
 * texto foi escrito, e mudou depois sem ninguém reler a mensagem.
 *
 * O estrago não é de cálculo: é de CONFIANÇA. O cliente que conta os dias
 * descobre que o aviso não valia, e passa a tratar os próximos do mesmo jeito
 * — inclusive o último, que é o que ainda dá tempo de evitar a suspensão.
 *
 * Com o prazo derivado, mover o bloqueio move o texto junto. Há teste
 * cobrando que os dois continuem batendo.
 */
/**
 * O TEXTO NÃO NOMEIA O MEIO DE PAGAMENTO.
 *
 * As duas primeiras mensagens diziam "o PIX está aqui" e "pague pelo PIX em
 * segundos". Medido em 28/08/2026, na conta que a empresa acabou de configurar:
 * o Asaas RECUSA PIX enquanto a conta não é aprovada — *"O Pix não está
 * disponível no momento"*. O cliente receberia a promessa e não acharia PIX
 * nenhum no link.
 *
 * E o problema é maior que o momento: o meio depende do que o gateway daquela
 * empresa oferece, e o RASTOR fala com cinco gateways diferentes. Um texto que
 * nomeia o meio só está certo por coincidência.
 *
 * `{link}` leva à fatura, e é a página que mostra o que REALMENTE existe —
 * boleto, PIX ou os dois. Ela sabe; o texto não tem como saber.
 */
const DIA_DO_BLOQUEIO = 25
const DIA_DO_AVISO_FINAL = 15
const DIAS_ATE_A_SUSPENSAO = DIA_DO_BLOQUEIO - DIA_DO_AVISO_FINAL

const PASSOS = [
  {
    dias_offset: -3,
    canal: 'whatsapp',
    acao: 'notificar',
    ativo: 1,
    assunto: null,
    mensagem:
      'Olá, {cliente_nome}! Sua mensalidade de {valor} vence em {vencimento}. ' +
      'Se preferir adiantar, pague por aqui: {link}',
  },
  {
    dias_offset: 0,
    canal: 'whatsapp',
    acao: 'notificar',
    ativo: 1,
    assunto: null,
    mensagem:
      'Olá, {cliente_nome}! Sua mensalidade de {valor} vence hoje. ' +
      'Pague em segundos por aqui: {link}',
  },
  {
    dias_offset: 1,
    canal: 'whatsapp',
    acao: 'notificar',
    ativo: 1,
    assunto: null,
    // Tom de lembrete, e não de cobrança: um dia de atraso quase sempre é
    // esquecimento ou compensação de boleto, não inadimplência.
    mensagem:
      'Olá, {cliente_nome}! Identificamos que a mensalidade de {valor}, ' +
      'vencida em {vencimento}, ainda não foi compensada. ' +
      'Se já pagou, desconsidere. Se preferir, pague por aqui: {link}',
  },
  {
    dias_offset: 5,
    canal: 'whatsapp',
    acao: 'notificar',
    ativo: 1,
    assunto: null,
    mensagem:
      '{cliente_nome}, sua mensalidade de {valor} está em atraso desde ' +
      '{vencimento}. Regularize para manter o rastreamento ativo: {link}',
  },
  {
    dias_offset: 10,
    canal: 'email',
    acao: 'notificar',
    ativo: 1,
    // O assunto TAMBÉM passa por `renderMessage`, então aceita variável. Sem
    // o número, a pessoa com várias faturas não sabe qual delas é esta.
    assunto: 'Fatura {numero} em aberto — vencida em {vencimento}',
    mensagem:
      'Prezado(a) {cliente_nome},\n\n' +
      'Consta em aberto a fatura nº {numero}, no valor de {valor}, com ' +
      'vencimento em {vencimento}.\n\n' +
      'Para regularizar, acesse: {link}\n\n' +
      'Caso o pagamento já tenha sido efetuado, favor desconsiderar este aviso.\n\n' +
      'Atenciosamente,\nDepartamento Financeiro',
  },
  {
    dias_offset: DIA_DO_AVISO_FINAL,
    canal: 'whatsapp',
    acao: 'notificar',
    ativo: 1,
    assunto: null,
    // O aviso diz o que vai acontecer E quando. Avisar "pode haver suspensão"
    // sem prazo não permite que a pessoa se organize, e é o tipo de mensagem
    // que gera ligação em vez de pagamento.
    mensagem:
      '{cliente_nome}, sua mensalidade de {valor} está vencida desde ' +
      `{vencimento}. Sem a regularização, o rastreamento será suspenso em ${DIAS_ATE_A_SUSPENSAO} dias. ` +
      'Evite a suspensão: {link}',
  },
  {
    dias_offset: 20,
    canal: 'whatsapp',
    acao: 'notificar',
    ativo: 1,
    assunto: null,
    mensagem:
      '{cliente_nome}, este é o último aviso antes da suspensão do rastreamento ' +
      'dos seus veículos, por conta da mensalidade de {valor} vencida em ' +
      '{vencimento}. Regularize hoje: {link}',
  },
  {
    /**
     * A SUSPENSÃO — nasce DESLIGADA, por decisão de 25/08/2026.
     *
     * Dois motivos, e o primeiro basta:
     *
     * 1. `TRACKING_SOMENTE_LEITURA=true` no `.env` de produção. Com a trava, o
     *    cliente Traccar recusa o PUT e a ação falha SEMPRE. Passo que só sabe
     *    falhar polui o histórico e ensina a ignorar o histórico.
     * 2. Suspender rastreamento é o serviço que o cliente paga deixando de
     *    funcionar. Merece uma pessoa decidindo que a régua já pode fazer isso
     *    sozinha — e não um script decidindo por ela.
     *
     * O que ela é e o que NÃO é: põe `disabled: true` no dispositivo da
     * plataforma, então o cliente para de ver o veículo no mapa. **O veículo
     * continua andando.** Corte de motor é outro caminho, manual
     * (`POST /tracking/command`), e sem tela por decisão do dono.
     */
    dias_offset: DIA_DO_BLOQUEIO,
    canal: 'sistema',
    acao: 'bloquear',
    ativo: 0,
    assunto: null,
    mensagem:
      'Rastreamento suspenso por inadimplência — fatura {numero} ({valor}), ' +
      'vencida em {vencimento}.',
  },
  {
    /**
     * O CANCELAMENTO — nasce DESLIGADO, e entrou em 01/10/2026.
     *
     * Por que entrou: `rastor.com.br` vendia "cancelamento automático D+30" e
     * a régua padrão parava no bloqueio de D+25. A ação `cancelar` já existia
     * no enum e o worker já a executava (`dunning.worker.ts`) — faltava só o
     * passo nascer. Era promessa de site que dependia de alguém criar o passo
     * a mão, e ninguém sabia disso.
     *
     * Por que DESLIGADO, como a suspensão de D+25: cancelar é o fim da relação
     * comercial. Depois dele não há "voltar quando pagar" — a régua não tem
     * passo de recontratação, e o passo `desbloquear` só devolve o
     * rastreamento de quem foi suspenso, não de quem foi cancelado. Um script
     * de seed não pode ligar sozinho a única ação do sistema que encerra um
     * contrato.
     *
     * Os cinco dias entre D+25 e D+30 são de propósito: é a janela em que o
     * cliente já perdeu o rastreamento e ainda tem contrato. Quem regularizar
     * nela volta pelo `desbloquear`; depois de D+30, volta pelo comercial.
     */
    dias_offset: 30,
    canal: 'sistema',
    acao: 'cancelar',
    ativo: 0,
    assunto: null,
    mensagem:
      'Contrato cancelado por inadimplência — fatura {numero} ({valor}), ' +
      'vencida em {vencimento}.',
  },
]

function resumo(p) {
  const quando = p.dias_offset < 0
    ? `D${p.dias_offset}`
    : p.dias_offset === 0 ? 'D0' : `D+${p.dias_offset}`
  const estado = p.ativo ? '' : '  [DESLIGADO]'
  return `  ${quando.padEnd(5)} ${p.canal.padEnd(9)} ${p.acao.padEnd(11)}${estado}`
}

async function empresasAlvo() {
  if (TENANT_ALVO) {
    const t = await prisma.tenants.findUnique({
      where: { id: BigInt(TENANT_ALVO) },
      select: { id: true, empresa_nome: true, nome_fantasia: true },
    })
    return t ? [t] : []
  }
  return prisma.tenants.findMany({
    where: { status: 'ativo' },
    select: { id: true, empresa_nome: true, nome_fantasia: true },
    orderBy: { id: 'asc' },
  })
}

async function semear(empresa) {
  const nome = empresa.nome_fantasia || empresa.empresa_nome
  const tenantId = empresa.id

  const existentes = await prisma.dunning_rules.findMany({
    where: { tenant_id: tenantId },
    select: { id: true, nome: true, ativo: true },
  })

  // Empresa que já montou a própria régua não tem a dela mexida: a cadência
  // dela é uma decisão que alguém tomou, e sobrescrever seria trocar a política
  // de cobrança de um negócio a partir de um script.
  const deOutroNome = existentes.filter((r) => r.nome !== NOME_DA_REGUA)
  if (deOutroNome.length > 0) {
    console.log(`- ${nome}: já tem régua própria (${deOutroNome.map((r) => r.nome).join(', ')}) — não mexo`)
    return
  }

  const jaExiste = existentes.find((r) => r.nome === NOME_DA_REGUA)

  if (SO_LISTAR) {
    console.log(`~ ${nome}: ${jaExiste ? 'atualizaria' : 'criaria'} "${NOME_DA_REGUA}" (nasce DESLIGADA)`)
    PASSOS.forEach((p) => console.log(resumo(p)))
    return
  }

  let regraId
  if (jaExiste) {
    regraId = jaExiste.id
    // `ativo` NÃO é tocado numa reexecução: se alguém já ligou a régua, rodar
    // o seed de novo não pode desligá-la pelas costas.
    await prisma.dunning_rules.update({
      where: { id: regraId },
      data: { is_default: 1, updated_at: agora },
    })
  } else {
    const criada = await prisma.dunning_rules.create({
      data: {
        tenant_id: tenantId,
        nome: NOME_DA_REGUA,
        descricao: 'Cadência padrão do setor. Criada desligada em 25/08/2026 — ligue na tela após revisar os textos.',
        ativo: 0,
        is_default: 1,
        created_at: agora,
        updated_at: agora,
      },
    })
    regraId = criada.id
  }

  let criados = 0
  let atualizados = 0
  for (const [i, p] of PASSOS.entries()) {
    // eslint-disable-next-line no-await-in-loop
    const antigo = await prisma.dunning_steps.findFirst({
      where: { tenant_id: tenantId, dunning_rule_id: regraId, dias_offset: p.dias_offset },
      select: { id: true },
    })
    const dados = {
      ordem: i + 1,
      canal: p.canal,
      acao: p.acao,
      assunto: p.assunto,
      mensagem: p.mensagem,
      updated_at: agora,
    }
    if (antigo) {
      // `ativo` fica de fora aqui pelo mesmo motivo da régua: quem ligou o
      // passo de suspensão não o perde ao rodar o seed de novo.
      // eslint-disable-next-line no-await-in-loop
      await prisma.dunning_steps.update({ where: { id: antigo.id }, data: dados })
      atualizados++
    } else {
      // eslint-disable-next-line no-await-in-loop
      await prisma.dunning_steps.create({
        data: {
          tenant_id: tenantId,
          dunning_rule_id: regraId,
          dias_offset: p.dias_offset,
          ativo: p.ativo,
          created_at: agora,
          ...dados,
        },
      })
      criados++
    }
  }

  console.log(
    `+ ${nome}: régua "${NOME_DA_REGUA}" ${jaExiste ? 'atualizada' : 'criada'} ` +
    `(${criados} passo(s) novo(s), ${atualizados} atualizado(s)) — DESLIGADA`
  )
}

console.log(`banco: ${bancoEmUso()}`)
console.log(SO_LISTAR ? '(modo lista — nada é gravado)\n' : '')

const empresas = await empresasAlvo()
if (empresas.length === 0) {
  console.log('nenhuma empresa alvo.')
} else {
  for (const e of empresas) {
    // eslint-disable-next-line no-await-in-loop
    await semear(e)
  }
}

console.log(
  '\nA régua NÃO foi ligada. O agendador só executa quem tem `ativo = 1`, e\n' +
  'com `dry_run: false` — régua ligada manda mensagem de verdade para cliente\n' +
  'real. Revise os textos em Cobranças › Régua e ligue por lá.'
)

await prisma.$disconnect()
