import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * TODO ARQUIVO QUE O LINUX EXECUTA TEM DE CHEGAR EM LF.
 *
 * ─── O defeito, pela TERCEIRA vez ─────────────────────────────────────
 *
 * Este repositorio e desenvolvido no Windows com `core.autocrlf=true`. O blob
 * fica em LF, e quem converte e a saida — inclusive `git archive`, que e o
 * deploy. O `.gitattributes` corrige isso arquivo a arquivo, e por tres vezes
 * um arquivo novo escapou da lista, sempre pelo mesmo motivo: **ele nao tem
 * extensao**, entao `*.sh` e `*.conf` nao o alcancam.
 *
 *   21/08/2026  scripts/cron.d-rastor              cron aceitou o `\r` e rodou
 *   21/08/2026  prisma/sql/.manifesto              `grep -qxF` parou de casar,
 *                                                  e o deploy APAGOU sete
 *                                                  deltas validos do servidor
 *   08/09/2026  scripts/logrotate.d-rastor         logrotate RECUSOU o arquivo
 *
 * O terceiro e o mais instrutivo: o arquivo scp-ado a mao (LF) funcionou, e o
 * que veio pelo `git archive` quebrou. **O defeito so existe do lado da VPS, e
 * so aparece depois do deploy** — no caso do logrotate, so no dia em que ele
 * fosse rodar, dias depois, com o log crescendo em silencio enquanto isso.
 *
 * ─── Por que a guarda varre a PASTA, e nao os arquivos conhecidos ─────
 *
 * Porque acrescentar mais um alvo a lista e o que ja foi feito duas vezes, e
 * nao impediu a terceira. O que muda o jogo e a pergunta ser feita sobre tudo
 * que mora nas pastas do host: arquivo novo ali nasce coberto, ou reprova.
 *
 * ─── Por que pergunta ao GIT, e nao le o `.gitattributes` ────────────
 *
 * `git check-attr` responde o que o git VAI FAZER, resolvendo ordem de
 * regras, negacoes e precedencia. Ler o arquivo e reimplementar essa
 * resolucao seria uma segunda verdade — e a que erraria e a nossa.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')

/**
 * As pastas cujo conteudo e consumido pelo Linux da VPS.
 *
 * `scripts/` roda no cron do host; `deploy/vps/` e o que instala o servidor.
 * O que esta em `backend-node/src` roda DENTRO do container, pelo Node, que
 * nao se importa com `\r` — e por isso nao entra aqui.
 */
const PASTAS_DO_HOST = ['scripts', 'deploy/vps']

/**
 * Documentacao fica de fora, e nao por descuido.
 *
 * O `RUNBOOK.md` mora em `deploy/vps/` e nao e EXECUTADO por nada: ele e lido
 * por uma pessoa, e um `CR` invisivel num Markdown nao quebra coisa alguma. A
 * guarda existe para o que um programa do Linux INTERPRETA — shell, cron,
 * logrotate, nginx, SQL —, e alargar o alcance para o que nao corre risco
 * so ensinaria a proxima pessoa a acrescentar excecao para calar o teste.
 */
const NAO_E_EXECUTADO = /\.(md|png|jpg|svg|gif|ico|pdf)$/i

/** O que o git tem versionado numa pasta. */
function versionadosEm(pasta: string): string[] {
  return execFileSync('git', ['ls-files', '--', pasta], { cwd: RAIZ, encoding: 'utf8' })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

/** O `eol` que o git aplicara a cada caminho, na saida. */
function eolDe(caminhos: string[]): Map<string, string> {
  const saida = new Map<string, string>()
  if (caminhos.length === 0) return saida

  const bruto = execFileSync('git', ['check-attr', 'eol', '--', ...caminhos], {
    cwd: RAIZ,
    encoding: 'utf8',
  })

  for (const linha of bruto.split('\n')) {
    // Formato: `<caminho>: eol: <valor>`. O caminho pode conter `:`, entao a
    // divisao vem do FIM.
    const m = linha.match(/^(.*): eol: (\S+)$/)
    if (m) saida.set(m[1], m[2])
  }
  return saida
}

describe('fim de linha dos arquivos que o host executa', () => {
  const arquivos = PASTAS_DO_HOST.flatMap(versionadosEm).filter((f) => !NAO_E_EXECUTADO.test(f))

  it('a guarda achou os arquivos que devia achar', () => {
    // A COLHEITA ANTES DO RESULTADO. Se `git ls-files` devolvesse vazio — git
    // ausente, pasta renomeada — o teste abaixo passaria por vacuidade, que e
    // a cegueira que este projeto ja pagou quatro vezes.
    expect(arquivos.length, 'nao encontrei arquivo nenhum nas pastas do host').toBeGreaterThan(5)

    // E os tres que ja quebraram estao entre eles.
    expect(arquivos).toContain('scripts/cron.d-rastor')
    expect(arquivos).toContain('scripts/logrotate.d-rastor')
    expect(arquivos).toContain('scripts/vigia.sh')
  })

  it('todos chegam em LF — nenhum depende do autocrlf da maquina', () => {
    const mapa = eolDe(arquivos)

    const semRegra = arquivos.filter((f) => mapa.get(f) !== 'lf')

    expect(
      semRegra,
      'Estes arquivos rodam no Linux da VPS e NAO tem `eol=lf` no .gitattributes. ' +
        'Como o repositorio e desenvolvido no Windows com core.autocrlf=true, o ' +
        '`git archive` do deploy vai entrega-los com CRLF — e o defeito so aparece ' +
        'DEPOIS de publicado. Ja aconteceu tres vezes: cron.d-rastor (21/08), ' +
        '.manifesto (21/08, apagou sete deltas do servidor) e logrotate.d-rastor ' +
        '(08/09, o logrotate recusou a configuracao inteira). Acrescente uma regra ' +
        'em .gitattributes.',
    ).toEqual([])
  })

  it('enxerga um arquivo que escape da regra', () => {
    // A prova de que o teste acima nao passa por nao saber olhar. Um caminho
    // inventado, sem extensao, na pasta do host: e exatamente a forma dos tres
    // que ja escaparam.
    const inventado = 'scripts/systemd.d-inexistente'
    const mapa = eolDe([inventado])

    expect(
      mapa.get(inventado),
      'Se este caminho ja casasse com alguma regra, o teste principal poderia ' +
        'estar aprovando por generosidade das regras, e nao por elas cobrirem o ' +
        'que existe.',
    ).not.toBe('lf')
  })
})
