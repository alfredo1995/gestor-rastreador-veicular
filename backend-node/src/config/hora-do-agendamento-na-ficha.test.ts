/**
 * A HORA COMBINADA TEM DE APARECER NA FICHA DO LEAD.
 *
 * ─── O prejuizo real ──────────────────────────────────────────────────
 *
 * `client_leads.proxima_acao` e o horario em que a vendedora combinou de
 * passar no cliente. Ate 09/10/2026 o cartao e a ficha do funil mostravam so a
 * DATA (`dataDoInstanteBr`); a hora existia apenas dentro do formulario de
 * Editar.
 *
 * O defeito de fuso de 08/10 empurrava essa hora +3h a cada Salvar, e 94 leads
 * da empresa 65 derivaram sem ninguem notar — quem abria a ficha via
 * "16/10/2026", que continuava certo, e seguia em frente. Campo que ninguem ve
 * e campo que ninguem confere, e erro de HORA so se manifesta quando a visita
 * nao acontece.
 *
 * ─── Por que o esperado nao e uma string escrita aqui ─────────────────
 *
 * `toLocaleTimeString` usa o fuso de quem roda, e o CI nao roda no fuso do
 * navegador do usuario. Comparar com "15:00" escrito a mao deixaria a guarda
 * vermelha por calendario em vez de por defeito ([[teste-vermelho-por-calendario]]).
 * Entao cada caso declara a PROPRIEDADE — a hora aparece, e e a hora local
 * daquele instante — e o esperado sai do proprio runtime.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = join(__dirname, '..', '..', '..')
const FICHA = join(RAIZ, 'frontend', 'src', 'components', 'FichaDoLead.jsx')

/** A hora local daquele instante, do jeito que o navegador a escreveria. */
const horaLocal = (d: Date) =>
  d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

const dataLocal = (d: Date) => d.toLocaleDateString('pt-BR')

/** Um instante cuja hora local NAO e meia-noite, seja qual for o fuso do CI. */
function instanteComHora(): Date {
  const d = new Date('2026-10-16T12:00:00.000Z')
  // 12:00 UTC nao e meia-noite em nenhum fuso real (eles vao de -12 a +14, e
  // os extremos dariam 00:00 so em +12 exato — entao desloca 37 min, que
  // nenhum fuso do mundo zera).
  d.setUTCMinutes(d.getUTCMinutes() + 37)
  return d
}

/** Um instante cuja hora local E 00:00, construido a partir do fuso do runtime. */
function instanteMeiaNoite(): Date {
  const d = new Date('2026-10-16T12:00:00.000Z')
  d.setHours(0, 0, 0, 0) // meia-noite LOCAL
  return d
}

describe('a hora do agendamento na ficha do lead', () => {
  it('mostra data E hora quando ha hora combinada', async () => {
    const { instanteBr } = await import('../../../frontend/src/utils/formatting.js')
    const d = instanteComHora()

    expect(horaLocal(d)).not.toBe('00:00') // o caso e valido
    expect(instanteBr(d.toISOString())).toBe(`${dataLocal(d)} ${horaLocal(d)}`)
  })

  it('omite a hora quando ela e 00:00, que significa "sem hora combinada"', async () => {
    const { instanteBr } = await import('../../../frontend/src/utils/formatting.js')
    const d = instanteMeiaNoite()

    expect(horaLocal(d)).toBe('00:00') // o caso e valido
    expect(instanteBr(d.toISOString())).toBe(dataLocal(d))
  })

  it('devolve o vazio pedido para nulo, vazio e data invalida', async () => {
    const { instanteBr } = await import('../../../frontend/src/utils/formatting.js')

    expect(instanteBr(null, '')).toBe('')
    expect(instanteBr('', '—')).toBe('—')
    expect(instanteBr('nao e data', '—')).toBe('—')
    // Sem o segundo argumento, o padrao da casa.
    expect(instanteBr(null)).toBe('—')
  })

  it('a ficha usa o formatador COM hora na Proxima acao', () => {
    const ficha = readFileSync(FICHA, 'utf8')

    // A linha inteira, e nao so "instanteBr" solto no arquivo: trocar o
    // formatador de QUALQUER outro campo deixaria a guarda verde com a Proxima
    // acao de volta ao `dataDoInstanteBr`.
    const linha = ficha
      .split('\n')
      .find((l) => l.includes('rotulo="Próxima ação"'))

    expect(linha, 'nao achei a linha da Proxima acao na ficha').toBeDefined()
    expect(linha).toContain('instanteBr(lead.proxima_acao')
    expect(linha).not.toContain('dataDoInstanteBr(lead.proxima_acao')
  })
})
