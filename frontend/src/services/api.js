import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
})

/**
 * De quem e o token, sem conferir assinatura: `usuario:empresa`.
 *
 * Nao e verificacao de seguranca — quem valida o token e o servidor. Serve
 * so para a aba perceber que o token guardado deixou de ser o DELA. Por isso
 * le o payload direto do base64url, sem biblioteca.
 */
function identidadeDoToken(token) {
  try {
    const corpo = token.split('.')[1]
    const json = atob(corpo.replace(/-/g, '+').replace(/_/g, '/'))
    const p = JSON.parse(json)
    return `${p.sub ?? '?'}:${p.tenant_id ?? 'plataforma'}`
  } catch {
    return null
  }
}

/**
 * Quem esta aba acha que e. Fixado pelo AuthContext no login e na carga.
 *
 * ─── O defeito de 01/10/2026, e por que ele e grave ───────────────────
 * O `localStorage` e UM SO para todas as abas do mesmo dominio, mas o usuario
 * que a tela desenha (nome, logo, menu, modo de operacao) fica na memoria do
 * React, por aba. Abrindo duas abas do painel e entrando na segunda com outra
 * conta, a primeira continua desenhando a empresa ANTIGA e passa a mandar o
 * token NOVO em toda requisicao — ou seja, mostra a marca de uma empresa com
 * os dados de outra.
 *
 * Aconteceu com cliente real: a tela dizia "Administrador Drive", com a logo
 * da DRIVE, listando os nove clientes ficticios da empresa de teste, e a
 * Sincronizacao dizia "Modo Manual" quando a DRIVE opera em API. Num ERP
 * multi-empresa isso e pior que erro de tela: quem edita ali escreve na
 * empresa do TOKEN, acreditando estar na empresa da LOGO.
 *
 * O `sub` entra junto com o `tenant_id` de proposito: trocar de usuario
 * DENTRO da mesma empresa muda o que a pessoa pode fazer, e a tela precisa
 * recarregar do mesmo jeito.
 */
let donoDaAba = null

export function fixarDonoDaAba(token) {
  donoDaAba = token ? identidadeDoToken(token) : null
}

/**
 * O token guardado ainda e o desta aba?
 *
 * Existe para o listener de `storage` do AuthContext NAO recarregar a cada
 * escrita. Sem esta pergunta, duas abas da MESMA conta entram em laco: a aba A
 * recarrega, o `/auth/me` da carga regrava `rastor_user`, isso dispara
 * `storage` na aba B, que recarrega, que regrava, que acorda a aba A — as duas
 * piscando para sempre. Aconteceu no primeiro teste do conserto, em
 * 01/10/2026; o que muda a sessao e o DONO do token, nunca o fato de ter
 * havido uma escrita.
 */
export function sessaoEDaAba(token) {
  if (!donoDaAba || !token) return true
  const agora = identidadeDoToken(token)
  return !agora || agora === donoDaAba
}

// A recarga so pode acontecer uma vez: uma tela dispara varias chamadas
// juntas, e todas veriam a troca ao mesmo tempo.
let recarregando = false

function adotarSessaoNova() {
  if (recarregando) return
  recarregando = true
  window.location.reload()
}

