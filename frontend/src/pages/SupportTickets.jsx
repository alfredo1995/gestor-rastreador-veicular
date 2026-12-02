/**
 * SUPORTE / TICKETS.
 *
 * `POST /support-tickets/:id/reply` e `.../close` existiam desde a v4.1 e
 * nenhuma tela os chamava: responder um chamado so era possivel por `curl`.
 * Um modulo de suporte em que nao se responde e um modulo de suporte que nao
 * existe. Achado em 25/08/2026 pela guarda de contrato de rotas.
 */

import { useState } from 'react'
import CrudPage from '../components/CrudPage'
import ConversaDoChamado from '../components/ConversaDoChamado'
import api from '../services/api'
import { STATUS_FILTERS_TICKETS } from '../utils/statusFilters'

/**
 * A BANDEIRA DA PRIORIDADE, pintada pela propria prioridade.
 *
 * Pedido do dono em 02/10/2026, em cima de um print da lista: "trocar a cor da
 * bandeira de acordo com a exigencia — vermelha = urgencia, amarelo = alta,
 * verde = baixa". Ate aqui as quatro prioridades saiam com a MESMA cor
 * (laranja) e a mesma bandeirinha vermelha: a coluna existia, dizia o texto
 * certo, e nao comunicava nada de longe — que e justamente como se le uma fila
 * de chamados, batendo o olho.
 *
 * `media` ficou AZUL por nao ter sido dita: numa escala, verde-amarelo-vermelho
 * ja ocupam "pode esperar", "aperta" e "agora". Laranja entre amarelo e
 * vermelho leria como MAIS grave que `alta`, que e o oposto da ordem real.
 */
const COR_DA_PRIORIDADE = {
  urgente: 'red',
  alta: 'yellow',
  media: 'blue',
  baixa: 'green',
}

const chaveDaPrioridade = (t) => String(t?.prioridade ?? '').trim().toLowerCase()

/**
 * A bandeira e um SVG com `fill="currentColor"`, e nao o emoji 🚩.
 *
 * O emoji e uma IMAGEM pronta: ele e vermelho em qualquer contexto, entao um
 * chamado de prioridade baixa sairia com pilula verde e bandeira vermelha
 * dentro — a tela diria as duas coisas ao mesmo tempo. Em SVG a bandeira herda
 * a cor do chip, e ela E a cor da prioridade.
 */
function BandeiraDaPrioridade() {
  return (
    <svg width="11" height="13" viewBox="0 0 11 13" aria-hidden="true" focusable="false" style={{ display: 'block' }}>
      <path d="M1.6 0.5a.75.75 0 0 1 .75.75v10.4a.65.65 0 0 1-1.3 0V1.25A.75.75 0 0 1 1.6.5Z" fill="currentColor" />
      <path d="M3 1.4h6.3a.5.5 0 0 1 .38.83L7.9 4.3l1.78 2.07a.5.5 0 0 1-.38.83H3V1.4Z" fill="currentColor" />
    </svg>
  )
}

/**
 * A ORDEM aqui e o desenho do cartao: a PRIMEIRA coluna vira o titulo.
 *
 * Ela comecava pelo `id` — e num cartao isso punha "12" em negrito no topo e o
 * ASSUNTO do chamado perdido no meio dos pares "rotulo: valor". O numero do
 * chamado serve para citar o caso ("sobre o 12"), nao para reconhecer qual e:
 * quem olha a lista procura "rastreador sem transmitir". Entao o assunto subiu
 * para o titulo e o numero virou chip.
 */
const columns = [
  { key: 'assunto', label: 'Assunto' },
  // `protocolo` nao existe na tabela: a coluna vinha sempre vazia. O numero do
  // chamado e o id.
  { key: 'id', label: 'Nº', chip: 'gray', chipIcone: '🎫' },
  // Cliente como CHIP, e nao "Cliente: ...": e de quem e o chamado, a segunda
  // pergunta depois do assunto.
  { key: 'client_nome', label: 'Cliente', chip: 'blue', chipIcone: '👤' },
  {
    key: 'prioridade', label: 'Prioridade',
    // Cor pelo VALOR, e nao pelo campo — ver `COR_DA_PRIORIDADE` acima.
    // Prioridade fora das quatro conhecidas cai em cinza: inventar uma cor
    // para o que nao se sabe e pior que admitir que nao se sabe.
    chip: (t) => COR_DA_PRIORIDADE[chaveDaPrioridade(t)] || 'gray',
    chipIcone: () => <BandeiraDaPrioridade />,
  },
  { key: 'user_nome', label: 'Responsável' },
  { key: 'status', label: 'Status' },
  { key: 'created_at', label: 'Aberto em', instante: true },
]

