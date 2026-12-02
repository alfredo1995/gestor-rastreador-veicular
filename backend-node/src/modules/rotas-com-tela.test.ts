import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * O CONTRATO DE ROTAS ENTRE A API E O PAINEL — NAS DUAS DIRECOES.
 *
 * ─── Direcao A: rota da API que ninguem chama ─────────────────────────
 * Rota escrita, testada, publicada — e nenhuma tela a usa. O sintoma e o pior
 * possivel: **nao ha sintoma.** A suite fica verde, o deploy sobe, a rota
 * responde 200 para quem souber monta-la, e o operador nao descobre que a
 * funcionalidade existe. Do lado de dentro parece entregue; do lado de fora
 * nunca foi. Aconteceu com a assinatura de contrato (v4.3 → 25/08/2026), com
 * Cobrancas (v6.6.0 → v6.6.1) e com a LGPD (24/08 → 25/08).
 *
 * ─── Direcao B: tela que chama rota inexistente ───────────────────────
 * O espelho, e mais barato de errar: alguem renomeia a rota, ou escreve o
 * caminho de cabeca, e o botao passa a mandar a requisicao para o vazio.
 * Depois da autenticacao o Express devolve 404, o `catch` da tela engole, e o
 * clique nao faz nada — sem erro visivel.
 *
 * Achado assim, em 25/08/2026: `Notifications.jsx` chamava
 * `PUT /notifications/{id}` e o backend so tem `POST /notifications/{id}/read`.
 * **Marcar notificacao como lida nunca funcionou**, desde que a tela existe.
 *
 * ─── Por que a primeira versao desta guarda nao servia ────────────────
 * Ela comparava PREFIXO (`/clients`), entao qualquer sub-rota nova de um
 * modulo que ja tem tela passava batido — e era ai que estavam as 46 orfas.
 * E procurava por texto solto, o que a fazia casar com o `path` do menu:
 * media "o menu tem um item", nao "alguem chama a rota".
 *
 * Agora compara CAMINHO INTEIRO, segmento a segmento, e entende o hook
 * generico (`useCrud('/plans')` cobre `/plans` e `/plans/:id`) — sem isso o
 * ruido seria de 98 falsas orfas e a guarda seria desligada na primeira
 * semana.
 *
 * ─── Como usar quando falhar ──────────────────────────────────────────
 * Direcao A: ou nasce a tela, ou a rota morre, ou entra em `SEM_TELA_AINDA`
 * com o motivo. Direcao B: ou a rota nasce, ou a tela para de chama-la. As
 * quatro sao decisao; o que nao pode e o silencio.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_BACKEND = path.resolve(AQUI, '../..')
const MODULOS = path.join(RAIZ_BACKEND, 'src', 'modules')
const RAIZ_REPO = path.resolve(RAIZ_BACKEND, '..')
const FRONTEND = path.join(RAIZ_REPO, 'frontend', 'src')
const MOBILE = path.join(RAIZ_REPO, 'mobile', 'src')

/**
 * Rotas que nao sao chamadas por tela nenhuma, com o motivo e a data.
 *
 * Nao e lista de perdao: e a lista de trabalho, e cada linha tem de dizer o
 * que se decidiu. Existe pelo mesmo motivo da `SEM_DADO_PESSOAL` do
 * levantamento de privacidade — sem ela, o jeito mais facil de calar o alerta
 * seria afrouxar o detector, e ai a proxima orfa passaria junto.
 */
