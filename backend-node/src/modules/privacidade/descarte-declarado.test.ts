import { describe, it, expect } from 'vitest'
import { CATALOGO } from './dados-pessoais.catalogo.js'
import { codigoDe } from '../../test-support/sem-comentarios.js'

/**
 * O CATALOGO DA LGPD E O WORKER QUE APAGA TEM DE CONCORDAR.
 *
 * ─── O defeito que isto impede ───────────────────────────────────────
 *
 * A tela de Privacidade mostrava "Retencao (dias)" nas 22 tabelas do
 * levantamento, e isso se lia como 22 interruptores desligados. Sao SEIS:
 * `retencao-de-dados` apaga `position_history`, as tres de mensagem,
 * `client_leads` e `nps_responses`, e mais nada.
 *
 * Nas outras 16 o numero podia ser preenchido e **nenhuma linha de codigo
 * agiria**. Prazo declarado que ninguem cumpre e pior que prazo nenhum: quem
 * le a politica de privacidade acredita que o dado sai, e ele fica.
 *
 * E o mesmo defeito que o proprio worker ja tinha corrigido uma vez — em
 * 28/08/2026 o catalogo dizia "180 dias, igual a fila" para
 * `whatsapp_history` e o codigo nao apagava nada ali. Naquela vez foi
 * descoberto por leitura; esta guarda existe para nao depender disso.
 *
 * ─── Por que ler o CODIGO do worker, e nao uma lista ─────────────────
 *
 * Uma lista escrita a mao aqui seria uma terceira verdade, e envelheceria
 * junto com as outras duas. O que se afirma e sobre o arquivo que roda: cada
 * `apagado.<tabela>` dele e uma tabela que o sistema realmente esvazia.
 *
 * Os comentarios saem antes da busca — eles citam nomes de tabela em texto
 * corrido, e sem isso a guarda "encontraria" tabela que o codigo nao toca.
 * Este projeto ja foi mordido por regex cego quatro vezes; por isso a
 * afirmacao sobre a COLHEITA vem primeiro.
 */

const WORKER = 'src/workers/retencao-de-dados.ts'

/** As tabelas que o worker REALMENTE apaga, lidas do arquivo que roda. */
function tabelasQueOWorkerApaga(): Set<string> {
  const codigo = codigoDe(WORKER)
  const achadas = new Set<string>()
  for (const m of codigo.matchAll(/apagado\.([a-z_]+)\s*=/g)) achadas.add(m[1]!)
  return achadas
}

/** Os prazos que o worker consulta no cadastro da empresa. */
function parametrosDoWorker(): Set<string> {
  const codigo = codigoDe(WORKER)
  const achados = new Set<string>()
  for (const m of codigo.matchAll(/'(retencao_[a-z_]+)'/g)) achados.add(m[1]!)
  return achados
}

describe('a colheita — antes de afirmar qualquer coisa sobre ela', () => {
  it('o worker foi lido e tem tabelas de verdade', () => {
    // Sem isto, um regex quebrado devolveria conjunto vazio e TODAS as
    // afirmacoes abaixo passariam por vacuidade.
    const t = tabelasQueOWorkerApaga()
    expect(t.size, 'nenhuma tabela extraida do worker — o extrator quebrou').toBeGreaterThanOrEqual(5)
    expect(t, 'a de historico de rota e a mais conhecida delas').toContain('position_history')
  })

  it('os parametros de prazo foram extraidos', () => {
    const p = parametrosDoWorker()
    expect(p.size).toBeGreaterThanOrEqual(4)
    expect(p).toContain('retencao_mensagens_dias')
  })

  it('o catalogo tem as 22 tabelas, e todas declararam descarte', () => {
    expect(CATALOGO.length).toBeGreaterThanOrEqual(20)
    for (const t of CATALOGO) {
      expect(t, `${t.tabela} precisa declarar descarte, nem que seja null`).toHaveProperty('descarte')
    }
  })
})

describe('catalogo e worker concordam', () => {
  it('toda tabela que declara um prazo E apagada pelo worker', () => {
    // O sentido que impede a promessa vazia: declarar um parametro para uma
    // tabela que ninguem apaga poe na tela um prazo que nunca sera cumprido.
    const apaga = tabelasQueOWorkerApaga()
    const declaram = CATALOGO.filter((t) => t.descarte !== null)
    expect(declaram.length, 'nenhuma tabela declarou prazo — a guarda mediria nada').toBeGreaterThan(0)
    for (const t of declaram) {
      expect(apaga, `o catalogo promete apagar ${t.tabela} e o worker nao apaga`).toContain(t.tabela)
    }
  })

  it('toda tabela que o worker apaga esta declarada no catalogo', () => {
    // O sentido inverso: apagar dado pessoal sem que o levantamento diga que
    // aquilo e apagado deixa a politica de privacidade descrevendo outro
    // sistema — e e o titular que le aquilo.
    const declaradas = new Map(CATALOGO.map((t) => [t.tabela, t.descarte]))
    for (const tabela of tabelasQueOWorkerApaga()) {
      expect(declaradas.has(tabela), `o worker apaga ${tabela} e o catalogo nao a classifica`).toBe(true)
      expect(declaradas.get(tabela), `${tabela} e apagada e precisa dizer por qual prazo`).not.toBeNull()
    }
  })

  it('o parametro declarado existe mesmo no worker', () => {
    // Nome inventado aqui daria um campo que o operador preenche no cadastro e
    // que nada le — o defeito dos 26 parametros orfaos de 24/08.
    const doWorker = parametrosDoWorker()
    for (const t of CATALOGO) {
      if (t.descarte === null) continue
      expect(doWorker, `${t.tabela} aponta para ${t.descarte}, que o worker nao consulta`)
        .toContain(t.descarte)
    }
  })

  it('tabela SEM temporizador continua explicando o prazo por extenso', () => {
    // `descarte: null` nao e "nao pensamos nisso": e "o criterio nao e tempo".
    // A sugestao tem de dizer qual e — senao o campo vira desculpa.
    for (const t of CATALOGO.filter((x) => x.descarte === null)) {
      expect(t.sugestao.length, `${t.tabela} sem descarte precisa explicar o criterio`)
        .toBeGreaterThan(20)
    }
  })
})
