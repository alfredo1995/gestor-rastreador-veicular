// Pagina publica de resposta NPS - acessada pelo cliente via link
// recebido por WhatsApp/email. Sem auth.
//
// Endpoints:
//   GET  /api/nps/:token  -> info da pesquisa
//   POST /api/nps/:token  -> envia nota + comentario

import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import api from '../services/api'
import IconeDoVeiculo from '../components/IconeDoVeiculo'

/*
 * ─── A COR DO TEXTO VAI JUNTO COM O FUNDO (01/10/2026) ───────────────
 *
 * Esta pagina fixa `background: '#fff'` de proposito (ver acima), mas NAO
 * fixava `color`. Num celular em tema ESCURO o texto herda a cor do tema —
 * branco — e a pagina ficava com LETRA BRANCA SOBRE CARTAO BRANCO.
 *
 * Visto num print em 01/10: a fatura abria com "Ola, MARIA. Valor a pagar:" e
 * um espaco vazio no lugar dos R$ 79,90. O valor estava la, invisivel. A
 * pagina de pagamento sem o valor — e o aviso de "fale com a empresa" tambem
 * sumido — num link que vai para o cliente final por WhatsApp.
 *
 * Regra: quem fixa fundo claro fixa a cor escura na mesma declaracao. Metade
 * do par e pior que nenhuma, porque funciona na maquina de quem escreveu.
 */
const card = { background: '#fff', color: '#1d1d1f', borderRadius: 16, padding: 32, boxShadow: '0 4px 16px rgba(0,0,0,0.08)' }

/**
 * ─── "Voce e um Detrator" (achado em 01/10/2026) ─────────────────────
 *
 * Ao escolher uma nota de 0 a 6, esta pagina respondia ao CLIENTE FINAL:
 * "Voce e um Detrator". Promotor, Neutro e Detrator sao jargao de NPS — nomes
 * que a EMPRESA usa para classificar quem respondeu, dentro do painel dela.
 * Nenhum cliente sabe o que significam, e "detrator" em portugues comum quer
 * dizer "quem fala mal": a tela chamava de difamador quem acabou de ter um
 * problema e teve a educacao de contar.
 *
 * A classificacao continua existindo — ela e a conta do NPS —, mas fica no
 * painel. Aqui a pessoa recebe uma frase humana.
 *
 * ─── O amarelo, de novo ──────────────────────────────────────────────
 *
 * A faixa 7-8 usava #FFCC00 como cor de TEXTO: contraste 1,44 sobre branco,
 * ilegivel (medido no mesmo dia em Nps.jsx, a tela irma). Aqui o fundo e
 * #f5f5f7, pior ainda. Laranja no texto, amarelo so onde for area cheia.
 */
const NOTAS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

const FAIXA = {
  alta:  { cor: '#34C759', botao: '#34C759', icone: '😀', frase: 'Que bom! Obrigado por confiar na gente.' },
  media: { cor: '#FF9500', botao: '#FFCC00', icone: '🙂', frase: 'Obrigado pelo retorno — queremos melhorar.' },
  baixa: { cor: '#FF3B30', botao: '#FF3B30', icone: '😕', frase: 'Sentimos muito. Conte abaixo o que houve, por favor.' },
}
const faixaDaNota = (n) => (n >= 9 ? FAIXA.alta : n >= 7 ? FAIXA.media : FAIXA.baixa)
/** Cor de AREA CHEIA (o botao da nota), onde o amarelo funciona. */
const corDoBotao = (n) => faixaDaNota(n).botao
/** Cor de TEXTO, onde ele nao funciona. */
const corDoTexto = (n) => faixaDaNota(n).cor

/** Chip de atributo, no mesmo desenho do painel. */
function ChipN({ icone, children }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '4px 11px', borderRadius: 999,
      fontSize: 12.5, fontWeight: 600, lineHeight: 1.4,
      color: '#6e6e73', background: '#f0f0f2',
    }}>
      {icone && <span aria-hidden="true">{icone}</span>}
      {children}
    </span>
  )
}

