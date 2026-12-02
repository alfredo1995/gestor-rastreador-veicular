/**
 * O TEXTO DO CONTRATO, DESENHADO COMO O PDF O DESENHA.
 *
 * ─── O defeito ───────────────────────────────────────────────────────
 *
 * O modelo de contrato e escrito em Markdown, e isso e DECISAO: o renderizador
 * do PDF (`backend-node/src/modules/contracts/contrato-pdf.ts`) trata titulos,
 * negrito, listas, reguas e TABELAS — e as tabelas nao sao enfeite, e onde
 * moram mensalidade, dia de vencimento, forma de pagamento e prazo.
 *
 * Mas o texto tem TRES leitores, e ate 09/10/2026 so um entendia o formato:
 *
 *   1. o PDF ................ Markdown, certo desde 26/08/2026
 *   2. a pagina de assinatura  `white-space: pre-wrap` — CRU
 *   3. a previa do painel ..... uma linha por `<p>`, negrito por heuristica
 *                               ("comeca com CLAUSULA ou numero") — CRU
 *
 * Quem assinava lia `**TERMO DE ADESAO No**`, crases em volta das lacunas, e
 * 112 linhas de `| Campo | Preenchimento |` no lugar das seis tabelas. O
 * contrato padrao tem 575 linhas e 262 trechos em negrito: o cliente recebia
 * uma sopa de pontuacao e o PDF que chegava depois era outro documento aos
 * olhos dele.
 *
 * ─── Por que um componente, e nao um conserto em cada tela ───────────
 *
 * Porque o perigo nao e a tela feia: e as duas pontas DIVERGIREM. O que a
 * pessoa le antes de assinar tem de ser o que o PDF assinado diz. Com a regra
 * escrita duas vezes, uma delas envelhece — e a que envelhece e sempre a que
 * ninguem olha. Aqui ela esta uma vez, e a gramatica abaixo e deliberadamente
 * a MESMA de `contrato-pdf.ts`, bloco por bloco.
 *
 * ─── Por que nao uma biblioteca de Markdown ──────────────────────────
 *
 * Porque o conteudo e escrito pela EMPRESA e esta pagina e PUBLICA, sem login.
 * Renderizador de Markdown de prateleira produz HTML, e HTML de terceiro numa
 * pagina publica pede `dangerouslySetInnerHTML` — que e exatamente o caminho
 * que `contracts.assinatura_desenho` recusa em outro ponto deste mesmo fluxo.
 * Aqui tudo vira elemento React: o texto e escapado pelo proprio React, e nao
 * ha caminho por onde uma tag entre.
 *
 * ─── O que ele trata, e o que nao ────────────────────────────────────
 *
 * Medido no modelo padrao em 09/10/2026: 112 linhas de tabela, 28 titulos `##`,
 * 6 `#`, 3 `###`, 5 reguas, 6 itens de lista, 262 negritos, 6 italicos e 2
 * crases. Nao ha link, citacao nem lista numerada — e por isso nao estao aqui:
 * tratar o que o modelo nao usa e codigo sem prova.
 */

/**
 * Quebra uma linha em pedacos de `**negrito**`, `*italico*` e `` `codigo` ``.
 *
 * O `**` vem ANTES do `*` na alternancia, senao `**x**` casaria como um
 * italico vazio seguido de lixo — e o negrito e o que a lei manda destacar
 * (multa, e o aviso de que rastreamento NAO e seguro).
 *
 * ─── Por que `*` e nao `+` dentro dos marcadores ─────────────────────
 *
 * Porque a VARIAVEL PODE VIR VAZIA, e `**{encarregado_nome}**` com o cadastro
 * em branco vira `****` — quatro asteriscos que nenhum par com `[^*]+` casa, e
 * que iam literais para a tela. Medido na clausula 17 (LGPD) do modelo padrao
 * em 09/10/2026: a empresa nao tinha encarregado cadastrado, e o cliente lia
 * "mediante solicitacao a ****." Com `*`, o marcador vazio casa e desaparece.
 *
 * O campo em branco continua em branco — isso e cadastro, nao desenho. O que
 * esta regra garante e que a FALTA apareca como falta, e nao como pontuacao.
 */
function pedacos(texto) {
  return String(texto)
    .split(/(\*\*[^*\n]*\*\*|\*[^*\n]*\*|`[^`\n]*`)/g)
    .filter((p) => p !== '')
    .map((p, i) => {
      if (p.startsWith('**') && p.endsWith('**') && p.length >= 4) {
        const dentro = p.slice(2, -2)
        return dentro === '' ? null : <strong key={i}>{dentro}</strong>
      }
      if (p.startsWith('*') && p.endsWith('*') && p.length >= 2) {
        const dentro = p.slice(1, -1)
        return dentro === '' ? null : <em key={i}>{dentro}</em>
      }
      // A crase no modelo envolve LACUNA para preencher a mao (`____/____`).
      // Em monoespacado ela continua parecendo uma lacuna; o caractere some.
      if (p.startsWith('`') && p.endsWith('`') && p.length >= 2) {
        const dentro = p.slice(1, -1)
        return dentro === ''
          ? null
          : <span key={i} style={{ fontFamily: 'ui-monospace, Menlo, Consolas, monospace' }}>{dentro}</span>
      }
      return <span key={i}>{p}</span>
    })
    .filter(Boolean)
}

/** Tira a marcacao de um trecho que vai para um lugar sem estilo (celula). */
function semMarcacao(texto) {
  return String(texto).replace(/\*\*/g, '').replace(/\*/g, '').replace(/`/g, '').trim()
}

