import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentariosDeShell } from '../test-support/sem-comentarios.js'

/**
 * ALARME QUE NUNCA ZERA LEVA OS OUTROS JUNTO PARA O LIXO.
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 *
 * 04/09/2026. A verificacao de posicoes de `scripts/vigia.sh` media a tabela
 * INTEIRA e traduzia "tabela vazia" para 99999 minutos:
 *
 *   SELECT COALESCE(EXTRACT(... MAX(updated_at)) / 60, 99999) FROM last_positions
 *
 * Com a base de producao zerada e ZERO empresas em modo `api`, ela passou a
 * acusar "posicoes paradas ha 99999 min" de cinco em cinco minutos — sobre um
 * sistema em que nenhuma posicao poderia existir. Foram ~2.000 mensagens
 * identicas no Telegram em seis dias.
 *
 * O prejuizo nao e o incomodo. E que quem recebe a mesma linha de cinco em
 * cinco minutos para de ler TODAS as outras cinco verificacoes — inclusive a
 * que aparecer no meio da enxurrada dizendo que o banco caiu. O alarme falso
 * nao adiciona ruido: ele DESLIGA o alarme verdadeiro.
 *
 * ─── Sao duas coisas, e as duas precisam continuar de pe ──────────────
 *
 *  1. O CRITERIO. So e defeito a empresa que DEVERIA estar recebendo posicao:
 *     modo `api`, ativa, com veiculo ativo. Em modo manual nao ha plataforma
 *     alimentando nada, e empresa suspensa sai da sincronizacao de proposito.
 *     E o mesmo criterio que `workers/vigia.ts` ja usava — o vigia de dentro
 *     estava certo, o de fora e que nunca perguntou.
 *
 *  2. A REPETICAO. Suprimir sozinho seria trocar barulho por silencio, que e
 *     pior: "nao chegou mensagem" passaria a significar tanto "esta tudo bem"
 *     quanto "esta quebrado ha uma semana". Por isso a supressao SO vale
 *     acompanhada do lembrete periodico e do aviso de volta ao normal — e os
 *     tres sao cobrados aqui juntos.
 *
 * ─── Por que ler o arquivo como texto ─────────────────────────────────
 * `scripts/vigia.sh` roda no cron do host, fora do Node, e nao tem como ser
 * importado. Ate hoje NENHUM teste o tocava: um script que so falha em
 * producao, a cada cinco minutos, sem cobertura nenhuma.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_REPO = path.resolve(AQUI, '../../..')
const VIGIA = path.join(RAIZ_REPO, 'scripts', 'vigia.sh')


const BRUTO = fs.readFileSync(VIGIA, 'utf8')
const CODIGO = semComentariosDeShell(BRUTO)

/** O trecho da verificacao 4, sem os comentarios. */
function blocoDasPosicoes(codigo: string): string {
  const ini = codigo.indexOf('CONTAGEM=')
  const fim = codigo.indexOf('USO=', ini)
  return ini >= 0 && fim > ini ? codigo.slice(ini, fim) : ''
}

