#!/usr/bin/env node
/**
 * O QUE A CONSULTA DE PLACA PREENCHE TEM QUE CABER NO SELETOR.
 *
 * ─── O defeito que esta guarda existe para impedir ────────────────────
 *
 * A consulta de placa (wdapi2) devolve o vocabulario do DOCUMENTO do veiculo,
 * e ele nao e o do painel:
 *
 *   documento        painel
 *   AUTOMOVEL        CARRO
 *   MOTOCICLETA      MOTO
 *   CAMIONETA        CAMINHONETE
 *   MICRO-ONIBUS     ONIBUS
 *   "Branca"         BRANCO
 *
 * Nenhuma dessas palavras da esquerda existe nas listas que os seletores de
 * Tipo e de Cor renderizam. Jogar a resposta crua no formulario produz o pior
 * tipo de defeito que este projeto ja catalogou: **o campo fica preenchido na
 * tela, a API responde 200, e o valor nao tem como voltar.** Ao reabrir a
 * ficha, o `<select>` nao encontra opcao com aquele valor e mostra "Nao
 * informado" — exatamente como se nada tivesse sido gravado. Ver
 * [[campo-fora-do-schema-some-calado]] e [[paleta-incompleta-pinta-com-a-cor-errada]].
 *
 * E o icone do funil desenha a partir desses dois campos: tipo que a lista nao
 * reconhece volta a ser carro cinza, que foi o defeito que `tipoDoVeiculo.js`
 * nasceu para corrigir.
 *
 * ─── Por que a guarda ancora nos SELETORES ────────────────────────────
 *
 * A pergunta nao e "o tradutor devolve alguma coisa?" — e "ele devolve algo
 * que a tela consegue MOSTRAR?". Comparar o tradutor com uma segunda copia da
 * lista de tipos daria verde no dia em que as duas esquecessem o mesmo item
 * (ver [[guarda-entre-duas-copias-fica-verde]]). Por isso a fonte declarada
 * aqui e `TIPOS_CONHECIDOS` / `CORES_CONHECIDAS`: sao as mesmas constantes que
 * o formulario do lead usa para montar as `<option>`.
 *
 * Uso:
 *   node scripts/conferir-consulta-de-placa.mjs             (sai 1 se achar)
 *   node scripts/conferir-consulta-de-placa.mjs --autoteste (prova que reprova)
 */
import { TIPOS_CONHECIDOS, tipoDaConsultaDePlaca } from '../src/utils/tipoDoVeiculo.js'
import { CORES_CONHECIDAS, nomeDaCorConhecida } from '../src/utils/corDoVeiculo.js'

/**
 * O vocabulario que o documento usa, nas grafias em que ele chega.
 *
 * Minusculas, acento e espaco entram de proposito: a resposta do fornecedor
 * nao e normalizada, e foi assim ("Branca", "Micro-onibus") que ela chegou.
 */
const TIPOS_DO_DOCUMENTO = [
  'AUTOMOVEL', 'automovel', 'Automóvel',
  'CAMIONETA', 'CAMINHONETE', 'PICK-UP',
  'CAMINHAO', 'Caminhão', 'CAMINHAO TRATOR',
  'MOTOCICLETA', 'MOTONETA', 'CICLOMOTOR', 'TRICICLO',
  'ONIBUS', 'MICRO-ONIBUS', 'Ônibus',
  'UTILITARIO', 'TRATOR DE RODAS', 'QUADRICICLO',
]

const CORES_DO_DOCUMENTO = [
  'Branca', 'BRANCO', 'Prata', 'Cinza', 'Preta', 'Vermelha',
  'Azul', 'Verde', 'Amarela', 'Bege', 'Laranja', 'Marrom',
  'Roxa', 'Vinho', 'Dourada',
]

/** O que o `<select>` de Tipo realmente oferece. */
const OPCOES_DE_TIPO = new Set(TIPOS_CONHECIDOS)
/** O que o `<select>` de Cor realmente oferece — ele grava em MAIUSCULAS. */
const OPCOES_DE_COR = new Set(CORES_CONHECIDAS.map((c) => c.toUpperCase()))

/** Os problemas de um tradutor: devolveu nada, ou devolveu o que nao existe. */
function conferir(nome, entradas, traduzir, opcoes) {
  const problemas = []
  for (const bruto of entradas) {
    const saida = traduzir(bruto)
    if (!saida) {
      problemas.push(`${nome}: "${bruto}" nao foi traduzido — o campo fica vazio depois de consultar`)
      continue
    }
    if (!opcoes.has(saida)) {
      problemas.push(`${nome}: "${bruto}" virou "${saida}", que nenhuma opcao do seletor tem — some ao reabrir a ficha`)
    }
  }
  return problemas
}

function autoteste() {
  let falhou = false
  const diz = (o_que, ok, detalhe) => {
    if (!ok) falhou = true
    console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${o_que}${ok || !detalhe ? '' : ` (${detalhe})`}`)
  }

  // DEFEITO REPLANTADO 1: o tradutor que nao traduz (devolve o cru). E o que
  // acontece se alguem "simplificar" o mapa achando que o valor ja vem certo.
  const cru = conferir('tipo', ['AUTOMOVEL'], (v) => v, OPCOES_DE_TIPO)
  diz('acusa traducao que devolve o vocabulario do documento', cru.length === 1, JSON.stringify(cru))

  // DEFEITO REPLANTADO 2: o tradutor mudo. Devolver '' para tudo passaria numa
  // guarda que so perguntasse "a saida esta na lista?" — '' nunca esta errado.
  const mudo = conferir('tipo', ['AUTOMOVEL'], () => '', OPCOES_DE_TIPO)
  diz('acusa traducao que nao devolve nada', mudo.length === 1, JSON.stringify(mudo))

  diz('nao acusa traducao correta', conferir('tipo', ['AUTOMOVEL'], () => 'CARRO', OPCOES_DE_TIPO).length === 0)

  // A guarda tem de enxergar o seletor de verdade: lista vazia aqui seria uma
  // guarda que reprova tudo, e reprovar tudo e tao inutil quanto aprovar tudo.
  diz('enxerga as opcoes do seletor de tipo', OPCOES_DE_TIPO.size > 5, String(OPCOES_DE_TIPO.size))
  diz('enxerga as opcoes do seletor de cor', OPCOES_DE_COR.size > 5, String(OPCOES_DE_COR.size))

  console.log(falhou
    ? '\nauto-teste: FALHOU — a guarda nao mede o que diz medir.'
    : '\nauto-teste: ok — acusa o cru, acusa o mudo, e le as opcoes reais do seletor.')
  return falhou ? 1 : 0
}

if (process.argv.includes('--autoteste')) process.exit(autoteste())

const problemas = [
  ...conferir('tipo', TIPOS_DO_DOCUMENTO, tipoDaConsultaDePlaca, OPCOES_DE_TIPO),
  ...conferir('cor', CORES_DO_DOCUMENTO, nomeDaCorConhecida, OPCOES_DE_COR),
]

if (!problemas.length) {
  console.log(
    `consulta de placa: ok — ${TIPOS_DO_DOCUMENTO.length} tipos e ${CORES_DO_DOCUMENTO.length} cores do documento `
    + 'caem em opcao que o seletor mostra.'
  )
  process.exit(0)
}
for (const p of problemas) console.log(`  ${p}`)
console.log(`\n${problemas.length} valor(es) da consulta de placa que o formulario nao consegue mostrar.`)
console.log('Nao da erro: o campo aparece preenchido, salva, e volta vazio na proxima abertura da ficha.')
process.exit(1)
