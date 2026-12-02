import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  TIPOS_DE_SERVICO, CHAVES_DE_TIPO, EFEITO,
  tipoDaOrdem, efeitoNaAtivacao, exigeMontagem,
} from './tipo-de-servico.catalogo.js'

/**
 * O tipo da ordem, e o que ele faz com a cobranca.
 *
 * ─── O que estes testes protegem ──────────────────────────────────────
 *
 * 1. **A troca de equipamento HERDA a data original.** Era o defeito mais caro
 *    dos tres, e ninguem tinha olhado: `device_assignments` nasce sem
 *    `ativado_em`, `faturas-recorrentes` cobra por
 *    `status='ativo' AND ativado_em IS NOT NULL`, e `troca_equipamento` nao
 *    continha "instala". Resultado: trocar o rastreador de uma placa que
 *    pagava a fazia SUMIR do faturamento — sem erro, sem alerta.
 *
 *    E herdar nao e o mesmo que ativar hoje: gravar a data de hoje reiniciaria
 *    a vigencia do contrato (clausula 13.1) e cobraria pro rata de novo (12.2)
 *    de um cliente cujo servico nunca parou.
 *
 * 2. **A migracao existe e ativa.** Ela nao estava no enum da rota nem no
 *    `select` da tela: era impossivel de registrar, e o operador ia para
 *    "manutencao", que nao ativa.
 *
 * 3. **As tres listas nao divergem.** Catalogo, `z.enum` da rota e `select` da
 *    tela precisam casar — foi exatamente por serem independentes que a
 *    migracao conseguiu faltar em duas ao mesmo tempo.
 */

