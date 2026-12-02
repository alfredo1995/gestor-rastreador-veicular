/**
 * CONFERIR CONTRATO — a página onde quem tem o documento confirma que ele
 * veio deste sistema.
 *
 * ─── Por que ela existe ───────────────────────────────────────────────
 *
 * Em 26/08/2026 ficou decidido NÃO guardar o PDF do contrato assinado:
 * `contracts.conteudo` já é o retrato congelado, e um arquivo ao lado seria
 * uma segunda cópia da mesma verdade — com backup próprio, retenção de LGPD
 * própria, e a chance de divergir do texto.
 *
 * O que pagava essa decisão estava escrito na época: *"o rodapé carrega a
 * impressão SHA-256 do conteúdo: qualquer cópia do documento se prova vinda do
 * mesmo texto. É o que se cita numa disputa."*
 *
 * **Só que não havia onde conferir.** Nenhuma rota aceitava um hash. Quem
 * recebia o contrato via, no rodapé de toda página, um hexadecimal que não
 * tinha como checar — decoração, e não prova. Esta página é a outra metade
 * daquela decisão.
 *
 * ─── Para quem ela é ──────────────────────────────────────────────────
 *
 * Para quem NÃO tem acesso ao painel: o cliente que recebeu o contrato, o
 * advogado do outro lado, o juiz. Por isso é pública e não pede login — exigir
 * conta faria a impressão continuar sem servir para nada.
 *
 * ─── Por que aceita o código curto ────────────────────────────────────
 *
 * O rodapé imprime 16 caracteres em TODA página, e os 64 completos só no bloco
 * de assinatura — porque página solta de contrato circula. Quem tem uma folha
 * tem 16 caracteres, e é com eles que a conferência precisa funcionar.
 *
 * ─── O que a tela NÃO mostra ──────────────────────────────────────────
 *
 * Nome e CPF vêm mascarados do servidor, e o conteúdo do contrato não vem.
 * Quem tem o documento já leu tudo isso e usa o mascarado só para reconhecer;
 * quem só recebeu o hash encaminhado não fica sabendo quem assinou. Conferir é
 * diferente de divulgar.
 */

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import api from '../services/api'

/** Sem sessão: quem confere não tem login, e o header vazio evita mandar token de outra aba. */
const SEM_AUTH = { headers: { Authorization: '' } }

const MINIMO = 16

const dataHora = (d) =>
  d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'

const MOTIVOS = {
  formato: 'O código precisa ter pelo menos 16 caracteres, usando só números e as letras de A a F. '
    + 'Ele aparece no rodapé de toda página do contrato, depois da palavra "conteudo".',
  nao_encontrado: 'Nenhum documento deste sistema corresponde a esse código.',
  conteudo_nao_bate: 'Encontramos um registro com esse código, mas o texto guardado não corresponde a ele. '
    + 'Não confirme este documento.',
}

