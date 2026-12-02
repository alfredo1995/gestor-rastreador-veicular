import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../test-support/api.js'
import { vigiar, ultimoDiagnostico, _paraTeste, _zerarMemoriaDeAviso,
  type ResultadoDaVerificacao } from './vigia.js'
import { codigoDe } from '../test-support/sem-comentarios.js'
import { prisma } from '../config/database.js'
import { env } from '../config/env.js'

/**
 * O vigia existe para que defeito nao dependa de alguem reparar por acaso.
 *
 * Em 20/08/2026 foram oito defeitos num dia, ZERO denunciados por um sinal.
 * Antes disso a fila de WhatsApp passou tres meses parada. Estes testes fixam
 * as duas coisas que fazem o vigia servir para alguma coisa:
 *
 *  1. Ele roda inteiro mesmo quando uma verificacao quebra — deixar de rodar
 *     em silencio seria repetir o problema que ele veio resolver.
 *  2. A rota nao entrega numero de negocio para quem nao tem o segredo.
 */

let api: ApiDeTeste

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
})

afterAll(async () => {
  await api.encerrar()
})

describe('vigia — o diagnostico', () => {
  it('roda todas as verificacoes e devolve uma resposta por verificacao', async () => {
    const d = await vigiar()

    expect(d.verificacoes).toHaveLength(_paraTeste.VERIFICACOES.length)
    expect(d.verificado_em).toBeTypeOf('string')

    for (const v of d.verificacoes) {
      expect(v.nome).toBeTruthy()
      expect(['critico', 'aviso']).toContain(v.gravidade)
      expect(v.detalhe).toBeTruthy()
    }
  })

  it('`ok` depende so dos CRITICOS — aviso nao derruba o sistema', async () => {
    const d = await vigiar()
    const criticosQuebrados = d.verificacoes.filter((v) => !v.ok && v.gravidade === 'critico')
    expect(d.ok).toBe(criticosQuebrados.length === 0)
    expect(d.criticos_quebrados).toBe(criticosQuebrados.length)
  })

  it('guarda o ultimo diagnostico para quem quiser o barato', async () => {
    await vigiar()
    expect(ultimoDiagnostico()).not.toBeNull()
    expect(ultimoDiagnostico()?.verificacoes.length).toBe(_paraTeste.VERIFICACOES.length)
  })

  it('verificacao que QUEBRA nao derruba as outras, e entra como nao-ok', async () => {
    // Deixar de rodar em silencio e tao ruim quanto acusar problema: o vigia
    // ficaria verde por nao ter olhado. Aqui uma verificacao e sabotada e o
    // resultado dela tem de aparecer como problema, com as demais intactas.
    // Referencia presa numa `const` ANTES do await: reler
    // `_paraTeste.VERIFICACOES[0]` depois dele e o que o `require-atomic-updates`
    // acusa, e com razao — nada garante que seja o mesmo objeto.
    const verificacao = _paraTeste.VERIFICACOES[0]
    const original = verificacao.contar
    verificacao.contar = async () => {
      throw new Error('consulta quebrada de proposito')
    }
    try {
      const d = await vigiar()
      const sabotada = d.verificacoes[0]
      expect(sabotada.ok).toBe(false)
      expect(sabotada.erro).toContain('de proposito')
      expect(sabotada.valor).toBe(-1)
      // As outras rodaram.
      expect(d.verificacoes.slice(1).every((v) => v.erro === undefined)).toBe(true)
    } finally {
      verificacao.contar = original
    }
  })
})

describe('vigia — quando avisar (a regra que faz o alerta sobreviver)', () => {
  // O vigia roda a cada 10 min. Avisar em toda rodada em que algo esta errado
  // daria seis mensagens por hora dizendo a mesma coisa, e em duas horas
  // ninguem mais le. Alerta repetido nao e mais seguranca: e menos, porque
  // ensina a ignorar.
  //
  // A suite roda com o Telegram DESLIGADO, que e o estado de producao hoje.
  // Aqui se fixa o contrato visivel: o campo `aviso` diz o que foi feito, e
  // com o canal desligado ele nao inventa que avisou.

  it('diz o que fez com o canal, em vez de agir em silencio', async () => {
    _zerarMemoriaDeAviso()
    const d = await vigiar()
    expect(d.aviso).toBeTypeOf('string')
    expect(d.aviso).toBe('nenhum canal configurado')
  })

  it('rodar de novo nao muda o que o canal reporta', async () => {
    const a = await vigiar()
    const b = await vigiar()
    expect(b.aviso).toBe(a.aviso)
  })
})

