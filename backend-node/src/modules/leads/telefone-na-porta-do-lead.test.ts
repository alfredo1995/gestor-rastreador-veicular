import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O TELEFONE MUTILADO NAO ENTRA MAIS, E NAO SE REGRAVA.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ────────────────────────────
 *
 * Dois leads da empresa 65 estavam no banco como `(55) 11986-9573`: a mascara
 * antiga cortou os dois ultimos digitos do celular e o Salvar gravou **a
 * mascara** de volta. O que ficou tem ONZE digitos, e nenhuma regra do codigo
 * do pais alcanca onze (elas exigem 12 ou 13). Entao o numero errado passava
 * intacto, mascarava igual e **se regravava a cada Salvar**: o defeito deixou
 * de depender da planilha e passou a se sustentar sozinho.
 *
 * Consertar a mascara arruma quem ENTRA daqui para frente. O que tira o lead
 * do estado ruim e a recusa nesta porta: ela obriga a correcao a passar por
 * quem tem o numero de verdade, que e a unica fonte que sobrou (de um dos dois
 * leads, os digitos sumiram de todos os oito backups diarios).
 *
 * ─── Por que testar pela ROTA ─────────────────────────────────────────
 *
 * `motivoDeTelefoneInvalido` tem teste de unidade, e ele passaria igual se o
 * zod do `/leads` nao chamasse a funcao — era o caso ate hoje. Regra testada sozinha
 * nao prova que a porta a aplica (ver [[testar-a-regra-nao-testa-a-porta]]).
 * As afirmacoes aqui sao sobre o STATUS da rota e sobre o que ficou no BANCO.
 */

const MARCA = 'TELEFONE_NA_PORTA'

let api: ApiDeTeste
let tenantId: number
const criados: bigint[] = []

