import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import { removeAccents } from '../utils/formatting'

/**
 * Parear chips com rastreadores em lote.
 *
 * O chip entra no aparelho na bancada, quando chega o lote — antes de existir
 * veiculo. Fazer isso um a um pela tela de montagem custa dezenas de cliques
 * para o que e uma fileira de pares.
 *
 * A ordem da MARCACAO e o que define o par: o primeiro chip marcado vai com o
 * primeiro rastreador marcado. Por isso cada item mostra o numero da sua vez —
 * sem esse numero, duas colunas de caixas marcadas nao dizem quem vai com
 * quem, e o operador so descobriria depois de gravar.
 */

const soDigitos = (s) => String(s ?? '').replace(/\D/g, '')

/** Chip de atributo colorido por tipo — mesma linguagem das listas de Chips e
 *  Rastreadores (operadora roxo, modelo azul, fabricante roxo). */
const CHIP_CORES = {
  blue: { cor: 'var(--color-blue)', fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)', fundo: 'rgba(175,82,222,0.12)' },
  green: { cor: 'var(--color-green)', fundo: 'rgba(52,199,89,0.14)' },
}
function Chip({ cor = 'blue', children }) {
  const c = CHIP_CORES[cor] || CHIP_CORES.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '2px 9px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap',
    }}>{children}</span>
  )
}

