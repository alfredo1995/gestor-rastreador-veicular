/**
 * Relatórios do mês (financeiro, vendedores, instalações, clientes).
 *
 * Até 30/09/2026 esta tela eram SETE tabelas de até oito colunas: no celular
 * cada uma rolava para o lado, e a coluna que importa ("quanto ele tem a
 * receber", "quanto este cliente deve") era justamente a última, fora da tela.
 * Em 30/09 cada linha virou um CARTÃO com borda na cor do status — e ainda era
 * planilha: o cartão ocupava a faixa inteira (uns 1.250px a 1440) para mostrar
 * um nome e três números, e os números vinham em chips, onde rótulo e valor
 * têm o mesmo peso. Em 09/10/2026 foram os três pontos de uma vez: GRADE de
 * cartões (três por faixa, uma coluna no celular), RÓTULO em cima do VALOR
 * (`DadoDeFicha`) e um jeito de ACHAR a linha — busca nas listas longas e
 * contador que filtra nas comissões.
 */
import { useState } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import Dado, { GradeDeDados } from '../components/DadoDeFicha'
import StatusFilterCards from '../components/StatusFilterCards'
import ListaEmGrade from '../components/ListaEmGrade'
import { paraCampoDeData } from '../utils/formatting'

const REPORT_TYPES = [
  { key: 'financial',     label: 'Financeiro Mensal', emoji: '💰', color: '#34C759', desc: 'Receita, despesas, lucro, inadimplência, comissões' },
  { key: 'sellers',       label: 'Vendedores',        emoji: '💼', color: '#5856D6', desc: 'Vendas, comissão gerada/paga/pendente, meta' },
  { key: 'installations', label: 'Instalações',       emoji: '🔧', color: '#FF9500', desc: 'Por instalador, por tipo, por ponto' },
  { key: 'clients',       label: 'Clientes',          emoji: '👤', color: '#007AFF', desc: 'Por status, novos, cancelados, top inadimplentes' },
]

const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')

/** Cor do status: verde=ok, laranja=atenção, vermelho=perigo, cinza=neutro. */
const STATUS_COLOR = {
  pago: '#34C759', ativo: '#34C759', concluida: '#34C759',
  pendente: '#FF9500', em_andamento: '#FF9500', suspenso: '#FF9500',
  atrasado: '#FF3B30', inadimplente: '#FF3B30',
  cancelado: '#8E8E93', cancelada: '#8E8E93', inativo: '#8E8E93',
  ficticio: '#AF52DE',
}

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  red:    { cor: '#FF3B30',                     fundo: 'rgba(255,59,48,0.12)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (o vocabulário do painel). */
function Chip({ cor = 'blue', icone, children }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap',
      fontVariantNumeric: 'tabular-nums',
    }}>
      {icone && <span>{icone}</span>}{children}
    </span>
  )
}

function Pill({ status, children }) {
  const color = STATUS_COLOR[status] || '#5AC8FA'
  return (
    <span style={{
      display: 'inline-block', padding: '3px 10px', borderRadius: 999,
      background: `${color}1A`, color, fontSize: 11, fontWeight: 700,
      textTransform: 'uppercase', letterSpacing: 0.4,
    }}>{String(children ?? status ?? '—').replaceAll('_', ' ')}</span>
  )
}

/** Cabeçalho de seção: ícone + título, no mesmo formato dos formulários. */
function Secao({ icone, titulo, children, rodape }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>{icone}</span>{titulo}
      </div>
      {children}
      {rodape && (
        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 8, padding: '0 2px' }}>{rodape}</div>
      )}
    </div>
  )
}

/** Estado vazio: ícone grande + frase, nunca tabela vazia nem "0" cru. */
function Vazio({ emoji, titulo, texto }) {
  return (
    <div className="ios-card" style={{ textAlign: 'center', padding: '28px 20px' }}>
      <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>{emoji}</div>
      <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{titulo}</div>
      {texto && <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{texto}</div>}
    </div>
  )
}

function Indicador({ rotulo, valor, cor, sub }) {
  return (
    <div className="ios-card" style={{ padding: 16 }}>
      <div style={{
        fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
        color: 'var(--color-text-secondary)',
      }}>{rotulo}</div>
      <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: cor || 'var(--color-text-primary)', fontVariantNumeric: 'tabular-nums' }}>{valor}</div>
      {sub && <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

const grade = (min = 180) => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 12 })