const SEM_TELA_AINDA: Record<string, string> = {
  // ── Geocercas: a TELA saiu em 18/09/2026, por decisao do dono ──
  //
  // Nao e "falta fazer": e que a cerca NAO E DAQUI. Quem dispara o alerta e a
  // plataforma (TrackMax/Traccar), que mantem os proprios vinculos
  // aparelho -> cerca; os eventos chegam prontos em `tracking_events`. O
  // cadastro do RASTOR nunca chegava ate la — `geofence_vehicles` era lido e
  // escrito so pela propria tela de CRUD, e nenhuma automacao, notificacao ou
  // regra o consultava (medido em 31/08/2026, ver `geofences.espelho.ts`).
  //
  // Uma tela que cadastra cerca sem cercar nada promete vigilancia que nao
  // existe — e o operador so descobre quando o alerta que ele esperava nao
  // chega. As rotas FICAM: `geofences.espelho.ts` e a sincronizacao leem a
  // tabela para conferir os dois lados, e apagar a API seria decidir tambem
  // isso. O que saiu foi a promessa na tela.
  'GET /geofences': 'cerca e da plataforma; a tela saiu em 18/09/2026 e a API fica para o espelho de conferencia',
  'POST /geofences': 'cerca se cadastra na plataforma, que e quem dispara o alerta',
  'GET /geofences/:id': 'sem tela desde 18/09/2026 — ver o bloco acima',
  'PUT /geofences/:id': 'editar aqui nunca chegou na plataforma; cerca se edita la',
  'DELETE /geofences/:id': 'sem tela desde 18/09/2026 — ver o bloco acima',
  'POST /geofences/:id/vehicles': 'o vinculo que vale e o da plataforma; este era espelho sem leitor',
  'DELETE /geofences/:id/vehicles': 'o vinculo que vale e o da plataforma; este era espelho sem leitor',

  // ── Privacidade: a TELA saiu em 26/09/2026, por decisao do dono ──
  //
  // As rotas de LGPD FICAM: e a capacidade de responder a um pedido de
  // titular (acesso, portabilidade, eliminacao) dentro do prazo legal, e
  // apaga-las seria decidir tambem que a empresa nao atende mais esse pedido.
  // Hoje so por `curl`, que e exatamente o que a tela de 25/08 veio resolver —
  // se o pedido de titular voltar a acontecer, a tela volta.
  'GET /privacidade/catalogo': 'tela de Privacidade saiu do menu em 26/09/2026; a API de LGPD fica',
  'GET /privacidade/titular/:clientId': 'sem tela desde 26/09/2026 — ver o bloco acima',
  'POST /privacidade/titular/:clientId/eliminar': 'sem tela desde 26/09/2026 — ver o bloco acima',

  // ── Segundo fator: a TELA saiu em 26/09/2026, por decisao do dono ──
  //
  // Minha Conta passou a mostrar a contratacao da empresa (plano, modulos
  // ativos e "quero ativar"), e o dono pediu o segundo fator fora dela. As
  // rotas FICAM: o login continua pedindo o codigo a quem ja o tinha ligado
  // (`POST /auth/login/2fa`), e apagar a API derrubaria essas contas. Quem
  // tem 2FA ligado e quer desligar, hoje, depende do super_admin no banco.
  'GET /auth/2fa': 'tela do segundo fator saiu de Minha Conta em 26/09/2026; o login ainda o exige de quem ligou',
  'POST /auth/2fa/iniciar': 'sem tela desde 26/09/2026 — ver o bloco acima',
  'POST /auth/2fa/confirmar': 'sem tela desde 26/09/2026 — ver o bloco acima',
  'POST /auth/2fa/desligar': 'sem tela desde 26/09/2026; quem tem 2FA ligado so desliga pelo super_admin',

  // ── Cobranca: os motivos foram REESCRITOS em 02/09/2026 ──
  //
  // As sete linhas abaixo diziam "aguarda credencial de gateway", com a
  // justificativa "zero faturas, zero assinaturas, zero contratos em
  // producao". Isso venceu em 28/08/2026 e ninguem releu: medido hoje, a
  // empresa 2 TEM gateway configurado (Asaas), 120 faturas e 4 contratos
  // assinados. A tela de Cobrancas existe desde a v6.6.1.
  //
  // A guarda continuou verde porque ela confere que a ROTA nao tem tela — e
  // isso segue verdadeiro. **Ela nao confere que o motivo ainda vale**, e nao
  // tem como: motivo e prosa. O que impede a proxima defasagem e cada linha
  // dizer um fato conferivel, e nao uma expectativa.
  //
  // Esta e a mais cara das sete, e o preco ja foi pago. A tela de Cobrancas
  // EMITE e nao DESFAZ: em 01/09/2026, as 32 cobrancas geradas sobre preco
  // simulado tiveram de ser canceladas por script, uma a uma, contra o WAF do
  // gateway. Cancelar apaga link, PIX e linha digitavel — cobranca cancelada
  // com link vivo e cliente pagando o que ninguem espera receber.
  'POST /cobrancas/faturas/:id/cancelar':
    'a tela de Cobrancas emite e nao desfaz; cancelar so existe por script, e foi assim que as 32 cobrancas indevidas de 01/09/2026 tiveram de ser canceladas. Falta o botao, com confirmacao e motivo',

  // A tela CRIA carne (`POST /cobrancas/carnes`) e nao consegue abrir o que
  // criou: doze faturas nascem e o grupo nao tem onde ser visto.
  'GET /cobrancas/carnes/:carneId':
    'a tela cria carne e nao mostra o grupo criado; falta a tela do carne, nao a credencial',

  // Assinatura recorrente no gateway: `subscriptions` = 0 em producao, medido
  // em 02/09/2026. A cobranca desta instalacao e fatura a fatura, gerada pelo
  // worker mensal — ninguem assinou recorrencia no gateway ainda.
  'POST /cobrancas/assinaturas': 'nenhuma empresa usa recorrencia no gateway (subscriptions = 0 em 02/09/2026)',
  'POST /cobrancas/assinaturas/:id/cancelar': 'nenhuma empresa usa recorrencia no gateway (subscriptions = 0)',
  'GET /cobrancas/assinaturas': 'nenhuma empresa usa recorrencia no gateway (subscriptions = 0)',

  // ── /billing/asaas: modulo ANTERIOR a porta de gateway ──
  // O resto deste modulo tem tela propria (`/billing/asaas`, Asaas.jsx), que
  // fala Asaas diretamente — de antes da v6.6.0, quando "o modulo de cobranca
  // ERA o Asaas". Estas duas rotas nao tem equivalente nessa tela e ja tem
  // equivalente pela porta: o saldo aparece em `/cobrancas/gateway`, e o
  // pagador e criado sozinho por `garantirPagador` na emissao.
  //
  // Nao foram apagadas aqui porque apagar rota de um modulo que ainda esta no
  // menu e decisao sobre o modulo inteiro, e nao sobre duas rotas soltas.
  'GET /billing/asaas/balance':
    'anterior a porta de gateway; o saldo ja sai em /cobrancas/gateway. Avaliar a remocao do modulo /billing/asaas inteiro',
  'POST /billing/asaas/clients/:id/customer':
    'anterior a porta de gateway; garantirPagador cria o pagador sozinho na emissao. Avaliar junto com o modulo',

  // O contrato SAIU desta lista em 25/08/2026, no mesmo dia em que entrou: o
  // dono mudou de ideia, forneceu o modelo, e `generate`, `send-whatsapp` e
  // `signed` ganharam tela. A guarda cobrou a saida sozinha — a excecao venceu
  // e o teste reprovou, que e exatamente o que a lista existe para fazer.

  // ── Sincronizacao granular: implementacao DUPLICADA ──
  // As duas fazem, cada uma por conta propria, um pedaco do que
  // `sincronizarCadastros` (sync.cadastros.ts) faz — e e essa que
  // `POST /sync/execute` usa, junto com o job diario. Sao 141 linhas em
  // `/sync/clients` e 23 em `/sync/geofences` que podem divergir da funcao
  // oficial no primeiro campo novo.
  //
  // NAO foram apagadas aqui porque provar equivalencia exige rodar as duas
  // contra um Traccar de verdade e comparar o que gravam. Antes de remover:
  // rodar `/sync/execute` e cada uma destas no mesmo tenant e conferir se o
  // resultado em `clients` e `geofences` e o mesmo.
  'POST /sync/clients':
    'implementacao duplicada de sincronizarCadastros; remover apos conferir equivalencia contra um Traccar real',
  'POST /sync/geofences':
    'implementacao duplicada de sincronizarCadastros; remover apos conferir equivalencia contra um Traccar real',

  // ── Corte de motor: NAO ter tela e decisao, nao esquecimento ──
  // Esta e a unica rota do sistema com consequencia FISICA: `engineStop` corta
  // a alimentacao do motor. O comentario em `tracking.routes.ts` ja registrava
  // a decisao ("exige quem mande, um motivo registrado e nenhuma automacao no
  // meio"); aqui ela passa a ser cobrada por teste — no dia em que a tela
  // nascer, esta linha reprova e obriga a tirar da lista.
  'POST /tracking/command':
    'corte de motor sem tela POR DECISAO do dono; precisa junto do catalogo de comando por modelo de rastreador',

  // ── Historico de rota: a tabela nao e escrita ──
  // `position_history` so recebe linha se a gravacao de historico for ligada,
  // e ligar e decisao de volume E retencao ao mesmo tempo (~290 mil linhas por
  // dia). Tela que consulta tabela vazia mostra "nenhuma posicao" para todo
  // veiculo, o que parece defeito.
  'GET /tracking/history/:id':
    'depende de ligar a gravacao de position_history (decisao de volume e retencao, ainda aberta)',

  // ── Modulo fiscal: contratado por pacote, sem uso em producao ──
  'GET /fiscal/servicos-municipais': 'modulo fiscal sem uso em producao (nenhuma nota emitida)',
  'GET /fiscal/notas/:id': 'modulo fiscal sem uso em producao',
  'POST /fiscal/notas/:id/autorizar': 'modulo fiscal sem uso em producao',
}

