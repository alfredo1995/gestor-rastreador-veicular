import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * O ARQUIVO QUE O NAVEGADOR BAIXA TEM DE SER O ARQUIVO QUE O BUILD GEROU.
 *
 * ─── O defeito, medido em 02/10/2026 ─────────────────────────────────
 *
 * O deploy do frontend e `git archive HEAD | ssh ... tar -x`, feito de uma
 * maquina Windows com `core.autocrlf=true`. O blob fica em LF e quem converte
 * e a SAIDA — `git archive` inclusive. O `.gitattributes` corrige isso por
 * regra, e `public/assets/` nao tinha nenhuma: `git check-attr` respondia
 * vazio para o bundle.
 *
 * Resultado medido no mesmo dia, comparando o que producao serve com o que o
 * `vite build` escreveu:
 *
 *     local (vite)       1.377.757 bytes   CR 0     LF 400
 *     servido no ar      1.378.157 bytes   CR 400   LF 400
 *
 * As 400 quebras de linha viraram CRLF. Nada truncou, e o painel funcionou —
 * JavaScript ignora `\r` como espaco em branco fora de string. **O prejuizo e
 * de outra natureza:** o arquivo conferido e o arquivo entregue deixaram de
 * ser o mesmo arquivo, e num bundle de 1,4 MB ninguem compara sha256 a mao. O
 * que se compara e o nome — e o nome e identico nos dois, porque o hash do
 * nome e calculado pelo vite ANTES da conversao. Um `\r` dentro de template
 * literal (minificador os preserva) mudaria texto visivel sem mudar o nome do
 * arquivo, e a investigacao comecaria pelo lugar errado.
 *
 * Foi a QUINTA vez que um arquivo escapou do `.gitattributes` neste
 * repositorio (as quatro anteriores estao em `fim-de-linha-do-host.test.ts`,
 * todas em arquivo que o Linux EXECUTA). Esta e a primeira num artefato de
 * build, e e por isso que mora num teste separado: aquela guarda pergunta
 * "o Linux executa isto?", e a resposta aqui e nao — quem serve o bundle e o
 * nginx, que nao o interpreta. Alargar a guarda de la para cobrir esta pasta
 * teria enfraquecido a pergunta dela, que e o que `memory/regra-larga-desarma-
 * a-propria-guarda` registra ter acontecido quando se cobriu `scripts/**`.
 *
 * ─── Por que pergunta ao GIT ──────────────────────────────────────────
 *
 * `git check-attr` responde o que o git VAI FAZER, resolvendo ordem de regra,
 * negacao e precedencia. Ler o `.gitattributes` e reimplementar essa
 * resolucao, e a versao que erraria seria a nossa.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')

/** A pasta dos artefatos: saida do `vite build`, versionada e servida pelo nginx. */
const PASTA_DE_ARTEFATOS = 'public/assets'

function atributoText(caminhoRelativo: string): string {
  // `-z` nao ajuda aqui (a saida e uma linha so); o formato e
  // "<caminho>: text: <valor>", e o valor e a ultima palavra.
  const saida = execFileSync('git', ['check-attr', 'text', '--', caminhoRelativo], {
    cwd: RAIZ,
    encoding: 'utf8',
  })
  return saida.trim().split(': ').pop() ?? ''
}

describe('artefato de build viaja byte a byte', () => {
  it('todo arquivo de public/assets esta marcado `-text`', () => {
    const pasta = path.join(RAIZ, PASTA_DE_ARTEFATOS)
    const arquivos = fs.readdirSync(pasta).filter((n) => !n.startsWith('.'))

    // Se a pasta estiver vazia a guarda nao tem o que afirmar, e passar
    // calada seria pior que falhar: ela ficaria verde justamente quando
    // perdeu o objeto. Ver `memory/vigia-que-mede-o-proprio-carimbo`.
    expect(arquivos.length).toBeGreaterThan(0)

    const semRegra = arquivos.filter(
      (nome) => atributoText(`${PASTA_DE_ARTEFATOS}/${nome}`) !== 'unset',
    )
    expect(semRegra).toEqual([])
  })

  /**
   * AUTO-TESTE: a guarda ainda CONSEGUE ficar vermelha?
   *
   * Pergunta por um nome inventado FORA da pasta de artefatos e exige que ele
   * NAO esteja coberto. Sem isto, uma regra larga demais (`** -text`, por
   * exemplo) faria a afirmacao de cima ser verdadeira por construcao, e a
   * guarda nunca mais acusaria nada — que e exactamente o que aconteceu com a
   * guarda irma quando se cobriu `scripts/**` por atacado.
   */
  it('a regra NAO e larga demais: arquivo fora da pasta continua como texto', () => {
    expect(atributoText('frontend/src/pages/Comissoes.jsx')).not.toBe('unset')
    expect(atributoText('public/index.html')).not.toBe('unset')
  })
})