/** Valor numérico de um `Dado`: é ele que se confere, então é ele que salta. */
function Numero({ cor, children }) {
  return (
    <span style={{
      fontWeight: 700, fontSize: 15, fontVariantNumeric: 'tabular-nums',
      color: cor || 'var(--color-text-primary)',
    }}>{children}</span>
  )
}

/* Acento sai ANTES de comparar: sem o NFD, procurar "jose" não acha "JOSÉ" e
   a busca parece quebrada justamente em nome brasileiro. */
const normalizar = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** A partir de quantos itens a lista ganha busca. Abaixo disso o olho acha. */
const LIMITE_DA_BUSCA = 8

/**
 * Filtro por texto de uma lista de cartões.
 *
 * Mostra sempre quantos estão aparecendo de quantos: lista filtrada sem essa
 * contagem é a mesma armadilha do relatório que soma menos que o período e
 * não avisa.
 */
function useFiltroDeLista(linhas, campos = ['nome']) {
  const [busca, setBusca] = useState('')
  const termo = normalizar(busca)
  const lista = termo ? linhas.filter(l => campos.some(c => normalizar(l[c]).includes(termo))) : linhas
  const barra = linhas.length >= LIMITE_DA_BUSCA ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
      <input className="ios-input" value={busca} onChange={e => setBusca(e.target.value)}
        placeholder="🔎 Filtrar pelo nome…" style={{ maxWidth: 260 }} />
      <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {lista.length === linhas.length
          ? `${fmtNum(linhas.length)} no período`
          : `mostrando ${fmtNum(lista.length)} de ${fmtNum(linhas.length)}`}
      </span>
    </div>
  ) : null
  const nada = lista.length === 0 && linhas.length > 0
    ? <Vazio emoji="🔎" titulo="Nada com esse nome" texto={`Nenhum dos ${fmtNum(linhas.length)} registros do período casa com "${busca}".`} />
    : null
  return { lista, barra, nada }
}

/**
 * Cartão de uma linha do relatório: borda esquerda na cor, título e dados.
 *
 * Sem `marginBottom` — quem separa os cartões agora é o `gap` da grade, e a
 * margem somada ao gap abria um vão desigual entre as faixas. `height: 100%`
 * para que o cartão de quem tem um dado a menos não fique mais baixo que o
 * vizinho da mesma faixa.
 */
