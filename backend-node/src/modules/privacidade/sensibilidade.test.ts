import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CATALOGO } from './dados-pessoais.catalogo.js'
import {
  SEGREDOS,
  PARECE_SEGREDO_E_NAO_E,
  sensibilidadeDe,
  colunasQueNuncaSaem,
  todosOsSegredos,
} from './sensibilidade.catalogo.js'

/**
 * A CLASSIFICACAO DE SENSIBILIDADE NAO PODE ENVELHECER EM SILENCIO.
 *
 * Mesma forma da guarda vizinha (`dados-pessoais.test.ts`), e pelo mesmo
 * motivo: a guarda le o SCHEMA e exige decisao sobre toda coluna com cara de
 * segredo. Ou ela esta classificada, com o motivo, ou esta declarada como
 * falso positivo, com o motivo. O que ela nao aceita e silencio.
 *
 * A diferenca de peso entre os dois catalogos esta no que acontece ao errar:
 * uma tabela de dado pessoal esquecida produz um dossie incompleto, que da
 * para corrigir; um token esquecido entrega a conta do gateway de uma empresa,
 * e ninguem fica sabendo.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SCHEMA = path.resolve(AQUI, '../../../prisma/schema.postgres.prisma')

/**
 * Colunas que denunciam credencial. Grosseiro de proposito, igual ao detector
 * de pessoa: falso positivo custa uma linha em `PARECE_SEGREDO_E_NAO_E`;
 * falso NEGATIVO custa a chave de producao de alguem.
 */
const CARA_DE_SEGREDO =
  /(senha|password|token|secret|api_key|apikey|_hash$|certificado|chave_privada|private_key|credencial)/i

/** { tabela -> todas as colunas } lido do schema de producao. */
function colunasDoSchema(): Map<string, string[]> {
  const fonte = fs.readFileSync(SCHEMA, 'utf8')
  const saida = new Map<string, string[]>()
  for (const m of fonte.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    saida.set(m[1]!, [...m[2]!.matchAll(/^ {2}(\w+)\s+/gm)].map((c) => c[1]!))
  }
  return saida
}

const doSchema = colunasDoSchema()

/**
 * `tabela.coluna` de tudo que casa com o detector.
 *
 * Fora do `it` de proposito: escrita dentro dele, a cadeia
 * `describe > it > flatMap > map` passa do teto de aninhamento do projeto — e
 * o teto e uma catraca que se respeita extraindo, e nao subindo o numero.
 */
function colunasSuspeitas(): string[] {
  const saida: string[] = []
  for (const [tabela, colunas] of doSchema) {
    for (const coluna of colunas) {
      if (CARA_DE_SEGREDO.test(coluna)) saida.push(`${tabela}.${coluna}`)
    }
  }
  return saida
}

describe('toda coluna com cara de segredo tem decisao', () => {
  it('o detector encontra alguma coisa — senao o teste inteiro e teatro', () => {
    // A COLHEITA ANTES DO RESULTADO. Guarda que varre zero coluna tem
    // exatamente o mesmo verde de guarda satisfeita, e isso ja aconteceu
    // quatro vezes neste projeto.
    expect(doSchema.size, 'nao li modelo nenhum do schema').toBeGreaterThan(70)

    const suspeitas = colunasSuspeitas()
    expect(suspeitas.length, 'o detector nao achou nenhuma coluna de segredo').toBeGreaterThan(10)

    // E as conhecidas estao entre elas.
    expect(suspeitas).toContain('tenants.integ_billing_token')
    expect(suspeitas).toContain('users.senha')
  })

  it('nenhuma coluna com cara de segredo ficou sem decisao', () => {
    const semDecisao: string[] = []
    for (const [tabela, colunas] of doSchema) {
      for (const coluna of colunas) {
        if (!CARA_DE_SEGREDO.test(coluna)) continue
        const chave = `${tabela}.${coluna}`
        if (SEGREDOS[tabela]?.[coluna]) continue
        if (PARECE_SEGREDO_E_NAO_E[chave]) continue
        semDecisao.push(chave)
      }
    }

    expect(
      semDecisao,
      'Estas colunas parecem guardar credencial e nao estao classificadas. ' +
        'Classifique em SEGREDOS (com o motivo) ou declare em PARECE_SEGREDO_E_NAO_E ' +
        '(com o motivo). Afrouxar o detector nao e opcao: a proxima passaria junto.',
    ).toEqual([])
  })

  it('nao ha classificacao para coluna que nao existe mais', () => {
    // Classificacao orfa e pior que ausente: manda procurar o que nao ha, que
    // e o defeito de `technical_history`.
    const orfas: string[] = []
    for (const [tabela, colunas] of Object.entries(SEGREDOS)) {
      const noSchema = doSchema.get(tabela)
      if (!noSchema) {
        orfas.push(`${tabela} (tabela inteira)`)
        continue
      }
      for (const coluna of Object.keys(colunas)) {
        if (!noSchema.includes(coluna)) orfas.push(`${tabela}.${coluna}`)
      }
    }
    expect(orfas).toEqual([])
  })

  it('todo segredo tem motivo escrito, e nao um rotulo', () => {
    for (const [tabela, colunas] of Object.entries(SEGREDOS)) {
      for (const [coluna, motivo] of Object.entries(colunas)) {
        expect(motivo.length, `${tabela}.${coluna} tem motivo curto demais`).toBeGreaterThan(20)
      }
    }
  })
})