/**
 * Caminhos que o painel chama e que NAO existem na API, com o motivo.
 *
 * O certo e esta lista ficar vazia: tela chamando rota inexistente e sempre
 * defeito. Ela existe para o caso de haver um motivo (rota servida por outro
 * processo, por exemplo) — e para que a excecao precise ser escrita, em vez de
 * virar silencio.
 */
const CHAMA_ROTA_QUE_NAO_EXISTE: Record<string, string> = {}

function arquivos(dir: string, aceita: (p: string) => boolean, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entrada.name)
    if (entrada.isDirectory()) arquivos(p, aceita, acc)
    else if (aceita(p)) acc.push(p)
  }
  return acc
}

interface Rota {
  verbo: string
  caminho: string
  /** `:id` vira `*`, para casar com o `${id}` que a tela escreve. */
  padrao: string
  arquivo: string
}

/**
 * Rotas que existem na API.
 *
 * As publicas ficam de fora: `/portal/*`, webhook e assinatura de contrato sao
 * chamadas pelo CLIENTE FINAL ou por outro programa, e a guarda dos links
 * publicos (`links-publicos.test.ts`) e quem cuida delas.
 *
 * `/marca` tambem: ela nao serve uma tela, serve a MOLDURA de todas — a aba
 * do navegador e o manifesto do PWA, pedidos pelo `index.html` antes de haver
 * login. Exigir tela para ela e a pergunta errada, como era para o webhook.
 */
