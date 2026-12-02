#!/usr/bin/env node
/**
 * CREDENCIAL MAIUSCULIZADA PELO FORMULARIO — o campo que grava outra coisa.
 *
 * ─── O defeito real que originou esta guarda ──────────────────────────
 *
 * Em 09/10/2026, no print do cadastro de operadora, o par de credenciais do
 * APN saiu assim:
 *
 *     Usuário do APN   vivo
 *     Senha do APN     VIVO     <- digitado "vivo"
 *
 * O `handleField` do `CrudPage` passa todo campo de texto por `caixaDoPainel`,
 * que MAIUSCULIZA e tira acento — e isso esta certo para nome, cidade, marca
 * e modelo, que e o grosso dos formularios. Para credencial, nao: a senha do
 * APN diferencia caixa, e gravada "VIVO" ela simplesmente nao autentica. O
 * chip nao conecta, e isso NAO aparece aqui: aparece la na ponta, como
 * rastreador que nunca reporta posicao. Nenhum erro, nenhum 422, nenhum log.
 *
 * O campo ao lado saiu certo por acidente — ele ja tinha `lowercase: true`.
 *
 * ─── O nome da marca engana, e e por isso que isto existe ─────────────
 *
 * `lowercase: true` no `CrudPage` NAO converte para minusculas: ele so manda
 * PULAR o `caixaDoPainel`, preservando o que foi digitado. Quem le a marca
 * pelo nome conclui que ela forca minusculas e evita usa-la numa senha — que
 * foi exatamente o raciocinio que deixou o campo sem ela.
 *
 * ─── O que a guarda cobra, e onde ─────────────────────────────────────
 *
 * Todo campo DENTRO de um `formFields = [ ... ]` cuja chave termina em
 * `senha`, `token`, `secret`, `chave` ou `api_key` declara `lowercase: true`
 * ou `type: 'password'` — as duas unicas formas de o valor chegar ao banco
 * como foi digitado.
 *
 * O recorte por `formFields` nao e economia, e precisao. A primeira versao
 * varria o arquivo inteiro e acusou tres campos de `Tenants.jsx` (token do
 * WhatsApp, senha do SMTP, token do SMS): sao credenciais de verdade, mas
 * aquela tela tem `handleField` PROPRIO, que grava o valor cru — nao ha
 * maiusculizacao nenhuma ali. Guarda que acusa codigo correto ensina a
 * ignorar a guarda. O defeito mora em `CrudPage.handleField`, entao e la que
 * ela olha.
 *
 * Uso:
 *   node scripts/conferir-credenciais-maiusculizadas.mjs             (sai 1 se achar)
 *   node scripts/conferir-credenciais-maiusculizadas.mjs --autoteste (prova que reprova)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = join(AQUI, '..', 'src')

/**
 * As chaves que guardam credencial.
 *
 * `senha` pega `senha`, `apn.senha`, `admin_senha`. Os outros quatro estao
 * aqui por antecipacao, e nao por defeito medido: token, chave e segredo de
 * integracao tem exatamente o mesmo problema no dia em que alguem puser um
 * deles num formulario do CrudPage.
 */
const TERMINACOES = ['senha', 'token', 'secret', 'chave', 'api_key']

/** A linha declara um campo de formulario com uma dessas chaves? */
function chaveDeCredencial(linha) {
  const m = /key:\s*'([^']+)'/.exec(linha)
  if (!m) return null
  const chave = m[1].toLowerCase()
  return TERMINACOES.some((t) => chave === t || chave.endsWith(`.${t}`) || chave.endsWith(`_${t}`))
    ? m[1]
    : null
}

/** O campo esta protegido do `caixaDoPainel`? */
function preservaOqueFoiDigitado(trecho) {
  return /lowercase:\s*true/.test(trecho) || /type:\s*'(password|email|url)'/.test(trecho)
}

const QUEBRA = String.fromCharCode(10)

/** So o que passa pelo `handleField` do CrudPage: o que esta num `formFields`. */
function camposDoArquivo(texto) {
  const achados = []
  const linhas = texto.split(QUEBRA)
  let dentro = false
  let profundidade = 0
  for (let i = 0; i < linhas.length; i++) {
    if (!dentro) {
      if (!/^\s*const formFields\s*=\s*\[/.test(linhas[i])) continue
      dentro = true
      profundidade = 0
    }
    for (const ch of linhas[i]) {
      if (ch === '[') profundidade += 1
      else if (ch === ']') profundidade -= 1
    }
    const chave = chaveDeCredencial(linhas[i])
    if (chave) {
      // Um campo pode ocupar varias linhas: a declaracao e lida do `{` ao `}`
      // do mesmo item, com a linha anterior junto (o `{ key:` pode comecar
      // acima). Linha a linha, `key:` numa e `lowercase:` na seguinte
      // contariam como campo desprotegido.
      let bloco = i > 0 ? `${linhas[i - 1]} ${linhas[i]}` : linhas[i]
      let j = i
      while (j + 1 < linhas.length && !/\},?\s*$/.test(bloco) && j - i < 5) {
        j += 1
        bloco += ` ${linhas[j]}`
      }
      if (!preservaOqueFoiDigitado(bloco)) achados.push({ chave, linha: i + 1 })
    }
    if (profundidade <= 0) dentro = false
  }
  return achados
}

