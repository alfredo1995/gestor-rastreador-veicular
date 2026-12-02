import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CATALOGO, POR_TABELA, SEM_DADO_PESSOAL, SEGUEM_O_CLIENTE,
} from './dados-pessoais.catalogo.js'

/**
 * O LEVANTAMENTO DE DADO PESSOAL NAO PODE ENVELHECER EM SILENCIO.
 *
 * ─── Por que isto e um teste, e nao um documento ──────────────────────
 *
 * Porque o documento e sempre a primeira coisa a ficar desatualizada. Uma
 * tabela nova entra no schema, ninguem lembra do Word, e seis meses depois o
 * levantamento descreve um sistema que nao existe mais — o que e pior do que
 * nao ter levantamento, porque da a sensacao de que esta resolvido.
 *
 * A guarda le o SCHEMA e exige que toda tabela com coluna de pessoa esteja
 * classificada: ou no catalogo, com finalidade e prazo, ou na lista de "nao e
 * dado pessoal", com o motivo. O que ela nao aceita e silencio.
 *
 * ─── Por que ha uma lista de "nao e dado pessoal" ─────────────────────
 *
 * Sem ela, o jeito mais facil de fazer o alerta calar seria afrouxar o
 * detector — e ai a proxima tabela de verdade passaria batido junto. Cada
 * linha daquela lista e uma decisao registrada, e nao uma excecao.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SCHEMA = path.resolve(AQUI, '../../../prisma/schema.postgres.prisma')

/**
 * Colunas que denunciam pessoa. Grosseiro de proposito: falso positivo custa
 * uma linha na lista de excecoes; falso NEGATIVO custa o levantamento inteiro.
 */
const COLUNA_DE_PESSOA = new Set([
  'cpf', 'cnpj', 'cpf_cnpj', 'rg', 'nome', 'nome_fantasia', 'razao_social',
  'email', 'email_secundario', 'telefone', 'whatsapp', 'celular',
  'endereco', 'logradouro', 'complemento', 'bairro', 'cep',
  'latitude', 'longitude', 'assinatura', 'assinatura_nome', 'assinatura_cpf',
  'assinatura_ip', 'foto', 'arquivo', 'texto', 'data_nascimento', 'contato',
  // `ip` e `usuario_nome` entraram com a trilha de auditoria (25/08/2026). O
  // endereco IP identifica pessoa — e por isso que `assinatura_ip` ja estava
  // aqui —, e a guarda so aceitou a trilha no catalogo depois de o detector
  // enxergar as duas colunas: catalogo e detector discordando e o comeco de um
  // levantamento que descreve outro sistema.
  'ip', 'usuario_nome',
  'responsavel', 'usuario_plataforma', 'cliente_nome', 'comentario',
  'telefone_cliente', 'cpf_cliente', 'numero',
])

/** { tabela -> colunas de pessoa } lido do schema de producao. */
function tabelasDoSchema(): Map<string, string[]> {
  const fonte = fs.readFileSync(SCHEMA, 'utf8')
  const saida = new Map<string, string[]>()
  for (const m of fonte.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const nome = m[1]!
    const colunas = [...m[2]!.matchAll(/^ {2}(\w+)\s+/gm)].map((c) => c[1]!)
    const pessoais = colunas.filter((c) => COLUNA_DE_PESSOA.has(c))
    if (pessoais.length) saida.set(nome, pessoais)
  }
  return saida
}

