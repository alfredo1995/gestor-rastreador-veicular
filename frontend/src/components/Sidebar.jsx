/* eslint-disable react-hooks/set-state-in-effect, react-refresh/only-export-components --
 * `set-state-in-effect`: abrir a secao do menu que corresponde a rota atual e
 * reagir a NAVEGACAO, e o estado e persistido em localStorage — nao da para
 * derivar no render sem perder a escolha manual de quem fechou uma secao. O
 * `useRef` que guarda o pathname existe exatamente por isso (v6.1.0, a secao
 * que reabria sozinha).
 *
 * `only-export-components`: o arquivo exporta o Sidebar E `rotaLiberada`, a
 * guarda de rota que o Layout usa. As duas leem as MESMAS `tenantSections`, de
 * proposito: enquanto o menu escondia um item por uma lista e a guarda de rota
 * decidia por outra, digitar `/invoices` abria a tela vazia com "Novo" e
 * "Exportar" para o vendedor (26/09/2026). Separar em dois arquivos so para
 * agradar o fast-refresh do modo desenvolvimento e o comeco dessa divergencia
 * de novo, sem efeito nenhum em producao.
 */
import { NavLink, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState, useCallback } from 'react'
import { useAuth } from '../contexts/AuthContext'

// Icones SVG inline para os titulos de categoria do menu lateral.
// Tracking arredondado, peso 2 - mesma linguagem visual dos KPIs.
const SectionIcon = ({ kind }) => {
  const props = {
    width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
  }
  switch (kind) {
    case 'crm':
      return <svg {...props}><circle cx="9" cy="8" r="3.5" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14 20c0-2.5 2-4.5 4.5-4.5S23 17.5 23 20" /></svg>
    case 'dispositivos':
      return <svg {...props}><rect x="6" y="3" width="12" height="18" rx="2" /><circle cx="12" cy="18" r="0.5" fill="currentColor" /></svg>
    case 'cadastros':
      return <svg {...props}><path d="M4 4h16v16H4z" /><path d="M4 9h16M9 4v16" /></svg>
    case 'rastreamento':
      return <svg {...props}><path d="M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>
    case 'operacional':
      return <svg {...props}><path d="M14.7 6.3a4 4 0 0 1 5 5l-9 9a3 3 0 0 1-4.5-4.5l9-9z" /><path d="M3 21l4-4" /></svg>
    case 'financeiro':
      return <svg {...props}><path d="M12 3v18" /><path d="M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7" /></svg>
    case 'comunicacao':
      return <svg {...props}><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z" /></svg>
    case 'equipe':
      return <svg {...props}><circle cx="12" cy="7" r="3.5" /><path d="M5 21c0-3.5 3-6 7-6s7 2.5 7 6" /></svg>
    case 'gestao':
      return <svg {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.16a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
    case 'gestao-plataforma':
      return <svg {...props}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 21V9" /></svg>
    default:
      return <svg {...props}><circle cx="12" cy="12" r="3" /></svg>
  }
}

/**
 * O icone de cada ITEM do menu.
 *
 * ─── O que havia aqui antes, e por quanto tempo ───────────────────────
 *
 * Os 71 itens do menu — ou seja, TODAS as telas do sistema — eram um
 * quadradinho com duas letras maiusculas: `MP`, `FC`, `RJ`, `IX`. A sigla
 * precisa ser decifrada (`FC` e Fluxo de Caixa? Fatura Cancelada?) e quem nao
 * conhece o sistema nao decifra; pior, com duas letras a fonte caia para 10px
 * e virava mancha.
 *
 * O menu era a maior superficie do painel e a unica que ninguem tinha olhado,
 * porque `npm run vistoria:ui` dava `63 de 63 (100%)` e `25 componentes,
 * nenhum com pendencia`. O detector so conhecia a grafia de ATRIBUTO JSX
 * (aspas duplas depois do sinal de igual); aqui a sigla morava numa
 * PROPRIEDADE DE OBJETO, com aspas simples depois de dois-pontos, e a lista
 * inteira do menu passava.
 *
 * Esta foi a QUINTA vez que o mesmo defeito foi apontado. Por isso o conserto
 * veio em tres, e nenhum dos tres sozinho resolveria:
 *
 *   1. estes icones;
 *   2. a regra nova em `frontend/scripts/vistoria-padrao-ui.mjs`, que le a
 *      grafia de objeto — sem ela, a sexta vez era so questao de alguem
 *      acrescentar um item;
 *   3. a chave deixou de ser SIGLA e virou NOME (`'mapa'`, `'fluxo-caixa'`).
 *
 * O terceiro e o que impede os outros dois de brigarem. Enquanto a chave fosse
 * `'MP'`, a guarda — que nao tem como saber se a sigla vira desenho ou vira
 * texto na tela — continuaria acusando este arquivo para sempre, e a saida
 * seria declarar uma excecao. Excecao num detector de defeito e a porta pela
 * qual o defeito volta: bastaria o proximo item nascer dentro dela. Com nome
 * descritivo o dado diz o que significa, a guarda fica honesta e nao sobra
 * excecao nenhuma.
 *
 * `iconColors` usa as MESMAS chaves, de proposito — e ela que da a cor
 * semantica do padrao aprovado em 30/09. Item novo precisa de entrada nos dois
 * mapas: sem icone cai no ponto discreto do `default`, sem cor cai no azul.
 *
 * Desenho: mesmo tracado do `SectionIcon` (24x24, stroke 2, pontas
 * arredondadas), renderizado a 15px dentro do quadrado de 24 — e `currentColor`
 * para o icone virar branco sozinho quando o item esta ativo.
 */
const ItemIcon = ({ code }) => {
  const p = {
    width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
  }
  switch (code) {
    // ── Raiz e plataforma ──
    case 'painel':  return <svg {...p}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>
    case 'conta': return <svg {...p}><circle cx="12" cy="9" r="3.5" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0" /></svg>
    case 'master':  return <svg {...p}><path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6l7-3z" /><path d="M9.5 12l1.8 1.8L15 10" /></svg>
    case 'empresas':  return <svg {...p}><path d="M4 21V6a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15" /><path d="M14 10h5a1 1 0 0 1 1 1v10" /><path d="M3 21h18M7.5 9h3M7.5 13h3M7.5 17h3M17 14v3" /></svg>
    case 'planos-plataforma':  return <svg {...p}><path d="M12 3l9 4.5-9 4.5-9-4.5L12 3z" /><path d="M3 12.5l9 4.5 9-4.5" /><path d="M3 17l9 4.5 9-4.5" /></svg>
    case 'modulos': return <svg {...p}><path d="M20 12.5l-7.6 7.6a2 2 0 0 1-2.8 0l-6.1-6.1a2 2 0 0 1-.5-2L4.2 5a2 2 0 0 1 1.6-1.5l6.6-1a2 2 0 0 1 1.7.6l5.9 5.9a2 2 0 0 1 0 2.8z" /><circle cx="8.5" cy="8.5" r="1.3" /></svg>
    case 'workers': return <svg {...p}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2" /><path d="M9.5 2h5" /></svg>
    case 'migracoes': return <svg {...p}><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></svg>
    case 'migrar-api': return <svg {...p}><path d="M8 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" /><path d="M13 8l4 4-4 4" /><path d="M17 12H8" /></svg>
    case 'api-portal': return <svg {...p}><path d="M9 7l-5 5 5 5" /><path d="M15 7l5 5-5 5" /></svg>
    case 'auditoria': return <svg {...p}><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h8" /><path d="M8 7h5M8 11h3" /><circle cx="16" cy="15" r="4" /><path d="M19 18l2.5 2.5" /></svg>
    case 'updates': return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.8" r="0.6" fill="currentColor" /></svg>

    // ── CRM ──
    case 'funil': return <svg {...p}><path d="M3.5 5h17l-6.5 7.5V20l-4-2.2v-5.3L3.5 5z" /></svg>
    case 'clientes':  return <svg {...p}><circle cx="9" cy="8" r="3.3" /><path d="M3 19c0-3.1 2.7-5.5 6-5.5s6 2.4 6 5.5" /><path d="M16 5.5a3 3 0 0 1 0 5.6M17.5 19c0-2-.7-3.7-1.9-4.8" /></svg>
    case 'tabela-precos': return <svg {...p}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h5M8 12h8M8 16h6" /></svg>
    case 'indicacoes': return <svg {...p}><circle cx="6" cy="12" r="2.5" /><circle cx="17.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /><path d="M8.3 10.9l7 -3.3M8.3 13.1l7 3.3" /></svg>
    case 'comissoes': return <svg {...p}><circle cx="7.5" cy="7.5" r="2.5" /><circle cx="16.5" cy="16.5" r="2.5" /><path d="M19 5L5 19" /></svg>

    // ── Dispositivos ──
    case 'veiculos':  return <svg {...p}><path d="M4 16v2.5a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5V17h10v1.5a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5V16" /><path d="M3.5 16l1-5.2A2 2 0 0 1 6.5 9h11a2 2 0 0 1 2 1.8l1 5.2z" /><path d="M6.5 13h2M15.5 13h2" /></svg>
    /*
     * Os tres abaixo foram REDESENHADOS depois de olhar o menu ampliado no
     * Vite — no tamanho real nenhum deles dizia o que era:
     *
     *   rastreadores  caixa ALTA e estreita com um traco no meio: lia-se
     *                 LIXEIRA. Num item chamado "Rastreadores", ao lado de
     *                 "Veiculos", isso nao e so feio — e uma instrucao errada.
     *                 Agora a caixa e DEITADA, com antena e LED.
     *   chips         o contorno do cartao SIM sozinho virava "documento".
     *                 Ganhou a grade de contatos, que e o que faz um chip
     *                 parecer um chip.
     *   montagem      o elo em diagonal, sem vao no meio, lia-se comprimido.
     *                 Agora e o elo de corrente classico, com as duas metades
     *                 separadas.
     *
     * Icone so se julga no tamanho em que ele vai aparecer. A 15px o traco
     * some, o vao fecha e o desenho vira mancha — e a mancha sempre se parece
     * com outra coisa.
     */
    case 'rastreadores': return <svg {...p}><rect x="3.5" y="10" width="17" height="10.5" rx="2" /><path d="M12 10V6" /><circle cx="12" cy="4.3" r="1.6" /><circle cx="7.5" cy="15.2" r="1.1" fill="currentColor" /><path d="M14 15.2h4" /></svg>
    case 'chips': return <svg {...p}><path d="M5.5 5.5a2 2 0 0 1 2-2h5.7L18.5 8.8v9.7a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2z" /><rect x="8.8" y="10.5" width="6.4" height="6" rx="1" /><path d="M8.8 13.5h6.4M12 10.5v6" /></svg>
    case 'montagem': return <svg {...p}><path d="M10.6 13.4a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 1 0-5.1-5.1l-1.4 1.4" /><path d="M13.4 10.6a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 1 0 5.1 5.1l1.4-1.4" /></svg>
    case 'modelos': return <svg {...p}><path d="M12 2.8l8 4.3v9.8l-8 4.3-8-4.3V7.1l8-4.3z" /><path d="M4 7.1l8 4.3 8-4.3M12 11.4V21" /></svg>
    case 'fornecedores': return <svg {...p}><path d="M3 6.5h10v9H3z" /><path d="M13 9.5h3.8l3.2 3.2v2.8H13z" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></svg>
    case 'apn': return <svg {...p}><path d="M12 21v-8" /><circle cx="12" cy="10" r="2" /><path d="M8.5 13.5a5 5 0 0 1 0-7M15.5 6.5a5 5 0 0 1 0 7" /><path d="M5.8 16.2a8.8 8.8 0 0 1 0-12.4M18.2 3.8a8.8 8.8 0 0 1 0 12.4" /></svg>
    case 'operadoras': return <svg {...p}><path d="M4 20v-4M9.3 20v-8M14.7 20v-12M20 20V4" /></svg>
    case 'pacotes': return <svg {...p}><ellipse cx="12" cy="6.5" rx="7.5" ry="3.2" /><path d="M4.5 6.5v11c0 1.8 3.4 3.2 7.5 3.2s7.5-1.4 7.5-3.2v-11" /><path d="M4.5 12c0 1.8 3.4 3.2 7.5 3.2s7.5-1.4 7.5-3.2" /></svg>
    case 'tecnologias': return <svg {...p}><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" /></svg>

    // ── Rastreamento ──
    case 'mapa': return <svg {...p}><path d="M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>
    case 'sincronizacao': return <svg {...p}><path d="M20 11a8 8 0 0 0-13.7-5.3L3 9" /><path d="M3 4v5h5" /><path d="M4 13a8 8 0 0 0 13.7 5.3L21 15" /><path d="M21 20v-5h-5" /></svg>

    // ── Operacional ──
    case 'agenda': return <svg {...p}><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
    case 'ordens': return <svg {...p}><path d="M9 4H6.5A1.5 1.5 0 0 0 5 5.5v14A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-14A1.5 1.5 0 0 0 17.5 4H15" /><rect x="9" y="2.5" width="6" height="3.2" rx="1" /><path d="M8.8 13l2 2 4.4-4.4" /></svg>
    /*
     * O toldo era feito de quatro ondas (`a 2.4 2.4 0 0 0 ...`). A 15px as
     * ondas se fundem numa barra e a loja vira uma caixa qualquer — visto no
     * menu ampliado. Trapezio e reta: sobrevive ao tamanho.
     */
    case 'pontos': return <svg {...p}><path d="M3.5 9.5L5.5 4.5h13l2 5z" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5h4v5" /></svg>

    // ── Financeiro ──
    case 'faturas': return <svg {...p}><path d="M5 3h10l4 4v14H5z" /><path d="M15 3v4h4" /><path d="M8.5 12h7M8.5 16h5" /></svg>
    case 'cobrancas': return <svg {...p}><rect x="2.5" y="5.5" width="19" height="13" rx="2" /><path d="M2.5 10h19" /><path d="M6.5 14.5h3" /></svg>
    case 'nota-fiscal': return <svg {...p}><path d="M5 21V4.5a.5.5 0 0 1 .8-.4L8 5.6l2.2-1.5a.5.5 0 0 1 .6 0L13 5.6l2.2-1.5a.5.5 0 0 1 .8.4V21l-2.2-1.5a.5.5 0 0 0-.6 0L11 21l-2.2-1.5a.5.5 0 0 0-.6 0z" /><path d="M8.5 9.5h7M8.5 13.5h4" /></svg>
    /*
     * A regua era literalmente uma REGUA (retangulo com tracinhos). A 15px os
     * quatro tracos dentro de uma caixa de 8 de altura viraram um borrao solido
     * — olhado no Vite, lado a lado com os vizinhos. Trocado por uma sequencia
     * de etapas, que e o que uma regua de cobranca E: avisos em dias
     * diferentes, um depois do outro.
     */
    case 'regua': return <svg {...p}><circle cx="5.5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="18.5" cy="12" r="2" /><path d="M7.5 12h2.5M14 12h2.5" /></svg>
    case 'reajuste': return <svg {...p}><path d="M3 17l5.5-5.5 3.5 3.5L21 6" /><path d="M15.5 6H21v5.5" /></svg>
    case 'despesas': return <svg {...p}><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a1 1 0 0 1 1 1v2" /><path d="M3 7.5V18a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H5.5A2.5 2.5 0 0 1 3 5.5" /><circle cx="16.5" cy="14" r="1.2" fill="currentColor" /></svg>
    case 'fluxo-caixa': return <svg {...p}><path d="M7 20V9M7 9L3.5 12.5M7 9l3.5 3.5" /><path d="M17 4v11M17 15l3.5-3.5M17 15l-3.5-3.5" /></svg>

    // ── Comunicacao ──
    case 'whatsapp': return <svg {...p}><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z" /></svg>
    case 'disparo': return <svg {...p}><path d="M3 10v4a1 1 0 0 0 1 1h3l6 4.5V5.5L7 10H4a1 1 0 0 0-1 1z" /><path d="M17 9.5a4 4 0 0 1 0 5M19.8 7a7.5 7.5 0 0 1 0 10" /></svg>
    case 'sms': return <svg {...p}><path d="M20.5 15a2 2 0 0 1-2 2H8l-4.5 3.5V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" /><circle cx="8.5" cy="10.5" r="0.9" fill="currentColor" /><circle cx="12" cy="10.5" r="0.9" fill="currentColor" /><circle cx="15.5" cy="10.5" r="0.9" fill="currentColor" /></svg>
    case 'suporte': return <svg {...p}><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><path d="M4 13.5h2a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H5.5A1.5 1.5 0 0 1 4 17z" /><path d="M20 13.5h-2a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h.5a1.5 1.5 0 0 0 1.5-1.5z" /><path d="M20 18v.5a2.5 2.5 0 0 1-2.5 2.5H13" /></svg>
    case 'notificacoes': return <svg {...p}><path d="M18 9a6 6 0 1 0-12 0c0 5-2 6.5-2 6.5h16S18 14 18 9z" /><path d="M10.3 19a2 2 0 0 0 3.4 0" /></svg>
    case 'nps': return <svg {...p}><path d="M12 3.5l2.7 5.5 6 .9-4.35 4.25 1.03 6-5.38-2.83L6.6 20.15l1.03-6L3.3 9.9l6-.9z" /></svg>

    // ── Equipe ──
    case 'vendedores': return <svg {...p}><circle cx="10" cy="8" r="3.3" /><path d="M3.5 20c0-3.3 2.9-5.8 6.5-5.8 1.2 0 2.3.3 3.2.8" /><path d="M18 13.5l1.1 2.2 2.4.35-1.75 1.7.4 2.4-2.15-1.13L15.85 20l.4-2.4-1.75-1.7 2.4-.35z" /></svg>
    case 'instaladores': return <svg {...p}><path d="M4 16a8 8 0 0 1 16 0z" /><path d="M2.5 16h19" /><path d="M9 8.6V6.5a3 3 0 0 1 6 0v2.1" /></svg>
    /*
     * Era um aperto de maos — quatro tracos que se cruzam. A 15px eles se
     * fundem e o resultado, visto no menu ampliado, era uma mancha arredondada
     * que lembrava um coracao. Aperto de maos so funciona grande.
     *
     * Virou PRESENTE, que e o que distingue o parceiro de todo o resto da
     * secao Equipe: ele nao e funcionario, ele indica e RECEBE recompensa. Caixa
     * com fita e laco sobrevive ao tamanho porque e feita de retas.
     */
    case 'parceiros': return <svg {...p}><rect x="3.5" y="9.5" width="17" height="10.5" rx="1.5" /><path d="M2.5 9.5h19M12 9.5V20" /><path d="M12 9.5S9.6 9.6 8.6 8.4a2 2 0 0 1 3-2.6c1.3 1.1.4 3.7.4 3.7zM12 9.5s2.4.1 3.4-1.1a2 2 0 0 0-3-2.6c-1.3 1.1-.4 3.7-.4 3.7z" /></svg>
    case 'usuarios': return <svg {...p}><circle cx="12" cy="8" r="3.2" /><path d="M6 20c0-3.1 2.7-5.5 6-5.5s6 2.4 6 5.5" /><path d="M5.5 11a2.6 2.6 0 0 1 0-5M2 18.5c0-1.8.9-3.3 2.4-4.2M18.5 6a2.6 2.6 0 0 1 0 5M22 18.5c0-1.8-.9-3.3-2.4-4.2" /></svg>

    // ── Fechamentos ──
    case 'fech-vendedores': return <svg {...p}><rect x="2.5" y="7" width="19" height="13" rx="2" /><path d="M8.5 7V5.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5V7" /><path d="M2.5 12h19" /></svg>
    case 'fech-tecnicos': return <svg {...p}><path d="M14.5 3.5a5 5 0 0 0-6 6.4L3.6 14.8a2 2 0 0 0 2.8 2.8l4.9-4.9a5 5 0 0 0 6.4-6.4l-2.8 2.8-2.5-.7-.7-2.5z" /><path d="M14 14l5.5 5.5" /></svg>
    case 'fech-indicadores': return <svg {...p}><circle cx="12" cy="9" r="5" /><path d="M9.3 13.3L8 21l4-2.2L16 21l-1.3-7.7" /></svg>
    case 'fech-pontos': return <svg {...p}><path d="M3.5 9.5L5.5 4.5h13l2 5z" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5h4v5" /></svg>

    // ── Gestao e metricas ──
    case 'estrategico': return <svg {...p}><path d="M3 21h18" /><rect x="4.5" y="12" width="4" height="7" rx="1" /><rect x="10" y="7" width="4" height="12" rx="1" /><rect x="15.5" y="3.5" width="4" height="15.5" rx="1" /></svg>
    case 'contratos': return <svg {...p}><path d="M5 3h9l5 5v8" /><path d="M14 3v5h5" /><path d="M8.5 10h4" /><path d="M7 20.5c1.8-3.5 3.2-3.5 4.4-1.4 1 1.8 2.4 1.7 3.4-.3l.9-1.8" /><path d="M15.7 17l3.3 3.5" /></svg>
    case 'relatorios': return <svg {...p}><path d="M5 3h9l5 5v13H5z" /><path d="M14 3v5h5" /><path d="M8.5 17v-3M12 17v-6M15.5 17v-4" /></svg>
    case 'automacoes': return <svg {...p}><path d="M13.5 2.5L4.5 13.5h6l-.5 8 9-11h-6z" /></svg>
    case 'configuracoes': return <svg {...p}><path d="M4 7h7M15 7h5M4 17h3M11 17h9" /><circle cx="13" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></svg>
    case 'integracoes': return <svg {...p}><path d="M10 3.5h2.2a1.3 1.3 0 0 1 1.3 1.3v1.1a1.6 1.6 0 1 0 3.2 0V4.8A1.3 1.3 0 0 1 18 3.5h1.2a1.3 1.3 0 0 1 1.3 1.3V9a1.3 1.3 0 0 1-1.3 1.3H18a1.6 1.6 0 1 0 0 3.2h1.2a1.3 1.3 0 0 1 1.3 1.3v4.2a1.3 1.3 0 0 1-1.3 1.3H15a1.3 1.3 0 0 1-1.3-1.3V18a1.6 1.6 0 1 0-3.2 0v1.2A1.3 1.3 0 0 1 9.2 20.5H5a1.3 1.3 0 0 1-1.3-1.3V5a1.3 1.3 0 0 1 1.3-1.3z" /></svg>

    /*
     * Sem icone proprio: um ponto, e NAO a sigla de volta.
     *
     * Item novo que chegue aqui aparece discreto e legivel; a sigla
     * reapareceria como um "FC" ilegivel, que e o defeito que este componente
     * existe para encerrar. A guarda do `vistoria:ui` acusa a sigla no dado do
     * menu antes de a tela chegar ao ar, entao o caso e raro de proposito.
     */
    default:   return <svg {...p}><circle cx="12" cy="12" r="3.2" /></svg>
  }
}

// Mapa: titulo da categoria -> kind do icone + cor
const SECTION_META = {
  'CRM':                { kind: 'crm', color: 'var(--color-green)' },
  'Dispositivos':       { kind: 'dispositivos', color: 'var(--color-purple)' },
  'Cadastros':          { kind: 'cadastros', color: 'var(--color-indigo)' },
  'Rastreamento':       { kind: 'rastreamento', color: 'var(--color-blue)' },
  'Operacional':        { kind: 'operacional', color: 'var(--color-orange)' },
  'Financeiro':         { kind: 'financeiro', color: 'var(--color-red)' },
  'Comunicação':        { kind: 'comunicacao', color: 'var(--color-teal)' },
  'Equipe':             { kind: 'equipe', color: 'var(--color-pink)' },
  'Fechamentos':        { kind: 'financeiro', color: 'var(--color-pink)' },
  'Gestão':             { kind: 'gestao', color: 'var(--color-cyan, #32ADE6)' },
  'Métricas':           { kind: 'gestao', color: 'var(--color-cyan, #32ADE6)' },
  'Gestao Plataforma':  { kind: 'gestao-plataforma', color: 'var(--color-teal)' },
  'Painel Master':      { kind: 'gestao-plataforma', color: 'var(--color-indigo)' },
}

const adminSections = [
  {
    title: null,
    items: [
      { path: '/admin', icon: 'master', label: 'Painel Master' },
      // Sem titulo de categoria, junto do Dashboard: e a conta de quem esta
      // olhando, e nao um modulo do sistema. Aparece nos DOIS menus porque o
      // segundo fator e de todo perfil — a API nem aceita id de usuario nessas
      // rotas, e cada um so mexe na propria conta.
      { path: '/minha-conta', icon: 'conta', label: 'Minha Conta' },
    ]
  },
  {
    title: 'Gestão',
    items: [
      { path: '/admin/tenants', icon: 'empresas', label: 'Empresas' },
      { path: '/admin/platform-plans', icon: 'planos-plataforma', label: 'Planos' },
      // "Tabela de Precos" escondia o que a tela faz: e ali que os MODULOS
      // (NF-e, Cobranca, Captura de Notas, Consulta de Placa, WhatsApp, SMS)
      // sao criados e precificados. O menu mostrava "Planos" e mais nada, e o
      // dono procurou os modulos duas vezes sem achar — a capacidade existia,
      // o nome e que nao dizia.
      { path: '/admin/precos', icon: 'modulos', label: 'Módulos e Preços' },
      // O vigia diz se algo esta quebrado AGORA; esta tela diz se algo esta
      // piorando. Fica no master porque `job_runs` nao tem tenant_id: o
      // agendador e um so para a instalacao inteira.
      { path: '/admin/observabilidade', icon: 'workers', label: 'Duração dos Workers' },
      // "NF-e (sistema antigo)" SAIU daqui em 14/09/2026, junto com a tela e
      // as rotas: o `nfse-service` passou a ler `tenant_assinaturas`, e com isso
      // aquela tela virou 521 linhas escrevendo em duas tabelas que ninguem le
      // mais. Quem contratasse um pacote por la nao o veria em "Plano e
      // modulos" de empresa nenhuma — codigo morto que parece vivo e pior que
      // codigo faltando (v6.8.6). Hoje o caminho e um so: Modulos e Precos
      // define, e a aba "Plano e modulos" da empresa contrata.
      { path: '/admin/bulk-import', icon: 'migracoes', label: 'Migrações / Sincronismo' },
      { path: '/admin/migration-api', icon: 'migrar-api', label: 'Migrar API' },
      { path: '/admin/api-docs', icon: 'api-portal', label: 'API Portal Cliente' },
      // O master ve a trilha de TODAS as empresas, mais as linhas sem empresa
      // (webhook, assinatura por link, login negado) — que nao aparecem para
      // ninguem mais. Ver modules/auditoria/auditoria.routes.ts.
      { path: '/auditoria', icon: 'auditoria', label: 'Auditoria' },
      // Privacidade SAIU do menu em 26/09/2026, a pedido do dono. A API de LGPD
      // (`/privacidade/*`) continua de pe — ver SEM_TELA_AINDA em
      // rotas-com-tela.test.ts.
      { path: '/info-updates', icon: 'updates', label: 'Info / Updates' },
    ]
  },
]

/**
 * O menu do TECNICO (22/09/2026): so o que ele abre em campo, sem categoria.
 *
 * Antes ele recebia o menu inteiro da empresa — Clientes, Financeiro,
 * Dispositivos — e quase tudo respondia "Perfil sem permissao". Pior: a
 * recusa aparecia como "Nenhum registro", e o tecnico concluia que a empresa
 * nao tinha cliente nenhum. Ordens de Servico vem primeiro porque e a tela
 * inicial dele (ver `SmartDashboard` em App.jsx).
 */
const instaladorSections = [
  {
    title: null,
    items: [
      { path: '/service-orders', icon: 'ordens', label: 'Minhas Ordens' },
      { path: '/agenda', icon: 'agenda', label: 'Agenda' },
      { path: '/notifications', icon: 'notificacoes', label: 'Notificações' },
      { path: '/minha-conta', icon: 'conta', label: 'Minha Conta' },
    ]
  },
]

/**
 * O menu do VENDEDOR (22/09/2026): o que ele usa na rua, pelo celular.
 *
 * Mesmo defeito do tecnico: recebia o menu inteiro da empresa, e Veiculos,
 * Rastreadores, Faturas, Planos... respondiam "Perfil sem permissao" — ou
 * "Nenhum registro", que ele lia como empresa vazia. Funil vem primeiro
 * porque e a tela inicial dele (ver `SmartDashboard` em App.jsx), e a Tabela
 * de Precos e a lista de planos SO PARA LER: preco quem decide e o admin.
 */
const vendedorSections = [
  {
    title: null,
    items: [
      { path: '/leads', icon: 'funil', label: 'Funil de Vendas' },
      { path: '/clients', icon: 'clientes', label: 'Clientes' },
      { path: '/plans', icon: 'tabela-precos', label: 'Tabela de Preços' },
      { path: '/referrals', icon: 'indicacoes', label: 'Indicações' },
      { path: '/comissoes', icon: 'comissoes', label: 'Minhas Comissões' },
      { path: '/notifications', icon: 'notificacoes', label: 'Notificações' },
      { path: '/minha-conta', icon: 'conta', label: 'Minha Conta' },
    ]
  },
]

const tenantSections = [
  {
    title: null,
    items: [
      { path: '/', tela: 'dashboard', icon: 'painel', label: 'Dashboard' },
      // Sem titulo de categoria, junto do Dashboard: e a conta de quem esta
      // olhando, e nao um modulo do sistema. Aparece nos DOIS menus porque o
      // segundo fator e de todo perfil — a API nem aceita id de usuario nessas
      // rotas, e cada um so mexe na propria conta.
      { path: '/minha-conta', icon: 'conta', label: 'Minha Conta' },
    ]
  },
  {
    title: 'CRM',
    items: [
      { path: '/leads', tela: 'funil', icon: 'funil', label: 'Funil de Vendas' },
      { path: '/referrals', tela: 'indicacoes', icon: 'indicacoes', label: 'Indicações' },
      { path: '/clients', tela: 'clientes', icon: 'clientes', label: 'Clientes' },
    ]
  },
  {
    title: 'Dispositivos',
    items: [
      { path: '/vehicles', tela: 'veiculos', icon: 'veiculos', label: 'Veículos' },
      { path: '/devices', tela: 'rastreadores', icon: 'rastreadores', label: 'Rastreadores' },
      { path: '/chips', tela: 'chips', icon: 'chips', label: 'Chips' },
      { path: '/vehicle-assembly', tela: 'montagem', icon: 'montagem', label: 'Montar Veículo' },
    ]
  },
  {
    title: 'Cadastros',
    items: [
      { path: '/device-models', tela: 'modelos', icon: 'modelos', label: 'Modelos' },
      { path: '/fornecedores', tela: 'fornecedores', icon: 'fornecedores', label: 'Fornecedores' },
      { path: '/apns', tela: 'apns', icon: 'apn', label: 'APN' },
      { path: '/operadoras', tela: 'operadoras', icon: 'operadoras', label: 'Operadoras' },
      { path: '/pacotes-mb', tela: 'pacotes_mb', icon: 'pacotes', label: 'Pacotes MB' },
      { path: '/tecnologias', tela: 'tecnologias', icon: 'tecnologias', label: 'Tecnologias' },
    ]
  },
  {
    title: 'Rastreamento',
    items: [
      { path: '/tracking', tela: 'mapa', icon: 'mapa', label: 'Mapa / Posições' },
      { path: '/sync', icon: 'sincronizacao', label: 'Sincronização' },
    ]
  },
  {
    title: 'Operacional',
    items: [
      { path: '/agenda', tela: 'agenda', icon: 'agenda', label: 'Agenda Técnicos' },
      { path: '/service-orders', tela: 'ordens', icon: 'ordens', label: 'Ordens de Serviço' },
      { path: '/installation-points', tela: 'pontos', icon: 'pontos', label: 'Pontos Instalação' },
    ]
  },
  {
    title: 'Financeiro',
    items: [
      { path: '/invoices', tela: 'faturas', icon: 'faturas', label: 'Faturas' },
      { path: '/cobrancas', tela: 'cobrancas', icon: 'cobrancas', label: 'Cobranças' },
      // "Cobrança Asaas" (`/billing/asaas`) SAIU do menu em 25/09/2026, a
      // pedido do dono. Ela era a tela do tempo em que o Asaas era o único
      // gateway: um menu com o nome de UM fornecedor, ao lado de "Cobranças",
      // que é a tela genérica — esta pergunta ao backend o que o gateway da
      // empresa sabe fazer (`/cobrancas/gateway`) e serve às cinco
      // integrações. Duas portas para a mesma coisa, e a que tinha nome
      // próprio dava a entender que as outras não tinham tela.
      //
      // A ROTA E A PÁGINA CONTINUAM DE PÉ (`App.jsx`, `pages/Asaas.jsx`): ali
      // ainda moram o saldo da conta Asaas e a reconciliação em lote
      // (`POST /billing/asaas/sync`), que a tela genérica não tem. Tirar o
      // link sem ter para onde mandar quem precisa disso seria esconder a
      // capacidade, não removê-la. Quando houver equivalente genérico, some a
      // rota, a página e o módulo juntos.
      // So para quem CONTRATOU a NFS-e (26/09/2026): e servico opcional, por
      // CNPJ. Ver `modulo` em `soOContratado` e core/modulos-contratados.ts.
      { path: '/fiscal', tela: 'nota_fiscal', modulo: 'nfe', icon: 'nota-fiscal', label: 'Nota Fiscal' },
      { path: '/dunning', tela: 'regua', icon: 'regua', label: 'Régua de Cobrança' },
      { path: '/reajustes', tela: 'reajuste', icon: 'reajuste', label: 'Reajuste Anual' },
      { path: '/expenses', tela: 'despesas', icon: 'despesas', label: 'Despesas' },
      { path: '/cashflow', tela: 'fluxo_de_caixa', icon: 'fluxo-caixa', label: 'Fluxo de Caixa' },
    ]
  },
  {
    title: 'Comunicação',
    items: [
      { path: '/whatsapp', icon: 'whatsapp', label: 'WhatsApp' },
      { path: '/whatsapp/massa', icon: 'disparo', label: 'Disparo em Massa' },
      { path: '/sms', tela: 'sms', icon: 'sms', label: 'SMS' },
      { path: '/support-tickets', tela: 'suporte', icon: 'suporte', label: 'Suporte' },
      { path: '/notifications', tela: 'notificacoes', icon: 'notificacoes', label: 'Notificações' },
      { path: '/nps', tela: 'nps', icon: 'nps', label: 'NPS' },
    ]
  },
  {
    title: 'Equipe',
    items: [
      { path: '/sellers', tela: 'vendedores', icon: 'vendedores', label: 'Vendedores' },
      { path: '/comissoes', tela: 'comissoes', icon: 'comissoes', label: 'Comissões' },
      { path: '/installers', tela: 'instaladores', icon: 'instaladores', label: 'Instaladores' },
      { path: '/indicadores', tela: 'indicadores', icon: 'parceiros', label: 'Indicadores (parceiros)' },
      { path: '/users', icon: 'usuarios', label: 'Usuários' },
    ]
  },
  {
    title: 'Fechamentos',
    items: [
      { path: '/fechamentos/vendedores', tela: 'fechamentos', icon: 'fech-vendedores', label: 'Vendedores' },
      { path: '/fechamentos/tecnicos', tela: 'fechamentos',   icon: 'fech-tecnicos', label: 'Técnicos' },
      { path: '/fechamentos/indicadores', tela: 'fechamentos', icon: 'fech-indicadores', label: 'Indicadores' },
      { path: '/fechamentos/pontos', tela: 'fechamentos',     icon: 'fech-pontos', label: 'Pontos' },
    ]
  },
  {
    // "Metricas", e nao "Gestao" (26/09/2026, pedido do dono). So no menu
    // das EMPRESAS: o Painel Master continua com a sua "Gestao".
    title: 'Métricas',
    items: [
      { path: '/strategic', tela: 'estrategico', icon: 'estrategico', label: 'Indicadores' },
      { path: '/plans', tela: 'planos', icon: 'tabela-precos', label: 'Planos' },
      { path: '/contracts', icon: 'contratos', label: 'Contratos' },
      { path: '/reports', tela: 'relatorios', icon: 'relatorios', label: 'Relatórios' },
      { path: '/automations', icon: 'automacoes', label: 'Automações' },
      { path: '/auditoria', icon: 'auditoria', label: 'Auditoria' },
      // Privacidade SAIU do menu em 26/09/2026, a pedido do dono. A API de LGPD
      // (`/privacidade/*`) continua de pe — ver SEM_TELA_AINDA em
      // rotas-com-tela.test.ts.
      { path: '/settings', icon: 'configuracoes', label: 'Configurações' },
      { path: '/info-updates', icon: 'updates', label: 'Info / Updates' },
      { path: '/integrations', icon: 'integracoes', label: 'Integrações' },
      // 'API Portal Cliente' saiu do menu da empresa em 21/08/2026. A pagina
      // documenta a API que aplicativos de rastreamento usam para ler dados
      // financeiros — quem integra por ela e a PLATAFORMA, nao a empresa
      // cliente. Continua em /admin/api-docs para o super_admin.
    ]
  },
]

const iconColors = {
  'painel':  'var(--color-blue)',
  'master':  'var(--color-indigo)',
  'empresas':  'var(--color-teal)',
  'planos-plataforma':  'var(--color-teal)',
  'clientes':  'var(--color-green)',
  'veiculos':  'var(--color-orange)',
  'contratos': 'var(--color-cyan, #32ADE6)',
  'rastreadores': 'var(--color-purple)',
  'chips': 'var(--color-pink)',
  'modelos': 'var(--color-indigo)',
  'montagem': 'var(--color-green)',
  'tabela-precos': 'var(--color-teal)',
  'mapa': 'var(--color-blue)',
  'gateway': 'var(--color-orange)',
  'sincronizacao': 'var(--color-cyan, #32ADE6)',
  'ordens': 'var(--color-indigo)',
  'pontos': 'var(--color-teal)',
  'faturas': 'var(--color-red)',
  'despesas': 'var(--color-orange)',
  'fluxo-caixa': 'var(--color-green)',
  'whatsapp': 'var(--color-green)',
  'suporte': 'var(--color-purple)',
  'notificacoes': 'var(--color-red)',
  'vendedores': 'var(--color-pink)',
  'instaladores': 'var(--color-orange)',
  'usuarios': 'var(--color-blue)',
  'relatorios': 'var(--color-indigo)',
  'automacoes': 'var(--color-purple)',
  'configuracoes': 'var(--color-teal)',
  'integracoes': 'var(--color-blue)',
  'migrar-api': 'var(--color-orange)',
  'migracoes': 'var(--color-indigo)',
  'api-portal': 'var(--color-cyan, #32ADE6)',
  'fornecedores': 'var(--color-orange)',
  'apn': 'var(--color-cyan, #32ADE6)',
  'operadoras': 'var(--color-pink)',
  'pacotes': 'var(--color-green)',
  'tecnologias': 'var(--color-red)',
  'fech-vendedores': 'var(--color-pink)',
  'fech-tecnicos': 'var(--color-orange)',
  'estrategico': 'var(--color-indigo)',
  'funil': 'var(--color-indigo)',
  'regua': 'var(--color-red)',
  'agenda': 'var(--color-orange)',
  'nps': 'var(--color-purple)',
  'indicacoes': 'var(--color-green)',
  'updates': 'var(--color-cyan, #32ADE6)',
  'auditoria': 'var(--color-red)',
  'previsao': 'var(--color-purple)',
}

/**
 * UMA categoria aberta por vez (25/09/2026).
 *
 * Antes o estado era um mapa `{ CRM: true, Financeiro: true, Equipe: true }`:
 * cada clique abria mais uma e nenhuma se fechava sozinha. Com tres abertas o
 * menu passava de 30 linhas, o titulo da categoria saia da tela por cima e o
 * filho de uma secao encostava no pai da seguinte — que e exatamente a queixa
 * de "nao da para saber o que e menu e o que e submenu". Guardar o TITULO da
 * aberta, e nao um mapa, torna a regra impossivel de violar: nao existe
 * estado em que duas estejam abertas.
 *
 * Continua valendo o resto: nasce tudo recolhido, a navegacao abre a
 * categoria da rota, e o clique no titulo abre/fecha a mao.
 */
const STORAGE_KEY = 'rastor.sidebar.expanded'

function carregarAberta() {
  try {
    const bruto = localStorage.getItem(STORAGE_KEY)
    if (!bruto) return null
    const valor = JSON.parse(bruto)
    if (typeof valor === 'string') return valor
    // Formato antigo, ainda no navegador de quem ja usava o painel: um mapa
    // com varias abertas. Fica a primeira — abrir tres de uma vez na primeira
    // carga seria justamente o defeito que esta mudanca remove.
    if (valor && typeof valor === 'object') return Object.keys(valor).find((t) => valor[t]) ?? null
    return null
  } catch {
    return null
  }
}

function salvarAberta(titulo) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(titulo))
  } catch {
    // localStorage indisponivel: estado nao persiste, nao quebra
  }
}

