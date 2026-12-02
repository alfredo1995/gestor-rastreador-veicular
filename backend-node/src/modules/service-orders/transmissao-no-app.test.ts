/**
 * O aplicativo do tecnico sabe pintar TODOS os vereditos que este servidor
 * sabe devolver?
 *
 * ─── Por que esta guarda mora aqui, e nao no mobile ───────────────────
 *
 * O `mobile/` nao tem suite: o unico guarda dele e o `tsc`, que confere tipo e
 * nao confere julgamento. E o julgamento e o que importa — decidir a COR de um
 * resultado e decidir se o tecnico desmonta o painel do carro ou vai embora.
 *
 * Por isso a regra vive em `mobile/src/lib/transmissao.ts`, TypeScript puro
 * sem React Native, e e testada daqui — o mesmo caminho que `png.ts` e
 * `assinatura.ts` ja seguem (ver o `tsconfig.json` daquela pasta e o motivo
 * escrito nele).
 *
 * ─── O defeito que esta guarda evita ──────────────────────────────────
 *
 * `TRANSMISSAO` ganha um status novo no servidor (ja aconteceu: `sem_montagem`
 * e `sem_vinculo` nasceram depois do resto). O aplicativo nao conhece a chave,
 * `VISUAL_DA_TRANSMISSAO[status]` devolve `undefined`, e o componente nao
 * desenha quadro nenhum. O tecnico aperta "Conferir agora", a chamada sai, a
 * plataforma responde, o resultado e GRAVADO na ordem — e a tela fica
 * exatamente igual a de quem nunca apertou o botao. Nao ha erro, nao ha
 * vermelho: ha silencio, que em conferencia se le como "nao respondeu".
 *
 * A comparacao e contra a constante DECLARADA do servidor, e nao contra uma
 * segunda lista escrita a mao: duas copias mantidas em paralelo concordam
 * justamente quando as duas esquecem o mesmo campo ([[guarda-entre-duas-copias-fica-verde]]).
 */

import { describe, it, expect } from 'vitest'
import { TRANSMISSAO } from './transmissao.js'
import { LOCAL } from './local-da-instalacao.js'
import {
  VISUAL_DA_TRANSMISSAO,
  VISUAL_DO_LOCAL,
  LOCAL_SEM_QUADRO,
  distanciaEmTexto,
  textoDoLocal,
  corDaMoldura,
  estadoEmLinhas,
  coordenadaEmTexto,
} from '../../../../mobile/src/lib/transmissao'

