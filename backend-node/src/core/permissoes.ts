/**
 * Permissoes por usuario — quem decide, tela a tela, se a requisicao passa.
 *
 * ─── O que havia ──────────────────────────────────────────────────────
 *
 * Acesso so por PERFIL, fixo no codigo: todo financeiro via o mesmo que todo
 * financeiro, e o menu mostrava o sistema inteiro a quem so recebia 403 ao
 * clicar. Em 26/09/2026 o dono pediu marcar e desmarcar tela por tela na
 * conta de cada pessoa, com "ver" e "alterar", seguindo a logica do tecnico:
 * cada um ve o que e dele, sem poder administrativo.
 *
 * ─── As tres regras, na ordem em que valem ────────────────────────────
 *
 *   1. ADMIN nasce vendo e alterando tudo — e, desde 28/09/2026, tambem pode
 *      ser ajustado tela a tela, como qualquer outro (pedido do dono: "todas
 *      as contas de administrador tem que ter acesso ao quadro de permissoes").
 *      Ate entao a conta admin nem abria o quadro, e a razao era boa: tirar a
 *      tela de Usuarios do unico admin tranca a empresa para fora dela mesma.
 *      Essa trava nao foi removida, mudou de lugar — ela agora e a REGRA 2:
 *      Usuarios esta fora do catalogo, nenhuma caixinha o alcanca, e por isso
 *      um administrador que se restringiu demais sempre consegue voltar e
 *      desfazer. E o que torna a regra 1 segura sem precisar de excecao.
 *   2. Tela FORA do catalogo (Usuarios, Configuracoes, Integracoes, Empresa,
 *      Automacoes, Auditoria, Privacidade, Sincronizacao...) segue o perfil,
 *      como antes. E o "sem poder administrativo": nenhuma caixinha libera.
 *   3. Tela DO catalogo: vale o que a conta tem marcado (`users.permissoes`)
 *      ou, se nada foi salvo, o padrao do perfil no catalogo. GET pede "ver";
 *      qualquer outro metodo pede "alterar". Rota que so o admin chama
 *      (`requireProfile('admin')` sozinho — reabrir OS, cancelar contrato) NAO
 *      e liberada por caixinha: "alterar" e o trabalho do dia, nao desfazer o
 *      que ja foi fechado.
 *
 * ─── Onde isto roda ───────────────────────────────────────────────────
 *
 * Em DOIS pontos, porque sao duas perguntas diferentes:
 *
 *   requireAuth     RESTRINGE. Roda em toda rota autenticada — inclusive nas
 *                   que nao tem `requireProfile`, que sao muitas (a lista de
 *                   clientes, por exemplo). Sem isto, desmarcar "Clientes"
 *                   so esconderia o menu.
 *   requireProfile  LIBERA. O perfil nao estava na lista da rota, mas a conta
 *                   tem a tela marcada.
 *
 * O menu e a tela usam `permissoesEfetivas` pelo `/auth/me`: o que o menu
 * mostra e, por construcao, o que a API aceita.
 */

import type { Request } from 'express'
import { TELAS, type ChaveDaTela, type Nivel, padraoDoPerfil } from './permissoes.catalogo.js'

export type MapaDePermissoes = Partial<Record<ChaveDaTela, Nivel>>

const NIVEIS: Nivel[] = ['nenhum', 'ver', 'alterar']

/** Le o JSON gravado. Qualquer coisa estranha vira "sem personalizacao". */
export function lerPermissoes(bruto: string | null | undefined): MapaDePermissoes | null {
  if (!bruto) return null
  try {
    const obj = JSON.parse(bruto) as Record<string, unknown>
    const saida: MapaDePermissoes = {}
    for (const tela of TELAS) {
      const v = obj[tela.chave]
      if (typeof v === 'string' && (NIVEIS as string[]).includes(v)) saida[tela.chave] = v as Nivel
    }
    return saida
  } catch {
    return null
  }
}

/**
 * O nivel que vale para cada tela desta conta.
 *
 * Tela ausente do JSON salvo cai no padrao do perfil, e nao em "nenhum": tela
 * NOVA no catalogo nao pode sumir de quem ja tinha permissoes personalizadas
 * antes de ela existir.
 */
export function permissoesEfetivas(perfil: string, salvas: MapaDePermissoes | null): Record<ChaveDaTela, Nivel> {
  const saida = {} as Record<ChaveDaTela, Nivel>
  for (const tela of TELAS) {
    saida[tela.chave] = salvas?.[tela.chave] ?? padraoDoPerfil(tela, perfil)
  }
  return saida
}