/**
 * A categoria dona da rota atual.
 *
 * Usada em DOIS lugares — para abrir a secao ao navegar e para marcar com um
 * ponto o titulo da secao que contem a tela aberta quando ela esta recolhida.
 * O ponto existe por causa do acordeao exclusivo: abrir outra categoria agora
 * ESCONDE o item ativo, e sem nenhuma marca a pessoa perde a referencia de
 * onde esta.
 */
/**
 * O MENU DE QUEM NAO E ADMIN — montado pelas permissoes efetivas.
 *
 * Ate 26/09/2026 so o instalador e o vendedor tinham menu proprio, escrito a
 * mao; financeiro, supervisor e suporte viam o sistema inteiro e levavam 403
 * ao clicar. Agora o menu mostra a tela quando a conta pode VER — o mesmo
 * calculo que a API usa para recusar (`/auth/me` -> `permissoes.efetivas`).
 *
 * Item sem `tela` e administrativo (Usuarios, Configuracoes, Integracoes...):
 * so o admin ve, e nenhuma caixinha libera. Minha Conta e de todo mundo.
 *
 * Com poucos itens, o menu vira uma lista so, sem categorias — como o do
 * tecnico sempre foi: quatro itens espalhados em quatro categorias fazem a
 * pessoa abrir gavetas para achar a propria tela.
 */
