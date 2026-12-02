#!/usr/bin/env node
/**
 * VISTORIA DO PADRÃO DE UI — tela por tela, medido no código.
 *
 * O padrão foi aprovado em 30/09/2026 e aplicado ao longo de 01/10. Esta
 * varredura existe porque "já apliquei em tudo" é afirmação que envelhece: a
 * cada tela nova, e a cada tela que alguém edita, ela pode deixar de ser
 * verdade — e ninguém percebe, porque nada quebra.
 *
 * O que ela mede, e por que cada item está aqui:
 *
 *   cabecalho   <PageHeader> com ícone, e não um <h1> solto. O <h1> não tem
 *               ícone nem subtítulo, e some no meio da página.
 *   tabela      <table> na tela. Tabela rola para o lado no celular, e a
 *               coluna que importa costuma ser a última.
 *   cartao      ios-card (ou CrudPage, que já entrega cartão).
 *   chip        pílula colorida por tipo de informação.
 *   borda       borderLeft 4px na cor do status.
 *   vazio       estado vazio com ícone grande, nunca tabela vazia nem "0" cru.
 *   secoes      formulário agrupado (ios-list-header / prop `secao`), e cada
 *               seção com ÍCONE — onze seções empilhadas só com texto viram
 *               uma lista de títulos iguais.
 *   letra       LETRA fazendo papel de ícone em botão (o defeito que o dono
 *               apontou três vezes em 01/10).
 *   sigla       SIGLA no `icon=` do cabeçalho da página, ou número no estado
 *               vazio — a quarta vez do mesmo problema, no lugar onde o
 *               detector de botão não olhava.
 *   quebra      cabeçalho flex com botão e SEM flexWrap: o botão sai pela
 *               direita da tela no celular.
 *
 * Nem toda tela precisa de tudo: uma tela só de formulário não tem lista, e o
 * portal público não usa o padrão do painel. Por isso o relatório separa
 * ESPERADO de ausente, e a nota final só conta o que se aplica.
 *
 * Uso: npm run vistoria:ui          (relatório completo)
 *      npm run vistoria:ui -- --só-falhas
 *      npm run conferir:ui              (o que o CI roda: autoteste + trava)
 *
 * `--exigir-tudo` faz a varredura SAIR COM ERRO se alguma tela tiver
 * pendência. Ligado no CI em 01/10/2026, no dia em que as 55 telas chegaram a
 * 100%: a vistoria que so imprime um placar depende de alguem ler o placar, e
 * uma tela nova fora do padrao nao quebra nada — ninguem percebe.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Quantos CAMPOS DE DIGITACAO rotulados a tela tem.
 *
 * Nasceu de um falso positivo: medir formulario por `<label>` acusou cinco
 * telas de "formulario sem secoes" sem que nenhuma delas tivesse formulario.
 * `<label>` e usado para tres coisas diferentes no painel:
 *
 *   1. rotulo de campo de digitacao  — e o unico que e formulario
 *   2. CARTAO clicavel inteiro       — Reajustes envolve o cartao da placa
 *      num `<label className="ios-card">` para o toque pegar o cartao todo
 *   3. caixa de marcar / radio       — "So visualizar" numa barra de filtro
 *
 * So o primeiro conta. E um campo solto tambem nao e formulario: seccionar
 * dois campos e por moldura em volta de nada, entao o limite e QUATRO.
 */
const PISO_PARA_EXIGIR_SECAO = 4

