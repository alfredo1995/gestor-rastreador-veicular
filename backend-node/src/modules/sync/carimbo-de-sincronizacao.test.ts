/**
 * O CARIMBO `ultima_sync` SO PODE SER POSTO POR QUEM SINCRONIZOU.
 *
 * ─── O defeito, medido em producao em 30/08/2026 ──────────────────────
 *
 * `tenants.ultima_sync` e o dado que a verificacao CRITICA
 * `sincronizacao_atrasada` do vigia mede, e e tambem o que a tela de
 * Sincronizacao mostra. Ele era gravado de forma INCONDICIONAL em DOIS
 * lugares — o job diario e o botao da tela.
 *
 * Com a plataforma recusando a credencial (HTTP 401), nada era trazido e o
 * carimbo avancava assim mesmo. O resultado: a APOLLOSAT passou 42 horas com
 * o mapa congelado enquanto o alarme critico dizia OK — ele media um carimbo
 * posto por quem nao tinha sincronizado nada. **Verificacao alimentada pelo
 * processo vigiado e cega por construcao.**
 *
 * ─── Por que uma guarda de TEXTO, e nao so os testes de comportamento ──
 *
 * Os testes de `sincronizarCadastros` provam que a FALHA e registrada. Nao
 * provam que ninguem, em nenhum arquivo, volte a carimbar sem olhar — e foi
 * exatamente assim que o segundo lugar (a rota da tela) passou despercebido
 * enquanto o primeiro era corrigido.
 *
 * Ela afirma sobre a COLHEITA antes do resultado: conta quantos arquivos
 * carimbam e exige que os dois conhecidos estejam entre eles. Guarda que
 * varre zero arquivo tem o mesmo verde de guarda satisfeita — este projeto ja
 * pagou por isso quatro vezes.
 */

import { describe, it, expect } from 'vitest'
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { codigoDe } from '../../test-support/sem-comentarios.js'

const RAIZ = join(process.cwd(), 'src')

/** Os dois lugares que carimbam hoje. Se um sumir, a guarda avisa. */
const CONHECIDOS = [
  'workers/sync-cadastros.ts',   // o job diario
  'modules/sync/sync.routes.ts', // o botao da tela de Sincronizacao
]

/**
 * O portao: `etapas_ok` e o unico numero que diz que alguma etapa chegou ao
 * fim. Quem carimba tem de consulta-lo — direta ou indiretamente, por uma
 * variavel derivada dele no mesmo arquivo.
 */
const PORTAO = 'etapas_ok'

function arquivosTs(dir: string, achados: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) arquivosTs(caminho, achados)
    else if (nome.endsWith('.ts') && !nome.endsWith('.test.ts')) achados.push(caminho)
  }
  return achados
}

/** Arquivos que ESCREVEM `ultima_sync` (o `data:` de um update), sem comentarios. */
function quemCarimba(): string[] {
  const fora: string[] = []
  for (const caminho of arquivosTs(RAIZ)) {
    const rel = relative(RAIZ, caminho).split(sep).join('/')
    const codigo = codigoDe(join('src', rel))
    if (/ultima_sync:\s*new Date\(\)/.test(codigo)) fora.push(rel)
  }
  return fora
}

describe('o carimbo de sincronizacao', () => {
  it('a varredura enxerga — os dois lugares conhecidos estao entre os achados', () => {
    const carimbam = quemCarimba()

    // Sem isto, um regex quebrado devolveria lista vazia e a guarda passaria
    // verde sem ter olhado nada — o sintoma de guarda cega e identico ao de
    // guarda satisfeita.
    expect(carimbam.length).toBeGreaterThan(0)
    for (const esperado of CONHECIDOS) expect(carimbam).toContain(esperado)
  })

  it('todo lugar que carimba consulta `etapas_ok` antes', () => {
    const semPortao = quemCarimba().filter((rel) => !codigoDe(join('src', rel)).includes(PORTAO))

    expect(semPortao, `carimbam \`ultima_sync\` sem olhar \`${PORTAO}\`: ${semPortao.join(', ')}`)
      .toEqual([])
  })

  it('nos dois lugares conhecidos, o carimbo esta DENTRO de um `if`', () => {
    // O teste acima e a rede larga: pega um arquivo NOVO que carimbe sem
    // nunca olhar `etapas_ok`. Ele nao distingue "menciona" de "usa como
    // portao" — quem apagasse so o `if`, deixando a variavel, passaria por
    // ele. Aqui a condicao e cobrada literalmente, nos dois sitios que
    // existem hoje.
    expect(codigoDe('src/workers/sync-cadastros.ts')).toMatch(/if\s*\(\s*cadastros\.etapas_ok\s*>\s*0\s*\)/)
    expect(codigoDe('src/modules/sync/sync.routes.ts')).toMatch(/if\s*\(\s*algoVeio\s*\)/)
  })

  it('a rota da tela nao diz "concluida" quando nada veio', () => {
    const codigo = codigoDe('src/modules/sync/sync.routes.ts')

    // A rota respondia "Sincronizacao concluida." com `synced_at` de agora
    // mesmo com tudo falhando. Quem clicou viu sucesso — e o clique engana uma
    // PESSOA que estava justamente investigando, o que e pior que enganar o
    // vigia.
    expect(codigo).toMatch(/algoVeio\s*\?/)
    expect(codigo).toMatch(/synced_at:\s*algoVeio\s*\?/)
  })
})