function corpo(extra: Record<string, unknown> = {}) {
  const sufixo = String(Date.now()).slice(-9)
  return { nome: `${MARCA} ${sufixo}`, ...extra }
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

/*
 * A limpeza e por PREFIXO DE NOME, e nao pela lista de ids.
 *
 * A lista nao cobre o caso que importa: quando uma afirmacao falha no meio do
 * teste, a linha que registra o id nunca roda e o lead fica no banco. Na
 * primeira versao deste arquivo foi exatamente o que aconteceu — uma execucao
 * abortada deixou `11987650001` para tras, e a execucao SEGUINTE falhou
 * porque a importacao PULA telefone repetido. O teste passou a acusar um
 * defeito que nao existia, e o culpado (a execucao anterior) ficou verde.
 * Ver [[teste-nao-limpa-dado-compartilhado]].
 *
 * O prefixo alcanca tudo que este arquivo cria, inclusive o que entrou pela
 * importacao, que nenhum `push` registra.
 */
afterAll(async () => {
  await prisma.client_leads.deleteMany({
    where: { tenant_id: BigInt(tenantId), nome: { startsWith: MARCA } },
  })
  if (criados.length > 0) await prisma.client_leads.deleteMany({ where: { id: { in: criados } } })
  await api.encerrar()
})

describe('a porta do lead e o telefone', () => {
  it('recusa o numero que a mascara mutilou, e diz o que fazer', async () => {
    const r = await api.post('/api/leads', corpo({ telefone: '(55) 11986-9573' }))

    expect(r.status, 'a rota aceitou um telefone que nenhum numero do Brasil pode ter').toBe(422)
    const texto = JSON.stringify(r.json)
    expect(texto, 'o erro tem que nomear o campo').toContain('telefone')
    // A mensagem precisa dizer o que a pessoa faz a seguir — "Dados invalidos"
    // manda ela adivinhar (ver [[erro-de-validacao-nomeia-o-campo]]).
    expect(texto.toLowerCase()).toContain('cortado')
  })

  it('o mesmo numero na coluna de WhatsApp tambem e recusado', async () => {
    const r = await api.post('/api/leads', corpo({ whatsapp: '55119869573' }))
    expect(r.status).toBe(422)
  })

  it('o numero de treze digitos da planilha PASSA, e entra sem o 55', async () => {
    /*
     * O caso que NAO pode ser confundido com o de cima: `5511986957338` e um
     * telefone inteiro, exportado no formato internacional. Ele vira
     * `11986957338` e e gravado — se a recusa o pegasse, a importacao da
     * carteira de 1.018 leads pararia de funcionar.
     */
    const r = await api.post('/api/leads', corpo({ telefone: '5511986957338' }))
    expect(r.status, 'a recusa esta larga demais e pegou um numero legitimo').toBe(201)

    const id = BigInt(r.json.data.id)
    criados.push(id)
    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id } })
    expect(lead.telefone).toBe('11986957338')
    expect(Number(lead.tenant_id)).toBe(tenantId)
  })

  it('o celular de Santa Maria (DDD 55 de verdade) passa', async () => {
    /*
     * O DDD 55 EXISTE — Santa Maria e o oeste do Rio Grande do Sul. A recusa
     * nao pode ser "comeca com 55": ela e "comeca com 55 E nao tem 9 na
     * terceira casa", porque numero de onze digitos no Brasil e sempre celular
     * e celular sempre comeca com 9.
     */
    const r = await api.post('/api/leads', corpo({ telefone: '55998765432' }))
    expect(r.status, 'a recusa bloqueou um celular legitimo do DDD 55').toBe(201)
    criados.push(BigInt(r.json.data.id))
  })

  it('a planilha PULA a linha mutilada, com o motivo, e importa as boas', async () => {
    /*
     * A quarta porta — e a que trouxe as 1.018 linhas. Aqui a recusa nao pode
     * derrubar a planilha inteira: arquivo de cliente real traz milhares de
     * linhas boas. A linha ruim fica de fora COM O MOTIVO, porque "1 pulada"
     * em 300 contatos nao diz qual (ver [[contador-sem-motivo-por-linha]]).
     */
    const sufixo = String(Date.now()).slice(-9)
    const r = await api.post('/api/leads/importar', {
      linhas: [
        { nome: `${MARCA} PLANILHA BOA ${sufixo}`, telefone: '5511987650001' },
        { nome: `${MARCA} PLANILHA RUIM ${sufixo}`, telefone: '55119869573' },
      ],
    })
    expect(r.status).toBe(200)
    const d = r.json.data

    expect(d.imported, 'a linha boa tinha que entrar').toBe(1)
    expect(d.skipped + d.errors, 'a linha mutilada tinha que ficar de fora').toBeGreaterThan(0)

    const motivos = JSON.stringify([...(d.skippedDetails ?? []), ...(d.errorDetails ?? [])])
    expect(motivos, 'o relatorio tem que dizer POR QUE a linha nao entrou').toContain('cortado')

    const entrou = await prisma.client_leads.findFirst({
      where: { tenant_id: BigInt(tenantId), nome: `${MARCA} PLANILHA BOA ${sufixo}` },
    })
    expect(entrou?.telefone, 'o 55 do pais tinha que sair da linha boa').toBe('11987650001')
    if (entrou) criados.push(entrou.id)

    const naoEntrou = await prisma.client_leads.findFirst({
      where: { tenant_id: BigInt(tenantId), nome: `${MARCA} PLANILHA RUIM ${sufixo}` },
    })
    expect(naoEntrou, 'a linha mutilada chegou ao banco').toBeNull()
  })

  /*
   * O NONO DIGITO — a segunda forma impossivel, medida no mesmo banco.
   *
   * Seis leads de producao tinham celular de DEZ digitos: numero de antes da
   * migracao da Anatel, copiado de cadastro velho. Ele nao e "estranho", e
   * impossivel — e falha onde ninguem olha: a ligacao nao completa, o `wa.me`
   * diz que o numero nao existe e a regua manda mensagem para o vazio.
   */
  it('recusa o celular de dez digitos, e diz o que falta', async () => {
    const r = await api.post('/api/leads', corpo({ telefone: '(44) 9998-0053' }))
    expect(r.status, 'a rota aceitou um celular que nao completa chamada').toBe(422)
    expect(JSON.stringify(r.json)).toMatch(/NOVE digitos/i)
  })

  it('o mesmo no WhatsApp e recusado nomeando ESSE campo', async () => {
    const r = await api.post('/api/leads', corpo({ whatsapp: '4499980053' }))
    expect(r.status).toBe(422)
    expect(JSON.stringify(r.json), 'o erro manda olhar o campo errado').toContain('WhatsApp')
  })

  it('o FIXO de dez digitos passa — a recusa nao pode ser "tem dez digitos"', async () => {
    /*
     * O outro lado da guarda, e o que costuma faltar. Sem ele, um "recusa tudo
     * com dez digitos" ficaria verde e bloquearia o telefone de empresa — o
     * campo passaria a PERDER dado, que e o erro oposto e pior.
     */
    const r = await api.post('/api/leads', corpo({ telefone: '(41) 3555-0100' }))
    expect(r.status, 'a recusa esta larga demais e pegou um telefone fixo').toBe(201)
    criados.push(BigInt(r.json.data.id))
  })

  it('editar um lead ja mutilado nao regrava o numero errado', async () => {
    /*
     * ─── A PERGUNTA DESTA GUARDA MUDOU EM 08/10/2026 ──────────────────
     *
     * A primeira versao afirmava que reenviar o numero mutilado devolvia
     * **422**. Isso FECHAVA o ciclo do numero errado e abria outro, pior: o
     * formulario reenvia todo campo a cada Salvar, entao um lead com telefone
     * fora da regra deixava de poder ser editado em NADA — nem estagio, nem
     * observacao, nem proxima acao. O relato chegou como "problema pra salvar
     * numero de telefone", e em producao alcancava 7 leads e 13 clientes,
     * tres deles de uma empresa de verdade.
     *
     * A pergunta certa nao e "a rota recusa este corpo?", e **"o numero
     * errado consegue ser escrito?"**. Reenviar o que ja esta gravado nao
     * escreve nada — e por isso passa agora. O que continua barrado e a
     * ESCRITA de um numero impossivel, que e o que mantem o ciclo fechado.
     *
     * Ver [[form-que-reenvia-tudo-vira-bloqueio]] e
     * [[correcao-deixa-teste-para-tras]]: trocar a pergunta, nao o limiar.
     *
     * A situacao se monta pelo BANCO, como ela existe em producao (fora do
     * alcance da rota), e depois se tenta salvar pela rota — que e o que a
     * tela faz quando a pessoa abre a ficha, mexe noutro campo e clica em
     * Salvar.
     */
    const criado = await prisma.client_leads.create({
      data: { tenant_id: BigInt(tenantId), nome: `${MARCA} MUTILADO`, telefone: '(55) 11986-9573' },
    })
    criados.push(criado.id)

    // 1) O Salvar da tela: o telefone mutilado volta junto, intocado.
    const comoATelaManda = await api.put(`/api/leads/${criado.id}`, {
      telefone: '(55) 11986-9573', observacao: 'CLIENTE PEDIU PARA LIGAR A TARDE',
    })
    expect(
      comoATelaManda.status,
      'o lead com telefone fora da regra ficou impossivel de editar'
    ).toBe(200)

    const depois = await prisma.client_leads.findUniqueOrThrow({ where: { id: criado.id } })
    expect(depois.observacao, 'o campo que a pessoa realmente mudou nao foi gravado')
      .toBe('CLIENTE PEDIU PARA LIGAR A TARDE')
    expect(depois.telefone, 'o numero mutilado foi REGRAVADO — era o ciclo que se sustentava')
      .toBe('(55) 11986-9573')

    // 2) A porta dos fundos que o passo 1 nao pode ter aberto: escrever um
    //    numero impossivel DIFERENTE do gravado continua recusado.
    const outroImpossivel = await api.put(`/api/leads/${criado.id}`, { telefone: '(55) 11986-9999' })
    expect(
      outroImpossivel.status,
      'passou a aceitar numero impossivel desde que o lead ja tivesse um'
    ).toBe(422)

    // 3) E o conserto de verdade passa: o numero inteiro entra normalmente.
    const ok = await api.put(`/api/leads/${criado.id}`, { telefone: '11986957338' })
    expect(ok.status).toBe(200)
    const corrigido = await prisma.client_leads.findUniqueOrThrow({ where: { id: criado.id } })
    expect(corrigido.telefone).toBe('11986957338')
  })

  /*
   * ─── O ZERO DA FRENTE ────────────────────────────────────────────────
   *
   * As duas formas recusadas contam digitos assumindo "DDD + assinante".
   * Numero que comeca em zero nao e isso — e prefixo de discagem (0 + DDD) ou
   * numero nao-geografico —, e a contagem deixa de significar o que a regra
   * assume. Os dois casos abaixo tem ONZE digitos e terceira casa diferente de
   * 9: eram recusados como "celular que nao pode existir" no dia em que a
   * faixa entrou, e o primeiro deles e dado REAL de uma empresa de verdade.
   */
  it('o fixo escrito com o zero de prefixo passa — "(018) 3908-1457"', async () => {
    const r = await api.post('/api/leads', corpo({ telefone: '(018) 3908-1457' }))
    expect(r.status, 'a recusa pegou um fixo escrito com o 0 de prefixo').toBe(201)
    criados.push(BigInt(r.json.data.id))
  })

  it('o 0800 passa — e justamente o telefone que uma empresa cadastra', async () => {
    const r = await api.post('/api/leads', corpo({ telefone: '0800 777 1234' }))
    expect(r.status, 'a recusa pegou um 0800').toBe(201)
    criados.push(BigInt(r.json.data.id))
  })
})
