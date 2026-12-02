/**
 * Exportação de listagem para planilha.
 *
 * ─── Por que CSV, e não .xlsx ─────────────────────────────────────────
 *
 * O grupo a que isto pertence se chama "suporte à migração", e o que fecha o
 * ciclo é o arquivo VOLTAR: `POST /admin/bulk-import` lê CSV/TSV com mapeamento
 * de colunas. Exportar num formato que o próprio sistema reimporta é o que
 * transforma a exportação em ferramenta de correção em massa — abrir, ajustar
 * cem linhas, subir de volta.
 *
 * Um `.xlsx` de verdade é um ZIP com XML dentro. O atalho comum (uma tabela
 * HTML salva como `.xls`) faz o Excel abrir com um aviso de "formato não
 * corresponde à extensão" e não reimporta em lugar nenhum. O CSV feito direito
 * abre com dois cliques no Excel e volta para cá.
 *
 * ─── As quatro coisas que fazem o Excel abrir certo ───────────────────
 *
 * 1. **Separador `;`**, e não vírgula. O Excel em português usa a vírgula como
 *    separador DECIMAL; com `,` entre colunas, "R$ 1.234,56" quebra a linha em
 *    duas células e a planilha inteira sai torta.
 * 2. **BOM UTF-8** no começo. Sem ele o Excel assume a codificação do sistema e
 *    "João" vira "JoÃ£o" — em toda a coluna de nomes.
 * 3. **Quebra de linha CRLF**, que é o que a especificação do CSV pede e o que
 *    o Excel espera dentro de célula com texto longo.
 * 4. **Fórmula neutralizada.** Célula que começa com `=`, `+`, `-` ou `@` é
 *    executada pelo Excel ao abrir. Um cliente cadastrado como
 *    `=HYPERLINK("http://...")` viraria um link clicável na planilha de quem
 *    abrisse — é injeção de fórmula, e a defesa é um apóstrofo na frente.
 */

const SEPARADOR = ';'
const BOM = '﻿'

/** Excel executa fórmula em célula que começa com estes caracteres. */
const INICIO_DE_FORMULA = /^[=+\-@\t\r]/

function celula(valor) {
  if (valor === null || valor === undefined) return ''

  if (valor instanceof Date) return valor.toLocaleDateString('pt-BR')

  if (typeof valor === 'number') {
    // Decimal com vírgula: é assim que o Excel pt-BR entende número. Com
    // ponto, ele lê como texto e nenhuma soma funciona na planilha.
    return String(valor).replace('.', ',')
  }

  // Booleano cai no mesmo caminho de texto de propósito. Devolver `sim`/`não`
  // sem aspas funcionava por sorte — nenhuma das duas palavras tem separador
  // dentro. Uma tradução futura com vírgula quebraria a coluna, e o defeito
  // apareceria só na planilha de quem exportasse.
  let texto = typeof valor === 'boolean' ? (valor ? 'sim' : 'não') : String(valor)
  if (INICIO_DE_FORMULA.test(texto)) texto = `'${texto}`
  // Aspas dentro do campo dobram, e o campo inteiro vai entre aspas — a regra
  // do CSV. Aplicada sempre: campo com `;` ou com quebra de linha precisa
  // dela, e decidir caso a caso é onde se erra.
  return `"${texto.replace(/"/g, '""')}"`
}

/**
 * @param colunas [{ chave, rotulo, formatar? }]
 * @param linhas  objetos da listagem
 */
export function montarCsv(colunas, linhas) {
  const cabecalho = colunas.map((c) => celula(c.rotulo ?? c.chave)).join(SEPARADOR)
  const corpo = linhas.map((linha) =>
    colunas
      .map((c) => celula(c.formatar ? c.formatar(linha[c.chave], linha) : linha[c.chave]))
      .join(SEPARADOR)
  )
  return BOM + [cabecalho, ...corpo].join('\r\n')
}

/**
 * Nome com data: quem exporta duas vezes no mesmo dia acumula
 * "clientes (1).csv" na pasta de downloads e depois não sabe qual é qual.
 */
export function nomeDoArquivo(base) {
  const d = new Date()
  const data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${base.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}-${data}.csv`
}

export function baixarCsv(nomeBase, colunas, linhas) {
  const conteudo = montarCsv(colunas, linhas)
  // `text/csv` com charset declarado: sem isso alguns navegadores salvam como
  // `.txt` e o duplo clique não abre no Excel.
  const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeDoArquivo(nomeBase)
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // Sem revogar, o blob fica preso na memória do navegador até a aba fechar.
  URL.revokeObjectURL(url)
}