describe('vigia — a rota que o monitor externo le', () => {
  it('sem o segredo, responde 404 e nao conta nada', async () => {
    const r = await api.get('/api/health/vigia')
    expect(r.status).toBe(404)
    expect(r.json?.verificacoes).toBeUndefined()
    expect(r.json?.criticos_quebrados).toBeUndefined()
  })

  it('com segredo errado, tambem 404 — nao confirma que a rota existe', async () => {
    const r = await api.get('/api/health/vigia', { headers: { 'x-vigia-token': 'chute' } })
    expect(r.status).toBe(404)
  })

  it('a simulacao devolve 503 sem nada estar errado, e diz que e simulacao', async () => {
    // Montar o alerta e nunca ve-lo disparar deixa a duvida que este sistema
    // veio resolver. Sem isto, a unica forma de saber se o alarme toca e ter um
    // incidente de verdade — e ai o numero errado so aparece tarde demais.
    if (!env.VIGIA_TOKEN) return
    const r = await api.get('/api/health/vigia?simular=falha', {
      headers: { 'x-vigia-token': env.VIGIA_TOKEN },
    })
    expect(r.status).toBe(503)
    expect(r.json.simulacao).toBe(true)
    // Precisa ser obvio no corpo que nada esta errado, para quem receber o
    // alerta nao sair investigando um problema que nao existe.
    expect(r.json.verificacoes[0].detalhe).toContain('SIMULACAO')
  })

  it('a simulacao tambem exige o segredo — 404 sem ele', async () => {
    const r = await api.get('/api/health/vigia?simular=falha')
    expect(r.status).toBe(404)
  })

  it('com o segredo certo, devolve o diagnostico e o codigo que o monitor entende', async () => {
    if (!env.VIGIA_TOKEN) {
      // Sem VIGIA_TOKEN no ambiente a rota fica desligada de proposito. O
      // teste acima ja cobre esse estado; aqui nao ha o que exercitar.
      return
    }
    const r = await api.get('/api/health/vigia', { headers: { 'x-vigia-token': env.VIGIA_TOKEN } })

    // 200 quando saudavel, 503 quando invariante quebrada — e o que faz um
    // monitor de disponibilidade comum virar monitor de regra de negocio.
    expect([200, 503]).toContain(r.status)
    expect(r.json.verificacoes.length).toBe(_paraTeste.VERIFICACOES.length)
    expect(r.status === 200).toBe(r.json.ok)
  })
})

/**
 * O fuso — a falha que deixou o vigia cego sem ninguem notar.
 *
 * As colunas de data sao `timestamp without time zone` e o Prisma grava UTC.
 * O container roda com `TZ=America/Sao_Paulo`, entao `NOW()` volta no fuso de
 * Brasilia. Comparar os dois fazia o Postgres ler a coluna naive como se ela
 * fosse horario local: todo valor gravado parecia TRES HORAS mais novo do que
 * e, e toda tolerancia ganhava 3h de brinde.
 *
 * `posicoes_paradas` era o caso grave. Ela nasceu do defeito de 19/08 — o mapa
 * mostrando anteontem por dois dias — e, com 30 min de tolerancia declarados,
 * so acusava depois de 3h30. Medido contra producao em 21/08/2026: uma marca
 * de 209 min NAO era acusada; a de 211 min era. O corte real ficava em 210.
 *
 * Estes testes prendem a semantica. Se alguem trocar `(NOW() AT TIME ZONE
 * 'UTC')` por `NOW()` achando que limpa a consulta, eles caem aqui em vez de
 * cair em producao — que, neste caso, significaria nao cair em lugar nenhum e
 * a verificacao simplesmente parar de acusar.
 */
