/**
 * AS PLACAS QUE OCUPAM UM PLANO — o quadro que falta no cartão do plano.
 *
 * O cartão de "Planos da Plataforma" diz o que o plano VENDE ("até 1.000
 * veículos") e quantos compraram ("1 empresa"). O que ele nunca disse é o que
 * decide a conversa de upgrade: **quanto do limite já está ocupado, e por quais
 * placas**. Para descobrir isso era preciso sair da tela, abrir Empresas, achar
 * a empresa do plano e ler o chip de frota — uma por uma.
 *
 * ─── O limite é POR EMPRESA, e isso muda o desenho ────────────────────
 *
 * Duas empresas no plano de 50 placas têm 50 cada uma, não 25. Por isso não há
 * uma barra só do plano: há uma por empresa, e a barra muda de cor conforme
 * encosta no teto — verde com folga, laranja apertando, vermelho no limite. É
 * o vermelho que é a razão de o quadro existir.
 *
 * ─── Por que a placa vem com DESENHO do veículo ───────────────────────
 *
 * Porque uma lista de 413 códigos de sete letras é ilegível, e o tipo e a cor
 * do veículo são o que deixa a frota reconhecível de relance (`IconeDoVeiculo`
 * desenha pelo tipo e pinta pela cor cadastrada). Emoji não serviria: não
 * aceita cor, e o 🛻 nem existe na fonte do Windows 10.
 */
import { useState, useEffect, useMemo } from 'react'
import api from '../services/api'
import IconeDoVeiculo from './IconeDoVeiculo'
import Chip from './ChipDeCartao'
import { getStatusBadge } from '../utils/ui'
import { removeAccents } from '../utils/formatting'

const num = (v) => Number(v ?? 0).toLocaleString('pt-BR')

/** Sem acento e sem caixa, dos dois lados — senão "JOSÉ" não acha "jose". */
const chave = (t) => removeAccents(String(t ?? '')).toLowerCase()

/**
 * A cor da ocupação. Os cortes não são arbitrários: 90% é onde o upgrade
 * precisa ser conversado ANTES de a empresa bater no teto e o cadastro
 * começar a ser recusado; 70% é onde ainda dá para planejar.
 */
function corDaOcupacao(pct) {
  if (pct >= 90) return 'var(--color-red)'
  if (pct >= 70) return 'var(--color-orange)'
  return 'var(--color-green)'
}

function BarraDeOcupacao({ usadas, limite }) {
  const pct = limite > 0 ? Math.min(100, Math.round((usadas / limite) * 100)) : 0
  const cor = corDaOcupacao(pct)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
      <div style={{
        flex: '1 1 160px', minWidth: 120, height: 8, borderRadius: 999,
        background: 'var(--color-surface-tertiary)', overflow: 'hidden',
      }}>
        {/* Largura mínima de 2% quando há ao menos uma placa: uma empresa com
            3 de 10.000 daria 0% e a barra sumiria, parecendo frota vazia. */}
        <div style={{
          width: `${usadas > 0 ? Math.max(2, pct) : 0}%`, height: '100%',
          background: cor, borderRadius: 999,
        }} />
      </div>
      <span style={{
        fontSize: 12, fontWeight: 700, color: cor, whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
      }}>
        {num(usadas)} de {num(limite)} · {pct}%
      </span>
    </div>
  )
}

function PlacaChip({ veiculo }) {
  const descricao = [veiculo.marca, veiculo.modelo].filter(Boolean).join(' ')
  const inativo = veiculo.status && veiculo.status !== 'ativo'
  return (
    <span
      title={[descricao, veiculo.cor, inativo ? `(${veiculo.status})` : null].filter(Boolean).join(' · ') || undefined}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6,
        padding: '4px 10px 4px 7px', borderRadius: 999,
        border: '1px solid var(--color-separator)',
        background: 'var(--color-surface)',
        fontSize: 12, fontWeight: 600, letterSpacing: 0.3,
        fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        // O veículo inativo continua ocupando a vaga do plano — por isso ele
        // aparece — mas apagado, para não se confundir com a frota viva.
        opacity: inativo ? 0.5 : 1,
      }}
    >
      <IconeDoVeiculo veiculo={veiculo} tamanho={16} />
      {veiculo.placa || <span style={{ color: 'var(--color-text-tertiary)', fontWeight: 500 }}>sem placa</span>}
    </span>
  )
}

