/**
 * NPS — o painel da pesquisa que sai sozinha quando uma OS é concluída.
 *
 * ─── O que esta tela responde, nesta ordem ───────────────────────────
 *   1. a nota do período está boa?        (o score, grande, com a faixa escrita)
 *   2. de onde ela vem?                   (promotores / neutros / detratores)
 *   3. quem respondeu o quê?              (um cartão por resposta)
 *   4. e quem AINDA NÃO respondeu?        (pendente é a maior parte, sempre)
 *
 * ─── O amarelo que ninguém via (01/10/2026) ──────────────────────────
 * O selo "Neutro" usava `#FFCC00` como COR DE TEXTO sobre um fundo de 10% da
 * própria cor. Medido: contraste de **1,44** no tema claro — ilegível (as
 * outras faixas ficam em ~2,0, que é o padrão do painel). No tema escuro dava
 * 8,98, e era por isso que passava: quem desenhou olhou no escuro.
 *
 * Agora neutro usa o laranja do sistema, que é a cor de ATENÇÃO em todas as
 * outras telas — e neutro é exatamente isso: cliente satisfeito que não
 * recomenda. O amarelo sobreviveu só na BARRA do gráfico, onde é área cheia e
 * grande, não texto.
 */

import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import T from '../components/Term'
import { dataDoInstanteBr } from '../utils/formatting'

const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')

/**
 * As três faixas do NPS, cada uma com cor, ícone e a explicação em uma linha.
 *
 * `barra` é separado de `cor` só para o neutro: amarelo preenchendo uma coluna
 * do gráfico funciona; amarelo escrevendo "Neutro" não (ver o cabeçalho).
 */
const FAIXAS = {
  promotor: { cor: '#34C759', barra: '#34C759', icone: '😀', rotulo: 'Promotor', plural: 'Promotores', faixa: '9-10', explica: 'Recomenda a empresa por vontade própria.' },
  neutro:   { cor: '#FF9500', barra: '#FFCC00', icone: '😐', rotulo: 'Neutro',   plural: 'Neutros',    faixa: '7-8',  explica: 'Está satisfeito, mas não recomenda.' },
  detrator: { cor: '#FF3B30', barra: '#FF3B30', icone: '😠', rotulo: 'Detrator', plural: 'Detratores', faixa: '0-6',  explica: 'Insatisfeito. É quem fala mal se perguntarem.' },
  pendente: { cor: '#8E8E93', barra: '#8E8E93', icone: '⏳', rotulo: 'Pendente', plural: 'Pendentes',  faixa: '—',    explica: 'A pesquisa saiu e o cliente ainda não respondeu.' },
}

function faixaDaNota(n) {
  if (n == null) return FAIXAS.pendente
  if (n >= 9) return FAIXAS.promotor
  if (n >= 7) return FAIXAS.neutro
  return FAIXAS.detrator
}

/** Cabeçalho de seção, no padrão do painel: ícone + título acima da caixa. */
function Secao({ icone, titulo, descricao, acao }) {
  return (
    <div className="ios-list-header" style={{
      padding: '4px 2px 8px', display: 'flex', alignItems: 'flex-start',
      gap: 8, flexWrap: 'wrap', justifyContent: 'space-between',
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: '1 1 220px', minWidth: 0 }}>
        <span style={{ fontSize: 16, lineHeight: 1.2 }} aria-hidden="true">{icone}</span>
        <span style={{ minWidth: 0 }}>
          {titulo}
          {descricao && (
            <span style={{
              display: 'block', marginTop: 3, fontSize: 12, fontWeight: 400,
              textTransform: 'none', letterSpacing: 0, lineHeight: 1.45,
              color: 'var(--color-text-secondary)',
            }}>{descricao}</span>
          )}
        </span>
      </div>
      {acao}
    </div>
  )
}

function Chip({ icone, children, cor, fundo, title }) {
  return (
    <span title={title} style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999,
      fontSize: 12, fontWeight: 600, lineHeight: 1.4,
      color: cor ?? 'var(--color-text-secondary)',
      background: fundo ?? 'var(--color-surface-tertiary)',
    }}>
      {icone && <span aria-hidden="true">{icone}</span>}
      {children}
    </span>
  )
}