describe('vigia — a comparacao de datas respeita o fuso das colunas', () => {
  /** Avalia o predicado do vigia contra uma marca de `minutos` atras. */
  async function acusaComIdadeDe(minutos: number): Promise<boolean> {
    const linhas = await prisma.$queryRaw<Array<{ acusa: boolean }>>`
      SELECT NOT (marca > (NOW() AT TIME ZONE 'UTC') - ('30' || ' minutes')::interval) AS acusa
      FROM (
        SELECT ((NOW() AT TIME ZONE 'UTC') - (${minutos} || ' minutes')::interval)::timestamp AS marca
      ) s
    `
    return Boolean(linhas[0]?.acusa)
  }

  it('posicao dentro da tolerancia nao e acusada', async () => {
    expect(await acusaComIdadeDe(10)).toBe(false)
    expect(await acusaComIdadeDe(_paraTeste.POSICOES_TOLERANCIA_MIN - 1)).toBe(false)
  })

  it('posicao passada da tolerancia E acusada — inclusive na faixa que o desvio engolia', async () => {
    expect(await acusaComIdadeDe(_paraTeste.POSICOES_TOLERANCIA_MIN + 1)).toBe(true)
    // 120 min ficava DENTRO do ponto cego antigo (que ia ate 210). E o caso
    // que da valor ao teste: passava despercebido e agora acusa.
    expect(await acusaComIdadeDe(120)).toBe(true)
    expect(await acusaComIdadeDe(209)).toBe(true)
  })

  it('o desvio de fuso realmente existia — `NOW()` cru erra onde a versao certa acerta', async () => {
    // Guarda contra o teste virar tautologia: se um dia o banco e a aplicacao
    // passarem a concordar de fato, este caso avisa que a protecao acima
    // deixou de estar exercitando alguma coisa.
    const linhas = await prisma.$queryRaw<Array<{ desvio_horas: number }>>`
      SELECT EXTRACT(EPOCH FROM (NOW() - (NOW() AT TIME ZONE 'UTC')))::int / 3600 AS desvio_horas
    `
    const desvio = Number(linhas[0]?.desvio_horas ?? 0)

    if (desvio === 0) return // banco em UTC: nao ha desvio a demonstrar

    const linhasCru = await prisma.$queryRaw<Array<{ acusa: boolean }>>`
      SELECT NOT (marca > NOW() - ('30' || ' minutes')::interval) AS acusa
      FROM (
        SELECT ((NOW() AT TIME ZONE 'UTC') - ('120' || ' minutes')::interval)::timestamp AS marca
      ) s
    `
    // Uma posicao de 2h: a versao antiga dizia que estava tudo bem.
    expect(Boolean(linhasCru[0]?.acusa)).toBe(false)
    expect(await acusaComIdadeDe(120)).toBe(true)
  })
})

/**
 * OS DOIS SILENCIOS QUE O VIGIA PASSOU A ENXERGAR (25/08/2026).
 *
 * Levantados na producao naquele dia: NENHUMA das duas empresas tinha SMTP,
 * `whatsapp_history` estava em ZERO e a fila nunca recebera uma mensagem. O
 * ERP de cobranca nunca falou com um cliente — e nada, em lugar nenhum,
 * acusava isso. Falha de envio nao derruba a operacao que a originou (e nao
 * deve mesmo), entao a ausencia do canal nao produz erro: produz nada.
 *
 * Os testes conferem os dois sentidos de cada verificacao. So o "acusa" nao
 * bastaria: uma contagem que nunca volta a zero seria um alerta permanente, e
 * alerta permanente e ignorado em uma semana.
 */