const prismaFalso = {
  device_assignments: { findFirst: vi.fn(), update: vi.fn() },
}
vi.mock('../../config/database.js', () => ({ prisma: prismaFalso }))
vi.mock('../../utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const { ativarPelaConclusaoDaOs } = await import('./ativacao-comercial.js')

const TENANT = 2n
const HOJE = new Date('2026-08-27T12:00:00Z')
const ATIVADA_EM = new Date('2026-03-10T09:00:00Z')
const os = (tipo: string) => ({ id: 77n, tipo_servico: tipo, vehicle_id: 500n })

beforeEach(() => {
  vi.clearAllMocks()
  prismaFalso.device_assignments.findFirst.mockReset()
  prismaFalso.device_assignments.update.mockReset().mockResolvedValue({ id: 9n })
})

describe('troca de equipamento', () => {
  /**
   * A montagem nova entra com `ativado_em` nulo; a antiga saiu levando a data.
   * Sem herdar, a placa fica ativa e invisivel para o faturamento.
   */
  it('herda a data original em vez de gravar hoje', async () => {
    prismaFalso.device_assignments.findFirst
      // a montagem nova, sem data
      .mockResolvedValueOnce({ id: 9n, ativado_em: null })
      // a primeira ativacao do veiculo, na montagem antiga ja removida
      .mockResolvedValueOnce({ ativado_em: ATIVADA_EM })

    const r = await ativarPelaConclusaoDaOs(TENANT, os('troca_equipamento'), HOJE)

    expect(r.status).toBe('ativacao_herdada')
    const gravado = prismaFalso.device_assignments.update.mock.calls[0]![0] as {
      data: { ativado_em: Date }
    }
    expect(
      gravado.data.ativado_em,
      'gravar hoje reiniciaria a vigencia do contrato e cobraria pro rata de novo'
    ).toBe(ATIVADA_EM)
  })

  it('a placa trocada continua faturavel — ativado_em deixa de ser nulo', async () => {
    prismaFalso.device_assignments.findFirst
      .mockResolvedValueOnce({ id: 9n, ativado_em: null })
      .mockResolvedValueOnce({ ativado_em: ATIVADA_EM })

    await ativarPelaConclusaoDaOs(TENANT, os('troca_equipamento'), HOJE)

    const gravado = prismaFalso.device_assignments.update.mock.calls[0]![0] as {
      data: { ativado_em: Date | null }
    }
    // `faturas-recorrentes` cobra por status='ativo' AND ativado_em IS NOT NULL.
    // Antes desta correcao a montagem nova ficava com nulo e a placa sumia.
    expect(gravado.data.ativado_em).not.toBeNull()
  })

  /**
   * O caso das 57 montagens que a v6.8.14 deixou sem data de proposito.
   * Inventar uma aqui seria escolher no escuro quanto o cliente paga.
   */
  it('em placa que NUNCA foi ativada, nao inventa data', async () => {
    prismaFalso.device_assignments.findFirst
      .mockResolvedValueOnce({ id: 9n, ativado_em: null })
      .mockResolvedValueOnce(null)

    const r = await ativarPelaConclusaoDaOs(TENANT, os('troca_equipamento'), HOJE)

    expect(r.status).toBe('sem_ativacao_anterior')
    expect(prismaFalso.device_assignments.update).not.toHaveBeenCalled()
  })
})

describe('migracao', () => {
  it('ativa com a data de hoje — e o inicio da NOSSA prestacao', async () => {
    prismaFalso.device_assignments.findFirst.mockResolvedValue({ id: 9n, ativado_em: null })

    const r = await ativarPelaConclusaoDaOs(TENANT, os('migracao'), HOJE)

    expect(r.status).toBe('ativada')
    const gravado = prismaFalso.device_assignments.update.mock.calls[0]![0] as {
      data: { ativado_em: Date }
    }
    expect(gravado.data.ativado_em).toBe(HOJE)
  })
})

describe('o catalogo e as listas que dependem dele', () => {
  it('migracao esta no catalogo, e ativa', () => {
    const migracao = TIPOS_DE_SERVICO.find((t) => t.chave === 'migracao')
    expect(migracao, 'sem ela a OS de migracao e impossivel de registrar').toBeDefined()
    expect(migracao!.efeito).toBe(EFEITO.NOVA)
  })

  it('todo tipo declara um efeito conhecido', () => {
    const validos = Object.values(EFEITO)
    for (const t of TIPOS_DE_SERVICO) {
      expect(validos, `${t.chave} tem efeito fora do catalogo`).toContain(t.efeito)
    }
  })

  it('nenhuma chave repetida', () => {
    expect(new Set(CHAVES_DE_TIPO).size).toBe(CHAVES_DE_TIPO.length)
  })

  it('so quem MOVE equipamento exige montagem', () => {
    // Exigir montagem numa manutencao ou vistoria travaria OS legitima; nao
    // exigir numa instalacao deixaria a placa sem data de ativacao.
    const exigem = TIPOS_DE_SERVICO.filter((t) => t.exigeMontagem).map((t) => t.chave)
    expect(exigem.sort()).toEqual(['instalacao', 'troca_equipamento'])
  })

  it('toda chave do catalogo e reconhecida por ela mesma', () => {
    // Sem isto, uma chave escrita com typo no catalogo passaria pelo `z.enum`
    // (que sai daqui) e depois nao seria reconhecida pela deteccao por trecho —
    // gravando ordem que nunca ativa.
    for (const t of TIPOS_DE_SERVICO) {
      expect(tipoDaOrdem(t.chave)?.chave, `${t.chave} nao se reconhece`).toBe(t.chave)
    }
  })

  /**
   * A guarda que impede o defeito original de voltar: a lista da tela e a do
   * `z.enum` eram copias independentes, e `migracao` faltava nas duas.
   */
  it('a rota deriva a lista do catalogo, e nao de uma copia', () => {
    const aqui = path.dirname(fileURLToPath(import.meta.url))
    const fonte = fs.readFileSync(path.join(aqui, 'service-orders.controller.ts'), 'utf8')

    expect(
      fonte,
      'o z.enum voltou a ser uma lista escrita a mao: e assim que um tipo novo ' +
      'entra no catalogo e continua sendo recusado pela rota'
    ).toContain('z.enum(CHAVES_DE_TIPO')
  })

  /**
   * A rota de tipos vem ANTES de `/service-orders/:id`.
   *
   * Registrada depois, o Express casa `tipos` como se fosse um id de ordem e a
   * chamada cai em `show`. Aconteceu no primeiro deploy de 27/08/2026, e o
   * sintoma engana: sem token a rota responde 401 — parece existir e funcionar
   * —, mas com token a tela nunca recebia a lista e caia na reserva de dois
   * itens, sem erro visivel. Foi preciso abrir o `select` em producao para ver.
   *
   * ─── O que conta como "/:id", e o que nao conta ──────────────────────
   *
   * So os HANDLERS (`.get('/service-orders/:id'`). O `router.use` de escopo do
   * tecnico (26/09/2026) tambem e registrado em `/service-orders/:id`, e vem
   * la em cima — mas ele nao responde nada: `idDoCaminho`, em
   * `core/escopo-do-dono.ts`, so age em id NUMERICO e deixa `tipos` seguir.
   * A primeira versao desta guarda procurava a string do caminho solta, achava
   * esse `use` e reprovava um arquivo correto. Guarda que aponta para o lugar
   * errado gasta o mesmo tempo de quem vai investigar, e ensina a ignora-la.
   */
  it('a rota de tipos e registrada antes do handler de /:id', () => {
    const aqui = path.dirname(fileURLToPath(import.meta.url))
    const fonte = fs.readFileSync(path.join(aqui, 'service-orders.routes.ts'), 'utf8')

    const tipos = fonte.indexOf(".get('/service-orders/tipos'")
    const porId = fonte.indexOf(".get('/service-orders/:id'")

    // Os dois `toBeGreaterThan(-1)` provam o EXTRATOR, e nao so a ordem: sem
    // eles, renomear a rota faria os dois `indexOf` devolverem -1 e a
    // comparacao passaria verde com as duas rotas inexistentes.
    expect(tipos, 'a rota de tipos sumiu, ou deixou de ser registrada com .get(').toBeGreaterThan(-1)
    expect(porId, 'a rota por id sumiu, ou deixou de ser registrada com .get(').toBeGreaterThan(-1)
    expect(
      tipos,
      'a rota de tipos ficou DEPOIS de /:id: o Express vai casar "tipos" como id ' +
      'de ordem, a tela cai na reserva, e nada denuncia — sem token a rota ainda ' +
      'responde 401, como se estivesse certa.'
    ).toBeLessThan(porId)
  })

  it('a tela NAO carrega uma lista propria de tipos como autoridade', () => {
    const painel = path.resolve(
      fileURLToPath(import.meta.url), '../../../../../frontend/src/pages/ServiceOrders.jsx'
    )
    const fonte = fs.readFileSync(painel, 'utf8')

    // Ela busca do catalogo. A reserva local existe para o select nao nascer
    // vazio, e por isso nao declara `efeito` — nunca deve parecer autoridade
    // sobre cobranca.
    expect(fonte, 'a tela parou de ler o catalogo da API').toContain("api.get('/service-orders/tipos')")
    const reserva = /const TIPOS_RESERVA = \[[\s\S]*?\]/.exec(fonte)?.[0] ?? ''
    expect(reserva, 'a reserva ganhou `efeito` e virou autoridade sobre cobranca').not.toContain('efeito')
  })
})

describe('texto livre antigo continua reconhecido', () => {
  /**
   * A coluna e VarChar(50) e sempre foi. Ordem criada antes do enum, importada
   * ou gravada fora da rota tem texto solto — e precisa continuar ativando.
   */
  it.each([
    ['Instalação inicial', 'instalacao'],
    ['INSTALACAO', 'instalacao'],
    ['Migração de base', 'migracao'],
    ['troca de equipamento com instalacao', 'troca_equipamento'],
    ['desinstalacao', 'retirada'],
  ])('%s -> %s', (texto, chave) => {
    expect(tipoDaOrdem(texto)?.chave).toBe(chave)
  })

  /**
   * "instalacao/migracao" cai em INSTALACAO, o caso mais rigoroso: os dois tem
   * o mesmo efeito na cobranca, mas a instalacao exige montagem e a migracao
   * nao. Barrar de mais e melhor que deixar passar placa sem equipamento.
   */
  it('instalacao/migracao exige montagem', () => {
    expect(efeitoNaAtivacao('instalacao/migracao')).toBe(EFEITO.NOVA)
    expect(exigeMontagem('instalacao/migracao')).toBe(true)
  })
})