export default function PlacasDoPlano({ plano, aoFechar }) {
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')

  // Sem zerar o estado aqui: o quadro e montado de novo a cada plano (`key`
  // no ponto de uso), entao ele ja nasce vazio — e `setState` sincrono dentro
  // do efeito encadeia render a toa (o `react-hooks/set-state-in-effect`
  // reprova, e com razao).
  useEffect(() => {
    let vivo = true
    api.get(`/admin/platform-plans/${plano.id}/placas`)
      .then((r) => { if (vivo) setDados(r.data.data) })
      .catch((e) => { if (vivo) setErro(e.response?.data?.message || 'Não foi possível ler as placas deste plano.') })
    return () => { vivo = false }
  }, [plano.id])

  const limite = Number(dados?.plano?.max_veiculos ?? plano.max_veiculos ?? 0)

  /* A busca filtra as PLACAS e esconde a empresa que ficou sem nenhuma: com
     seis empresas no plano, listar as cinco vazias afoga a que respondeu. */
  const empresas = useMemo(() => {
    const lista = dados?.empresas || []
    const termo = chave(busca).trim()
    if (!termo) return lista
    return lista
      .map((e) => ({
        ...e,
        placas: e.placas.filter((v) => chave(`${v.placa} ${v.marca} ${v.modelo}`).includes(termo)),
        _casouNoNome: chave(e.empresa_nome).includes(termo),
      }))
      .filter((e) => e.placas.length > 0 || e._casouNoNome)
  }, [dados, busca])

  const totalDePlacas = (dados?.empresas || []).reduce((s, e) => s + Number(e.total || 0), 0)

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 680 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
            Placas do plano
          </h2>
          <div style={{ width: 44 }} />
        </div>

        <div className="ios-modal-body">
          {/* O RESUMO responde, numa linha, "qual plano, quanto ele permite,
              quantos compraram e quantas placas existem" — o mesmo papel da
              faixa de resumo da ficha do lead. */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            padding: '10px 12px', marginBottom: 14, borderRadius: 10,
            background: 'var(--color-surface-secondary)',
          }}>
            <span style={{ fontWeight: 700, fontSize: 14, minWidth: 0, overflowWrap: 'anywhere' }}>
              {plano.nome}
            </span>
            <Chip cor="azul" icone={<IconeDoVeiculo veiculo={{}} tamanho={13} />}>
              até {num(limite)} por empresa
            </Chip>
            <Chip cor={dados ? 'roxo' : 'cinza'}>
              {dados ? `${num(dados.empresas.length)} empresa(s)` : '…'}
            </Chip>
            {dados && (
              <Chip cor="cinza">{num(totalDePlacas)} placa(s)</Chip>
            )}
          </div>

          {erro ? (
            <div style={{
              padding: '12px 14px', borderRadius: 10, borderLeft: '4px solid var(--color-red)',
              background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)', fontSize: 14,
            }}>{erro}</div>
          ) : !dados ? (
            <div className="ios-loading"><div className="ios-spinner" /></div>
          ) : dados.empresas.length === 0 ? (
            <div className="ios-empty" style={{ padding: '28px 16px' }}>
              <div className="ios-empty-title">Nenhuma empresa neste plano</div>
              <div className="ios-empty-text">
                Quando uma empresa for colocada neste plano, a frota dela aparece aqui — e é
                {' '}aqui que se vê quanto do limite ela já ocupa.
              </div>
            </div>
          ) : (
            <>
              {/* A busca só aparece quando há o que procurar: num plano com
                  três placas ela é só mais um campo na tela. */}
              {totalDePlacas > 12 && (
                <div className="ios-search" style={{ marginBottom: 14 }}>
                  <span className="ios-search-icon">🔍</span>
                  <input
                    type="text"
                    placeholder="Buscar placa, marca, modelo ou empresa..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                  />
                </div>
              )}

              {empresas.length === 0 ? (
                <div className="ios-empty" style={{ padding: '24px 16px' }}>
                  <div className="ios-empty-title">Nada encontrado</div>
                  <div className="ios-empty-text">Nenhuma placa deste plano casa com "{busca}".</div>
                </div>
              ) : empresas.map((e) => (
                <div key={e.id} className="ios-card" style={{
                  padding: 14, marginBottom: 12,
                  borderLeft: `4px solid ${corDaOcupacao(limite > 0 ? (e.total / limite) * 100 : 0)}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: 14, minWidth: 0, overflowWrap: 'anywhere' }}>
                      {e.empresa_nome}
                    </span>
                    {getStatusBadge(e.status)}
                  </div>

                  <div style={{ marginBottom: e.placas.length ? 12 : 0 }}>
                    <BarraDeOcupacao usadas={e.total} limite={limite} />
                  </div>

                  {e.placas.length === 0 ? (
                    <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                      {busca ? 'Nenhuma placa desta empresa casa com a busca.' : 'Nenhum veículo cadastrado ainda.'}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {e.placas.map((v) => <PlacaChip key={v.id} veiculo={v} />)}
                    </div>
                  )}

                  {/* Corte ANUNCIADO. Uma lista que para em 500 sem dizer nada
                      se lê como "é só isso que existe", e a conclusão errada
                      aqui é justamente a de que a empresa tem folga no plano. */}
                  {e.nao_listadas > 0 && !busca && (
                    <div style={{ marginTop: 10, fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      + {num(e.nao_listadas)} placa(s) não listadas aqui. A lista completa fica em
                      {' '}<strong>Veículos</strong>, dentro da empresa.
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
