/* eslint-disable react-hooks/set-state-in-effect --
 * MEDIR O DOM E BUSCAR DADO SAO, LITERALMENTE, PARA O QUE O EFEITO SERVE.
 *
 * A regra desencoraja `setState` sincrono em efeito por causa de render em
 * cascata. O conselho dela ("you might not need an effect") vale para estado
 * DERIVADO de props — e nao para estas duas familias, que sao efeito colateral
 * de verdade: ler o DOM depois que ele existe, e marcar "carregando" antes de
 * uma chamada de rede. Nao ha como obter nenhuma das duas durante o render.
 *
 * Desligada por arquivo, com o motivo, em vez de reescrever telas que
 * funcionam para satisfazer uma dica de desempenho. Ver 14/09/2026.
 */
/**
 * FATURA — a página que o CLIENTE FINAL abre pelo link da régua de cobrança.
 *
 * ─── O que existia antes ──────────────────────────────────────────────
 *
 * A régua mandava `{link}` na mensagem de cobrança, e `{link}` era
 * `https://painel.../portal/faturas/{id}` — uma rota que o painel **não
 * servia**. Quem clicasse em "pague sua fatura" caía na tela de login de um
 * sistema em que nunca teve conta. Ficou registrado em `SEM_TELA_AINDA`
 * (`links-publicos.test.ts`) em 25/08/2026, no mesmo dia em que a guarda que o
 * encontrou foi escrita.
 *
 * E o endereço trazia o próprio número sequencial da fatura: mesmo que a
 * página existisse, trocar um dígito abriria a cobrança de outro cliente. Por
 * isso o link passou a carregar um token — ver `invoices/token-publico.ts`.
 *
 * ─── Para quem esta página é ──────────────────────────────────────────
 *
 * Alguém que recebeu uma mensagem e quer pagar, quase sempre no celular, quase
 * sempre com o aplicativo do banco aberto ao lado. A ordem da tela segue isso:
 * primeiro QUANTO e ATÉ QUANDO, depois COMO PAGAR, e o resto no fim.
 *
 * O PIX vem antes do boleto de propósito — é o que se resolve sem sair do
 * telefone. E o QR Code aparece como imagem, não só como texto: quem está no
 * celular não vai selecionar 200 caracteres de copia-e-cola com o dedo.
 *
 * ─── Fatura já paga não é erro ────────────────────────────────────────
 *
 * A mensagem da régua fica no WhatsApp depois de a pessoa pagar. Ela clica de
 * novo, e uma tela vermelha faria parecer que o pagamento não foi reconhecido.
 * Quem já pagou vê a confirmação, com a data — e nenhum meio de pagamento na
 * tela, porque oferecer PIX a quem já pagou é convite a pagar duas vezes.
 */

import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import api from '../services/api'
import { fonteDoQrCode } from '../utils/formatting'

/** Sem sessão: o cliente não tem login, e o header vazio evita mandar token de outra aba. */
const SEM_AUTH = { headers: { Authorization: '' } }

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
const card = {
  background: '#fff', color: '#1d1d1f', borderRadius: 16, padding: 28,
  boxShadow: '0 4px 16px rgba(0,0,0,0.08)',
}

const bloco = {
  border: '1px solid #e5e5ea', borderRadius: 12, padding: 18, marginTop: 14,
}

/**
 * ─── Por que esta pagina e SEMPRE CLARA ──────────────────────────────
 *
 * O painel inteiro segue o tema do aparelho; esta nao, e e decisao, nao
 * esquecimento. E uma pagina de PAGAMENTO aberta por link de mensagem, muitas
 * vezes por quem nunca viu o sistema — e cobranca por link e um golpe comum o
 * bastante para a pessoa desconfiar. Banco, boleto e carne sao brancos, e
 * parecer com eles e parte de parecer legitimo. O fundo em degrade azul fica
 * por baixo justamente para o cartao branco se destacar dele.
 *
 * Por isso as cores aqui sao LITERAIS (#fff, #e5e5ea) e nao tokens do tema:
 * trocar por `var(--color-surface)` faria a pagina virar preta no celular de
 * quem usa o modo escuro, que e a maioria.
 */