describe('vigia — os canais de aviso da empresa', () => {
  const checagem = (nome: string) => {
    const v = _paraTeste.VERIFICACOES.find((x) => x.nome === nome)
    if (!v) throw new Error(`verificacao ${nome} sumiu`)
    return v
  }

  /** Empresa do admin de teste. Criada e desfeita dentro de cada caso. */
  const smtpDe = async (dados: Record<string, string>) => {
    const u = await prisma.users.findFirst({
      where: { email: 'admin@rastor.com.br' }, select: { tenant_id: true },
    })
    const agora = new Date()
    return prisma.tenant_integrations.create({
      data: {
        tenant_id: u!.tenant_id!, tipo: 'smtp', status: 'ativo',
        created_at: agora, updated_at: agora, ...dados,
      },
    })
  }

  it('integracao ATIVA sem os campos obrigatorios e acusada', async () => {
    const v = checagem('integracao_ativa_incompleta')
    const antes = await v.contar()

    // `ativo` e escolha de quem cadastrou: nao prova que ha credencial.
    const linha = await smtpDe({})
    try {
      expect(await v.contar()).toBe(antes + 1)
    } finally {
      await prisma.tenant_integrations.delete({ where: { id: linha.id } })
    }
    expect(await v.contar()).toBe(antes)
  })

  it('integracao completa NAO e acusada — senao o alerta viraria ruido', async () => {
    const v = checagem('integracao_ativa_incompleta')
    const antes = await v.contar()

    const linha = await smtpDe({ url: 'smtp.exemplo.invalido:587', usuario: 'u', senha: 'p' })
    try {
      expect(await v.contar()).toBe(antes)
    } finally {
      await prisma.tenant_integrations.delete({ where: { id: linha.id } })
    }
  })

  it('empresa com cliente e sem SMTP e acusada, e configurar faz o alerta sumir', async () => {
    const v = checagem('empresa_sem_smtp')
    const antes = await v.contar()
    // Sem base sobre a qual medir, o resto do caso nao provaria nada.
    expect(antes, 'o seed precisa ter empresa ativa com cliente ativo').toBeGreaterThan(0)

    const linha = await smtpDe({ url: 'smtp.exemplo.invalido:587', usuario: 'u', senha: 'p' })
    try {
      expect(await v.contar()).toBe(antes - 1)
    } finally {
      await prisma.tenant_integrations.delete({ where: { id: linha.id } })
    }
    expect(await v.contar()).toBe(antes)
  })
})


/**
 * RASTREADOR CALADO (27/08/2026).
 *
 * A verificacao nasceu de uma pergunta do dono: "o aviso de instabilidade do
 * rastreador tem relacao com a ignicao?". Nao tinha — mas a pergunta expos que
 * NADA respondia "os aparelhos estao falando?".
 *
 * `posicoes_paradas` parecia cobrir e nao cobria: ela le `updated_at`, que e a
 * hora em que NOS gravamos, e toda rodada regrava as 400 linhas. Medido
 * naquele dia, os 400 `updated_at` cabiam em 53 MILISSEGUNDOS — um rastreador
 * morto ha um mes tinha carimbo tao fresco quanto o que acabou de falar. E,
 * sendo por EMPRESA, um unico veiculo reportando zerava o alerta dos outros
 * 399.
 *
 * Producao no dia: 54 veiculos calados ha mais de 7 dias, 42 deles ha mais de
 * 30 — todos com o vigia verde.
 *
 * Os casos abaixo conferem os DOIS sentidos. So o "acusa" nao bastaria: uma
 * contagem que nunca volta a zero e alerta permanente, e alerta permanente e
 * ignorado em uma semana.
 */