const formFields = [
  // Mesmo defeito de Faturas, achado pela guarda no mesmo dia: pedia o id do
  // cliente, que o painel não mostra em lugar nenhum. Ver Invoices.jsx.
  {
    key: 'client_id', label: 'Cliente', type: 'busca', required: true,
    secao: 'Cliente', secaoIcone: '👤',
    // Lista propria do modulo, e nao `/clients`: o perfil suporte nao le
    // `/clients`, e o seletor vinha VAZIO justamente para quem abre chamado.
    endpoint: '/support-tickets/opcoes/clientes', optionLabel: 'nome', optionDetail: 'cpf_cnpj',
    placeholder: 'Digite o nome ou o CPF/CNPJ',
    vazio: 'Nenhum cliente cadastrado nesta empresa',
  },
  { key: 'assunto', label: 'Assunto', required: true, secao: 'Chamado', secaoIcone: '📝' },
  // A API pede `descricao`. O campo se chamava `mensagem` e o chamado nao
  // era criado: a validacao recusava com "dados invalidos" (26/09/2026).
  { key: 'descricao', label: 'Mensagem', required: true, type: 'textarea', secao: 'Chamado' },
  {
    key: 'user_id', label: 'Responsável', type: 'select',
    secao: 'Atendimento', secaoIcone: '🏷️',
    endpoint: '/support-tickets/opcoes/responsaveis', optionLabel: 'nome', optionValue: 'id',
    ajuda: 'Quem vai cuidar deste chamado. Deixe vazio para ficar com você.',
  },
  { key: 'prioridade', label: 'Prioridade', type: 'select', secao: 'Atendimento', options: [
    { value: 'baixa', label: 'Baixa' },
    { value: 'media', label: 'Média' },
    { value: 'alta', label: 'Alta' },
    { value: 'urgente', label: 'Urgente' },
  ]},
]

function acoesDoChamado(abrirConversa) {
  return [
  {
    // V — ver a conversa inteira: abertura, respostas e tratativas, com autor
    // e perfil. Ver ConversaDoChamado.jsx.
    chave: 'ver',
    rotulo: 'Conversa',
    titulo: 'Ver as mensagens e as tratativas do chamado',
    cor: 'var(--color-indigo, #5856D6)',
    soLeitura: true,
    aoClicar: async (item) => { abrirConversa(item.id) },
  },
  {
    chave: 'responder',
    rotulo: 'Responder',
    titulo: 'Responder o chamado',
    cor: 'var(--color-blue)',
    // Chamado fechado nao recebe resposta: a resposta iria para um lugar que
    // ninguem acompanha mais, e do lado de fora parece que foi respondido.
    aparece: (item) => item.status !== 'fechado',
    pergunta: {
      titulo: 'Responder chamado',
      rotulo: 'Mensagem para o cliente',
      exemplo: 'Ex.: o técnico passa amanhã entre 9h e 12h para trocar o rastreador.',
      minimo: 3,
      confirmar: 'Enviar resposta',
    },
    // O backend move `aberto` para `em_andamento` sozinho ao receber a
    // primeira resposta — por isso a lista recarrega e o status muda na tela.
    aoClicar: (item, mensagem) => api.post(`/support-tickets/${item.id}/reply`, { mensagem }),
  },
  {
    chave: 'fechar',
    rotulo: 'Fechar',
    titulo: 'Fechar o chamado',
    // A cor nao pinta mais o botao (padrao de 09/10/2026: so o destrutivo
    // salta), mas fica declarada: ate 02/10 este botao era LARANJA, e o
    // cadeado dourado do emoji sumia em cima dele. O cinza veio de `fechado`
    // no mapa de status — fechar e tirar o chamado da fila —, e e o mesmo
    // criterio que hoje mantem o rotulo em texto.
    cor: '#8E8E93',
    aparece: (item) => item.status !== 'fechado',
    aoClicar: (item) => api.post(`/support-tickets/${item.id}/close`),
  },
  ]
}

export default function SupportTickets() {
  const [conversa, setConversa] = useState(null)
  // A lista recarrega ao fechar a conversa: responder por ela muda o status
  // (aberto -> em andamento), e a linha tem de mostrar isso.
  const [versao, setVersao] = useState(0)
  return (
    <>
    <CrudPage
      key={versao}
      title="Suporte / Tickets"
      pageIcon="🎫"
      emptyIcon="🎫"
      pageColor="purple"
      endpoint="/support-tickets"
      // GRADE de cartoes, nao uma faixa por chamado: um chamado tem assunto,
      // cliente, responsavel e data — cabe num cartao de 360px, e numa faixa de
      // 1.200 sobrava meia tela de branco entre o texto e os tres botoes.
      grade
      larguraDoCartao={360}
      columns={columns}
      formFields={formFields}
      statusFilters={STATUS_FILTERS_TICKETS}
      rowActions={acoesDoChamado(setConversa)}
    />
    {conversa && (
      <ConversaDoChamado
        chamadoId={conversa}
        onFechar={(mudou) => { setConversa(null); if (mudou) setVersao((v) => v + 1) }}
      />
    )}
    </>
  )
}