function camposRotulados(txt) {
  const linhas = txt.split('\n')
  let n = 0
  linhas.forEach((l, i) => {
    if (!/<label(\s|>|$)/.test(l)) return
    // Cartao clicavel: o `<label>` E o cartao, nao o rotulo de um campo.
    if (/className="ios-card|className={`ios-card/.test(l)) return
    // O bloco do rotulo: ate o `</label>`, ou doze linhas.
    const bloco = []
    for (let j = i; j < Math.min(linhas.length, i + 12); j++) {
      bloco.push(linhas[j])
      if (linhas[j].includes('</label>')) break
    }
    const corpo = bloco.join(' ')
    if (/type="checkbox"|type="radio"|type={'checkbox'}/.test(corpo)) return
    // Depois do rotulo vem o campo: olha as linhas seguintes.
    const adiante = linhas.slice(i, i + 8).join(' ')
    if (!/<input|<textarea|<select/.test(adiante)) return
    if (/type="checkbox"|type="radio"/.test(adiante) && !/<textarea|<select/.test(adiante)) return
    n++
  })
  // `ios-form-row` e `cadastro-campo` sao campo rotulado por construcao.
  const porClasse = (txt.match(/ios-form-row|cadastro-campo/g) ?? []).length
  return Math.max(n, porClasse)
}

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const dirPaginas = join(raiz, 'src/pages')

/**
 * ─── Os componentes tambem (01/10/2026) ──────────────────────────────
 *
 * A vistoria so varria `src/pages`, e por isso CINCO letras fazendo papel de
 * icone ficaram escondidas: `E` e `X` em AssinaturasDaEmpresa, `X` nos dois
 * modais do CrudPage e `X` no GerarContrato. O dono apontou esse mesmo defeito
 * tres vezes nas telas, nos consertamos nas telas, e ele continuou vivo nos
 * componentes — que aparecem DENTRO das telas, nas mesmas sessoes.
 *
 * Componente nao e tela: nao tem cabecalho de pagina, nao tem lista propria,
 * nao tem estado vazio obrigatorio. Entao deles cobramos so o que vale em
 * qualquer pedaco de interface: LETRA como icone, SECAO sem icone, e cabecalho
 * flex sem quebra.
 */
const dirComponentes = join(raiz, 'src/components')

/**
 * Telas que NÃO seguem o padrão do painel, de propósito.
 *
 * As públicas são vistas pelo CLIENTE FINAL, sem menu e sem sessão: ali o
 * desenho é outro (uma coluna, marca da empresa, sem cabeçalho de painel).
 * Listá-las aqui é a diferença entre uma vistoria útil e uma lista com nove
 * alarmes falsos que ninguém lê.
 */
const FORA_DO_PADRAO = new Set([
])

/**
 * Telas cuja lista é FIXA — ela nunca chega vazia, então cobrar estado vazio
 * delas é cobrar um caso que não existe. Automações tem doze ações escritas no
 * código; Integrações, cinco cartões.
 */
/*
 * EXCECAO RETIRADA em 01/10/2026: `AdminDashboard.jsx` (o Painel Master) e
 * `ApiDocs.jsx` (a API do Portal do Cliente) estavam nesta lista como "painel
 * do dono" e "documento". O dono abriu as duas e pediu o padrao nas duas — a
 * excecao era minha, nao do desenho. Tela que o dono usa e tela do painel,
 * mesmo quando so ele a ve; e documentacao tambem se le num celular.
 */
/**
 * Telas PUBLICAS — abertas pelo CLIENTE FINAL da empresa, por link de
 * mensagem, sem menu e sem sessao.
 *
 * Elas seguem o padrao (cartao, chip, cor por estado, estado vazio com icone),
 * com UMA diferenca: nao tem `<PageHeader>`. O PageHeader e o cabecalho do
 * PAINEL — icone de duas letras, subtitulo, botao de acao —, e numa pagina que
 * a pessoa abre sem nunca ter visto o sistema o cabecalho tem de ser a MARCA
 * DA EMPRESA que esta cobrando, assinando ou perguntando. Cobranca por link e
 * golpe comum o bastante para quem recebe desconfiar: sem remetente
 * reconhecivel no topo, a pagina parece fraude.
 *
 * Entao, para estas, a vistoria exige MARCA no lugar do PageHeader.
 */
const PUBLICAS = new Set([
  'Login.jsx',            // a marca e o logo da empresa (dominio proprio) ou o do RASTOR
  'AssinarContrato.jsx',  // quem contrata, no topo, antes do documento
  'ConferirContrato.jsx',
  'FaturaPublica.jsx',    // quem cobra, antes de qualquer valor
  'NpsRespond.jsx',
  'ReferralLanding.jsx',
])

/**
 * A pagina publica se apresenta? Ou a marca da empresa (logo/nome vindo da
 * API), ou um cabecalho proprio com icone — que e o caso da pagina de
 * conferencia, que nao pertence a empresa nenhuma.
 */
function temMarca(txt) {
  return /logo_url|tenant_logo|empresa\?\.logo|marca\.logo|login-logo|<h1[^>]*>[\s\S]{0,80}<\/h1>/.test(txt)
}

const LISTA_FIXA = new Set([
  'Automations.jsx',    // doze acoes escritas no codigo
  'Integrations.jsx',   // cinco cartoes de integracao
  'Settings.jsx',       // oito blocos de widget do painel inicial
  'AdminDashboard.jsx', // sete numeros da plataforma, sempre os mesmos
  'ApiDocs.jsx',        // os endpoints estao escritos no codigo da tela
])

/**
 * Onde a TABELA é o formato certo, e trocá-la por cartão pioraria.
 *
 * ESTÁ VAZIA, e ficar vazia é o estado saudável — nenhuma tela do painel usa
 * `<table>` hoje.
 *
 * Ela teve UM nome dentro até 07/10/2026: `Migration.jsx`, que mostrava a
 * amostra crua de outro banco numa tabela de oito colunas. O argumento estava
 * escrito aqui e era bom — "em cartão, oito colunas anônimas viram oito linhas
 * de coluna: valor sem hierarquia nenhuma". O que derrubou o argumento foi o
 * componente `DadoDeFicha`, que dá a hierarquia que faltava (nome da coluna
 * pequeno e cinza em cima, valor escuro embaixo); e o que a tabela nunca
 * resolveu é que, num celular, da quinta coluna em diante nada existe sem
 * rolar de lado — numa amostra que só serve para ser CONFERIDA antes de
 * escrever em produção.
 *
 * Mantida aqui, vazia, de propósito: exceção que sobrevive ao motivo que a
 * criou desarma a guarda em silêncio — a próxima `<table>` escrita naquela
 * tela passaria sem uma linha vermelha.
 */
const TABELA_LEGITIMA = new Set([])

const arquivos = readdirSync(dirPaginas).filter((f) => f.endsWith('.jsx')).sort()

/** Um <table> dentro de template string é HTML GERADO (contrato, export), não tela. */
function tabelasDeTela(txt) {
  const semTemplates = txt.replace(/`[^`]*`/gs, '``')
  return (semTemplates.match(/<table/g) || []).length
}

/**
 * Botão cujo conteúdo é 1–2 letras maiúsculas: letra fazendo papel de ícone.
 *
 * `rotulo:` só conta quando o arquivo declara `rowActions` — a mesma chave é
 * usada para COLUNA de planilha (`{ chave: 'ip', rotulo: 'IP' }`), e contar
 * aquilo acusava a Auditoria de ter um botão "IP" que não existe. Guarda que
 * aponta o que está certo é pior que guarda nenhuma: ensina a ignorar a lista.
 */
function letrasComoIcone(bruto) {
  const txt = semComentarios(bruto)
  const achados = []
  for (const m of txt.matchAll(/>([A-Z]{1,2}|\$|@)<\/button>/g)) achados.push(m[1])
  if (/rowActions/.test(txt)) {
    for (const m of txt.matchAll(/rotulo:\s*'([A-Z]{1,2}|\$|@)'/g)) achados.push(m[1])
  }
  return achados
}

/**
 * Cabeçalho flex com botão e sem flexWrap — o botão não desce, ele some.
 *
 * O `flexWrap` pode estar numa linha SEGUINTE do mesmo objeto de estilo, e
 * olhar só a linha do `space-between` acusava cinco cabeçalhos que já estavam
 * certos. O objeto termina no `}}`; é até lá que vale procurar.
 */
/**
 * Cabecalhos de SECAO sem icone.
 *
 * O padrao aprovado em 30/09/2026 e "icone acima da caixa cinza", e dezesseis
 * secoes tinham so o texto. Numa tela como Nova Empresa, que empilha ONZE
 * secoes, elas viram uma lista de titulos iguais — que e exatamente o que as
 * secoes existem para evitar.
 *
 * So mede cabecalho com texto LITERAL: `{titulo}` vindo de um componente
 * (SecaoM, SecaoW, SecaoD...) ja leva o icone pelo proprio componente, e
 * acusa-lo aqui seria cobrar duas vezes a mesma coisa.
 */
/*
 * O SELETOR DE VARIACAO (U+FE0F) TAMBEM E SINAL DE EMOJI.
 *
 * Achado em 07/10/2026: o cabecalho `↔️ Mover para`, do Funil, era acusado de
 * "secao sem icone" — com o icone na frente. A seta U+2194 cai no VAO entre as
 * faixas acima (U+23FA termina antes, U+25AA comeca depois), e e justamente o
 * tipo de glifo que so vira emoji quando vem seguido do seletor U+FE0F.
 *
 * O remendo barato seria acrescentar mais uma faixa de setas. Nao resolveria:
 * o conjunto de simbolos que viram emoji por U+FE0F e grande (⚠️ ✉️ ⏱️ ❗ ...)
 * e cada um abriria a mesma falha de novo, um por vez. O seletor e o que todos
 * tem em comum.
 *
 * Importa porque guarda que acusa o CERTO deixa de ser lida: a tela do Funil
 * aparecia no placar por um icone que esta la, e pendencia falsa permanente
 * transforma o placar inteiro em ruido.
 */
const EMOJI = /[⌚-⌛⏩-⏺Ⓜ▪-➿⬀-⯿\u{1F000}-\u{1FAFF}️]/u

/**
 * SIGLA no lugar do icone — no cabecalho da pagina e no estado vazio.
 *
 * Duas formas do mesmo defeito, e as duas sobreviveram a TRES correcoes de
 * "letra como icone" porque o detector antigo so olhava BOTAO:
 *
 *   <PageHeader icon="V" />                    um quadrado com a letra V
 *   <div className="ios-empty-icon">0</div>    um zero gigante no meio da tela
 *
 * Sigla precisa ser decifrada ("FC" e Fluxo de Caixa? Fatura Cancelada?), e
 * quem nao conhece o sistema nao decifra. Numero e pior: parece um VALOR
 * medido — "o sistema contou e deu zero" — justo onde a pessoa precisa saber o
 * que apareceria ali.
 *
 * Achado em 01/10/2026, na QUARTA vez que o dono apontou o mesmo problema:
 * 42 cabecalhos e 4 estados vazios.
 */
/*
 * SIGLA e 1–3 caracteres MAIUSCULOS (ou digitos) — nunca palavra minuscula.
 *
 * O detector aceitava `[A-Za-z0-9]{1,3}` e, na primeira rodada depois de
 * cobrir a grafia de objeto, acusou o Dashboard por `icon: 'car'` e
 * `icon: 'add'`. Os dois estao CERTOS: sao NOMES de icone, irmaos de `user`,
 * `alert` e `wrench` na mesma lista — so passaram no filtro por terem tres
 * letras.
 *
 * Guarda que aponta o que esta certo e pior que guarda nenhuma: ensina a
 * ignorar a lista inteira, e era justamente a lista que trazia o menu. O
 * defeito real sempre se escreve em CAIXA ALTA (`MP`, `FC`, `D`), porque a
 * sigla nasce de iniciais; nome de icone se escreve em minuscula.
 */
const SIGLA = '[A-Z0-9]{1,3}'

/**
 * BOTAO COM TAMANHO PROPRIO — o que desfaz o padrao sem quebrar nada.
 *
 * O dono olhou um print de Indicacoes em 02/10/2026 e disse: "quero todos os
 * botoes com esse tamanho". O tamanho passou a morar em tres variaveis do
 * `cupertino.css` (`--btn-altura`, `--btn-corpo`, `--btn-raio`), e naquele dia
 * 123 propriedades de tamanho foram tiradas de dentro do `style=` de 23
 * arquivos — porque estilo na tag VENCE a folha de estilo, em silencio.
 *
 * E esse silencio que torna a guarda necessaria. Um `fontSize: 13` escrito num
 * botao novo nao da erro de build, nao acende o lint e nao aparece em revisao
 * de codigo: ele so faz AQUELE botao ficar diferente dos outros, e so quem
 * puser as duas telas lado a lado percebe. Foi exatamente assim que o painel
 * chegou a ter tres tamanhos de botao ao mesmo tempo (17px no CSS, de 11 a
 * 16px nas telas, 11,5px nos cartoes).
 *
 * O que ela NAO acusa, e por que:
 *   - `width`, `flex`, `minWidth`  — e largura, nao tamanho do botao; o botao
 *     de linha inteira continua sendo de linha inteira.
 *   - as telas publicas (`PUBLICAS`) — o cliente final abre uma pagina de UMA
 *     acao no telefone, sem nunca ter visto o sistema; ali o alvo de toque
 *     grande vale mais do que combinar com um painel que ele nao ve.
 *   - `AcaoBtn.jsx` — e a REFERENCIA do tamanho, e ele le as variaveis do CSS.
 */
const TAMANHO_DE_BOTAO = new Set([
  'fontSize', 'padding', 'paddingTop', 'paddingBottom', 'paddingLeft',
  'paddingRight', 'minHeight', 'height', 'lineHeight', 'letterSpacing',
])

/** Fim da tag aberta em `i`, contando chaves e aspas (JSX nao e HTML). */
function fimDaTag(txt, i) {
  let prof = 0
  let aspas = null
  for (let j = i; j < txt.length; j++) {
    const c = txt[j]
    if (aspas) {
      if (c === '\\') { j++; continue }
      if (c === aspas) aspas = null
    } else if (c === '"' || c === "'" || c === '`') aspas = c
    else if (c === '{') prof++
    else if (c === '}') prof--
    else if (c === '>' && prof === 0) return j
  }
  return -1
}