export default function ConferirContrato() {
  const { impressao: daUrl } = useParams()
  const [codigo, setCodigo] = useState(daUrl ?? '')
  const [resultado, setResultado] = useState(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')

  const conferir = useCallback(async (valor) => {
    const limpo = String(valor ?? '').trim().toLowerCase()
    if (limpo.length < MINIMO) {
      setResultado({ confere: false, motivo: 'formato' })
      return
    }
    setCarregando(true)
    setErro('')
    try {
      const { data } = await api.get(`/contracts/verificar/${limpo}`, SEM_AUTH)
      setResultado(data?.data ?? { confere: false })
    } catch (e) {
      // 429 é o limite da rota pública, e a mensagem dele explica melhor que
      // qualquer texto genérico daqui.
      setErro(e.response?.data?.message ?? 'Não foi possível conferir agora. Tente novamente em instantes.')
      setResultado(null)
    } finally { setCarregando(false) }
  }, [])

  // Com o código na URL a conferência acontece sozinha: é o caso de quem
  // clicou no endereço impresso no próprio documento.
  useEffect(() => { if (daUrl) void conferir(daUrl) }, [daUrl, conferir])

  return (
    <div style={{
      minHeight: '100vh', background: 'var(--color-bg)', display: 'flex',
      justifyContent: 'center', padding: '32px 16px',
    }}>
      <div style={{ width: '100%', maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <header style={{ display: 'flex', gap: 13, alignItems: 'flex-start' }}>
          <div style={{
            width: 46, height: 46, flexShrink: 0, borderRadius: 12,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 23, lineHeight: 1, background: 'rgba(0,122,255,0.12)',
          }} aria-hidden="true">🔍</div>
          <div style={{ minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 24 }}>Conferir contrato</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--color-text-secondary)', fontSize: 14, lineHeight: 1.55 }}>
            Digite o código que aparece no rodapé de qualquer página do documento,
            logo depois da palavra <strong>conteudo</strong>.
          </p>
          </div>
        </header>

        <div className="ios-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            className="ios-input"
            style={{ fontFamily: 'ui-monospace, monospace', letterSpacing: '.04em' }}
            placeholder="ex.: 9f2a41c8b0d7e35a"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void conferir(codigo) }}
          />
          <button type="button" className="ios-btn ios-btn-primary"
            disabled={carregando} onClick={() => void conferir(codigo)}>
            {carregando ? '⏳ Conferindo...' : '🔍 Conferir'}
          </button>
        </div>

        {erro && (
          <div className="ios-card" style={{
            padding: 14, paddingLeft: 16, borderLeft: '4px solid var(--color-red)',
          }}>
            <span style={{ color: 'var(--color-red)' }}>⚠️ {erro}</span>
          </div>
        )}

        {resultado?.confere && (
          /* Borda VERDE de 4px e icone: era uma borda fina da cor e um
             titulo em verde. Esta pagina responde SIM ou NAO a uma pergunta
             de confianca — e o veredito tem de ser visto antes de lido. */
          <div className="ios-card" style={{
            padding: 16, paddingLeft: 18, borderLeft: '4px solid var(--color-green)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12 }}>
              <span style={{ fontSize: 24, lineHeight: 1 }} aria-hidden="true">✅</span>
              <span style={{ color: 'var(--color-green)', fontWeight: 700, fontSize: 17 }}>
                Documento confere
              </span>
            </div>
            <Linha rotulo="Documento" valor={resultado.documento.referencia} />
            <Linha rotulo="Empresa" valor={resultado.documento.empresa ?? '—'} />
            <Linha
              rotulo="Situação"
              valor={
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700,
                  color: resultado.documento.status === 'assinado' ? 'var(--color-green)' : 'var(--color-orange)',
                  background: resultado.documento.status === 'assinado' ? 'rgba(52,199,89,0.14)' : 'rgba(255,149,0,0.14)',
                }}>
                  {resultado.documento.status === 'assinado' ? '✅ Assinado' : '⏳ Pendente de assinatura'}
                </span>
              }
            />
            {resultado.documento.status === 'assinado' && (
              <>
                <Linha rotulo="Assinado em" valor={dataHora(resultado.documento.assinado_em)} />
                <Linha rotulo="Assinado por" valor={resultado.documento.assinado_por ?? '—'} />
                <Linha rotulo="CPF informado" valor={resultado.documento.documento_do_signatario ?? '—'} />
              </>
            )}
            <Linha rotulo="Impressão completa" valor={resultado.documento.impressao} mono />
            {/* Dito na cara: a conferência responde "veio daqui", e não "quem
                assinou". Sem isso, o nome mascarado pareceria falha da tela. */}
            <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Nome e CPF aparecem parcialmente de propósito: esta página confirma a origem do
              documento, e não divulga os dados de quem assinou. Quem tem o contrato em mãos
              consegue comparar.
            </p>
          </div>
        )}

        {resultado && !resultado.confere && (
          <div className="ios-card" style={{
            padding: 16, paddingLeft: 18, borderLeft: '4px solid var(--color-red)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 8 }}>
              <span style={{ fontSize: 24, lineHeight: 1 }} aria-hidden="true">⚠️</span>
              <span style={{ color: 'var(--color-red)', fontWeight: 700, fontSize: 17 }}>
                Não foi possível confirmar
              </span>
            </div>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
              {MOTIVOS[resultado.motivo] ?? MOTIVOS.nao_encontrado}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

function Linha({ rotulo, valor, mono }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0' }}>
      <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{rotulo}</span>
      <span style={{
        fontSize: mono ? 11 : 14, textAlign: 'right', wordBreak: 'break-all',
        fontFamily: mono ? 'ui-monospace, monospace' : undefined,
      }}>{valor}</span>
    </div>
  )
}
