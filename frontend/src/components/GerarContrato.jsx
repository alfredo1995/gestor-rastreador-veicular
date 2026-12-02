/**
 * GERAR E ENVIAR CONTRATO — o botão que faltava.
 *
 * ─── O buraco no meio do fluxo ────────────────────────────────────────
 *
 * Em 25/08/2026 o RASTOR tinha as duas pontas do contrato e não tinha o meio:
 *
 *   modelo (Gestão › Contratos)  →  ???  →  página pública de assinatura
 *
 * `POST /contracts/:id/generate` e `POST /contracts/:id/send-whatsapp`
 * existiam desde a v4.3 e **nenhuma tela as chamava**. A tela de Contratos
 * gerenciava MODELOS e só. Resultado: a página de assinatura, entregue no
 * mesmo dia, só era alcançável por um link que ninguém conseguia produzir — e
 * o banco confirmava, com `contracts` = 0.
 *
 * ─── Por que gerar e enviar moram juntos ──────────────────────────────
 *
 * Gerar cria um link de assinatura válido e o deixa parado. Duas telas
 * separadas produziriam contratos gerados e nunca enviados — que é o mesmo
 * que não ter gerado, com a diferença de haver um link vivo por aí. Aqui o
 * envio é o passo seguinte na mesma janela, e o link fica à vista para copiar
 * caso o WhatsApp não seja o canal.
 *
 * ─── O que ele NÃO faz ────────────────────────────────────────────────
 *
 * Não gera em lote. Cada contrato é um documento que uma pessoa assina, e
 * "gerar para todos os clientes" produziria 110 links de assinatura vivos de
 * uma vez — sem ninguém ter conferido um sequer.
 */

import { useState, useEffect, useCallback } from 'react'
import api, { carregarTodos } from '../services/api'

const campo = {
  width: '100%', padding: '10px 12px', borderRadius: 10,
  border: '1px solid var(--color-separator)', fontSize: 14, boxSizing: 'border-box',
}

const soDigitos = (v) => String(v ?? '').replace(/\D/g, '')

/**
 * Uma linha de desfecho por canal.
 *
 * O destino vem MASCARADO do backend (`1190…00`, `cl…@empresa.com`): confirma
 * que foi para quem devia sem repetir o cadastro numa tela que alguém
 * fotografa para mandar no grupo.
 */
function Canal({ rotulo, r, destino }) {
  if (!r) return null
  const cor = r.ok ? 'var(--color-green)' : 'var(--color-text-secondary)'
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginTop: 4 }}>
      <span style={{ color: cor, fontWeight: 700, minWidth: 14 }}>{r.ok ? '✓' : '—'}</span>
      <span style={{ fontWeight: 600, minWidth: 72 }}>{rotulo}</span>
      <span style={{ color: 'var(--color-text-secondary)' }}>
        {destino ? `${destino} · ` : ''}{r.detalhe}
      </span>
    </div>
  )
}

