#!/usr/bin/env node
/**
 * O MODELO QUE A TELA ENTREGA TEM QUE SER LIDO PELA TELA.
 *
 * ─── O defeito real que originou esta guarda ──────────────────────────
 *
 * Medido em 07/10/2026, no mesmo dia em que a importação de planilha entrou:
 * a planilha baixada do próprio botão **Baixar modelo** voltava com as SEIS
 * colunas de veículo na lista de "não reconheci".
 *
 * A causa era boba e invisível: o modelo escreve o RÓTULO ("Marca do
 * veículo") e o campo se chama `veiculo_marca`. Palavras na ordem trocada —
 * nem o casamento exato nem o parcial pegavam. E o mapeamento não dá erro:
 * coluna ignorada simplesmente não entra. O lead chegaria ao funil sem
 * veículo, sem cor e sem quantidade, e isso só apareceria na hora de montar a
 * proposta, semanas depois, quando ninguém mais liga uma coisa à outra.
 *
 * O que torna o caso perigoso é que ele passa em TODO teste feito à mão: quem
 * escreve a planilha de ensaio escreve "Marca", "Modelo", "Qtd" — os nomes
 * curtos, que casam. O cabeçalho longo só aparece em quem usou o modelo, que
 * é justamente a pessoa que nunca importou nada antes.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * `modeloDeLeads()` gera um arquivo. `lerCsv` + `mapearColunas` leem esse
 * mesmo arquivo. **Zero colunas ignoradas**, e cada linha de exemplo tem de
 * sair com o nome preenchido — senão o modelo ensina a montar uma planilha
 * que o sistema descarta.
 *
 * Isto é uma IDA E VOLTA pela mesma peça, e não a comparação de duas cópias
 * que podem esquecer o mesmo campo: o modelo é a fonte declarada, e quem
 * responde é o leitor.
 *
 * Uso:
 *   node scripts/conferir-modelo-de-leads.mjs             (sai 1 se achar)
 *   node scripts/conferir-modelo-de-leads.mjs --autoteste (prova que reprova)
 */
import {
  CAMPOS_DO_LEAD, lerCsv, mapearColunas, linhasMapeadas, modeloDeLeads,
} from '../src/utils/planilhaDeLeads.js'

/** Lê o modelo com os mesmos olhos da tela. */
function ler(texto) {
  const { colunas, linhas } = lerCsv(String(texto).replace(/^﻿/, ''))
  const mapa = mapearColunas(colunas)
  return {
    colunas,
    ignoradas: colunas.filter((c) => !mapa[c]),
    linhas: linhasMapeadas(linhas, mapa),
  }
}

function autoteste() {
  let falhou = false
  const diz = (nome, ok, detalhe) => {
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${nome}${ok || !detalhe ? '' : ` (${detalhe})`}`)
  }

  // A guarda PRECISA ficar vermelha com o defeito replantado. Aqui o defeito
  // é o cabeçalho com as palavras na ordem do rótulo, que foi exatamente o
  // que passou despercebido — se isto der "nenhuma ignorada", a guarda não
  // mede o que diz medir.
  const comDefeito = ler('Nome;Marca do veiculo rastreado\nFULANO;FIAT')
  diz('acusa coluna que nao casa com campo nenhum', comDefeito.ignoradas.length === 1,
    JSON.stringify(comDefeito.ignoradas))

  const curto = ler('Nome;Marca;Qtd\nFULANO;FIAT;2')
  diz('aceita o cabecalho curto (apelido)', curto.ignoradas.length === 0,
    JSON.stringify(curto.ignoradas))

  const semNome = ler('Telefone\n(41) 3555-0101')
  diz('linha sem nome e vista como sem nome', !semNome.linhas[0]?.nome)

  console.log(falhou
    ? '\nauto-teste: FALHOU — a guarda nao mede o que diz medir.'
    : '\nauto-teste: ok — acusa coluna orfa, aceita apelido e enxerga linha sem nome.')
  return falhou ? 1 : 0
}

if (process.argv.includes('--autoteste')) process.exit(autoteste())

const { colunas, ignoradas, linhas } = ler(modeloDeLeads())
const problemas = []

if (ignoradas.length) {
  problemas.push(`${ignoradas.length} coluna(s) do modelo nao sao reconhecidas: ${ignoradas.join(', ')}`)
}
if (!linhas.length) {
  problemas.push('o modelo nao tem nenhuma linha de exemplo — quem baixa nao ve o formato')
}
linhas.forEach((l, i) => {
  if (!String(l.nome ?? '').trim()) {
    problemas.push(`a linha de exemplo ${i + 1} sai sem nome, e seria pulada na importacao`)
  }
})
// Todo campo do catalogo tem de caber no modelo: campo novo que nao entra no
// cabecalho e um campo que ninguem consegue preencher pela planilha.
for (const c of CAMPOS_DO_LEAD) {
  if (!colunas.some((col) => col === c.rotulo)) {
    problemas.push(`o campo "${c.rotulo}" existe no catalogo e nao esta no modelo`)
  }
}

if (!problemas.length) {
  console.log(`modelo de leads: ok — ${colunas.length} colunas, ${linhas.length} exemplo(s), nenhuma ignorada.`)
  process.exit(0)
}
for (const p of problemas) console.log(`  ${p}`)
console.log(`\n${problemas.length} problema(s) no modelo que a tela entrega.`)
console.log('Coluna ignorada nao da erro: o lead entra sem o campo e isso so aparece semanas depois.')
process.exit(1)