describe('o app cobre todos os vereditos do servidor', () => {
  it('todo status de TRANSMISSAO tem cor e rotulo no aplicativo', () => {
    for (const status of Object.values(TRANSMISSAO)) {
      const visual = VISUAL_DA_TRANSMISSAO[status]
      expect(visual, `o app nao sabe pintar "${status}" — o tecnico apertaria o botao e nao veria resposta`).toBeDefined()
      expect(visual!.rotulo.length, `"${status}" ficou sem rotulo`).toBeGreaterThan(0)
      expect(visual!.cor).toMatch(/^#[0-9A-F]{6}$/i)
    }
  })

  it('todo status de LOCAL ou tem quadro, ou esta declarado como sem quadro', () => {
    for (const status of Object.values(LOCAL)) {
      const temQuadro = VISUAL_DO_LOCAL[status] !== undefined
      const declaradoSemQuadro = LOCAL_SEM_QUADRO.includes(status)
      expect(
        temQuadro || declaradoSemQuadro,
        `"${status}" nao tem visual no app nem esta em LOCAL_SEM_QUADRO — ` +
        'nao da para saber se a omissao foi decisao ou esquecimento'
      ).toBe(true)
      // Uma coisa OU outra: estar nos dois lugares e contradicao silenciosa.
      expect(temQuadro && declaradoSemQuadro, `"${status}" esta nos dois`).toBe(false)
    }
  })

  it('o app nao pinta status que o servidor nao devolve', () => {
    // O contrario tambem importa, e por um motivo pratico: chave que sobra e
    // quase sempre um status RENOMEADO no servidor, e a que sobrou e a antiga
    // — que nunca mais vai chegar, enquanto a nova cai no `undefined`.
    const doServidor = new Set<string>(Object.values(TRANSMISSAO))
    for (const chave of Object.keys(VISUAL_DA_TRANSMISSAO)) {
      expect(doServidor.has(chave), `"${chave}" nao existe mais em TRANSMISSAO`).toBe(true)
    }
  })
})

describe('a cor da moldura segue o PIOR dos dois vereditos', () => {
  it('transmitindo com local divergente e VERMELHO, e nao verde', () => {
    // O caso perigoso inteiro: o aparelho fala, mas fala de outro lugar —
    // tipicamente e o rastreador de outro carro, com o IMEI trocado na
    // montagem. Verde aqui encerra a instalacao e emite a fatura.
    expect(corDaMoldura(TRANSMISSAO.TRANSMITINDO, LOCAL.DIVERGENTE)).toBe('#FF3B30')
    expect(corDaMoldura(TRANSMISSAO.TRANSMITINDO, LOCAL.CONFERE)).toBe('#34C759')
  })

  it('sem local medido, a moldura e a da propria transmissao', () => {
    expect(corDaMoldura(TRANSMISSAO.TRANSMITINDO, LOCAL.NAO_MEDIDO)).toBe('#34C759')
    expect(corDaMoldura(TRANSMISSAO.SEM_POSICAO, LOCAL.NAO_MEDIDO)).toBe('#FF3B30')
  })

  it('status desconhecido nao vira cor inventada', () => {
    expect(corDaMoldura('algo_que_nao_existe', null)).toBeNull()
  })
})

describe('as frases que o tecnico le', () => {
  it('a distancia sai na unidade certa, e some quando nao ha medida', () => {
    expect(distanciaEmTexto(180)).toBe('180 m')
    expect(distanciaEmTexto(2400)).toBe('2,4 km')
    // `null` e nao "0 m": nao medido nao e "no mesmo lugar", que seria a
    // conclusao mais errada possivel a partir de dado ausente.
    expect(distanciaEmTexto(null)).toBeNull()
    expect(distanciaEmTexto(NaN)).toBeNull()
  })

  it('divergente diz o que fazer: conferir o IMEI', () => {
    const frase = textoDoLocal({ status: LOCAL.DIVERGENTE, distancia_m: 8200 })
    expect(frase).toContain('8,2 km')
    expect(frase).toContain('IMEI')
  })

  it('sem referencia ensina como destravar a comparacao', () => {
    const frase = textoDoLocal({ status: LOCAL.SEM_REFERENCIA, distancia_m: null })
    expect(frase).toContain('GPS')
    // Nao pode sair "undefined" ou "null" no meio da frase da tela.
    expect(frase).not.toMatch(/undefined|null|NaN/)
  })

  it('confere sem distancia ainda produz frase inteira', () => {
    expect(textoDoLocal({ status: LOCAL.CONFERE, distancia_m: null }))
      .toBe('A posição reportada fica no local do atendimento.')
  })
})

describe('as tres linhas de estado: ignicao, motor e rastreamento', () => {
  const valores = (r: Parameters<typeof estadoEmLinhas>[0]) =>
    Object.fromEntries(estadoEmLinhas(r).map((l) => [l.rotulo, l.valor]))

  it('ausencia vira "Não informado", e nunca "Desligada" ou "Liberado"', () => {
    // O defeito desta area inteira tem sempre a mesma forma: campo que o
    // protocolo nao mandou virando negativa e aparecendo com cara de medicao.
    // A ignicao ficou meses assim, com a frota toda "desligada".
    expect(valores({})).toEqual({
      'Ignição': 'Não informado',
      'Motor': 'Não informado',
      'Rastreamento': 'Não informado',
    })
    expect(valores({ ignicao: null, bloqueio_motor: null, suspensao_rastreamento: null }))
      .toEqual(valores({}))
  })

  it('as tres linhas SEMPRE aparecem, mesmo sem dado nenhum', () => {
    // Omitir a linha nula faria "o aparelho respondeu liberado" e "o aparelho
    // nao sabe responder" virarem a mesma coisa na tela: silencio.
    expect(estadoEmLinhas(null)).toHaveLength(3)
    expect(estadoEmLinhas({ ignicao: 1 })).toHaveLength(3)
  })

  it('distingue medido de nao medido em cada uma', () => {
    expect(valores({ ignicao: 1 })['Ignição']).toBe('Ligada')
    expect(valores({ ignicao: 0 })['Ignição']).toBe('Desligada')
    expect(valores({ bloqueio_motor: true })['Motor']).toBe('BLOQUEADO')
    expect(valores({ bloqueio_motor: false })['Motor']).toBe('Liberado')
    expect(valores({ suspensao_rastreamento: { suspenso: true } })['Rastreamento']).toBe('SUSPENSO')
    expect(valores({ suspensao_rastreamento: { suspenso: false } })['Rastreamento']).toBe('Ativo')
  })

  it('os dois bloqueios sao linhas SEPARADAS, com nomes diferentes', () => {
    // Um rotulo unico "Bloqueado" faria alguem mandar guincho para um carro que
    // esta rodando (rastreamento suspenso, motor livre) — ou garantir ao
    // cliente que o carro esta livre com o motor cortado.
    const linhas = estadoEmLinhas({ bloqueio_motor: true, suspensao_rastreamento: { suspenso: false } })
    const motor = linhas.find((l) => l.rotulo === 'Motor')
    const rastreamento = linhas.find((l) => l.rotulo === 'Rastreamento')
    expect(motor?.valor).toBe('BLOQUEADO')
    expect(rastreamento?.valor).toBe('Ativo')
    expect(motor?.rotulo).not.toBe(rastreamento?.rotulo)
  })

  it('so os estados excepcionais pedem atencao', () => {
    const porRotulo = (r: Parameters<typeof estadoEmLinhas>[0]) =>
      Object.fromEntries(estadoEmLinhas(r).map((l) => [l.rotulo, l.atencao]))
    expect(porRotulo({ bloqueio_motor: true })['Motor']).toBe(true)
    expect(porRotulo({ bloqueio_motor: false })['Motor']).toBe(false)
    // "Nao informado" nao e alarme: e limitacao de equipamento, e destacar
    // isso transformaria metade do parque num aviso permanente.
    expect(porRotulo({})['Motor']).toBe(false)
  })
})

describe('a coordenada que o tecnico le e copia', () => {
  it('sai com virgula decimal, como o resto do painel', () => {
    expect(coordenadaEmTexto({ latitude: -23.55052, longitude: -46.63331 }))
      .toBe('-23,55052, -46,63331')
  })

  it('sem coordenada nao inventa zero', () => {
    // `0, 0` e um ponto no Atlantico, e apareceria como posicao boa.
    expect(coordenadaEmTexto(null)).toBeNull()
    expect(coordenadaEmTexto({ latitude: null, longitude: null })).toBeNull()
  })
})
