/**
 * IMPORTAR LEADS DE PLANILHA, dentro do funil.
 *
 * Pedido do dono em 07/10/2026: a importação em massa existia só na área da
 * plataforma (`/admin/bulk-import`, onde o super_admin escolhe a empresa).
 * Quem cadastra lead não chega lá — e a planilha de contatos é justamente o
 * que a empresa traz no primeiro dia, antes de existir um lead sequer.
 *
 * ─── Três telas, e por que nenhuma delas é "manda e reza" ─────────────
 *
 *   1. ESCOLHER  o arquivo, com o modelo para baixar ao lado. Planilha de
 *      migração raramente tem a coluna com o nome que o sistema espera; o
 *      modelo é o atalho honesto para quem está montando a primeira.
 *   2. CONFERIR   o que foi entendido: quantas linhas, qual coluna virou qual
 *      campo e QUAIS FORAM IGNORADAS. Coluna ignorada não dá erro — o lead
 *      entra sem telefone, e isso só aparece no dia em que alguém tenta ligar.
 *   3. O RESULTADO com o número da linha: quantos entraram, quantos foram
 *      pulados (já estão no funil, ou vieram sem nome) e o motivo de cada
 *      recusa. Importação que responde só "pronto" obriga a conferir na mão o
 *      que ela fez.
 *
 * Quem grava é o servidor (`POST /leads/importar`), com a MESMA regra da área
 * da plataforma: apelido de coluna, estágio, origem, vendedor por e-mail e a
 * checagem de quem já está no funil. O mapeamento daqui é o que a pessoa vê
 * antes de confirmar, não uma segunda versão da regra.
 */
import { useRef, useState } from 'react'
import api from '../services/api'
import {
  CAMPOS_DO_LEAD, lerCsv, mapearColunas, linhasMapeadas, modeloDeLeads,
} from '../utils/planilhaDeLeads'

const ROTULO = Object.fromEntries(CAMPOS_DO_LEAD.map((c) => [c.chave, c.rotulo]))

/**
 * A folha do modal. `overflowY: hidden` porque `.ios-modal` traz `auto`: sem
 * desligar, a folha rola por fora E por dentro, e o rodape com o botao de
 * importar desce junto — a acao principal sai da vista justamente na planilha
 * grande, que e quando ela importa.
 */
const FOLHA = {
  maxWidth: 640, display: 'flex', flexDirection: 'column',
  maxHeight: '88vh', overflowY: 'hidden',
}