const ROTULO_POR_PERFIL = {
  instalador: { '/service-orders': 'Minhas Ordens', '/agenda': 'Minha Agenda' },
  vendedor: { '/plans': 'Tabela de Preços', '/comissoes': 'Minhas Comissões' },
}

function menuPelasPermissoes(sections, efetivas, perfil, isManual) {
  const rotulos = ROTULO_POR_PERFIL[perfil] ?? {}
  const filtradas = sections.map((s) => ({
    ...s,
    items: s.items
      .filter((item) => item.path === '/minha-conta' || (item.tela && (efetivas[item.tela] ?? 'nenhum') !== 'nenhum'))
      .filter((item) => !item.apiOnly || !isManual)
      .map((item) => (rotulos[item.path] ? { ...item, label: rotulos[item.path] } : item)),
  })).filter((s) => s.items.length > 0)

  const total = filtradas.reduce((n, s) => n + s.items.length, 0)
  if (total > 8) return filtradas
  return [{ title: null, items: filtradas.flatMap((s) => s.items) }]
}

/**
 * A tela aberta pelo ENDERECO respeita o mesmo recorte do menu.
 *
 * Esconder o item do menu nao impedia ninguem de digitar `/invoices`: a
 * pagina abria vazia (a API recusa com 403 e nao entrega dado nenhum), mas
 * com "Novo" e "Exportar" na tela — visto em 26/09/2026 entrando como
 * vendedor. Nao vazava, mas ensinava que a tela era dele e so "estava vazia".
 *
 * Mesma regra de `menuPelasPermissoes`, sobre as mesmas `tenantSections`, para
 * o menu e a guarda de rota nunca discordarem. `/` fica de fora: e o painel
 * inicial, que ja redireciona cada perfil para a tela dele.
 */