const TAMANHO_DO_TITULO = [19, 16, 14.5, 13.5]

/**
 * A tabela, com colunas de verdade.
 *
 * `overflow-x: auto` no proprio quadro, e nao na pagina: a tabela de
 * modalidade tem tres colunas e o contrato e lido em 412px de largura, no
 * telefone. Sem isto a PAGINA rola de lado e o botao de assinar sai do campo
 * de visao. E nao e o `TableScroller` do painel: aquele carrega regras de
 * celular pensadas para listagem, e fora de uma listagem elas cortam o
 * conteudo (ver memory/componente-de-tabela-fora-de-tabela).
 */
function Tabela({ bloco }) {
  const linhas = bloco
    .map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => semMarcacao(c)))
    // A linha de separacao do Markdown (|---|---|) nao e conteudo.
    .filter((cs) => !cs.every((c) => /^:?-{2,}:?$/.test(c) || c === ''))
  if (linhas.length === 0) return null
  const [cabecalho, ...corpo] = linhas

  return (
    <div style={{ overflowX: 'auto', margin: '14px 0' }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: linhas[0].length > 2 ? 420 : 0 }}>
        <tbody>
          <tr>
            {cabecalho.map((c, i) => (
              <th key={i} style={{
                textAlign: 'left', padding: '7px 10px', background: 'rgba(120,120,128,0.12)',
                border: '1px solid rgba(120,120,128,0.28)', fontWeight: 700, fontSize: '0.94em',
                verticalAlign: 'top',
              }}>{c}</th>
            ))}
          </tr>
          {corpo.map((cs, l) => (
            <tr key={l}>
              {cs.map((c, i) => (
                <td key={i} style={{
                  padding: '7px 10px', border: '1px solid rgba(120,120,128,0.28)',
                  verticalAlign: 'top', fontSize: '0.94em',
                }}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function TextoDoContrato({ texto }) {
  const linhas = String(texto ?? '').replace(/\r\n?/g, '\n').split('\n')
  const saida = []
  let i = 0

  while (i < linhas.length) {
    const linha = linhas[i] ?? ''
    const t = linha.trim()

    // TABELA: linhas seguidas comecando por `|`, exatamente como o PDF as junta.
    if (t.startsWith('|')) {
      const bloco = []
      while (i < linhas.length && (linhas[i] ?? '').trim().startsWith('|')) {
        bloco.push(linhas[i] ?? '')
        i++
      }
      saida.push(<Tabela key={`t${i}`} bloco={bloco} />)
      continue
    }

    // LISTA: itens seguidos viram UMA lista, e nao um <ul> por item — senao o
    // navegador poe espaco entre cada um e seis itens viram seis blocos.
    if (/^[-*]\s+/.test(t) && !/^-{3,}$/.test(t)) {
      const itens = []
      while (i < linhas.length) {
        const item = /^[-*]\s+(.*)$/.exec((linhas[i] ?? '').trim())
        if (!item || /^-{3,}$/.test((linhas[i] ?? '').trim())) break
        itens.push(item[1] ?? '')
        i++
      }
      saida.push(
        <ul key={`l${i}`} style={{ margin: '8px 0', paddingLeft: 22 }}>
          {itens.map((x, n) => <li key={n} style={{ marginBottom: 4 }}>{pedacos(x)}</li>)}
        </ul>
      )
      continue
    }

    if (t === '') { i++; continue }

    if (/^-{3,}$/.test(t)) {
      saida.push(<hr key={`r${i}`} style={{
        border: 0, borderTop: '1px solid rgba(120,120,128,0.3)', margin: '18px 0',
      }} />)
      i++
      continue
    }

    const titulo = /^(#{1,4})\s+(.*)$/.exec(t)
    if (titulo) {
      const nivel = (titulo[1] ?? '').length
      const Tag = ['h2', 'h3', 'h4', 'h5'][nivel - 1] ?? 'h5'
      saida.push(
        <Tag key={`h${i}`} style={{
          fontSize: TAMANHO_DO_TITULO[nivel - 1] ?? 13.5,
          fontWeight: 700, lineHeight: 1.3,
          margin: nivel === 1 ? '22px 0 10px' : '18px 0 8px',
        }}>{semMarcacao(titulo[2] ?? '')}</Tag>
      )
      i++
      continue
    }

    saida.push(<p key={`p${i}`} style={{ margin: '0 0 9px' }}>{pedacos(t)}</p>)
    i++
  }

  if (saida.length === 0) return <p style={{ margin: 0 }}>Conteúdo do contrato indisponível.</p>
  return <>{saida}</>
}