export default function ImportarLeads({ aoFechar, aoImportar }) {
  const [planilha, setPlanilha] = useState(null)   // { nome, colunas, linhas, mapa }
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [arrastando, setArrastando] = useState(false)
  const [verColunas, setVerColunas] = useState(false)
  const entrada = useRef(null)

  function escolher(arquivo) {
    if (!arquivo) return
    setErro('')
    setResultado(null)
    const leitor = new FileReader()
    leitor.onload = (ev) => {
      const { colunas, linhas } = lerCsv(ev.target.result)
      if (!linhas.length) {
        setErro('Não achei nenhuma linha de dado nessa planilha. Confira se a primeira linha é o cabeçalho.')
        setPlanilha(null)
        return
      }
      setPlanilha({ nome: arquivo.name, colunas, linhas, mapa: mapearColunas(colunas) })
    }
    // UTF-8: é o que o modelo gera e o que o Excel salva quando se escolhe
    // "CSV UTF-8". Planilha em ANSI chega com "João" quebrado, e isso aparece
    // na conferência — que é onde se quer que apareça.
    leitor.readAsText(arquivo, 'UTF-8')
  }

  /**
   * Soltar o arquivo em cima da area.
   *
   * Arrastar da pasta e o gesto natural de quem esta com a planilha aberta ao
   * lado; sem isso, so o seletor de arquivo do sistema, que obriga a procurar
   * de novo uma pasta que ja esta na tela.
   */
  function soltar(ev) {
    ev.preventDefault()
    setArrastando(false)
    escolher(ev.dataTransfer?.files?.[0])
  }

  function baixarModelo() {
    const url = URL.createObjectURL(new Blob([modeloDeLeads()], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'modelo-de-leads.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function importar() {
    if (!planilha || enviando) return
    const linhas = linhasMapeadas(planilha.linhas, planilha.mapa)
    const semNome = linhas.filter((l) => !String(l.nome ?? '').trim()).length
    if (linhas.length === semNome) {
      setErro('Nenhuma linha tem nome. Confira se a coluna do nome foi reconhecida.')
      return
    }
    setEnviando(true)
    try {
      const { data } = await api.post('/leads/importar', { linhas })
      setResultado(data.data)
      aoImportar?.()
    } catch (e) {
      setErro(e.response?.data?.message ?? 'Não foi possível importar a planilha.')
    } finally {
      setEnviando(false)
    }
  }

  const mapeadas = planilha ? Object.entries(planilha.mapa).filter(([, v]) => v) : []
  const ignoradas = planilha ? planilha.colunas.filter((c) => !planilha.mapa[c]) : []
  const semNome = planilha
    ? linhasMapeadas(planilha.linhas, planilha.mapa).filter((l) => !String(l.nome ?? '').trim()).length
    : 0

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()}
        style={FOLHA}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>Importar planilha</h2>
          <span style={{ width: 60 }} />
        </div>

        <div className="ios-modal-body" style={{ overflowY: 'auto' }}>
          {/* A TRILHA. Importar planilha e uma sequencia, e quem aperta o botao
              a primeira vez nao sabe se o proximo clique ja grava. Dizer que
              ha uma CONFERENCIA entre escolher e importar e o que tira o medo
              de clicar. */}
          <Trilha passo={resultado ? 3 : planilha ? 2 : 1} />

          {erro && <div className="ios-alert ios-alert-error" style={{ marginBottom: 14 }}>{erro}</div>}

          {/* ── O RESULTADO, quando já se importou ── */}
          {resultado ? (
            <>
              <div style={{
                display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                gap: 10, marginBottom: 16,
              }}>
                <Numero rotulo="Entraram" valor={resultado.imported} cor="var(--color-green)" />
                <Numero rotulo="Pulados" valor={resultado.skipped} cor="var(--color-text-secondary)" />
                <Numero rotulo="Recusados" valor={resultado.errors} cor="var(--color-red)" />
              </div>

              <p style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', lineHeight: 1.6, margin: '0 0 14px' }}>
                <strong>Pulado</strong> é a linha que já está no funil ou que veio sem nome — ela
                não reescreve o que existe. <strong>Recusado</strong> é a linha que o sistema não
                conseguiu entender. Cada uma aparece abaixo com o número dela na planilha.
              </p>

              {/* O MOTIVO DE CADA LINHA, com o numero dela.
                  O contador sozinho conta meia verdade: "3 pulados" numa
                  planilha de 300 contatos nao diz QUAIS, e sobra conferir os
                  300 na mao ou confiar. O caso que mais confunde e o contato
                  que ja estava la com OUTRO NOME e o mesmo telefone. */}
              <Linhas titulo="Recusados" cor="var(--color-red)" itens={resultado.errorDetails} />
              <Linhas titulo="Pulados" cor="var(--color-orange)" itens={resultado.skippedDetails} />
            </>
          ) : (
            <>
              {/* ── 1. O ARQUIVO ── */}
              <input ref={entrada} type="file" accept=".csv,.tsv,.txt,text/csv"
                style={{ display: 'none' }}
                onChange={(e) => escolher(e.target.files?.[0])} />

              {planilha ? (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                  background: 'var(--color-surface-secondary)', borderRadius: 12,
                }}>
                  <span style={{ fontSize: 22, lineHeight: 1 }}>📗</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>
                      {planilha.nome}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      {planilha.linhas.length} linha(s) · {planilha.colunas.length} coluna(s)
                    </div>
                  </div>
                  <button className="ios-btn ios-btn-secondary" type="button"
                    onClick={() => entrada.current?.click()}>
                    Trocar
                  </button>
                </div>
              ) : (
                <>
                  <div
                    onDragOver={(e) => { e.preventDefault(); setArrastando(true) }}
                    onDragLeave={() => setArrastando(false)}
                    onDrop={soltar}
                    onClick={() => entrada.current?.click()}
                    style={{
                      border: `2px dashed ${arrastando ? 'var(--color-blue)' : 'var(--color-separator)'}`,
                      background: arrastando ? 'var(--color-surface-secondary)' : 'transparent',
                      borderRadius: 16, padding: '28px 20px', textAlign: 'center',
                      cursor: 'pointer', transition: 'border-color .15s, background .15s',
                    }}>
                    <div style={{ fontSize: 34, lineHeight: 1, marginBottom: 10 }}>📥</div>
                    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>
                      Arraste a planilha aqui
                    </div>
                    <div style={{
                      fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14,
                    }}>
                      ou escolha o arquivo no computador
                    </div>
                    <button className="ios-btn ios-btn-primary" type="button"
                      onClick={(e) => { e.stopPropagation(); entrada.current?.click() }}>
                      Escolher arquivo
                    </button>
                    <div style={{
                      fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 14,
                    }}>
                      Arquivo <strong>.csv</strong> — separado por ponto e vírgula, vírgula ou
                      tabulação. No Excel: <em>Salvar como → CSV UTF-8</em>.
                    </div>
                  </div>

                  {/* A primeira planilha nunca tem o cabecalho certo. As duas
                      saidas ficam lado a lado: levar o modelo pronto, ou ver o
                      que o sistema ja sabe ler da planilha que ela tem. */}
                  <div style={{
                    display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center',
                    marginTop: 14,
                  }}>
                    <button className="ios-btn ios-btn-secondary" type="button" onClick={baixarModelo}>
                      Baixar modelo
                    </button>
                    <button className="ios-btn ios-btn-secondary" type="button"
                      onClick={() => setVerColunas((v) => !v)}>
                      {verColunas ? 'Esconder as colunas' : 'Colunas que eu entendo'}
                    </button>
                  </div>

                  {verColunas && (
                    <div style={{
                      marginTop: 12, background: 'var(--color-surface-secondary)',
                      borderRadius: 12, padding: '12px 14px',
                    }}>
                      <div style={{
                        fontSize: 12.5, color: 'var(--color-text-secondary)',
                        lineHeight: 1.6, marginBottom: 8,
                      }}>
                        {/* O espaco vai FORA do <code>: dentro dele a fonte monoespacada
                            desenha o espaco largo, e a frase sai com buraco no meio. */}
                        O cabeçalho não precisa ser igual: <code>Fone</code> vira Telefone,{' '}
                        <code>Etapa</code> vira Estágio, <code>Qtd</code> vira quantidade de
                        veículos. Só o <strong>Nome</strong> é obrigatório.
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {CAMPOS_DO_LEAD.map((c) => (
                          <span key={c.chave}
                            className={`ios-badge ${c.obrigatorio ? 'ios-badge-blue' : 'ios-badge-gray'}`}>
                            {c.rotulo}{c.obrigatorio ? ' *' : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* ── 2. O QUE FOI ENTENDIDO ── */}
              {planilha && (
                <>
                  <div className="ios-list-header" style={{ marginTop: 16, paddingLeft: 4 }}>
                    🔎 O que eu entendi
                  </div>
                  <div style={{
                    background: 'var(--color-surface-secondary)', borderRadius: 12, padding: '12px 14px',
                    fontSize: 13.5, lineHeight: 1.6,
                  }}>
                    <div style={{ marginBottom: 8 }}>
                      <strong>{planilha.linhas.length}</strong> linha(s) de dado
                      {semNome > 0 && (
                        <span style={{ color: 'var(--color-orange)' }}>
                          {' '}· {semNome} sem nome, que serão puladas
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {mapeadas.map(([coluna, campo]) => (
                        <span key={coluna} className="ios-badge ios-badge-green" style={{ maxWidth: '100%' }}>
                          {coluna} → {ROTULO[campo] ?? campo}
                        </span>
                      ))}
                    </div>
                    {ignoradas.length > 0 && (
                      <div style={{ marginTop: 10 }}>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 4 }}>
                          Colunas que eu não reconheci — elas <strong>não</strong> serão importadas:
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {ignoradas.map((c) => (
                            <span key={c} className="ios-badge ios-badge-gray">{c}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ── 3. AS PRIMEIRAS LINHAS ── */}
                  <div className="ios-list-header" style={{ marginTop: 16, paddingLeft: 4 }}>
                    👀 As três primeiras, como vão entrar
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {linhasMapeadas(planilha.linhas, planilha.mapa).slice(0, 3).map((l, i) => (
                      <div key={`previa-${i}`} style={{
                        background: 'var(--color-surface-secondary)', borderRadius: 10,
                        padding: '10px 12px', fontSize: 13,
                      }}>
                        <div style={{ fontWeight: 700, marginBottom: 2, overflowWrap: 'anywhere' }}>
                          {l.nome || <span style={{ color: 'var(--color-orange)' }}>sem nome — será pulada</span>}
                        </div>
                        <div style={{ color: 'var(--color-text-secondary)', overflowWrap: 'anywhere' }}>
                          {[l.telefone, l.cidade, l.estagio, l.origem, l.veiculo_modelo]
                            .filter(Boolean).join(' · ') || 'sem mais nada preenchido'}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div style={{
          display: 'flex', gap: 8, justifyContent: 'flex-end', padding: '12px 20px',
          borderTop: '1px solid var(--color-separator)',
        }}>
          {resultado ? (
            <button className="ios-btn ios-btn-primary" onClick={aoFechar}>Ver o funil</button>
          ) : (
            <>
              <button className="ios-btn ios-btn-secondary" onClick={aoFechar}>Cancelar</button>
              <button className="ios-btn ios-btn-primary" onClick={() => void importar()}
                disabled={!planilha || enviando}>
                {/* Sem arquivo o rotulo saia "Importar  linha(s)", com o buraco
                    no meio — o botao esta desligado mesmo, e um numero
                    faltando parece tela com defeito, nao passo que falta. */}
                {enviando ? 'Importando...'
                  : planilha ? `Importar ${planilha.linhas.length} linha(s)` : 'Importar'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * A trilha de tres passos.
 *
 * Numera o que a folha faz: escolher, conferir, importar. O passo do meio e o
 * que importa anunciar — sem ele, quem aperta "Escolher arquivo" nao sabe se o
 * proximo clique ja grava, e e por isso que se desiste de importar.
 */
function Trilha({ passo }) {
  const passos = ['Escolher', 'Conferir', 'Resultado']
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18, flexWrap: 'wrap',
      justifyContent: 'center',
    }}>
      {passos.map((nome, i) => {
        const n = i + 1
        const feito = n < passo
        const atual = n === passo
        return (
          <div key={nome} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              fontSize: 12.5, fontWeight: atual ? 700 : 500,
              color: atual ? 'var(--color-text)' : 'var(--color-text-secondary)',
            }}>
              <span style={{
                width: 20, height: 20, borderRadius: 999, display: 'inline-flex',
                alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700,
                background: atual || feito ? 'var(--color-blue)' : 'var(--color-surface-secondary)',
                color: atual || feito ? '#fff' : 'var(--color-text-secondary)',
              }}>{feito ? '✓' : n}</span>
              {nome}
            </span>
            {n < passos.length && (
              <span style={{ width: 22, height: 1, background: 'var(--color-separator)' }} />
            )}
          </div>
        )
      })}
    </div>
  )
}

/** As linhas de um desfecho — o número da linha na planilha, e o porquê. */
function Linhas({ titulo, cor, itens }) {
  if (!itens?.length) return null
  return (
    <>
      <div className="ios-list-header" style={{ paddingLeft: 4 }}>{titulo}</div>
      <div style={{ background: 'var(--color-surface-secondary)', borderRadius: 10, marginBottom: 12 }}>
        {itens.map((d, i) => (
          <div key={`${titulo}-${d.line}-${i}`} style={{
            display: 'flex', gap: 10, padding: '8px 12px', fontSize: 13,
            borderTop: i ? '1px solid var(--color-separator)' : 'none',
          }}>
            <span style={{
              fontVariantNumeric: 'tabular-nums', color: cor, fontWeight: 600, whiteSpace: 'nowrap',
            }}>linha {d.line}</span>
            <span style={{ overflowWrap: 'anywhere' }}>{d.message}</span>
          </div>
        ))}
      </div>
    </>
  )
}

/** Um número do resultado, com o rótulo embaixo. */
function Numero({ rotulo, valor, cor }) {
  return (
    <div style={{
      background: 'var(--color-surface-secondary)', borderRadius: 10, padding: '10px 12px',
      textAlign: 'center',
    }}>
      <div style={{ fontSize: 24, fontWeight: 700, color: cor, fontVariantNumeric: 'tabular-nums' }}>
        {valor ?? 0}
      </div>
      <div style={{
        fontSize: 10.5, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase',
        color: 'var(--color-text-secondary)',
      }}>{rotulo}</div>
    </div>
  )
}
