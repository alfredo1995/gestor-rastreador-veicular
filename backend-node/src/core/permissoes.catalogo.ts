/**
 * Catalogo de telas que se liberam por caixinha — e o padrao de cada perfil.
 *
 * ─── De onde saiu o padrao ────────────────────────────────────────────
 *
 * Do que a API JA aceitava em 26/09/2026, rota por rota (`requireProfile` de
 * cada `*.routes.ts`): "alterar" quando o perfil escreve, "ver" quando so le,
 * "nenhum" quando leva 403. Assim "Aplicar um perfil" e o menu de quem nao foi
 * personalizado mostram exatamente o que a API faz — o menu deixa de oferecer
 * o que responde 403, que era o defeito do financeiro, do supervisor e do
 * suporte ("veem o sistema todo").
 *
 * Onde o perfil tem a rota mas a tela nao e dele, o padrao e "nenhum" para o
 * MENU (ex.: o vendedor le `/sellers` so para achar o proprio cadastro, mas
 * "Vendedores" nao e tela dele). Sem permissoes salvas, a API continua
 * decidindo pelo perfil, entao isso nao tira nada de ninguem.
 *
 * ─── O que NAO esta aqui, de proposito ────────────────────────────────
 *
 * Telas administrativas nao se liberam por caixinha (decisao do dono):
 * Usuarios, Configuracoes/Empresa, Integracoes, Automacoes, Auditoria,
 * Privacidade, Sincronizacao, WhatsApp, Disparo em Massa e Contratos. As
 * cinco ultimas porque a API as tem INTEIRAS como `requireProfile('admin')`,
 * que nenhuma caixinha libera (regra 3 de `permissoes.ts`) — lista-las seria
 * uma caixinha que marca e nao faz nada.
 *
 * `soVer`: a tela so tem leitura para quem nao e admin (escrever e rota so de
 * admin, ou nao existe). A caixinha "Alterar" nao aparece.
 *
 * Prefixo com `*` casa UM segmento qualquer: `/sellers/*` + `/commissions`
 * separa Comissoes de Vendedores, que dividem o mesmo `/sellers` na API.
 */

export type Nivel = 'nenhum' | 'ver' | 'alterar'
type PerfilDeEmpresa = 'financeiro' | 'supervisor' | 'vendedor' | 'instalador' | 'suporte'

export interface TelaDoCatalogo {
  chave: string
  rotulo: string
  grupo: string
  prefixos: string[]
  padrao: Partial<Record<PerfilDeEmpresa, Nivel>>
  soVer?: boolean
}

const A: Nivel = 'alterar'
const V: Nivel = 'ver'

