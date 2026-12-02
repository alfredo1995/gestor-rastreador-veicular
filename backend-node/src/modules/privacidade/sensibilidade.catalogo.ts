/**
 * O QUE NAO PODE SAIR NUM RELATORIO, NUM PRINT, NUM LOG.
 *
 * ─── O buraco que isto fecha ──────────────────────────────────────────
 *
 * `dados-pessoais.catalogo.ts` classifica dado de PESSOA, e faz isso bem: 22
 * tabelas com titular, base legal, finalidade e prazo. Mas ele responde uma
 * pergunta so, e o sistema guarda duas outras coisas que tambem nao podem
 * circular:
 *
 *   SEGREDO      a chave do Asaas, o token do WhatsApp, o hash da senha
 *   FINANCEIRO   quanto cada cliente paga, quanto o vendedor recebe
 *
 * Ate 08/09/2026 nao havia como responder "quais colunas nao podem sair num
 * relatorio?" ou "o que precisa ser tapado antes de mandar este print?". A
 * resposta morava na cabeca de quem escrevia a consulta — e **uma chave de
 * producao ja apareceu num print durante um trabalho deste projeto** (v6.8.31:
 * a chave do Asaas era renderizada em texto puro na tela de Integracoes, e foi
 * fotografada). O campo virou `password` naquele dia; o que faltava era o
 * lugar onde se consulta ANTES de mostrar qualquer coisa.
 *
 * ─── Por que estende, e nao duplica ───────────────────────────────────
 *
 * `pessoal` NAO e declarado aqui: e DERIVADO de `CATALOGO`. Redeclarar as 22
 * tabelas neste arquivo criaria duas verdades sobre a mesma coisa, e a segunda
 * ficaria para tras no primeiro cadastro novo — que e como
 * `technical_history` acabou documentada por dois anos sem nunca ter existido.
 * Uma tabela sai do catalogo de dado pessoal e sai daqui junto, sem ninguem
 * lembrar.
 *
 * ─── Por que SEGREDO e lista, e FINANCEIRO e padrao ───────────────────
 *
 * Nao e inconsistencia: as consequencias de errar sao diferentes.
 *
 * Segredo esquecido entrega a conta do gateway de uma empresa — irreversivel,
 * e ninguem fica sabendo. Sao 18 colunas em 7 tabelas (medido no schema), cabe
 * numa lista escrita a mao, e escrever a mao obriga a pensar em cada uma. Ha
 * guarda que reprova coluna com cara de segredo que nao esteja aqui.
 *
 * Financeiro esquecido expoe um valor comercial — ruim, e reversivel, e
 * geralmente visivel para quem recebeu. Sao ~50 colunas em 30 tabelas, e
 * crescem toda vez que um modulo ganha um campo de valor. Uma lista a mao
 * desse tamanho envelhece calada, que e pior que o padrao. Aqui o padrao
 * acerta por construcao e as excecoes sao declaradas.
 */

import { CATALOGO } from './dados-pessoais.catalogo.js'

/**
 * Do mais restrito para o menos. A ORDEM e usada para decidir: coluna que se
 * encaixa em mais de um nivel recebe o mais alto.
 *
 * `users.senha` e as duas coisas — identifica a pessoa e e credencial. Trata-la
 * como `pessoal` a deixaria sair num dossie de LGPD, que e exatamente o
 * documento que o titular pede e que vai para fora.
 */
export const NIVEIS = ['segredo', 'pessoal', 'financeiro', 'interno'] as const
export type Sensibilidade = (typeof NIVEIS)[number]

/**
 * Coluna que guarda credencial, ou o que abre uma porta.
 *
 * O motivo de cada uma fica escrito: quem for mexer precisa saber o que
 * quebra. Varias vivem cifradas com prefixo `ENC:` — e cifrado no banco NAO
 * torna seguro devolver na resposta, porque a API decifra para usar.
 */
