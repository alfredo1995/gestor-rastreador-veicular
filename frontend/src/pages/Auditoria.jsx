/**
 * AUDITORIA — quem fez o que, e quando.
 *
 * A trilha nasceu junto desta tela de propósito. Uma tabela que só se consulta
 * por `psql` não é prestação de contas: é dado guardado. Este projeto já
 * repetiu o defeito de entregar rota sem tela vezes o bastante para o hábito
 * ter virado regra.
 *
 * O que a tela precisa dizer, e por isso está escrito nela e não só no código:
 * a trilha guarda o NOME do campo que mudou, nunca o valor. Quem abrir
 * esperando "de 90 para 120" precisa descobrir o limite aqui, e não depois de
 * meia hora procurando o filtro que mostraria isso.
 */

import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import PageSizeSelect, { lerPorPaginaSalvo, salvarPorPagina } from '../components/PageSizeSelect'
import { baixarCsv } from '../utils/planilha'
import { nomeDaAcao, nomeDoModulo, nomeDoPerfil } from '../utils/termosDaAuditoria'
import { paraCampoDeData } from '../utils/formatting'

/** Data e hora juntas: numa trilha, o minuto é metade da resposta. */
function quando(iso) {
  if (!iso) return '-'
  const d = new Date(iso)
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}

/**
 * Verde para o que aconteceu, vermelho para o que foi recusado.
 *
 * A distinção é o motivo de 401 e 403 entrarem na trilha: uma tentativa negada
 * é evento de segurança, e ela não pode ficar com a mesma cara de uma ação
 * bem-sucedida no meio da lista.
 */
function corDoStatus(s) {
  if (s >= 400) return '#FF3B30'
  return '#34C759'
}