function arquivos(dir) {
  const saida = []
  for (const nome of readdirSync(dir)) {
    const cheio = join(dir, nome)
    if (statSync(cheio).isDirectory()) saida.push(...arquivos(cheio))
    else if (/\.jsx?$/.test(nome)) saida.push(cheio)
  }
  return saida
}

function autoteste() {
  console.log(`auto-teste da guarda de credencial maiusculizada:${QUEBRA}`)
  const casos = [
    ['acusa senha sem marca nenhuma',
      "  { key: 'apn.senha', label: 'Senha do APN', secao: 'APN' },", true],
    ['acusa token sem marca',
      "  { key: 'api_token', label: 'Token', secao: 'Integracao' },", true],
    ['NAO acusa senha com lowercase',
      "  { key: 'senha', label: 'Senha', lowercase: true, secao: 'Acesso' },", false],
    ['NAO acusa senha com type password',
      "  { key: 'login.senha', label: 'Senha', type: 'password', secao: 'Acesso' },", false],
    ['NAO acusa campo que nao e credencial',
      "  { key: 'nome', label: 'Nome', required: true },", false],
    ['NAO acusa chave que so CONTEM a palavra',
      "  { key: 'senha_conferida_em', label: 'Conferida em', type: 'date' },", false],
  ]
  let falhou = false
  for (const [nome, linha, deve] of casos) {
    // Embrulhado num `formFields`, que e o recorte real da guarda.
    const fonte = ['const formFields = [', linha, ']'].join(QUEBRA)
    const ok = (camposDoArquivo(fonte).length > 0) === deve
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${nome}`)
  }

  // FORA do `formFields` nao e assunto desta guarda: `Tenants.jsx` tem
  // `handleField` proprio e grava o valor cru. Sem esta linha, o recorte
  // poderia sumir numa "simplificacao" e a guarda voltaria a acusar codigo
  // correto.
  const solto = ["const integracoes = [", "  { key: 'integ_smtp_senha', label: 'Senha' },", ']'].join(QUEBRA)
  const foraOk = camposDoArquivo(solto).length === 0
  if (!foraOk) falhou = true
  console.log(`  ${foraOk ? 'ok  ' : 'FALHOU'} NAO acusa credencial fora de um formFields`)

  // A COLHEITA, antes do resultado: guarda que varre zero arquivo tem o mesmo
  // verde de guarda satisfeita — ja aconteceu cinco vezes neste repositorio.
  // Com o recorte por `formFields`, esta linha vale dobrado: ela e o que
  // acusa um recorte apertado demais, que nao alcancaria campo nenhum.
  const comCredencial = arquivos(RAIZ).filter((p) => {
    const t = readFileSync(p, 'utf8')
    return t.includes('const formFields') && t.split(QUEBRA).some(chaveDeCredencial)
  })
  if (comCredencial.length === 0) {
    falhou = true
    console.log('  FALHOU a varredura nao achou NENHUM campo de credencial em formFields — ela quebrou')
  } else {
    console.log(`  ok   a varredura alcanca ${comCredencial.length} tela(s) com campo de credencial`)
  }

  console.log(falhou
    ? `${QUEBRA}auto-teste: FALHOU — a guarda nao mede o que diz medir.`
    : `${QUEBRA}auto-teste: ok — acusa credencial sem marca, aceita as duas formas de preservar, e so dentro de formFields.`)
  return falhou ? 1 : 0
}

if (process.argv.includes('--autoteste')) process.exit(autoteste())

const achados = []
for (const p of arquivos(RAIZ)) {
  for (const a of camposDoArquivo(readFileSync(p, 'utf8'))) {
    achados.push({ arquivo: p.replace(/\\/g, '/').split('/src/')[1], ...a })
  }
}

for (const a of achados) console.log(`${a.arquivo}:${a.linha}  ${a.chave}`)

if (achados.length === 0) {
  console.log('credenciais: ok — todo campo de senha/token preserva o que foi digitado.')
  process.exit(0)
}
console.log(`${QUEBRA}${achados.length} campo(s) de credencial sem protecao de caixa.`)
console.log('Declare `lowercase: true` (que no CrudPage significa "nao maiusculize")')
console.log("ou `type: 'password'`. Sem isso, `caixaDoPainel` grava a senha em MAIUSCULAS")
console.log('e a credencial deixa de autenticar — sem erro em lugar nenhum.')
process.exit(1)
