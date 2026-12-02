#!/usr/bin/env node
/**
 * CAMPO DE DADO ESCRITO COM ACENTO — o typo que a tela nao denuncia.
 *
 * ─── O defeito real que originou esta guarda ──────────────────────────
 *
 * Em 06/10/2026, ao pedir que o formulario de veiculo desenhasse o veiculo
 * editado, apareceu isto em `Vehicles.jsx`:
 *
 *     value={form.tipo_veículo || ''}
 *     onChange={e => handleField('tipo_veículo', up(e.target.value))}
 *
 * A coluna do banco e `tipo_veiculo`, SEM acento. Tres consequencias, nenhuma
 * com erro na tela:
 *
 *   1. o campo abria sempre vazio, mesmo no veiculo que tinha tipo;
 *   2. o que a pessoa digitasse NUNCA era gravado — o zod do backend descarta
 *      chave desconhecida em silencio, a API responde 200 e a tela diz salvo;
 *   3. "Consultar placa" tambem nao preenchia o tipo, porque a API devolve
 *      `tipo_veiculo` e o codigo lia `tipo_veículo`.
 *
 * Um acento invisivel desligou um campo inteiro, nos tres caminhos, e so foi
 * descoberto por acaso. JavaScript aceita acento em identificador: o build
 * passa, o lint passa, e `form.tipo_veículo` e `undefined` — nao erro.
 *
 * ─── Por que a regra exige `_` no nome ────────────────────────────────
 *
 * Nome de campo neste projeto espelha a coluna do Postgres: ASCII, em
 * snake_case. A primeira versao desta guarda acusava QUALQUER identificador
 * acentuado e devolveu 100 achados — 96 deles prosa de comentario e texto de
 * tela ("Meta do mês:", "Próximo:", "Silêncio aqui é a falha correta").
 * Guarda que grita no lugar errado ensina a ignorar a guarda.
 *
 * Exigir o `_` separa as duas coisas com precisao: `tipo_veículo` casa,
 * "suspensório" nao. O preco e nao enxergar um campo de uma palavra so
 * (`descrição:`) — e esse preco e aceito de proposito, porque a alternativa
 * medida foi ninguem ler o relatorio.
 *
 * Uso:
 *   node scripts/conferir-campos-com-acento.mjs             (sai 1 se achar)
 *   node scripts/conferir-campos-com-acento.mjs --autoteste (prova que reprova)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')

const ACENTO = 'À-ÖØ-öø-ÿ'
/** Identificador snake_case com ao menos uma letra acentuada. */
const CAMPO = `[A-Za-z_$][A-Za-z0-9_$${ACENTO}]*_[A-Za-z0-9_$${ACENTO}]*`
const TEM_ACENTO = new RegExp(`[${ACENTO}]`)

/** `objeto.campo_com_acento` — sem espaco depois do ponto, que e acesso. */
const ACESSO = new RegExp(`\\.(${CAMPO})`, 'g')
/** `campo_com_acento:` — chave de objeto SEM aspas. */
const CHAVE = new RegExp(`(?:^|[{,(\\s])(${CAMPO})\\s*:`, 'g')

/**
 * Tira de cena o que NAO e codigo: comentario de linha e literal de texto.
 * Trocar por espaco (e nao apagar) preserva as colunas.
 */
function soCodigo(linha) {
  const semComentario = linha.replace(/\/\/.*$/, (m) => ' '.repeat(m.length))
  const aspas = new RegExp("(['\"`])(?:\\\\.|(?!\\1)[^\\\\])*\\1", 'g')
  return semComentario.replace(aspas, (m) => ' '.repeat(m.length))
}

export function camposDaLinha(linha) {
  if (/^\s*\*/.test(linha)) return []     // corpo de bloco /* ... */
  const s = soCodigo(linha)
  const nomes = []
  for (const re of [ACESSO, CHAVE]) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(s)) !== null) if (TEM_ACENTO.test(m[1])) nomes.push(m[1])
  }
  return [...new Set(nomes)]
}

function arquivos(dir, saida = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) { arquivos(p, saida); continue }
    if (/\.(jsx?|mjs)$/.test(e)) saida.push(p)
  }
  return saida
}

function autoteste() {
  const casos = [
    ['acusa acesso a propriedade acentuada', "  value={form.tipo_veículo || ''}", true],
    ['acusa chave de objeto acentuada', "    tipo_veículo: fields.tipo_veiculo,", true],
    // Limite conhecido e aceito: o nome do campo ENTRE ASPAS fica fora, porque
    // literal de texto e justamente o que a guarda ignora para nao acusar
    // prosa. Quem pega esse caso e o par — `form.campo` acusa na mesma tela.
    ['NAO alcanca o nome do campo entre aspas', "  onChange={e => handleField('tipo_veículo', v)}", false],
    ['NAO acusa texto de tela entre aspas', "  const aviso = 'Tipo de veículo não informado'", false],
    ['NAO acusa prosa de comentario', '  // o tipo do veículo vem da consulta de placa', false],
    ['NAO acusa prosa de JSX com dois pontos', '      Meta do mês: <strong>{valor}</strong>', false],
    ['NAO acusa palavra acentuada sem underline', '  // cinto além do suspensório: a normalizacao', false],
    ['NAO acusa campo correto', "  value={form.tipo_veiculo || ''}", false],
  ]
  let falhou = false
  for (const [nome, linha, deve] of casos) {
    const ok = (camposDaLinha(linha).length > 0) === deve
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${nome}`)
  }
  console.log(falhou
    ? '\nauto-teste: FALHOU — a guarda nao mede o que diz medir.'
    : '\nauto-teste: ok — acusa campo com acento, ignora prosa, comentario e texto de tela.')
  return falhou ? 1 : 0
}

if (process.argv.includes('--autoteste')) process.exit(autoteste())

const achados = []
for (const p of arquivos(RAIZ)) {
  readFileSync(p, 'utf8').split('\n').forEach((linha, i) => {
    for (const nome of camposDaLinha(linha)) {
      achados.push({ p, linha: i + 1, nome, texto: linha.trim().slice(0, 150) })
    }
  })
}

for (const a of achados) {
  console.log(`${a.p.replace(/\\/g, '/').split('/src/')[1]}:${a.linha}  ${a.nome}`)
  console.log(`  ${a.texto}`)
}

if (achados.length === 0) {
  console.log('campos: ok — nenhum nome de campo escrito com acento.')
  process.exit(0)
}
console.log(`\n${achados.length} nome(s) de campo com acento.`)
console.log('Nome de campo espelha a coluna do banco: sem acento, em snake_case.')
process.exit(1)