export const TELAS = [
  // ── Geral ──
  { chave: 'dashboard', rotulo: 'Dashboard', grupo: 'Geral', prefixos: ['/dashboard'], soVer: true,
    padrao: { financeiro: V, supervisor: V, suporte: V } },
  { chave: 'notificacoes', rotulo: 'Notificações', grupo: 'Geral', prefixos: ['/notifications'],
    padrao: { financeiro: A, supervisor: A, vendedor: A, instalador: A, suporte: A } },

  // ── CRM ──
  { chave: 'funil', rotulo: 'Funil de Vendas', grupo: 'CRM', prefixos: ['/leads'],
    padrao: { supervisor: A, vendedor: A } },
  { chave: 'indicacoes', rotulo: 'Indicações', grupo: 'CRM', prefixos: ['/referrals'],
    padrao: { supervisor: A, vendedor: A } },
  { chave: 'clientes', rotulo: 'Clientes', grupo: 'CRM', prefixos: ['/clients'],
    padrao: { financeiro: A, supervisor: A, vendedor: A } },

  // ── Dispositivos ──
  { chave: 'veiculos', rotulo: 'Veículos', grupo: 'Dispositivos', prefixos: ['/vehicles', '/plates'],
    padrao: { supervisor: A } },
  { chave: 'rastreadores', rotulo: 'Rastreadores', grupo: 'Dispositivos', prefixos: ['/devices'],
    padrao: { supervisor: A } },
  { chave: 'chips', rotulo: 'Chips', grupo: 'Dispositivos', prefixos: ['/chips'],
    padrao: { supervisor: A } },
  { chave: 'montagem', rotulo: 'Montar Veículo', grupo: 'Dispositivos', prefixos: ['/vehicle-assembly'],
    padrao: { supervisor: A } },

  // ── Cadastros ──
  { chave: 'modelos', rotulo: 'Modelos', grupo: 'Cadastros', prefixos: ['/device-models'], padrao: { supervisor: A } },
  { chave: 'fornecedores', rotulo: 'Fornecedores', grupo: 'Cadastros', prefixos: ['/fornecedores'], padrao: { supervisor: A } },
  { chave: 'apns', rotulo: 'APN', grupo: 'Cadastros', prefixos: ['/apns'], padrao: { supervisor: A } },
  { chave: 'operadoras', rotulo: 'Operadoras', grupo: 'Cadastros', prefixos: ['/operadoras'], padrao: { supervisor: A } },
  { chave: 'pacotes_mb', rotulo: 'Pacotes MB', grupo: 'Cadastros', prefixos: ['/pacotes-mb'], padrao: { supervisor: A } },
  { chave: 'tecnologias', rotulo: 'Tecnologias', grupo: 'Cadastros', prefixos: ['/tecnologias'], padrao: { supervisor: A } },

  // ── Rastreamento ──
  { chave: 'mapa', rotulo: 'Mapa / Posições', grupo: 'Rastreamento', prefixos: ['/tracking'], soVer: true,
    padrao: { supervisor: V } },

  // ── Operacional ──
  { chave: 'agenda', rotulo: 'Agenda', grupo: 'Operacional', prefixos: ['/agenda'],
    padrao: { supervisor: A, instalador: A } },
  { chave: 'ordens', rotulo: 'Ordens de Serviço', grupo: 'Operacional', prefixos: ['/service-orders'],
    padrao: { supervisor: A, instalador: A } },
  { chave: 'pontos', rotulo: 'Pontos de Instalação', grupo: 'Operacional', prefixos: ['/installation-points'],
    padrao: { supervisor: A } },

  // ── Financeiro ──
  { chave: 'faturas', rotulo: 'Faturas', grupo: 'Financeiro', prefixos: ['/invoices', '/billing'], padrao: { financeiro: A } },
  { chave: 'cobrancas', rotulo: 'Cobranças', grupo: 'Financeiro', prefixos: ['/cobrancas'], padrao: { financeiro: A } },
  { chave: 'nota_fiscal', rotulo: 'Nota Fiscal', grupo: 'Financeiro', prefixos: ['/fiscal'], padrao: { financeiro: A } },
  { chave: 'regua', rotulo: 'Régua de Cobrança', grupo: 'Financeiro', prefixos: ['/dunning'], padrao: { financeiro: A } },
  { chave: 'reajuste', rotulo: 'Reajuste Anual', grupo: 'Financeiro', prefixos: ['/reajustes', '/indices'], padrao: { financeiro: A } },
  { chave: 'despesas', rotulo: 'Despesas', grupo: 'Financeiro', prefixos: ['/expenses'], padrao: { financeiro: A } },
  { chave: 'fluxo_de_caixa', rotulo: 'Fluxo de Caixa', grupo: 'Financeiro', prefixos: ['/cashflow'], soVer: true,
    padrao: { financeiro: V } },

  // ── Comunicação ──
  { chave: 'sms', rotulo: 'SMS', grupo: 'Comunicação', prefixos: ['/sms'], padrao: { financeiro: A, suporte: A } },
  { chave: 'suporte', rotulo: 'Suporte (chamados)', grupo: 'Comunicação', prefixos: ['/support-tickets'], padrao: { suporte: A } },
  { chave: 'nps', rotulo: 'NPS', grupo: 'Comunicação', prefixos: ['/nps'], padrao: { supervisor: A, suporte: A } },

  // ── Equipe ──
  { chave: 'vendedores', rotulo: 'Vendedores', grupo: 'Equipe', prefixos: ['/sellers'], padrao: { supervisor: A } },
  { chave: 'comissoes', rotulo: 'Comissões', grupo: 'Equipe', prefixos: ['/sellers/ranking', '/sellers/*/commissions'],
    padrao: { financeiro: A, supervisor: V, vendedor: V } },
  { chave: 'instaladores', rotulo: 'Instaladores', grupo: 'Equipe', prefixos: ['/installers'], padrao: { supervisor: A } },
  { chave: 'indicadores', rotulo: 'Indicadores (parceiros)', grupo: 'Equipe', prefixos: ['/indicadores'],
    padrao: { financeiro: A, supervisor: A } },

  // ── Fechamentos ──
  { chave: 'fechamentos', rotulo: 'Fechamentos', grupo: 'Fechamentos', prefixos: ['/payouts'], padrao: { financeiro: A } },

  // ── Métricas (a antiga Gestao do menu) ──
  { chave: 'planos', rotulo: 'Planos / Tabela de Preços', grupo: 'Métricas', prefixos: ['/plans'], soVer: true,
    padrao: { supervisor: V, vendedor: V } },
  { chave: 'relatorios', rotulo: 'Relatórios', grupo: 'Métricas', prefixos: ['/reports'], soVer: true,
    padrao: { financeiro: V, supervisor: V } },
  { chave: 'estrategico', rotulo: 'Indicadores da empresa', grupo: 'Métricas', prefixos: ['/reports/strategic'], soVer: true,
    padrao: { financeiro: V } },
] as const satisfies readonly TelaDoCatalogo[]