describe('vigia — o rastreador que parou de falar', () => {
  const checagem = () => {
    const v = _paraTeste.VERIFICACOES.find((x) => x.nome === 'rastreador_calado')
    if (!v) throw new Error('verificacao rastreador_calado sumiu')
    return v
  }

  const MARCA = 'TESTE_CALADO'
  let tenantId: bigint
  let vehicleId: bigint

  /** Dias atras, como a coluna naive guarda (UTC). */
  const diasAtras = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000)

  beforeAll(async () => {
    const sufixo = String(Date.now()).slice(-8)
    const agora = new Date()
    const t = await prisma.tenants.create({
      data: {
        empresa_nome: `${MARCA} ${sufixo}`,
        cnpj: `94.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-94`,
        email: `calado.${sufixo}@calado-teste.local`,
        status: 'ativo', plano: 'basico', modo_operacao: 'api',
        created_at: agora, updated_at: agora,
      },
    })
    tenantId = t.id

    const v = await prisma.vehicles.create({
      data: {
        tenant_id: tenantId, placa: `CAL${sufixo.slice(0, 4)}`, marca: MARCA,
        modelo: 'TESTE', status: 'ativo', created_at: agora, updated_at: agora,
      },
    })
    vehicleId = v.id
  })

  afterAll(async () => {
    await prisma.last_positions.deleteMany({ where: { tenant_id: tenantId } })
    await prisma.vehicles.deleteMany({ where: { tenant_id: tenantId } })
    await prisma.tenants.deleteMany({ where: { id: tenantId } })
  })

  /** Poe UMA posicao com a idade pedida e devolve quanto a verificacao conta. */
  async function comPosicaoDe(dias: number | null): Promise<number> {
    const agora = new Date()
    await prisma.last_positions.deleteMany({ where: { tenant_id: tenantId } })
    await prisma.last_positions.create({
      data: {
        tenant_id: tenantId, vehicle_id: vehicleId,
        latitude: -22.13, longitude: -51.43,
        // `updated_at` SEMPRE fresco, de proposito: e assim que a producao
        // fica, e e o que faz `posicoes_paradas` ficar cega. Se a verificacao
        // olhasse esta coluna, todo caso abaixo devolveria zero.
        data_hora: dias === null ? null : diasAtras(dias),
        created_at: agora, updated_at: agora,
      },
    })
    return checagem().contar()
  }

  it('aparelho que falou ontem nao e acusado', async () => {
    expect(await comPosicaoDe(1)).toBe(0)
  })

  it('dentro dos 7 dias nao e acusado — frota parada no fim de semana e normal', async () => {
    expect(await comPosicaoDe(_paraTeste.RASTREADORES_CALADOS_DIAS - 1)).toBe(0)
  })

  it('passado o limite, E acusado', async () => {
    expect(await comPosicaoDe(_paraTeste.RASTREADORES_CALADOS_DIAS + 1)).toBe(1)
    expect(await comPosicaoDe(30)).toBe(1)
  })

  it('posicao SEM data de aparelho conta como calada', async () => {
    // Linha que nao diz quando reportou nao prova frescor nenhum. Tratar como
    // recente seria deixar o pior caso passar por ser o mais vazio.
    expect(await comPosicaoDe(null)).toBe(1)
  })

  it('veiculo INATIVO nao e acusado — foi o cruzamento que o dono pediu', async () => {
    // Equipamento retirado, contrato encerrado ou veiculo vendido param de
    // reportar de proposito. Sem este filtro, cada baixa viraria um alerta
    // permanente e a lista so cresceria.
    expect(await comPosicaoDe(30)).toBe(1)
    await prisma.vehicles.update({ where: { id: vehicleId }, data: { status: 'inativo' } })
    try {
      expect(await checagem().contar()).toBe(0)
    } finally {
      await prisma.vehicles.update({ where: { id: vehicleId }, data: { status: 'ativo' } })
    }
    expect(await checagem().contar()).toBe(1)
  })

  it('empresa em modo MANUAL nao e acusada — nao ha plataforma alimentando', async () => {
    expect(await comPosicaoDe(30)).toBe(1)
    await prisma.tenants.update({ where: { id: tenantId }, data: { modo_operacao: 'manual' } })
    try {
      expect(await checagem().contar()).toBe(0)
    } finally {
      await prisma.tenants.update({ where: { id: tenantId }, data: { modo_operacao: 'api' } })
    }
    expect(await checagem().contar()).toBe(1)
  })

  it('empresa SUSPENSA nao e acusada — ela deixou de ser sincronizada', async () => {
    // Alerta que nunca zera leva os outros para o lixo junto.
    expect(await comPosicaoDe(30)).toBe(1)
    await prisma.tenants.update({ where: { id: tenantId }, data: { status: 'suspenso' } })
    try {
      expect(await checagem().contar()).toBe(0)
    } finally {
      await prisma.tenants.update({ where: { id: tenantId }, data: { status: 'ativo' } })
    }
    expect(await checagem().contar()).toBe(1)
  })

  it('a verificacao nao le updated_at — a coluna que a deixaria cega', async () => {
    // Guarda contra a regressao mais provavel: alguem "corrigir" data_hora
    // para updated_at achando que e a mesma coisa. Com updated_at fresco em
    // TODAS as linhas (como a producao fica), a contagem cairia para zero.
    const n = await comPosicaoDe(30)
    const linha = await prisma.last_positions.findFirstOrThrow({ where: { tenant_id: tenantId } })
    const idadeDoCarimbo = Date.now() - (linha.updated_at?.getTime() ?? 0)
    expect(idadeDoCarimbo, 'updated_at precisa estar fresco para o caso valer').toBeLessThan(10 * 60 * 1000)
    expect(n, 'acusou mesmo com updated_at recente').toBe(1)
  })
})