/**
 * Um número do período. Ganhou ÍCONE e borda na cor: eram seis caixas brancas
 * com um rótulo em maiúsculas e um número, e nada separava "80% de promotores"
 * (ótimo) de "80% de detratores" (desastre) a não ser ler o rótulo inteiro.
 */
function Kpi({ icone, label, value, sublabel, cor, grande }) {
  return (
    <div className="ios-card" style={{
      textAlign: 'center', padding: grande ? '20px 16px' : '14px 14px',
      borderLeft: `4px solid ${cor ?? 'var(--color-text-tertiary)'}`,
    }}>
      <div style={{ fontSize: grande ? 26 : 22, lineHeight: 1, marginBottom: 6 }} aria-hidden="true">{icone}</div>
      <div style={{
        fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)',
        textTransform: 'uppercase', letterSpacing: 0.4,
      }}>{label}</div>
      <div style={{
        fontSize: grande ? 32 : 24, fontWeight: 700, marginTop: 5,
        color: cor ?? 'var(--color-text-primary)', fontVariantNumeric: 'tabular-nums',
      }}>{value}</div>
      {sublabel && (
        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4, lineHeight: 1.4 }}>
          {sublabel}
        </div>
      )}
    </div>
  )
}

function SeloDaNota({ n }) {
  const f = faixaDaNota(n)
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '4px 12px', borderRadius: 999,
      background: `${f.cor}1F`, color: f.cor,
      fontWeight: 700, fontSize: 13,
    }}>
      <span aria-hidden="true">{f.icone}</span>
      <strong style={{ fontSize: 16 }}>{n ?? '—'}</strong>
      <span style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.3 }}>{f.rotulo}</span>
    </span>
  )
}

