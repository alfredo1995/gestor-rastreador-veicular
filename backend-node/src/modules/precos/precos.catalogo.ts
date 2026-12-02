/**
 * O que o RASTOR cobra — a lista dos modulos cobraveis e como cada um e medido.
 *
 * ─── O que fica AQUI e o que fica no BANCO ────────────────────────────
 *
 * Aqui: o que e ESTRUTURAL — quais modulos existem, em que unidade se conta,
 * de onde sai a contagem, o que e gratuito por desenho. Isso muda quando o
 * produto muda, e mudar exige codigo novo de qualquer forma.
 *
 * No banco (`catalogo_pacotes`): o PRECO — quanto custa, quantas unidades
 * cabem, quanto custa a excedente. Isso muda por decisao comercial, e quem
 * decide nao abre editor de codigo. O super_admin edita pela tela.
 *
 * A separacao importa: preco no codigo obriga deploy para uma tabela nova, e
 * modulo no banco deixa alguem "criar" um modulo que nenhuma linha de codigo
 * sabe cobrar.
 *
 * ─── Como o uso e medido ──────────────────────────────────────────────
 *
 * Cada modulo declara `origemDoUso`, e o medidor (precos.medidores.ts) conta
 * dali. Nao ha contador incrementado a mao: contador que se atualiza por
 * chamada perde evento em falha e conta duas vezes em retentativa, e a
 * diferenca so aparece na fatura do cliente.
 *
 *   tabela_propria  o modulo ja registra cada evento cobravel numa tabela
 *                   sua, com `periodo` gravado (e o caso da NF-e)
 *   consumo         o modulo nao tinha registro; usa `consumo_eventos`
 *   assinatura      nao se mede — e mensalidade fixa
 *   externo         a medicao acontece fora do RASTOR
 */

/** Chave do modulo. Novo modulo cobravel entra aqui, e so aqui. */
export type ModuloCobravel =
  | 'nfe'
  | 'cobranca'
  | 'captura_notas'
  | 'consulta_placa'
  | 'whatsapp'
  | 'sms'

export type OrigemDoUso = 'tabela_propria' | 'consumo' | 'assinatura' | 'externo'

export interface ModuloDoCatalogo {
  chave: ModuloCobravel
  nome: string
  /** O que se conta. Aparece na tela ao lado do numero. */
  unidade: string
  unidadePlural: string
  descricao: string
  origemDoUso: OrigemDoUso
  /**
   * Franquia que a empresa tem SEM contratar nada.
   *
   * Hoje so a consulta de placa tem: 100 por mes, por decisao comercial. Zero
   * significa "precisa contratar para usar".
   */
  franquiaGratuita: number
  /** Texto curto da regra comercial, para a tela do master nao mentir. */
  observacao?: string
  icone: string
}

