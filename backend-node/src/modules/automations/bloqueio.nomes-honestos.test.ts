import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'

/**
 * "BLOQUEIO" NAO PODE VOLTAR A SIGNIFICAR TRES COISAS.
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 *
 * Ate 24/08/2026 o sistema tinha TRES operacoes chamadas "bloqueio", com
 * consequencias que nao se parecem:
 *
 *   POST /automations/block-overdue   muda `clients.status` no CRM.
 *                                     A tela anunciava "Bloquear Inadimplentes
 *                                     / Bloqueia clientes com faturas
 *                                     vencidas", em VERMELHO e com icone de
 *                                     alerta. Nenhum carro parava, e nenhum
 *                                     deixava de ser rastreado.
 *
 *   acao `bloquear` da regua          `disabled: true` no dispositivo: o
 *                                     cliente para de ser RASTREADO. O veiculo
 *                                     continua andando.
 *
 *   POST /tracking/command            `engineStop` — o unico que corta motor.
 *
 * O prejuizo do primeiro nao e cosmetico: o operador acredita que o
 * inadimplente esta parado, para de cobrar, e descobre o contrario quando o
 * carro aparece rodando. E o historico do cliente ficava com "Bloqueio
 * automatico" gravado — quem lesse seis meses depois concluiria que o veiculo
 * ficou parado naquele dia.
 *
 * ─── Por que ler o CODIGO-FONTE ───────────────────────────────────────
 *
 * O teste de comportamento nao pega isto. `marcar-inadimplentes` nao chama a
 * plataforma hoje; se alguem o "melhorar" para bloquear de verdade, todos os
 * testes de comportamento continuam verdes — ele so passaria a fazer MAIS.
 * O que precisa ser travado e a promessa: esta rota nao fala com a plataforma,
 * e nao vai passar a falar sem alguem apagar este teste de proposito.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(AQUI, '../..')
const RAIZ_REPO = path.resolve(SRC, '../..')

const ler = (p: string) => fs.readFileSync(p, 'utf8')

/**
 * Le o arquivo SEM os comentarios.
 *
 * Sem isto a guarda se morde: o habito desta base e registrar no comentario o
 * texto errado que foi corrigido — e foi exatamente o que os comentarios novos
 * desta entrega fazem, citando "Bloquear Inadimplentes" e `engineStop`. Uma
 * guarda que proibe a string em qualquer lugar do arquivo proibiria contar a
 * historia, que e a parte que impede alguem de desfazer a correcao sem saber.
 *
 * `https://` nao e comentario: o `//` so conta quando nao vem depois de `:`.
 */
function semComentarios(p: string): string {
  return ler(p)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

const AUTOMATIONS = path.join(SRC, 'modules/automations/automations.routes.ts')
const DUNNING_BLOQUEIO = path.join(SRC, 'modules/dunning/dunning.bloqueio.ts')
const TELA_AUTOMACOES = path.join(RAIZ_REPO, 'frontend/src/pages/Automations.jsx')
const TELA_REGUA = path.join(RAIZ_REPO, 'frontend/src/pages/Dunning.jsx')

let api: ApiDeTeste

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
})
afterAll(async () => { await api.encerrar() })

