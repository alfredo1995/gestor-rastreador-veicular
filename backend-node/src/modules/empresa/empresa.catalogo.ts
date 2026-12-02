/**
 * Catalogo do Cadastro da Empresa — a fonte unica de verdade dos parametros.
 *
 * Cada parametro do sistema e declarado UMA vez aqui, com tipo, padrao,
 * rotulo, onde mora e quem pode edita-lo. Dele saem, sem repeticao:
 *
 *   - a validacao do PUT (empresa.service monta o zod a partir daqui);
 *   - o valor efetivo quando a empresa nao preencheu nada (`padrao`);
 *   - a tela do painel (GET /empresa/catalogo devolve isto ao navegador);
 *   - o diagnostico "o que falta para este modulo funcionar" (`exigidoPor`).
 *
 * Acrescentar um parametro e acrescentar uma entrada aqui. Nao ha segunda
 * lista para lembrar de atualizar — e essa segunda lista esquecida foi
 * exatamente o defeito que originou este arquivo: `tenants` e
 * `tenant_settings` guardavam a MESMA empresa, a tela de Configuracoes
 * gravava numa e a geracao de contrato lia da outra, entao corrigir o CNPJ na
 * tela nao mudava o CNPJ do contrato e ninguem era avisado.
 *
 * Sobre `destino`: o cadastro e um so para quem usa, mas os valores continuam
 * morando onde ja moravam, porque ha consumidores em producao lendo dali
 * (invoices le `tenant_settings.multa_atraso`, o bot le `texto_bot_whatsapp`,
 * a plataforma le `tenants.api_*`). Mover tudo de lugar seria trocar um
 * problema real por um risco maior. O que NAO se admite mais e o mesmo fato
 * em dois lugares — e disso o catalogo e o guarda: uma chave, um destino.
 */

import { caixaAlta } from '../../core/caixa-do-cadastro.js'

/** Onde o valor deste campo e gravado. */
export type Destino = 'tenants' | 'tenant_settings' | 'parametros'

export type TipoCampo =
  | 'texto'
  | 'texto_longo'
  | 'inteiro'
  | 'decimal'
  | 'booleano'
  | 'selecao'
  | 'email'
  | 'url'
  | 'hora'
  | 'data'
  | 'segredo'

export interface OpcaoDeSelecao {
  valor: string
  rotulo: string
}

/**
 * Caixa do texto gravado — `alta` e o padrao do painel inteiro (ver
 * `aplicarCaixa` em CrudPage.jsx), e este cadastro era o unico lugar que ficava
 * de fora: a mesma aba mostrava "JARDIM ORIENTAL" ao lado de "Rua dos
 * Jequitibas" e "São Paulo", porque cada um digitou como quis e o preenchimento
 * automatico do CEP devolve o texto dos Correios como veio.
 *
 * `livre` NAO e capricho: ha campo de texto cujo conteudo o computador le, e
 * em que a caixa muda o significado — dominio, URL, e-mail, fuso horario
 * (`America/Sao_Paulo`), chave PIX aleatoria, id de rastreador de marketing.
 * Maiuscula neles nao padroniza nada: quebra. Por isso a excecao e declarada
 * campo a campo, e nao deduzida.
 */
export type CaixaDoTexto = 'alta' | 'livre'

export interface CampoDoCatalogo {
  chave: string
  rotulo: string
  tipo: TipoCampo
  /** Onde grava. Herdado do grupo quando omitido. */
  destino?: Destino
  /** Texto curto abaixo do campo na tela. Diga o EFEITO, nao repita o rotulo. */
  ajuda?: string
  /**
   * `documento` marca o parametro cujo unico proposito e preencher variavel de
   * contrato, recibo ou politica — `{banco_conta}`, `{encarregado_nome}`.
   *
   * Existe porque a guarda `parametros-lidos.test.ts` exige que toda chave
   * seja lida por alguem, e `variaveisDaEmpresa` le TODAS de uma vez, sem
   * mencionar nenhuma pelo nome. Sem esta marca, o jeito de calar a guarda
   * seria afrouxa-la — e ai o parametro que precisa de COMPORTAMENTO passaria
   * junto, que e o defeito que ela existe para pegar.
   *
   * Marcar e uma decisao: "este campo nao faz nada sozinho, e nao deve fazer".
   */
  uso?: 'documento'
  /** Valor usado quando a empresa nao preencheu. Vale para leitura E para o codigo. */
  padrao?: unknown
  opcoes?: OpcaoDeSelecao[]
  min?: number
  max?: number
  /** maxlength — casado com o VarChar da coluna, quando ha coluna. */
  tamanho?: number
  mascara?: 'cnpj' | 'cpf' | 'cep' | 'telefone' | 'dinheiro' | 'percentual'
  /** So se declara para pedir excecao (`'livre'`); ver `caixaDoCampo`. */
  caixa?: CaixaDoTexto
  /** So o super_admin grava. Para o admin do tenant o campo aparece travado. */
  restrito?: boolean
  /**
   * Modulos que dependem deste campo estar preenchido. Alimenta o diagnostico
   * de prontidao — a resposta para "por que a nota nao sai?" sem abrir log.
   */
  exigidoPor?: ModuloDoSistema[]
  /**
   * A coluna e NOT NULL no banco. Apagar o campo devolve 422 em vez de
   * estourar a constraint como erro 500 sem explicacao.
   */
  naoAceitaVazio?: boolean
  /** Ocupa a linha inteira na tela. */
  largo?: boolean
}

