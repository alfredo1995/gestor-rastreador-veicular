/**
 * WhatsApp — conexão, envio avulso e histórico.
 *
 * ─── O que a tela não alcançava ───────────────────────────────────────
 *
 * `GET /whatsapp/qrcode` e `GET /whatsapp/history` existiam e nenhuma tela as
 * chamava. Sem o QR não havia como PAREAR a sessão pelo painel — quem usasse o
 * provedor que exige leitura de código ficava sem caminho. Sem o histórico,
 * "a mensagem saiu?" só tinha resposta no banco.
 *
 * ─── Um defeito que só apareceria com o WhatsApp ligado ───────────────
 *
 * O envio mandava `{ telefone, mensagem }` e a rota exige `{ numero,
 * mensagem }`. A checagem de "WhatsApp não configurado" acontece ANTES da
 * validação do corpo, então em ambiente sem integração o erro sempre foi
 * "não configurado" — e o campo errado ficaria escondido até o dia em que
 * alguém configurasse. Mesmo padrão do SMTP e do SMS corrigidos em 21/08.
 */
import { useCallback, useEffect, useState } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import ListaEmGrade from '../components/ListaEmGrade'
import StatusFilterCards from '../components/StatusFilterCards'
import { Toast } from '../utils/ui'

const COR_DO_STATUS = {
  pendente: 'ios-badge-blue',
  enviado: 'ios-badge-green',
  enviada: 'ios-badge-green',
  erro: 'ios-badge-red',
  falha: 'ios-badge-red',
  cancelado: 'ios-badge-gray',
  desistida: 'ios-badge-gray',
}

/** Cor (hex) da borda esquerda do cartão do histórico, por status. */
const HEX_DO_STATUS = {
  pendente: '#007AFF',
  enviado: '#34C759', enviada: '#34C759',
  erro: '#FF3B30', falha: '#FF3B30',
  cancelado: '#8E8E93', desistida: '#8E8E93',
}

const quando = (d) => (d ? new Date(d).toLocaleString('pt-BR') : '—')

