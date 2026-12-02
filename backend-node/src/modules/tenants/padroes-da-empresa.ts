import { readFileSync } from 'node:fs'
import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'

/**
 * O QUE UMA EMPRESA NOVA GANHA NO CADASTRO.
 *
 * Ate 18/09/2026 `tenants.create` criava o tenant, o admin e os modulos
 * contratados — e mais nada. A empresa nascia **sem regua de cobranca e sem
 * modelo de contrato**, entao no primeiro dia de uso a tela de Contratos nao
 * tinha o que gerar e o inadimplente nao recebia aviso nenhum. Os padroes
 * existiam, mas so em `prisma/seed-regua.mjs` e `prisma/seed-contrato.mjs`,
 * rodados A MAO — quem cadastrasse a segunda empresa sem saber disso teria um
 * sistema mudo.
 *
 * ─── Por que FORA da transacao do cadastro ───────────────────────────
 *
 * Um padrao que falha NAO pode impedir a empresa de existir. Dentro da
 * transacao, um erro aqui derrubaria o `tenants.create` inteiro e o cadastro
 * responderia 500 por causa de um modelo de contrato. Fora dela, a empresa
 * nasce e a falta fica registrada no log, para o seed ser rodado depois.
 */

/** O aviso final e o bloqueio, em dias corridos a partir do vencimento. */
export const DIA_DO_AVISO_FINAL = 15
export const DIA_DO_BLOQUEIO = 25

/**
 * O prazo prometido no aviso de D+15 e DERIVADO, nunca escrito a mao.
 *
 * O texto ja disse "sera suspenso em 5 dias" com a suspensao em D+25 — eram
 * dez. O estrago e de CONFIANCA: quem conta os dias descobre que o aviso nao
 * valia e passa a tratar os proximos igual, inclusive o ultimo, que e o que
 * ainda da tempo de evitar a suspensao. Ha guarda equivalente sobre o seed em
 * `dunning/regua-padrao.test.ts`.
 */
const DIAS_ATE_A_SUSPENSAO = DIA_DO_BLOQUEIO - DIA_DO_AVISO_FINAL

/** O nome identifica a regua padrao. Regua com outro nome nao e tocada. */
export const NOME_DA_REGUA = 'Régua padrão'

/** A referencia identifica o modelo padrao, para nao sobrescrever o da empresa. */
export const REFERENCIA_DO_CONTRATO = 'rastor_padrao'
export const NOME_DO_CONTRATO = 'Contrato de rastreamento veicular'

/**
 * A cadencia — a MESMA de `prisma/seed-regua.mjs`, que atende quem ja existe.
 *
 * As duas copias sao comparadas por `padroes-da-empresa.test.ts`: divergir os
 * textos faria a empresa nova cobrar com palavras diferentes das da antiga, e
 * ninguem perceberia ate um cliente comparar.
 */
export const PASSOS_DA_REGUA = [
  {
    dias_offset: -3,
    canal: 'whatsapp',
    acao: 'notificar',
    assunto: null,
    mensagem: `Olá, {cliente_nome}! Sua mensalidade de {valor} vence em {vencimento}. Se preferir adiantar, pague por aqui: {link}`,
  },
  {
    dias_offset: 0,
    canal: 'whatsapp',
    acao: 'notificar',
    assunto: null,
    mensagem: `Olá, {cliente_nome}! Sua mensalidade de {valor} vence hoje. Pague em segundos por aqui: {link}`,
  },
  {
    dias_offset: 1,
    canal: 'whatsapp',
    acao: 'notificar',
    assunto: null,
    mensagem: `Olá, {cliente_nome}! Identificamos que a mensalidade de {valor}, vencida em {vencimento}, ainda não foi compensada. Se já pagou, desconsidere. Se preferir, pague por aqui: {link}`,
  },
  {
    dias_offset: 5,
    canal: 'whatsapp',
    acao: 'notificar',
    assunto: null,
    mensagem: `{cliente_nome}, sua mensalidade de {valor} está em atraso desde {vencimento}. Regularize para manter o rastreamento ativo: {link}`,
  },
  {
    dias_offset: 10,
    canal: 'email',
    acao: 'notificar',
    assunto: `Fatura {numero} em aberto — vencida em {vencimento}`,
    mensagem: `Prezado(a) {cliente_nome},

Consta em aberto a fatura nº {numero}, no valor de {valor}, com vencimento em {vencimento}.

Para regularizar, acesse: {link}

Caso o pagamento já tenha sido efetuado, favor desconsiderar este aviso.

Atenciosamente,
Departamento Financeiro`,
  },
  {
    dias_offset: DIA_DO_AVISO_FINAL,
    canal: 'whatsapp',
    acao: 'notificar',
    assunto: null,
    mensagem: `{cliente_nome}, sua mensalidade de {valor} está vencida desde {vencimento}. Sem a regularização, o rastreamento será suspenso em ${DIAS_ATE_A_SUSPENSAO} dias. Evite a suspensão: {link}`,
  },
  {
    dias_offset: 20,
    canal: 'whatsapp',
    acao: 'notificar',
    assunto: null,
    mensagem: `{cliente_nome}, este é o último aviso antes da suspensão do rastreamento dos seus veículos, por conta da mensalidade de {valor} vencida em {vencimento}. Regularize hoje: {link}`,
  },
  {
    dias_offset: DIA_DO_BLOQUEIO,
    canal: 'sistema',
    acao: 'bloquear',
    assunto: null,
    mensagem: `Rastreamento suspenso por inadimplência — fatura {numero} ({valor}), vencida em {vencimento}.`,
  },
  {
    /**
     * O CANCELAMENTO — faltava aqui, e nasce DESLIGADO.
     *
     * O passo entrou no seed em 01/10/2026 (o site vendia "cancelamento
     * automatico D+30" e a regua parava no bloqueio de D+25) e NAO entrou
     * nesta copia, que e a que atende a empresa recem-cadastrada. Resultado:
     * empresa antiga ganhava o passo rodando o seed, empresa nova nascia sem
     * ele — exatamente a divergencia que `padroes-da-empresa.test.ts` existe
     * para pegar, e foi ela que deixou o CI vermelho.
     *
     * ─── Por que `ativo: 0`, contra o padrao desta copia ──────────────
     *
     * Todos os outros passos nascem LIGADOS aqui, de proposito (ver `ATIVO`
     * abaixo): empresa nova precisa cobrar sozinha desde o cadastro. Este
     * nao, porque cancelar e a UNICA acao da regua que encerra a relacao
     * comercial — depois dela nao ha "voltar quando pagar": a regua nao tem
     * passo de recontratacao, e `desbloquear` so devolve o rastreamento de
     * quem foi suspenso.
     *
     * Nascer ligado significaria que cadastrar uma empresa ja a autoriza a
     * cancelar contrato de cliente por conta propria, sem ninguem daquela
     * empresa ter lido o texto. Em 30/08/2026 a regua disparou cobranca
     * indevida em massa e o dono a desligou; a licao e que acao irreversivel
     * se liga com alguem olhando.
     */
    dias_offset: 30,
    canal: 'sistema',
    acao: 'cancelar',
    ativo: 0,
    assunto: null,
    mensagem: `Contrato cancelado por inadimplência — fatura {numero} ({valor}), vencida em {vencimento}.`,
  },
] as const