export interface GrupoDoCatalogo {
  chave: string
  rotulo: string
  descricao: string
  icone: string
  destino: Destino
  restrito?: boolean
  campos: CampoDoCatalogo[]
}

/**
 * Modulos cuja operacao depende de parametro do cadastro estar preenchido.
 *
 * A regua de cobranca NAO esta aqui de proposito: o que falta a ela sao passos
 * em `dunning_steps` e uma integracao de envio, nada que se resolva neste
 * cadastro. Lista-la daria um "pronto" verde para quem nao tem regua nenhuma —
 * e um diagnostico que mente e pior que diagnostico nenhum.
 */
export type ModuloDoSistema =
  | 'contratos'
  | 'faturamento'
  | 'nfse'
  | 'pix'
  | 'rastreamento'

export const NOME_DO_MODULO: Record<ModuloDoSistema, string> = {
  contratos: 'Geração de contratos',
  faturamento: 'Faturamento',
  nfse: 'Nota fiscal de serviço',
  pix: 'Recebimento por PIX',
  rastreamento: 'Sincronização com a plataforma',
}

const UFS = [
  'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
  'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO',
].map((uf) => ({ valor: uf, rotulo: uf }))

const SIM_NAO = [
  { valor: '1', rotulo: 'Sim' },
  { valor: '0', rotulo: 'Não' },
]
void SIM_NAO

