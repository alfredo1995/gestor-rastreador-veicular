/**
 * O gerador de faturas nao cobra doze vezes o devido, e so cobra quem esta
 * sendo atendido.
 *
 * ─── O defeito que este arquivo impede ────────────────────────────────
 *
 * A consulta do worker selecionava cliente por `valor_mensal > 0` e, ate
 * 26/08/2026, NUNCA leu `clients.periodicidade`. Gerava mensal para todo
 * mundo — inclusive para quem e anual, cujo `valor_mensal` guarda o valor do
 * ANO. Cobraria DOZE VEZES o devido, todo mes, dos maiores clientes da base.
 * Foi por isso que o worker nasceu desligado.
 *
 * ─── A decisao, tomada pelo dono em 26/08/2026 ────────────────────────
 *
 * **Cliente anual recebe UMA fatura por ano** — e nao doze de um doze avos.
 * A escolha vive na JANELA da consulta: quem e anual so volta a ser faturado
 * depois de 12 meses. Com a janela mensal aplicada ao anual, a fatura de
 * janeiro nao excluiria o cliente em fevereiro, e sairia uma por MES.
 *
 * ─── O segundo defeito, fechado no mesmo dia ──────────────────────────
 *
 * Selecionar por preco respondia "este cliente tem valor cadastrado?" e nunca
 * "este cliente esta sendo atendido?". As duas divergem nos DOIS sentidos, e
 * os dois casos existiam: cliente com valor e sem placa no ar seria cobrado
 * por nada, e cliente recem-ativado sem valor no cadastro nao seria cobrado
 * por nada. A selecao passou a ser "tem placa comercialmente ativada", e o
 * preco saiu para `mensalidade.ts`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const prismaFalso = {
  $queryRaw: vi.fn(),
  invoices: { create: vi.fn() },
}
const avisos: Array<Record<string, unknown>> = []

vi.mock('../config/database.js', () => ({ prisma: prismaFalso }))
vi.mock('../utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn((obj: Record<string, unknown>) => { avisos.push(obj) }),
    error: vi.fn(),
  },
}))
vi.mock('../modules/empresa/empresa.parametros.js', () => ({
  parametros: vi.fn(async () => ({
    gerar_fatura_automatica: 1,
    dias_antecedencia_geracao: 30,
    dia_vencimento_padrao: 10,
    carencia_primeira_fatura_dias: 0,
  })),
}))

const { gerarFaturasDoTenant } = await import('./faturas-recorrentes.js')

/** Um cliente elegivel, com a periodicidade que o teste quiser. */
function cliente(id: bigint, valor: number, periodicidade: string | null) {
  return {
    id, nome: `Cliente ${id}`, valor_mensal: valor, desconto: 0,
    cpf_cnpj: null, telefone: null, created_at: null,
    periodicidade, ja_faturado: 0n,
  }
}

/**
 * Uma placa ativada no mes passado — cobrada cheia, sem pro rata.
 *
 * Fixa em relacao a HOJE porque estes testes falam de periodicidade, e nao de
 * proporcionalidade: uma data absoluta faria o resultado depender do dia em
 * que a suite roda, que e como um teste vira cara ou coroa. O pro rata tem
 * suite propria em `modules/invoices/mensalidade.test.ts`.
 */
function placaAtivada(comPlano: { nome: string; valor: number } | null = null) {
  const antes = new Date()
  antes.setUTCMonth(antes.getUTCMonth() - 2)
  return {
    vehicle_id: 1n, placa: 'ABC1D23', ativado_em: antes,
    plano_nome: comPlano?.nome ?? null,
    plano_valor: comPlano?.valor ?? null,
  }
}

/**
 * O worker faz DUAS consultas cruas com formatos diferentes: os candidatos
 * (`FROM clients`) e, por cliente, as placas ativadas
 * (`FROM device_assignments`). Um `mockResolvedValue` unico devolveria clientes
 * no lugar das placas e o teste passaria a afirmar sobre outra coisa.
 */
