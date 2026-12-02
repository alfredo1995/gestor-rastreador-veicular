/* eslint-disable react-hooks/set-state-in-effect, react-refresh/only-export-components --
 * `set-state-in-effect`: a sessao e lida do localStorage no mount. Fonte
 * externa ao React, que so pode ser consultada em efeito.
 *
 * `only-export-components`: o arquivo exporta o Provider E o hook `useAuth`,
 * que e como todo contexto de React e escrito. Separar em dois arquivos
 * mudaria o import de trinta telas para agradar o fast-refresh do modo
 * desenvolvimento, sem efeito nenhum em producao.
 */
import { createContext, useContext, useState, useEffect } from 'react'
import api, { fixarDonoDaAba, sessaoEDaAba } from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  /**
   * Sair.
   *
   * ─── Por que avisa o servidor, se o JWT e stateless ───────────────
   * `POST /auth/logout` nao invalida token nenhum — o proprio controlador diz
   * isso, e devolve 200 e mais nada. O motivo de chama-lo e outro: desde
   * 25/08/2026 existe trilha de auditoria, e ela grava todo metodo que muda
   * estado. Sem esta chamada, a trilha responde "quem entrou" e nao responde
   * "quem saiu, e quando" — que e metade da pergunta em qualquer apuracao de
   * acesso indevido.
   *
   * A limpeza local acontece de qualquer jeito: se a rede cair ou o token ja
   * estiver vencido, quem clicou em Sair TEM de sair. Prender a pessoa dentro
   * do sistema porque o registro falhou seria trocar o essencial pelo
   * acessorio.
   */
  function logout() {
    api.post('/auth/logout').catch(() => {})
    localStorage.removeItem('rastor_token')
    localStorage.removeItem('rastor_user')
    fixarDonoDaAba(null)
    setUser(null)
  }

  /**
   * As permissoes por tela vem do `/auth/me`, a cada carga do painel.
   *
   * O login nao as traz, e guardar so o que veio no login faria a mudanca
   * feita pelo admin em Usuarios nunca chegar ao menu de quem ja estava
   * logado — a API recusaria, e o menu continuaria oferecendo. Uma recarga
   * basta para o menu alcancar a API.
   *
   * Declarada ANTES do efeito que a chama de proposito: hoisting de `function`
   * faz o codigo rodar de qualquer jeito, mas o lint do React trata leitura
   * antes da declaracao como erro — e com razao, porque basta alguem trocar
   * isto por `const atualizarPermissoes = () => ...` para o efeito passar a
   * estourar no mount, em producao, sem nada ter mudado de aparencia.
   */
  function atualizarPermissoes() {
    api.get('/auth/me').then((r) => {
      const permissoes = r.data?.data?.permissoes
      if (!permissoes) return
      const modulos_contratados = r.data?.data?.modulos_contratados ?? []
      setUser((atual) => {
        if (!atual) return atual
        const novo = { ...atual, permissoes, modulos_contratados }
        localStorage.setItem('rastor_user', JSON.stringify(novo))
        return novo
      })
    }).catch(() => {})
  }

  useEffect(() => {
    const token = localStorage.getItem('rastor_token')
    const savedUser = localStorage.getItem('rastor_user')

    if (token && savedUser) {
      try {
        setUser(JSON.parse(savedUser))
        fixarDonoDaAba(token)
        atualizarPermissoes()
      } catch {
        logout()
      }
    }
    setLoading(false)
  }, [])

  /**
   * Entrou com outra conta em OUTRA ABA: esta aqui recarrega.
   *
   * O `storage` so dispara nas abas que NAO escreveram — que sao exatamente
   * as que ficaram para tras. Sem isto, a aba antiga segue desenhando a
   * empresa anterior (logo, nome, menu) e mandando o token novo em cada
   * requisicao: marca de uma empresa com dados de outra. Ver o comentario de
   * `donoDaAba`, em `services/api.js`, para o caso real que originou isto.
   *
   * Recarregar, e nao deslogar: a sessao nova e valida: o que esta velho e
   * esta aba. Quem saiu em outra aba cai no `/login` pelo 401 seguinte.
   */
  useEffect(() => {
    function aoMudarOArmazenamento(e) {
      if (e.key !== 'rastor_token' && e.key !== 'rastor_user') return
      const token = localStorage.getItem('rastor_token')
      if (!token) return                 // logout em outra aba: o 401 cuida
      if (sessaoEDaAba(token)) return    // mesma conta: so a renovacao ou as
                                         // permissoes sendo regravadas. Ver
                                         // `sessaoEDaAba` para o laco que isto
                                         // evita.
      window.location.reload()
    }
    window.addEventListener('storage', aoMudarOArmazenamento)
    return () => window.removeEventListener('storage', aoMudarOArmazenamento)
  }, [])

  /**
   * Guarda a sessao e devolve o desfecho para a tela.
   *
   * Existe porque ha DOIS caminhos ate uma sessao — a senha sozinha, e a senha
   * mais o codigo do segundo fator. Duplicar isto faria os dois divergirem no
   * primeiro campo novo, e o segundo login se comportaria como outro usuario.
   */
  function guardarSessao(payload) {
    const { access_token, user: userData } = payload
    localStorage.setItem('rastor_token', access_token)
    localStorage.setItem('rastor_user', JSON.stringify(userData))
    // Esta aba passa a ser a dona desta sessao. Sem isto, a conferencia de
    // `services/api.js` ficaria comparando com o dono ANTERIOR e recarregaria
    // a tela logo depois de um login legitimo.
    fixarDonoDaAba(access_token)
    // Garante que toda categoria do menu lateral comeca recolhida apos
    // login. A propria categoria da rota ativa e auto-expandida pelo
    // useEffect do Sidebar.
    localStorage.removeItem('rastor.sidebar.expanded')
    setUser(userData)
    atualizarPermissoes()
  }

  async function login(email, senha) {
    const { data } = await api.post('/auth/login', { email, senha })
    if (!data.success) return { success: false, message: data.message }

    // ─── A senha estava certa, e isso ainda nao e entrar ────────────────
    //
    // Com segundo fator ligado, a API devolve um DESAFIO em vez do token — e
    // ele nao serve para chamar rota nenhuma. Nada e gravado aqui: guardar
    // qualquer coisa neste ponto faria o segundo fator ser opcional na
    // pratica.
    if (data.data?.requer_segundo_fator) {
      return { success: false, segundoFator: { desafio: data.data.desafio } }
    }

    guardarSessao(data.data)
    return { success: true }
  }

  /**
   * O segundo passo: o codigo do aplicativo, ou um codigo de resgate.
   *
   * Os dois na mesma porta de proposito — quem perdeu o celular esta olhando
   * para uma tela que pede "o codigo", e mandar procurar outro campo numa hora
   * dessas e onde o suporte entra. Quem distingue e o formato.
   */
  async function loginSegundoFator(desafio, codigo) {
    const { data } = await api.post('/auth/login/2fa', { desafio, codigo })
    if (!data.success) return { success: false, message: data.message }

    guardarSessao(data.data)
    // `resgates_restantes` volta so quando a entrada foi por codigo de
    // resgate: e o aviso de que os codigos estao acabando, e a tela precisa
    // dele para dizer isso sem inventar.
    return { success: true, resgatesRestantes: data.data.resgates_restantes ?? null }
  }


  return (
    <AuthContext.Provider value={{ user, loading, login, loginSegundoFator, logout, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