/** Chip colorido por tipo de informacao — o mesmo desenho do painel. */
function ChipF({ cor, fundo, icone, children }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '4px 11px', borderRadius: 999,
      fontSize: 12.5, fontWeight: 700, lineHeight: 1.4,
      color: cor ?? '#6e6e73', background: fundo ?? '#f0f0f2',
    }}>
      {icone && <span aria-hidden="true">{icone}</span>}
      {children}
    </span>
  )
}

/** Um meio de pagamento, com icone e borda na cor dele. */
function BlocoPagar({ icone, titulo, descricao, cor, children }) {
  return (
    <div style={{ ...bloco, borderLeft: `4px solid ${cor}`, paddingLeft: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: descricao ? 4 : 10 }}>
        <span style={{ fontSize: 20, lineHeight: 1 }} aria-hidden="true">{icone}</span>
        <span style={{ fontWeight: 700, fontSize: 16 }}>{titulo}</span>
      </div>
      {descricao && (
        <div style={{ fontSize: 13, color: '#6e6e73', lineHeight: 1.5, marginBottom: 2 }}>{descricao}</div>
      )}
      {children}
    </div>
  )
}

function moeda(v) {
  return Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/**
 * `vencimento` é coluna DATE e chega como `2026-08-30` ou
 * `2026-08-30T00:00:00.000Z`. `new Date('2026-08-30')` é interpretado como
 * UTC e, no fuso de São Paulo, volta um dia — a fatura apareceria vencendo 29.
 * Por isso a data é montada a partir dos pedaços, sem passar pelo fuso.
 */
function dia(iso) {
  if (!iso) return '—'
  const [a, m, d] = String(iso).slice(0, 10).split('-')
  if (!a || !m || !d) return '—'
  return `${d}/${m}/${a}`
}

function Copiar({ texto, rotulo }) {
  const [copiado, setCopiado] = useState(false)
  if (!texto) return null
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto)
          setCopiado(true)
          setTimeout(() => setCopiado(false), 1800)
        } catch {
          // Navegador sem permissão de área de transferência (acontece em
          // webview de aplicativo de mensagem). O texto continua visível na
          // tela para seleção manual — falhar em silêncio aqui é melhor que
          // um alerta que não explica nada.
        }
      }}
      style={{
        width: '100%', padding: '13px 16px', borderRadius: 10, fontSize: 15,
        fontWeight: 600, cursor: 'pointer', marginTop: 10,
        border: 'none', background: copiado ? '#34C759' : '#007AFF', color: '#fff',
      }}
    >
      {copiado ? 'Copiado!' : rotulo}
    </button>
  )
}