export const CATALOGO: GrupoDoCatalogo[] = [
  // ────────────────────────────────────────────────────────────
  {
    chave: 'identificacao',
    rotulo: 'Identificação',
    descricao: 'Quem é a empresa nos documentos que ela emite.',
    icone: '🏢',
    destino: 'tenants',
    campos: [
      {
        chave: 'empresa_nome', rotulo: 'Razão Social', tipo: 'texto', tamanho: 255,
        ajuda: 'Sai nos contratos e nas notas. É o nome do CNPJ, não o comercial.',
        exigidoPor: ['contratos', 'nfse', 'faturamento'], naoAceitaVazio: true, largo: true,
      },
      { chave: 'nome_fantasia', rotulo: 'Nome Fantasia', tipo: 'texto', tamanho: 255, largo: true },
      {
        chave: 'cnpj', rotulo: 'CNPJ', tipo: 'texto', tamanho: 20, mascara: 'cnpj',
        exigidoPor: ['contratos', 'nfse', 'faturamento'], naoAceitaVazio: true,
      },
      {
        chave: 'responsavel', rotulo: 'Responsável Legal', tipo: 'texto', tamanho: 255,
        ajuda: 'Quem assina o contrato pela empresa.',
        exigidoPor: ['contratos'],
      },
      {
        chave: 'cpf_responsavel', rotulo: 'CPF do Responsável', tipo: 'texto', tamanho: 14,
        mascara: 'cpf', exigidoPor: ['contratos'],
      },
      { chave: 'data_abertura', rotulo: 'Data de Abertura', tipo: 'data' },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'endereco',
    rotulo: 'Endereço',
    descricao: 'Endereço da sede. Vai no cabeçalho do contrato e no prestador da nota.',
    icone: '📍',
    destino: 'tenants',
    campos: [
      { chave: 'cep', rotulo: 'CEP', tipo: 'texto', tamanho: 10, mascara: 'cep' },
      {
        chave: 'endereco', rotulo: 'Logradouro', tipo: 'texto', tamanho: 255, largo: true,
        exigidoPor: ['contratos', 'nfse'],
      },
      { chave: 'numero', rotulo: 'Número', tipo: 'texto', tamanho: 20 },
      { chave: 'complemento', rotulo: 'Complemento', tipo: 'texto', tamanho: 100 },
      { chave: 'bairro', rotulo: 'Bairro', tipo: 'texto', tamanho: 255 },
      { chave: 'cidade', rotulo: 'Cidade', tipo: 'texto', tamanho: 255, exigidoPor: ['contratos', 'nfse'] },
      { chave: 'estado', rotulo: 'UF', tipo: 'selecao', opcoes: UFS, exigidoPor: ['contratos', 'nfse'] },
      // Padrao em caixa alta porque e a caixa em que o campo grava: deixar
      // "Brasil" aqui poria o padrao em caixa mista ao lado do que foi
      // digitado, na mesma linha da tela — a diferenca que esta regra veio
      // acabar.
      { chave: 'pais', rotulo: 'País', tipo: 'texto', tamanho: 50, padrao: 'BRASIL' },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'contato',
    rotulo: 'Contato',
    descricao: 'Por onde o cliente fala com a empresa — e de onde saem os envios.',
    icone: '📞',
    destino: 'tenants',
    campos: [
      {
        chave: 'email', rotulo: 'E-mail Principal', tipo: 'email', tamanho: 255,
        exigidoPor: ['contratos'], naoAceitaVazio: true,
      },
      {
        chave: 'email_financeiro', rotulo: 'E-mail Financeiro', tipo: 'email', tamanho: 255,
        ajuda: 'Recebe cópia das cobranças e retornos do gateway. Em branco, usa o principal.',
      },
      { chave: 'telefone', rotulo: 'Telefone', tipo: 'texto', tamanho: 20, mascara: 'telefone' },
      {
        chave: 'whatsapp', rotulo: 'WhatsApp', tipo: 'texto', tamanho: 20, mascara: 'telefone',
        ajuda: 'Número que aparece para o cliente como remetente das mensagens.',
      },
      { chave: 'site', rotulo: 'Site', tipo: 'url', tamanho: 255 },
      {
        chave: 'logo_url', rotulo: 'Logo', tipo: 'texto', caixa: 'livre', tamanho: 500, largo: true,
        ajuda: 'Enviada em Configurações › Logo. Aparece no painel, no portal do cliente e no contrato.',
      },
      {
        chave: 'icone_url', rotulo: 'Ícone (aba e celular)', tipo: 'texto', caixa: 'livre', tamanho: 500, largo: true,
        ajuda: 'PNG QUADRADO, 512x512. É o que aparece na aba do navegador e no atalho '
          + 'instalado no celular. O logo não serve: reduzido a 32x32 ele vira uma tira.',
      },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'fiscal',
    rotulo: 'Fiscal e Tributário',
    descricao: 'Enquadramento e inscrições. Sem isto a NFS-e é recusada pela prefeitura.',
    icone: '🧾',
    destino: 'tenants',
    campos: [
      {
        chave: 'inscricao_estadual', rotulo: 'Inscrição Estadual', tipo: 'texto', tamanho: 30,
        ajuda: 'Use ISENTO quando a empresa não tiver.',
      },
      {
        chave: 'inscricao_municipal', rotulo: 'Inscrição Municipal', tipo: 'texto', tamanho: 30,
        ajuda: 'A prefeitura identifica o prestador por ela. Serviço não sai sem.',
        exigidoPor: ['nfse'],
      },
      {
        chave: 'regime_tributario', uso: 'documento', rotulo: 'Regime Tributário', tipo: 'selecao',
        opcoes: [
          { valor: 'simples_nacional', rotulo: 'Simples Nacional' },
          { valor: 'lucro_presumido', rotulo: 'Lucro Presumido' },
          { valor: 'lucro_real', rotulo: 'Lucro Real' },
          { valor: 'mei', rotulo: 'MEI' },
        ],
        // Sem padrao de proposito, embora Simples Nacional seja o caso comum.
        // O regime define a tributacao da nota: presumir errado nao gera tela
        // em branco, gera nota emitida sob o regime errado — que se corrige
        // com a prefeitura, nao com um F5. Melhor a pendencia aparecer.
        exigidoPor: ['nfse'],
      },
      {
        chave: 'cnae', rotulo: 'CNAE Principal', tipo: 'texto', tamanho: 20,
        ajuda: 'Rastreamento de veículos costuma ser 8020-0/01.',
      },
      {
        chave: 'optante_simples', uso: 'documento', rotulo: 'Optante pelo Simples', tipo: 'booleano',
        destino: 'parametros', padrao: true,
      },
      {
        chave: 'emitir_nota_automatica', rotulo: 'Emitir nota ao confirmar pagamento',
        tipo: 'booleano', destino: 'parametros', padrao: false,
        ajuda: 'Com isto ligado, a nota sai sozinha quando a fatura é baixada.',
      },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'financeiro',
    rotulo: 'Financeiro',
    descricao: 'Encargos de atraso e dados de recebimento.',
    icone: '💰',
    destino: 'tenant_settings',
    campos: [
      {
        chave: 'multa_atraso', rotulo: 'Multa por Atraso (%)', tipo: 'decimal',
        min: 0, max: 100, padrao: 2, mascara: 'percentual',
        ajuda: 'Percentual único aplicado uma vez sobre o valor da fatura vencida.',
      },
      {
        chave: 'juros_atraso', rotulo: 'Juros (%)', tipo: 'decimal',
        min: 0, max: 100, padrao: 1, mascara: 'percentual',
        ajuda: 'Cobrado por mês de atraso, arredondando o mês para cima.',
      },
      {
        chave: 'tolerancia_atraso_dias', rotulo: 'Carência antes dos encargos (dias)',
        tipo: 'inteiro', destino: 'parametros', min: 0, max: 60, padrao: 0,
        ajuda: 'Dias após o vencimento em que ainda não há multa nem juros.',
      },
      {
        chave: 'desconto_pontualidade', rotulo: 'Desconto por Pontualidade (%)',
        tipo: 'decimal', destino: 'parametros', min: 0, max: 100, padrao: 0,
        mascara: 'percentual',
      },
      {
        chave: 'desconto_pontualidade_dias', rotulo: 'Antecedência p/ o desconto (dias)',
        tipo: 'inteiro', destino: 'parametros', min: 0, max: 60, padrao: 0,
      },
      {
        chave: 'chave_pix', rotulo: 'Chave PIX', tipo: 'texto', caixa: 'livre', tamanho: 255,
        exigidoPor: ['pix'], largo: true,
      },
      {
        chave: 'pix_tipo', rotulo: 'Tipo da Chave', tipo: 'selecao',
        opcoes: [
          { valor: 'cpf', rotulo: 'CPF' },
          { valor: 'cnpj', rotulo: 'CNPJ' },
          { valor: 'email', rotulo: 'E-mail' },
          { valor: 'telefone', rotulo: 'Telefone' },
          { valor: 'aleatoria', rotulo: 'Aleatória' },
        ],
        exigidoPor: ['pix'],
      },
      { chave: 'pix_beneficiario', rotulo: 'Beneficiário', tipo: 'texto', tamanho: 255, exigidoPor: ['pix'] },
      { chave: 'banco_nome', uso: 'documento', rotulo: 'Banco', tipo: 'texto', destino: 'parametros', tamanho: 100 },
      { chave: 'banco_agencia', uso: 'documento', rotulo: 'Agência', tipo: 'texto', destino: 'parametros', tamanho: 20 },
      { chave: 'banco_conta', uso: 'documento', rotulo: 'Conta', tipo: 'texto', destino: 'parametros', tamanho: 30 },
      { chave: 'banco_titular', uso: 'documento', rotulo: 'Titular', tipo: 'texto', destino: 'parametros', tamanho: 255, largo: true },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'cobranca',
    rotulo: 'Cobrança e Planos',
    descricao: 'O que o sistema assume ao criar uma fatura quando ninguém diz o contrário.',
    icone: '📄',
    destino: 'parametros',
    campos: [
      {
        chave: 'dia_vencimento_padrao', rotulo: 'Dia de Vencimento', tipo: 'inteiro',
        min: 1, max: 31, padrao: 10,
        ajuda: 'Dia do mês sugerido ao cadastrar cliente e ao gerar a fatura recorrente.',
      },
      {
        chave: 'periodicidade_padrao', rotulo: 'Periodicidade', tipo: 'selecao',
        opcoes: [
          { valor: 'mensal', rotulo: 'Mensal' },
          { valor: 'bimestral', rotulo: 'Bimestral' },
          { valor: 'trimestral', rotulo: 'Trimestral' },
          { valor: 'semestral', rotulo: 'Semestral' },
          { valor: 'anual', rotulo: 'Anual' },
        ],
        padrao: 'mensal',
      },
      {
        chave: 'forma_pagamento_padrao', rotulo: 'Forma de Pagamento', tipo: 'selecao',
        opcoes: [
          { valor: 'boleto', rotulo: 'Boleto' },
          { valor: 'pix', rotulo: 'PIX' },
          { valor: 'cartao', rotulo: 'Cartão' },
          { valor: 'dinheiro', rotulo: 'Dinheiro' },
          { valor: 'transferencia', rotulo: 'Transferência' },
        ],
        padrao: 'boleto',
      },
      {
        chave: 'carencia_primeira_fatura_dias', rotulo: 'Carência da 1ª fatura (dias)',
        tipo: 'inteiro', min: 0, max: 180, padrao: 0,
        ajuda: 'Prazo após a instalação antes da primeira cobrança.',
      },
      {
        chave: 'gerar_fatura_automatica', rotulo: 'Gerar faturas automaticamente',
        // ERA `false`, e ligar a regra com esse padrao PARARIA o faturamento
        // de todas as empresas — a pior regressão possível: sem fatura, não há
        // cobrança, e ninguém descobre até o mês fechar.
        //
        // Enquanto ninguém lia o campo, o padrão não tinha consequência. No
        // momento em que passa a ter, ele precisa descrever o que o sistema já
        // faz. Quem não quiser geração automática desliga.
        tipo: 'booleano', padrao: true,
        ajuda: 'Desligado, as faturas do mês só saem pelo botão em Automações.',
      },
      {
        chave: 'dias_antecedencia_geracao', rotulo: 'Gerar com antecedência de (dias)',
        // Pelo mesmo motivo, o padrão saiu de 5 para 0 (= sem janela). Com 5 e
        // vencimento no dia 10, nada seria gerado entre os dias 1 e 4 — um
        // atraso de quatro dias no faturamento de quem nunca configurou nada.
        tipo: 'inteiro', min: 0, max: 60, padrao: 0,
        ajuda: 'Zero gera assim que o mês vira. Com 5, a fatura só nasce 5 dias antes do vencimento.',
      },
      {
        chave: 'enviar_fatura_por', rotulo: 'Enviar a fatura por', tipo: 'selecao',
        opcoes: [
          { valor: 'nenhum', rotulo: 'Não enviar' },
          { valor: 'whatsapp', rotulo: 'WhatsApp' },
          { valor: 'email', rotulo: 'E-mail' },
          { valor: 'ambos', rotulo: 'WhatsApp e E-mail' },
        ],
        padrao: 'nenhum',
      },
      {
        chave: 'permitir_pagamento_parcial', rotulo: 'Aceitar pagamento parcial',
        // O padrao era `false` enquanto NADA lia o campo — inofensivo enquanto
        // ele nao fazia nada. Ao ligar a regra na baixa manual, em 24/08/2026,
        // esse padrao passaria a RECUSAR baixas que hoje passam, em todas as
        // empresas, sem ninguem ter pedido. Ligar um parametro esquecido nao
        // pode mudar o comportamento de quem nunca o configurou.
        //
        // `true` preserva o que o sistema faz hoje; quem quiser exigir o valor
        // cheio desliga, e ai a recusa e uma escolha.
        tipo: 'booleano', padrao: true,
        ajuda: 'Desligado, a baixa manual recusa valor menor que o da fatura.',
      },
      {
        chave: 'valor_instalacao_padrao', rotulo: 'Valor de Instalação (R$)',
        tipo: 'decimal', min: 0, padrao: 0, mascara: 'dinheiro',
      },
      {
        chave: 'valor_mensalidade_padrao', rotulo: 'Mensalidade Sugerida (R$)',
        tipo: 'decimal', min: 0, padrao: 0, mascara: 'dinheiro',
      },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'contratos',
    rotulo: 'Contratos',
    descricao: 'Cláusulas que variam por empresa e entram no contrato gerado.',
    icone: '📝',
    destino: 'parametros',
    campos: [
      {
        chave: 'vigencia_meses', rotulo: 'Vigência (meses)', tipo: 'inteiro',
        min: 1, max: 120, padrao: 12,
      },
      { chave: 'renovacao_automatica', uso: 'documento', rotulo: 'Renovação automática', tipo: 'booleano', padrao: true },
      {
        chave: 'multa_rescisoria_percent', rotulo: 'Multa Rescisória (%)', tipo: 'decimal',
        min: 0, max: 100, padrao: 0, mascara: 'percentual',
        ajuda: 'Percentual sobre as parcelas restantes em caso de cancelamento antes do prazo.',
      },
      {
        chave: 'aviso_previo_dias', rotulo: 'Aviso Prévio (dias)', tipo: 'inteiro',
        min: 0, max: 180, padrao: 30,
      },
      {
        chave: 'foro_comarca', rotulo: 'Foro / Comarca', tipo: 'texto', tamanho: 255,
        // Sem `exigidoPor`: em branco o contrato usa a cidade da empresa, que e
        // o que a lei ja presumiria. Cobrar preenchimento viraria pendencia
        // permanente para quem esta satisfeito com o padrao.
        ajuda: 'Comarca eleita para dirimir dúvidas. Em branco, usa a cidade da empresa.',
        largo: true,
      },
      { chave: 'exigir_testemunhas', uso: 'documento', rotulo: 'Exigir testemunhas', tipo: 'booleano', padrao: false },
      {
        chave: 'validade_link_assinatura_dias', rotulo: 'Validade do link de assinatura (dias)',
        tipo: 'inteiro', min: 1, max: 365, padrao: 30,
        ajuda: 'Depois disso o link enviado ao cliente para de abrir.',
      },
      {
        chave: 'texto_contrato', rotulo: 'Observações padrão do contrato', tipo: 'texto_longo',
        destino: 'tenant_settings', largo: true,
      },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'ordens_servico',
    rotulo: 'Ordens de Serviço',
    descricao: 'O que o instalador é obrigado a registrar antes de finalizar.',
    icone: '🔧',
    destino: 'parametros',
    campos: [
      {
        chave: 'prefixo_numeracao', rotulo: 'Prefixo da numeração', tipo: 'texto', tamanho: 10,
        padrao: 'OS', ajuda: 'Exemplo: OS-000123.',
      },
      {
        chave: 'prazo_padrao_horas', rotulo: 'Prazo de atendimento (horas)', tipo: 'inteiro',
        min: 1, max: 2160, padrao: 48,
      },
      {
        chave: 'exigir_checklist', rotulo: 'Exigir checklist ANTES da instalação',
        tipo: 'booleano', padrao: false,
        ajuda: 'A vistoria de chegada. É ela que registra a avaria preexistente e defende o '
          + 'instalador da acusação de ter quebrado o que já estava quebrado.',
      },
      {
        // Nasce DESLIGADO, e isso e escolha: quem opera hoje so registra avaria
        // preexistente, e ligar por padrao passaria a barrar a conclusao de
        // toda ordem por uma passagem que ninguem foi instruido a fazer.
        chave: 'exigir_checklist_depois', rotulo: 'Exigir checklist DEPOIS da instalação',
        tipo: 'booleano', padrao: false,
        ajuda: 'A segunda passagem, na saída. É a única prova de que a instalação não quebrou '
          + 'nada — e o sistema compara as duas, apontando o item que funcionava e parou.',
      },
      {
        chave: 'minimo_fotos', rotulo: 'Mínimo de fotos', tipo: 'inteiro', min: 0, max: 20, padrao: 0,
        ajuda: 'Zero libera finalizar sem foto. A foto é a prova da instalação em disputa com o cliente.',
      },
      {
        chave: 'exigir_assinatura_cliente', rotulo: 'Exigir assinatura do cliente',
        tipo: 'booleano', padrao: false,
      },
      // `exigir_geolocalizacao` foi RETIRADO em 24/08/2026.
      //
      // Ele aparecia na tela desde a v6.3.0 e nada o lia — e não podia ler:
      // `service_orders` não tem coluna de latitude nem de longitude, o app do
      // técnico não pede permissão de localização, e a tela web não captura
      // nada. Ligar a opção não tinha como mudar coisa alguma.
      //
      // Tirar é mais honesto do que deixar: um campo que promete uma exigência
      // que o sistema não consegue cumprir é pior do que a ausência dele.
      // Voltar exige, nesta ordem: colunas na tabela, captura no app (que já
      // pede permissão de câmera, então o caminho existe), e só então a regra
      // em `pendenciasParaConcluir`.
      {
        chave: 'permitir_finalizar_sem_itens', rotulo: 'Permitir finalizar sem itens',
        tipo: 'booleano', padrao: true,
      },
      { chave: 'notificar_cliente_abertura', rotulo: 'Avisar o cliente na abertura', tipo: 'booleano', padrao: false },
      { chave: 'notificar_cliente_conclusao', rotulo: 'Avisar o cliente na conclusão', tipo: 'booleano', padrao: false },
      {
        chave: 'garantia_instalacao_dias', rotulo: 'Garantia da instalação (dias)',
        tipo: 'inteiro', min: 0, max: 3650, padrao: 90,
      },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'privacidade',
    rotulo: 'Privacidade e LGPD',
    descricao: 'Quem responde pelos dados, e por quanto tempo eles ficam.',
    icone: '🔒',
    destino: 'parametros',
    campos: [
      {
        chave: 'encarregado_nome', uso: 'documento', rotulo: 'Encarregado (DPO)', tipo: 'texto', tamanho: 150,
        padrao: '',
        ajuda: 'A LGPD exige indicar quem atende o titular. Sem nome aqui, a política de privacidade sai sem responsável.',
      },
      {
        chave: 'encarregado_email', uso: 'documento', rotulo: 'E-mail do encarregado', tipo: 'texto', caixa: 'livre', tamanho: 150,
        padrao: '',
        ajuda: 'É o canal que o titular usa para pedir acesso ou eliminação. Precisa ser lido por alguém.',
      },
      // ── Retenção. Zero = NÃO APAGA, e é o padrão de todos.
      //
      // Apagar é irreversível, e escolher prazo pelo dono do negócio seria
      // decidir quanto tempo ele consegue provar o que fez. O prazo sugerido
      // de cada um está em `dados-pessoais.catalogo.ts`, junto do motivo.
      {
        chave: 'retencao_historico_rota_dias', rotulo: 'Guardar histórico de rota por (dias)',
        tipo: 'inteiro', min: 0, max: 3650, padrao: 0,
        ajuda: 'Zero = não apaga. É o dado que mais cresce e o que mais revela sobre a rotina de alguém; sugerido 90 dias.',
      },
      {
        chave: 'retencao_mensagens_dias', rotulo: 'Guardar mensagens enviadas por (dias)',
        tipo: 'inteiro', min: 0, max: 3650, padrao: 0,
        ajuda: 'Zero = não apaga. O texto costuma trazer valor de fatura e vencimento; sugerido 180 dias.',
      },
      {
        chave: 'retencao_leads_dias', rotulo: 'Guardar interessados sem contato por (dias)',
        tipo: 'inteiro', min: 0, max: 3650, padrao: 0,
        ajuda: 'Zero = não apaga. Lead nunca contratou nada: é a base legal mais frágil do sistema. Sugerido 365 dias.',
      },
      {
        chave: 'retencao_nps_dias', rotulo: 'Guardar respostas de pesquisa por (dias)',
        tipo: 'inteiro', min: 0, max: 3650, padrao: 0,
        // O levantamento da LGPD já declarava 24 meses para `nps_responses`, e
        // até 30/08/2026 NENHUM código cumpria: não havia parâmetro nem
        // descarte. Promessa escrita que o sistema não executa é pior que
        // silêncio — manda o titular acreditar num prazo que não existe.
        ajuda: 'Zero = não apaga. O comentário é texto livre e pode conter qualquer coisa que a pessoa resolveu escrever. Sugerido 730 dias (24 meses).',
      },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'operacional',
    rotulo: 'Operacional',
    descricao: 'Fuso, moeda e janelas de disparo automático.',
    icone: '⚙️',
    destino: 'tenant_settings',
    campos: [
      {
        chave: 'timezone', rotulo: 'Fuso Horário', tipo: 'texto', caixa: 'livre', tamanho: 255,
        padrao: 'America/Sao_Paulo',
        ajuda: 'Define a hora que o cliente vê e a hora em que os disparos acontecem.',
      },
      { chave: 'moeda', rotulo: 'Moeda', tipo: 'texto', tamanho: 5, padrao: 'BRL' },
      {
        chave: 'dias_notificacao', rotulo: 'Avisar vencimento com (dias)', tipo: 'inteiro',
        min: 0, max: 60, padrao: 3,
      },
      {
        chave: 'dias_bloqueio', rotulo: 'Bloquear após (dias de atraso)', tipo: 'inteiro',
        min: 0, max: 180, padrao: 15,
        ajuda: 'Zero desliga o bloqueio automático.',
      },
      { chave: 'hora_inicio_disparo', rotulo: 'Disparos a partir de', tipo: 'hora', padrao: '08:00' },
      { chave: 'hora_fim_disparo', rotulo: 'Disparos até', tipo: 'hora', padrao: '20:00' },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'comunicacao',
    rotulo: 'Comunicação',
    descricao: 'Textos que o cliente recebe. Aceitam as mesmas variáveis do contrato.',
    icone: '💬',
    destino: 'tenant_settings',
    campos: [
      { chave: 'texto_fatura', rotulo: 'Mensagem da fatura', tipo: 'texto_longo', largo: true },
      { chave: 'texto_fatura_atraso', rotulo: 'Mensagem de fatura em atraso', tipo: 'texto_longo', largo: true },
      { chave: 'bot_whatsapp_ativo', rotulo: 'Bot do WhatsApp ativo', tipo: 'booleano', padrao: false },
      { chave: 'texto_bot_whatsapp', rotulo: 'Resposta automática do bot', tipo: 'texto_longo', largo: true },
    ],
  },

  // ────────────────────────────────────────────────────────────
  /**
   * MARKETING — e o aviso de que os tres primeiros campos NAO MEDEM NADA.
   *
   * ─── O que foi medido em 01/10/2026 ──────────────────────────────────
   *
   * A descricao desta secao dizia "Rastreadores de audiencia do site e do
   * portal do cliente". Nao eram. Os tres campos salvavam desde sempre e
   * NENHUMA linha do frontend os lia: nao havia `gtag`, `fbq` nem GTM em
   * pagina alguma do painel, do portal ou da landing de indicacao. Quem
   * preenchia via o valor gravado com sucesso e nunca via um evento chegar —
   * e nao tinha como descobrir, porque campo que salva parece campo que
   * funciona. Mesmo formato de [[configuracao-que-nao-faz-nada]].
   *
   * ─── Por que nao foi so "injetar o script" ───────────────────────────
   *
   * Porque a CSP do painel e `script-src 'self'`, e ela e carga, nao enfeite:
   * o token da sessao vive em `localStorage`, entao QUALQUER script de
   * terceiro na origem do painel o le e o leva embora. O raciocinio inteiro
   * esta em `docker/nginx/conf.d/snippets/seguranca.conf`.
   *
   * E restringir a CSP por CAMINHO nao resolve: `localStorage` e por ORIGEM.
   * Liberar GTM so em `/portal/indique/` deixaria o script rodando na mesma
   * origem que guarda o token de quem esta logado — bastaria um operador abrir
   * um link de indicacao da propria empresa.
   *
   * Entao a troca real e: medir audiencia custa aceitar que um script de
   * terceiro possa ler a sessao de todo mundo. Nao e ajuste de campo, e
   * decisao de seguranca — e fica para o dono.
   *
   * O caminho que mediria SEM esse custo e servir as paginas publicas de uma
   * ORIGEM SEPARADA (sem token nenhum em `localStorage`), ou medir pelo
   * servidor (Measurement Protocol do GA / Conversions API da Meta). Os dois
   * sao projeto, nao correcao.
   *
   * Enquanto nao houver decisao, os campos FICAM — ninguem perde o valor
   * guardado — e o rotulo diz que eles sao anotacao.
   */
  {
    chave: 'marketing',
    rotulo: 'Marketing',
    descricao:
      'Link de afiliado e newsletter. Os três códigos de medição são ANOTAÇÃO: ' +
      'ficam guardados aqui para você usar no site da sua empresa, e o painel ' +
      'não dispara nenhum deles.',
    icone: '📣',
    destino: 'tenant_settings',
    campos: [
      { chave: 'google_analytics_id', rotulo: 'Google Analytics (anotação)', tipo: 'texto', caixa: 'livre', tamanho: 50 },
      { chave: 'google_tag_manager_id', rotulo: 'Google Tag Manager (anotação)', tipo: 'texto', caixa: 'livre', tamanho: 50 },
      { chave: 'facebook_pixel_id', rotulo: 'Facebook Pixel (anotação)', tipo: 'texto', caixa: 'livre', tamanho: 50 },
      { chave: 'link_afiliado', rotulo: 'Link de Afiliado', tipo: 'texto', caixa: 'livre', tamanho: 500, largo: true },
      { chave: 'newsletter_ativo', rotulo: 'Newsletter ativa', tipo: 'booleano', padrao: false },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'plataforma',
    rotulo: 'Plataforma de Rastreamento',
    descricao: 'Credencial do TrackMax/Traccar de onde vêm os veículos e as posições.',
    icone: '🛰️',
    destino: 'tenants',
    restrito: true,
    campos: [
      {
        chave: 'modo_operacao', rotulo: 'Modo', tipo: 'selecao', restrito: true,
        opcoes: [
          { valor: 'api', rotulo: 'API — sincroniza com a plataforma' },
          { valor: 'manual', rotulo: 'Manual — cadastro digitado no RASTOR' },
        ],
        // API e o padrao desde 01/10/2026, por decisao do dono: quem contrata
        // o RASTOR ja tem plataforma de rastreamento, e a empresa nova nascer
        // em "manual" significava cadastro digitado a mao ate alguem reparar
        // que havia um interruptor. Nao e trava: quem opera sem plataforma
        // troca aqui mesmo. Os campos abaixo (`exigidoPor: ['rastreamento']`)
        // sao o que falta preencher para o modo API sair do papel — e o vigia
        // avisa (`empresa_em_api_sem_plataforma`) se ficarem vazios.
        padrao: 'api',
      },
      {
        chave: 'api_plataforma', rotulo: 'Plataforma', tipo: 'selecao', restrito: true,
        opcoes: [
          { valor: 'trackmax', rotulo: 'TrackMax' },
          { valor: 'traccar', rotulo: 'Traccar' },
        ],
        exigidoPor: ['rastreamento'],
      },
      { chave: 'api_url', rotulo: 'URL do Servidor', tipo: 'url', tamanho: 255, restrito: true, exigidoPor: ['rastreamento'], largo: true },
      { chave: 'api_porta', rotulo: 'Porta', tipo: 'texto', caixa: 'livre', tamanho: 10, restrito: true },
      { chave: 'api_email', rotulo: 'Usuário / E-mail', tipo: 'texto', caixa: 'livre', tamanho: 255, restrito: true, exigidoPor: ['rastreamento'] },
      { chave: 'api_senha', rotulo: 'Senha', tipo: 'segredo', tamanho: 255, restrito: true, exigidoPor: ['rastreamento'] },
      { chave: 'api_token', rotulo: 'Token', tipo: 'segredo', tamanho: 255, restrito: true },
      {
        chave: 'api_verify_tls', rotulo: 'Validar certificado TLS', tipo: 'booleano',
        restrito: true, padrao: true,
        ajuda: 'Desligue apenas para servidor com certificado próprio. Desligado, a conexão aceita qualquer certificado.',
      },
    ],
  },

  // ────────────────────────────────────────────────────────────
  {
    chave: 'assinatura',
    rotulo: 'Plano e Situação',
    descricao: 'Contrato da empresa com a plataforma. Só o administrador do RASTOR altera.',
    icone: '🎫',
    destino: 'tenants',
    restrito: true,
    campos: [
      { chave: 'platform_plan_id', rotulo: 'Plano da Plataforma', tipo: 'inteiro', restrito: true },
      {
        chave: 'status', rotulo: 'Situação', tipo: 'selecao', restrito: true,
        opcoes: [
          { valor: 'ativo', rotulo: 'Ativo' },
          { valor: 'suspenso', rotulo: 'Suspenso' },
          { valor: 'cancelado', rotulo: 'Cancelado' },
          { valor: 'inativo', rotulo: 'Inativo' },
        ],
        padrao: 'ativo',
      },
      {
        chave: 'dns_rastor', rotulo: 'Domínio próprio', tipo: 'texto', caixa: 'livre', tamanho: 255,
        restrito: true, largo: true,
        // A ajuda existe porque preencher este campo NAO faz o dominio
        // funcionar — ele so muda o endereco escrito nos links. Sem esta
        // linha, quem digita um dominio que ainda nao aponta para o servidor
        // fica com links que nao abrem e sem nada que explique o porque.
        ajuda: 'Ex.: painel.suaempresa.com.br. Os links enviados ao cliente passam a sair '
          + 'neste endereço. Antes de preencher, o domínio precisa apontar para o servidor '
          + 'e ter certificado — veja RUNBOOK 8.1. Errado ou sem certificado, o cliente '
          + 'recebe link que não abre.',
      },
    ],
  },
]

// ────────────────────────────────────────────────────────────
// Indices derivados — montados uma vez, na carga do modulo.
// ────────────────────────────────────────────────────────────

export interface CampoResolvido extends CampoDoCatalogo {
  destino: Destino
  grupo: string
  restrito: boolean
  /** Sempre resolvida: a tela le daqui, nao deduz. */
  caixa: CaixaDoTexto
}

/**
 * Qual a caixa deste campo — decidida UMA vez, aqui, e enviada resolvida para
 * a tela dentro do catalogo.
 *
 * O padrao e `alta` para texto livre. Quem escolheu foi o campo: tipo que o
 * computador le (`email`, `url`, `segredo`) ou que ja tem forma propria
 * (`selecao`, numero, data, hora) nunca entra; texto com mascara tambem nao,
 * porque a mascara so deixa digito passar; e `texto_longo` fica de fora de
 * proposito — sao os modelos de contrato, de fatura e do bot, que vao para o
 * CLIENTE, e em caixa alta viram grito.
 */
export function caixaDoCampo(campo: CampoDoCatalogo): CaixaDoTexto {
  if (campo.caixa) return campo.caixa
  if (campo.tipo !== 'texto' || campo.mascara) return 'livre'
  return 'alta'
}

/**
 * Normaliza o texto de um campo de caixa alta.
 *
 * Sem acento pelo mesmo motivo do resto do painel: "SÃO PAULO" e "SAO PAULO"
 * sao a mesma cidade, e guardar as duas grafias faz busca e agrupamento
 * tratarem como duas.
 *
 * Mora no catalogo — e nao so na tela — porque valor tambem chega por
 * importacao e pela API, e regra de padronizacao que so existe no navegador e
 * regra que nao vale.
 */
export function aplicarCaixaDoCampo(campo: CampoResolvido, valor: string): string {
  if (campo.caixa !== 'alta') return valor
  return caixaAlta(valor)
}

/**
 * Todos os campos, com `destino` e `restrito` ja herdados do grupo.
 *
 * Falha na carga se houver chave repetida. Chave duplicada em destinos
 * diferentes recria exatamente o defeito que este catalogo existe para
 * impedir — e um erro que so aparece meses depois, quando alguem nota que
 * gravar num lugar nao muda o outro. Melhor o processo nao subir.
 */
export const CAMPOS: CampoResolvido[] = (() => {
  const vistos = new Map<string, string>()
  const lista: CampoResolvido[] = []
  for (const grupo of CATALOGO) {
    for (const campo of grupo.campos) {
      const anterior = vistos.get(campo.chave)
      if (anterior) {
        throw new Error(
          `Catalogo da empresa: chave "${campo.chave}" declarada em "${anterior}" e "${grupo.chave}". ` +
          'Uma chave, um destino — ver o comentario no topo de empresa.catalogo.ts.'
        )
      }
      vistos.set(campo.chave, grupo.chave)
      lista.push({
        ...campo,
        destino: campo.destino ?? grupo.destino,
        grupo: grupo.chave,
        restrito: campo.restrito ?? grupo.restrito ?? false,
        caixa: caixaDoCampo(campo),
      })
    }
  }
  return lista
})()

export const CAMPO_POR_CHAVE: Map<string, CampoResolvido> = new Map(
  CAMPOS.map((c) => [c.chave, c])
)

export function camposDoDestino(destino: Destino): CampoResolvido[] {
  return CAMPOS.filter((c) => c.destino === destino)
}

/** Padroes do catalogo, por chave. So entram chaves que declaram `padrao`. */
export const PADROES: Record<string, unknown> = Object.fromEntries(
  CAMPOS.filter((c) => c.padrao !== undefined).map((c) => [c.chave, c.padrao])
)

/** Chaves cujo valor nunca volta em texto claro para o navegador. */
export const SEGREDOS: string[] = CAMPOS.filter((c) => c.tipo === 'segredo').map((c) => c.chave)

/** Modulo -> chaves que ele exige preenchidas. */
export const EXIGENCIAS: Record<ModuloDoSistema, string[]> = (() => {
  const mapa = {} as Record<ModuloDoSistema, string[]>
  for (const modulo of Object.keys(NOME_DO_MODULO) as ModuloDoSistema[]) mapa[modulo] = []
  for (const campo of CAMPOS) {
    for (const modulo of campo.exigidoPor ?? []) mapa[modulo].push(campo.chave)
  }
  return mapa
})()

/** Chaves cuja coluna e NOT NULL — apagar devolve 422, nao erro 500. */
export const NAO_ACEITAM_VAZIO: string[] = CAMPOS.filter((c) => c.naoAceitaVazio).map((c) => c.chave)