export default function GerarContrato({ modelo, aoFechar }) {
  const [clientes, setClientes] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')
  const [escolhido, setEscolhido] = useState(null)

  const [gerando, setGerando] = useState(false)
  const [gerado, setGerado] = useState(null)
  const [erro, setErro] = useState('')

  const [telefone, setTelefone] = useState('')
  const [email, setEmail] = useState('')
  const [enviando, setEnviando] = useState(false)
  // O resultado vem POR CANAL, e não como uma frase só: cliente sem e-mail
  // recebe pelo WhatsApp, e quem opera precisa saber por onde foi.
  const [entrega, setEntrega] = useState(null)
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    carregarTodos('/clients', { params: { status: 'ativo' } })
      .then((r) => setClientes(r || []))
      .catch(() => setClientes([]))
      .finally(() => setCarregando(false))
  }, [])

  const encontrados = useCallback(() => {
    const t = busca.trim().toLowerCase()
    if (!t) return []

    /**
     * A BUSCA POR DOCUMENTO SO VALE QUANDO HA DIGITO DIGITADO.
     *
     * Antes desta guarda, o ramo do CPF era
     * `soDigitos(c.cpf_cnpj).includes(soDigitos(t))` — e `soDigitos` de um
     * termo sem numero devolve string VAZIA. Em JavaScript
     * `qualquerTexto.includes('')` e **sempre true**, entao toda busca por
     * NOME casava com TODOS os clientes: o filtro por nome estava morto, e so
     * a busca numerica filtrava de verdade.
     *
     * Achado em 08/09/2026 procurando por "DUPLICADO" e recebendo a lista
     * inteira. Com dois clientes ninguem repara; com os 110 de uma empresa de
     * verdade, quem digita o nome recebe uma lista que ignorou o que ele
     * escreveu — e escolhe pela posicao. O resultado e um contrato gerado no
     * nome do cliente errado, com link de assinatura valido.
     */
    const digitos = soDigitos(t)
    return clientes
      .filter((c) =>
        (c.nome || '').toLowerCase().includes(t) ||
        (digitos !== '' && soDigitos(c.cpf_cnpj).includes(digitos))
      )
      .slice(0, 15)
  }, [busca, clientes])

  async function gerar() {
    if (!escolhido) return
    setGerando(true)
    setErro('')
    try {
      const r = await api.post(`/contracts/${modelo.id}/generate`, { client_id: escolhido.id })
      setGerado(r.data.data)
      // Os dois destinos vêm preenchidos do cadastro, e continuam editáveis: o
      // contato do cadastro é do titular, e quem assina às vezes é outra
      // pessoa da empresa. Obrigar a redigitar seria pior; não deixar trocar,
      // também. Vazio aqui não é problema — o backend usa o cadastro.
      setTelefone(escolhido.whatsapp || escolhido.telefone || '')
      setEmail(escolhido.email || '')
    } catch (err) {
      setErro(err.response?.data?.message || 'Não foi possível gerar o contrato.')
    } finally {
      setGerando(false)
    }
  }

  async function enviar() {
    setEnviando(true)
    setErro('')
    try {
      // UM botão, DOIS canais. A rota decide o que dá para usar e devolve o
      // desfecho de cada um: WhatsApp ENFILEIRA (quem entrega é o worker
      // `fila-whatsapp`, a cada 30s) e e-mail sai por SMTP na hora. São dois
      // fatos diferentes, e a tela não os chama pela mesma palavra.
      const r = await api.post(`/contracts/${gerado.contract_id}/enviar`, {
        telefone: soDigitos(telefone) || null,
        email: email.trim() || null,
      })
      setEntrega(r.data.data)
    } catch (err) {
      setErro(err.response?.data?.message || 'Não foi possível enviar o contrato.')
    } finally {
      setEnviando(false)
    }
  }

  async function copiarLink() {
    try {
      await navigator.clipboard.writeText(gerado.sign_url)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 1800)
    } catch {
      // Sem permissão de área de transferência: o link continua visível na
      // tela para seleção manual.
    }
  }

  const lista = encontrados()

  /**
   * NÃO HÁ PARA ONDE ENVIAR — e a tela precisa DIZER isso.
   *
   * Medido em produção em 24/09/2026: gerando contrato para um cliente sem
   * WhatsApp e sem e-mail no cadastro, os dois campos vinham vazios e o botão
   * ficava cinza, **mudo**. Quem está na frente olha para um botão que não
   * responde e não tem como adivinhar o motivo — a conclusão natural é que a
   * tela está quebrada.
   *
   * O backend já tem a frase certa (422, "Não há por onde enviar este
   * contrato"), e ela nunca chegava aqui porque a requisição não era feita.
   */
  const semDestino = soDigitos(telefone).length < 10 && !email.trim()

  return (
    <div className="ios-modal-overlay">
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>{gerado ? 'Contrato gerado' : 'Gerar contrato'}</h2>
          <div style={{ width: 44 }} />
        </div>

        <div className="ios-modal-body">
          {erro && (
            <div style={{
              border: '1px solid var(--color-red)', borderRadius: 10, padding: 12,
              color: 'var(--color-red)', fontWeight: 600, marginBottom: 14, fontSize: 14,
            }}>{erro}</div>
          )}

          {!gerado ? (
            <>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14, lineHeight: 1.6 }}>
                Modelo: <strong>{modelo.nome}</strong>. Os dados do cliente e do primeiro veículo
                ativo dele entram no lugar das variáveis. Gerar cria um link de assinatura
                válido — por isso é um cliente de cada vez.
              </div>

              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                Cliente
              </label>
              <input
                autoFocus
                style={campo}
                value={escolhido ? escolhido.nome : busca}
                onChange={(e) => { setEscolhido(null); setBusca(e.target.value) }}
                placeholder={carregando ? 'Carregando clientes...' : 'Busque por nome ou CPF/CNPJ'}
                disabled={carregando}
              />

              {/* A lista só aparece com busca: são 110 clientes, e despejar
                  todos obrigaria a rolar até achar um. */}
              {!escolhido && busca.trim() && (
                lista.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 10 }}>
                    Nenhum cliente ativo com esse termo.
                  </div>
                ) : (
                  <div className="ios-list" style={{ marginTop: 10, maxHeight: 240, overflowY: 'auto' }}>
                    {lista.map((c) => (
                      <button
                        key={c.id}
                        className="ios-btn ios-list-item"
                        onClick={() => { setEscolhido(c); setBusca('') }}
                        style={{ display: 'block', width: '100%', textAlign: 'left',
                          background: 'none', border: 'none', borderBottom: '1px solid var(--color-separator)',
                          cursor: 'pointer' }}
                      >
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{c.nome}</div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                          {c.cpf_cnpj || 'sem documento'}
                          {c.cidade && ` · ${c.cidade}`}
                        </div>
                      </button>
                    ))}
                  </div>
                )
              )}

              {escolhido && (
                <div style={{
                  marginTop: 12, padding: 12, borderRadius: 10,
                  background: 'var(--color-bg-secondary, #f5f5f7)', fontSize: 13, lineHeight: 1.6,
                }}>
                  <strong>{escolhido.nome}</strong><br />
                  {escolhido.cpf_cnpj || 'sem documento'}
                  {/* Cliente sem e-mail é aviso, e não impedimento: o contrato
                      pode ir por WhatsApp. Mas a cláusula 2ª promete entrega
                      dos documentos por e-mail, então quem gera precisa saber. */}
                  {!escolhido.email && (
                    <div style={{ color: 'var(--color-orange)', marginTop: 6 }}>
                      Este cliente não tem e-mail no cadastro. A cláusula 2ª do contrato
                      promete o envio dos documentos por e-mail.
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
                <button className="ios-btn ios-btn-secondary" onClick={aoFechar}>Cancelar</button>
                <button className="ios-btn" onClick={gerar} disabled={!escolhido || gerando}>
                  {gerando ? 'Gerando...' : 'Gerar contrato'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 14, marginBottom: 14, lineHeight: 1.6 }}>
                Contrato <strong>#{gerado.contract_id}</strong> gerado para{' '}
                <strong>{gerado.client_nome}</strong>.
                {gerado.expires_at && (
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                    O link expira em {new Date(gerado.expires_at).toLocaleDateString('pt-BR')}.
                  </div>
                )}
              </div>

              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                Link de assinatura
              </label>
              <div style={{
                fontSize: 12, wordBreak: 'break-all', padding: 10, borderRadius: 8,
                background: 'var(--color-bg-secondary, #f5f5f7)',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              }}>
                {gerado.sign_url}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className="ios-btn ios-btn-secondary" onClick={copiarLink}>
                  {copiado ? 'Copiado!' : 'Copiar link'}
                </button>
                <a className="ios-btn ios-btn-secondary" href={gerado.sign_url} target="_blank" rel="noreferrer"
                  style={{ textDecoration: 'none' }}>
                  Abrir
                </a>
              </div>

              <div style={{ borderTop: '1px solid var(--color-separator)', marginTop: 18, paddingTop: 18 }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Enviar ao cliente
                </label>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 10, lineHeight: 1.5 }}>
                  Vem do cadastro. Só mexa se quem assina for outra pessoa.
                </div>

                <input
                  style={{ ...campo, marginBottom: 8 }}
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  placeholder="WhatsApp com DDD"
                  disabled={!!entrega}
                />
                <input
                  style={campo}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="E-mail"
                  disabled={!!entrega}
                />

                {entrega ? (
                  <div style={{
                    marginTop: 12, padding: 12, borderRadius: 10, fontSize: 13, lineHeight: 1.6,
                    border: '1px solid var(--color-separator)',
                  }}>
                    {/* Um canal por linha, cada um com o seu desfecho. Uma
                        frase só ("enviado") esconderia que o e-mail falhou
                        enquanto o WhatsApp foi — e quem opera descobriria
                        pelo cliente ligando. */}
                    <Canal rotulo="WhatsApp" r={entrega.whatsapp} destino={entrega.destinos?.whatsapp} />
                    <Canal rotulo="E-mail" r={entrega.email} destino={entrega.destinos?.email} />

                    {entrega.whatsapp?.ok && (
                      <div style={{ color: 'var(--color-text-secondary)', marginTop: 8, fontSize: 12 }}>
                        O WhatsApp entrou na fila. O envio de verdade aparece em
                        Comunicação › WhatsApp, no histórico.
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <button
                      className="ios-btn"
                      style={{ marginTop: 10 }}
                      onClick={enviar}
                      disabled={enviando || semDestino}
                    >
                      {enviando ? 'Enviando...' : 'Enviar ao cliente'}
                    </button>
                    {semDestino && (
                      <div style={{
                        marginTop: 10, fontSize: 12, lineHeight: 1.5,
                        color: 'var(--color-orange)',
                      }}>
                        Este cliente não tem WhatsApp nem e-mail no cadastro. Preencha um
                        dos campos acima para enviar agora — ou complete o cadastro em
                        CRM › Clientes, e da próxima vez o envio sai sozinho.
                        {/* O link continua logo acima, para copiar: quem não tem
                            nenhum dos dois canais ainda consegue entregar o
                            contrato por onde puder. */}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
                <button className="ios-btn ios-btn-secondary" onClick={aoFechar}>Fechar</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
