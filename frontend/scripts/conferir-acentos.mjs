#!/usr/bin/env node
/**
 * ACENTO FALTANDO em texto que o cliente le.
 *
 * ─── O defeito real que originou esta guarda ──────────────────────────
 *
 * Vistoria na tela de 05/10/2026, empresa 66, em producao. Em sete telas
 * diferentes o painel dizia, para quem paga:
 *
 *   "Fatura em aberto nao e caixa"        (Fluxo de Caixa)
 *   "28 placas faturadas / mes"           (Indicadores)
 *   "vida media 0 meses"                  (Indicadores)
 *   "Traccar nao configurado"             (Mapa/Posicoes)
 *   "Proximo" / "por pagina"              (todas as listas)
 *
 * Nada disso quebra: o build passa, o lint passa, a vistoria do padrao de UI
 * da 63 de 63. E justamente por isso ninguem corrige — o erro so existe aos
 * olhos de quem le, e quem le e o cliente da empresa.
 *
 * ─── Por que a guarda e o PROPRIO corretor ────────────────────────────
 *
 * Porque a primeira tentativa de varrer isto com uma lista de palavras
 * produziu 127 acusacoes, das quais a maioria era codigo: `acao:` de chave de
 * objeto, `endereco` de campo de payload, `core/modulos-contratados.ts` de
 * caminho de arquivo. Pior: a correcao automatica trocou OITO chaves de objeto
 * (`observacao:` -> `observação:`), o que nao da erro de build e faz o campo
 * chegar vazio no backend.
 *
 * Entao a regra virou: a guarda so acusa o que ela saberia CORRIGIR sozinha,
 * com seguranca. Nao acusa tudo — acusa so verdade. Guarda que grita no lugar
 * errado ensina a ignorar a guarda, e este projeto ja pagou por isso.
 *
 * Uso:
 *   node scripts/conferir-acentos.mjs              (relatorio; sai 1 se achar)
 *   node scripts/conferir-acentos.mjs --corrigir   (aplica)
 *   node scripts/conferir-acentos.mjs --autoteste  (prova que ela reprova)
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')

/**
 * Palavras que em portugues NUNCA se escrevem sem acento.
 *
 * Fora da lista de proposito: `esta` (existe sem acento: "esta casa"), `e`
 * (conjuncao), `so`, `ha`, `pais`. Cada uma delas depende do contexto, e
 * acertar o contexto exige entender a frase — que e justamente o que um
 * substituidor nao faz. Elas ficam para a revisao humana.
 */
const DICIONARIO = {
  mes: 'mês', media: 'média', medias: 'médias', periodo: 'período',
  nao: 'não', voce: 'você', voces: 'vocês', sao: 'são', tambem: 'também',
  proximo: 'próximo', proxima: 'próxima', pagina: 'página', paginas: 'páginas',
  comissao: 'comissão', comissoes: 'comissões', instalacao: 'instalação',
  instalacoes: 'instalações', servico: 'serviço', servicos: 'serviços',
  usuario: 'usuário', usuarios: 'usuários', numero: 'número', numeros: 'números',
  codigo: 'código', codigos: 'códigos', relatorio: 'relatório', relatorios: 'relatórios',
  veiculo: 'veículo', veiculos: 'veículos', endereco: 'endereço', enderecos: 'endereços',
  ultima: 'última', ultimo: 'último', ultimos: 'últimos', ultimas: 'últimas',
  disponivel: 'disponível', disponiveis: 'disponíveis', obrigatorio: 'obrigatório',
  obrigatoria: 'obrigatória', minimo: 'mínimo', maximo: 'máximo', historico: 'histórico',
  tecnico: 'técnico', tecnicos: 'técnicos', tecnica: 'técnica', acao: 'ação', acoes: 'ações',
  situacao: 'situação', observacao: 'observação', observacoes: 'observações',
  descricao: 'descrição', descricoes: 'descrições', emissao: 'emissão',
  posicao: 'posição', posicoes: 'posições', sincronizacao: 'sincronização',
  configuracao: 'configuração', configuracoes: 'configurações',
  notificacao: 'notificação', notificacoes: 'notificações',
  informacao: 'informação', informacoes: 'informações', manutencao: 'manutenção',
  conclusao: 'conclusão', migracao: 'migração', anotacao: 'anotação',
  emergencia: 'emergência', catalogo: 'catálogo', grafico: 'gráfico',
  modulos: 'módulos', possivel: 'possível', digitos: 'dígitos',
  inadimplencia: 'inadimplência', responsavel: 'responsável',
  responsaveis: 'responsáveis', valido: 'válido', validos: 'válidos',
  invalido: 'inválido', invalidos: 'inválidos', unico: 'único', unica: 'única',
  duvida: 'dúvida', duvidas: 'dúvidas', referencia: 'referência',
  vencimentos: 'vencimentos',
}