describe('marcar inadimplente nao toca no veiculo', () => {
  it('a rota nao fala com a plataforma de rastreamento', () => {
    const fonte = semComentarios(AUTOMATIONS)
    // Se um dia precisar mesmo bloquear, o lugar e outro — e a conversa sobre
    // risco tem de acontecer antes, nao depois.
    expect(fonte).not.toContain('TraccarClientFactory')
    expect(fonte).not.toContain('sendCommand')
    expect(fonte).not.toContain('engineStop')
    expect(fonte).not.toContain('safeUpdateDeviceAttrs')
  })

  it('a resposta diz, em portugues, que nenhum veiculo foi bloqueado', async () => {
    const r = await api.post('/api/automations/marcar-inadimplentes', { dias: 3650 })
    expect(r.status).toBe(200)
    expect(r.json.message).toMatch(/Nenhum ve[íi]culo foi bloqueado/)
    expect(String(r.json.data.efeito)).toContain('continua')
  })

  it('o caminho antigo continua atendendo, para nao quebrar quem ja o chama', async () => {
    const r = await api.post('/api/automations/block-overdue', { dias: 3650 })
    expect(r.status).toBe(200)
    expect(r.json.message).toMatch(/Nenhum ve[íi]culo foi bloqueado/)
  })

  it('o motivo gravado no historico nao diz "bloqueio"', () => {
    const fonte = ler(AUTOMATIONS)
    const motivo = /motivo: `([^`]+)`/.exec(fonte)?.[1] ?? ''
    expect(motivo, 'motivo do historico do cliente').toContain('inadimplente')
    expect(motivo.toLowerCase()).not.toContain('bloqueio')
  })
})

describe('a regua suspende rastreamento, e diz isso', () => {
  it('separa a recusa NOSSA da falha da plataforma', () => {
    // Somadas, viravam "Bloqueio falhou" na tela, e quem lesse iria procurar
    // defeito numa integracao que esta perfeita — a trava e deliberada.
    const fonte = ler(DUNNING_BLOQUEIO)
    expect(fonte).toContain('plataforma_somente_leitura')
    expect(fonte).toContain('TRACKING_SOMENTE_LEITURA')
  })

  it('a tela traduz o status novo, senao ele aparece cru para o operador', () => {
    expect(ler(TELA_REGUA)).toContain('plataforma_somente_leitura')
  })

  it('a tela nao chama a acao de "bloquear rastreador"', () => {
    const tela = semComentarios(TELA_REGUA)
    expect(tela).toContain('Suspender rastreamento')
    expect(tela).not.toContain('Bloquear rastreador')
  })

  it('toda acao que a tela oferece tem tratamento no worker', () => {
    // `desbloquear` era oferecido na tela e caia no NADA_A_FAZER do worker: o
    // passo aparecia executado no log e o cliente que pagou continuava sem ver
    // o proprio veiculo. Nada quebrava — e por isso ninguem descobriria.
    const tela = semComentarios(TELA_REGUA)
    const oferecidas = [...tela.matchAll(/\{ value: '([a-z]+)',\s+label:/g)].map((m) => m[1]!)
    expect(oferecidas).toContain('desbloquear')

    const worker = semComentarios(path.join(SRC, 'modules/dunning/dunning.worker.ts'))
    for (const acao of oferecidas) {
      // `notificar` e tratado por canal (whatsapp/email/sms), nao por nome.
      if (acao === 'notificar') continue
      expect(worker, `acao "${acao}" oferecida na tela`).toContain(`'${acao}'`)
    }
  })

  it('quem suspende tambem reativa, e os dois status chegam a tela', () => {
    const fonte = semComentarios(path.join(SRC, 'modules/dunning/dunning.bloqueio.ts'))
    expect(fonte).toContain('suspender')
    expect(fonte).toContain('rastreamento_reativado')
    expect(ler(TELA_REGUA)).toContain('rastreamento_reativado')
  })
})

describe('as tres operacoes tem nomes distintos para quem opera', () => {
  it('a tela de Automacoes nao promete bloquear veiculo', () => {
    const tela = semComentarios(TELA_AUTOMACOES)
    expect(tela).toContain('Marcar Inadimplentes')
    // O rotulo e a descricao antigos, exatamente como estavam.
    expect(tela).not.toContain('Bloquear Inadimplentes')
    expect(tela).not.toContain('Bloqueia clientes com faturas vencidas')
  })

  it('so UM lugar do sistema corta motor, e ele avisa que corta', () => {
    // `engineStop` espalhado por varios modulos e o comeco de o corte de motor
    // virar efeito colateral de outra coisa.
    const arquivos: string[] = []
    const varrer = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) varrer(p)
        else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) arquivos.push(p)
      }
    }
    varrer(SRC)
    const comEngineStop = arquivos.filter((f) => semComentarios(f).includes('engineStop'))
    expect(comEngineStop.map((f) => path.basename(f))).toEqual(['tracking.routes.ts'])
    expect(ler(comEngineStop[0]!)).toContain('corta a alimentacao do motor')
  })
})