/** Só a hora — o dia já está no cabeçalho do grupo. */
function hora(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

/**
 * Agrupa a página em DIAS, na ordem que ela veio (a API já devolve do mais
 * recente para o mais antigo). Linha do tempo lê melhor que lista corrida:
 * "o que aconteceu ontem" é a pergunta que se faz de verdade.
 */
function agruparPorDia(lista) {
  const dias = new Map()
  for (const l of lista) {
    const dia = l.criado_em ? new Date(l.criado_em).toLocaleDateString('pt-BR') : 'sem data'
    if (!dias.has(dia)) dias.set(dia, [])
    dias.get(dia).push(l)
  }
  return [...dias.entries()]
}

/**
 * A grade dos cartões: lado a lado, não uma faixa de largura cheia por ação.
 *
 * A tabela de sete colunas já tinha virado cartão — mas UM por faixa, e numa
 * trilha isso é pior que em qualquer outra tela: cada ação ocupa 1.200px de
 * largura para umas 400 de texto, e um dia comum tem CINQUENTA ações. A página
 * ficava com dez telas de rolagem e ninguém chegava ao pé do dia.
 *
 * Em grade cabem três por faixa, e o que se procura numa trilha — a linha
 * vermelha no meio das verdes — aparece no campo de visão em vez de depender de
 * rolar até ela.
 *
 * `auto-fill` e não `auto-fit`: um dia com UMA ação (o caso de quem filtra por
 * pessoa) teria o cartão esticado para a largura inteira com o `auto-fit`, que é
 * exatamente a faixa que esta grade existe para evitar.
 */
const GRADE = (min) => ({
  display: 'grid',
  gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`,
  gap: 10,
  // `stretch` + `height: 100%` no cartão: uma ação sem resumo nem campos é duas
  // linhas mais curta que a vizinha, e sem isso a faixa sai escalonada.
  alignItems: 'stretch',
})

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function Chip({ cor = 'blue', icone, children }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

function Etiqueta({ texto, cor }) {
  return (
    <span style={{
      display: 'inline-block', padding: '3px 10px', borderRadius: 999,
      background: `${cor}1A`, color: cor, fontWeight: 700, fontSize: 11,
      textTransform: 'uppercase', letterSpacing: 0.3, whiteSpace: 'nowrap',
    }}>{texto}</span>
  )
}

// O metodo HTTP em palavras. `POST` nao diz nada a quem nao programa.
const METODO = { GET: 'consulta', POST: 'envio', PUT: 'alteração', PATCH: 'alteração', DELETE: 'exclusão' }
// O codigo de link publico (assinatura de contrato, portal) nao sai da tela
// nem da planilha: e o segredo do link. Ver utils/termosDaAuditoria.js.
const semCodigo = (rota) => String(rota ?? '').replace(/\/[0-9a-f]{16,}(?=\/|$)/gi, '/…')

const COLUNAS_CSV = [
  { chave: 'criado_em', rotulo: 'Quando', formatar: (v) => quando(v) },
  { chave: 'usuario_nome', rotulo: 'Quem' },
  { chave: 'perfil', rotulo: 'Perfil', formatar: (v) => nomeDoPerfil(v) },
  { chave: 'acao', rotulo: 'Ação', formatar: (v) => nomeDaAcao(v) },
  { chave: 'entidade', rotulo: 'Onde', formatar: (v) => nomeDoModulo(v) },
  { chave: 'registro_id', rotulo: 'Registro' },
  { chave: 'campos', rotulo: 'Campos enviados' },
  { chave: 'resumo', rotulo: 'Resumo' },
  { chave: 'metodo', rotulo: 'Tipo', formatar: (v) => METODO[v] ?? v },
  { chave: 'rota', rotulo: 'Endereço', formatar: (v) => semCodigo(v) },
  { chave: 'status_http', rotulo: 'Status' },
  { chave: 'ip', rotulo: 'IP' },
]

const FILTROS_VAZIOS = {
  entidade: '', acao: '', usuario_id: '', de: '', ate: '', search: '',
}

export default function Auditoria() {
  const [filtros, setFiltros] = useState(FILTROS_VAZIOS)
  const [opcoes, setOpcoes] = useState({ entidades: [], acoes: [], usuarios: [] })
  const [items, setItems] = useState([])
  const [meta, setMeta] = useState(null)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(lerPorPaginaSalvo())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  /**
   * A história de UM registro — `GET /auditoria/:entidade/:registroId`.
   *
   * A rota existia e nenhuma tela a chamava (achada em 25/08/2026 pela própria
   * guarda de contrato de rotas). É a que responde a pergunta que se faz de
   * verdade: não "o que aconteceu hoje", mas "o que aconteceu com ESTE
   * cliente / ESTA fatura", que é como a reclamação chega.
   *
   * Ela junta as duas tabelas que a trilha não unifica: `trilha_de_auditoria`
   * (quem fez o quê) e `motivos_de_acao` (por que inativou/excluiu). Ver a
   * seção "o que existia, e por que nenhum dos dois era uma trilha" no
   * histórico do projeto.
   */
  const [ficha, setFicha] = useState(null)
  const [carregandoFicha, setCarregandoFicha] = useState(false)

  const parametros = useCallback(() => {
    const p = { page, per_page: perPage }
    for (const [k, v] of Object.entries(filtros)) if (v !== '') p[k] = v
    return p
  }, [filtros, page, perPage])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const r = await api.get('/auditoria', { params: parametros() })
      setItems(r.data.data || [])
      setMeta(r.data.meta || null)
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro')
    } finally { setLoading(false) }
  }, [parametros])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    api.get('/auditoria/filtros')
      .then((r) => setOpcoes(r.data.data))
      // Filtro é conveniência: sem as opções a lista continua servindo, e um
      // erro aqui não pode esconder a trilha.
      .catch(() => {})
  }, [])

  async function abrirFicha(linha) {
    if (!linha.entidade || !linha.registro_id) return
    setCarregandoFicha(true)
    setFicha({ entidade: linha.entidade, registro_id: linha.registro_id, acoes: [], motivos: [] })
    try {
      const r = await api.get(`/auditoria/${encodeURIComponent(linha.entidade)}/${encodeURIComponent(linha.registro_id)}`)
      setFicha(r.data.data)
    } catch (err) {
      setFicha({ erro: err.response?.data?.message || 'Não foi possível abrir o registro.' })
    } finally {
      setCarregandoFicha(false)
    }
  }

  function mudar(campo, valor) {
    setPage(1)
    setFiltros((f) => ({ ...f, [campo]: valor }))
  }

  /**
   * Exporta o que ESTÁ NA TELA, e o botão diz isso.
   *
   * Baixar a trilha inteira em silêncio seria uma consulta sem teto num
   * histórico que só cresce. Quem quer o período fechado escolhe o período e
   * o tamanho da página — a escolha fica visível, em vez de virar surpresa.
   */
  function exportar() {
    baixarCsv('auditoria', COLUNAS_CSV, items)
  }

  const ultimaPagina = meta?.last_page ?? 1
  // Tentativa negada é evento de SEGURANÇA, e é o que se procura numa trilha.
  const negadasNaPagina = items.filter((l) => l.status_http >= 400).length
  const temFiltro = Object.values(filtros).some((v) => v !== '')

  return (
    <div>
      <PageHeader
        title="Auditoria"
        subtitle="Quem fez o que, e quando"
        icon="🔎"
        color="red"
        right={
          <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={exportar} disabled={!items.length}
            style={{ whiteSpace: 'nowrap' }}>
            📊 Exportar esta página
          </button>
        }
      />

      {/* O retrato antes da lista: quantas ações o filtro alcança e quantas
          foram NEGADAS. O "nesta página" é literal — a API devolve o total do
          filtro, mas as negadas só dá para contar no que veio, e prometer um
          número que não se mediu é pior que não mostrar número nenhum. */}
      {!loading && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          <Chip cor="blue" icone="📋">{(meta?.total ?? items.length).toLocaleString('pt-BR')} ação(ões) no filtro</Chip>
          {negadasNaPagina > 0
            ? <Chip cor="orange" icone="⛔">{negadasNaPagina} negada(s) nesta página</Chip>
            : <Chip cor="green" icone="✅">nenhuma negada nesta página</Chip>}
        </div>
      )}

      {/* A história de UM registro, em MODAL.
          Antes era um painel no TOPO da página: quem clicava no "#12" de uma
          linha lá embaixo não via resposta nenhuma e concluía que o link
          estava morto. O modal aparece onde a pessoa está olhando. */}
      {ficha && (
        <div className="ios-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setFicha(null) }}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
            <div className="ios-modal-header">
              <span style={{ width: 70 }} />
              <h2>🔎 {nomeDoModulo(ficha.entidade)} #{ficha.registro_id}</h2>
              <button className="ios-btn ios-btn-plain" onClick={() => setFicha(null)}>Fechar</button>
            </div>
            <div className="ios-modal-body">
              {carregandoFicha && (
                <div className="ios-loading"><div className="ios-spinner" /></div>
              )}

              {ficha.erro ? (
                <div className="ios-card" style={{ padding: 14, borderLeft: '4px solid #FF3B30', color: '#FF3B30' }}>{ficha.erro}</div>
              ) : (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                    <Chip cor="blue" icone="📋">{(ficha.acoes ?? []).length} ação(ões)</Chip>
                    <Chip cor="orange" icone="📝">{(ficha.motivos ?? []).length} motivo(s)</Chip>
                  </div>

                  {(ficha.acoes ?? []).length === 0 && (ficha.motivos ?? []).length === 0 && !carregandoFicha && (
                    <div style={{ textAlign: 'center', padding: '24px 12px' }}>
                      <div style={{ fontSize: 38, marginBottom: 8 }}>🗒️</div>
                      <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>Nada registrado para este registro ainda.</div>
                    </div>
                  )}

                  {/* Ações e motivos na MESMA grade, e não duas listas: eles são
                      a história de um registro em ordem, e separá-los em dois
                      blocos empilhados é o que a ficha já fazia. 250px dá duas
                      colunas na largura do modal (620px) e uma no celular. */}
                  <div style={GRADE(250)}>
                  {(ficha.acoes ?? []).map((a) => (
                    <div key={`a${a.id}`} className="ios-card" style={{
                      padding: 12, paddingLeft: 14, height: '100%', boxSizing: 'border-box',
                      borderLeft: `4px solid ${corDoStatus(a.status_http)}`,
                    }}>
                      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{nomeDaAcao(a.acao)}</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <Chip cor="gray" icone="🕐">{quando(a.criado_em)}</Chip>
                        <Chip cor="blue" icone="👤">{a.usuario_nome || 'sem sessão'}</Chip>
                      </div>
                      {a.campos && (
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6 }}>
                          <span style={{ color: 'var(--color-text-tertiary)' }}>Campos enviados: </span>{a.campos}
                        </div>
                      )}
                    </div>
                  ))}

                  {(ficha.motivos ?? []).map((m) => (
                    <div key={`m${m.id}`} className="ios-card" style={{
                      padding: 12, paddingLeft: 14, height: '100%', boxSizing: 'border-box',
                      borderLeft: '4px solid var(--color-orange)',
                    }}>
                      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                        📝 Motivo: {m.motivo_tipo || m.motivo || '—'}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <Chip cor="gray" icone="🕐">{quando(m.criado_em ?? m.created_at)}</Chip>
                      </div>
                      {m.motivo_detalhe && (
                        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 6 }}>{m.motivo_detalhe}</div>
                      )}
                    </div>
                  ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="ios-card" style={{ padding: 14, marginBottom: 16, borderLeft: '4px solid #FF3B30' }}>
          <div style={{ color: '#FF3B30', fontWeight: 600 }}>⚠️ {error}</div>
        </div>
      )}

      {/* Filtros numa SEÇÃO, com a quantidade do que está filtrado à vista.
          Eram seis caixas soltas num cartão sem título: num histórico que só
          cresce, quem abre não sabia se estava vendo tudo ou um recorte. */}
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 15 }}>🔎</span>Filtrar
        {temFiltro && (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 5,
            padding: '2px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700,
            color: 'var(--color-orange)', background: 'rgba(255,149,0,0.14)',
            textTransform: 'none', letterSpacing: 0,
          }}>filtro ativo</span>
        )}
      </div>

      <div className="ios-card" style={{
        padding: 14, marginBottom: 18,
        display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center',
        borderLeft: `4px solid ${temFiltro ? 'var(--color-orange)' : 'var(--color-text-tertiary)'}`,
      }}>
        <input className="ios-input" style={{ flex: '1 1 220px', minWidth: 180 }}
          placeholder="🔍 Buscar por pessoa, rota ou resumo"
          value={filtros.search} onChange={(e) => mudar('search', e.target.value)} />

        <select className="ios-input" style={{ flex: '1 1 190px', minWidth: 175 }} value={filtros.entidade} onChange={(e) => mudar('entidade', e.target.value)}>
          <option value="">📦 Todos os módulos</option>
          {opcoes.entidades.map((e) => (
            <option key={e.valor} value={e.valor}>{nomeDoModulo(e.valor)} ({e.total})</option>
          ))}
        </select>

        <select className="ios-input" style={{ flex: '1 1 190px', minWidth: 175 }} value={filtros.acao} onChange={(e) => mudar('acao', e.target.value)}>
          <option value="">⚙️ Todas as ações</option>
          {opcoes.acoes.map((a) => (
            <option key={a.valor} value={a.valor}>{nomeDaAcao(a.valor)} ({a.total})</option>
          ))}
        </select>

        <select className="ios-input" style={{ flex: '1 1 190px', minWidth: 175 }} value={filtros.usuario_id} onChange={(e) => mudar('usuario_id', e.target.value)}>
          <option value="">👤 Qualquer pessoa</option>
          {opcoes.usuarios.filter((u) => u.id).map((u) => (
            <option key={u.id} value={u.id}>{u.nome || `usuário ${u.id}`} ({u.total})</option>
          ))}
        </select>

        <input type="date" className="ios-input" style={{ flex: '1 1 150px', minWidth: 140 }} value={paraCampoDeData(filtros.de)} onChange={(e) => mudar('de', e.target.value)} title="De" />
        <input type="date" className="ios-input" style={{ flex: '1 1 150px', minWidth: 140 }} value={paraCampoDeData(filtros.ate)} onChange={(e) => mudar('ate', e.target.value)} title="Até" />

        {/* Só aparece quando há o que limpar: botão permanentemente inerte
            ensina que botão nesta tela não faz nada. */}
        {temFiltro && (
          <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => { setPage(1); setFiltros(FILTROS_VAZIOS) }}>
            ✖ Limpar filtros
          </button>
        )}
      </div>

      {loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : items.length === 0 ? (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🔎</div>
          <div className="ios-empty-title">Nenhuma ação com esses filtros</div>
          <div className="ios-empty-text">Limpe os filtros ou escolha outro período para ver o que foi feito no sistema.</div>
        </div>
      ) : (
        <div>
          {/* Linha do tempo: um cabeçalho por DIA e um cartão por ação, com
              borda verde (aconteceu) ou vermelha (foi recusada). A tabela
              antiga tinha sete colunas e rolava para o lado — "campos
              enviados" e "resumo", que são a resposta, ficavam fora da tela. */}
          {agruparPorDia(items).map(([dia, doDia]) => (
            <div key={dia} style={{ marginBottom: 18 }}>
              <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontSize: 15 }}>📅</span>{dia}
                <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0, color: 'var(--color-text-tertiary)' }}>
                  · {doDia.length} ação(ões)
                </span>
              </div>

              {/* 340px: o cartão de ação leva o nome da ação, quatro ou cinco
                  pílulas (hora, pessoa, perfil, registro, IP) e até duas linhas
                  de texto. Abaixo disso o IP caía sozinho numa terceira linha de
                  pílulas e o cartão crescia em todos os dias de uma vez. */}
              <div style={GRADE(340)}>
              {doDia.map((l) => {
                const negado = l.status_http >= 400
                return (
                  <div key={l.id} className="ios-card" style={{
                    padding: 14, paddingLeft: 16, height: '100%', boxSizing: 'border-box',
                    borderLeft: `4px solid ${corDoStatus(l.status_http)}`,
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                      <span style={{ fontWeight: 700, fontSize: 15 }}>{nomeDaAcao(l.acao)}</span>
                      <span style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>em {nomeDoModulo(l.entidade)}</span>
                      {negado && <Etiqueta texto={`negado ${l.status_http}`} cor="#FF3B30" />}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 8 }}>
                      <Chip cor="gray" icone="🕐">{hora(l.criado_em)}</Chip>
                      <Chip cor="blue" icone="👤">{l.usuario_nome || '—'}</Chip>
                      <Chip cor="purple" icone="🔑">{nomeDoPerfil(l.perfil)}</Chip>
                      {/* Só vira link quando HÁ registro: linha de login negado
                          não tem id, e um link morto ali ensina a não clicar. */}
                      {l.registro_id ? (
                        <button className="ios-btn" onClick={() => abrirFicha(l)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999, fontWeight: 600,
                            color: 'var(--color-blue)', background: 'rgba(0,122,255,0.10)',
                            border: 'none', cursor: 'pointer' }}>🔗 #{l.registro_id}</button>
                      ) : (
                        <Chip cor="gray" icone="↔️">{METODO[l.metodo] ?? l.metodo}</Chip>
                      )}
                      {l.ip && <Chip cor="gray" icone="🌐">{l.ip}</Chip>}
                    </div>

                    {l.resumo && (
                      <div style={{ fontSize: 13, marginBottom: 4 }}>{l.resumo}</div>
                    )}
                    {/* A trilha guarda o NOME do campo que mudou, nunca o valor:
                        quem abrir esperando "de 90 para 120" precisa ver aqui
                        que só os nomes existem. */}
                    {l.campos && (
                      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                        <span style={{ color: 'var(--color-text-tertiary)' }}>Campos enviados: </span>{l.campos}
                      </div>
                    )}
                  </div>
                )
              })}
              </div>
            </div>
          ))}

          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 12, flexWrap: 'wrap', marginTop: 14,
          }}>
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
              {meta?.from ?? 0}-{meta?.to ?? 0} de {meta?.total ?? 0}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <PageSizeSelect
                value={perPage}
                onChange={(n) => { salvarPorPagina(n); setPerPage(n); setPage(1) }}
              />
              <button className="ios-btn ios-btn-secondary" disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}>Anterior</button>
              <span style={{ fontSize: 13 }}>{page} / {ultimaPagina}</span>
              <button className="ios-btn ios-btn-secondary" disabled={page >= ultimaPagina}
                onClick={() => setPage((p) => p + 1)}>Próxima</button>
            </div>
          </div>
        </div>
      )}

      {/* Foi do TOPO para cá. Era um parágrafo de seis linhas antes de
          qualquer conteúdo: no celular, quem abria a trilha via meia tela de
          texto antes da primeira ação. Explicação se lê uma vez; a trilha se
          lê todo dia. */}
      <div className="ios-list-header" style={{ padding: '18px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>📖</span>O que esta trilha guarda
      </div>
      <div className="ios-card" style={{ padding: 16, fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
        Ela registra <strong>quem</strong>, <strong>quando</strong>, <strong>em qual registro</strong> e
        {' '}<strong>quais campos</strong> foram enviados — nunca o conteúdo deles. É o que impede a trilha de
        virar uma segunda cópia do cadastro e um depósito de senha em texto puro. Por isso ela não mostra o
        valor anterior de um campo.
        <br /><br />
        Leitura não entra (só ação que muda dado). Tentativa de acesso <strong>negada</strong> entra, em
        vermelho — a de login aparece sem empresa, porque antes da senha conferir o sistema não sabe de quem é.
      </div>
    </div>
  )
}
