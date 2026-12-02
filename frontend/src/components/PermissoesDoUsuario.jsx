/**
 * PERMISSÕES DE UM USUÁRIO — tela por tela, com "Ver" e "Alterar".
 *
 * Pedido do dono em 26/09/2026, no formato de um exemplo que ele mandou:
 * grupos (CRM, Financeiro…), "Todos" por grupo, e os atalhos "Aplicar
 * perfil", "Acesso total", "Somente visualização" e "Nenhum".
 *
 * O que está marcado aqui a API OBEDECE (`backend-node/src/core/permissoes.ts`):
 * desmarcar não só esconde o menu, recusa a chamada. As telas
 * administrativas (Usuários, Configurações, Integrações…) não aparecem porque
 * não se liberam por caixinha — seguem só do administrador.
 *
 * "Alterar" inclui "Ver": marcar Alterar marca Ver, e desmarcar Ver desmarca
 * Alterar. Alterar sem ver seria um botão de salvar numa tela que não abre.
 *
 * ─── Conta de administrador também abre o quadro (28/09/2026) ─────────
 *
 * Até então clicar no "P" de um administrador mostrava só um parágrafo e o
 * botão Cancelar — quadro nenhum —, e isso lia como tela quebrada. Agora
 * abre igual às outras: o admin nasce com tudo marcado e pode ser ajustado.
 *
 * O que impedia trancar a empresa para fora não era esconder o quadro, e sim
 * as telas administrativas estarem FORA do catálogo: Usuários não é uma
 * caixinha, não sai de ninguém, e é por ela que se desfaz qualquer excesso.
 */
import { useEffect, useMemo, useState } from 'react'
import api from '../services/api'

const NOME_DO_PERFIL = {
  // `admin` entra só para o rótulo "padrão do perfil Administrador". O select
  // "Aplicar um perfil…" vem de `catalogo.padroes`, que não o traz — aplicar
  // "tudo" já é o botão Acesso total.
  admin: 'Administrador',
  financeiro: 'Financeiro', supervisor: 'Supervisor', vendedor: 'Vendedor',
  instalador: 'Técnico instalador', suporte: 'Suporte',
}

const COR_DO_GRUPO = ['#007AFF', '#FF9500', '#34C759', '#AF52DE', '#FF3B30', '#5AC8FA', '#FF2D55', '#5856D6', '#30B0C7', '#8E8E93']

/**
 * Ícone e cor de cada grupo, iguais aos do menu da esquerda.
 *
 * O quadro listava onze blocos cinzentos distinguidos só por uma barrinha
 * colorida que não corresponde a nada: a mesma cor caía em grupos diferentes
 * conforme a ORDEM. Quem procura "onde libero Financeiro?" varre o texto. Com
 * o ícone do menu, o grupo é reconhecido antes de ler.
 */
const GRUPO = {
  'Geral':         { icone: '🏠', cor: '#007AFF' },
  'CRM':           { icone: '🤝', cor: '#34C759' },
  'Dispositivos':  { icone: '📟', cor: '#AF52DE' },
  'Cadastros':     { icone: '🗂️', cor: '#5856D6' },
  'Rastreamento':  { icone: '🛰️', cor: '#007AFF' },
  'Operacional':   { icone: '🔧', cor: '#FF9500' },
  'Financeiro':    { icone: '💰', cor: '#FF3B30' },
  'Comunicação':   { icone: '💬', cor: '#30B0C7' },
  'Equipe':        { icone: '👥', cor: '#FF2D55' },
  'Fechamentos':   { icone: '🧮', cor: '#FF2D55' },
  'Métricas':      { icone: '📊', cor: '#32ADE6' },
}

/** Nível de acesso = COR, como o status em toda lista do painel. */
const NIVEL = {
  alterar: { cor: '#34C759', rotulo: 'altera', icone: '✏️' },
  ver:     { cor: '#007AFF', rotulo: 'só vê',  icone: '👁️' },
  nenhum:  { cor: '#8E8E93', rotulo: 'sem acesso', icone: '🚫' },
}