describe('vigia do host: a verificacao de posicoes', () => {
  /**
   * A COLHEITA ANTES DO RESULTADO. Uma guarda que nao achou o bloco tem o
   * mesmo verde de uma guarda satisfeita — foi assim que quatro guardas deste
   * projeto nasceram cegas. Se alguem renomear a variavel, reprova aqui, e nao
   * la embaixo com uma mensagem que nao explica nada.
   */
  it('o arquivo existe e o bloco foi encontrado', () => {
    expect(fs.existsSync(VIGIA)).toBe(true)
    expect(CODIGO).toContain('anotar()')
    expect(blocoDasPosicoes(CODIGO).length).toBeGreaterThan(500)
  })

  it('so acusa empresa que DEVERIA estar recebendo posicao', () => {
    const bloco = blocoDasPosicoes(CODIGO)
    // Os dois dialetos: postgres e o banco de hoje, mariadb e o plano de volta.
    // Corrigir so um deixaria o alarme falso vivo do outro lado do DB_PROVIDER.
    expect(bloco.match(/modo_operacao = 'api'/g) ?? []).toHaveLength(2)
    expect(bloco.match(/t\.status = 'ativo'/g) ?? []).toHaveLength(2)
    expect(bloco.match(/v\.status = 'ativo'/g) ?? []).toHaveLength(2)
  })

  it('nao volta a medir a tabela inteira com 99999', () => {
    // O `not.toMatch` sozinho passaria sobre um bloco VAZIO, que e o que sai
    // quando o trecho nao e encontrado — o unico teste desta lista que poderia
    // dar verde por nao ter olhado. A afirmacao de que ha o que olhar vem
    // antes, no proprio teste, e nao so no vizinho.
    const bloco = blocoDasPosicoes(CODIGO)
    expect(bloco).toContain('last_positions')
    expect(bloco).not.toMatch(/99999/)
  })

  it('separa "parou de chegar" de "nunca chegou"', () => {
    const bloco = blocoDasPosicoes(CODIGO)
    // Somar as duas contagens esconderia a grave — empresa que deveria
    // reportar e nao tem NENHUMA linha gravada — dentro de um numero com cara
    // de rotina.
    expect(bloco).toContain('$PARADAS')
    expect(bloco).toContain('$MUDAS')
    expect(bloco.match(/anotar "/g) ?? []).toHaveLength(3)
  })

  it('resposta que nao veio nao e lida como zero problemas', () => {
    // Consulta que falhou devolve string vazia, e vazio nao pode virar
    // silencio: e assim que um banco inacessivel passaria por "tudo bem".
    expect(blocoDasPosicoes(CODIGO)).toContain('nao foi possivel consultar')
  })

  /**
   * A PROVA DE QUE ELA ENXERGA. Sem isto, "0 problemas" e indistinguivel de
   * "nao sei olhar" — e as afirmacoes acima passariam igual sobre um arquivo
   * em que nada foi corrigido.
   */
  it('reprova o bloco antigo, restaurado aqui', () => {
    const antigo = [
      'CONTAGEM="$(docker compose exec -T postgres psql -tAc \\',
      '  "SELECT COALESCE(EXTRACT(EPOCH FROM (NOW() - MAX(updated_at)))::int / 60, 99999)',
      '     FROM last_positions" </dev/null 2>/dev/null || echo "")"',
      'if [ -z "$IDADE" ]; then',
      '  anotar "nao foi possivel consultar a idade das posicoes"',
      'elif [ "$IDADE" -gt "$POSICOES_MAX_MIN" ] 2>/dev/null; then',
      '  anotar "posicoes paradas ha ${IDADE} min (limite ${POSICOES_MAX_MIN})"',
      'fi',
      'USO=',
    ].join('\n')
    const bloco = blocoDasPosicoes(antigo)

    expect(bloco).toMatch(/99999/)
    expect(bloco).not.toContain('modo_operacao')
    expect(bloco.match(/anotar "/g) ?? []).toHaveLength(2)
  })
})

describe('vigia do host: quando o aviso se repete', () => {
  it('o webhook sai por um lugar so', () => {
    // Duas copias do envio divergem no primeiro ajuste, e a que ficar de fora
    // da supressao devolve a enxurrada por outro caminho.
    expect(CODIGO).toContain('avisar() {')
    expect(CODIGO.match(/curl .*-X POST "\$ALERTA_WEBHOOK"/g) ?? []).toHaveLength(1)
  })

  it('so manda quando o conjunto de problemas muda', () => {
    expect(CODIGO).toContain('ASSINATURA=')
    expect(CODIGO).toContain('"$ANTERIOR" != "$ASSINATURA"')
  })

  /**
   * As duas afirmacoes abaixo sao o preco da de cima, e nao enfeite: sem elas
   * a economia de mensagem vira cegueira, que e um defeito PIOR que a
   * enxurrada — a enxurrada pelo menos e visivel.
   */
  it('insiste enquanto o problema durar', () => {
    expect(CODIGO).toContain('ALERTA_REPETIR_H')
    expect(CODIGO).toContain('lembrete a cada')
  })

  it('avisa quando volta ao normal', () => {
    // O fim do problema era silencioso, e silencio ja era o estado normal:
    // quem recebeu o alerta nunca ficava sabendo, pelo mesmo canal, que podia
    // parar de se preocupar.
    expect(CODIGO).toContain('VOLTOU AO NORMAL')
  })

  it('o journal e o log continuam recebendo TODA rodada', () => {
    // A supressao vale so para o destino externo. A evidencia local completa e
    // o que permite reconstruir depois o que aconteceu e quando.
    expect(CODIGO).toMatch(/logger -t rastor-vigia -p user\.err "\$TEXTO"/)
    expect(CODIGO).toMatch(/echo "\[\$\(date \+'%F %T'\)\] \$TEXTO"/)
  })
})