export default function FaturaPublica() {
  const { token } = useParams()
  const [fatura, setFatura] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  useEffect(() => {
    setCarregando(true)
    api.get(`/portal/fatura/${token}`, SEM_AUTH)
      .then((r) => setFatura(r.data.data))
      .catch((err) => setErro(
        err.response?.data?.message || 'Não foi possível abrir esta fatura.'
      ))
      .finally(() => setCarregando(false))
  }, [token])

  const empresa = fatura?.empresa

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: 16, background: 'linear-gradient(135deg, #007AFF 0%, #5856D6 100%)',
    }}>
      <div style={{ ...card, maxWidth: 560, width: '100%', margin: '24px 0' }}>
        {carregando ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
            <div style={{ fontSize: 14, color: '#86868b' }}>Carregando a fatura...</div>
          </div>
        ) : erro ? (
          <div style={{ textAlign: 'center', padding: '28px 8px' }}>
            <div style={{ fontSize: 48, marginBottom: 12, lineHeight: 1 }}>⚠️</div>
            <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>{erro}</h1>
            <p style={{ color: '#86868b', fontSize: 14, margin: 0 }}>
              O link pode ter sido digitado pela metade. Se veio por mensagem, abra tocando nele.
            </p>
          </div>
        ) : (
          <>
            {/* Quem está cobrando, antes de qualquer valor. Uma cobrança sem
                remetente reconhecível é indistinguível de golpe — e golpe por
                link de boleto é comum o bastante para a pessoa desconfiar. */}
            <div style={{ textAlign: 'center', marginBottom: 6 }}>
              {empresa?.logo && (
                <img src={empresa.logo} alt="" style={{ maxHeight: 52, marginBottom: 10 }} />
              )}
              <div style={{ fontSize: 15, fontWeight: 700 }}>{empresa?.nome || 'Sua empresa'}</div>
            </div>

            {fatura.paga ? (
              /* O `✓` solto virou emoji grande, no mesmo desenho dos estados
                 do painel — e o valor e a data viraram CHIPS, porque sao a
                 prova que a pessoa veio conferir. */
              <div style={{ textAlign: 'center', padding: '22px 8px' }}>
                <div style={{ fontSize: 52, lineHeight: 1, marginBottom: 12 }}>✅</div>
                <h1 style={{ fontSize: 22, margin: '0 0 12px' }}>Esta fatura já foi paga</h1>
                <div style={{ display: 'flex', gap: 7, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <ChipF cor="#34C759" fundo="rgba(52,199,89,0.14)" icone="💰">{moeda(fatura.valor)}</ChipF>
                  {fatura.data_pagamento && (
                    <ChipF icone="📅">recebida em {dia(fatura.data_pagamento)}</ChipF>
                  )}
                  {fatura.numero && <ChipF icone="🧾">nº {fatura.numero}</ChipF>}
                </div>
                <p style={{ color: '#86868b', fontSize: 13, marginTop: 18, lineHeight: 1.6 }}>
                  Não é preciso pagar de novo. Você pode fechar esta página.
                </p>
              </div>
            ) : fatura.cancelada ? (
              <div style={{ textAlign: 'center', padding: '22px 8px' }}>
                {/* Nao tinha icone nenhum: a tela de cancelada era um titulo e
                    uma linha de texto, do mesmo tamanho de qualquer outra. */}
                <div style={{ fontSize: 52, lineHeight: 1, marginBottom: 12 }}>🚫</div>
                <h1 style={{ fontSize: 21, margin: '0 0 12px' }}>Cobrança cancelada</h1>
                <div style={{ display: 'flex', gap: 7, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <ChipF icone="💰">{moeda(fatura.valor)}</ChipF>
                  {fatura.numero && <ChipF icone="🧾">nº {fatura.numero}</ChipF>}
                </div>
                <p style={{ color: '#6e6e73', fontSize: 15, margin: '14px 0 0' }}>
                  Esta cobrança não está mais em aberto.
                </p>
                {empresa?.telefone && (
                  <p style={{ color: '#86868b', fontSize: 13, marginTop: 16 }}>
                    Em caso de dúvida, fale com {empresa.nome} pelo {empresa.telefone}.
                  </p>
                )}
              </div>
            ) : (
              <>
                <div style={{
                  textAlign: 'center', padding: '18px 0 4px',
                  borderTop: '1px solid #f0f0f2', marginTop: 14,
                }}>
                  <div style={{ fontSize: 14, color: '#6e6e73' }}>
                    Olá, {fatura.cliente_nome}. Valor a pagar:
                  </div>
                  <div style={{ fontSize: 38, fontWeight: 700, letterSpacing: -1, margin: '4px 0' }}>
                    {moeda(fatura.valor)}
                  </div>
                  {/* O prazo era uma linha de texto que so mudava de cor.
                      Em CHIP ele tem peso de selo — e atraso e a informacao
                      que muda o que a pessoa faz nos proximos minutos. */}
                  <div style={{ display: 'flex', gap: 7, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
                    {fatura.vencida
                      ? <ChipF cor="#FF3B30" fundo="rgba(255,59,48,0.12)" icone="⚠️">
                          Venceu em {dia(fatura.vencimento)} · {fatura.dias_de_atraso} dia(s) em atraso
                        </ChipF>
                      : <ChipF cor="#34C759" fundo="rgba(52,199,89,0.14)" icone="📅">
                          Vence em {dia(fatura.vencimento)}
                        </ChipF>}
                    {/* "3 de 12": sem isso o cliente vê doze cobranças do
                        mesmo valor e não sabe se são repetidas. */}
                    {fatura.total_parcelas > 1 && (
                      <ChipF icone="🔢">parcela {fatura.parcela} de {fatura.total_parcelas}</ChipF>
                    )}
                    {fatura.numero && <ChipF icone="🧾">nº {fatura.numero}</ChipF>}
                  </div>
                  {fatura.descricao && (
                    <div style={{ fontSize: 13, color: '#86868b', marginTop: 10, lineHeight: 1.5 }}>
                      {fatura.descricao}
                    </div>
                  )}
                </div>

                {fatura.pix_copia_e_cola && (
                  <BlocoPagar
                    icone="⚡"
                    titulo="Pagar com PIX"
                    cor="#34C759"
                    descricao="Aponte a câmera do aplicativo do banco, ou copie o código. Cai na hora."
                  >
                    {fatura.pix_imagem && (
                      <div style={{ textAlign: 'center', margin: '14px 0' }}>
                        <img
                          src={fonteDoQrCode(fatura.pix_imagem)}
                          alt="QR Code do PIX"
                          style={{ width: 200, height: 200, maxWidth: '100%' }}
                        />
                      </div>
                    )}
                    <div style={{
                      fontSize: 11, color: '#6e6e73', wordBreak: 'break-all',
                      background: '#f5f5f7', padding: 10, borderRadius: 8, marginTop: 10,
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    }}>
                      {fatura.pix_copia_e_cola}
                    </div>
                    <Copiar texto={fatura.pix_copia_e_cola} rotulo="📋 Copiar código PIX" />
                  </BlocoPagar>
                )}

                {(fatura.linha_digitavel || fatura.link_boleto) && (
                  <BlocoPagar
                    icone="🧾"
                    titulo="Boleto"
                    cor="#007AFF"
                    descricao="Pague no aplicativo do banco, em lotérica ou no caixa. Compensa em até 3 dias úteis."
                  >
                    {fatura.linha_digitavel && (
                      <>
                        <div style={{
                          fontSize: 13, letterSpacing: 0.4, marginTop: 8,
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          wordBreak: 'break-all',
                        }}>
                          {fatura.linha_digitavel}
                        </div>
                        <Copiar texto={fatura.linha_digitavel} rotulo="📋 Copiar linha digitável" />
                      </>
                    )}
                    {fatura.link_boleto && (
                      <a
                        href={fatura.link_boleto} target="_blank" rel="noreferrer"
                        style={{
                          display: 'block', textAlign: 'center', marginTop: 10,
                          padding: '13px 16px', borderRadius: 10, fontSize: 15, fontWeight: 600,
                          border: '1px solid #007AFF', color: '#007AFF', textDecoration: 'none',
                        }}
                      >
                        📄 Abrir boleto
                      </a>
                    )}
                  </BlocoPagar>
                )}

                {fatura.link_pagamento && (
                  <a
                    href={fatura.link_pagamento} target="_blank" rel="noreferrer"
                    style={{
                      display: 'block', textAlign: 'center', marginTop: 14,
                      padding: '14px 16px', borderRadius: 10, fontSize: 15, fontWeight: 600,
                      background: '#34C759', color: '#fff', textDecoration: 'none',
                    }}
                  >
                    💳 Outras formas de pagamento
                  </a>
                )}

                {/* Nenhum meio de pagamento chegou. Acontece quando a fatura foi
                    criada sem gateway (cobrança manual). Dizer isso é melhor que
                    mostrar uma página com valor e nenhum botão, que parece defeito. */}
                {!fatura.pix_copia_e_cola && !fatura.linha_digitavel
                  && !fatura.link_boleto && !fatura.link_pagamento && (
                  <div style={{
                    ...bloco, borderColor: '#FFE0B2', background: '#FFF9F0',
                    borderLeft: '4px solid #FF9500', paddingLeft: 16,
                  }}>
                    <div style={{ fontSize: 14, lineHeight: 1.6 }}>
                      <strong>⚠️ Esta cobrança ainda não tem PIX ou boleto emitido.</strong><br />
                      {empresa?.telefone
                        ? <> Fale com {empresa.nome} pelo <strong>{empresa.telefone}</strong> para combinar o pagamento.</>
                        : <> Entre em contato com {empresa?.nome || 'a empresa'} para combinar o pagamento.</>}
                    </div>
                  </div>
                )}

                <div style={{
                  marginTop: 20, paddingTop: 14, borderTop: '1px solid #f0f0f2',
                  fontSize: 12, color: '#86868b', textAlign: 'center', lineHeight: 1.6,
                }}>
                  Fatura nº {fatura.numero}
                  {empresa?.telefone && <> · Dúvidas: {empresa.telefone}</>}
                  {empresa?.email && <> · {empresa.email}</>}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
