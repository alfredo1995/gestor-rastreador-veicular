#!/usr/bin/env node
/**
 * ACENTO FALTANDO em mensagem que chega na TELA do cliente.
 *
 * ─── Por que o backend tambem entra nisso ─────────────────────────────
 *
 * Porque metade do texto que o usuario le nao mora no painel: mora aqui. Toda
 * recusa de formulario, todo 422 de validacao e todo aviso de integracao sai
 * de `errors.unprocessable(...)` ou de um `message:` e aparece como faixa
 * vermelha na tela. Medido em 05/10/2026: 301 dessas mensagens em 95 arquivos,
 * dizendo ao cliente "Usuario nao encontrado", "Veiculo nao disponivel",
 * "Traccar nao configurado".
 *
 * A vistoria da tela so viu a ponta — "Traccar nao configurado" apareceu no
 * Mapa/Posicoes e parecia um texto do painel. Nao era: veio da API.
 *
 * ─── O que ela mexe, e so isso ────────────────────────────────────────
 *
 *   errors.<tipo>('mensagem')     o texto do erro HTTP
 *   message: 'mensagem'           o campo de resposta
 *   success(dado, 'mensagem')     a confirmacao
 *
 * Nada mais. Nao toca comentario (este projeto escreve comentario sem acento
 * de proposito), nao toca chave, nao toca slug, nao toca log de servidor —
 * `logger.info('posicao sincronizada')` e para quem opera a VPS, nao para o
 * cliente, e acentuar log so dificulta o `grep`.
 *
 * Nenhum codigo casa com esse texto: conferido em 05/10/2026, nem o frontend
 * (`message.includes(...)`) nem o backend fazem isso. Quem depende da letra
 * sao os TESTES, e e la que a troca aparece — de proposito.
 *
 * Uso:
 *   node scripts/conferir-acentos.mjs              (relatorio; sai 1 se achar)
 *   node scripts/conferir-acentos.mjs --corrigir
 *   node scripts/conferir-acentos.mjs --autoteste
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')

const DICIONARIO = {
  mes: 'mês', media: 'média', periodo: 'período', nao: 'não', voce: 'você',
  sao: 'são', tambem: 'também', proximo: 'próximo', proxima: 'próxima',
  pagina: 'página', paginas: 'páginas', comissao: 'comissão', comissoes: 'comissões',
  instalacao: 'instalação', instalacoes: 'instalações', servico: 'serviço',
  servicos: 'serviços', usuario: 'usuário', usuarios: 'usuários',
  numero: 'número', numeros: 'números', codigo: 'código', codigos: 'códigos',
  relatorio: 'relatório', relatorios: 'relatórios', veiculo: 'veículo',
  veiculos: 'veículos', endereco: 'endereço', enderecos: 'endereços',
  ultima: 'última', ultimo: 'último', ultimos: 'últimos', ultimas: 'últimas',
  disponivel: 'disponível', disponiveis: 'disponíveis', obrigatorio: 'obrigatório',
  obrigatoria: 'obrigatória', minimo: 'mínimo', maximo: 'máximo',
  historico: 'histórico', tecnico: 'técnico', tecnicos: 'técnicos',
  acao: 'ação', acoes: 'ações', situacao: 'situação', observacao: 'observação',
  descricao: 'descrição', emissao: 'emissão', posicao: 'posição',
  posicoes: 'posições', sincronizacao: 'sincronização', configuracao: 'configuração',
  configuracoes: 'configurações', notificacao: 'notificação',
  notificacoes: 'notificações', informacao: 'informação', informacoes: 'informações',
  manutencao: 'manutenção', conclusao: 'conclusão', migracao: 'migração',
  possivel: 'possível', digitos: 'dígitos', modulos: 'módulos',
  catalogo: 'catálogo', grafico: 'gráfico', invalido: 'inválido',
  invalida: 'inválida', invalidos: 'inválidos', invalidas: 'inválidas',
  valido: 'válido', valida: 'válida', credito: 'crédito', debito: 'débito',
  // Entraram depois da primeira rodada: a varredura por terminacao
  // (-cao, -ncia, -avel, -orio) mostrou que faltavam estas no texto que
  // ja estava na tela. Metodo vale mais que memoria para lista assim.
  integracao: 'integração', integracoes: 'integrações', ativacao: 'ativação',
  sessao: 'sessão', permissao: 'permissão', permissoes: 'permissões',
  autenticacao: 'autenticação', indicacao: 'indicação', indicacoes: 'indicações',
  destinatario: 'destinatário', destinatarios: 'destinatários',
  confirmacao: 'confirmação', obrigatorios: 'obrigatórios', obrigatorias: 'obrigatórias',
  padrao: 'padrão', padroes: 'padrões', indisponivel: 'indisponível',
  importacao: 'importação', exportacao: 'exportação', precisao: 'precisão',
  pendencia: 'pendência', pendencias: 'pendências', referencia: 'referência',
  sequencia: 'sequência', experiencia: 'experiência', licenca: 'licença',
  cobranca: 'cobrança', cobrancas: 'cobranças', seguranca: 'segurança',
  diferenca: 'diferença', mudanca: 'mudança',
  // Entraram em 06/10/2026, quando a guarda passou a enxergar a mensagem que
  // mora na linha SEGUINTE a da chamada: com o ponto cego fechado, apareceram
  // frases pela metade ("eles nao serao mostrados", "Nao ha por onde enviar").
  // Todas aqui sao palavras que em portugues NUNCA se escrevem sem acento —
  // continuam de fora `esta`, `e`, `so`, `ha` e `pais`, que dependem da frase.
  serao: 'serão', estao: 'estão', sera: 'será', alem: 'além', apos: 'após',
  atencao: 'atenção', ja: 'já', inicio: 'início', unico: 'único', unica: 'única',
  concluida: 'concluída', concluido: 'concluído', concluidas: 'concluídas',
  concluidos: 'concluídos', saida: 'saída', saidas: 'saídas',
  proprio: 'próprio', propria: 'própria', proprios: 'próprios', proprias: 'próprias',
  necessario: 'necessário', necessaria: 'necessária', automatico: 'automático',
  automatica: 'automática', publico: 'público', publica: 'pública',
  basico: 'básico', basica: 'básica', especifico: 'específico',
  horario: 'horário', horarios: 'horários', formulario: 'formulário',
  escritorio: 'escritório', orcamento: 'orçamento', aniversario: 'aniversário',
  proprietario: 'proprietário', bancario: 'bancário', bancaria: 'bancária',
  area: 'área', areas: 'áreas', titulo: 'título', titulos: 'títulos',
}

const PALAVRAS = Object.keys(DICIONARIO).sort((a, b) => b.length - a.length)
const RE = new RegExp('(^|[^A-Za-zÀ-ÿ])(' + PALAVRAS.join('|') + ')(?![A-Za-zÀ-ÿ])', 'gi')

function comCaixa(o, a) {
  if (o === o.toUpperCase()) return a.toUpperCase()
  if (o[0] === o[0].toUpperCase()) return a[0].toUpperCase() + a.slice(1)
  return a
}
const acentuar = (t) => t.replace(RE, (_, antes, p) => antes + comCaixa(p, DICIONARIO[p.toLowerCase()]))

/**
 * Mensagem de verdade, e nao chave nem identificador.
 *
 * Exige espaco: `errors.notFound('cliente')` fica como esta — uma palavra
 * solta e quase sempre nome de recurso, nao frase para o cliente. E recusa
 * `_`, `{`, `<`, `=` e `/`, que denunciam slug, template de codigo ou caminho.
 */