export const SEGREDOS: Record<string, Record<string, string>> = {
  tenants: {
    api_senha: 'senha da plataforma de rastreamento (TrackMax/Traccar), cifrada ENC:',
    api_token: 'token da plataforma de rastreamento, cifrado ENC:',
    integ_whatsapp_token: 'token do provedor de WhatsApp, cifrado ENC:',
    integ_billing_token: 'chave do gateway de cobranca (Asaas), cifrada ENC: — a que apareceu num print',
    integ_smtp_senha: 'senha do servidor de e-mail, cifrada ENC:',
    integ_sms_token: 'token do gateway de SMS, cifrado ENC:',
    portal_api_token:
      'segredo DA EMPRESA para o portal do cliente. Desde a v5.5.3 so o hash e ' +
      'gravado; a coluna em texto puro fica zerada e sobrevive por compatibilidade.',
    portal_api_token_hash: 'SHA-256 do token do portal — e por ele que a busca acontece',
  },
  users: {
    senha: 'hash bcrypt. Nao sai nem em dossie de LGPD: e credencial, nao dado do titular.',
    totp_segredo:
      'segredo do segundo fator, em base32 e cifrado ENC:. Quem o tiver gera os ' +
      'codigos de 6 digitos daquela conta indefinidamente — ele vale MAIS que a ' +
      'senha, porque nao expira e a pessoa nao tem como perceber que vazou.',
  },
  totp_codigos_de_resgate: {
    codigo_hash:
      'bcrypt do codigo de resgate. Cada um entra sem o celular, entao vale uma ' +
      'senha — e por isso e guardado como hash, e nao em claro.',
  },
  apns: {
    senha: 'senha do ponto de acesso da operadora — credencial de terceiro',
  },
  tenant_integrations: {
    api_key: 'credencial de integracao, cifrada ENC:',
    api_secret: 'credencial de integracao, cifrada ENC:',
    senha: 'credencial de integracao, cifrada ENC:',
    token: 'credencial de integracao, cifrada ENC:',
  },
  invoices: {
    token_publico:
      'abre a fatura SEM login (v6.8.5). Quem tem o token ve valor, vencimento e ' +
      'meio de pagamento daquele cliente. Gerado sob demanda, justamente para ' +
      'fatura que ninguem cobrou nao ter porta aberta.',
  },
  contracts: {
    token: 'abre a pagina publica de ASSINATURA. Vazado, um terceiro assina pelo cliente.',
  },
  nps_responses: {
    token: 'abre a pesquisa de satisfacao daquele cliente sem login',
  },
}

/**
 * Coluna que PARECE segredo e nao e.
 *
 * Mesma funcao da `SEM_DADO_PESSOAL` do catalogo vizinho: sem esta lista, o
 * jeito mais facil de calar a guarda seria afrouxar o detector — e ai o
 * proximo token de verdade passaria junto. Cada linha e uma decisao.
 */
export const PARECE_SEGREDO_E_NAO_E: Record<string, string> = {
  'users.must_change_password':
    'e um SINALIZADOR (0/1) dizendo que a conta importada precisa definir senha. ' +
    'Casa com o detector por conter "password" e nao guarda segredo nenhum.',
}

/**
 * Coluna de dinheiro.
 *
 * O padrao acerta por construcao — `valor_mensal`, `preco`, `comissao`,
 * `saldo`, `multa`. Ver o cabecalho sobre por que aqui e padrao e no segredo e
 * lista.
 */
const PADRAO_FINANCEIRO =
  /^(valor|preco|saldo|total|multa|juros|desconto|comissao|recompensa|custo|tarifa|mensalidade|receita|despesa)/i

/**
 * Coluna que casa com o padrao de dinheiro e nao e dinheiro.
 *
 * Sao os `total_*` de CONTAGEM. Marca-los como financeiro nao vazaria nada,
 * mas encheria o dicionario de falso positivo — e classificacao com ruido e
 * classificacao que ninguem le.
 */
export const PARECE_FINANCEIRO_E_NAO_E = new Set([
  'total_parcelas',
  'total_veiculos',
  'total_paginas',
  'total_registros',
])

/** { tabela -> colunas com dado pessoal }, DERIVADO do catalogo vizinho. */
const PESSOAIS_POR_TABELA = new Map(CATALOGO.map((t) => [t.tabela, new Set(t.campos)]))

/**
 * O nivel de uma coluna. Sempre devolve algo — `interno` e uma resposta, e
 * nao a ausencia de uma.
 */
export function sensibilidadeDe(tabela: string, coluna: string): Sensibilidade {
  if (SEGREDOS[tabela]?.[coluna]) return 'segredo'
  if (PESSOAIS_POR_TABELA.get(tabela)?.has(coluna)) return 'pessoal'
  if (PADRAO_FINANCEIRO.test(coluna) && !PARECE_FINANCEIRO_E_NAO_E.has(coluna)) return 'financeiro'
  return 'interno'
}

/**
 * As colunas que NAO podem aparecer num relatorio, num print ou num log.
 *
 * So `segredo`. Dado pessoal e financeiro SAI em relatorio — e para isso que
 * o sistema existe: a fatura mostra o valor, o dossie mostra o CPF. O que
 * nunca sai, para ninguem e em nenhum formato, e credencial.
 */
export function colunasQueNuncaSaem(tabela: string): string[] {
  return Object.keys(SEGREDOS[tabela] ?? {}).sort()
}

/** Todas as colunas de segredo do sistema, como `tabela.coluna`. */
export function todosOsSegredos(): string[] {
  return Object.entries(SEGREDOS)
    .flatMap(([tabela, colunas]) => Object.keys(colunas).map((c) => `${tabela}.${c}`))
    .sort()
}
