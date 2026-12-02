#!/usr/bin/env node
/**
 * DATA DA API NUM `<input type="date">` — o campo que abre vazio com o valor
 * no banco.
 *
 * ─── O defeito real que originou esta guarda ──────────────────────────
 *
 * Relato do dono em 06/10/2026: "ao editar rastreador, a data da compra nao
 * esta ficando salva". Medido na API no mesmo minuto: ela ESTAVA salva —
 * `data_compra: "2026-10-06T00:00:00.000Z"`. O que falhava era a tela.
 *
 * O input de data do HTML so aceita `YYYY-MM-DD`. Recebendo um ISO completo
 * ele nao reclama, nao avisa e nao registra nada: descarta o valor e desenha
 * o `dd/mm/aaaa` cinza. Quem edita ve um campo em branco e conclui que o
 * sistema perdeu a data.
 *
 * E nas telas em que a data e OBRIGATORIA — vencimento de fatura e de despesa
 * — o estrago passa de confusao a bloqueio: campo vazio reprova no `required`
 * do HTML, e a edicao inteira fica travada ate alguem redigitar o vencimento
 * que ja estava la.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * Todo `<input>` de `date`, `time`, `month` ou `datetime-local` recebe o valor
 * por `paraCampoDeData(...)` (`utils/formatting.js`), que recorta o ISO no
 * tamanho que cada tipo aceita. A regra e mecanica de proposito: ela nao tenta
 * adivinhar se AQUELE valor vem da API — passar pelo helper e barato, e vale
 * tambem para estado local, onde ele e inofensivo.
 *
 * ─── O que ela NAO ve ─────────────────────────────────────────────────
 *
 * Input com o tipo em VARIAVEL (`type={field.type || 'text'}`), que e o caso do
 * `CrudPage` — o componente generico que desenha os formularios de 30 telas.
 * La a normalizacao esta feita a mao, no proprio componente, com o porque
 * escrito ao lado. E justamente o arquivo onde o defeito era mais caro, entao
 * fica dito aqui: mexeu no input generico do CrudPage, confira aquele trecho.
 *
 * Uso:
 *   node scripts/conferir-datas-em-formulario.mjs             (sai 1 se achar)
 *   node scripts/conferir-datas-em-formulario.mjs --autoteste (prova que reprova)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { paraCampoDeData } from '../src/utils/formatting.js'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')
const TIPOS = ['date', 'time', 'month', 'datetime-local']
const TIPO = new RegExp(`type=(?:"|\\{')(${TIPOS.join('|')})(?:"|'\\})`, 'g')

/** O `}` que fecha a chave aberta em `i`. */
function fimDaChave(texto, i) {
  let nivel = 0
  for (let j = i; j < texto.length; j++) {
    if (texto[j] === '{') nivel++
    else if (texto[j] === '}' && --nivel === 0) return j
  }
  return -1
}

/**
 * Os inputs de data do arquivo, com o valor que cada um recebe.
 * Exportada para o auto-teste medir a mesma funcao que a varredura usa.
 */
export function inputsDeData(texto) {
  const achados = []
  TIPO.lastIndex = 0
  let m
  while ((m = TIPO.exec(texto)) !== null) {
    const abre = texto.lastIndexOf('<input', m.index)
    if (abre < 0) continue
    // Fim da tag: o primeiro `>` fora de chaves depois do `type`.
    let nivel = 0, fecha = -1
    for (let j = m.index + m[0].length; j < texto.length; j++) {
      const c = texto[j]
      if (c === '{') nivel++
      else if (c === '}') nivel--
      else if (c === '>' && nivel === 0) { fecha = j; break }
    }
    if (fecha < 0) continue
    const tag = texto.slice(abre, fecha)
    const mv = /value=\{/.exec(tag)
    if (!mv) continue                       // input sem `value` nao e campo controlado
    const ini = abre + mv.index + mv[0].length - 1
    const f = fimDaChave(texto, ini)
    if (f < 0) continue
    const valor = texto.slice(ini + 1, f).trim()
    achados.push({
      tipo: m[1],
      valor,
      linha: texto.slice(0, abre).split('\n').length,
      ok: valor.startsWith('paraCampoDeData('),
    })
  }
  return achados
}

function arquivos(dir, saida = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) { arquivos(p, saida); continue }
    if (/\.jsx?$/.test(e)) saida.push(p)
  }
  return saida
}