export default function Nps() {
  const [meses, setMeses] = useState(3)
  const [stats, setStats] = useState(null)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [s, l] = await Promise.all([
        api.get('/nps/stats', { params: { meses } }),
        api.get('/nps', { params: { limit: 100 } }),
      ])
      setStats(s.data.data)
      setItems(l.data.data || [])
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro')
    } finally { setLoading(false) }
  }, [meses])

  useEffect(() => { load() }, [load])

  const score = stats?.nps_score ?? 0
  // O backend manda uma casa decimal (`Math.round(... * 1000) / 10`), e o
  // numero saia com PONTO num painel inteiro em portugues: "33.3".
  const scoreTexto = Number(score).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  const scoreCor = score >= 50 ? '#34C759' : score >= 0 ? '#FF9500' : '#FF3B30'
  const scoreIcone = score >= 75 ? '🏆' : score >= 50 ? '👍' : score >= 0 ? '😐' : '⚠️'
  const scoreCategoria = score >= 75 ? 'Excelente' : score >= 50 ? 'Bom' : score >= 0 ? 'Regular' : 'Ruim'

  const respondidos = Number(stats?.respondidos ?? 0)
  const pct = (n) => (respondidos > 0 ? Math.round((Number(n ?? 0) / respondidos) * 100) : 0)

  // Nenhuma pesquisa NEM enviada é diferente de "enviei e ninguém respondeu":
  // na primeira não há o que cobrar de ninguém, na segunda há.
  const nadaEnviado = !!stats && respondidos === 0 && Number(stats.pendentes ?? 0) === 0

  return (
    <div>
      <PageHeader
        title={<T term="NPS">NPS</T>}
        subtitle={<><T term="NPS">Net Promoter Score</T> · a pesquisa que sai sozinha ao concluir uma <T term="OS">OS</T></>}
        icon="⭐"
        color="purple"
        right={
          <select
            className="ios-input"
            value={meses}
            onChange={(e) => setMeses(Number(e.target.value))}
            style={{ minWidth: 160 }}
          >
            <option value={1}>Último mês</option>
            <option value={3}>Últimos 3 meses</option>
            <option value={6}>Últimos 6 meses</option>
            <option value={12}>Últimos 12 meses</option>
          </select>
        }
      />

      {error && (
        <div className="ios-card" style={{
          padding: 14, marginBottom: 16, borderLeft: '4px solid var(--color-red)',
          color: 'var(--color-red)', fontWeight: 600,
        }}>⚠️ {error}</div>
      )}

      {loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : nadaEnviado ? (
        /* Empresa que ainda não concluiu OS nenhuma: a tela inteira de KPIs
           zerados não diz nada a quem está começando, e parece defeito. */
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>⭐</div>
          <div className="ios-empty-title">Nenhuma pesquisa enviada ainda</div>
          <div className="ios-empty-text">
            A pesquisa sai <strong>sozinha</strong>: ao concluir uma ordem de serviço, o cliente
            {' '}recebe por WhatsApp um link único com uma pergunta só — de 0 a 10, o quanto ele
            {' '}recomendaria a empresa. A resposta cai aqui. Nada para configurar.
          </div>
        </div>
      ) : stats && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>

          <Secao
            icone="📊"
            titulo="O retrato do período"
            descricao="O score vai de −100 a +100, e não é média: é a diferença entre quem recomenda e quem reclama."
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 18 }}>
            <Kpi grande icone={scoreIcone} label={<T term="NPS">NPS Score</T>} value={scoreTexto} sublabel={scoreCategoria} cor={scoreCor} />
            <Kpi grande icone="⭐" label="Nota média"
              value={Number(stats.nota_media ?? 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
              sublabel={`de ${fmtNum(respondidos)} ${respondidos === 1 ? 'resposta' : 'respostas'}`} cor="#5856D6" />
            <Kpi grande icone="⏳" label="Pendentes" value={fmtNum(stats.pendentes)}
              sublabel="enviadas, sem resposta" cor="#FF9500" />
          </div>

          <Secao
            icone="🙂"
            titulo="De onde vem a nota"
            descricao="Só promotores e detratores entram na conta — o neutro não soma nem subtrai."
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 18 }}>
            {[
              { k: 'promotor', qtd: stats.promotores },
              { k: 'neutro',   qtd: stats.neutros },
              { k: 'detrator', qtd: stats.detratores },
            ].map(({ k, qtd }) => {
              const f = FAIXAS[k]
              return (
                <Kpi
                  key={k}
                  icone={f.icone}
                  label={`${f.plural} ${f.faixa}`}
                  value={fmtNum(qtd)}
                  sublabel={`${pct(qtd)}% · ${f.explica}`}
                  cor={f.cor}
                />
              )
            })}
          </div>

          {stats.distribuicao && stats.distribuicao.length > 0 && (
            <>
              <Secao
                icone="📈"
                titulo="Nota por nota"
                descricao="Onde as respostas se concentram. Cinco notas 8 e cinco notas 10 dão médias parecidas e significam coisas diferentes."
              />
              <div className="ios-card" style={{ padding: 18, marginBottom: 18 }}>
                <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', height: 120 }}>
                  {Array.from({ length: 11 }, (_, i) => {
                    const achado = stats.distribuicao.find((d) => d.nota === i)
                    const qtd = achado ? Number(achado.qtd) : 0
                    const max = Math.max(...stats.distribuicao.map((d) => Number(d.qtd)), 1)
                    const altura = (qtd / max) * 100
                    const f = faixaDaNota(i)
                    return (
                      <div key={i} style={{
                        flex: 1, display: 'flex', flexDirection: 'column',
                        alignItems: 'center', justifyContent: 'flex-end', gap: 4, height: '100%',
                      }}>
                        {/* A quantidade ESCRITA em cima da barra. Estava só no
                            `title`, que no toque não existe — mesmo defeito que
                            já tinha escondido o motivo do descarte em outra
                            tela. Num celular o gráfico era mudo. */}
                        <span style={{
                          fontSize: 10, fontWeight: 700, lineHeight: 1,
                          color: qtd > 0 ? f.cor : 'var(--color-text-tertiary)',
                        }}>{qtd > 0 ? qtd : ''}</span>
                        <div
                          title={`Nota ${i}: ${qtd} ${qtd === 1 ? 'resposta' : 'respostas'}`}
                          style={{
                            width: '100%', height: `${altura}%`, background: f.barra,
                            borderRadius: '4px 4px 0 0', minHeight: qtd > 0 ? 4 : 0,
                          }}
                        />
                        <span style={{ fontSize: 10, color: 'var(--color-text-secondary)', fontWeight: 600 }}>{i}</span>
                      </div>
                    )
                  })}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 14 }}>
                  {['detrator', 'neutro', 'promotor'].map((k) => (
                    <Chip key={k} icone={FAIXAS[k].icone} cor={FAIXAS[k].cor} fundo={`${FAIXAS[k].cor}1A`}>
                      {FAIXAS[k].rotulo} {FAIXAS[k].faixa}
                    </Chip>
                  ))}
                </div>
              </div>
            </>
          )}

          <Secao
            icone="💬"
            titulo="Respostas recentes"
            descricao={items.length > 0 ? `${items.length} ${items.length === 1 ? 'pesquisa' : 'pesquisas'}, da mais recente para a mais antiga.` : undefined}
          />
          {items.length === 0 ? (
            <div className="ios-empty" style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>⭐</div>
              <div className="ios-empty-title">Nenhuma pesquisa ainda</div>
              <div className="ios-empty-text">
                Elas são geradas sozinhas ao concluir uma ordem de serviço.
              </div>
            </div>
          ) : (
            /* GRADE de cartões: a resposta de uma pesquisa é um nome, uma nota,
               às vezes um comentário de uma linha e três chips. Em faixa de
               largura cheia isso ocupava o terço da esquerda e cem pesquisas
               viravam uma rolagem sem fim; lado a lado cabem três por faixa, e
               o que se quer dali — varrer as notas procurando um detrator —
               passa a caber na tela. Mesmo desenho de Clientes e Indicações.
               O `min(340px, 100%)` deixa a faixa encolher abaixo de 340px —
               sem ele a página rola de lado no celular. */
            <div style={{
              marginBottom: 18, display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))', gap: 12,
            }}>
              {items.map((it) => {
                const f = faixaDaNota(it.nota)
                const respondeu = it.nota != null
                return (
                  /* Um cartão por resposta, com a borda na cor da faixa. O
                     rodapé era uma linha cinza de 11px com tudo junto —
                     "Respondido 12/09" e "✓ WhatsApp enviado" tinham o mesmo
                     peso, e a segunda é a que explica por que a primeira não
                     veio. */
                  <div key={it.id} className="ios-card" style={{
                    padding: 14, paddingLeft: 16,
                    borderLeft: `4px solid ${f.cor}`,
                    // Altura igual para a faixa toda: resposta COM comentário
                    // faz um cartão alto e resposta sem comentário um baixo, e
                    // numa grade isso sai escalonado. A coluna de flex é o que
                    // deixa a linha de chips descer para o pé (`marginTop:auto`),
                    // alinhada com a dos vizinhos.
                    height: '100%', boxSizing: 'border-box',
                    display: 'flex', flexDirection: 'column',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                      <span style={{
                        // `flex: 1 1 0` e não o `auto` implícito: num
                        // contêiner com `flexWrap`, quem decide a quebra é o
                        // tamanho HIPOTÉTICO do item, medido ANTES do encolher.
                        // Com base `auto`, um nome de 60 caracteres pede a
                        // largura inteira, vai sozinho para a sua linha e
                        // empurra o selo da nota para a de baixo. Com base 0 ele
                        // encolhe e corta com reticências, e o selo — que é a
                        // informação que se varre com o olho — fica na linha do
                        // nome em todos os cartões da faixa.
                        flex: '1 1 0', minWidth: 0,
                        fontWeight: 700, fontSize: 15,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }} title={it.client_nome ?? undefined}>{it.client_nome ?? 'Cliente não identificado'}</span>
                      <SeloDaNota n={it.nota} />
                    </div>

                    {it.comentario && (
                      <div style={{
                        fontSize: 14, lineHeight: 1.5, marginBottom: 10,
                        padding: '8px 12px', borderRadius: 10,
                        background: 'var(--color-surface-tertiary)',
                        fontStyle: 'italic',
                      }}>“{it.comentario}”</div>
                    )}

                    {/* Os chips são o RODAPÉ do cartão: `marginTop: auto` os
                        cola no pé, para que a mesma informação ("respondeu",
                        "link não saiu") fique na mesma altura em todos os
                        cartões da faixa. */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto' }}>
                      {/* O numero ja vem com o prefixo (`OS-000001`), e a
                          tela escrevia "OS" de novo na frente: "OS OS-000001". */}
                      {it.numero_os && (
                        <Chip icone="🧾" title="Ordem de serviço que gerou a pesquisa">
                          {/^OS/i.test(String(it.numero_os)) ? it.numero_os : `OS ${it.numero_os}`}
                        </Chip>
                      )}
                      {respondeu
                        ? <Chip icone="✅" cor="#34C759" fundo="rgba(52,199,89,0.14)">Respondeu {dataDoInstanteBr(it.respondido_em)}</Chip>
                        : <Chip icone="⏳" cor="#FF9500" fundo="rgba(255,149,0,0.14)">Aguardando resposta</Chip>}
                      {/* WhatsApp NÃO enviado explica a pendência: sem o link
                          o cliente nunca teve como responder, e cobrar dele
                          seria cobrar o que ninguém mandou. */}
                      {it.whatsapp_enviado
                        ? <Chip icone="💬" cor="#25D366" fundo="rgba(37,211,102,0.14)">Link enviado</Chip>
                        : <Chip icone="⚠️" cor="#FF3B30" fundo="rgba(255,59,48,0.12)" title="O cliente não recebeu o link">WhatsApp não saiu</Chip>}
                      {it.created_at && <Chip icone="📅" title="Quando a pesquisa foi criada">Criada {dataDoInstanteBr(it.created_at)}</Chip>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <Secao icone="❓" titulo={<>Como funciona o <T term="NPS">NPS</T></>} />
          <div className="ios-card" style={{ padding: 18, display: 'grid', gap: 14 }}>
            {/* Era um parágrafo corrido de 12px separado por <br /><br />: três
                assuntos diferentes com a mesma cara, no fim da página. */}
            <div>
              <div style={{ fontWeight: 650, fontSize: 14, marginBottom: 4 }}>🗣️ A pergunta</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                Uma só: <em>“De 0 a 10, o quanto você recomendaria nossa empresa?”</em>
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 650, fontSize: 14, marginBottom: 6 }}>🙂 As três faixas</div>
              <div style={{ display: 'grid', gap: 6 }}>
                {['promotor', 'neutro', 'detrator'].map((k) => (
                  <div key={k} style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 13 }}>
                    <Chip icone={FAIXAS[k].icone} cor={FAIXAS[k].cor} fundo={`${FAIXAS[k].cor}1A`}>
                      {FAIXAS[k].rotulo} {FAIXAS[k].faixa}
                    </Chip>
                    <span style={{ color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>{FAIXAS[k].explica}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 650, fontSize: 14, marginBottom: 6 }}>🧮 A conta</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                <T term="NPS" /> = % de promotores − % de detratores. O neutro fica de fora da
                {' '}conta, mas ocupa lugar na base — é por isso que uma empresa só de notas 8
                {' '}fica com score <strong>zero</strong>.
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                <Chip icone="🏆" cor="#34C759" fundo="rgba(52,199,89,0.14)">75 ou mais: excelente</Chip>
                <Chip icone="👍" cor="#34C759" fundo="rgba(52,199,89,0.14)">50 a 74: bom</Chip>
                <Chip icone="😐" cor="#FF9500" fundo="rgba(255,149,0,0.14)">0 a 49: regular</Chip>
                <Chip icone="⚠️" cor="#FF3B30" fundo="rgba(255,59,48,0.12)">abaixo de 0: ruim</Chip>
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 650, fontSize: 14, marginBottom: 4 }}>⚙️ Quem dispara</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                O sistema, sozinho: ao concluir uma <T term="OS" /> — no painel ou no app do
                {' '}instalador — o cliente recebe um link único por WhatsApp. A resposta volta
                {' '}para esta tela. Se o chip <strong>WhatsApp não saiu</strong> aparecer num
                {' '}cartão, o link nunca chegou, e a pendência não é do cliente.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