describe('o nivel de cada coluna', () => {
  it('segredo VENCE pessoal — o hash da senha nao sai num dossie', () => {
    // `users.senha` e as duas coisas. Se a ordem se invertesse, ele sairia no
    // documento que o titular pede pelo art. 18 e que vai para fora.
    const usersNoCatalogo = CATALOGO.find((t) => t.tabela === 'users')
    expect(usersNoCatalogo, 'users saiu do catalogo de dado pessoal').toBeDefined()

    expect(sensibilidadeDe('users', 'senha')).toBe('segredo')
    expect(sensibilidadeDe('users', 'email')).toBe('pessoal')
  })

  it('dado pessoal e DERIVADO do catalogo, e nao redeclarado aqui', () => {
    // A prova de que nao ha duas verdades: qualquer campo que o catalogo
    // vizinho declare como pessoal e classificado como tal aqui, sem uma
    // segunda lista para manter.
    const clientes = CATALOGO.find((t) => t.tabela === 'clients')!
    for (const campo of clientes.campos) {
      const nivel = sensibilidadeDe('clients', campo)
      expect(['pessoal', 'segredo'], `clients.${campo} saiu como ${nivel}`).toContain(nivel)
    }
  })

  it('reconhece dinheiro pelo padrao', () => {
    expect(sensibilidadeDe('clients', 'valor_mensal')).toBe('financeiro')
    expect(sensibilidadeDe('sellers', 'comissao')).toBe('financeiro')
    expect(sensibilidadeDe('invoices', 'desconto')).toBe('financeiro')
  })

  it('contagem que comeca com "total" nao vira dinheiro', () => {
    expect(sensibilidadeDe('invoices', 'total_parcelas')).toBe('interno')
  })

  it('o que nao e nada disso e `interno`, e nao vazio', () => {
    // `interno` e uma resposta. Devolver undefined faria quem consulta ter de
    // adivinhar se a coluna e inofensiva ou se ninguem olhou para ela.
    expect(sensibilidadeDe('vehicles', 'placa')).toBe('interno')
    expect(sensibilidadeDe('tabela_que_nao_existe', 'coluna_qualquer')).toBe('interno')
  })
})

describe('a pergunta pratica: o que nao pode sair', () => {
  it('devolve as credenciais da empresa', () => {
    const nunca = colunasQueNuncaSaem('tenants')
    expect(nunca).toContain('integ_billing_token')
    expect(nunca).toContain('api_senha')
    // E NAO devolve o que e apenas pessoal ou financeiro: relatorio existe
    // para mostrar valor e cadastro.
    expect(nunca).not.toContain('nome')
    expect(nunca).not.toContain('cnpj')
  })

  it('tabela sem segredo devolve lista vazia, e nao erro', () => {
    expect(colunasQueNuncaSaem('vehicles')).toEqual([])
  })

  it('a lista completa cobre os sete lugares onde ha credencial', () => {
    const todos = todosOsSegredos()
    expect(todos.length).toBeGreaterThanOrEqual(19)
    // Oito desde 08/09/2026, quando o segundo fator trouxe `users.totp_segredo`
    // e a tabela de codigos de resgate. Foi esta guarda que os cobrou.
    expect(new Set(todos.map((t) => t.split('.')[0])).size).toBe(8)
  })
})