function autoteste() {
  const casos = [
    ['acusa data crua da API',
     '<input type="date" value={form.data_compra || \'\'} onChange={x} />', true],
    ['acusa hora crua',
     '<input type="time" value={editForm.hora_agendada} onChange={x} />', true],
    ['acusa mes cru',
     '<input type="month" value={periodo} onChange={x} />', true],
    ['NAO acusa valor pelo helper',
     '<input type="date" value={paraCampoDeData(form.data_compra)} onChange={x} />', false],
    ['NAO acusa helper com tipo',
     "<input type=\"month\" value={paraCampoDeData(periodo, 'month')} onChange={x} />", false],
    ['NAO acusa input de texto',
     '<input type="text" value={form.placa} onChange={x} />', false],
    ['NAO acusa input de data sem value (nao controlado)',
     '<input type="date" ref={campo} />', false],
  ]
  let falhou = false
  for (const [nome, trecho, deve] of casos) {
    const achados = inputsDeData(trecho)
    const acusa = achados.some((a) => !a.ok)
    const ok = acusa === deve
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${nome}`)
  }

  /*
   * O COMPORTAMENTO do helper, e nao so o uso dele.
   *
   * A primeira versao de `paraCampoDeData` terminava com `return s.slice(0,10)`
   * como PADRAO. O `CrudPage` a chama para TODO campo do formulario, entao
   * nome, cidade e telefone sairam cortados em 10 caracteres em ~30 telas, por
   * uma hora, em 06/10/2026 — e a varredura acima continuava VERDE, porque ela
   * so olha QUEM chama, nunca o que a funcao devolve. Era uma guarda que
   * aprovava o defeito que ela existia para evitar.
   */
  const INSTANTE_COM_FUSO = '2026-10-26T16:30:00.000Z'
  const comportamento = [
    ['data ISO vira YYYY-MM-DD', paraCampoDeData('2026-10-26T00:00:00.000Z', 'date'), '2026-10-26'],
    ['mes recorta em 7', paraCampoDeData('2026-10-26T00:00:00.000Z', 'month'), '2026-10'],
    ['hora recorta em 5', paraCampoDeData('16:30:00', 'time'), '16:30'],
    // `datetime-local` e INSTANTE, nao dia civil: o campo mostra o relogio de
    // quem le. Ate 08/10/2026 esta linha cobrava o recorte cru do ISO
    // (`'2026-10-26T16:30'`) — ou seja, a guarda afirmava como CORRETO o
    // defeito do agendamento do lead, que abria tres horas adiante e andava
    // mais tres a cada Salvar. Era a mesma armadilha que o proprio cabecalho
    // abaixo descreve: guarda que aprova o defeito que existe para evitar.
    //
    // A asercao e de IDA E VOLTA de proposito. Comparar com uma hora escrita a
    // mao ('13:30') passaria aqui e falharia no CI, que roda em UTC — e o
    // contrario tambem: a versao antiga desta linha so ficava verde PORQUE o
    // valor esperado era o de Greenwich. Ida e volta reprova em qualquer fuso.
    ['instante volta ao MESMO instante', new Date(paraCampoDeData(INSTANTE_COM_FUSO, 'datetime-local')).toISOString(), INSTANTE_COM_FUSO],
    ['hora de parede sem fuso passa intacta', paraCampoDeData('2026-10-26T16:30', 'datetime-local'), '2026-10-26T16:30'],
    ['TEXTO passa inteiro', paraCampoDeData('TECNICO OPERACIONAL DA FROTA', 'text'), 'TECNICO OPERACIONAL DA FROTA'],
    ['telefone mascarado passa inteiro', paraCampoDeData('(31) 95256-7890', 'text'), '(31) 95256-7890'],
    ['tipo desconhecido passa inteiro', paraCampoDeData('BELO HORIZONTE', 'tel'), 'BELO HORIZONTE'],
    ['vazio vira vazio', paraCampoDeData(null, 'date'), ''],
  ]
  for (const [nome, obtido, esperado] of comportamento) {
    const ok = obtido === esperado
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${nome}${ok ? '' : ` (${JSON.stringify(obtido)} != ${JSON.stringify(esperado)})`}`)
  }
  console.log(falhou
    ? '\nauto-teste: FALHOU — a guarda nao mede o que diz medir.'
    : '\nauto-teste: ok — acusa data crua, aceita o helper, e o helper so recorta data.')
  return falhou ? 1 : 0
}

if (process.argv.includes('--autoteste')) process.exit(autoteste())

const achados = []
for (const p of arquivos(RAIZ)) {
  const texto = readFileSync(p, 'utf8')
  for (const a of inputsDeData(texto)) if (!a.ok) achados.push({ p, ...a })
}

for (const a of achados) {
  console.log(`${a.p.replace(/\\/g, '/').split('/src/')[1]}:${a.linha}  type="${a.tipo}"`)
  console.log(`  value={${a.valor.slice(0, 110)}}`)
}

if (achados.length === 0) {
  console.log('datas: ok — todo campo de data recebe o valor por paraCampoDeData.')
  process.exit(0)
}
console.log(`\n${achados.length} campo(s) de data recebendo valor cru.`)
console.log('Use paraCampoDeData(valor[, tipo]) — ISO completo faz o input abrir VAZIO.')
process.exit(1)