const PALAVRAS = Object.keys(DICIONARIO).sort((a, b) => b.length - a.length)
const RE = new RegExp('(^|[^A-Za-zÀ-ÿ])(' + PALAVRAS.join('|') + ')(?![A-Za-zÀ-ÿ])', 'gi')

/** CAIXA ALTA inteira continua alta: "FRANQUIA" nao vira "Franquia". */
function comCaixa(original, acentuado) {
  if (original === original.toUpperCase()) return acentuado.toUpperCase()
  if (original[0] === original[0].toUpperCase()) return acentuado[0].toUpperCase() + acentuado.slice(1)
  return acentuado
}

function acentuar(texto) {
  return texto.replace(RE, (_, antes, p) => antes + comCaixa(p, DICIONARIO[p.toLowerCase()]))
}

/**
 * Parece FRASE de tela — e nao um pedaco de codigo que o casamento de aspas
 * atravessou.
 *
 * O caso que obrigou isto: em `pacote_id: '', valor_negociado: '', observacao: ''`
 * o padrao `'...'` casa `', valor_negociado: '`, que e CODIGO entre duas
 * strings vazias. Recusar `:` `_` `/` `{` `<` `=` elimina a familia inteira.
 */
function ehFrase(t) {
  if (!/^[A-Za-zÀ-ÿ+]/.test(t.trim())) return false
  if (!/ [a-zà-ÿ]/i.test(t)) return false
  return !/[:_/{}<>=]|https?/.test(t)
}

/**
 * PROSA SOLTA: linha de texto do JSX que nao tem `>` nem `<` nela.
 *
 * Foi o buraco que a primeira versao desta guarda deixou passar, e o teste que
 * provou: replantei "Fatura em aberto nao e caixa" no Fluxo de Caixa e a
 * varredura seguiu VERDE. A frase vive numa linha assim —
 *
 *     Entra aqui a fatura com baixa e a despesa paga no periodo. Fatura em
 *     aberto nao e caixa.
 *
 * — porque o texto do JSX quebra em varias linhas e so a primeira tem o `>` de
 * abertura. Guarda que so olha `>texto<` enxerga a primeira linha de cada
 * paragrafo do painel e e cega para o resto, que e a maior parte.
 *
 * O criterio e ser PROSA PURA: tres palavras ou mais, nenhum sinal de codigo.
 * Um unico `<`, `{`, `=`, aspas ou parentese derruba a linha para fora — e
 * entre acusar de menos e corrigir codigo por engano, esta guarda erra para o
 * lado de acusar de menos, pelo motivo escrito no cabecalho.
 */
