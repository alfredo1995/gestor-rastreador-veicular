/**
 * Catalogo dos tutoriais em video — DADO, nao comportamento.
 *
 * ─── O estado deste arquivo ───────────────────────────────────────────
 *
 * NADA importa este arquivo ainda, de proposito. Em 23/09/2026 o dono pediu
 * para preparar o tutorial em video e NAO implementar: o que existe aqui e a
 * lista pronta, com a rota, o publico e a data da tela ja conferida no git,
 * para que o dia da implementacao seja preencher `arquivo` e ligar o player.
 *
 * O plano completo esta em `docs/PLANO-TUTORIAL-VIDEO.md`, e os roteiros de
 * gravacao em `docs/ROTEIROS-TUTORIAL-VIDEO.md`.
 *
 * Confira a coerencia com `npm run conferir:tutoriais` (no `frontend/`).
 *
 * ─── Por que o catalogo e um arquivo de codigo, e nao uma tabela ──────
 *
 * Porque ele muda junto com a tela que ensina. Estando aqui, entra no MESMO
 * commit da mudanca e a revisao ve os dois lados; numa tabela de banco, a
 * tela muda hoje e o video continua prometendo o caminho antigo, sem ninguem
 * ficar sabendo.
 *
 * ─── `paginas` e `telaMudouEm`: a guarda contra o video que mente ─────
 *
 * Video envelhece sozinho — a tela muda, o video fica, e o tutorial passa a
 * ensinar com confianca um caminho que nao existe mais. Isso e pior do que
 * nao ter tutorial, porque o usuario confia, e e o que mata tutorial em video
 * de sistema interno em um ano.
 *
 * Por isso cada item declara QUAIS arquivos de tela ele mostra e a data em que
 * essas telas estavam quando o video foi gravado (ou, por enquanto, quando o
 * catalogo foi escrito). `scripts/conferir-tutoriais.mjs` compara essa data
 * com `git log -1` de cada pagina e acusa o video desatualizado.
 *
 * Ao regravar: suba o `-vN` do nome do arquivo (o cache de `/uploads/` e de
 * 1 hora, entao nome novo entra no ar na hora) e carimbe `telaMudouEm` com a
 * data de hoje.
 *
 * ─── Onde os arquivos moram ───────────────────────────────────────────
 *
 * `/uploads/tutoriais/<arquivo>` — volume `rastor_uploads`, servido pelo
 * nginx na propria origem (a CSP do painel so permite `media-src 'self'`).
 * Enviar com `scripts/enviar-tutorial.sh`.
 *
 * ATENCAO: `/uploads/` responde SEM LOGIN (medido em producao, 200 sem
 * token). Gravar sempre na empresa 63, que e de teste — nunca com nome, CPF,
 * placa ou telefone de cliente real, porque o arquivo fica publico a quem
 * tiver o endereco.
 */

/** Pasta publica onde os videos ficam, se um dia houver algum. */
export const BASE_DOS_VIDEOS = '/uploads/tutoriais'

/**
 * Como o tutorial e entregue.
 *
 * `animacao` — cenas em `cenas.js`, desenhadas pelo painel. E o formato de
 *   TODOS os 15 hoje (23/09/2026), e o motivo esta no cabecalho de `cenas.js`:
 *   nao ha arquivo para hospedar, nao pesa no 4G, ja nasce legendado e nao
 *   envelhece quando a tela muda.
 * `video` — arquivo MP4 em `/uploads/tutoriais/`. Continua previsto: quatro
 *   assuntos (cadastro, buscar/filtrar, contrato e reajuste) ganhariam com uma
 *   gravacao curta mostrando a tela de verdade. Um item pode ter os dois.
 */
export const FORMATOS = ['animacao', 'video']

/**
 * Os 15 tutoriais.
 *
 * `arquivo: null` = ainda nao gravado. O botao "Ver tutorial" nao deve
 * aparecer nesses — tela sem video nao mostra nada, e o sistema nao fica com
 * buraco visivel enquanto a gravacao acontece aos poucos.
 *
 * `abreSozinho` vale so para os seis do nucleo e os tres de perfil, UMA vez
 * cada: tutorial que interrompe toda vez deixa de ser ajuda e vira obstaculo,
 * e a pessoa aprende a fechar sem ler — inclusive o aviso que importa.
 */