export default function WhatsApp() {
  const [status, setStatus] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [toast, setToast] = useState('')

  const [enviando, setEnviando] = useState(false)
  const [numero, setNumero] = useState('')
  const [mensagem, setMensagem] = useState('')

  /**
   * Envio de ARQUIVO — `POST /whatsapp/send-media`.
   *
   * A rota existia e nenhuma tela a chamava (achada em 25/08/2026 pela guarda
   * de contrato de rotas). É o que falta para o canal servir ao dia a dia:
   * mandar a segunda via em PDF, a foto da instalação, o comprovante.
   *
   * O campo da API chama-se `media_url` e NÃO é URL — é o arquivo em base64.
   * O nome fica por compatibilidade, e está documentado na rota; repetir o
   * engano aqui sem dizer produziria uma tela que tenta mandar um endereço.
   */
  const [arquivo, setArquivo] = useState(null)

  const [qr, setQr] = useState(null)       // { imagem?, texto?, erro? }
  const [buscandoQr, setBuscandoQr] = useState(false)

  const [historico, setHistorico] = useState([])
  const [pagina, setPagina] = useState(1)
  const [totalPaginas, setTotalPaginas] = useState(1)
  /**
   * O contador vem do SERVIDOR, e conta a fila inteira.
   *
   * A tela mostra 20 por pagina. Contar as 20 e chamar de "2 falhas" seria
   * numero com cara de resposta: a mensagem que nao chegou pode estar na
   * pagina 4, que e justamente aonde ninguem vai.
   */
  const [contagem, setContagem] = useState(null)
  const [situacao, setSituacao] = useState('todos')

  const avisar = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 3200) }, [])

  useEffect(() => {
    api.get('/whatsapp/status')
      .then((r) => setStatus(r.data.data))
      .catch(() => setStatus(null))
      .finally(() => setCarregando(false))
  }, [])

  const carregarHistorico = useCallback(async (p, sit) => {
    try {
      const params = sit && sit !== 'todos' ? { page: p, situacao: sit } : { page: p }
      const { data } = await api.get('/whatsapp/history', { params })
      setHistorico(data?.data ?? [])
      const meta = data?.meta
      setContagem(meta?.counts ?? null)
      setTotalPaginas(meta?.total && meta?.per_page ? Math.ceil(meta.total / meta.per_page) : 1)
    } catch {
      avisar('Não foi possível carregar o histórico.')
    }
  }, [avisar])

  useEffect(() => { void carregarHistorico(pagina, situacao) }, [carregarHistorico, pagina, situacao])

  /** Lê o arquivo escolhido como base64, sem o prefixo `data:`. */
  function lerComoBase64(file) {
    return new Promise((resolve, reject) => {
      const leitor = new FileReader()
      leitor.onload = () => {
        const texto = String(leitor.result ?? '')
        const virgula = texto.indexOf(',')
        resolve(virgula >= 0 ? texto.slice(virgula + 1) : texto)
      }
      leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'))
      leitor.readAsDataURL(file)
    })
  }

  async function enviar(e) {
    e.preventDefault()
    setEnviando(true)
    try {
      // `numero`, e não `telefone`: é o nome que a rota valida.
      // Com arquivo escolhido, o envio vai por `send-media` e a mensagem vira
      // a legenda. Mandar os dois separados chegaria como duas notificações
      // soltas, e a legenda é o que explica o anexo.
      const r = arquivo
        ? await api.post('/whatsapp/send-media', {
            numero,
            media_url: await lerComoBase64(arquivo),
            caption: mensagem,
            nome_arquivo: arquivo.name,
            mime_type: arquivo.type || null,
          })
        : await api.post('/whatsapp/send', { numero, mensagem })
      avisar(r.data.message || 'Mensagem enviada.')
      setNumero('')
      setMensagem('')
      // Sem isto, o proximo envio para outro numero levaria o mesmo anexo junto.
      setArquivo(null)
      await carregarHistorico(1)
      setPagina(1)
    } catch (err) {
      avisar(err.response?.data?.message || 'Erro ao enviar.')
    } finally { setEnviando(false) }
  }

  async function abrirQr() {
    setBuscandoQr(true)
    setQr({})
    try {
      const { data } = await api.get('/whatsapp/qrcode')
      setQr(data?.data ?? {})
    } catch (err) {
      // A rota distingue "provedor não tem QR" de "provedor fora do ar", e a
      // mensagem dela explica qual é — repeti-la é melhor do que traduzir.
      setQr({ erro: err.response?.data?.message ?? 'Não foi possível obter o QR Code.' })
    } finally { setBuscandoQr(false) }
  }

  return (
    <div>
      <PageHeader
        title="WhatsApp"
        icon="💬"
        color="green"
        subtitle="Conexão, envio avulso e o que já saiu."
        right={
          <button className="ios-btn ios-btn-secondary" onClick={abrirQr}>
            Parear (QR Code)
          </button>
        }
      />

      {carregando ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : (
        <>
          <section className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>🔌 Status da conexão</h3>
            {status ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className={`ios-badge ${status.connected ? 'ios-badge-green' : 'ios-badge-red'}`}>
                  {status.connected ? 'Conectado' : 'Desconectado'}
                </span>
                <span style={{ color: 'var(--color-text-secondary)', fontSize: 14 }}>
                  {status.message || ''}
                </span>
              </div>
            ) : (
              <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
                WhatsApp não configurado. Configure em <strong>Gestão › Integrações</strong>.
              </p>
            )}
          </section>

          <section className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 15 }}>✉️ Enviar mensagem</h3>
            <form onSubmit={enviar} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: '0 1 200px' }}>
                <label className="ios-input-label" style={{ display: 'block', marginBottom: 4 }}>Número</label>
                <input className="ios-input" required placeholder="5511999990000"
                  value={numero} onChange={(e) => setNumero(e.target.value)} />
              </div>
              <div style={{ flex: '2 1 280px' }}>
                <label className="ios-input-label" style={{ display: 'block', marginBottom: 4 }}>Mensagem</label>
                <input className="ios-input" required placeholder="Sua mensagem..."
                  value={mensagem} onChange={(e) => setMensagem(e.target.value)} />
              </div>
              <div style={{ flex: '1 1 220px' }}>
                <label className="ios-input-label" style={{ display: 'block', marginBottom: 4 }}>
                  Arquivo (opcional)
                </label>
                <input
                  type="file"
                  onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
                  style={{ fontSize: 13 }}
                />
                {arquivo && (
                  <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                    {arquivo.name} · a mensagem vira legenda
                  </div>
                )}
              </div>
              <button className="ios-btn ios-btn-primary" disabled={enviando}>
                {enviando ? 'Enviando...' : arquivo ? 'Enviar arquivo' : 'Enviar'}
              </button>
            </form>
          </section>

          <section className="ios-card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>📜 Histórico de envios</h3>

            {/* O contador FILTRA: achar a mensagem que nao saiu era rolar as
                paginas uma a uma, porque a falha nao tem lugar na ordem — ela
                entra pela data de criacao, junto com todas as outras. */}
            {contagem && contagem.todos > 0 && (
              <StatusFilterCards
                filters={[
                  { key: 'todos', label: 'Todas', color: '#007AFF' },
                  { key: 'enviado', label: 'Enviadas', color: '#34C759' },
                  { key: 'pendente', label: 'Na fila', color: '#007AFF' },
                  { key: 'falha', label: 'Com falha', color: '#FF3B30' },
                  { key: 'cancelado', label: 'Desistidas', color: '#8E8E93' },
                ]}
                active={situacao}
                counts={contagem}
                onChange={(k) => { setSituacao(k); setPagina(1) }}
              />
            )}

            {historico.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px 16px' }}>
                <div style={{ fontSize: 40, marginBottom: 8 }}>💬</div>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
                  {situacao === 'todos' ? 'Nada enviado ainda' : 'Nenhuma mensagem nesta situação'}
                </div>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                  {situacao === 'todos'
                    ? 'As mensagens enviadas aparecem aqui.'
                    : 'Toque em Todas para ver o histórico inteiro.'}
                </div>
              </div>
            ) : (
              <>
                {/* Cada envio num CARTÃO: borda na cor do status, destinatário +
                    badge no topo, texto e o motivo da falha abaixo. */}
                <ListaEmGrade min={320}>
                  {historico.map((m) => (
                    <div key={m.id} className="ios-card" style={{
                      padding: 12, paddingLeft: 14,
                      borderLeft: `4px solid ${HEX_DO_STATUS[m.status] ?? '#8E8E93'}`,
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 14 }}>{m.cliente_nome || m.numero || '—'}</span>
                        <span className={`ios-badge ${COR_DO_STATUS[m.status] ?? 'ios-badge-gray'}`}>{m.status}</span>
                        <span style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginLeft: 'auto' }}>{quando(m.created_at)}</span>
                      </div>
                      {m.cliente_nome && m.numero && (
                        <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginBottom: 4 }}>📱 {m.numero}</div>
                      )}
                      <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>{m.texto}</div>
                      {/* O motivo da falha fica JUNTO do cartão que falhou.
                          Só o rótulo "erro" manda procurar no log. */}
                      {m.erro && (
                        <div style={{ fontSize: 12, color: 'var(--color-red)', marginTop: 4 }}>{m.erro}</div>
                      )}
                      <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginTop: 6, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        {m.enviado_em && <span>Enviada {quando(m.enviado_em)}</span>}
                        {Number(m.tentativas) > 0 && <span>{m.tentativas} tentativa{Number(m.tentativas) > 1 ? 's' : ''}</span>}
                      </div>
                    </div>
                  ))}
                </ListaEmGrade>

                {totalPaginas > 1 && (
                  <div className="ios-pagination" style={{ marginTop: 12 }}>
                    <button className="ios-pagination-btn" disabled={pagina <= 1}
                      onClick={() => setPagina((p) => p - 1)}>Anterior</button>
                    <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                      {pagina} de {totalPaginas}
                    </span>
                    <button className="ios-pagination-btn" disabled={pagina >= totalPaginas}
                      onClick={() => setPagina((p) => p + 1)}>Próxima</button>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}

      {qr && (
        <Sobreposicao onFechar={() => setQr(null)}>
          <div className="ios-modal" style={{ padding: 24, textAlign: 'center' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 17 }}>📱 Parear WhatsApp</h2>
            {buscandoQr && <p style={{ color: 'var(--color-text-secondary)' }}>Buscando o código...</p>}

            {qr.erro && (
              // Estado informativo (nao configurado / erro): icone + mensagem
              // centrada, no lugar do texto cru a esquerda.
              <div style={{ padding: '14px 4px 4px' }}>
                <div style={{ fontSize: 44, marginBottom: 10, lineHeight: 1 }}>📵</div>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: 14, lineHeight: 1.6, margin: 0 }}>
                  {qr.erro}
                </p>
              </div>
            )}

            {!buscandoQr && !qr.erro && <ImagemDoQr dados={qr} />}

            <button className="ios-btn ios-btn-secondary" style={{ marginTop: 16 }}
              onClick={() => setQr(null)}>Fechar</button>
          </div>
        </Sobreposicao>
      )}

      {toast && <Toast message={toast} />}
    </div>
  )
}