const IGNORAR = /^\/(webhooks|bot|health|portal|contracts\/sign|marca)(\/|$)|^\/$/

function rotasDaApi(): Rota[] {
  const saida: Rota[] = []
  for (const f of arquivos(MODULOS, (p) => p.endsWith('.routes.ts'))) {
    const src = fs.readFileSync(f, 'utf8')
    for (const m of src.matchAll(/\.(get|post|put|patch|delete)\(\s*'(\/[^']*)'/gi)) {
      const caminho = m[2] ?? ''
      if (IGNORAR.test(caminho)) continue
      saida.push({
        verbo: (m[1] ?? '').toUpperCase(),
        caminho,
        padrao: caminho.replace(/:[A-Za-z0-9_]+/g, '*').replace(/\/+$/, ''),
        arquivo: path.relative(RAIZ_BACKEND, f).split(path.sep).join('/'),
      })
    }
  }
  return saida
}

/**
 * Arquivos de tela — `Sidebar.jsx` e `App.jsx` ficam de fora.
 *
 * Os dois so declaram NAVEGACAO, e o caminho do menu quase sempre repete o da
 * API (`/clients`, `/chips`). Deixa-los entrar fazia a guarda medir "o menu
 * tem um item", que e o proprio defeito que ela existe para pegar.
 *
 * A comparacao e pelo nome do arquivo INTEIRO, e nao por trecho: `WhatsApp.jsx`
 * TERMINA em `App.jsx`, e o filtro por trecho engolia a tela de WhatsApp
 * inteira — o que produziu quatro orfas falsas na primeira medicao.
 */
const NAVEGACAO = ['Sidebar.jsx', 'App.jsx']

interface Cliente {
  /** Caminhos escritos direto, com `${...}` virando `*`. */
  citados: Set<string>
  /** Bases de CRUD generico: cobrem `/x` e `/x/*`. */
  bases: Set<string>
}

/**
 * Bases de CRUD generico citadas num arquivo.
 *
 * O hook (`useCrud('/plans')`), o componente (`endpoint="/plans"`) e a fabrica
 * do app (`createListResource('/plans')`) montam `${endpoint}/${id}` em tempo
 * de execucao: nenhuma busca por texto veria `/plans/:id`. Sem isto a guarda
 * acusaria 98 orfas falsas, e seria desligada na primeira semana.
 */