function Cartao({ cor = '#8E8E93', titulo, posicao, badge, children }) {
  return (
    <div className="ios-card" style={{
      padding: 14, paddingLeft: 16, borderLeft: `4px solid ${cor}`,
      height: '100%', boxSizing: 'border-box',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {posicao != null && <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--color-text-tertiary)' }}>#{posicao}</span>}
        {/* `overflowWrap` porque razão social não tem onde quebrar dentro de
            330px: sem ele, "TRANSPORTES ALVORADA LTDA ME" vazava do cartão. */}
        <span style={{ fontWeight: 700, fontSize: 15, minWidth: 0, overflowWrap: 'anywhere' }}
          title={typeof titulo === 'string' ? titulo : undefined}>{titulo}</span>
        {badge}
      </div>
      {children}
    </div>
  )
}

function BarRow({ label, total, max, color, qtd }) {
  const pct = max > 0 ? (Number(total) / Number(max)) * 100 : 0
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, marginBottom: 5, gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 500 }}>{label}</span>
        <span style={{ color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
          {qtd != null && <>{fmtNum(qtd)} · </>}{fmtBRL(total)}
        </span>
      </div>
      <div style={{ height: 6, background: 'var(--color-surface-secondary)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(pct, 100)}%`, height: '100%', background: color || '#007AFF', transition: 'width 0.3s' }} />
      </div>
    </div>
  )
}

/**
 * A barra passa de 100% com frequência — a meta é para ser batida. O
 * preenchimento para em 100, o número continua real.
 */
function BarraDaMeta({ percentual }) {
  const cor = percentual >= 100 ? 'var(--color-green)' : percentual >= 60 ? 'var(--color-orange)' : '#FF3B30'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
      <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--color-surface-secondary)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(percentual, 100)}%`, height: '100%', background: cor }} />
      </div>
      <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>{percentual}%</span>
    </div>
  )
}

function FinancialView({ d }) {
  const fbs = (d.faturas_por_status || []).map(r => ({ ...r, total: Number(r.total ?? 0), qtd: Number(r.qtd ?? 0) }))
  const dpc = (d.despesas_por_categoria || []).map(r => ({ ...r, total: Number(r.total ?? 0), qtd: Number(r.qtd ?? 0) }))
  const maxFat = Math.max(1, ...fbs.map(r => r.total))
  const maxDesp = Math.max(1, ...dpc.map(r => r.total))
  const com = (d.comissoes || []).map(c => ({ ...c, total_comissao: Number(c.total_comissao ?? 0) }))

  const [statusCom, setStatusCom] = useState('todos')
  const statusDasComissoes = [...new Set(com.map(c => c.status).filter(Boolean))]
  const contagemPorStatus = com.reduce((acc, c) => ({ ...acc, [c.status]: (acc[c.status] ?? 0) + 1 }), { todos: com.length })
  // O filtro de status vem ANTES da busca: quem clica em "pendente" e depois
  // digita um nome espera procurar dentro do que ficou na tela.
  const comNoStatus = statusCom === 'todos' ? com : com.filter(c => c.status === statusCom)
  const filtroCom = useFiltroDeLista(comNoStatus)

  return (
    <div>
      <div style={{ ...grade(170), marginBottom: 18 }}>
        <Indicador rotulo="Receita" valor={fmtBRL(d.receita_total)} cor="#34C759" />
        <Indicador rotulo="Despesa" valor={fmtBRL(d.despesa_total)} cor="#FF3B30" />
        <Indicador rotulo="Lucro líquido" valor={fmtBRL(d.lucro_liquido)} cor={Number(d.lucro_liquido) >= 0 ? '#007AFF' : '#FF3B30'} />
        <Indicador rotulo="Inadimplência" valor={fmtBRL(d.inadimplencia?.total)} cor="#FF9500" sub={`${fmtNum(d.inadimplencia?.qtd)} fatura(s)`} />
      </div>

      <div style={grade(320)}>
        <Secao icone="🧾" titulo="Faturas por status">
          {fbs.length === 0 ? (
            <Vazio emoji="🧾" titulo="Sem faturas no período" texto="Escolha outro mês no seletor acima." />
          ) : (
            <div className="ios-card" style={{ padding: 16 }}>
              {fbs.map(r => (
                <BarRow key={r.status} label={<Pill status={r.status} />}
                  total={r.total} max={maxFat} qtd={r.qtd}
                  color={STATUS_COLOR[r.status] || '#5AC8FA'} />
              ))}
            </div>
          )}
        </Secao>

        <Secao icone="📝" titulo="Despesas por categoria">
          {dpc.length === 0 ? (
            <Vazio emoji="📝" titulo="Sem despesas no período" texto="Nada foi lançado em Contas a pagar neste mês." />
          ) : (
            <div className="ios-card" style={{ padding: 16 }}>
              {dpc.map(r => (
                <BarRow key={r.categoria} label={String(r.categoria || '-').replaceAll('_', ' ').toUpperCase()}
                  total={r.total} max={maxDesp} qtd={r.qtd} color="#FF9500" />
              ))}
            </div>
          )}
        </Secao>
      </div>

      <Secao icone="💰" titulo="Comissões">
        {com.length === 0 ? (
          <Vazio emoji="💰" titulo="Sem comissões no período"
            texto="A comissão nasce na ativação da placa, depois da ordem de serviço concluída." />
        ) : (
          <>
            {/* O contador que FILTRA, e não só informa: a pergunta real desta
                lista é "quanto ainda tenho a pagar", e antes era preciso
                caçar os pendentes rolando entre os já pagos. */}
            {statusDasComissoes.length > 1 && (
              <div style={{ marginBottom: 12 }}>
                <StatusFilterCards
                  filters={[
                    { key: 'todos', label: 'Todas', color: '#007AFF' },
                    ...statusDasComissoes.map(s => ({ key: s, label: String(s).replaceAll('_', ' '), color: STATUS_COLOR[s] || '#5AC8FA' })),
                  ]}
                  active={statusCom}
                  counts={contagemPorStatus}
                  onChange={setStatusCom}
                />
              </div>
            )}
            {filtroCom.barra}
            {filtroCom.nada ?? (
              <ListaEmGrade min={260}>
                {filtroCom.lista.map((c, i) => (
                  <Cartao key={i} cor={STATUS_COLOR[c.status] || '#8E8E93'} titulo={c.nome}
                    badge={<Pill status={c.status} />}>
                    <GradeDeDados minimo={130}>
                      <Dado icone="💰" rotulo="Comissão">
                        <Numero cor="var(--color-green)">{fmtBRL(c.total_comissao)}</Numero>
                      </Dado>
                    </GradeDeDados>
                  </Cartao>
                ))}
              </ListaEmGrade>
            )}
          </>
        )}
      </Secao>
    </div>
  )
}

function SellersView({ d }) {
  const rows = Array.isArray(d) ? d : []
  // O hook vem antes de qualquer saída: com a lista vazia o `return` adiantado
  // furaria a ordem das chamadas entre uma renderização e outra.
  const { lista, barra, nada } = useFiltroDeLista(rows)
  if (rows.length === 0) {
    return <Vazio emoji="💼" titulo="Nenhum vendedor ativo" texto="Cadastre a equipe em Equipe › Vendedores para acompanhar a performance aqui." />
  }
  return (
    <Secao icone="💼" titulo="Performance de vendedores">
      {barra}
      {nada ?? (
        <ListaEmGrade min={320}>
          {lista.map((v) => {
            const meta = v.meta_atingida == null ? null : Number(v.meta_atingida)
            return (
              <Cartao key={v.id} posicao={rows.indexOf(v) + 1} cor="#5856D6" titulo={v.nome}>
                <GradeDeDados minimo={125}>
                  <Dado icone="🛒" rotulo="Vendas"><Numero>{fmtNum(v.vendas)}</Numero></Dado>
                  <Dado icone="💵" rotulo="Valor vendido"><Numero>{fmtBRL(v.valor_vendas)}</Numero></Dado>
                  <Dado icone="📈" rotulo="Comissão gerada"><Numero cor="var(--color-purple)">{fmtBRL(v.comissao_gerada)}</Numero></Dado>
                  <Dado icone="✅" rotulo="Comissão paga"><Numero cor="var(--color-green)">{fmtBRL(v.comissao_paga)}</Numero></Dado>
                  <Dado icone="⏳" rotulo="A pagar"><Numero cor="var(--color-orange)">{fmtBRL(v.comissao_pendente)}</Numero></Dado>
                </GradeDeDados>
                {Number(v.meta_mensal ?? 0) > 0 && (
                  <>
                    <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 12 }}>
                      Meta do mês: <strong style={{ color: 'var(--color-text-primary)' }}>{fmtBRL(v.meta_mensal)}</strong>
                    </div>
                    <BarraDaMeta percentual={meta ?? 0} />
                  </>
                )}
              </Cartao>
            )
          })}
        </ListaEmGrade>
      )}
    </Secao>
  )
}

function InstallationsView({ d }) {
  const pi = (d.por_instalador || []).map(r => ({ ...r, total_os: Number(r.total_os ?? 0), concluidas: Number(r.concluidas ?? 0), pendentes: Number(r.pendentes ?? 0), valor_total: Number(r.valor_total ?? 0) }))
  const pt = (d.por_tipo || []).map(r => ({ ...r, total: Number(r.total ?? 0), concluidas: Number(r.concluidas ?? 0), valor_total: Number(r.valor_total ?? 0) }))
  const pp = (d.por_ponto || []).map(r => ({ ...r, total_os: Number(r.total_os ?? 0), concluidas: Number(r.concluidas ?? 0) }))
  const pv = (d.por_vendedor || []).map(r => ({ ...r, total_os: Number(r.total_os ?? 0), concluidas: Number(r.concluidas ?? 0), valor_concluido: Number(r.valor_concluido ?? 0) }))
  // As ordens sem ponto. Até 27/08/2026 o relatório atribuía o ponto pelo nome
  // dentro do endereço digitado: o que não casava sumia da conta, e a soma das
  // linhas parecia o total do período sem ser.
  const semPonto = Number(d.sem_ponto?.total_os ?? 0)

  const filtroPi = useFiltroDeLista(pi)
  const filtroPp = useFiltroDeLista(pp, ['nome', 'cidade'])
  const filtroPv = useFiltroDeLista(pv)

  return (
    <div>
      <Secao icone="🔧" titulo="Por instalador">
        {pi.length === 0 ? (
          <Vazio emoji="🔧" titulo="Nenhum instalador ativo" texto="Cadastre a equipe de campo em Operação › Instaladores." />
        ) : (
          <>
            {filtroPi.barra}
            {filtroPi.nada ?? (
              <ListaEmGrade min={310}>
                {filtroPi.lista.map(r => (
                  <Cartao key={r.id} cor="#FF9500" titulo={r.nome}>
                    <GradeDeDados minimo={115}>
                      <Dado icone="📋" rotulo="Ordens"><Numero>{fmtNum(r.total_os)}</Numero></Dado>
                      <Dado icone="✅" rotulo="Concluídas"><Numero cor="var(--color-green)">{fmtNum(r.concluidas)}</Numero></Dado>
                      <Dado icone="⏳" rotulo="Pendentes"><Numero cor="var(--color-orange)">{fmtNum(r.pendentes)}</Numero></Dado>
                      <Dado icone="💰" rotulo="Valor"><Numero cor="var(--color-green)">{fmtBRL(r.valor_total)}</Numero></Dado>
                    </GradeDeDados>
                  </Cartao>
                ))}
              </ListaEmGrade>
            )}
          </>
        )}
      </Secao>

      {/* Cada seção em faixa INTEIRA, e a grade de cartões por dentro. Em duas
          colunas de seção, o cartão de 300px ficava espremido a uns 240 e os
          rótulos quebravam em três linhas — a grade já faz esse trabalho, e
          faz melhor, porque conta quantos cartões cabem, não quantas seções. */}
      <Secao icone="🛠️" titulo="Por tipo de serviço">
        {pt.length === 0 ? (
          <Vazio emoji="🛠️" titulo="Sem ordens no período" texto="Nenhuma OS foi aberta neste mês." />
        ) : (
          <ListaEmGrade min={290}>
            {pt.map((r, i) => (
              <Cartao key={i} cor="#007AFF" titulo={String(r.tipo_servico || '-').replaceAll('_', ' ').toUpperCase()}>
                <GradeDeDados minimo={115}>
                  <Dado icone="📋" rotulo="Ordens"><Numero>{fmtNum(r.total)}</Numero></Dado>
                  <Dado icone="✅" rotulo="Concluídas"><Numero cor="var(--color-green)">{fmtNum(r.concluidas)}</Numero></Dado>
                  <Dado icone="💰" rotulo="Valor"><Numero cor="var(--color-green)">{fmtBRL(r.valor_total)}</Numero></Dado>
                </GradeDeDados>
              </Cartao>
            ))}
          </ListaEmGrade>
        )}
      </Secao>

      <Secao icone="📍" titulo="Por ponto de instalação"
        rodape={semPonto > 0
          ? `${fmtNum(semPonto)} ordem(ns) sem ponto de instalação no período — feitas no cliente, ou abertas antes de o ponto ser informado. Elas não estão nos cartões acima.`
          : null}>
        {pp.length === 0 ? (
          <Vazio emoji="📍" titulo="Sem pontos cadastrados" texto="Cadastre a oficina ou a base em Operação › Pontos de instalação." />
        ) : (
          <>
            {filtroPp.barra}
            {filtroPp.nada ?? (
              <ListaEmGrade min={290}>
                {filtroPp.lista.map(r => (
                  <Cartao key={r.id} cor="#30B0C7" titulo={r.nome}>
                    <GradeDeDados minimo={115}>
                      <Dado icone="🏙️" rotulo="Cidade">{r.cidade || ''}</Dado>
                      <Dado icone="📋" rotulo="Ordens"><Numero>{fmtNum(r.total_os)}</Numero></Dado>
                      <Dado icone="✅" rotulo="Concluídas"><Numero cor="var(--color-green)">{fmtNum(r.concluidas)}</Numero></Dado>
                    </GradeDeDados>
                  </Cartao>
                ))}
              </ListaEmGrade>
            )}
          </>
        )}
      </Secao>

      {/* Quem vendeu ESTE serviço, e não quem vendeu o cliente. São
          perguntas diferentes: a segunda placa pode ter sido vendida por
          outra pessoa, e comissão é dinheiro. */}
      <Secao icone="💼" titulo="Por vendedor da OS">
        {pv.length === 0 ? (
          <Vazio emoji="💼" titulo="Sem vendedores cadastrados" texto="A OS guarda quem vendeu aquele serviço — não quem trouxe o cliente." />
        ) : (
          <>
            {filtroPv.barra}
            {filtroPv.nada ?? (
              <ListaEmGrade min={290}>
                {filtroPv.lista.map(r => (
                  <Cartao key={r.id} cor="#5856D6" titulo={r.nome}>
                    <GradeDeDados minimo={115}>
                      <Dado icone="📋" rotulo="Ordens"><Numero>{fmtNum(r.total_os)}</Numero></Dado>
                      <Dado icone="✅" rotulo="Concluídas"><Numero cor="var(--color-green)">{fmtNum(r.concluidas)}</Numero></Dado>
                      <Dado icone="💰" rotulo="Valor concluído"><Numero cor="var(--color-green)">{fmtBRL(r.valor_concluido)}</Numero></Dado>
                    </GradeDeDados>
                  </Cartao>
                ))}
              </ListaEmGrade>
            )}
          </>
        )}
      </Secao>
    </div>
  )
}

function ClientsView({ d }) {
  const ps = (d.por_status || []).map(r => ({ ...r, total: Number(r.total ?? 0) }))
  const ti = (d.top_inadimplentes || []).map(r => ({ ...r, faturas_atrasadas: Number(r.faturas_atrasadas ?? 0), valor_total_atraso: Number(r.valor_total_atraso ?? 0) }))
  const totalClientes = ps.reduce((s, r) => s + r.total, 0)
  const filtroTi = useFiltroDeLista(ti, ['nome', 'telefone'])

  return (
    <div>
      <div style={{ ...grade(170), marginBottom: 18 }}>
        <Indicador rotulo="Total de clientes" valor={fmtNum(totalClientes)} cor="#007AFF" />
        <Indicador rotulo="Novos no período" valor={fmtNum(d.novos_mes)} cor="#34C759" />
        <Indicador rotulo="Cancelados no período" valor={fmtNum(d.cancelados_mes)} cor="#FF3B30" />
      </div>

      <Secao icone="📊" titulo="Distribuição por status">
        {ps.length === 0 ? (
          <Vazio emoji="👤" titulo="Sem clientes" texto="Nenhum cliente cadastrado até agora." />
        ) : (
          // Cada status é um cartão com rótulo em cima e número embaixo — o
          // mesmo desenho dos indicadores da faixa de cima, para que as duas
          // linhas de números se leiam sem reaprender nada.
          <ListaEmGrade min={165}>
            {ps.map(r => {
              const cor = STATUS_COLOR[r.status] || '#5AC8FA'
              return (
                <div key={r.status} className="ios-card" style={{ padding: 14, borderLeft: `4px solid ${cor}` }}>
                  <Pill status={r.status} />
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 8 }}>
                    <span style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: cor }}>{fmtNum(r.total)}</span>
                    <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      {totalClientes > 0 ? `${Math.round((r.total / totalClientes) * 100)}% da carteira` : '0%'}
                    </span>
                  </div>
                </div>
              )
            })}
          </ListaEmGrade>
        )}
      </Secao>

      <Secao icone="⚠️" titulo="Top 20 inadimplentes">
        {ti.length === 0 ? (
          <Vazio emoji="✅" titulo="Sem inadimplências" texto="Nenhum cliente com fatura em atraso no período." />
        ) : (
          <>
            {/* A busca procura também pelo TELEFONE: quem liga cobrando tem o
                número na tela e o nome é que falta. */}
            {filtroTi.barra}
            {filtroTi.nada ?? (
              <ListaEmGrade min={300}>
                {filtroTi.lista.map((r, i) => (
                  <Cartao key={i} posicao={ti.indexOf(r) + 1} cor="#FF3B30" titulo={r.nome}>
                    <GradeDeDados minimo={125}>
                      <Dado icone="📞" rotulo="Telefone">{r.telefone || ''}</Dado>
                      <Dado icone="🧾" rotulo="Faturas em atraso"><Numero cor="var(--color-orange)">{fmtNum(r.faturas_atrasadas)}</Numero></Dado>
                      <Dado icone="💸" rotulo="Valor em atraso"><Numero cor="#FF3B30">{fmtBRL(r.valor_total_atraso)}</Numero></Dado>
                    </GradeDeDados>
                  </Cartao>
                ))}
              </ListaEmGrade>
            )}
          </>
        )}
      </Secao>
    </div>
  )
}

export default function Reports() {
  const [selected, setSelected] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [periodo, setPeriodo] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })

  async function loadReport(type) {
    setSelected(type)
    setLoading(true)
    setData(null)
    setError('')
    try {
      // Backend espera mes no formato YYYY-MM (regex). Manda direto, sem split.
      const res = await api.get(`/reports/${type}`, { params: { mes: periodo } })
      setData(res.data.data)
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro ao carregar relatório')
    } finally {
      setLoading(false)
    }
  }

  function refresh() {
    if (selected) loadReport(selected)
  }

  function exportJson() {
    if (!data) return
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `relatorio-${selected}-${periodo}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const meta = REPORT_TYPES.find(rt => rt.key === selected)

  return (
    <div>
      <PageHeader
        title="Relatórios"
        icon="📊"
        color="indigo"
        subtitle="O mês fechado em quatro olhares: dinheiro, equipe, campo e carteira."
        right={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="month" value={paraCampoDeData(periodo, 'month')} className="ios-input"
              onChange={e => { setPeriodo(e.target.value); if (selected) setTimeout(() => loadReport(selected), 0) }}
              style={{ maxWidth: 200 }} />
            {selected && <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={refresh}>Atualizar</button>}
            {data && <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={exportJson}>Exportar JSON</button>}
          </div>
        }
      />

      {/* Escolha do relatório: cartão com ícone na cor do assunto. */}
      <div style={{ ...grade(230), marginBottom: 22 }}>
        {REPORT_TYPES.map(rt => {
          const isActive = selected === rt.key
          return (
            <button key={rt.key} type="button" onClick={() => loadReport(rt.key)}
              className="ios-btn ios-card"
              style={{ textAlign: 'left', cursor: 'pointer',
                background: isActive ? `${rt.color}10` : undefined,
                border: isActive ? `2px solid ${rt.color}` : '1px solid var(--color-separator)',
                borderLeft: `4px solid ${rt.color}`,
                // `justifyContent` explicito: o botao-cartao do relatorio tem
                // icone + titulo + descricao e e LIDO, nao so clicado — por
                // isso fica ancorado a esquerda, e nao no centro que vale para
                // os demais botoes do painel (regra `button` do cupertino.css).
                display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 13, transition: 'all 0.15s' }}>
              <span style={{
                width: 42, height: 42, borderRadius: 12, flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                background: `${rt.color}1F`, fontSize: 20,
              }}>{rt.emoji}</span>
              {/* `whiteSpace: normal` porque `.ios-btn` traz `nowrap`, e aqui
                * o botao e LIDO: com a linha presa, a descricao nao quebrava e
                * era cortada na borda do cartao. Medido na tela em 05/10/2026,
                * a 1440px — "inadimplenc...", "top ina..." e o quarto cartao
                * (Clientes) encostando na direita. No celular a grade cai para
                * uma coluna, o texto cabia, e o defeito ficava invisivel: foi
                * por isso que ele sobreviveu a vistoria do padrao de UI, que
                * mede o CODIGO. `overflowWrap` para nome longo que nao tem
                * espaco onde quebrar. */}
              <div style={{ minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 3 }}>{rt.label}</div>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>{rt.desc}</div>
              </div>
            </button>
          )
        })}
      </div>

      {loading && <div className="ios-loading"><div className="ios-spinner" /></div>}

      {error && !loading && (
        <div className="ios-card" style={{ padding: 16, borderLeft: '4px solid #FF3B30' }}>
          <div style={{ fontWeight: 700, color: '#FF3B30', marginBottom: 4 }}>⚠️ Erro ao carregar o relatório</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{error}</div>
          <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ marginTop: 12 }} onClick={refresh}>Tentar de novo</button>
        </div>
      )}

      {!loading && !error && !selected && (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>📊</div>
          <div className="ios-empty-title">Escolha um relatório</div>
          <div className="ios-empty-text">Toque num dos quatro cartões acima para ver o mês de {periodo.split('-').reverse().join('/')}.</div>
        </div>
      )}

      {!loading && !error && data && meta && (
        <>
          <div className="ios-card" style={{
            display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16,
            padding: '12px 14px', borderLeft: `4px solid ${meta.color}`, flexWrap: 'wrap',
          }}>
            <span style={{ fontSize: 20 }}>{meta.emoji}</span>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{meta.label}</div>
            <Chip cor="gray" icone="📅">{data.periodo || periodo}</Chip>
          </div>

          {selected === 'financial'     && <FinancialView     d={data} />}
          {selected === 'sellers'       && <SellersView       d={data} />}
          {selected === 'installations' && <InstallationsView d={data} />}
          {selected === 'clients'       && <ClientsView       d={data} />}
        </>
      )}
    </div>
  )
}