/** O contrato mora em `prisma/modelos/`, que a imagem copia (ver Dockerfile). */
function textoDoContrato(): string | null {
  try {
    // Tres niveis acima tanto de `src/modules/tenants` quanto de
    // `dist/modules/tenants` e a raiz do backend — o mesmo caminho serve em
    // desenvolvimento e no container.
    return readFileSync(
      new URL('../../../prisma/modelos/contrato-rastreamento.md', import.meta.url),
      'utf8'
    )
  } catch (err) {
    logger.warn({ err }, 'padroes: modelo de contrato nao pode ser lido')
    return null
  }
}

/**
 * Provisiona regua e modelo de contrato para a empresa recem-criada.
 *
 * ─── A regua nasce LIGADA, e isso e uma decisao de 18/09/2026 ────────
 *
 * Ate aqui o seed a criava com `ativo = 0` (decisao de 25/08/2026): a regua
 * AGE sobre o cliente final — manda WhatsApp, manda e-mail e suspende o
 * rastreamento —, e quem liga isso devia ser uma pessoa que leu os textos.
 *
 * O dono decidiu o contrario para empresa NOVA: ela precisa funcionar sozinha
 * desde o cadastro. O passo de bloqueio tambem entra ligado, o que so faz
 * sentido porque `TRACKING_SOMENTE_LEITURA=false` — com a trava ligada o PUT
 * na plataforma e recusado e o passo falharia toda vez.
 *
 * Para voltar atras numa empresa: desligue a regua na tela de Regua de
 * cobranca. Para voltar atras no padrao: `ATIVO` abaixo.
 */
const ATIVO = 1

async function provisionarRegua(tenantId: bigint, agora: Date): Promise<void> {
  const regra = await prisma.dunning_rules.create({
    data: {
      tenant_id: tenantId,
      nome: NOME_DA_REGUA,
      descricao: 'Cadência padrão do setor, criada junto com a empresa.',
      ativo: ATIVO,
      is_default: 1,
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })

  await prisma.dunning_steps.createMany({
    data: PASSOS_DA_REGUA.map((p, i) => ({
      tenant_id: tenantId,
      dunning_rule_id: regra.id,
      ordem: i + 1,
      dias_offset: p.dias_offset,
      canal: p.canal,
      acao: p.acao,
      assunto: p.assunto,
      mensagem: p.mensagem,
      // `ATIVO` e o padrao; um passo pode recusa-lo declarando o proprio
      // `ativo` — hoje so o `cancelar` de D+30 faz isso, e o porque esta
      // escrito nele.
      ativo: 'ativo' in p ? p.ativo : ATIVO,
      created_at: agora,
      updated_at: agora,
    })),
  })
}

async function provisionarContrato(tenantId: bigint, agora: Date): Promise<void> {
  const conteudo = textoDoContrato()
  if (!conteudo) return

  await prisma.contract_templates.create({
    data: {
      tenant_id: tenantId,
      nome: NOME_DO_CONTRATO,
      referencia: REFERENCIA_DO_CONTRATO,
      conteudo,
      created_at: agora,
      updated_at: agora,
    },
  })
}

/**
 * Cada padrao falha por conta propria.
 *
 * Em `try` separados porque sao independentes: nao ter o arquivo do contrato
 * nao e motivo para a empresa ficar sem regua. E nenhum dos dois lanca — quem
 * chama esta criando uma empresa, e ela ja existe quando isto roda.
 */
export async function provisionarPadroes(tenantId: bigint): Promise<void> {
  const agora = new Date()

  try {
    await provisionarRegua(tenantId, agora)
  } catch (err) {
    logger.warn({ err, tenantId: String(tenantId) }, 'padroes: regua nao provisionada')
  }

  try {
    await provisionarContrato(tenantId, agora)
  } catch (err) {
    logger.warn({ err, tenantId: String(tenantId) }, 'padroes: contrato nao provisionado')
  }
}