function basesDeCrud(src: string, bases: Set<string>): void {
  const limpar = (v: string | undefined) => (v ?? '').replace(/\/+$/, '')
  for (const m of src.matchAll(/useCrud\(\s*['"`](\/[^'"`]+)/g)) bases.add(limpar(m[1]))
  for (const m of src.matchAll(/endpoint\s*=\s*["'`](\/[^"'`]+)/g)) bases.add(limpar(m[1]))
  for (const m of src.matchAll(/createListResource[^(]*\(\s*['"`](\/?[^'"`]+)/g)) {
    const b = m[1] ?? ''
    bases.add(limpar(b.startsWith('/') ? b : `/${b}`))
  }
}

function codigoDoCliente(): Cliente {
  const citados = new Set<string>()
  const bases = new Set<string>()

  const fontes = [
    ...arquivos(FRONTEND, (p) => /\.(jsx?|tsx?)$/.test(p)),
    ...arquivos(MOBILE, (p) => /\.(tsx?|jsx?)$/.test(p)),
  ].filter((f) => !NAVEGACAO.includes(path.basename(f)))

  for (const f of fontes) {
    const src = fs.readFileSync(f, 'utf8')
    // A classe aceita parenteses e virgula porque a interpolacao pode conter
    // chamada de funcao: `` `/auditoria/${encodeURIComponent(x)}/${y}` ``. Sem
    // isso o caminho inteiro deixava de ser colhido, e a rota aparecia como
    // orfa mesmo com a tela chamando-a — alarme falso, que e o jeito mais
    // rapido de a guarda ser desligada.
    for (const m of src.matchAll(/['"`](\/[a-z0-9][A-Za-z0-9/_$%{}().,\-:]*)['"`]/g)) {
      citados.add(
        (m[1] ?? '')
          .replace(/\$\{[^}]*\}/g, '*')
          .replace(/:[A-Za-z0-9_]+/g, '*')
          .replace(/\/+$/, '')
      )
    }
    basesDeCrud(src, bases)
  }
  return { citados, bases }
}

/**
 * Um segmento casa com o outro?
 *
 * O `*` pode estar no MEIO do segmento, e nao so ocupando-o inteiro: o app
 * escreve `` `/payouts/${id}/upload-${tipo}` ``, que vira `upload-*`. Comparar
 * por igualdade daria "rota inexistente" para duas rotas que existem
 * (`upload-comprovante` e `upload-nf`) — alarme falso, que e o jeito mais
 * rapido de a guarda ser desligada.
 */
function segmentoCasa(a: string, b: string): boolean {
  if (a === b) return true
  if (!a.includes('*') && !b.includes('*')) return false
  const paraRegex = (s: string) =>
    new RegExp('^' + s.split('*').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$')
  return paraRegex(a).test(b) || paraRegex(b).test(a)
}

/** Casamento segmento a segmento. */
function casa(a: string, b: string): boolean {
  const x = a.split('/').filter(Boolean)
  const y = b.split('/').filter(Boolean)
  if (x.length !== y.length) return false
  return x.every((s, i) => segmentoCasa(s, y[i] ?? ''))
}

function chamadaPorAlguem(rota: Rota, cliente: Cliente): boolean {
  for (const c of cliente.citados) if (casa(rota.padrao, c)) return true
  for (const b of cliente.bases) {
    if (rota.padrao === b || rota.padrao === `${b}/*`) return true
  }
  return false
}

interface Chamada {
  verbo: string
  padrao: string
  arquivo: string
}

/**
 * O que o painel CHAMA, com o verbo — so `api.get(...)` e irmaos.
 *
 * Aqui o verbo importa e o texto solto nao serve: o defeito das notificacoes
 * era PUT contra uma rota que so existe em POST, e uma busca sem verbo teria
 * dado os dois por equivalentes.
 *
 * Chamada com caminho montado inteiramente em variavel (`api.get(rota)`) fica
 * de fora — nao ha o que conferir num nome de variavel, e inventar um palpite
 * geraria alarme falso.
 */
function chamadasDoCliente(): Chamada[] {
  const saida: Chamada[] = []
  const fontes = [
    ...arquivos(FRONTEND, (p) => /\.(jsx?|tsx?)$/.test(p)),
    ...arquivos(MOBILE, (p) => /\.(tsx?|jsx?)$/.test(p)),
  ].filter((f) => !NAVEGACAO.includes(path.basename(f)))

  for (const f of fontes) {
    const src = fs.readFileSync(f, 'utf8')
    for (const m of src.matchAll(/\bapi\.(get|post|put|patch|delete)\(\s*['"`](\/[^'"`]*)['"`]/g)) {
      const bruto = m[2] ?? ''
      // Caminho que COMECA em variavel (`${endpoint}/...`) nao chega aqui,
      // porque o casador exige `/` logo apos a aspa.
      const padrao = bruto
        .replace(/\$\{[^}]*\}/g, '*')
        .replace(/\?.*$/, '')
        .replace(/\/+$/, '')
      if (!padrao || padrao === '*') continue
      saida.push({
        verbo: (m[1] ?? '').toUpperCase(),
        padrao,
        arquivo: path.relative(RAIZ_REPO, f).split(path.sep).join('/'),
      })
    }
  }
  return saida
}

describe('contrato de rotas entre a API e o painel', () => {
  it('A: toda rota da API e chamada por alguma tela', () => {
    const cliente = codigoDoCliente()
    const orfas: string[] = []

    for (const r of rotasDaApi()) {
      const chave = `${r.verbo} ${r.caminho}`
      if (SEM_TELA_AINDA[chave]) continue
      if (chamadaPorAlguem(r, cliente)) continue
      orfas.push(`${chave}  (${r.arquivo})`)
    }

    expect(
      orfas,
      'Rota que nenhuma tela chama. Ou nasce a tela, ou a rota morre, ou entra ' +
        'em SEM_TELA_AINDA com o motivo:\n  ' + orfas.join('\n  ')
    ).toEqual([])
  })

  /**
   * A exececao tem de continuar sendo exececao.
   *
   * Sem isto, o jeito mais barato de calar a guarda seria despejar rotas na
   * lista — e no dia em que a tela nascesse, a linha continuaria la dizendo
   * que ela nao existe.
   */
  it('o que esta em SEM_TELA_AINDA ainda e rota, e ainda nao tem tela', () => {
    const cliente = codigoDoCliente()
    const rotas = rotasDaApi()
    const porChave = new Map(rotas.map((r) => [`${r.verbo} ${r.caminho}`, r]))

    for (const chave of Object.keys(SEM_TELA_AINDA)) {
      const r = porChave.get(chave)
      expect(r, `${chave} nao e mais uma rota — tire-o de SEM_TELA_AINDA`).toBeTruthy()
      if (!r) continue
      expect(
        chamadaPorAlguem(r, cliente),
        `${chave} ganhou tela — tire-o de SEM_TELA_AINDA`
      ).toBe(false)
    }
  })

  it('todo motivo de SEM_TELA_AINDA e escrito, e nao vazio', () => {
    for (const [chave, motivo] of Object.entries(SEM_TELA_AINDA)) {
      expect(motivo.trim().length, `${chave} entrou na lista sem motivo`).toBeGreaterThan(15)
    }
  })

  /**
   * A guarda enxerga?
   *
   * "Zero orfas" e "nao sei olhar" produzem a mesma saida. Este projeto ja teve
   * uma guarda verde por dois dias sem nunca ter casado com nada (o byte 0x08
   * no lugar da ancora `\b`, v6.6.3), e a PRIMEIRA versao desta aqui passou
   * verde com a tela de Privacidade apagada.
   */
  it('B: toda rota que o painel chama existe na API', () => {
    const rotas = rotasDaApi()
    const quebradas: string[] = []

    for (const c of chamadasDoCliente()) {
      // Rota publica (portal, webhook) sai de `rotasDaApi`; a tela publica
      // legitimamente a chama. A guarda dos links publicos cuida daquelas.
      if (IGNORAR.test(c.padrao)) continue
      const chave = `${c.verbo} ${c.padrao}`
      if (CHAMA_ROTA_QUE_NAO_EXISTE[chave]) continue
      const existe = rotas.some((r) => r.verbo === c.verbo && casa(r.padrao, c.padrao))
      if (!existe) quebradas.push(`${chave}  (${c.arquivo})`)
    }

    expect(
      quebradas,
      'A tela chama uma rota que a API nao serve. Depois da autenticacao isso e ' +
        '404, o `catch` engole, e o clique nao faz nada — sem erro visivel:\n  ' +
        quebradas.join('\n  ')
    ).toEqual([])
  })

  /**
   * O EXTRATOR enxerga? — e nao apenas o casador.
   *
   * ─── Por que este teste e assim, e nao mais simples ───────────────────
   * A primeira versao da direcao B provava so o casador (`existe('PUT', ...)`)
   * e passava verde — enquanto o extrator estava MORTO: o regex tinha o byte
   * 0x08 (backspace) no lugar da ancora `\b`, e backspace nao aparece em
   * codigo-fonte. Zero chamadas extraidas, zero quebradas, teste verde.
   *
   * E a TERCEIRA vez que este projeto produz uma guarda cega pelo mesmo byte:
   * v6.6.3 (portabilidade), a versao por prefixo desta aqui, e esta. A licao
   * ja estava escrita e mesmo assim se repetiu — porque provar o casador
   * PARECE provar a guarda.
   *
   * Por isso o que se afirma aqui e sobre a COLHEITA: quantas chamadas foram
   * extraidas, e se uma que sabidamente existe esta entre elas. Extrator morto
   * reprova na primeira linha.
   */
  it('o extrator colhe chamadas de verdade', () => {
    const chamadas = chamadasDoCliente()

    // O painel tem dezenas de chamadas literais. Qualquer numero baixo aqui
    // significa extrator quebrado, nao painel enxuto.
    expect(chamadas.length, 'o extrator nao colheu nada — regex morto?').toBeGreaterThan(50)

    // Uma chamada que existe no codigo, conferida a mao.
    const login = chamadas.find((c) => c.verbo === 'POST' && c.padrao === '/auth/login')
    expect(login, 'nao achou POST /auth/login, que existe em AuthContext.jsx').toBeTruthy()
  })

  /** E o casador, separado — os dois podem quebrar sozinhos. */
  it('reprova uma chamada para rota inexistente', () => {
    const rotas = rotasDaApi()
    const existe = (verbo: string, padrao: string) =>
      rotas.some((r) => r.verbo === verbo && casa(r.padrao, padrao))

    expect(existe('PUT', '/notifications/*'), 'a API nao tem PUT em notificacao').toBe(false)
    expect(existe('POST', '/notifications/*/read'), 'e tem POST .../read').toBe(true)
    // Segmento com `*` no meio precisa casar — senao vira alarme falso.
    expect(existe('POST', '/payouts/*/upload-*'), 'upload-* casa com upload-nf').toBe(true)
  })

  /**
   * Nenhum regex deste arquivo pode conter caractere de controle.
   *
   * A guarda da guarda. O ESLint pega isto (`no-control-regex`), mas ele ja
   * deixou passar dois dias uma vez, solto entre 200 avisos. Aqui reprova a
   * suite, que e onde se olha.
   */
  it('nenhum caractere de controle no proprio arquivo', () => {
    const fonte = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8')

    // Varredura por CODIGO, e nao por regex: um regex que procura caractere de
    // controle precisaria conter um, e seria o proprio problema que ele existe
    // para achar. Tabulacao, nova linha e retorno sao os unicos legitimos.
    const proibidos: string[] = []
    for (let i = 0; i < fonte.length; i++) {
      const c = fonte.charCodeAt(i)
      const legitimo = c === 9 || c === 10 || c === 13
      if (!legitimo && (c < 32 || c === 127)) {
        const linha = fonte.slice(0, i).split('\n').length
        proibidos.push(`linha ${linha}: codigo ${c}`)
      }
    }

    expect(
      proibidos,
      'Ha caractere de controle no arquivo — provavelmente um `\\b` de regex que ' +
        'virou backspace ao passar por shell. Foi assim que esta guarda nasceu ' +
        'cega, e a de portabilidade antes dela (v6.6.3):\n  ' + proibidos.join('\n  ')
    ).toEqual([])
  })

  it('reprova uma rota orfa plantada', () => {
    const cliente = codigoDoCliente()
    const inventada: Rota = {
      verbo: 'POST',
      caminho: '/rota-que-ninguem-chama/:id/de-lugar-nenhum',
      padrao: '/rota-que-ninguem-chama/*/de-lugar-nenhum',
      arquivo: 'inventado.ts',
    }
    expect(chamadaPorAlguem(inventada, cliente)).toBe(false)

    // E uma que EXISTE de verdade continua sendo vista.
    // Era `/privacidade/catalogo` ate a tela de Privacidade sair (26/09/2026).
    const real = rotasDaApi().find((r) => r.caminho === '/support-tickets/opcoes/responsaveis')
    expect(real, 'a rota de referencia sumiu — ajuste o teste').toBeTruthy()
    if (real) expect(chamadaPorAlguem(real, cliente)).toBe(true)
  })
})