function ehProsaSolta(t) {
  const s = t.trim()
  if (s.length < 12) return false
  if (/[<>{}=()[\];:"'`$\\|@#]/.test(s)) return false
  if (!/^[A-Za-zÀ-ÿ]/.test(s)) return false
  // Continuacao de CODIGO que nao tem nenhum dos simbolos acima. O caso que
  // escapou em 05/10/2026, numa chamada quebrada em duas linhas:
  //
  //     veiculo.tipo_veiculo ?? veiculo.veiculo_tipo_veiculo
  //
  // Tres "palavras", comeca com letra, nenhum parentese — a guarda leu como
  // frase e propos renomear a VARIAVEL para `veiculo` acentuado. Teria
  // quebrado a tela sem erro de build. So nao entrou porque o diff e lido
  // antes de commitar, que e o que o rodape do relatorio manda fazer.
  //
  // `_`, `??`, `=>` e ponto colado em letra (acesso a propriedade) nao
  // aparecem em texto de tela, e qualquer um deles derruba a linha.
  if (/_|\?\?|=>|\.[A-Za-z]/.test(s)) return false
  return s.split(/\s+/).length >= 3
}

/** O texto de tela de UMA linha, ja sem comentario. */
function corrigirLinha(l) {
  if (/^\s*\*/.test(l)) return l                 // corpo de bloco /* ... */
  if (/^\s*\{?\s*\/\*/.test(l)) return l         // abertura de {/* ... */}
  const corte = l.indexOf('//')
  const cabeca = corte >= 0 ? l.slice(0, corte) : l
  const cauda = corte >= 0 ? l.slice(corte) : ''
  if (ehProsaSolta(cabeca)) return acentuar(cabeca) + cauda
  let s = cabeca
  s = s.replace(/>([^<>{}]{3,250})</g, (m, t) => '>' + acentuar(t) + '<')
  s = s.replace(/((?:title|subtitle|label|placeholder|desc|titulo|rotulo|aviso|mensagem|ajuda|exemplo)=")([^"]{3,250})(")/g,
    (m, a, t, b) => a + acentuar(t) + b)
  // PROPRIEDADE `label:` de objeto — e o rotulo que o CrudPage pinta na tela.
  //
  // O buraco que isto fecha: `{ key: 'responsavel', label: 'Responsavel' }` em
  // `InstallationPoints.jsx` escrevia "Responsavel:" em todo cartao de Pontos
  // de Instalacao, e a guarda passava verde — uma PALAVRA sozinha entre aspas
  // nao e frase (`ehFrase` exige espaco), e com razao: `'responsavel'` tambem e
  // o NOME do campo, duas linhas acima, e acentuar aquilo quebraria o envio.
  //
  // Aqui so o VALOR de uma propriedade de rotulo e tocado. A chave fica
  // intacta, e e justamente a chave que o backend le.
  s = s.replace(/((?:label|labelForm|rotulo|titulo|placeholder|ajuda|aviso|mensagem|desc|exemplo)\s*:\s*')([^'\r\n]{3,250})(')/g,
    (m, a, t, b) => a + acentuar(t) + b)
  s = s.replace(/((?:label|labelForm|rotulo|titulo|placeholder|ajuda|aviso|mensagem|desc|exemplo)\s*:\s*")([^"\r\n]{3,250})(")/g,
    (m, a, t, b) => a + acentuar(t) + b)
  s = s.replace(/'([^'\r\n]{8,250})'/g, (m, t) => (ehFrase(t) ? `'${acentuar(t)}'` : m))
  s = s.replace(/"([^"\r\n]{8,250})"/g, (m, t) => (ehFrase(t) ? `"${acentuar(t)}"` : m))
  return s + cauda
}

/**
 * Corrige o arquivo INTEIRO, carregando o estado do comentario entre as linhas.
 *
 * Sem este estado a regra de prosa solta acusava comentario: um bloco assim —
 *
 *     {­/* O botao so aparece depois de salvar:
 *         antes disso ele nao teria o que consultar. *­/}
 *
 * tem a segunda linha em prosa pura, sem `*` na frente e sem `//`. Medido no
 * proprio repositorio: das 75 acusacoes da primeira versao com prosa solta, a
 * maioria era comentario — e guarda que acusa comentario e guarda que vira
 * paisagem, porque este projeto escreve comentario sem acento DE PROPOSITO.
 */
function corrigirArquivo(texto) {
  let dentro = false
  return texto.split('\n').map((l) => {
    const abriu = l.lastIndexOf('/*')
    const fechou = l.lastIndexOf('*/')
    const eraDentro = dentro
    if (abriu >= 0 && abriu > fechou) dentro = true
    else if (fechou >= 0 && fechou > abriu) dentro = false
    // A linha que ABRE o bloco ja e tratada por `corrigirLinha`; as de dentro
    // e a que fecha passam intactas.
    if (eraDentro) return l
    return corrigirLinha(l)
  })
}

function arquivos(dir, saida = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) { arquivos(p, saida); continue }
    if (/\.jsx?$/.test(e)) saida.push(p)
  }
  return saida
}

