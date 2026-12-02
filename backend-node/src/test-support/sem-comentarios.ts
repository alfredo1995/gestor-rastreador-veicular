/**
 * Le um arquivo de codigo SEM os comentarios — para guardas que precisam
 * distinguir "o codigo faz" de "o comentario diz que faz".
 *
 * ─── Por que isto e um modulo, e nao tres linhas em cada guarda ───────
 *
 * Porque as tres linhas estavam ERRADAS, e de um jeito invisivel.
 *
 * A versao ingenua e esta:
 *
 *     texto.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n')
 *
 * Em arquivo com fim de linha LF ela funciona. Neste repositorio, que e CRLF,
 * ela NAO REMOVE NADA — e sem erro nenhum.
 *
 * O motivo: em JavaScript o `.` casa qualquer caractere MENOS os terminadores
 * de linha, e `\r` E um terminador. Na linha `// texto\r`, o `.*` para antes
 * do `\r` e o `$` (sem a flag `m`) so casa no fim da string, depois dele. Os
 * dois nunca se encontram, o `replace` nao troca nada, e a guarda passa a
 * procurar no arquivo INTEIRO, comentarios inclusive.
 *
 * O sintoma e o pior possivel: verde. Uma guarda escrita para provar que a
 * chamada existe em codigo, e nao em comentario, passava a aceitar o
 * comentario como prova — que e exatamente o defeito que ela existe para
 * pegar. Foi a terceira vez que uma verificacao deste projeto nasceu cega por
 * um detalhe de caractere invisivel; as anteriores foram o byte 0x08 no lugar
 * de `\b`.
 *
 * A correcao e normalizar o fim de linha ANTES de qualquer regex. Uma linha,
 * num lugar so, com teste proprio em `sem-comentarios.test.ts`.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Remove comentarios de bloco e de linha de um trecho de codigo. */
export function semComentarios(codigo: string): string {
  return codigo
    // Sem isto, tudo abaixo e decorativo em arquivo CRLF.
    .replace(/\r\n?/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    // A barra dupla PRECEDIDA DE DOIS-PONTOS nao e comentario, e sim o esquema
    // de uma URL. Sem essa ressalva, `fetch('https://viacep.com.br/...')` virava
    // `fetch('https:` — e QUALQUER guarda que procure um endereco no codigo
    // ficava cega, porque o endereco era apagado antes de ser procurado.
    //
    // Medido em 03/09/2026, ao escrever a guarda da busca de CEP: ela varreu o
    // painel inteiro e nao achou uma unica chamada ao ViaCEP que estava a tres
    // linhas de distancia. `portabilidade.test.ts` mantinha uma copia PROPRIA
    // desta funcao justamente porque a de ca comia o dominio que ela procura —
    // e a copia tinha o defeito simetrico: so removia a linha que COMECA com
    // barra dupla, deixando passar comentario no fim da linha.
    .replace(/(?<!:)\/\/[^\n]*/g, '')
}

/** Le um arquivo do projeto e devolve o codigo sem comentarios. */
export function codigoDe(relativo: string): string {
  return semComentarios(readFileSync(join(process.cwd(), relativo), 'utf8'))
}

/**
 * O mesmo, para arquivo de `#` — shell, cron, logrotate, nginx.
 *
 * ─── Tira SO a linha inteira, e nao "do `#` ate o fim da linha" ───────
 *
 * Duas razoes, e a segunda e a que importa:
 *
 *  - `${#PROBLEMAS[@]}` e `%{http_code}` tem `#` no meio de codigo VIVO, e a
 *    forma ingenua os mutilaria — em `vigia.sh` isso apagaria justamente a
 *    contagem que a guarda existe para conferir;
 *
 *  - os comentarios deste projeto CITAM o defeito que originaram a linha, e
 *    varias vezes citam o codigo ERRADO para preservar o motivo (o `99999` do
 *    vigia, o `CRON_TZ` do agendamento). Uma guarda que procurasse no texto
 *    cru acusaria a documentacao que existe para explicar a correcao — e
 *    guarda que acusa comentario acaba desligada por barulho, que e o mesmo
 *    que guarda apagada.
 *
 * ─── Por que mora aqui, e nao em cada guarda ──────────────────────────
 *
 * Porque este arquivo nasceu exatamente desse erro: havia tres copias da
 * remocao de `//` espalhadas, e duas estavam quebradas de jeitos diferentes
 * (ver o cabecalho). A versao de `#` ja estava indo pelo mesmo caminho —
 * escrita a mao dentro de `alarme-que-nunca-zera.test.ts`, e prestes a ser
 * copiada para a segunda guarda. Uma implementacao, um lugar, um teste.
 */
export function semComentariosDeShell(texto: string): string {
  return texto
    // Pelo mesmo motivo da funcao acima: sem normalizar CRLF, `trimStart()`
    // funciona mas qualquer regex de linha que venha a ser acrescentada aqui
    // nasceria cega.
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('#'))
    .join('\n')
}