export default function NpsRespond() {
  const { token } = useParams()
  const [info, setInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [nota, setNota] = useState(null)
  const [comentario, setComentario] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    setLoading(true)
    api.get(`/portal/nps/${token}`, { headers: { Authorization: '' } })
      .then((r) => {
        const d = r.data.data
        setInfo(d)
        if (d.ja_respondida) setDone(true)
      })
      .catch((err) => setError(err.response?.data?.message || 'Pesquisa não encontrada.'))
      .finally(() => setLoading(false))
  }, [token])

  async function submit() {
    if (nota === null) return
    setSaving(true)
    try {
      await api.post(`/portal/nps/${token}`, { nota, comentario }, { headers: { Authorization: '' } })
      setDone(true)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao enviar.')
    } finally { setSaving(false) }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 16, background: 'linear-gradient(135deg, #007AFF 0%, #5856D6 100%)',
    }}>
      <div style={{ ...card, maxWidth: 520, width: '100%' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
            <div style={{ fontSize: 14, color: '#86868b' }}>Carregando...</div>
          </div>
        ) : error ? (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <div style={{ fontSize: 48, marginBottom: 12, lineHeight: 1 }}>⚠️</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Pesquisa não encontrada</div>
            <div style={{ fontSize: 14, color: '#86868b', lineHeight: 1.6 }}>
              {error}
              <br />O link pode ter sido digitado pela metade. Se veio por mensagem, abra tocando nele.
            </div>
          </div>
        ) : done ? (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <div style={{ fontSize: 64, marginBottom: 12, lineHeight: 1 }}>✅</div>
            <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 8, color: '#34C759' }}>Obrigado!</div>
            <div style={{ fontSize: 14, color: '#86868b', lineHeight: 1.6 }}>
              Sua avaliação foi registrada. Ela chega direto a quem pode resolver.
            </div>
            {/* A nota registrada vinha com a CLASSIFICACAO ao lado
                ("8 - Neutro"), que e vocabulario do painel, nao do cliente. */}
            {info?.nota != null && (
              <div style={{
                marginTop: 22, padding: '14px 16px', background: '#f5f5f7', borderRadius: 12,
                borderLeft: `4px solid ${corDoTexto(info.nota)}`, textAlign: 'left',
              }}>
                <div style={{ fontSize: 12, color: '#86868b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                  Sua nota
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 5 }}>
                  <span style={{ fontSize: 24, lineHeight: 1 }} aria-hidden="true">{faixaDaNota(info.nota).icone}</span>
                  <span style={{ fontSize: 26, fontWeight: 700, color: corDoTexto(info.nota) }}>{info.nota}</span>
                  <span style={{ fontSize: 13, color: '#6e6e73', lineHeight: 1.45 }}>de 10</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              {info?.tenant_logo_url && (
                <img src={info.tenant_logo_url} alt="logo" style={{ maxHeight: 60, marginBottom: 16 }} />
              )}
              <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>
                Olá {info?.client_nome ?? 'Cliente'}!
              </div>
              {/* O servico, a ordem e a placa viravam uma linha cinza so:
                  "Sobre a Instalação OS-000001 (ABC1D23)". Sao TRES
                  informacoes, e sao elas que dizem a pessoa de qual
                  atendimento a pesquisa esta falando — ela pode ter tido mais
                  de um. Em chips, cada uma e lida sozinha. */}
              <div style={{ fontSize: 15, color: '#86868b', lineHeight: 1.5 }}>
                {info?.numero_os ? 'Sobre este atendimento:' : 'Sobre nosso atendimento'}
              </div>
              {(info?.numero_os || info?.vehicle_placa || info?.tipo_servico) && (
                <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginTop: 10 }}>
                  {info?.tipo_servico && <ChipN icone="🔧">{info.tipo_servico}</ChipN>}
                  {info?.numero_os && <ChipN icone="📋">{info.numero_os}</ChipN>}
                  {info?.vehicle_placa && <ChipN icone={<IconeDoVeiculo veiculo={info} tamanho={14} />}>{info.vehicle_placa}</ChipN>}
                </div>
              )}
            </div>

            <div style={{ marginBottom: 24, padding: 20, background: '#f5f5f7', borderRadius: 12 }}>
              <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 4, textAlign: 'center' }}>
                De 0 a 10, o quanto você nos recomendaria?
              </div>
              <div style={{ fontSize: 12, color: '#86868b', textAlign: 'center', marginBottom: 16 }}>
                0 = de jeito nenhum · 10 = com toda certeza
              </div>
              {/* 42x42 ficava ABAIXO do alvo de toque de 44pt, e sao onze
                  botoes lado a lado no celular: errar o numero numa pesquisa
                  de uma pergunta so e perder a resposta inteira. */}
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'center' }}>
                {NOTAS.map((n) => {
                  const sel = nota === n
                  const c = corDoBotao(n)
                  return (
                    <button key={n} onClick={() => setNota(n)}
                      aria-label={`Nota ${n} de 10`}
                      style={{
                        width: 44, height: 44, borderRadius: 11, fontSize: 16, fontWeight: 700,
                        cursor: 'pointer',
                        border: sel ? `2px solid ${c}` : '1px solid #d2d2d7',
                        background: sel ? c : '#fff',
                        color: sel ? (n >= 7 && n <= 8 ? '#1d1d1f' : '#fff') : '#1d1d1f',
                        transition: 'all 0.12s',
                      }}>{n}</button>
                  )
                })}
              </div>
              {/* Frase HUMANA. Era "Voce e um Detrator" — ver o cabecalho. */}
              {nota !== null && (
                <div style={{
                  marginTop: 16, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  gap: 8, flexWrap: 'wrap', textAlign: 'center',
                }}>
                  <span style={{ fontSize: 20, lineHeight: 1 }} aria-hidden="true">{faixaDaNota(nota).icone}</span>
                  <span style={{ fontSize: 14, fontWeight: 600, color: corDoTexto(nota) }}>
                    {faixaDaNota(nota).frase}
                  </span>
                </div>
              )}
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: '#86868b', display: 'block', marginBottom: 6 }}>
                Algum comentário? (opcional)
              </label>
              <textarea value={comentario} onChange={(e) => setComentario(e.target.value)}
                placeholder="Compartilhe sua experiência..." rows={3}
                /* fontSize 16 nao e estetica: ABAIXO de 16px o Safari do
                   iPhone da ZOOM automatico ao tocar no campo, e a pagina
                   inteira salta — numa tela de uma pergunta so, o cliente
                   perde de vista os botoes de nota que acabou de usar. */
                style={{ width: '100%', padding: 12, borderRadius: 10, border: '1px solid #d2d2d7', fontSize: 16, fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box', minHeight: 88 }} />
            </div>

            <button onClick={submit} disabled={nota === null || saving}
              style={{
                width: '100%', padding: 16, borderRadius: 12,
                background: nota !== null ? '#007AFF' : '#d2d2d7',
                color: '#fff', fontSize: 16, fontWeight: 600,
                border: 'none', cursor: nota !== null ? 'pointer' : 'not-allowed',
              }}>
              {saving ? '⏳ Enviando...' : '📨 Enviar avaliação'}
            </button>
          </>
        )}

        <div style={{ marginTop: 24, textAlign: 'center', fontSize: 11, color: '#86868b' }}>
          Powered by <strong>RASTOR</strong>
        </div>
      </div>
    </div>
  )
}