export const TUTORIAIS = [
  // ─── Nucleo: a ORDEM do negocio, que e onde o usuario novo erra ─────
  {
    slug: 'fluxo-do-rastor',
    formato: 'animacao',
    titulo: 'O fluxo do RASTOR em 3 minutos',
    resumo: 'Venda, contrato, ordem de serviço, montagem, ativação e cobrança — nessa ordem, e por quê.',
    rota: '/',
    perfis: ['admin', 'supervisor', 'financeiro'],
    abreSozinho: true,
    duracaoAlvo: '3:25',
    arquivo: null,
    // Conceito: quase nao mostra tela, entao quase nao envelhece.
    paginas: ['frontend/src/pages/Dashboard.jsx'],
    telaMudouEm: '2026-09-14',
  },
  {
    slug: 'primeiro-dia',
    formato: 'animacao',
    titulo: 'Primeiro dia: plano, cliente e veículo',
    resumo: 'O plano vem antes do cliente, porque é dele que sai o preço da mensalidade.',
    rota: '/clients',
    perfis: ['admin', 'supervisor', 'vendedor'],
    abreSozinho: true,
    duracaoAlvo: '1:55',
    arquivo: null,
    paginas: [
      'frontend/src/pages/Plans.jsx',
      'frontend/src/pages/Clients.jsx',
      'frontend/src/pages/Vehicles.jsx',
    ],
    telaMudouEm: '2026-09-22',
  },
  {
    slug: 'estoque-rastreador-chip',
    formato: 'animacao',
    titulo: 'Estoque: rastreador e chip',
    resumo: 'Cadastrar o aparelho e o chip antes da instalação — e por que IMEI e ICCID importam.',
    rota: '/devices',
    perfis: ['admin', 'supervisor'],
    abreSozinho: true,
    duracaoAlvo: '1:30',
    arquivo: null,
    paginas: ['frontend/src/pages/Devices.jsx', 'frontend/src/pages/Chips.jsx'],
    telaMudouEm: '2026-09-18',
  },
  {
    slug: 'os-e-montagem',
    formato: 'animacao',
    titulo: 'Ordem de serviço e montagem',
    resumo: 'Abrir a OS, escolher instalador e ponto, e montar o conjunto rastreador + chip + placa.',
    rota: '/service-orders',
    perfis: ['admin', 'supervisor'],
    abreSozinho: true,
    duracaoAlvo: '2:05',
    arquivo: null,
    paginas: [
      'frontend/src/pages/ServiceOrders.jsx',
      'frontend/src/pages/VehicleAssembly.jsx',
      'frontend/src/pages/InstallationPoints.jsx',
    ],
    telaMudouEm: '2026-09-22',
  },
  {
    slug: 'ativacao-e-faturamento',
    formato: 'animacao',
    titulo: 'Ativação e faturamento',
    resumo: 'Sem ativar a placa não existe fatura — e é isso que confunde quem começa.',
    rota: '/invoices',
    perfis: ['admin', 'financeiro'],
    abreSozinho: true,
    duracaoAlvo: '1:30',
    arquivo: null,
    paginas: ['frontend/src/pages/Invoices.jsx', 'frontend/src/pages/Vehicles.jsx'],
    telaMudouEm: '2026-09-10',
  },
  {
    slug: 'cobranca-e-regua',
    formato: 'animacao',
    titulo: 'Cobrança e régua',
    resumo: 'Emitir, dar baixa — e o que a régua faz sozinha com o cliente de verdade.',
    rota: '/cobrancas',
    perfis: ['admin', 'financeiro'],
    abreSozinho: true,
    duracaoAlvo: '2:05',
    arquivo: null,
    paginas: ['frontend/src/pages/Cobrancas.jsx', 'frontend/src/pages/Dunning.jsx'],
    telaMudouEm: '2026-09-17',
  },

  // ─── Por perfil: o que cada um abre no celular ──────────────────────
  {
    slug: 'tecnico-em-campo',
    formato: 'animacao',
    titulo: 'Técnico em campo',
    resumo: 'Abrir a ordem do dia, conferir IMEI e ICCID contra o aparelho, fotos, assinatura e concluir.',
    rota: '/service-orders',
    perfis: ['instalador'],
    abreSozinho: true,
    duracaoAlvo: '3:20',
    arquivo: null,
    paginas: ['frontend/src/pages/ServiceOrders.jsx'],
    telaMudouEm: '2026-09-22',
  },
  {
    slug: 'vendedor-na-rua',
    formato: 'animacao',
    titulo: 'Vendedor na rua',
    resumo: 'Funil, tabela de preços, converter o lead em cliente e acompanhar as próprias comissões.',
    rota: '/leads',
    perfis: ['vendedor'],
    abreSozinho: true,
    duracaoAlvo: '2:50',
    arquivo: null,
    paginas: [
      'frontend/src/pages/Leads.jsx',
      'frontend/src/pages/Plans.jsx',
      'frontend/src/pages/Comissoes.jsx',
    ],
    telaMudouEm: '2026-09-22',
  },
  {
    slug: 'financeiro-no-dia-a-dia',
    formato: 'animacao',
    titulo: 'Financeiro no dia a dia',
    resumo: 'Ler a fatura, dar baixa, conciliar, e onde entram despesas e fluxo de caixa.',
    rota: '/invoices',
    perfis: ['financeiro'],
    abreSozinho: true,
    duracaoAlvo: '2:30',
    arquivo: null,
    paginas: [
      'frontend/src/pages/Invoices.jsx',
      'frontend/src/pages/Expenses.jsx',
      'frontend/src/pages/Cashflow.jsx',
    ],
    telaMudouEm: '2026-09-14',
  },

  // ─── Transversais: um video, muitas telas ───────────────────────────
  {
    slug: 'telas-de-cadastro',
    formato: 'animacao',
    titulo: 'As telas de cadastro são todas iguais',
    resumo: 'Um formulário, os mesmos botões. Vale para APN, operadoras, pacotes, tecnologias, modelos e fornecedores.',
    rota: '/operadoras',
    perfis: ['admin', 'supervisor'],
    abreSozinho: false,
    duracaoAlvo: '2:00',
    arquivo: null,
    // Doze telas com o mesmo formato. Vigiamos o COMPONENTE que as gera:
    // e ele que muda quando o formato muda.
    paginas: ['frontend/src/components/CrudPage.jsx'],
    telaMudouEm: '2026-09-18',
  },
  {
    slug: 'buscar-filtrar-exportar',
    formato: 'animacao',
    titulo: 'Buscar, filtrar e exportar',
    resumo: 'A busca, os filtros e o botão de exportar funcionam igual em toda lista do sistema.',
    rota: '/clients',
    perfis: ['admin', 'supervisor', 'financeiro', 'vendedor'],
    abreSozinho: false,
    duracaoAlvo: '2:00',
    arquivo: null,
    paginas: ['frontend/src/components/CrudPage.jsx'],
    telaMudouEm: '2026-09-18',
  },
  {
    slug: 'falar-com-o-cliente',
    formato: 'animacao',
    titulo: 'Falar com o cliente',
    resumo: 'WhatsApp, disparo em massa, SMS e pesquisa de satisfação — e o cuidado de cada um.',
    rota: '/whatsapp',
    perfis: ['admin', 'supervisor', 'suporte'],
    abreSozinho: false,
    duracaoAlvo: '1:20',
    arquivo: null,
    paginas: [
      'frontend/src/pages/WhatsApp.jsx',
      'frontend/src/pages/Sms.jsx',
      'frontend/src/pages/Nps.jsx',
    ],
    telaMudouEm: '2026-08-25',
  },

  // ─── Sob demanda: pouca gente toca, e confunde muito ────────────────
  {
    slug: 'contrato-e-assinatura',
    formato: 'animacao',
    titulo: 'Contrato e assinatura digital',
    resumo: 'Montar o modelo, gerar o contrato e mandar o link de assinatura ao cliente.',
    rota: '/contracts',
    perfis: ['admin', 'supervisor'],
    abreSozinho: false,
    duracaoAlvo: '1:30',
    arquivo: null,
    paginas: ['frontend/src/pages/Contracts.jsx'],
    telaMudouEm: '2026-09-14',
  },
  {
    slug: 'reajuste-anual',
    formato: 'animacao',
    titulo: 'Reajuste anual pelo IPCA',
    resumo: 'O que o reajuste muda no contrato do cliente, e de onde vem o índice.',
    rota: '/reajustes',
    perfis: ['admin', 'financeiro'],
    abreSozinho: false,
    duracaoAlvo: '1:20',
    arquivo: null,
    paginas: ['frontend/src/pages/Reajustes.jsx'],
    telaMudouEm: '2026-09-03',
  },
  {
    slug: 'fechamento-de-comissao',
    formato: 'animacao',
    titulo: 'Fechamento de comissão',
    resumo: 'Acertar o período com vendedor e instalador — e por que pagar nos dois lugares paga duas vezes.',
    rota: '/fechamentos/vendedores',
    perfis: ['admin', 'financeiro'],
    abreSozinho: false,
    duracaoAlvo: '1:30',
    arquivo: null,
    paginas: ['frontend/src/pages/Fechamentos.jsx', 'frontend/src/pages/Comissoes.jsx'],
    telaMudouEm: '2026-09-22',
  },
]

/** Teto de peso da pasta inteira, em MB. E a conta do 4G da oficina. */
export const TETO_DE_PESO_MB = 80

/** Quantos tem arquivo de video gravado (hoje: nenhum; todos sao animacao). */
export function gravados() {
  return TUTORIAIS.filter((t) => t.arquivo)
}

/**
 * O tutorial daquela rota, para aquele perfil — ou `null`.
 *
 * Devolve so o que tem CONTEUDO: animacao (cenas escritas) ou arquivo de
 * video. Tela sem tutorial nao mostra botao nenhum, e assim o catalogo pode
 * crescer aos poucos sem deixar buraco na interface.
 */
export function tutorialDaRota(rota, perfil, cenasPorSlug) {
  return (
    TUTORIAIS.find((t) => {
      if (t.rota !== rota) return false
      if (perfil && !t.perfis.includes(perfil)) return false
      const temAnimacao = t.formato === 'animacao' && Boolean(cenasPorSlug?.[t.slug])
      return temAnimacao || Boolean(t.arquivo)
    }) ?? null
  )
}
