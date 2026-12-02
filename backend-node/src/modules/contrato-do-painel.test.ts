import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { itensDa } from '../test-support/contrato-crud.js'
import { prisma } from '../config/database.js'
import { iniciarAgendador, pararAgendador } from '../workers/agendador.js'

/**
 * O CONTRATO ENTRE A API E O PAINEL.
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 * O painel le um campo, a API para de mandar (ou nunca mandou), e **os dois
 * continuam funcionando**. Nada quebra, nada estoura, nenhum teste falha: a
 * tela so passa a mostrar o valor padrao, que costuma ser plausivel. E o pior
 * tipo de defeito, porque parece resposta.
 *
 * Ja aconteceu TRES vezes neste sistema:
 *
 *  1. `me.tenant` nunca foi devolvido pelo `/auth/me`. A tela de Integracoes
 *     mostrava a Plataforma de Rastreamento como **manual** para uma empresa
 *     em modo API — `manual` e o ultimo galho do fallback quando nao ha dado.
 *  2. O mesmo `me.tenant`: o botao "Excluir Banco + Plataforma API" ficou no
 *     `useState('manual')` inicial e **nunca apareceu para ninguem**.
 *  3. `meta.current_page` sumiu quando o backend PHP virou Node. O painel
 *     fazia `setPage(undefined + 1)` = NaN, e TODAS as telas paginadas
 *     ficavam presas na primeira pagina. Ver o comentario em
 *     `core/response.ts`.
 *
 * O backend tem centenas de testes e nenhum pegou nada disso, porque todos
 * verificam o que a API DEVOLVE — e o contrato so existia na cabeca de quem
 * escreveu as duas pontas.
 *
 * ─── O que se verifica, e o que NAO ───────────────────────────────────
 * **Presenca da chave, nao o valor.** `api_plataforma: null` esta certo: a
 * empresa pode nao ter plataforma. O que quebra a tela e a chave NAO EXISTIR,
 * porque ai `?.` devolve undefined e o codigo cai no fallback.
 *
 * O limite, dito na cara: esta lista e mantida a mao. Ela pega quando a API
 * PARA de mandar um campo; nao pega quando o painel COMECA a ler um campo
 * novo sem ninguem acrescentar aqui. Quem adicionar leitura no frontend
 * acrescenta a linha — e o comentario `lidoPor` existe para achar o lugar.
 *
 * ─── Como usar quando falhar ──────────────────────────────────────────
 * A mensagem diz a rota, o caminho que sumiu e QUAL ARQUIVO do painel quebra.
 * Ou a API volta a mandar o campo, ou o painel para de ler — as duas coisas
 * sao decisao, e nenhuma delas deve ser descoberta pelo cliente.
 */

let api: ApiDeTeste
let tenantId: number

