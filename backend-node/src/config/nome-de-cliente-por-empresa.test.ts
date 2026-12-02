/**
 * Quem resolve o NOME de um cliente tem de dizer de qual empresa ele e.
 *
 * ─── O defeito que originou esta guarda ───────────────────────────────
 *
 * Em 10/09/2026 a Frota Segura (empresa 5) emitiu a fatura 4 para o cliente 1,
 * que e da empresa 62, digitando o id a mao numa tela que pedia o numero cru.
 * A ROTA foi fechada no mesmo dia (`exigirClienteDoTenant`), e a LISTAGEM nao:
 * ela resolvia o nome por
 *
 *     LEFT JOIN clients c ON c.id = inv.client_id
 *
 * sem filtro de empresa. Resultado, visto de novo em 11/09: a tela de uma
 * empresa exibindo o nome e o CPF/CNPJ de um cliente de outra — e a emissao,
 * que sempre conferiu, respondendo "Cliente nao encontrado" para a mesma
 * linha. Quem olha as duas coisas conclui que o sistema esta quebrado.
 *
 * A chave estrangeira nao ajuda aqui: ela garante que o cliente EXISTE, nao
 * que ele e seu. Ver `memory/fk-nao-protege-multi-empresa.md`.
 *
 * ─── A condicao vai no ON, nunca no WHERE ─────────────────────────────
 *
 * Num `LEFT JOIN`, condicao sobre a tabela da direita colocada no `WHERE`
 * transforma o LEFT em INNER — e as faturas SEM cliente sumiriam da lista e
 * dos contadores. No `ON`, o cliente alheio nao casa e o nome sai vazio: "nao
 * sei" no lugar do dado de outra empresa.
 *
 * ─── O que esta guarda afirma, e o que ela NAO afirma ─────────────────
 *
 * Afirma que a lista de faturas — a que teve o defeito — junta cliente com
 * filtro de empresa, e que nenhuma juncao nova nasce sem ele.
 *
 * NAO afirma que o sistema inteiro ja esta fechado: em 11/09/2026 havia **29
 * juncoes abertas** em outros 17 modulos, listadas em `AINDA_ABERTO`. Elas so
 * vazam nome quando existe linha cruzada gravada (a rota de escrita ja foi
 * fechada em 10/09), mas a defesa em profundidade continua faltando ali.
 *
 * A lista e de contagem EXATA de proposito: fechar uma juncao faz esta guarda
 * reprovar ate alguem baixar o numero — que e como uma divida declarada some
 * em vez de virar comentario velho. E juncao NOVA em arquivo ja listado
 * tambem reprova, porque a contagem sobe.
 *
 * Como as outras guardas de texto daqui, ela afirma sobre a COLHEITA antes de
 * afirmar sobre o resultado: guarda que varre zero arquivo tem o mesmo verde
 * de guarda satisfeita, e ja nasceu cega cinco vezes neste projeto.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { semComentarios } from '../test-support/sem-comentarios.js'

const RAIZ = join(process.cwd(), 'src', 'modules')

/**
 * Quantas juncoes SEM filtro de empresa cada arquivo ainda tem.
 *
 * Levantado em 11/09/2026, ao fechar a lista de faturas. Cada uma resolve o
 * nome (ou o telefone) de um cliente a partir de uma tabela que JA esta
 * filtrada por empresa — entao so vazam com linha cruzada gravada antes de
 * 10/09. Fechar exige olhar caso a caso: `JOIN` puro (sem LEFT) passa a
 * DESCARTAR a linha em vez de mostra-la sem nome, e isso e decisao de cada
 * tela, nao detalhe de sintaxe.
 */
const AINDA_ABERTO: Record<string, number> = {
  // Vazia desde 16/09/2026: a revisao multi-tenant fechou as 29 juncoes
  // (docs/SEGURANCA-MULTITENANT-2026-09-16.md, achado M-3). A partir daqui
  // qualquer juncao sem empresa reprova — nao ha mais divida a declarar.
}

const JUNCAO = /JOIN\s+clients\s+\w+\s+ON\s+([^\n]*)/gi

interface Juncao { arquivo: string; on: string; temEmpresa: boolean }

function arquivosDeCodigo(dir: string, achados: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const caminho = join(dir, e.name)
    if (e.isDirectory()) arquivosDeCodigo(caminho, achados)
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) achados.push(caminho)
  }
  return achados
}

function juncoes(): Juncao[] {
  const achadas: Juncao[] = []
  for (const caminho of arquivosDeCodigo(RAIZ)) {
    // Sem tirar os comentarios, o proprio texto que EXPLICA o defeito
    // (`LEFT JOIN clients c ON c.id = inv.client_id`, citado em
    // `invoices.service.ts`) seria contado como juncao aberta — e a guarda
    // acusaria a documentacao que existe para preservar o motivo.
    const codigo = semComentarios(readFileSync(caminho, 'utf8'))
    const arquivo = caminho.slice(RAIZ.length + 1).split(/[\\/]/).join('/')
    for (const m of codigo.matchAll(JUNCAO)) {
      const on = (m[1] ?? '').trim()
      achadas.push({ arquivo, on, temEmpresa: on.includes('.tenant_id') })
    }
  }
  return achadas
}

describe('nome de cliente por empresa', () => {
  const todas = juncoes()
  const abertas = todas.filter((j) => !j.temEmpresa)

  it('o extrator enxerga — achou juncoes de verdade, e a da fatura entre elas', () => {
    expect(todas.length, 'varredura vazia e guarda cega').toBeGreaterThan(30)
    expect(
      todas.filter((j) => j.arquivo === 'invoices/invoices.service.ts').length,
      'a lista de faturas junta clientes em tres consultas'
    ).toBe(3)
  })

  it('a lista de faturas junta cliente com filtro de empresa — foi ela que vazou', () => {
    const daFatura = todas.filter((j) => j.arquivo === 'invoices/invoices.service.ts')
    for (const j of daFatura) {
      expect(j.temEmpresa, `sem filtro de empresa: ON ${j.on}`).toBe(true)
    }
  })

  it('o filtro vai no ON, e nao no WHERE — senao a fatura sem cliente some da tela', () => {
    const codigo = semComentarios(
      readFileSync(join(RAIZ, 'invoices', 'invoices.service.ts'), 'utf8')
    )
    // O `LEFT` tem de continuar la: trocado por `JOIN` puro, a fatura sem
    // cliente sumiria exatamente como sumiria pelo WHERE.
    const comLeft = codigo.match(/LEFT JOIN clients \w+ ON [^\n]*tenant_id[^\n]*/gi) ?? []
    expect(comLeft.length, 'as tres juncoes continuam sendo LEFT').toBe(3)
    expect(codigo).not.toMatch(/WHERE[^`]*\bc\.tenant_id\b/i)
  })

  it('nenhuma juncao nova sem filtro de empresa — as abertas sao as declaradas', () => {
    const porArquivo = new Map<string, number>()
    for (const j of abertas) porArquivo.set(j.arquivo, (porArquivo.get(j.arquivo) ?? 0) + 1)

    const naoDeclaradas = [...porArquivo.keys()].filter((a) => !(a in AINDA_ABERTO))
    expect(naoDeclaradas, 'juncao sem filtro de empresa em arquivo nao declarado').toEqual([])

    for (const [arquivo, esperado] of Object.entries(AINDA_ABERTO)) {
      expect(
        porArquivo.get(arquivo) ?? 0,
        `${arquivo}: a divida declarada mudou — se foi fechada, tire a linha de AINDA_ABERTO`
      ).toBe(esperado)
    }
  })
})