export const MODULOS: ModuloDoCatalogo[] = [
  {
    chave: 'nfe',
    nome: 'Nota Fiscal Eletrônica',
    unidade: 'nota', unidadePlural: 'notas',
    descricao: 'Emissão de NFS-e pelo painel, com a franquia do pacote contratado.',
    // `fiscal_notes` grava `periodo` no PEDIDO — e nao na competencia, que pode
    // ser futura. Contar dali e contar o que de fato saiu.
    origemDoUso: 'tabela_propria',
    franquiaGratuita: 0,
    observacao: 'Avulsa fora de pacote. Nota cancelada não consome franquia.',
    icone: '🧾',
  },
  {
    chave: 'cobranca',
    nome: 'Cobrança Digital',
    unidade: 'cobrança', unidadePlural: 'cobranças',
    descricao: 'Boleto, PIX e cartão emitidos pelo gateway de pagamento.',
    // Conta a fatura que FOI para o gateway (tem `provider`), nao toda fatura:
    // fatura registrada a mao no painel nao gera custo nenhum.
    origemDoUso: 'tabela_propria',
    franquiaGratuita: 0,
    icone: '💳',
  },
  {
    chave: 'captura_notas',
    nome: 'Captura de Notas Fiscais',
    unidade: 'documento', unidadePlural: 'documentos',
    descricao: 'Leitura automática de notas recebidas para o contas a pagar.',
    origemDoUso: 'consumo',
    franquiaGratuita: 0,
    icone: '📥',
  },
  {
    chave: 'consulta_placa',
    nome: 'Consulta de Placa',
    unidade: 'consulta', unidadePlural: 'consultas',
    descricao: 'Dados do veículo pela placa, na montagem e no cadastro.',
    // O `plate_cache` NAO serve de medidor: nao tem `tenant_id` (e cache
    // global por placa) e a segunda consulta a mesma placa nem chega ao
    // fornecedor. Quem registra o evento cobravel e o modulo de placas, em
    // `consumo_eventos`.
    origemDoUso: 'consumo',
    franquiaGratuita: 100,
    observacao: '100 consultas por mês inclusas, sem contratar nada. Grátis na implantação.',
    icone: '🔎',
  },
  {
    chave: 'whatsapp',
    nome: 'WhatsApp (ZapMax)',
    unidade: 'mensalidade', unidadePlural: 'mensalidades',
    descricao: 'Gateway de WhatsApp da ZapMax Brasil.',
    // Mensalidade fixa: nao ha franquia de mensagem a controlar, entao medir
    // envio aqui daria um numero que nao entra em conta nenhuma.
    origemDoUso: 'assinatura',
    franquiaGratuita: 0,
    icone: '💬',
  },
  {
    chave: 'sms',
    nome: 'SMS',
    unidade: 'mensagem', unidadePlural: 'mensagens',
    descricao: 'Pacotes contratados direto em sms.trackmax.com.br.',
    // A cobranca acontece la, e o RASTOR nao tem como saber o saldo. Dizer um
    // numero aqui seria inventar.
    origemDoUso: 'externo',
    franquiaGratuita: 0,
    observacao: 'Contratado e cobrado fora do RASTOR, em sms.trackmax.com.br.',
    icone: '📱',
  },
]

export const MODULO_POR_CHAVE: Map<ModuloCobravel, ModuloDoCatalogo> = new Map(
  MODULOS.map((m) => [m.chave, m])
)

export const CHAVES_DE_MODULO: ModuloCobravel[] = MODULOS.map((m) => m.chave)

export function ehModuloCobravel(v: unknown): v is ModuloCobravel {
  return typeof v === 'string' && MODULO_POR_CHAVE.has(v as ModuloCobravel)
}

// ────────────────────────────────────────────────────────────
// Plano do RASTOR (mensalidade por faixa de placas)
// ────────────────────────────────────────────────────────────

/**
 * As duas tabelas de mensalidade.
 *
 * O preco muda conforme a empresa usa ou nao a plataforma TrackMax — quem usa
 * paga menos, e o setup dela e gratuito.
 *
 * A coluna `platform_plans.plataforma` guarda `trackmax` ou `traccar`, e
 * `traccar` significa "QUALQUER outra plataforma", nao so o Traccar. O nome
 * vem de quando eram as duas unicas; o rotulo abaixo e o que aparece na tela,
 * para nao induzir quem le a achar que ha uma terceira tabela para quem usa
 * outra coisa.
 */
export const TABELAS_DE_PLANO = [
  { valor: 'trackmax', rotulo: 'Com plataforma TrackMax', setupPadrao: 0 },
  { valor: 'traccar', rotulo: 'Sem plataforma TrackMax', setupPadrao: 199 },
] as const

export type ChaveDaTabela = (typeof TABELAS_DE_PLANO)[number]['valor']

/**
 * O que o setup inclui — texto que a tela do master mostra e que o contrato
 * pode reaproveitar.
 *
 * Fica no codigo porque descreve o SERVICO, nao o preco: o valor esta em
 * `platform_plans.setup`, editavel; o escopo do que esta incluido muda quando
 * o produto muda.
 */
export const SETUP_INCLUI = [
  'Parametrização completa da empresa',
  'Configuração dos módulos contratados',
  'Configuração de regras, preferências e parâmetros operacionais',
  'Ajustes iniciais de usuários, permissões e estrutura da empresa',
  'Configuração dos recursos disponíveis em cada módulo',
  'Parametrização dos serviços adicionais contratados',
  'Ajustes e configurações possíveis nas APIs e integrações disponíveis',
  'Apoio técnico durante a implantação e configuração inicial',
]

export const SETUP_NAO_INCLUI =
  'Desenvolvimento personalizado, criação de novas integrações, APIs não ' +
  'disponíveis nativamente e alterações específicas de código não estão ' +
  'incluídos no setup e são orçados separadamente.'