/** Marca a integracao criada aqui, para a limpeza nao levar outra junto. */
const TIPO_DE_TESTE = 'contrato_painel'

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()

  // O agendador NAO sobe em teste — so `server.ts` o inicia, para as suites
  // nao ganharem timers disparando em segundo plano. Sem ele,
  // `/automations/workers` devolveria lista vazia e o contrato ficaria sem
  // verificar nada.
  //
  // Sobe e para em seguida: `iniciarAgendador` monta os jobs e so entao cria
  // o `setInterval`, que tem tick de 10s; `pararAgendador` o cancela antes do
  // primeiro disparo. Os jobs ficam montados para a rota listar, e nenhum
  // deles chega a executar.
  await iniciarAgendador()
  pararAgendador()

  // Uma integracao de verdade, para o contrato dos itens ter o que conferir.
  await prisma.tenant_integrations.create({
    data: {
      tenant_id: BigInt(tenantId),
      tipo: TIPO_DE_TESTE,
      url: 'https://exemplo.invalido',
      status: 'inativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
})

afterAll(async () => {
  await prisma.tenant_integrations.deleteMany({
    where: { tenant_id: BigInt(tenantId), tipo: TIPO_DE_TESTE },
  })
  pararAgendador()
  await api.encerrar()
})

/** Caminho em ponto existe no objeto? Presenca, nao valor. */
function temCaminho(alvo: unknown, caminho: string): boolean {
  let atual: unknown = alvo
  for (const parte of caminho.split('.')) {
    if (atual === null || typeof atual !== 'object') return false
    if (!(parte in (atual as Record<string, unknown>))) return false
    atual = (atual as Record<string, unknown>)[parte]
  }
  return true
}

interface Contrato {
  /** Rota exatamente como o painel chama. */
  rota: string
  /** Onde o painel consome. Vai na mensagem de falha. */
  lidoPor: string
  /** Caminhos exigidos no envelope (a partir da raiz do JSON). */
  campos?: string[]
  /** Caminhos exigidos em CADA item de uma listagem. */
  camposDoItem?: string[]
}

const CONTRATOS: Contrato[] = [
  {
    rota: '/api/auth/me',
    lidoPor: 'AuthContext.jsx, Sidebar.jsx, Topbar.jsx, Integrations.jsx, Vehicles.jsx',
    campos: [
      // O painel inteiro decide menu e permissao por isto.
      'data.perfil',
      'data.nome',
      'data.email',
      'data.tenant_id',
      // Topbar e Sidebar.
      'data.tenant_nome',
      'data.tenant_logo_url',
      // Vehicles.jsx e Integrations.jsx. Os dois defeitos de 21/08 moraram aqui.
      'data.modo_operacao',
      'data.tenant',
      'data.tenant.modo_operacao',
      'data.tenant.api_plataforma',
      'data.tenant.api_url',
    ],
  },
  {
    rota: '/api/dashboard',
    lidoPor: 'Dashboard.jsx — os cartoes de KPI',
    campos: [
      'data.veiculos_ativos',
      'data.instalacoes_mes',
      'data.instaladores_ativos',
      'data.vendedores_ativos',
      'data.tickets_abertos',
    ],
  },
  {
    rota: '/api/automations/workers',
    lidoPor: 'Sync.jsx — a lista "O que sincroniza sozinho"',
    camposDoItem: ['nome', 'ligado', 'agendamento', 'ultima_execucao', 'ultimo_erro'],
  },
  {
    rota: '/api/integrations',
    lidoPor: 'Integrations.jsx — os cartoes de WhatsApp, SMTP, SMS e Pagamento',
    // `usuario` entrou em 21/08 junto com os cartoes de SMTP e SMS, que
    // passaram a ler a mesma fonte que os servicos leem.
    camposDoItem: ['id', 'tipo', 'url', 'usuario', 'session_id', 'config_extra', 'status'],
  },
  {
    rota: '/api/clients',
    lidoPor: 'useCrud.js — a paginacao de TODAS as telas de listagem',
    campos: [
      'data',
      'meta.total',
      'meta.page',
      // `current_page` e o nome que o painel usa nos botoes. Perde-lo trava
      // todas as listagens na primeira pagina, sem erro nenhum.
      'meta.current_page',
      'meta.per_page',
    ],
  },
  {
    rota: '/api/vehicles',
    lidoPor: 'useCrud.js + Vehicles.jsx',
    campos: ['data', 'meta.current_page', 'meta.per_page', 'meta.total'],
  },
]

describe('contrato entre a API e o painel', () => {
  for (const contrato of CONTRATOS) {
    it(`${contrato.rota} devolve o que a tela le`, async () => {
      const r = await api.get(contrato.rota)
      expect(r.status, `${contrato.rota} nao respondeu 200`).toBe(200)

      for (const caminho of contrato.campos ?? []) {
        expect(
          temCaminho(r.json, caminho),
          `A API parou de mandar "${caminho}" em ${contrato.rota}.\n` +
            `Quem quebra: ${contrato.lidoPor}.\n` +
            `Nao ha erro em tela: o campo vira undefined e o painel cai no valor padrao.`
        ).toBe(true)
      }

      if (contrato.camposDoItem) {
        const itens = itensDa(r.json)
        // Lista vazia NAO passa calada: um contrato verificado sobre zero
        // itens e teatro — parece coberto e nao cobre nada.
        expect(
          itens.length,
          `${contrato.rota} devolveu lista vazia; sem item nao da para conferir o contrato. ` +
            `Semear ao menos um registro.`
        ).toBeGreaterThan(0)

        for (const caminho of contrato.camposDoItem) {
          expect(
            temCaminho(itens[0], caminho),
            `Os itens de ${contrato.rota} nao trazem mais "${caminho}".\n` +
              `Quem quebra: ${contrato.lidoPor}.`
          ).toBe(true)
        }
      }
    })
  }

  it('/api/sync/status devolve o formato do MODO em que a empresa esta', async () => {
    // A resposta muda de forma conforme o modo, e o painel trata os dois:
    // `if (!status || status.modo === 'manual')`. Verificar so um lado deixaria
    // metade do contrato sem cobertura.
    const r = await api.get('/api/sync/status')
    expect(r.status).toBe(200)

    const dados = r.json.data as Record<string, unknown>
    expect(temCaminho(dados, 'modo'), 'sync/status sem `modo` — Sync.jsx decide a tela inteira por ele').toBe(true)

    if (dados.modo === 'manual') {
      expect(temCaminho(dados, 'message'), 'no modo manual a tela mostra `message`').toBe(true)
      return
    }

    for (const campo of ['plataforma', 'url', 'porta', 'ultima_sync', 'connected', 'counts.vehicles', 'counts.clients', 'counts.devices']) {
      expect(
        temCaminho(dados, campo),
        `sync/status (modo api) parou de mandar "${campo}" — Sync.jsx mostra isso nos cartoes.`
      ).toBe(true)
    }
  })

  it('a paginacao aceita o parametro que o painel envia', async () => {
    // `useCrud.js` manda `page` e `per_page`. Se a API ignorasse, a lista
    // ficaria identica em toda pagina — sem erro nenhum, de novo.
    const r = await api.get('/api/clients?page=1&per_page=5')
    expect(r.status).toBe(200)
    expect(itensDa(r.json).length).toBeLessThanOrEqual(5)
    expect(r.json.meta.per_page).toBe(5)
    expect(r.json.meta.current_page).toBe(1)
  })
})