export function rotaLiberada(user, pathname) {
  if (!user || user.perfil === 'admin' || user.perfil === 'super_admin') return true
  const efetivas = user.permissoes?.efetivas
  if (!efetivas) return true
  if (pathname === '/' || pathname === '/minha-conta') return true
  let melhor = null
  for (const s of tenantSections) {
    for (const item of s.items) {
      if (item.path === '/') continue
      const casa = pathname === item.path || pathname.startsWith(item.path + '/')
      if (casa && (!melhor || item.path.length > melhor.path.length)) melhor = item
    }
  }
  if (!melhor) return true
  if (!melhor.tela) return false
  return (efetivas[melhor.tela] ?? 'nenhum') !== 'nenhum'
}

/**
 * Tira do menu o item de modulo PAGO que a empresa nao contratou (Nota Fiscal).
 *
 * Vale para todo perfil, admin inclusive: nao contratar e decisao da empresa,
 * e o admin e quem mais estranharia um menu com o que ela nao paga. Enquanto
 * o `/auth/me` nao respondeu (`contratados` ausente), o item fica: esconder e
 * mostrar de novo na mesma carga pisca o menu.
 */
function soOContratado(sections, contratados) {
  if (!Array.isArray(contratados)) return sections
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.modulo || contratados.includes(i.modulo)) }))
    .filter((s) => s.items.length > 0)
}