/** Autoteste: a guarda PRECISA reprovar o defeito, e aprovar o que e codigo. */
function autoteste() {
  const casos = [
    ['acusa texto de tela', '  <div>Nao foi possivel carregar a pagina</div>', true],
    ['acusa rotulo em prop', '  <PageHeader title="Historico de comissoes" />', true],
    ['acusa frase em literal', "  const aviso = 'Nenhum veiculo disponivel'", true],
    ['NAO acusa chave de objeto', "  { pacote_id: '', valor_negociado: '', observacao: '' },", false],
    ['NAO acusa caminho de arquivo', "    ref: 'core/modulos-contratados.ts',", false],
    ['NAO acusa comentario //', '  // o veiculo nao foi sincronizado na ultima pagina', false],
    ['NAO acusa comentario de bloco', '   * o veiculo nao foi sincronizado na ultima pagina', false],
    // `GRATIS` nao esta no dicionario de proposito; quem deve disparar aqui e
    // o `MES` da mesma frase — e o ponto do caso e que ele vire `MÊS`, e nao
    // `Mês`, que foi o estrago da primeira versao ("FRANQUIA GRÁTIS" virou
    // "Franquia GRÁTIS" no meio de uma faixa em caixa alta).
    ['NAO rebaixa caixa alta', '  <span>FRANQUIA GRATIS NO PRIMEIRO MES</span>', true],
    // O caso que a primeira versao desta guarda deixou passar: texto do JSX
    // que quebra em varias linhas, e so a primeira tem o `>`.
    ['acusa prosa solta (texto que quebrou a linha)',
     '            Entra aqui a fatura com baixa e a despesa paga no periodo.', true],
    ['NAO acusa linha de codigo sem simbolo obvio', '    const posicao = usePosicao', false],
    // O caso que escapou: continuacao de chamada, sem parentese na linha.
    ['NAO acusa acesso a propriedade quebrado em duas linhas',
     '    veiculo.tipo_veiculo ?? veiculo.veiculo_tipo_veiculo ?? veiculo.vehicle_tipo_veiculo', false],
    ['NAO acusa cadeia com ponto', '    const x = cliente.endereco.numero', false],
  ]
  let falhou = false
  for (const [nome, linha, deveAcusar] of casos) {
    const mudou = corrigirLinha(linha) !== linha
    const ok = mudou === deveAcusar
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${nome}`)
  }
  // A caixa alta tem de virar CAIXA ALTA acentuada, e nao "Franquia".
  const alta = corrigirLinha('  <span>FRANQUIA GRATIS NO PRIMEIRO MES</span>')
  if (!alta.includes('MÊS')) { falhou = true; console.log('  FALHOU caixa alta virou minuscula') }
  console.log(falhou
    ? '\nauto-teste: FALHOU — a guarda nao esta medindo o que diz medir.'
    : '\nauto-teste: ok — acusa texto de tela, ignora codigo e comentario, preserva CAIXA ALTA.')
  return falhou ? 1 : 0
}

if (process.argv.includes('--autoteste')) process.exit(autoteste())

const corrigir = process.argv.includes('--corrigir')
const achados = []
for (const p of arquivos(RAIZ)) {
  const antes = readFileSync(p, 'utf8')
  const linhas = antes.split('\n')
  const depois = corrigirArquivo(antes)
  depois.forEach((l, i) => { if (l !== linhas[i]) achados.push({ p, linha: i + 1, de: linhas[i].trim(), para: l.trim() }) })
  if (corrigir && depois.join('\n') !== antes) writeFileSync(p, depois.join('\n'), 'utf8')
}

for (const a of achados) {
  console.log(`${a.p.replace(/\\/g, '/').split('/src/')[1]}:${a.linha}`)
  console.log(`  - ${a.de.slice(0, 150)}`)
  console.log(`  + ${a.para.slice(0, 150)}`)
}
if (achados.length === 0) {
  console.log('acentos: ok — nenhum texto de tela com acento faltando.')
  process.exit(0)
}
console.log(`\n${achados.length} linha(s) de texto de tela com acento faltando.`)
console.log('Rode com --corrigir para aplicar, e CONFIRA o diff antes de commitar.')
process.exit(corrigir ? 0 : 1)
