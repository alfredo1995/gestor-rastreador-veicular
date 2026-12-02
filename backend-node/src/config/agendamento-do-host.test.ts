import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentariosDeShell } from '../test-support/sem-comentarios.js'

/**
 * O QUE O HOST AGENDA, E O QUE ELE APAGA.
 *
 * Duas configuracoes que vivem FORA do container e que um
 * `git archive | tar -x` nao instala sozinho: `cron.d-rastor` e
 * `logrotate.d-rastor`. As duas so falham em producao, e as duas falham
 * caladas — motivo suficiente para terem guarda.
 *
 * ─── DEFEITO 1: `CRON_TZ` nunca funcionou ─────────────────────────────
 *
 * O arquivo declarava `CRON_TZ=America/Sao_Paulo` e o comentario dele
 * afirmava, com todas as letras, que os horarios eram de Brasilia. **O cron
 * do Debian/Ubuntu nao conhece essa variavel.** O pacote e o `cron` 3.0pl1
 * (Vixie) e `man 5 crontab` nao a menciona uma vez sequer; ela e lida como
 * variavel de ambiente qualquer, exportada para o processo filho, e o
 * agendador segue usando o fuso do sistema — que na VPS e Europe/Berlin.
 *
 * Nao da erro, nao vai para log nenhum. **Uma linha que nao faz nada e nao
 * reclama e a pior forma de configuracao errada, porque parece resolvida** —
 * e esta parecia tao resolvida que o comentario ao lado dela contava, como
 * cicatriz ja curada, exatamente o defeito que ela nao corrigia.
 *
 * Medido em 08/09/2026, e o metodo importa mais que o achado:
 *
 *   /etc/cron.d/rastor diz      15 3 * * *
 *   rastor-backup.log           [2026-09-07 22:15:01]
 *   journalctl -u cron          Sep 08 03:15:01 CRON[486711] (root) CMD
 *
 * As duas ultimas sao o MESMO instante: o journal mostra Berlim, o script
 * escreve Sao Paulo (ele carrega o `.env`, que tem `TZ`). O log parecia
 * coerente consigo mesmo e por isso escondia a diferenca de cinco horas.
 *
 * A guarda existe porque a linha volta facil: ela e curta, tem nome
 * plausivel, e quem a reescrever vai estar tentando consertar um horario.
 *
 * ─── DEFEITO 2: log do host sem teto ──────────────────────────────────
 *
 * O log dos containers tem `max-size: 20m` no compose. Os do host nao tinham
 * regra nenhuma em `/etc/logrotate.d`, e `/var/lib/logrotate/status` nao
 * continha uma linha nossa — nenhum dos dois arquivos jamais foi rotacionado.
 * O vigia escreve a cada 5 minutos, para sempre.
 *
 * ─── A colheita vem antes do resultado ────────────────────────────────
 *
 * Cada bloco confere primeiro que LEU o que devia ler. Guarda que varre zero
 * arquivo tem exatamente o mesmo verde de guarda satisfeita, e isso ja
 * aconteceu quatro vezes neste projeto.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')
const CRON = path.join(RAIZ, 'scripts', 'cron.d-rastor')
const LOGROTATE = path.join(RAIZ, 'scripts', 'logrotate.d-rastor')

/** Os logs que o HOST escreve — os dois que o cron redireciona com `>>`. */
const LOGS_DO_HOST = ['/var/log/rastor-vigia.log', '/var/log/rastor-backup.log']

/**
 * As linhas de agendamento, sem comentario e sem linha em branco.
 *
 * Comentario e removido por LINHA INTEIRA (`semComentarios`), e nao "do `#`
 * ate o fim": os proprios comentarios deste arquivo CITAM `CRON_TZ` para
 * preservar o motivo, e guarda que acusa a propria documentacao acaba
 * desligada por barulho.
 */
function linhasDeCron(): string[] {
  return semComentariosDeShell(fs.readFileSync(CRON, 'utf8'))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
}