function Coluna({ icone, titulo, itens, marcados, onMarcar, busca, setBusca, render, vazio }) {
  return (
    <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Cabecalho de secao: icone + titulo, no mesmo formato das telas. */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>{icone}</span>
          <strong style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--color-text-secondary)' }}>{titulo}</strong>
        </div>
        <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>
          {marcados.length} de {itens.length}
        </span>
      </div>
      <input
        className="ios-input"
        placeholder="Filtrar..."
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        style={{ width: '100%' }}
      />
      <div style={{
        border: '1px solid var(--color-separator)', borderRadius: 'var(--radius-md)',
        maxHeight: 'min(320px, 40vh)', overflowY: 'auto', background: 'var(--color-surface-secondary)',
      }}>
        {itens.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--color-text-secondary)' }}>{vazio}</div>
        ) : itens.map((item) => {
          const posicao = marcados.indexOf(item.id)
          const marcado = posicao >= 0
          return (
            <label
              key={item.id}
              style={{
                display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px',
                borderBottom: '0.5px solid var(--color-separator)', cursor: 'pointer',
                // Borda esquerda azul quando marcado: reforca o par escolhido.
                borderLeft: marcado ? '3px solid var(--color-blue)' : '3px solid transparent',
                background: marcado ? 'rgba(0,122,255,0.06)' : 'transparent',
              }}
            >
              <input type="checkbox" checked={marcado} onChange={() => onMarcar(item.id)} style={{ marginTop: 3, flexShrink: 0 }} />
              {/* Numero da vez: a ordem de marcacao e o que define o par. */}
              <span style={{
                width: 22, height: 22, borderRadius: 11, flexShrink: 0, marginTop: 1,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 11, fontWeight: 700,
                background: marcado ? 'var(--color-blue)' : 'var(--color-surface-tertiary)',
                color: marcado ? '#fff' : 'var(--color-text-tertiary)',
              }}>{marcado ? posicao + 1 : ''}</span>
              <span style={{ flex: 1, minWidth: 0 }}>{render(item)}</span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

export default function VincularChips({ aberto, onFechar, onPronto }) {
  const [carregando, setCarregando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState({ chips: [], rastreadores: [] })
  const [chipsMarcados, setChipsMarcados] = useState([])
  const [devicesMarcados, setDevicesMarcados] = useState([])
  const [buscaChip, setBuscaChip] = useState('')
  const [buscaDevice, setBuscaDevice] = useState('')

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const { data } = await api.get('/chips/para-vincular')
      setDados(data.data || { chips: [], rastreadores: [] })
    } catch (e) {
      setErro(e?.response?.data?.message || 'Falha ao carregar os disponíveis.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    if (!aberto) return
    setChipsMarcados([])
    setDevicesMarcados([])
    setBuscaChip('')
    setBuscaDevice('')
    carregar()
  }, [aberto, carregar])

  if (!aberto) return null

  const filtrar = (lista, termo, campos) => {
    const t = removeAccents(String(termo || '')).toUpperCase().trim()
    if (!t) return lista
    return lista.filter((i) => campos.some((c) => removeAccents(String(i[c] ?? '')).toUpperCase().includes(t)))
  }

  const chips = filtrar(dados.chips, buscaChip, ['iccid', 'linha', 'numero', 'operadora'])
  const rastreadores = filtrar(dados.rastreadores, buscaDevice, ['imei', 'modelo', 'fabricante'])

  function alternar(lista, setLista, id) {
    setLista(lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id])
  }

  const pares = Math.min(chipsMarcados.length, devicesMarcados.length)
  const desbalanceado = chipsMarcados.length !== devicesMarcados.length

  async function vincular() {
    setSalvando(true)
    setErro('')
    try {
      const corpo = {
        pares: chipsMarcados.slice(0, pares).map((chip_id, i) => ({
          chip_id,
          device_id: devicesMarcados[i],
        })),
      }
      const { data } = await api.post('/chips/vinculos', corpo)
      onPronto?.(data.message || `${corpo.pares.length} chip(s) vinculado(s).`)
      onFechar()
    } catch (e) {
      // A recusa do backend diz QUAL par tem problema; mostrar a mensagem dele
      // e mais util do que um "erro ao vincular" generico.
      setErro(e?.response?.data?.message || 'Falha ao vincular.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="ios-modal-overlay">
      {/* Nao fecha ao clicar fora, como os demais modais do painel: aqui isso
          apagaria uma fileira de pares ja marcada. */}
      <div
        className="ios-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 900, width: '95%',
          // O modal ja tem max-height e rolagem propria; aqui ele vira coluna
          // para o rodape com o botao nao cair abaixo da dobra junto com as
          // listas.
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={onFechar} aria-label="Fechar">Fechar</button>
          <h2>Vincular chips a rastreadores</h2>
          <div style={{ width: 44 }} />
        </div>

        <div className="ios-modal-body" style={{ overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}>
          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 0 }}>
            Marque os chips e os rastreadores na mesma ordem: o número ao lado mostra
            com quem cada um vai. Só aparecem aqui os que ainda não têm par.
          </p>

          {erro && (
            <div style={{
              marginBottom: 12, padding: '10px 14px', borderRadius: 10, fontSize: 13,
              background: 'rgba(255,59,48,0.12)', color: 'var(--color-red)',
            }}>{erro}</div>
          )}

          {carregando ? (
            <div className="ios-loading"><div className="ios-spinner" /></div>
          ) : (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <Coluna
                icone="📱"
                titulo="Chips sem rastreador"
                itens={chips}
                marcados={chipsMarcados}
                onMarcar={(id) => alternar(chipsMarcados, setChipsMarcados, id)}
                busca={buscaChip}
                setBusca={setBuscaChip}
                vazio="Nenhum chip livre."
                render={(c) => (
                  <>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{c.iccid || '(sem ICCID)'}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 5 }}>
                      {(c.linha || c.numero) && <Chip cor="blue">{soDigitos(c.linha || c.numero)}</Chip>}
                      {c.operadora && <Chip cor="purple">📡 {c.operadora}</Chip>}
                    </div>
                  </>
                )}
              />
              <Coluna
                icone="📟"
                titulo="Rastreadores sem chip"
                itens={rastreadores}
                marcados={devicesMarcados}
                onMarcar={(id) => alternar(devicesMarcados, setDevicesMarcados, id)}
                busca={buscaDevice}
                setBusca={setBuscaDevice}
                vazio="Nenhum rastreador livre."
                render={(d) => (
                  <>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{d.imei}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 5 }}>
                      {d.modelo && <Chip cor="blue">📟 {d.modelo}</Chip>}
                      {d.fabricante && <Chip cor="purple">🏭 {d.fabricante}</Chip>}
                    </div>
                  </>
                )}
              />
            </div>
          )}
        </div>

        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          gap: 12, flexWrap: 'wrap', padding: '14px 20px',
          borderTop: '1px solid var(--color-border)',
          flexShrink: 0, background: 'inherit',
        }}>
          <span style={{ fontSize: 13, color: desbalanceado ? 'var(--color-orange)' : 'var(--color-text-secondary)' }}>
            {desbalanceado
              ? `${chipsMarcados.length} chip(s) e ${devicesMarcados.length} rastreador(es) — marque a mesma quantidade`
              : `${pares} par(es) prontos`}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="ios-btn" onClick={onFechar} disabled={salvando}>Cancelar</button>
            <button
              className="ios-btn ios-btn-primary"
              onClick={vincular}
              disabled={salvando || pares === 0 || desbalanceado}
            >
              {salvando ? 'Vinculando...' : `Vincular ${pares} par(es)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
