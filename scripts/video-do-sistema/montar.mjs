#!/usr/bin/env node
/**
 * MONTAGEM DO MP4 — poe a faixa de identificacao em cada quadro e junta tudo.
 *
 * A faixa existe pelo mesmo motivo do print de entrega: a captura do navegador
 * nao traz a barra de endereco, e um video de tela sem a URL dentro da imagem
 * nao diz de onde aquilo saiu. Cada quadro carrega o nome da tela, o endereco
 * e uma linha explicando o que aquela tela faz.
 *
 * O texto entra por `textfile=` em vez de `text=`: acento, barra e dois-pontos
 * dentro de `text=` sao interpretados pelo proprio ffmpeg, e o que aparece na
 * tela deixa de ser o que foi escrito aqui.
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const AQUI = import.meta.dirname
const FFMPEG = 'C:\\Users\\Alfredo Gomes\\bin\\ffmpeg\\ffmpeg-7.1-essentials_build\\bin\\ffmpeg.exe'
const PRONTOS = join(AQUI, 'prontos')
const TXT = join(AQUI, 'txt')
const FONTES = join(AQUI, 'fontes')
const SAIDA = process.argv[2] || 'C:\\Users\\Alfredo Gomes\\Downloads\\RASTOR-sistema-completo.mp4'

const FAIXA = 70          // altura da faixa, em pixels
const FUNDO = '0x0E0E12'  // mesma familia do tema escuro do painel
const ACENTO = '0x0A84FF' // o azul do sistema

const quadros = JSON.parse(readFileSync(join(AQUI, 'quadros.json'), 'utf8'))

for (const d of [PRONTOS, TXT, FONTES]) {
  if (existsSync(d)) rmSync(d, { recursive: true, force: true })
  mkdirSync(d, { recursive: true })
}
// Fonte copiada para perto: caminho com "C:" dentro de um filtro do ffmpeg
// precisa de escape, e escape dentro de filtro ja virou defeito antes.
copyFileSync('C:\\Windows\\Fonts\\segoeuib.ttf', join(FONTES, 'bold.ttf'))
copyFileSync('C:\\Windows\\Fonts\\segoeui.ttf', join(FONTES, 'normal.ttf'))

function ff(args) {
  const r = spawnSync(FFMPEG, args, { cwd: AQUI, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg falhou:\n${args.join(' ')}\n${r.stderr?.slice(-1500)}`)
}

console.log(`compondo ${quadros.length} quadros...`)
const lista = []

quadros.forEach((q, i) => {
  const base = q.arquivo.replace('.png', '')
  const destino = `prontos/${q.arquivo}`
  const cartela = q.tipo === 'capa' || q.tipo === 'secao' || q.tipo === 'fim'

  if (cartela) {
    // Cartela ja e um quadro inteiro desenhado: a faixa so continua o fundo.
    ff(['-y', '-loglevel', 'error', '-i', `quadros/${q.arquivo}`,
      '-vf', `pad=1920:1080:0:${FAIXA}:color=0x0B0B0F`,
      '-frames:v', '1', destino])
  } else {
    writeFileSync(join(TXT, `${base}-t.txt`), q.titulo, 'utf8')
    writeFileSync(join(TXT, `${base}-s.txt`), q.subtitulo, 'utf8')
    const filtro = [
      `pad=1920:1080:0:${FAIXA}:color=${FUNDO}`,
      `drawbox=x=0:y=${FAIXA - 3}:w=1920:h=3:color=${ACENTO}:t=fill`,
      `drawtext=fontfile=fontes/bold.ttf:textfile=txt/${base}-t.txt:x=46:y=13:fontsize=27:fontcolor=0xFFFFFF`,
      `drawtext=fontfile=fontes/normal.ttf:textfile=txt/${base}-s.txt:x=46:y=44:fontsize=19:fontcolor=0x9A9AA6`,
      `drawtext=fontfile=fontes/bold.ttf:text=RASTOR:x=1920-tw-46:y=22:fontsize=25:fontcolor=0x5A5C68`,
    ].join(',')
    ff(['-y', '-loglevel', 'error', '-i', `quadros/${q.arquivo}`, '-vf', filtro, '-frames:v', '1', destino])
  }

  lista.push(`file '${destino}'`, `duration ${q.segundos}`)
  if (i === quadros.length - 1) lista.push(`file '${destino}'`) // o concat precisa do ultimo repetido
  if ((i + 1) % 20 === 0) console.log(`  ${i + 1}/${quadros.length}`)
})

writeFileSync(join(AQUI, 'lista.txt'), lista.join('\n'), 'utf8')

const total = quadros.reduce((s, q) => s + q.segundos, 0)
console.log(`codificando ${Math.floor(total / 60)}min ${Math.round(total % 60)}s...`)

// `-t total` corta no comprimento do ROTEIRO. Sem ele o arquivo sai mais longo
// do que a soma dos quadros: o concat exige repetir o ultimo arquivo (linha
// acima) e essa repeticao entra SEM `duration`, ganhando a duracao cheia de
// novo. Como o fade-out termina exatamente em `total`, o que sobra nao e a
// cartela de fecho parada — e TELA PRETA. O MP4 de 07/10 saiu com 711,5s para
// um roteiro de 705,5s: seis segundos de nada no fim, que num video de
// apresentacao parecem arquivo corrompido ou corte perdido.
ff(['-y', '-loglevel', 'error', '-stats', '-f', 'concat', '-safe', '0', '-i', 'lista.txt',
  '-vf', `fps=30,format=yuv420p,fade=t=in:st=0:d=1.2,fade=t=out:st=${(total - 1.8).toFixed(2)}:d=1.8`,
  '-t', total.toFixed(2),
  '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart',
  SAIDA])

console.log(`\npronto: ${SAIDA}`)
