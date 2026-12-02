/**
 * A MARCA DA ABA — aplicada antes de qualquer login.
 *
 * ─── O que isto conserta ─────────────────────────────────────────────
 *
 * O painel ja mostrava o logo da empresa por dentro (barra lateral, topo,
 * portal do cliente). A ABA nao: `index.html` e `manifest.json` sao estaticos,
 * iguais para todas as empresas, e diziam "Rastor - Rastreamento Veicular"
 * com o icone do RASTOR — inclusive no dominio proprio da empresa, e
 * inclusive no atalho que a pessoa instala no celular.
 *
 * Em white-label esse e o detalhe que denuncia tudo, porque e o unico pedaco
 * da tela que o cliente nao consegue atribuir a "ainda nao configurei".
 *
 * ─── Por que em JavaScript, e nao um index.html por empresa ──────────
 *
 * Servir um HTML por dominio resolveria sem script — e custaria um bloco de
 * nginx e um novo deploy A CADA EMPRESA. Assim, empresa nova precisa de DNS,
 * certificado e o cadastro; nada de codigo.
 *
 * O preco, dito na cara: a aba nasce com o titulo padrao e troca alguns
 * milissegundos depois. Quem olha com atencao ve o piscar. A alternativa
 * custava um deploy por cliente, e esse preco e maior.
 */

/**
 * A marca deste dominio, pedida UMA vez por carga da pagina.
 *
 * A promessa e compartilhada de proposito: a moldura (aba, icone) e a tela de
 * login perguntam a mesma coisa, e duas chamadas dariam duas respostas iguais
 * e um piscar a mais.
 */
let pedido = null

export function marcaDoDominio() {
  if (!pedido) {
    pedido = fetch('/api/marca', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.data ?? null)
      .catch(() => null)
  }
  return pedido
}

/** Troca (ou cria) um `<link rel="...">` do `<head>`. */
function trocarLink(rel, href, extras = {}) {
  if (!href) return
  // `querySelector` pega o primeiro; os `<link rel="icon">` de tamanhos
  // diferentes viram todos o mesmo icone, de proposito: o navegador reduz
  // bem, e manter um 32x32 do RASTOR ao lado do 512 da empresa faria a aba
  // mostrar a marca errada justamente no tamanho em que ela aparece.
  const existentes = document.head.querySelectorAll(`link[rel="${rel}"]`)
  existentes.forEach((l, i) => { if (i > 0) l.remove() })
  const link = existentes[0] ?? document.head.appendChild(document.createElement('link'))
  link.rel = rel
  link.href = href
  for (const [k, v] of Object.entries(extras)) link.setAttribute(k, v)
}

/**
 * Pergunta a marca deste dominio e aplica no documento.
 *
 * Falha calada de proposito: sem rede ou com a API fora, a aba fica com o
 * padrao — que e exatamente o que ela era antes desta funcao existir. Marca
 * errada na aba nao pode impedir o painel de abrir.
 */
export async function aplicarMarcaDoDominio() {
  try {
    const marca = await marcaDoDominio()
    if (!marca?.proprio) return

    if (marca.titulo) document.title = marca.titulo

    if (marca.icone_url) {
      trocarLink('icon', marca.icone_url, { type: 'image/png' })
      trocarLink('apple-touch-icon', marca.icone_url)
    }

    // O manifesto so troca quando a empresa tem marca propria: o do RASTOR
    // continua sendo um arquivo estatico, servido sem passar pela API.
    trocarLink('manifest', '/api/marca/manifest.webmanifest')

    const nome = document.querySelector('meta[name="apple-mobile-web-app-title"]')
    if (nome && marca.nome) nome.setAttribute('content', marca.nome)
  } catch {
    /* ver o comentario acima: a aba nao derruba o painel */
  }
}