function ehMensagem(t) {
  if (!/^[A-Za-zÀ-ÿ"']/.test(t.trim())) return false
  if (!/ /.test(t.trim())) return false
  return !/[_{}<>=]|https?:\/\//.test(t)
}

const FORMAS = [
  // errors.algumaCoisa('...')
  /(errors\.\w+\(\s*)(['"])([^'"\r\n]{6,300})(\2)/g,
  // message: '...'
  /(message:\s*)(['"])([^'"\r\n]{6,300})(\2)/g,
  // success(x, '...')
  /(success\([^,()]*,\s*)(['"])([^'"\r\n]{6,300})(\2)/g,
]

/**
 * A linha ENTREGA texto ao cliente? Entao todo literal dela que pareca frase
 * conta.
 *
 * As tres formas acima exigem a aspa logo depois do `message:`, e isso tem um
 * ponto cego que custou um print: a linha
 *
 *     message: svc ? 'Integracao Traccar configurada.' : 'Traccar nao configurado.',
 *
 * e um TERNARIO. As duas frases passaram pela varredura inteira e foram parar
 * no Mapa/Posicoes em producao, depois de eu ter dado a correcao por terminada.
 * O mesmo vale para `errors.unprocessable(cond ? 'a' : 'b')`.
 *
 * Por isso: reconhecida a linha como entrega de texto, varre todos os literais
 * dela. Quem segura a seguranca e `ehMensagem` — que ja recusa chave, slug,
 * caminho e palavra solta —, e nao a forma exata da chamada.
 */
/*
 * `mensagem:` entrou em 06/10/2026, com o `${}` junto, e o print mostra o custo
 * de nao ter: a tela de conclusao da ordem dizia, para o tecnico em campo,
 *
 *     "Checklist ANTES da instalacao nao preenchido."
 *     "Envie ao menos 1 foto(s) da instalacao."
 *
 * As pendencias de conclusao sao objetos de dominio com a chave em PORTUGUES
 * (`{ chave, mensagem }`), e a guarda so conhecia `message:`. Depois disso,
 * ainda havia a segunda metade: a frase e um TEMPLATE LITERAL, e `ehMensagem`
 * recusa `{` — com razao, porque `{` costuma denunciar codigo. Era a guarda
 * tropecando na propria defesa.
 */
const ENTREGA_TEXTO = /(?:^|[^\w])(?:message\s*:|mensagem\s*:|errors\.\w+\(|success\()/

/**
 * Template literal: so o que esta FORA de `${...}` e frase.
 *
 * O pedaco interpolado e CODIGO e passa intacto; o resto e avaliado como
 * mensagem comum. Sem esta separacao, `${qual} nao preenchido.` seria recusado
 * pelo `{` do proprio placeholder e a frase nunca seria corrigida.
 */
function acentuarTemplate(texto) {
  const partes = texto.split(/(\$\{[^}]*\})/)
  const foraDoCodigo = partes.filter((_, i) => i % 2 === 0).join(' ')
  if (!ehMensagem(foraDoCodigo)) return null
  return partes.map((p, i) => (i % 2 ? p : acentuar(p))).join('')
}

/**
 * Quantos parenteses a linha deixa ABERTOS (ignorando os que estao em texto).
 *
 * E o que permite seguir uma chamada que se espalha por varias linhas.
 */
function parentesesAbertos(linha) {
  const semTexto = linha
    .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '')
    .replace(/\/\/.*$/, '')
  let saldo = 0
  for (const c of semTexto) {
    if (c === '(') saldo++
    else if (c === ')') saldo--
  }
  return saldo
}

/**
 * `dentroDeEntrega` trata a linha como continuacao de uma chamada que entrega
 * texto — mesmo sem `message:` nem `errors.` nela.
 *
 * O ponto cego que isto fecha, achado em 06/10/2026 testando a consulta de
 * posicao: a mensagem morava na linha SEGUINTE a da chamada,
 *
 *     throw errors.unprocessable(
 *       'Esta empresa opera em modo manual. Configure a integracao...'
 *     )
 *
 * e a varredura olhava uma linha por vez. "modo manual", "nao ha plataforma de
 * rastreamento" e "Posicao de ha 2 min" estavam assim, em producao, na tela que
 * o dono abriu.
 */
function corrigirLinha(l, dentroDeEntrega = false) {
  const t = l.trim()
  if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return l
  const corte = l.indexOf('//')
  const cabeca = corte >= 0 ? l.slice(0, corte) : l
  const cauda = corte >= 0 ? l.slice(corte) : ''
  let s = cabeca
  for (const re of FORMAS) {
    s = s.replace(re, (m, pre, aspa, texto, fim) => (ehMensagem(texto) ? pre + aspa + acentuar(texto) + fim : m))
  }
  if (dentroDeEntrega || ENTREGA_TEXTO.test(cabeca)) {
    s = s.replace(/`([^`\r\n]{1,300})`/g, (m, texto) => {
      const corrigido = acentuarTemplate(texto)
      return corrigido === null ? m : '`' + corrigido + '`'
    })
    // `{1,300}` e nao `{6,300}`: com o minimo de 6 o par de aspas comecava no
    // lugar errado numa linha com DUAS strings. Em
    //
    //   { chave: 'fotos', mensagem: 'Envie ao menos 1 foto da instalacao.' }
    //
    // "fotos" tem 5 letras, entao o casador pulava aquele par e engolia
    // `', mensagem: '` como se fosse a string — levando junto a frase que
    // importava, que ficava sem ser examinada. Quem separa frase de codigo e
    // `ehMensagem` (exige letra no comeco e um espaco), nao o comprimento.
    s = s.replace(/(['"])([^'"\r\n]{1,300})\1/g, (m, aspa, texto) => (ehMensagem(texto) ? aspa + acentuar(texto) + aspa : m))
  }
  return s + cauda
}

function autoteste() {
  const casos = [
    ['acusa errors.*', "    throw errors.notFound('Veiculo nao encontrado.')", true],
    ['acusa message:', "      message: 'Asaas nao configurado para este tenant.',", true],
    ['acusa success()', "    success(res, 'Comissao paga com sucesso.')", true],
    ['NAO acusa log de servidor', "    logger.info('posicao sincronizada do tenant')", false],
    ['NAO acusa palavra solta', "    throw errors.notFound('usuario')", false],
    ['NAO acusa chave de objeto', "    const dados = { observacao: '', acao: '' }", false],
    ['NAO acusa comentario', '    // o veiculo nao foi encontrado na ultima pagina', false],
    ['NAO acusa slug com _', "      message: 'erro_de_sincronizacao nao tratado',", false],
    // O ponto cego que foi para producao: ternario depois do `message:`.
    ['acusa os DOIS lados de um ternario',
     "      message: svc ? 'Integracao Traccar configurada.' : 'Traccar nao configurado.',", true],
    ['acusa ternario dentro de errors.*',
     "    throw errors.unprocessable(x ? 'Chip nao encontrado.' : 'Veiculo nao encontrado.')", true],
    // O que chegou a tela do tecnico em 06/10/2026: chave em portugues...
    ['acusa mensagem: (chave em portugues)',
     "      return { chave: 'fotos', mensagem: 'Envie ao menos 1 foto da instalacao.' }", true],
    // ...e a frase montada com placeholder, que o `{` do `${}` escondia.
    ['acusa frase de template literal',
     "    return { chave, mensagem: `${qual} nao preenchido.` }", true],
    ['NAO acusa template que e so codigo',
     '    const url = `${base}/instalacao/${id}`', false],
    // A mensagem na linha SEGUINTE a da chamada — o caso que foi para a tela.
    ['acusa texto em linha de continuacao',
     "      'Esta empresa opera em modo manual. Configure a integracao.'", true, true],
    ['NAO acusa codigo em linha de continuacao',
     "      { chave: 'sem_plataforma', imei }", false, true],
  ]
  let falhou = false
  for (const [nome, linha, deve, continuacao] of casos) {
    const ok = (corrigirLinha(linha, !!continuacao) !== linha) === deve
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${nome}`)
  }
  console.log(falhou
    ? '\nauto-teste: FALHOU — a guarda nao mede o que diz medir.'
    : '\nauto-teste: ok — acusa mensagem de tela, ignora log, chave, slug e comentario.')
  return falhou ? 1 : 0
}

if (process.argv.includes('--autoteste')) process.exit(autoteste())

function arquivos(dir, saida = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) { arquivos(p, saida); continue }
    // Teste fica de fora: ele AFIRMA a mensagem, e trocar os dois lados de uma
    // vez faria a suite concordar consigo mesma sem provar nada.
    if (/\.ts$/.test(e) && !/\.test\.ts$/.test(e)) saida.push(p)
  }
  return saida
}

const corrigir = process.argv.includes('--corrigir')
const achados = []
for (const p of arquivos(RAIZ)) {
  const antes = readFileSync(p, 'utf8')
  const linhas = antes.split('\n')
  // `aberto` leva adiante a chamada que entrega texto e nao coube numa linha.
  let aberto = 0
  const depois = linhas.map((linha) => {
    const corrigida = corrigirLinha(linha, aberto > 0)
    const entrega = aberto > 0 || ENTREGA_TEXTO.test(linha)
    aberto = entrega ? Math.max(0, aberto + parentesesAbertos(linha)) : 0
    return corrigida
  })
  depois.forEach((l, i) => { if (l !== linhas[i]) achados.push({ p, linha: i + 1, de: linhas[i].trim(), para: l.trim() }) })
  if (corrigir && depois.join('\n') !== antes) writeFileSync(p, depois.join('\n'), 'utf8')
}

for (const a of achados) {
  console.log(`${a.p.replace(/\\/g, '/').split('/src/')[1]}:${a.linha}`)
  console.log(`  - ${a.de.slice(0, 160)}`)
  console.log(`  + ${a.para.slice(0, 160)}`)
}
if (achados.length === 0) {
  console.log('acentos: ok — nenhuma mensagem de tela com acento faltando.')
  process.exit(0)
}
console.log(`\n${achados.length} mensagem(ns) de tela com acento faltando.`)
console.log('Rode com --corrigir, CONFIRA o diff, e ajuste os testes que afirmam a letra.')
process.exit(corrigir ? 0 : 1)