/** O caminho da API sem `/api`, sem query. */
function caminhoDaApi(req: Request): string {
  const bruto = (req.originalUrl || req.url || '').split('?')[0] ?? ''
  return bruto.replace(/^\/api(?=\/|$)/, '') || '/'
}

/** O padrao casa o INICIO do caminho, segmento a segmento; `*` casa um qualquer. */
function casaPrefixo(segmentos: string[], padrao: string): boolean {
  const partes = padrao.split('/').filter(Boolean)
  if (partes.length > segmentos.length) return false
  return partes.every((p, i) => p === '*' || p === segmentos[i])
}

/**
 * A tela dona deste caminho: o padrao MAIS LONGO que casa por segmento
 * inteiro. `/reports/strategic` e de Indicadores da empresa, e nao de
 * Relatorios; `/sellers/12/commissions` e de Comissoes, e nao de Vendedores; e
 * `/clientsx` nao e de `/clients`.
 */
export function telaDoCaminho(caminho: string): (typeof TELAS)[number] | null {
  const segmentos = caminho.split('/').filter(Boolean)
  let melhor: (typeof TELAS)[number] | null = null
  let tamanho = -1
  for (const tela of TELAS) {
    for (const p of tela.prefixos) {
      const n = p.split('/').filter(Boolean).length
      if (n > tamanho && casaPrefixo(segmentos, p)) {
        melhor = tela
        tamanho = n
      }
    }
  }
  return melhor
}

function nivelPedido(req: Request): Exclude<Nivel, 'nenhum'> {
  return req.method === 'GET' || req.method === 'HEAD' ? 'ver' : 'alterar'
}

function basta(tem: Nivel, pedido: Exclude<Nivel, 'nenhum'>): boolean {
  return pedido === 'ver' ? tem !== 'nenhum' : tem === 'alterar'
}

interface ContaDaSessao {
  perfil: string
  permissoes?: MapaDePermissoes | null
}

/**
 * RESTRINGE: a conta personalizada tirou esta tela (ou tirou o "alterar")?
 *
 * So age em conta COM permissoes salvas. Sem elas, o perfil continua
 * decidindo em `requireProfile`, exatamente como antes de 26/09/2026.
 */
export function recusadoPelaPermissao(req: Request, conta: ContaDaSessao): boolean {
  // O super_admin e da PLATAFORMA, e nao de uma empresa: ele nao aparece na
  // tela de Usuarios do tenant e ninguem marca caixinha para ele.
  //
  // O admin SAIU desta linha em 28/09/2026. Antes ele tinha passe livre e o
  // quadro de permissoes nem abria para contas administrativas; o dono pediu
  // que abrisse. Sem tirar o passe aqui, o quadro viraria enfeite: marcaria,
  // salvaria, e a API continuaria aceitando tudo — pior do que nao ter,
  // porque a tela PROMETERIA uma restricao que nao existe.
  //
  // A trava que motivava o passe livre continua de pe, so que por outro
  // caminho: Usuarios, Configuracoes, Integracoes, Empresa, Automacoes,
  // Auditoria e Privacidade estao FORA do catalogo (regra 2), entao
  // `telaDoCaminho` devolve null para elas e o `return false` logo abaixo as
  // deixa passar. Nenhuma caixinha alcanca a tela de Usuarios — e por isso um
  // administrador que se restringiu demais sempre consegue voltar e desfazer.
  if (conta.perfil === 'super_admin') return false
  if (!conta.permissoes) return false
  const tela = telaDoCaminho(caminhoDaApi(req))
  if (!tela) return false
  const tem = permissoesEfetivas(conta.perfil, conta.permissoes)[tela.chave]
  return !basta(tem, nivelPedido(req))
}

/**
 * LIBERA: o perfil nao esta na lista da rota, mas a conta tem a tela marcada.
 *
 * Nunca libera rota so-de-admin nem so-de-super_admin — ver a regra 3.
 */
export function liberadoPelaPermissao(req: Request, conta: ContaDaSessao, permitidos: string[]): boolean {
  if (conta.perfil === 'super_admin') return false
  // Sem permissoes salvas, quem decide e o perfil, como sempre foi. Liberar
  // pelo PADRAO do catalogo faria um erro de digitacao nele abrir a tela para
  // todas as contas daquele perfil, sem ninguem ter marcado nada.
  if (!conta.permissoes) return false
  const soAdministracao = permitidos.every((p) => p === 'admin' || p === 'super_admin')
  if (soAdministracao) return false
  const tela = telaDoCaminho(caminhoDaApi(req))
  if (!tela) return false
  const tem = permissoesEfetivas(conta.perfil, conta.permissoes ?? null)[tela.chave]
  return basta(tem, nivelPedido(req))
}