describe('agendamento do host — cron.d-rastor', () => {
  it('o arquivo existe e tem agendamento para ler', () => {
    expect(fs.existsSync(CRON)).toBe(true)

    const linhas = linhasDeCron()
    // A colheita, antes do resultado: se `semComentarios` um dia comer o
    // arquivo inteiro, todo teste abaixo passaria por vacuidade.
    expect(linhas.length).toBeGreaterThanOrEqual(4)

    const agendamentos = linhas.filter((l) => /^[*\d]/.test(l))
    expect(agendamentos.length).toBe(3)
  })

  it('NAO declara CRON_TZ — o cron do Ubuntu a ignora em silencio', () => {
    const linhas = linhasDeCron()
    const tz = linhas.filter((l) => l.startsWith('CRON_TZ'))

    expect(
      tz,
      'O cron 3.0pl1 (Debian/Ubuntu) nao conhece CRON_TZ: `man 5 crontab` nao a ' +
        'menciona. Ela nao da erro e nao vai para log — o agendamento segue no fuso ' +
        'do host (Europe/Berlin) enquanto o arquivo afirma outro. Se um agendamento ' +
        'daqui passar a precisar de hora de Brasilia, a saida e um systemd.timer com ' +
        'Timezone=America/Sao_Paulo, e nao outra variavel no cron.',
    ).toEqual([])
  })

  it('cada agendamento redireciona para um log que o logrotate conhece', () => {
    const agendamentos = linhasDeCron().filter((l) => /^[*\d]/.test(l))
    expect(agendamentos.length).toBeGreaterThan(0)

    const destinos = new Set<string>()
    for (const linha of agendamentos) {
      const alvo = linha.match(/>>\s*(\S+)/)
      expect(alvo, `agendamento sem log: ${linha}`).not.toBeNull()
      destinos.add(alvo![1])
    }

    // O que o cron escreve e o que o logrotate apaga tem de ser a MESMA lista.
    // Job novo mandando para um log terceiro nasce sem teto, que e o defeito 2
    // outra vez, so que num arquivo que ninguem sabe que existe.
    expect([...destinos].sort()).toEqual([...LOGS_DO_HOST].sort())
  })
})

describe('rotacao dos logs do host — logrotate.d-rastor', () => {
  const conteudo = () => fs.readFileSync(LOGROTATE, 'utf8')

  it('existe e cobre os dois logs que o cron escreve', () => {
    expect(fs.existsSync(LOGROTATE)).toBe(true)

    const corpo = semComentariosDeShell(conteudo())
    expect(corpo.trim().length).toBeGreaterThan(0)

    for (const log of LOGS_DO_HOST) {
      expect(corpo, `log sem rotacao: ${log}`).toContain(log)
    }
  })

  it('tem teto de tamanho e limite de historia', () => {
    const corpo = semComentariosDeShell(conteudo())

    // Sem `rotate`, o logrotate guarda um numero padrao de copias que varia com
    // a distribuicao — e o ponto do arquivo e o teto deixar de depender disso.
    expect(corpo).toMatch(/\brotate\s+\d+/)

    // `maxsize` e a valvula da semana ruim: a rodada sadia do vigia sao 52
    // bytes, mas quando uma verificacao quebra cada rodada escreve o relatorio
    // inteiro. Sem ela, `weekly` deixaria o log crescer sete dias sem freio
    // justamente na semana em que ninguem esta olhando para tamanho de log.
    expect(corpo).toMatch(/\bmaxsize\s+\d+/)
  })

  it('NAO usa copytruncate — aqui ele so perderia linha', () => {
    const corpo = semComentariosDeShell(conteudo())

    expect(
      corpo,
      '`copytruncate` existe para processo que segura o arquivo aberto o tempo ' +
        'todo, e cobra por isso uma janela entre copiar e zerar em que toda linha ' +
        'escrita se perde. Aqui cada rodada do cron abre o log pelo NOME (`>>`), ' +
        'entao renomear e recriar e seguro. O vizinho /etc/logrotate.d/tagmax usa ' +
        'copytruncate e nao serve de modelo: copia-lo seria pagar a janela de perda ' +
        'sem ter o problema que ela resolve.',
    ).not.toMatch(/\bcopytruncate\b/)
  })
})
