import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { marcaDoDominio } from '../marca-do-dominio'

export default function Login() {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  // O desafio do segundo fator. Enquanto for null, a tela e a de sempre.
  const [desafio, setDesafio] = useState(null)
  const [codigo, setCodigo] = useState('')
  const { login, loginSegundoFator } = useAuth()
  const navigate = useNavigate()

  /**
   * O logo de QUEM E o endereco que a pessoa abriu.
   *
   * Aqui nao ha sessao — e essa e a questao. O logo do painel vem do usuario
   * logado (`tenant_logo_url`), e na tela de login ainda nao existe usuario:
   * quem abrisse o dominio da propria empresa era recebido pela marca de
   * outra, no primeiro contato e na tela que mais parece "sistema de quem?".
   * O dominio e a unica coisa conhecida nesse momento.
   */
  const [marca, setMarca] = useState(null)
  useEffect(() => { marcaDoDominio().then(setMarca) }, [])
  const proprio = marca?.proprio && marca?.logo_url

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const result = await login(email, senha)
      if (result.success) {
        navigate('/')
      } else if (result.segundoFator) {
        // A senha estava certa. A tela troca de passo e a SENHA sai da
        // memoria: ela nao e reenviada no segundo passo, e guardar o que nao
        // se usa e so mais uma chance de vazar.
        setSenha('')
        setDesafio(result.segundoFator.desafio)
      } else {
        setError(result.message || 'Erro ao fazer login')
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Erro de conexão com o servidor')
    } finally {
      setLoading(false)
    }
  }

  async function enviarCodigo(e) {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const result = await loginSegundoFator(desafio, codigo)
      if (result.success) {
        if (result.resgatesRestantes != null) {
          // Entrou por codigo de resgate: ela precisa saber quantos sobraram,
          // porque quando acabarem e o celular nao voltar, a conta se perde.
          alert(
            `Você entrou com um código de resgate. Restam ${result.resgatesRestantes}.

` +
            'Reconfigure o aplicativo autenticador em Minha Conta para gerar códigos novos.'
          )
        }
        navigate('/')
      } else {
        setError(result.message || 'Código incorreto')
        setCodigo('')
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Erro de conexão com o servidor')
      setCodigo('')
    } finally {
      setLoading(false)
    }
  }

  function voltarParaSenha() {
    setDesafio(null)
    setCodigo('')
    setError('')
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">
          <img
            src={proprio ? marca.logo_url : '/logo-vertical.svg'}
            alt={proprio ? marca.nome : 'RASTOR Gestão'}
            className="login-logo-img"
            draggable={false}
          />
          <p>Gestão para Empresas de Rastreamento Veicular e Ativos</p>
        </div>

        {desafio ? (
          <form className="login-form" onSubmit={enviarCodigo}>
            {error && <div className="login-error">⚠️ {error}</div>}

            <p style={{ margin: '0 0 4px', fontSize: 14, color: 'var(--color-text-secondary)' }}>
              Abra seu aplicativo autenticador e digite o código de 6 dígitos.
              Se você perdeu o celular, digite um dos seus códigos de resgate.
            </p>

            <div className="ios-form-row">
              <label>Código</label>
              <input
                type="text"
                placeholder="000000"
                value={codigo}
                onChange={e => setCodigo(e.target.value)}
                required
                autoFocus
                // `one-time-code` faz o iOS e o Android oferecerem o codigo do
                // SMS/teclado; sem isso a pessoa alterna de aplicativo e volta.
                autoComplete="one-time-code"
                // `text` e nao `number`: o codigo de resgate tem letras e
                // hifens, e `number` os recusaria em silencio no celular.
                inputMode="text"
                style={{ fontSize: 20, letterSpacing: 2, textAlign: 'center' }}
              />
            </div>

            <div className="login-actions">
              <button type="submit" className="ios-btn ios-btn-primary ios-btn-lg" disabled={loading}>
                {loading ? '⏳ Conferindo...' : '✅ Confirmar'}
              </button>
              <button
                type="button"
                onClick={voltarParaSenha}
                className="ios-btn"
                style={{ marginTop: 8, width: '100%' }}
              >
                ← Voltar
              </button>
            </div>
          </form>
        ) : (
        <form className="login-form" onSubmit={handleSubmit}>
          {error && <div className="login-error">⚠️ {error}</div>}

          <div className="ios-form-row">
            <label>E-mail</label>
            <input
              type="email"
              placeholder="seu@email.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="ios-form-row">
            <label>Senha</label>
            <input
              type="password"
              placeholder="Digite sua senha"
              value={senha}
              onChange={e => setSenha(e.target.value)}
              required
            />
          </div>

          <div className="login-actions">
            <button
              type="submit"
              className="ios-btn ios-btn-primary ios-btn-lg"
              disabled={loading}
            >
              {loading ? '⏳ Entrando...' : 'Entrar'}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  )
}