function responder(clientes: unknown[], placas: unknown[] = [placaAtivada()]) {
  prismaFalso.$queryRaw.mockImplementation((partes: TemplateStringsArray) => {
    // O discriminante e `FROM clients c`, e nao `device_assignments`: a
    // consulta de candidatos cita device_assignments DENTRO do EXISTS que
    // exige placa ativada, entao procurar por ela casaria com as duas e o
    // teste passaria a alimentar clientes com linhas de placa.
    const sql = partes.join(' ')
    return Promise.resolve(sql.includes('FROM clients c') ? clientes : placas)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  avisos.length = 0
  prismaFalso.invoices.create.mockReset().mockResolvedValue({ id: 1n })
})

describe('faturas recorrentes e periodicidade', () => {
  it('GERA para cliente anual — uma fatura, do valor do ano', async () => {
    // Decisao do dono em 26/08/2026: cliente anual recebe UMA fatura por ano.
    // A consulta e quem garante o "por ano" (janela de 12 meses); aqui se
    // prova que ele deixou de ser pulado e que o valor sai inteiro.
    responder([cliente(1n, 28000, 'anual')])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    expect(r.geradas).toBe(1)
    expect(Number(prismaFalso.invoices.create.mock.calls[0][0].data.valor)).toBe(28000)
    expect(r.adiados_por_periodicidade).toBeUndefined()
  })

  it('a JANELA do anual e de 12 meses, e a do mensal e o mes corrente', async () => {
    // Esta e a diferenca que impede a cobranca doze vezes: com a janela mensal
    // aplicada ao anual, a fatura de janeiro nao excluiria o cliente em
    // fevereiro, e sairia uma de R$ 28.000 por MES.
    responder([])
    await gerarFaturasDoTenant(2, { manual: true })

    // O SQL e montado por template tag: os valores viajam no array de
    // parametros. Confere-se que HA duas datas de corte, e que a do anual e
    // cerca de um ano mais velha que a do mensal.
    const params = prismaFalso.$queryRaw.mock.calls[0].slice(1).flat()
    const datas = params.filter((p: unknown): p is Date => p instanceof Date)
    expect(datas.length, 'a consulta precisa de duas datas de corte').toBeGreaterThanOrEqual(2)

    const [maisVelha, maisNova] = [...datas].sort((a, b) => a.getTime() - b.getTime())
    const meses = (maisNova!.getFullYear() - maisVelha!.getFullYear()) * 12
      + (maisNova!.getMonth() - maisVelha!.getMonth())
    expect(meses, 'a janela do anual deve recuar ~12 meses').toBeGreaterThanOrEqual(11)
  })

  it('gera normalmente para mensal, vazio e nulo', async () => {
    responder([
      cliente(1n, 100, 'mensal'),
      cliente(2n, 200, ''),
      cliente(3n, 300, null),
    ])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    // Periodicidade em branco e o caso da maioria da base: continuar
    // faturando esses e o comportamento que ja existia e esta certo.
    expect(r.geradas).toBe(3)
    expect(r.adiados_por_periodicidade).toBeUndefined()
  })

  it('lista de PERMISSAO: periodicidade nova fica de fora sozinha', async () => {
    responder([
      cliente(1n, 100, 'trimestral'),
      cliente(2n, 100, 'semestral'),
      cliente(3n, 100, 'mensal'),
    ])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    // Com lista de bloqueio, 'trimestral' seria cobrado como mensal ate
    // alguem lembrar de acrescentar mais um `if`.
    expect(r.geradas).toBe(1)
    expect(r.adiados_por_periodicidade).toEqual({ trimestral: 1, semestral: 1 })
  })

  it('nao se deixa enganar por maiuscula nem espaco', async () => {
    responder([
      cliente(1n, 100, ' ANUAL '),
      cliente(2n, 100, ' Mensal'),
      cliente(3n, 100, ' TRIMESTRAL '),
    ])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    // Anual e mensal geram; trimestral continua fora, com a marca normalizada.
    expect(r.geradas).toBe(2)
    expect(r.adiados_por_periodicidade).toEqual({ trimestral: 1 })
  })

  it('AVISA quem ficou sem fatura — silencio aqui e receita que nao entra', async () => {
    responder([cliente(1n, 28000, 'trimestral')])

    await gerarFaturasDoTenant(2, { manual: true })

    // `warn`, e nao `info`: sao clientes com valor cadastrado que nao foram
    // cobrados. Precisa aparecer para alguem.
    const aviso = avisos.find((a) => a.evento === 'faturas_adiadas_por_periodicidade')
    expect(aviso).toBeDefined()
    expect(aviso?.adiados).toEqual({ trimestral: 1 })
  })
})

describe('o elo ativacao -> faturamento', () => {
  it('a SELECAO exige placa ativada, e nao valor cadastrado', async () => {
    responder([])
    await gerarFaturasDoTenant(2, { manual: true })

    const sql = (prismaFalso.$queryRaw.mock.calls[0][0] as TemplateStringsArray).join(' ')
    // A condicao antiga (`valor_mensal > 0`) respondia a pergunta errada: um
    // cliente com preco e sem equipamento no ar seria cobrado por nada.
    expect(sql, 'a selecao nao pode voltar a ser por preco').not.toMatch(/valor_mensal\s*>/)
    expect(sql).toContain('device_assignments')
    expect(sql, 'montado nao basta — precisa estar comercialmente ativado')
      .toContain('ativado_em IS NOT NULL')
  })

  it('placa ativada SEM plano e SEM valor no cadastro nao vira fatura — e avisa', async () => {
    // O caso que custa receita em silencio: o equipamento esta no ar e nao ha
    // preco em lugar nenhum. Antes ele nem chegava a ser considerado, porque a
    // selecao exigia valor; agora ele entra, nao gera, e APARECE.
    responder([cliente(1n, 0, 'mensal')], [placaAtivada()])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    expect(r.geradas).toBe(0)
    expect(prismaFalso.invoices.create).not.toHaveBeenCalled()
    expect(Object.keys(r.sem_cobranca ?? {})).toHaveLength(1)
    expect(avisos.find((a) => a.evento === 'faturas_sem_cobranca')).toBeDefined()
  })

  it('cliente sem NENHUMA placa ativada nao e cobrado', async () => {
    responder([cliente(1n, 500, 'mensal')], [])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    expect(r.geradas).toBe(0)
    expect(r.sem_cobranca).toEqual({ 'nenhuma placa comercialmente ativada': 1 })
  })

  it('o preco sai do PLANO da placa quando todas tem plano', async () => {
    responder([cliente(1n, 999, 'mensal')], [
      { ...placaAtivada({ nome: 'Basico', valor: 39.9 }), vehicle_id: 1n, placa: 'AAA1A11' },
      { ...placaAtivada({ nome: 'Premium', valor: 119.9 }), vehicle_id: 2n, placa: 'BBB2B22' },
    ])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    // 999 e o valor do cadastro, e ele NAO pode prevalecer: quem manda e a
    // soma dos planos das placas que estao no ar.
    expect(r.geradas).toBe(1)
    expect(Number(prismaFalso.invoices.create.mock.calls[0][0].data.valor)).toBe(159.8)
  })

  it('UMA placa sem plano derruba o cliente inteiro para o valor do cadastro', async () => {
    // Somar so as placas que tem plano cobraria a MENOS, em silencio — e
    // ninguem confere uma fatura que chegou. Ver a nota em `mensalidade.ts`.
    responder([cliente(1n, 280, 'mensal')], [
      { ...placaAtivada({ nome: 'Basico', valor: 39.9 }), vehicle_id: 1n, placa: 'AAA1A11' },
      { ...placaAtivada(null), vehicle_id: 2n, placa: 'BBB2B22' },
    ])

    const r = await gerarFaturasDoTenant(2, { manual: true })

    expect(r.geradas).toBe(1)
    expect(Number(prismaFalso.invoices.create.mock.calls[0][0].data.valor)).toBe(280)

    // E O FALLBACK PRECISA APARECER — no RESULTADO, e nao na fatura.
    //
    // A fatura sai correta e indistinguivel de uma cobrada pelo plano, entao
    // sem isto a unica forma de descobrir que uma placa esta sem preco seria
    // conferir a mao, uma a uma. Nao vai na `descricao` de proposito: aquele
    // texto e o que o CLIENTE le, e contabilidade interna na fatura dele gera
    // ligacao para o suporte sobre um problema que nao e dele.
    expect(r.placas_sem_plano).toEqual(['BBB2B22'])
  })

  it('a fatura grava a COMPETENCIA que cobre, e nao so o vencimento', async () => {
    responder([cliente(1n, 100, 'mensal')])
    await gerarFaturasDoTenant(2, { manual: true })

    const { periodo_inicio, periodo_fim } = prismaFalso.invoices.create.mock.calls[0][0].data
    // Sem as duas colunas o pro rata nao tem denominador, e "esta competencia
    // ja foi cobrada?" volta a ser deduzido da data de vencimento.
    expect(periodo_inicio).toBeInstanceOf(Date)
    expect(periodo_fim).toBeInstanceOf(Date)
    expect(periodo_fim.getTime()).toBeGreaterThan(periodo_inicio.getTime())
  })

  it('ENSAIO calcula tudo e nao grava nada', async () => {
    // A primeira execucao deste worker alcanca o passivo inteiro de uma vez e
    // nao tem desfazer. O ensaio existe para que os numeros sejam vistos ANTES.
    responder([cliente(1n, 100, 'mensal'), cliente(2n, 250, 'mensal')])

    const r = await gerarFaturasDoTenant(2, { manual: true, ensaio: true })

    expect(r.geradas).toBe(2)
    expect(r.total).toBe(350)
    expect(prismaFalso.invoices.create).not.toHaveBeenCalled()
  })
})