/**
 * O provedor devolve o QR ora como imagem em base64, ora como o texto do
 * código. Aceitar as duas formas evita uma tela em branco quando o formato
 * muda de um provedor para outro — e mostrar o texto cru é melhor do que não
 * mostrar nada, porque dá para gerar o código por fora.
 */
function ImagemDoQr({ dados }) {
  const base64 = dados.qrcode ?? dados.qr ?? dados.base64 ?? dados.image ?? null
  const texto = dados.code ?? dados.urlCode ?? dados.texto ?? null

  if (base64) {
    const src = String(base64).startsWith('data:') ? base64 : `data:image/png;base64,${base64}`
    return (
      <>
        <img src={src} alt="QR Code para parear o WhatsApp"
          style={{ width: 260, height: 260, objectFit: 'contain', margin: '8px auto', display: 'block' }} />
        <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: 0 }}>
          No celular: WhatsApp › Aparelhos conectados › Conectar aparelho.
        </p>
      </>
    )
  }

  if (texto) {
    return (
      <>
        <p style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
          O provedor devolveu o código como texto, e não como imagem:
        </p>
        <code style={{ display: 'block', wordBreak: 'break-all', fontSize: 12, padding: 10,
          background: 'var(--color-surface-secondary)', borderRadius: 8 }}>{texto}</code>
      </>
    )
  }

  return (
    <p style={{ color: 'var(--color-text-secondary)', fontSize: 14 }}>
      O provedor respondeu sem código. Se a sessão já estiver conectada, não há QR a mostrar.
    </p>
  )
}

function Sobreposicao({ children, onFechar }) {
  return (
    <div
      className="ios-modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onFechar() }}
      style={{
        display: 'block', position: 'fixed', inset: 0, zIndex: 1000,
        overflowY: 'auto', background: 'rgba(0,0,0,0.45)', padding: '24px 16px',
      }}
    >
      <div style={{ maxWidth: 420, margin: '0 auto' }} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}