// Interceptor: injeta token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('rastor_token')
  if (token) {
    // A renovacao troca a string do token o tempo todo, e isso e normal — o
    // que nao pode mudar e DE QUEM ele e.
    const agora = identidadeDoToken(token)
    if (donoDaAba && agora && agora !== donoDaAba) {
      adotarSessaoNova()
      return Promise.reject(new axios.Cancel('sessao trocada em outra aba'))
    }
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

/**
 * O que a pessoa le quando o sistema falha de um jeito que ninguem previu.
 *
 * Igual a do servidor (`middleware/error.ts`), de proposito: a mesma falha nao
 * pode ter dois textos conforme ela tenha acontecido no servidor ou no meio do
 * caminho. Quem le nao sabe a diferenca, e nem deveria.
 */
export const MENSAGEM_INSTABILIDADE =
  'Estamos passando por uma instabilidade. Por favor, aguarde alguns instantes ou acione o suporte técnico.'

/** Sai da sessao e volta para o login. */
function encerrarSessao() {
  localStorage.removeItem('rastor_token')
  localStorage.removeItem('rastor_user')
  window.location.href = '/login'
}

/**
 * A renovacao em andamento, se houver.
 *
 * Uma tela abre varias chamadas de uma vez (listagem, contadores, opcoes dos
 * seletores). Quando o token vence, TODAS levam 401 quase juntas — sem esta
 * promessa compartilhada, cada uma pediria a propria renovacao, e as ultimas
 * usariam um token que a primeira ja substituiu.
 */
let renovacaoEmCurso = null

function renovarToken() {
  if (renovacaoEmCurso) return renovacaoEmCurso

  const tokenAtual = localStorage.getItem('rastor_token')
  if (!tokenAtual) return Promise.reject(new Error('sem token'))

  // `axios` puro, e nao a instancia `api`: passando por ela, um 401 na propria
  // renovacao cairia neste mesmo interceptor e tentaria renovar de novo, em laco.
  renovacaoEmCurso = axios
    .post('/api/auth/refresh', null, { headers: { Authorization: `Bearer ${tokenAtual}` } })
    .then(({ data }) => {
      const novo = data?.data?.access_token
      if (!novo) throw new Error('resposta sem token')
      localStorage.setItem('rastor_token', novo)
      return novo
    })
    .finally(() => { renovacaoEmCurso = null })

  return renovacaoEmCurso
}

/**
 * 401: tenta renovar o token uma vez antes de derrubar a sessao.
 *
 * ─── Por que isto existe ──────────────────────────────────────────────
 * O token de acesso dura 60 minutos, mas pode ser renovado por ate 48 horas
 * (JWT_REFRESH_TTL_MINUTES) — e a rota `/auth/refresh` sempre existiu no
 * servidor. A tela nunca a chamava: no primeiro 401 ela apagava tudo e mandava
 * para o login.
 *
 * Na pratica, quem estava trabalhando era posto para fora a cada hora, no meio
 * do que estivesse fazendo, e o formulario aberto ia junto. O mecanismo para
 * evitar isso ja estava pronto e desligado.
 *
 * Passada a janela de 48h, a renovacao falha e ai sim a sessao encerra — que e
 * o comportamento certo, so que na hora certa.
 */
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const requisicao = error.config

    // `_jaTentou` impede o laco: se a requisicao repetida levar 401 de novo, o
    // token novo tambem nao serve e insistir nao muda nada.
    // No login, 401 quer dizer "senha errada" — nao "sessao vencida". Nao ha
    // token para renovar nem sessao para encerrar, e mandar para `/login` de
    // dentro do proprio `/login` recarrega a tela: o campo preenchido some e a
    // mensagem "Credenciais invalidas" e apagada antes de alguem conseguir ler.
    // Era assim desde antes desta renovacao existir.
    if (requisicao?.url?.includes('/auth/login')) return Promise.reject(error)

    // SEM RESPOSTA: rede caiu, servidor nao respondeu, DNS falhou, o navegador
    // cortou. Nao ha `response`, entao as 67 telas que leem
    // `err.response?.data?.message` caem num texto tecnico e cada uma no seu
    // ("Erro ao salvar", "Falha ao consultar").
    //
    // Preencher aqui resolve as 67 de uma vez, sem tocar em nenhuma. O status 0
    // e a convencao do proprio navegador para "sem resposta" — nao e um codigo
    // inventado, e quem compara com 404 ou 429 continua funcionando.
    if (!error.response) {
      error.response = { status: 0, data: { message: MENSAGEM_INSTABILIDADE } }
      return Promise.reject(error)
    }

    if (error.response?.status !== 401 || !requisicao || requisicao._jaTentou) {
      if (error.response?.status === 401) encerrarSessao()
      return Promise.reject(error)
    }

    requisicao._jaTentou = true
    try {
      const novo = await renovarToken()
      requisicao.headers.Authorization = `Bearer ${novo}`
      return api(requisicao)
    } catch {
      encerrarSessao()
      return Promise.reject(error)
    }
  }
)

export default api

/**
 * Carrega uma listagem inteira, respeitando o teto de paginacao da API.
 *
 * A API limita `per_page` a 100 e RECUSA valores acima com 422. Telas que
 * precisavam da lista completa para montar um seletor pediam `per_page=500`,
 * levavam 422 e engoliam o erro num `.catch(() => {})` — o seletor ficava
 * vazio, sem mensagem nenhuma, e parecia que nao havia cadastro. Foi o que
 * impedia vincular veiculo a cliente.
 *
 * Aqui a busca e paginada de verdade: pede de 100 em 100 ate acabar. O teto de
 * paginas existe para que uma base grande nao trave a tela puxando tudo — e,
 * se for atingido, o seletor mostra o que deu, em vez de nao mostrar nada.
 */
export async function carregarTodos(caminho, { porPagina = 100, maxPaginas = 20, params = {} } = {}) {
  const itens = []
  for (let pagina = 1; pagina <= maxPaginas; pagina++) {
    const { data } = await api.get(caminho, { params: { ...params, page: pagina, per_page: porPagina } })
    const lote = data?.data ?? []
    itens.push(...lote)

    const total = data?.meta?.total
    if (lote.length < porPagina) break
    if (total != null && itens.length >= total) break
  }
  return itens
}