function Chip({ cor, fundo, icone, children }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: cor, background: fundo, whiteSpace: 'nowrap',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

function Caixa({ marcado, parcial, onChange, rotulo, desativado }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: desativado ? 'default' : 'pointer', opacity: desativado ? 0.5 : 1 }}>
      <input
        type="checkbox"
        checked={marcado}
        disabled={desativado}
        ref={(el) => { if (el) el.indeterminate = !!parcial }}
        onChange={(e) => onChange(e.target.checked)}
      />
      {rotulo}
    </label>
  )
}

export default function PermissoesDoUsuario({ usuario, onFechar }) {
  const [catalogo, setCatalogo] = useState(null)
  const [mapa, setMapa] = useState({})
  const [personalizado, setPersonalizado] = useState(false)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [aviso, setAviso] = useState('')

  useEffect(() => {
    Promise.all([
      api.get('/users/permissoes/catalogo'),
      api.get(`/users/${usuario.id}/permissoes`),
    ])
      .then(([c, u]) => {
        setCatalogo(c.data.data)
        setMapa(u.data.data.efetivas || {})
        setPersonalizado(!!u.data.data.personalizado)
      })
      .catch((e) => setErro(e.response?.data?.message || 'Não foi possível carregar as permissões.'))
  }, [usuario.id])

  const todas = useMemo(() => (catalogo?.grupos ?? []).flatMap((g) => g.telas), [catalogo])
  const marcadas = todas.filter((t) => (mapa[t.chave] ?? 'nenhum') !== 'nenhum').length

  function definir(chave, nivel) {
    setMapa((m) => ({ ...m, [chave]: nivel }))
    setAviso('')
  }

  function marcarVer(chave, sim) {
    definir(chave, sim ? (mapa[chave] === 'alterar' ? 'alterar' : 'ver') : 'nenhum')
  }

  function marcarAlterar(chave, sim) {
    definir(chave, sim ? 'alterar' : (mapa[chave] === 'nenhum' ? 'nenhum' : 'ver'))
  }

  // Tela só de leitura não recebe "alterar": a API não tem o que liberar
  // nela, e a caixinha marcada prometeria um botão que não existe.
  const nivelPara = (t, nivel) => (nivel === 'alterar' && t.so_ver ? 'ver' : nivel)

  function todosDoGrupo(grupo, nivel) {
    setMapa((m) => {
      const novo = { ...m }
      for (const t of grupo.telas) novo[t.chave] = nivelPara(t, nivel)
      return novo
    })
  }

  function aplicarATodas(nivel) {
    setMapa(Object.fromEntries(todas.map((t) => [t.chave, nivelPara(t, nivel)])))
  }

  function aplicarPerfil(perfil) {
    if (!perfil) return
    setMapa({ ...(catalogo?.padroes?.[perfil] ?? {}) })
    setAviso(`Padrão do perfil ${NOME_DO_PERFIL[perfil] ?? perfil} aplicado. Ajuste o que quiser e salve.`)
  }

  async function salvar(voltarAoPadrao) {
    setSalvando(true)
    setErro('')
    try {
      await api.put(`/users/${usuario.id}/permissoes`, { permissoes: voltarAoPadrao ? null : mapa })
      onFechar(voltarAoPadrao ? 'Permissões voltaram ao padrão do perfil.' : 'Permissões salvas.')
    } catch (e) {
      setErro(e.response?.data?.message || 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  const ehAdmin = usuario.perfil === 'admin'

  return (
    <div className="ios-modal-overlay" onClick={() => !salvando && onFechar()}>
      {/* Coluna: cabeçalho e rodapé fixos, só a grade rola. Com a rolagem do
          próprio .ios-modal por fora e a da grade por dentro, Salvar ficava
          abaixo da borda em tela de notebook — visto no print de 26/09. */}
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 900, width: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div className="ios-modal-header">
          <h2>🔑 Permissões · {usuario.nome}</h2>
        </div>
        <div className="ios-modal-body" style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {erro && <div className="ios-alert ios-alert-error" style={{ marginBottom: 12 }}>{erro}</div>}
          {ehAdmin && (
            <div className="ios-alert" style={{ marginBottom: 12 }}>
              Conta de <strong>administrador</strong>: nasce com tudo marcado. Desmarcar aqui restringe
              de verdade — a API obedece. A tela de <strong>Usuários</strong> não está no quadro e nunca
              sai, então esta porta continua aberta para desfazer.
            </div>
          )}
          {!catalogo && !erro && <p style={{ color: 'var(--color-text-secondary)' }}>Carregando…</p>}

          {catalogo && (
            <>
              {/* Resumo do que vale AGORA, antes dos atalhos: quem abre quer
                  saber primeiro quanto este usuário já alcança. */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                <Chip cor="var(--color-purple)" fundo="rgba(175,82,222,0.12)" icone="🔑">
                  {NOME_DO_PERFIL[usuario.perfil] ?? usuario.perfil}
                </Chip>
                <Chip cor="var(--color-green)" fundo="rgba(52,199,89,0.14)" icone="✅">
                  {marcadas} de {todas.length} telas liberadas
                </Chip>
                {personalizado
                  ? <Chip cor="var(--color-orange)" fundo="rgba(255,149,0,0.14)" icone="✏️">personalizado</Chip>
                  : <Chip cor="var(--color-text-secondary)" fundo="var(--color-surface-tertiary)" icone="📋">padrão do perfil</Chip>}
              </div>

              <div className="ios-list-header" style={{ padding: '0 2px 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontSize: 15 }}>⚡</span>Atalhos
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
                <select defaultValue="" onChange={(e) => { aplicarPerfil(e.target.value); e.target.value = '' }} className="ios-input" style={{ width: 'auto' }}>
                  <option value="">Aplicar um perfil…</option>
                  {Object.keys(catalogo.padroes).map((p) => <option key={p} value={p}>{NOME_DO_PERFIL[p] ?? p}</option>)}
                </select>
                {/* Cada atalho na cor do que ele FAZ: verde abre tudo, azul é
                    só leitura, vermelho fecha. Em cinza os três pareciam a
                    mesma coisa, e "Nenhum" é o que tranca o usuário para fora. */}
                <button type="button" className="ios-btn ios-btn-sm" onClick={() => aplicarATodas('alterar')}
                  style={{ background: 'rgba(52,199,89,0.14)', color: 'var(--color-green)', border: 'none', fontWeight: 600 }}>
                  ✏️ Acesso total
                </button>
                <button type="button" className="ios-btn ios-btn-sm" onClick={() => aplicarATodas('ver')}
                  style={{ background: 'rgba(0,122,255,0.10)', color: 'var(--color-blue)', border: 'none', fontWeight: 600 }}>
                  👁️ Somente visualização
                </button>
                <button type="button" className="ios-btn ios-btn-sm" onClick={() => aplicarATodas('nenhum')}
                  style={{ background: 'rgba(255,59,48,0.12)', color: '#FF3B30', border: 'none', fontWeight: 600 }}>
                  🚫 Nenhum
                </button>
              </div>
              {aviso && <div className="ios-alert" style={{ marginBottom: 12 }}>{aviso}</div>}

              {catalogo.grupos.map((g, i) => {
                const meta = GRUPO[g.grupo] ?? { icone: '📁', cor: COR_DO_GRUPO[i % COR_DO_GRUPO.length] }
                const cor = meta.cor
                const niveis = g.telas.map((t) => mapa[t.chave] ?? 'nenhum')
                const liberadas = niveis.filter((n) => n !== 'nenhum').length
                const todosVer = niveis.every((n) => n !== 'nenhum')
                const algumVer = niveis.some((n) => n !== 'nenhum')
                const alteraveis = g.telas.filter((t) => !t.so_ver).map((t) => mapa[t.chave] ?? 'nenhum')
                const todosAlterar = alteraveis.length > 0 && alteraveis.every((n) => n === 'alterar')
                const algumAlterar = alteraveis.some((n) => n === 'alterar')
                return (
                  <div key={g.grupo} style={{ borderLeft: `4px solid ${cor}`, background: 'var(--color-surface-secondary)', borderRadius: 12, padding: '12px 14px', marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
                      <span style={{ fontSize: 16 }}>{meta.icone}</span>
                      <strong style={{ color: cor, fontSize: 13, letterSpacing: 0.4, textTransform: 'uppercase' }}>{g.grupo}</strong>
                      <Chip
                        cor={liberadas > 0 ? cor : 'var(--color-text-secondary)'}
                        fundo={liberadas > 0 ? `${cor}1F` : 'var(--color-surface-tertiary)'}
                      >{liberadas} de {g.telas.length}</Chip>
                      <span style={{ marginLeft: 'auto' }} />
                      <Caixa rotulo="Ver todos" marcado={todosVer} parcial={algumVer && !todosVer} onChange={(sim) => todosDoGrupo(g, sim ? 'ver' : 'nenhum')} />
                      {alteraveis.length > 0 && (
                        <Caixa rotulo="Alterar todos" marcado={todosAlterar} parcial={algumAlterar && !todosAlterar} onChange={(sim) => todosDoGrupo(g, sim ? 'alterar' : 'ver')} />
                      )}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 6 }}>
                      {g.telas.map((t) => {
                        const n = mapa[t.chave] ?? 'nenhum'
                        const nv = NIVEL[n] ?? NIVEL.nenhum
                        return (
                          /* Cada tela numa faixa com BORDA na cor do nível:
                             verde altera, azul só vê, cinza sem acesso. Com
                             duas caixinhas e nada mais, saber de relance o
                             que este usuário alcança exigia ler 36 linhas de
                             checkbox uma a uma. */
                          <div key={t.chave} style={{
                            display: 'flex', alignItems: 'center', gap: 10,
                            background: 'var(--color-surface)', borderRadius: 10,
                            borderLeft: `3px solid ${nv.cor}`, padding: '7px 10px',
                          }}>
                            <span style={{ fontSize: 12 }} title={nv.rotulo}>{nv.icone}</span>
                            <span style={{ flex: 1, fontSize: 13, minWidth: 0 }}>{t.rotulo}</span>
                            <Caixa rotulo="Ver" marcado={n !== 'nenhum'} onChange={(sim) => marcarVer(t.chave, sim)} />
                            {t.so_ver
                              ? <span style={{ fontSize: 11, color: 'var(--color-text-tertiary)', width: 62 }}>só leitura</span>
                              : <Caixa rotulo="Alterar" marcado={n === 'alterar'} onChange={(sim) => marcarAlterar(t.chave, sim)} />}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              <div className="ios-list-header" style={{ padding: '10px 2px 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontSize: 15 }}>📖</span>Como isto funciona
              </div>
              <p style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                O perfil é a base; o que estiver marcado aqui tem a última palavra, e a API obedece.
                Telas administrativas (Usuários, Configurações, Integrações, Automações e
                Auditoria) ficam sempre só com o administrador. Desmarcar uma tela também tira as
                listas dela dos formulários de outras telas.
              </p>
            </>
          )}
        </div>
        <div className="ios-modal-body" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', paddingTop: 12, borderTop: '1px solid var(--color-separator)', flexShrink: 0 }}>
          {personalizado && (
            <button type="button" className="ios-btn" disabled={salvando} onClick={() => salvar(true)} style={{ marginRight: 'auto' }}>
              Voltar ao padrão do perfil
            </button>
          )}
          <button type="button" className="ios-btn" disabled={salvando} onClick={() => onFechar()}>Cancelar</button>
          {catalogo && (
            <button type="button" className="ios-btn ios-btn-primary" disabled={salvando} onClick={() => salvar(false)}>
              {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