describe('toda tabela com coluna de pessoa esta classificada', () => {
  const doSchema = tabelasDoSchema()

  it('o detector encontra alguma coisa — senao o teste inteiro e teatro', () => {
    // Um regex quebrado faria o `for` abaixo nao iterar, e a suite passaria
    // verde sem ter conferido nada. Mesmo defeito da guarda de portabilidade,
    // que nasceu cega em 21/08 e ninguem viu por dois dias.
    expect(doSchema.size).toBeGreaterThan(20)
    expect(doSchema.get('clients')).toContain('cpf_cnpj')
    expect(doSchema.get('position_history')).toContain('latitude')
  })

  it('nenhuma tabela ficou sem decisao', () => {
    const semDecisao: string[] = []
    for (const [tabela, colunas] of doSchema) {
      if (POR_TABELA.has(tabela) || SEM_DADO_PESSOAL[tabela]) continue
      semDecisao.push(`${tabela} (${colunas.join(', ')})`)
    }
    expect(
      semDecisao,
      'Classifique em dados-pessoais.catalogo.ts: no CATALOGO, com finalidade e ' +
      'prazo, ou em SEM_DADO_PESSOAL, com o motivo. Silencio nao vale.'
    ).toEqual([])
  })

  it('nao ha classificacao para tabela que nao existe mais', () => {
    // Tabela removida do schema e entrada morta no levantamento — e entrada
    // morta e o comeco de o levantamento nao valer nada.
    const noSchema = new Set(
      [...fs.readFileSync(SCHEMA, 'utf8').matchAll(/^model (\w+) \{/gm)].map((m) => m[1]!)
    )
    for (const t of CATALOGO) expect(noSchema.has(t.tabela), `catalogo: ${t.tabela}`).toBe(true)
    for (const t of Object.keys(SEM_DADO_PESSOAL)) {
      expect(noSchema.has(t), `sem dado pessoal: ${t}`).toBe(true)
    }
  })
})

describe('cada entrada do catalogo diz o que precisa dizer', () => {
  it('tem finalidade escrita, e nao um rotulo', () => {
    // "Se nao der para escrever a finalidade, o dado nao deveria estar la."
    for (const t of CATALOGO) {
      expect(t.finalidade.length, `${t.tabela}: finalidade`).toBeGreaterThan(20)
      expect(t.finalidade.trim().endsWith('.'), `${t.tabela}: finalidade e frase`).toBe(true)
    }
  })

  it('lista os campos, e eles existem mesmo na tabela', () => {
    const doSchema = tabelasDoSchema()
    for (const t of CATALOGO) {
      expect(t.campos.length, `${t.tabela}: campos`).toBeGreaterThan(0)
      // Campo declarado que nao existe faz o levantamento descrever outra
      // coisa — e faz a rota de eliminacao procurar coluna que nao ha.
      const fonte = fs.readFileSync(SCHEMA, 'utf8')
      const bloco = new RegExp(`^model ${t.tabela} \\{([\\s\\S]*?)^\\}`, 'm').exec(fonte)?.[1] ?? ''
      for (const campo of t.campos) {
        expect(new RegExp(`^ {2}${campo}\\s`, 'm').test(bloco), `${t.tabela}.${campo}`).toBe(true)
      }
      // O detector nao precisa achar TODOS (ex.: `comentario` do NPS), mas a
      // tabela tem de ter sido detectada por alguma coluna.
      expect(doSchema.has(t.tabela), `${t.tabela} detectada`).toBe(true)
    }
  })

  it('tem prazo sugerido escrito por extenso', () => {
    for (const t of CATALOGO) {
      expect(t.sugestao.length, `${t.tabela}: sugestao`).toBeGreaterThan(15)
    }
  })

  it('nasce sem apagar nada', () => {
    // Apagar e irreversivel. Escolher prazo por conta propria seria decidir, no
    // lugar do dono, quanto tempo ele consegue provar o que fez.
    for (const t of CATALOGO) {
      expect(t.retencao_dias, `${t.tabela} comeca sem retencao ativa`).toBe(0)
    }
  })

  it('o que a lei obriga a guardar nao some com o cliente', () => {
    // Nota fiscal e contrato assinado nao se apagam a pedido do titular — e
    // prometer isso na tela seria pior do que nao oferecer.
    for (const t of CATALOGO) {
      if (t.base_legal === 'obrigacao_legal') {
        expect(t.segue_o_cliente, `${t.tabela} nao pode sumir com o cliente`).toBe(false)
      }
    }
  })

  it('o dado que revela rotina esta marcado como tal', () => {
    for (const tabela of ['last_positions', 'position_history']) {
      expect(POR_TABELA.get(tabela)?.atencao, `${tabela}: atencao`).toBeTruthy()
    }
  })
})

describe('o papel do RASTOR esta separado', () => {
  it('dado do cliente final e tratado como OPERADOR', () => {
    // Quem decide a finalidade e a empresa contratante; o RASTOR processa por
    // conta dela. Trocar isso faz o RASTOR responder por decisao que nao tomou.
    for (const tabela of ['clients', 'last_positions', 'position_history', 'service_orders']) {
      expect(POR_TABELA.get(tabela)?.papel, tabela).toBe('operador')
    }
  })

  it('cadastro da propria plataforma e tratado como CONTROLADOR', () => {
    for (const tabela of ['tenants', 'users']) {
      expect(POR_TABELA.get(tabela)?.papel, tabela).toBe('controlador')
    }
  })
})

describe('eliminacao a pedido do titular', () => {
  it('alcanca o que identifica a pessoa e o que revela a rotina dela', () => {
    for (const tabela of ['clients', 'last_positions', 'position_history', 'whatsapp_queue']) {
      expect(SEGUEM_O_CLIENTE, tabela).toContain(tabela)
    }
  })

  it('nao alcanca fatura nem contrato assinado', () => {
    expect(SEGUEM_O_CLIENTE).not.toContain('invoices')
    expect(SEGUEM_O_CLIENTE).not.toContain('contracts')
  })
})