function secaoDaRota(sections, pathname) {
  return sections.find((s) =>
    s.title && s.items.some((item) =>
      item.path === '/'
        ? pathname === '/'
        : pathname === item.path || pathname.startsWith(item.path + '/')
    )
  )
}

// `onToggleCompact` NAO entra aqui: quem tem o botao de recolher e a Topbar,
// e a Sidebar recebia a funcao sem nunca chama-la. Prop passada e ignorada e a
// mesma classe de campo que nao faz nada — parece ligado e nao esta.
export default function Sidebar({ open, onClose, compact = false }) {
  const { user } = useAuth()
  const location = useLocation()

  const isSuperAdmin = user?.perfil === 'super_admin'
  const isInstalador = user?.perfil === 'instalador'
  const isVendedor = user?.perfil === 'vendedor'
  const isManual = user?.modo_operacao === 'manual' || !user?.modo_operacao
  const baseSections = isSuperAdmin
    ? adminSections
    : isManual
      ? tenantSections.filter(s => s.title !== 'Rastreamento')
      : tenantSections

  const efetivas = user?.permissoes?.efetivas
  const menuSections = soOContratado(isSuperAdmin
    ? baseSections
    : user?.perfil !== 'admin' && efetivas
      ? menuPelasPermissoes(baseSections, efetivas, user.perfil, isManual)
      // Sessao de antes das permissoes (26/09/2026), ainda sem `/auth/me`:
      // o recorte fixo de sempre, ate a proxima carga trazer as efetivas.
      : isInstalador ? instaladorSections : isVendedor ? vendedorSections
      : baseSections.map(s => ({
          ...s,
          items: s.items.filter(item => !item.apiOnly || !isManual),
        })).filter(s => s.items.length > 0), isSuperAdmin ? undefined : user?.modulos_contratados)

  // Caminhos do menu que tem outro item abaixo deles (ex.: /whatsapp e
  // /whatsapp/massa). Usado no `end` do NavLink.
  const todosOsCaminhos = menuSections.flatMap((sec) => sec.items.map((i) => i.path))
  const caminhosComFilho = new Set(todosOsCaminhos.filter((c) => todosOsCaminhos.some((o) => o !== c && o.startsWith(c + '/'))))

  // Estado: o TITULO da unica categoria aberta, ou null. Ver `carregarAberta`.
  const [aberta, setAberta] = useState(carregarAberta)

  // De qual categoria e a tela que esta aberta agora. Serve para o ponto no
  // titulo recolhido — ver `secaoDaRota`.
  const secaoAtiva = secaoDaRota(menuSections, location.pathname)?.title ?? null

  // Auto-expandir SOMENTE quando a rota MUDA (navegacao). Sem isto, todo
  // render reabriria a categoria da rota atual, conflitando com clique
  // manual de "recolher" (bug: usuario na rota /clients tentava fechar
  // CRM e a propria categoria reabria sozinha em milissegundos).
  const lastPathRef = useRef(null)
  useEffect(() => {
    if (lastPathRef.current === location.pathname) return
    lastPathRef.current = location.pathname
    if (!secaoAtiva) return
    setAberta((atual) => {
      if (atual === secaoAtiva) return atual
      salvarAberta(secaoAtiva)
      return secaoAtiva
    })
  }, [location.pathname, secaoAtiva])

  // Abrir uma FECHA a que estava aberta: o estado nao comporta duas.
  const alternarSecao = useCallback((titulo) => {
    setAberta((atual) => {
      const proxima = atual === titulo ? null : titulo
      salvarAberta(proxima)
      return proxima
    })
  }, [])

  // ESC fecha drawer mobile
  useEffect(() => {
    if (!open) return
    const handler = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  return (
    <>
      {open && <div className="sidebar-overlay" onClick={onClose} aria-hidden="true" />}

      <aside className={`app-sidebar ${open ? 'open' : ''} ${compact ? 'compact' : ''}`}>
        <div className="app-sidebar-logo">
          <img
            src={user?.tenant_logo_url || '/logo-horizontal.svg'}
            alt={user?.tenant_nome || 'RASTOR'}
            className="app-sidebar-logo-img"
            draggable={false}
            onError={(e) => { e.currentTarget.src = '/logo-horizontal.svg' }}
          />
        </div>

        <nav className="app-sidebar-nav">
          {menuSections.map((section, si) => {
            // Categoria sem titulo (Dashboard / Painel Master) sempre visivel.
            // Categorias com titulo: visiveis somente quando expandidas
            // (default recolhido). Em modo compact tudo aparece como icones.
            const isOpen = !section.title || compact || aberta === section.title
            const meta = SECTION_META[section.title] ?? { kind: 'default', color: 'var(--color-blue)' }
            const temAtiva = section.title != null && section.title === secaoAtiva
            return (
              <div
                key={si}
                className="app-sidebar-section"
                style={{ '--secao-cor': meta.color }}
              >
                {section.title && !compact && (
                  <button
                    type="button"
                    className={`app-sidebar-section-title ${isOpen ? 'open' : 'collapsed'} ${temAtiva ? 'com-ativa' : ''}`}
                    onClick={() => alternarSecao(section.title)}
                    aria-expanded={isOpen}
                    aria-controls={`sidebar-section-${si}`}
                  >
                    <span className="app-sidebar-section-titulo">
                      <span className="app-sidebar-section-icon" aria-hidden="true">
                        <SectionIcon kind={meta.kind} />
                      </span>
                      <span>{section.title}</span>
                    </span>
                    {/* O ponto so aparece com a secao RECOLHIDA: aberta, quem
                        diz onde voce esta e a propria linha azul la dentro. */}
                    <span className="app-sidebar-section-marca" aria-hidden="true" />
                    <span className="app-sidebar-section-chevron" aria-hidden="true">›</span>
                  </button>
                )}
                {section.title && compact && (
                  <div className="app-sidebar-section-divider" aria-hidden="true" />
                )}
                {isOpen && (
                  <div
                    id={`sidebar-section-${si}`}
                    /* `aninhado` e o que produz a distincao que faltava: os
                       filhos vivem numa lista agrupada RECUADA, com fundo
                       proprio e um trilho na cor da categoria. Secao sem
                       titulo (Dashboard, Minha Conta) e raiz e nao recua —
                       recuar item que nao tem pai inventaria uma hierarquia
                       que nao existe. */
                    className={`app-sidebar-section-items ${section.title ? 'aninhado' : 'raiz'}`}
                  >
                    {section.items.map((item) => {
                      const itemColor = iconColors[item.icon] || 'var(--color-blue)'
                      return (
                        <NavLink
                          key={item.path}
                          to={item.path}
                          // `end` quando outro item do menu mora DENTRO deste caminho:
                          // sem isso, em /whatsapp/massa ficavam acesos "WhatsApp" e
                          // "Disparo em Massa" ao mesmo tempo (visto em 26/09/2026).
                          end={item.path === '/' || item.path === '/admin' || caminhosComFilho.has(item.path)}
                          className={({ isActive }) =>
                            `app-sidebar-item ${isActive ? 'active' : ''}`
                          }
                          onClick={onClose}
                          title={compact ? item.label : undefined}
                          style={{ '--item-color': itemColor }}
                        >
                          <span
                            className="app-sidebar-item-icon"
                            /* Quadrado arredondado, e nao circulo: e o
                               desenho de icone do iOS, e da ao filho uma
                               silhueta diferente da do circulo do topo.
                               O `fontSize` que havia aqui encolhia a SIGLA
                               para 10px quando ela tinha duas letras — nao ha
                               mais texto dentro, e o desenho vem do ItemIcon. */
                            aria-hidden="true"
                          >
                            <ItemIcon code={item.icon} />
                          </span>
                          <span className="app-sidebar-item-label">{item.label}</span>
                        </NavLink>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </nav>

        <div className="app-sidebar-footer">
          {user && (
            <div className="app-sidebar-user" style={{ padding: '8px 12px', fontSize: 13, color: 'var(--color-text-secondary)' }}>
              {user.nome} &middot; {user.perfil === 'super_admin' ? 'Super Admin' : user.perfil}
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