export type ChaveDaTela = (typeof TELAS)[number]['chave']

export const CHAVES_DAS_TELAS: ChaveDaTela[] = TELAS.map((t) => t.chave)

export const PERFIS_DE_EMPRESA: PerfilDeEmpresa[] = ['financeiro', 'supervisor', 'vendedor', 'instalador', 'suporte']

export function padraoDoPerfil(tela: TelaDoCatalogo, perfil: string): Nivel {
  // ADMIN NASCE COM TUDO — e isso precisa ser dito aqui, em voz alta.
  //
  // `tela.padrao` so lista os perfis de empresa, entao `admin` cairia no
  // `?? 'nenhum'` abaixo e um administrador sem nada salvo perderia o sistema
  // inteiro. Ate 28/09/2026 isso nao aparecia porque `permissoesEfetivas`
  // devolvia 'alterar' para admin ANTES de chegar aqui; com o quadro de
  // permissoes passando a valer tambem para ele (pedido do dono em 28/09), o
  // padrao teve de existir de verdade.
  if (perfil === 'admin') return 'alterar'
  return tela.padrao[perfil as PerfilDeEmpresa] ?? 'nenhum'
}

/** Grupos na ordem do menu, e o padrao de cada perfil — para a tela de Usuarios. */
export function catalogoParaTela() {
  const grupos: Array<{ grupo: string; telas: Array<{ chave: string; rotulo: string; so_ver: boolean }> }> = []
  for (const t of TELAS as readonly TelaDoCatalogo[]) {
    let g = grupos.find((x) => x.grupo === t.grupo)
    if (!g) { g = { grupo: t.grupo, telas: [] }; grupos.push(g) }
    g.telas.push({ chave: t.chave, rotulo: t.rotulo, so_ver: !!t.soVer })
  }
  const padroes: Record<string, Record<string, Nivel>> = {}
  for (const p of PERFIS_DE_EMPRESA) {
    padroes[p] = Object.fromEntries((TELAS as readonly TelaDoCatalogo[]).map((t) => [t.chave, padraoDoPerfil(t, p)]))
  }
  return { grupos, padroes }
}