/** Chaves de nivel 1 do objeto de `style={{...}}` da tag, ou []. */
function chavesDoEstilo(tag) {
  const k = tag.indexOf('style={{')
  if (k < 0) return []
  let prof = 1
  let aspas = null
  let j = k + 'style={{'.length
  const ini = j
  let fim = -1
  for (; j < tag.length; j++) {
    const c = tag[j]
    if (aspas) {
      if (c === '\\') { j++; continue }
      if (c === aspas) aspas = null
    } else if (c === '"' || c === "'" || c === '`') aspas = c
    else if (c === '{') prof++
    else if (c === '}') { prof--; if (prof === 0) { fim = j; break } }
  }
  if (fim < 0) return []
  const corpo = tag.slice(ini, fim)
  const chaves = []
  let p = 0
  let a = null
  let comeco = 0
  const itens = []
  for (let j2 = 0; j2 < corpo.length; j2++) {
    const c = corpo[j2]
    if (a) {
      if (c === '\\') { j2++; continue }
      if (c === a) a = null
    } else if (c === '"' || c === "'" || c === '`') a = c
    else if (c === '(' || c === '{' || c === '[') p++
    else if (c === ')' || c === '}' || c === ']') p--
    else if (c === ',' && p === 0) { itens.push(corpo.slice(comeco, j2)); comeco = j2 + 1 }
  }
  itens.push(corpo.slice(comeco))
  for (const it of itens) {
    const s = it.trim()
    if (!s.includes(':')) continue
    chaves.push(s.split(':')[0].trim().replace(/^['"]|['"]$/g, ''))
  }
  return chaves
}

/** Lista das propriedades de tamanho escritas no `style=` de algum <button>. */
function botoesComTamanhoProprio(bruto) {
  const txt = semComentarios(bruto)
  const achados = []
  let i = 0
  for (;;) {
    const k = txt.indexOf('<button', i)
    if (k < 0) break
    const f = fimDaTag(txt, k)
    if (f < 0) break
    for (const ch of chavesDoEstilo(txt.slice(k, f + 1))) {
      if (TAMANHO_DE_BOTAO.has(ch)) achados.push(ch)
    }
    i = f + 1
  }
  return achados
}

/**
 * O codigo sem os COMENTARIOS.
 *
 * O comentario que explica um defeito costuma CITAR o defeito — foi o que
 * aconteceu em 01/10/2026: a Sidebar, logo depois de trocar as 71 siglas por
 * icones de verdade, passou a ser acusada de ter `icon="X"`, porque a frase
 * que conta a historia escreve a grafia antiga. Guarda que acusa o arquivo
 * recem-consertado ensina a ignorar a lista — e o proximo achado de verdade
 * morre junto.
 *
 * Tira bloco `/* ... *\/` e linha cujo primeiro caractere e `//` ou `*`. Nao
 * tenta ser um parser: `//` no meio da linha fica (uma URL em `https://` nao
 * pode levar o resto da linha embora).
 */
function semComentarios(txt) {
  return txt
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*)/.test(l))
    .join('\n')
}

function siglasComoIcone(bruto) {
  const txt = semComentarios(bruto)
  const achados = []
  for (const m of txt.matchAll(new RegExp(`icon="(${SIGLA})"`, 'g'))) achados.push(`icon="${m[1]}"`)
  for (const m of txt.matchAll(new RegExp(`ios-empty-icon"[^>]*>\\s*(${SIGLA})\\s*<`, 'g'))) achados.push(`vazio "${m[1]}"`)
  /*
   * A QUINTA grafia da mesma coisa: `icon:` como PROPRIEDADE DE OBJETO, e nao
   * atributo JSX.
   *
   *   { path: '/tracking', icon: 'MP', label: 'Mapa / Posições' }
   *
   * Em 01/10/2026 a vistoria deu `63 de 63 (100%)` e `25 componentes, nenhum
   * com pendência` enquanto o MENU LATERAL INTEIRO — os 71 itens, todas as
   * telas do sistema — era um quadradinho com duas letras. O dono abriu o
   * painel e disse "faltando icone", na QUINTA vez que aponta este defeito.
   *
   * O detector so olhava `icon="X"` com aspas duplas, que e como o JSX
   * escreve. Aspas simples depois de dois-pontos nao casavam com nada, e a
   * lista de dados do menu passava inteira.
   *
   * A licao e a mesma de [[guarda-de-texto-prova-que-reprova]]: o defeito nao
   * volta porque alguem desfez o conserto; volta porque e escrito de um jeito
   * que a guarda nao le. Ao consertar um achado destes, conserte a FERRAMENTA
   * — foi por nao fazer isso que esta mesma linha ja custou quatro rodadas.
   */
  for (const m of txt.matchAll(new RegExp(`\\bicon:\\s*'(${SIGLA})'`, 'g'))) achados.push(`icon: '${m[1]}'`)
  /*
   * A SEXTA grafia: sigla gigante por `fontSize` inline, sem classe nenhuma.
   *
   *   <div style={{ fontSize: 48, marginBottom: 12 }}>M</div>
   *
   * Era o estado vazio da tela de Sincronizacao, e sobreviveu a TODAS as
   * rodadas anteriores porque o detector de estado vazio procurava a classe
   * `ios-empty-icon` — e esta tela nunca a usou. O dono mandou o print em
   * 01/10/2026: um "M" preto de 48px no meio do cartao, que parece valor
   * medido pelo sistema e nao ilustracao.
   *
   * O piso de 24px separa ICONE de texto grande legitimo; abaixo disso e
   * tipografia comum, e acusar aquilo seria ensinar a ignorar a lista.
   */
  for (const m of txt.matchAll(/fontSize: ?(\d{2,3})[^>]{0,80}>\s*([A-Za-z0-9])\s*</g)) {
    if (Number(m[1]) >= 24) achados.push(`${m[1]}px "${m[2]}"`)
  }
  /*
   * A SETIMA grafia: `pageIcon`, que e o `icon` do cabecalho entrando pela
   * porta dos fundos.
   *
   *   <CrudPage pageIcon="PL" pageColor="teal" ... />
   *
   * A tela que usa `CrudPage` nao escreve `<PageHeader icon=...>`: ela passa
   * `pageIcon`, e o CrudPage repassa. O detector so conhecia o nome de dentro,
   * entao em 09/10/2026 a vistoria dava 63 de 63 (100%) enquanto DEZESSEIS
   * telas — Planos, Veiculos, Usuarios, Chips, Faturas... — tinham um
   * quadradinho teal com "PL", "VE", "US", "CH", "FA" no topo.
   *
   * E a mesma licao da quinta e da sexta grafia, pela terceira vez:
   * [[guarda-so-ve-onde-voce-aponta]]. A guarda nao varre o painel — varre o
   * nome que alguem lembrou de escrever nela. Quando um achado destes
   * aparecer, conserte a FERRAMENTA antes da tela.
   */
  for (const m of txt.matchAll(new RegExp(`pageIcon="(${SIGLA})"`, 'g'))) achados.push(`pageIcon="${m[1]}"`)
  return achados
}

function secoesSemIcone(txt) {
  const achados = []
  const re = /className="ios-list-header"[^>]*>([^<{}]{2,80})</g
  let m
  while ((m = re.exec(txt)) !== null) {
    const titulo = m[1].trim()
    if (!titulo) continue
    if (EMOJI.test(titulo)) continue
    achados.push(titulo)
  }
  return achados
}

function cabecalhosSemQuebra(txt) {
  const linhas = txt.split('\n')
  let n = 0
  linhas.forEach((l, i) => {
    if (!l.includes("justifyContent: 'space-between'")) return
    const corpo = []
    for (let j = i; j < Math.min(linhas.length, i + 12); j++) {
      corpo.push(linhas[j])
      if (linhas[j].includes('}}')) break
    }
    if (/flexWrap|wrap: 'wrap'/.test(corpo.join(' '))) return
    const adiante = linhas.slice(i + 1, i + 13).join(' ')
    if (!/<button|ios-btn/.test(adiante)) return
    // O defeito é TÍTULO de um lado e botões do outro: o título ocupa a
    // largura e empurra o botão para fora. Um rodapé com "Voltar" e "Próximo"
    // nas pontas também usa `space-between`, e ali ele está CERTO — os dois
    // botões cabem. Acusar esses era mandar consertar o que não quebra.
    if (!/<h1|app-page-title|sectionTitle|fontWeight: 700|<h2/.test(adiante)) return
    n++
  })
  return n
}

/**
 * O BOTAO CENTRALIZADO (pedido do dono em 02/10/2026: "padronizar para que
 * todos os botoes do Rastor fique centralizado").
 *
 * Aqui nao se mede tela por tela de proposito: a regra vale para os 411 botoes
 * de uma vez porque mora no CSS, como regra de ELEMENTO. O que pode se perder
 * em silencio e a propria regra — apagada numa limpeza de CSS, nenhum teste
 * fica vermelho, nada deixa de compilar, e os botoes voltam a se alinhar cada
 * um para um lado. E a familia de defeito de [[configuracao-que-nao-faz-nada]]:
 * a linha some e o sistema continua funcionando errado.
 *
 * Mede as tres pecas do padrao, no arquivo de estilo:
 *   1. `button { ... justify-content: center }` — o conteudo no meio do botao
 *   2. `.acoes-cartao { justify-content: center }` — a linha de acoes do cartao
 *   3. `.status-filter-card { ... align-items: center }` — os cartoes de contagem
 */
function regraDeBotaoCentralizado(css) {
  const faltas = []
  const bloco = (seletor) => {
    // Pega o PRIMEIRO bloco do seletor (o bloco-base; os de media query vem
    // depois e so reforcam). Sem ancora no inicio da linha, `.acoes-cartao`
    // casaria tambem dentro de comentario.
    const escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(^|\\n)${escapado}\\s*\\{([^}]*)\\}`)
    const m = re.exec(css)
    return m ? m[2] : null
  }
  const b = bloco('button')
  if (!b || !/justify-content:\s*center/.test(b) || !/align-items:\s*center/.test(b)) {
    faltas.push('button sem a regra de centro')
  }
  const a = bloco('.acoes-cartao')
  if (!a || !/justify-content:\s*center/.test(a)) {
    faltas.push('.acoes-cartao sem justify-content: center')
  }
  const f = bloco('.status-filter-card')
  if (!f || !/align-items:\s*center/.test(f)) {
    faltas.push('.status-filter-card sem align-items: center')
  }
  return faltas
}

/**
 * LISTA EM FAIXA DE LARGURA CHEIA — o que o dono chama de "planilha".
 *
 * Esta vistoria aprovou 100% das telas enquanto ele pedia, tres vezes em
 * 07/10/2026 e de novo em 09/10, "transforma em card as planilhas". O pedido
 * nunca foi sobre a existencia do cartao: as telas JA tinham um cartao por
 * registro. Era a FAIXA — uns 1.200px por registro para mostrar quatro dados
 * curtos, com meia tela de branco a direita e oito registros que nao cabem
 * numa tela.
 *
 * Mede-se sem opiniao: um `.map(` que produz cartao precisa estar dentro de um
 * container em GRADE (`<ListaEmGrade>`, `auto-fill`, `auto-fit` ou
 * `gridTemplateColumns`). Olha-se so o container IMEDIATO — ate seis linhas
 * acima do `.map(` —, porque e ele que decide a largura do cartao.
 *
 * Cada excecao abaixo esta nomeada com o motivo: lista que ja vive dentro de
 * uma coluna, sanfona que abre uma grade dentro de si, e bloco de pagina (um
 * por canal, um por modulo) que nao e registro nenhum.
 */
const SEM_GRADE_DE_PROPOSITO = new Map([
  ['Migration.jsx', 'lista de tabelas em sanfona; a amostra, dentro, e grade'],
  ['Settings.jsx', 'lista de ajuste com interruptor a direita — e a forma do iOS'],
  ['Leads.jsx', 'cartao de lead dentro da coluna do funil'],
  ['Agenda.jsx', 'cartao por instalador, com os dias dentro'],
  ['WhatsAppMassa.jsx', 'uma secao por canal, nao um registro por linha'],
  ['Precos.jsx', 'um bloco por modulo, com a grade de pacotes dentro'],
  ['BulkImport.jsx', 'linhas recusadas: texto de erro, em caixa com rolagem'],
  ['Clients.jsx', 'listas internas do modal, ja na largura do modal'],
  ['ApiDocs.jsx', 'documento'],
  ['Auditoria.jsx', 'linha do tempo por dia: a ordem no tempo e o conteudo'],
  ['Strategic.jsx', 'linhas de um indicador dentro do cartao dele'],
  ['Contracts.jsx', 'checklist do contrato: itens de um documento, em ordem'],
  ['Cobrancas.jsx', 'capacidades do gateway escolhido, nao uma lista'],
  ['ServiceOrders.jsx', 'opcoes de <select>'],
  ['Fiscal.jsx', 'opcoes de <select> de provedor'],
  ['InfoUpdates.jsx', 'grade propria da tela (iu-grid)'],
  ['Reports.jsx', 'cabecalho de coluna e linhas internas de um cartao'],
])

/**
 * O ELEMENTO QUE O `.map(` PRODUZ — e os dois falsos positivos que ele evita.
 *
 * Nem todo `.map(` perto de um `borderLeft` e uma lista de registros. Na
 * primeira rodada este detector acusou Observabilidade duas vezes, e as duas
 * estavam certas: um `.map(` que produz os BOTOES de janela (7d/30d/90d) no
 * cabecalho, e um `Math.max(...w.dias.map(...))` que nem JSX e. Por isso:
 *
 *  - so conta `.map(` em posicao de filho JSX (a linha abre com `{`);
 *  - so conta quando o PRIMEIRO elemento aberto e um recipiente (`div`,
 *    `label`, `section`...), nunca um botao, uma opcao ou um pedaco de texto.
 */
const NAO_E_CARTAO = new Set(['button', 'option', 'span', 'a', 'input', 'strong', 'em', 'code', 'br', 'img', 'Chip', 'ChipA', 'ChipR', 'ChipO'])

function listasEmFaixa(txt, arq) {
  if (SEM_GRADE_DE_PROPOSITO.has(arq)) return []
  const linhas = txt.split(/\r?\n/)
  const achados = []
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i].trim()
    if (!linha.startsWith('{') || !/\.map\(/.test(linha)) continue

    const corpo = linhas.slice(i, i + 12).join('\n')
    const primeiraTag = corpo.match(/<([A-Za-z][\w.]*)/)
    if (!primeiraTag || NAO_E_CARTAO.has(primeiraTag[1])) continue
    if (!/ios-card|borderLeft/.test(corpo)) continue

    // O container imediato esta em grade?
    let j = i - 1
    while (j >= 0 && !linhas[j].trim()) j--
    const container = linhas.slice(Math.max(0, j - 5), j + 1).join(' ')
    if (/ListaEmGrade|auto-fill|auto-fit|gridTemplateColumns/.test(container)) continue
    achados.push(i + 1)
  }
  return achados
}

const relatorio = []

for (const arq of arquivos) {
  const txt = readFileSync(join(dirPaginas, arq), 'utf8')
  const viaCrud = txt.includes('<CrudPage')
  const temLista = viaCrud || /\.map\(/.test(txt)
  /**
   * Formulário de VERDADE tem rótulo E tem tamanho. Um `<select>` de mês ou
   * uma caixa de busca são filtro, e exigir "seções" neles acusava Fluxo de
   * Caixa, NPS e Comissões de não agrupar um formulário que elas não têm.
   * Ver `camposRotulados`, no topo, para os três usos de `<label>`.
   */
  const temForm = camposRotulados(txt) >= PISO_PARA_EXIGIR_SECAO

  const m = {
    // O CrudPage RENDERIZA o PageHeader (components/CrudPage.jsx): a tela
    // passa `pageIcon`/`pageColor` e ele monta o cabeçalho. Contar só o
    // `<PageHeader` escrito à mão acusava 17 telas que estão certas.
    cabecalho: viaCrud || txt.includes('<PageHeader') || (PUBLICAS.has(arq) && temMarca(txt)),
    tabela: TABELA_LEGITIMA.has(arq) ? 0 : tabelasDeTela(txt),
    // Tres grafias para a mesma coisa no painel: a classe `ios-card`, o
    // objeto `cardStyle` e o objeto `card` (Leads, Dunning, Agenda).
    cartao: viaCrud || /ios-card|cardStyle|const card = \{/.test(txt),
    // O painel escreve pílula de três jeitos: `999`, `20` e o token
    // `--radius-full` (Clients, Veículos). Medir só o primeiro dizia que
    // Clientes não tinha chip — e o cartão dele é feito deles.
    chip: viaCrud || /borderRadius: 999|borderRadius: 20|radius-full|ios-badge|<Chip|ChipInfo|chip:\s*'/.test(txt),
    borda: viaCrud || txt.includes('borderLeft'),
    // Ícone de estado vazio: 46px quando ocupa a página, 36–38px quando mora
    // dentro de um cartão. Medir só o primeiro acusava quem tinha o segundo.
    vazio: viaCrud || LISTA_FIXA.has(arq) || /ios-empty|fontSize: 3[6-9]|fontSize: 4[0-9]/.test(txt),
    // Clientes agrupa com uma funcao local `secao(titulo, filhos)` e o seu
    // proprio `iconeDeSecao` — nao usa a classe do painel, mas entrega o
    // mesmo desenho. Medir so pela classe acusava a tela mais trabalhada.
    secoes: !temForm || viaCrud || /ios-list-header|secao:|SecaoTitulo|cadastro-campo|const secao|iconeDeSecao|<Secao\b/.test(txt),
    letras: letrasComoIcone(txt),
    quebra: cabecalhosSemQuebra(txt),
    secoesCruas: secoesSemIcone(txt),
    siglas: siglasComoIcone(txt),
    // A publica fica de fora: ver o comentario do detector.
    botoes: PUBLICAS.has(arq) ? [] : botoesComTamanhoProprio(txt),
    faixas: listasEmFaixa(txt, arq),
  }

  relatorio.push({ arq, viaCrud, temLista, temForm, fora: FORA_DO_PADRAO.has(arq), m })
}

/**
 * AUTOTESTE — prova que a vistoria REPROVA, e nao so que ela aprova.
 *
 * Guarda que nunca falha num caso montado de proposito nao esta medindo nada:
 * ja aconteceu tres vezes neste repositorio. Aqui ele prova o EXTRATOR
 * (quantos campos cada trecho tem) e o VEREDITO (se cobra secao), porque
 * extrator cego com casador certo da verde do mesmo jeito.
 *
 * Uso: node scripts/vistoria-padrao-ui.mjs --autoteste
 */
if (process.argv.includes('--autoteste')) {
  const casos = [
    {
      nome: 'cinco campos sem seção: EXTRAI 5 e REPROVA',
      txt: `
        <div><label>Nome</label><input value={a} /></div>
        <div><label>CPF</label><input value={b} /></div>
        <div><label>E-mail</label><input value={c} /></div>
        <div><label>Telefone</label><input value={d} /></div>
        <div><label>Observação</label><textarea value={e} /></div>`,
      campos: 5,
      cobraSecao: true,
    },
    {
      nome: 'cinco campos COM cabeçalho de seção: aprova',
      txt: `
        <div className="ios-list-header">👤 Dados</div>
        <div><label>Nome</label><input value={a} /></div>
        <div><label>CPF</label><input value={b} /></div>
        <div><label>E-mail</label><input value={c} /></div>
        <div><label>Telefone</label><input value={d} /></div>
        <div><label>Observação</label><textarea value={e} /></div>`,
      campos: 5,
      cobraSecao: false,
    },
    {
      nome: 'dois campos: EXTRAI 2 e não cobra (seção de dois é moldura vazia)',
      txt: `
        <div><label>Valor</label><input value={a} /></div>
        <div><label>Observação</label><textarea value={b} /></div>`,
      campos: 2,
      cobraSecao: false,
    },
    {
      nome: 'cinco CARTÕES clicáveis (label = ios-card): EXTRAI 0',
      txt: `
        <label className="ios-card"><input type="checkbox" />ABC1D23</label>
        <label className="ios-card"><input type="checkbox" />ABC1D24</label>
        <label className="ios-card"><input type="checkbox" />ABC1D25</label>
        <label className="ios-card"><input type="checkbox" />ABC1D26</label>
        <label className="ios-card"><input type="checkbox" />ABC1D27</label>`,
      campos: 0,
      cobraSecao: false,
    },
    {
      nome: 'cinco caixas de marcar numa barra: EXTRAI 0',
      txt: `
        <label><input type="checkbox" checked={a} />Só visualizar</label>
        <label><input type="checkbox" checked={b} />Só ativos</label>
        <label><input type="checkbox" checked={c} />Com fatura</label>
        <label><input type="checkbox" checked={d} />Sem chip</label>
        <label><input type="checkbox" checked={e} />Vencidos</label>`,
      campos: 0,
      cobraSecao: false,
    },
    {
      nome: 'cabeçalho com SIGLA: ACUSA',
      txt: `<PageHeader title="Veículos" icon="V" color="orange" />`,
      siglas: ['icon="V"'],
    },
    {
      nome: 'cabeçalho do CrudPage com SIGLA (pageIcon): ACUSA',
      txt: `<CrudPage title="Planos" pageIcon="PL" pageColor="teal" />`,
      siglas: ['pageIcon="PL"'],
    },
    {
      nome: 'cabeçalho do CrudPage com EMOJI (pageIcon): não acusa',
      txt: `<CrudPage title="Planos" pageIcon="🏷️" pageColor="teal" />`,
      siglas: [],
    },
    {
      nome: 'cabeçalho com EMOJI: não acusa',
      txt: `<PageHeader title="Veículos" icon="🚗" color="orange" />`,
      siglas: [],
    },
    {
      nome: 'estado vazio com ZERO: ACUSA',
      txt: `<div className="ios-empty-icon">0</div>`,
      siglas: ['vazio "0"'],
    },
    {
      nome: 'estado vazio com emoji: não acusa',
      txt: `<div style={{ fontSize: 46 }}>🚗</div>`,
      siglas: [],
    },
    {
      // O defeito real da tela de Sincronizacao (01/10/2026): sem classe
      // nenhuma, so `fontSize` inline. Ver a sexta grafia em siglasComoIcone.
      nome: 'letra gigante por fontSize, sem classe: ACUSA',
      txt: `<div style={{ fontSize: 48, marginBottom: 12 }}>M</div>`,
      siglas: ['48px "M"'],
    },
    {
      nome: 'texto pequeno (14px) com uma letra: não acusa',
      txt: `<span style={{ fontSize: 14 }}>M</span>`,
      siglas: [],
    },
    /*
     * A grafia de OBJETO, que deixou o menu lateral inteiro passar por 100%.
     * Os quatro casos abaixo existem juntos de proposito: os dois primeiros
     * provam que a regra PEGA, e os dois ultimos provam que ela nao pega o que
     * esta certo — foram eles que apareceram na primeira rodada (`icon: 'car'`
     * no Dashboard, e a frase de comentario que cita a grafia antiga).
     */
    {
      nome: "item de menu com SIGLA (icon: 'MP'): ACUSA",
      txt: `const itens = [{ path: '/tracking', icon: 'MP', label: 'Mapa' }]`,
      siglas: ["icon: 'MP'"],
    },
    {
      nome: "item de menu com uma letra (icon: 'D'): ACUSA",
      txt: `const itens = [{ path: '/', icon: 'D', label: 'Dashboard' }]`,
      siglas: ["icon: 'D'"],
    },
    {
      nome: "NOME de ícone minúsculo (icon: 'car'): não acusa",
      txt: `const kpis = [{ title: 'Veículos', icon: 'car', family: 'success' }]`,
      siglas: [],
    },
    {
      nome: 'sigla citada DENTRO de comentário: não acusa',
      txt: `/* o detector so conhecia a grafia icon="X" do JSX */\nconst itens = []`,
      siglas: [],
    },
    {
      nome: 'seção com ícone: não acusa',
      txt: `<div className="ios-list-header">🏢 Dados da Empresa</div>`,
      secoesCruas: [],
    },
    {
      nome: 'seção SEM ícone: ACUSA pelo nome',
      txt: `<div className="ios-list-header">Dados da Empresa</div>`,
      secoesCruas: ['Dados da Empresa'],
    },
    {
      /* A seta sozinha nao esta em nenhuma faixa de emoji; o que a torna emoji
         e o U+FE0F logo depois. Sem este caso, o remendo acima pode ser
         desfeito sem nada ficar vermelho. */
      nome: 'seção com SETA + seletor de variação: não acusa',
      txt: `<div className="ios-list-header">↔️ Mover para</div>`,
      secoesCruas: [],
    },
    {
      nome: 'seção com ícone e style no meio: não acusa',
      txt: `<div className="ios-list-header" style={{ marginTop: 16 }}>⚙️ Modo</div>`,
      secoesCruas: [],
    },
    {
      nome: 'título vindo de componente ({titulo}): não acusa',
      txt: `<div className="ios-list-header">{titulo}</div>`,
      secoesCruas: [],
    },
    {
      nome: 'quatro ios-form-row sem seção: EXTRAI 4 e REPROVA',
      txt: `
        <div className="ios-form-row"><label>A</label></div>
        <div className="ios-form-row"><label>B</label></div>
        <div className="ios-form-row"><label>C</label></div>
        <div className="ios-form-row"><label>D</label></div>`,
      campos: 4,
      cobraSecao: true,
    },
    {
      // Prova que a guarda do botao centralizado REPROVA: CSS com os tres
      // seletores e sem nenhuma das tres declaracoes.
      nome: 'CSS sem a regra de botao centralizado: ACUSA as tres pecas',
      css: `button { font-family: inherit; }
.acoes-cartao { gap: 6px; }
.status-filter-card { display: flex; align-items: flex-start; }`,
      regraBotao: [
        'button sem a regra de centro',
        '.acoes-cartao sem justify-content: center',
        '.status-filter-card sem align-items: center',
      ],
    },
    {
      nome: 'CSS com a regra de botao centralizado: não acusa',
      css: `button { display: inline-flex; align-items: center; justify-content: center; }
.acoes-cartao { justify-content: center; }
.status-filter-card { display: flex; align-items: center; justify-content: center; }`,
      regraBotao: [],
    },

    /*
     * O tamanho do botao. Os dois primeiros provam que a guarda REPROVA (um
     * com o estilo numa linha so, outro com o objeto quebrado em varias, que e
     * como a maioria das telas escreve). Os tres de baixo provam que ela nao
     * acusa quem esta certo — e cada um deles ja seria um falso positivo de um
     * detector feito por regex solta sobre o arquivo:
     *
     *   - `fontSize` num <div> DENTRO do botao e texto de apoio, nao o botao;
     *   - `width`/`flex` sao largura, nao tamanho;
     *   - `fontSize` no `style` de outra tag perto nao e do botao.
     */
    {
      nome: 'botão com fontSize e padding na tag: ACUSA os dois',
      txt: `<button className="ios-btn" style={{ padding: '6px 12px', fontSize: 13, background: 'red' }}>Editar</button>`,
      botoes: ['padding', 'fontSize'],
    },
    {
      nome: 'botão com o estilo quebrado em várias linhas: ACUSA',
      txt: `
        <button
          onClick={() => vai()}
          style={{
            border: '1px solid var(--color-separator)', borderRadius: 6,
            background: 'var(--color-bg-elevated, #fff)',
            minHeight: 50, padding: '6px 8px',
          }}
        >Dia</button>`,
      botoes: ['minHeight', 'padding'],
    },
    {
      nome: 'botão sem tamanho, só cor e largura: não acusa',
      txt: `<button className="ios-btn ios-btn-primary" style={{ width: '100%', flex: 1, background: '#007AFF' }}>Salvar</button>`,
      botoes: [],
    },
    {
      nome: 'fontSize num <div> DENTRO do botão (texto de apoio): não acusa',
      txt: `
        <button className="ios-btn ios-btn-secondary" style={{ width: '100%' }}>
          Inativar
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Mantém no banco</div>
        </button>`,
      botoes: [],
    },
    {
      nome: 'fontSize numa tag vizinha, fora do botão: não acusa',
      txt: `
        <span style={{ fontSize: 13 }}>3 de 8</span>
        <button className="ios-btn" onClick={ir}>Próxima</button>`,
      botoes: [],
    },
    {
      nome: 'cartao por registro em FAIXA de largura cheia: ACUSA',
      faixas: [3],
      txt: `
        <div>
          {itens.map((c) => (
            <div key={c.id} className="ios-card" style={{ padding: 14, marginBottom: 10, borderLeft: '4px solid green' }}>
              <strong>{c.nome}</strong>
            </div>
          ))}
        </div>`,
    },
    {
      nome: 'o mesmo cartao dentro de <ListaEmGrade>: nao acusa',
      faixas: [],
      txt: `
        <ListaEmGrade min={320}>
          {itens.map((c) => (
            <div key={c.id} className="ios-card" style={{ padding: 14, borderLeft: '4px solid green' }}>
              <strong>{c.nome}</strong>
            </div>
          ))}
        </ListaEmGrade>`,
    },
    {
      nome: 'grade escrita a mao (auto-fill) no container: nao acusa',
      faixas: [],
      txt: `
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {itens.map((c) => (
            <div key={c.id} className="ios-card" style={{ borderLeft: '4px solid green' }}>{c.nome}</div>
          ))}
        </div>`,
    },
    {
      nome: 'BOTOES do cabecalho perto de um cartao: nao acusa (falso positivo real, Observabilidade)',
      faixas: [],
      txt: `
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {JANELAS.map((d) => (
            <button key={d} className="ios-btn ios-btn-sm">{d}d</button>
          ))}
        </div>
        <div className="ios-card" style={{ borderLeft: '4px solid red' }}>outra coisa</div>`,
    },
    {
      nome: 'map fora do JSX (Math.max sobre os dias): nao acusa (falso positivo real, Observabilidade)',
      faixas: [],
      txt: `
  const teto = Math.max(...w.dias.map((d) => d.pior), 0.001)
  return (
    <div className="ios-card" style={{ borderLeft: '4px solid green' }}>
      <strong>{w.nome}</strong>
    </div>
  )`,
    },
  ]

  let falhou = 0
  for (const c of casos) {
    // Casos que medem SO a lista em faixa de largura cheia.
    if (c.faixas !== undefined) {
      const achou = listasEmFaixa(c.txt, 'CasoDeTeste.jsx')
      const ok = JSON.stringify(achou) === JSON.stringify(c.faixas)
      if (ok) console.log(`✅ ${c.nome}`)
      else { falhou++; console.error(`❌ ${c.nome}
   esperado ${JSON.stringify(c.faixas)}, achou ${JSON.stringify(achou)}`) }
      continue
    }
    // Casos que medem SO o tamanho proprio do botao.
    if (c.botoes !== undefined) {
      const achou = botoesComTamanhoProprio(c.txt)
      const ok = JSON.stringify(achou) === JSON.stringify(c.botoes)
      if (ok) console.log(`✅ ${c.nome}`)
      else { falhou++; console.error(`❌ ${c.nome}\n   esperado ${JSON.stringify(c.botoes)}, achou ${JSON.stringify(achou)}`) }
      continue
    }
    // Casos que medem SÓ a regra de botão centralizado (no CSS, não no JSX).
    if (c.regraBotao !== undefined) {
      const achou = regraDeBotaoCentralizado(c.css)
      const ok = JSON.stringify(achou) === JSON.stringify(c.regraBotao)
      if (ok) console.log(`✅ ${c.nome}`)
      else { falhou++; console.error(`❌ ${c.nome}
   esperado ${JSON.stringify(c.regraBotao)}, achou ${JSON.stringify(achou)}`) }
      continue
    }
    // Casos que medem SÓ a sigla do cabeçalho.
    if (c.siglas !== undefined) {
      const achou = siglasComoIcone(c.txt)
      const ok = JSON.stringify(achou) === JSON.stringify(c.siglas)
      if (ok) console.log(`✅ ${c.nome}`)
      else { falhou++; console.error(`❌ ${c.nome}\n   esperado ${JSON.stringify(c.siglas)}, achou ${JSON.stringify(achou)}`) }
      continue
    }
    // Casos que medem SÓ o ícone da seção não passam pelo extrator de campos.
    if (c.secoesCruas !== undefined) {
      const achou = secoesSemIcone(c.txt)
      const ok = JSON.stringify(achou) === JSON.stringify(c.secoesCruas)
      if (ok) console.log(`✅ ${c.nome}`)
      else { falhou++; console.error(`❌ ${c.nome}\n   esperado ${JSON.stringify(c.secoesCruas)}, achou ${JSON.stringify(achou)}`) }
      continue
    }
    const n = camposRotulados(c.txt)
    const temF = n >= PISO_PARA_EXIGIR_SECAO
    const temSecao = /ios-list-header|secao:|SecaoTitulo|cadastro-campo|const secao|iconeDeSecao|<Secao\b/.test(c.txt)
    const cobra = temF && !temSecao
    const okCampos = n === c.campos
    const okVeredito = cobra === c.cobraSecao
    if (!okCampos || !okVeredito) {
      falhou++
      console.error(`❌ ${c.nome}`)
      if (!okCampos) console.error(`   campos: esperado ${c.campos}, extraiu ${n}`)
      if (!okVeredito) console.error(`   cobra seção: esperado ${c.cobraSecao}, deu ${cobra}`)
    } else {
      console.log(`✅ ${c.nome}`)
    }
  }
  console.log(falhou ? `\n${falhou} caso(s) falhou(ram).` : `\n${casos.length} casos, todos certos.`)
  process.exit(falhou ? 1 : 0)
}

const soFalhas = process.argv.includes('--só-falhas') || process.argv.includes('--so-falhas')
const S = (ok) => (ok ? '✅' : '❌')

console.log('\n════ VISTORIA DO PADRÃO DE UI ════\n')

let aplicaveis = 0
let conformes = 0
const pendencias = []

for (const r of relatorio) {
  if (r.fora) continue
  aplicaveis++

  const faltas = []
  if (!r.m.cabecalho) faltas.push('sem PageHeader')
  if (r.m.tabela > 0) faltas.push(`${r.m.tabela} tabela(s)`)
  if (r.temLista && !r.m.cartao) faltas.push('lista sem cartão')
  if (r.temLista && !r.m.chip) faltas.push('sem chips')
  if (r.temLista && !r.m.borda) faltas.push('sem borda de status')
  if (r.temLista && !r.m.vazio) faltas.push('sem estado vazio')
  if (!r.m.secoes) faltas.push('formulário sem seções')
  if (r.m.letras.length) faltas.push(`letra como ícone: ${[...new Set(r.m.letras)].join(' ')}`)
  if (r.m.quebra) faltas.push(`${r.m.quebra} cabeçalho(s) sem quebra`)
  if (r.m.secoesCruas.length) faltas.push(`seção sem ícone: ${r.m.secoesCruas.join(' · ')}`)
  if (r.m.siglas.length) faltas.push(`sigla no lugar do ícone: ${[...new Set(r.m.siglas)].join(' ')}`)
  if (r.m.botoes.length) faltas.push(`botão com tamanho próprio: ${r.m.botoes.length}x (${[...new Set(r.m.botoes)].join(' ')})`)
  if (r.m.faixas.length) faltas.push('lista em faixa (sem grade), linha(s) ' + r.m.faixas.join(', '))

  if (faltas.length === 0) conformes++
  else pendencias.push({ arq: r.arq, faltas })

  if (soFalhas && faltas.length === 0) continue
  const nome = r.arq.replace('.jsx', '')
  console.log(`${faltas.length === 0 ? '✅' : '⚠️ '} ${nome.padEnd(22)} ${faltas.join(' · ') || 'no padrão'}${r.viaCrud ? '  (CrudPage)' : ''}`)
}

console.log('\n──── fora do padrão de propósito (públicas / documento) ────')
console.log(relatorio.filter((r) => r.fora).map((r) => r.arq.replace('.jsx', '')).join(', '))

/*
 * --- OS COMPONENTES ---------------------------------------------------
 * Medidos so pelo que vale em qualquer pedaco de interface: LETRA como icone,
 * SECAO sem icone e cabecalho flex sem quebra. Componente nao e tela — nao tem
 * cabecalho de pagina nem lista propria. Ver `dirComponentes`, no topo.
 */
const compArquivos = readdirSync(dirComponentes).filter((f) => f.endsWith('.jsx')).sort()
const compPendentes = []
for (const arq of compArquivos) {
  const txt = readFileSync(join(dirComponentes, arq), 'utf8')
  const faltas = []
  const letras = letrasComoIcone(txt)
  const cruas = secoesSemIcone(txt)
  const quebra = cabecalhosSemQuebra(txt)
  const siglas = siglasComoIcone(txt)
  // AcaoBtn e a referencia do tamanho — ele desenha a pilula.
  const botoes = arq === 'AcaoBtn.jsx' ? [] : botoesComTamanhoProprio(txt)
  if (letras.length) faltas.push(`letra como ícone: ${[...new Set(letras)].join(' ')}`)
  if (siglas.length) faltas.push(`sigla no lugar do ícone: ${[...new Set(siglas)].join(' ')}`)
  if (cruas.length) faltas.push(`seção sem ícone: ${cruas.join(' · ')}`)
  if (quebra) faltas.push(`${quebra} cabeçalho(s) sem quebra`)
  if (botoes.length) faltas.push(`botão com tamanho próprio: ${botoes.length}x (${[...new Set(botoes)].join(' ')})`)
  if (faltas.length) compPendentes.push({ arq, faltas })
}

console.log('')
console.log('──── componentes (letra como ícone, seção sem ícone, quebra, tamanho de botão) ────')
if (compPendentes.length === 0) {
  console.log(`${compArquivos.length} componentes, nenhum com pendência`)
} else {
  for (const c of compPendentes) {
    console.log(`⚠️  ${c.arq.replace('.jsx', '').padEnd(24)} ${c.faltas.join(' · ')}`)
  }
}

/*
 * --- O BOTAO CENTRALIZADO ---------------------------------------------
 * Medido UMA vez, no CSS: a regra vale para o painel inteiro, entao repetir o
 * veredito em 55 linhas de tela so faria barulho. O que se perde em silencio
 * nao e o alinhamento de uma tela, e a REGRA — apagada numa limpeza de CSS,
 * nada quebra e cada botao volta a se alinhar para um lado.
 */
const cssDoPainel = readFileSync(join(raiz, 'src/styles/cupertino.css'), 'utf8')
const botaoFaltas = regraDeBotaoCentralizado(cssDoPainel)
/*
 * O TAMANHO do botao e tres variaveis de CSS, e a vistoria so pode cobrar
 * das telas que nao escrevam tamanho proprio porque EXISTE um tamanho
 * central para elas herdarem. Apagada a variavel, o painel inteiro cai no
 * default do navegador sem um unico erro — e a guarda das telas continuaria
 * verde, acusando exatamente ninguem.
 */
const tamanhoFaltas = ['--btn-altura', '--btn-corpo', '--btn-raio']
  .filter((v) => !cssDoPainel.includes(v + ':'))
console.log('')
console.log('──── botão centralizado (regra de CSS, vale para o painel todo) ────')
console.log(botaoFaltas.length === 0
  ? 'button, .acoes-cartao e .status-filter-card centralizam o conteúdo'
  : `⚠️  ${botaoFaltas.join(' · ')}`)
console.log(tamanhoFaltas.length === 0
  ? 'o tamanho do botão mora em --btn-altura / --btn-corpo / --btn-raio'
  : `⚠️  variável de tamanho sumiu do CSS: ${tamanhoFaltas.join(' · ')}`)

console.log(`\n──── placar ────`)
console.log(`${conformes} de ${aplicaveis} telas no padrão (${Math.round((conformes / aplicaveis) * 100)}%)`)
if (pendencias.length) {
  console.log(`\n${pendencias.length} tela(s) com pendência, da mais crua para a menos:`)
  for (const p of pendencias.sort((a, b) => b.faltas.length - a.faltas.length)) {
    console.log(`  ${p.faltas.length}x  ${p.arq.replace('.jsx', '')} — ${p.faltas.join(' · ')}`)
  }
}
console.log('')

/*
 * A trava. Sem ela esta varredura e um relatorio que precisa de leitor; com
 * ela, uma tela nova sem o padrao para o CI no mesmo dia em que entra.
 */
if (process.argv.includes('--exigir-tudo') && (pendencias.length || compPendentes.length || botaoFaltas.length || tamanhoFaltas.length)) {
  if (tamanhoFaltas.length) {
    console.error(`❌ sumiu do cupertino.css a variável que define o tamanho do botão: ${tamanhoFaltas.join(' · ')}. Sem ela cada botão volta a escolher o próprio tamanho.`)
  }
  if (botaoFaltas.length) {
    console.error(`❌ a regra de botão centralizado saiu do CSS: ${botaoFaltas.join(' · ')}. É uma linha só, e ela alinha os botões do painel inteiro.`)
  }
  if (pendencias.length) {
    console.error(`❌ ${pendencias.length} tela(s) fora do padrão de UI. Conserte, ou declare a exceção no topo deste script (com o motivo).`)
  }
  if (compPendentes.length) {
    console.error(`❌ ${compPendentes.length} componente(s) fora do padrão. Componente aparece DENTRO das telas — foi assim que cinco letras como ícone sobreviveram a três correções nas telas.`)
  }
  process.exit(1)
}