/**
 * AVISO TAMBEM PRECISA CHEGAR (27/08/2026).
 *
 * `avisarSePreciso` filtrava por `gravidade === 'critico'` antes de decidir a
 * quem contar. Verificacao `aviso` nao chegava a NINGUEM: nao ha tela que
 * mostre o vigia, o log some no primeiro `docker compose down -v`, e
 * `GET /health/vigia` exige segredo e existe para monitor externo, que so
 * olha o 503 — movido por `critico`.
 *
 * Quatro verificacoes ficavam mudas por isso, cada uma com um "o que fazer"
 * no `detalhe` que nunca alcancou quem faria. Descoberto ao entregar
 * `rastreador_calado`, que nasceu com o mesmo destino: media 54 em producao,
 * aparecia na rota de saude, e o dono da frota nao era avisado.
 *
 * O que estes casos travam e a SEPARACAO. Entregar tudo pelo mesmo canal so
 * e correto enquanto der para distinguir urgencia de lembrete — senao a
 * primeira semana de avisos ensina a ler invariante quebrada com a mesma
 * pressa de um certificado vencendo em 30 dias.
 */
describe('vigia — o titulo separa urgencia de lembrete', () => {
  const v = (nome: string, gravidade: 'critico' | 'aviso'): ResultadoDaVerificacao =>
    ({ nome, gravidade, ok: false, valor: 1, detalhe: 'x' })

  it('so avisos: o titulo NAO fala em invariante quebrada', () => {
    const t = _paraTeste.tituloDoAviso([v('rastreador_calado', 'aviso')])
    expect(t).toContain('1 aviso(s)')
    expect(t).not.toContain('invariante')
  })

  it('so criticos: o titulo NAO fala em aviso', () => {
    const t = _paraTeste.tituloDoAviso([v('fila_whatsapp_travada', 'critico')])
    expect(t).toContain('1 invariante(s) quebrada(s)')
    expect(t).not.toContain('aviso')
  })

  it('misto: o titulo conta os dois, sem somar num numero so', () => {
    // Somar diria "3 problemas" e esconderia que UM deles precisa de alguem
    // agora. O numero junto e o que faz a mensagem ser lida errado.
    const t = _paraTeste.tituloDoAviso([
      v('fila_whatsapp_travada', 'critico'),
      v('rastreador_calado', 'aviso'),
      v('empresa_sem_smtp', 'aviso'),
    ])
    expect(t).toContain('1 invariante(s) quebrada(s)')
    expect(t).toContain('2 aviso(s)')
    expect(t).not.toContain('3')
  })

  it('a gravidade sai em CADA linha da mensagem, e nao so no titulo', () => {
    const texto = _paraTeste.montarMensagem(
      { ok: false, criticos_quebrados: 1, avisos: 1, verificado_em: 'agora', verificacoes: [] },
      [v('fila_whatsapp_travada', 'critico'), v('rastreador_calado', 'aviso')]
    )
    expect(texto).toContain('[critico] fila_whatsapp_travada')
    expect(texto).toContain('[aviso] rastreador_calado')
  })

  it('a decisao enxerga aviso — era o filtro que deixava quatro mudas', () => {
    // Guarda contra a regressao exata: alguem repor `&& v.gravidade ===
    // 'critico'` no filtro de `avisarSePreciso`. Sem este caso, o defeito
    // volta e a suite continua verde, porque nenhum outro teste olha para
    // uma verificacao de gravidade `aviso` sendo escolhida para envio.
    // Le o CODIGO, sem comentarios: o texto do filtro antigo aparece na
    // prosa que explica por que ele saiu, e uma guarda que casa com a propria
    // explicacao nasceria reprovando.
    const fonte = codigoDe('src/workers/vigia.ts')
    // So o CORPO de quem decide a quem contar. `vigiar()` tambem filtra por
    // gravidade, para contar criticos e avisos separado — aquilo e legitimo e
    // e o que move o 503. Olhar o arquivo inteiro casaria com ele e a guarda
    // nasceria reprovando o codigo certo.
    const ini = fonte.indexOf('async function avisarSePreciso')
    const fim = fonte.indexOf('export function ultimoDiagnostico')
    expect(ini, 'avisarSePreciso sumiu').toBeGreaterThan(-1)
    expect(fim, 'a ancora do fim sumiu').toBeGreaterThan(ini)
    const decisao = fonte.slice(ini, fim)

    expect(decisao).toContain('filter((v) => !v.ok)')
    expect(decisao, 'o filtro voltou a descartar aviso').not.toMatch(
      /!v\.ok\s*&&\s*v\.gravidade\s*===\s*'critico'/
    )
  })
})
