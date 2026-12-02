import { describe, it, expect, beforeEach } from 'vitest'
import { tokenDoGateway, esquecerToken, limparTokens } from './cache-de-token.js'

/**
 * O que estes testes protegem, em ordem de quanto custa errar:
 *
 *  1. **Cobrar o cliente na conta da empresa errada.** Um token por processo,
 *     em vez de um por empresa, faria a segunda empresa usar a credencial da
 *     primeira. E o pior defeito possivel num sistema multi-tenant de
 *     cobranca, e nao daria erro nenhum — a cobranca sairia, no lugar errado.
 *  2. **401 intermitente sob carga.** Dez emissoes simultaneas pedindo dez
 *     tokens, com gateway que invalida o anterior a cada pedido.
 *  3. **Vencer no meio de um lote.** Token de 600 s pedido no inicio de uma
 *     remessa longa.
 */

beforeEach(() => {
  limparTokens()
})

describe('cache de token de gateway', () => {
  it('busca uma vez e reaproveita', async () => {
    let buscas = 0
    const buscar = async () => {
      buscas++
      return { token: `t${buscas}`, expiraEmSegundos: 600 }
    }

    expect(await tokenDoGateway('efi', BigInt(1), buscar)).toBe('t1')
    expect(await tokenDoGateway('efi', BigInt(1), buscar)).toBe('t1')
    expect(await tokenDoGateway('efi', BigInt(1), buscar)).toBe('t1')
    expect(buscas).toBe(1)
  })

  /**
   * O defeito mais caro que este arquivo evita. Se a chave fosse so o gateway,
   * a empresa 2 receberia o token da empresa 1 e cobraria os clientes dela na
   * conta errada — sem erro nenhum, porque do ponto de vista do gateway a
   * requisicao esta perfeitamente autenticada.
   */
  it('empresas diferentes NUNCA compartilham token', async () => {
    const buscar = (marca: string) => async () => ({ token: marca, expiraEmSegundos: 600 })

    const daUm = await tokenDoGateway('efi', BigInt(1), buscar('token-da-empresa-1'))
    const doDois = await tokenDoGateway('efi', BigInt(2), buscar('token-da-empresa-2'))

    expect(daUm).toBe('token-da-empresa-1')
    expect(doDois).toBe('token-da-empresa-2')
    // E o da primeira continua o dela depois de a segunda ter passado por aqui.
    expect(await tokenDoGateway('efi', BigInt(1), buscar('nao-deveria-ser-pedido'))).toBe('token-da-empresa-1')
  })

  it('gateways diferentes na mesma empresa nao se misturam', async () => {
    const buscar = (marca: string) => async () => ({ token: marca, expiraEmSegundos: 600 })

    expect(await tokenDoGateway('efi', BigInt(7), buscar('efi'))).toBe('efi')
    expect(await tokenDoGateway('cora', BigInt(7), buscar('cora'))).toBe('cora')
  })

  /**
   * Sem a promessa compartilhada, dez chamadas simultaneas com o cache vazio
   * pediriam dez tokens. Em gateway que invalida o anterior a cada pedido,
   * nove das dez chamadas seguintes tomariam 401 — e o sintoma so aparece sob
   * carga, sumindo quando se investiga uma requisicao por vez.
   */
  it('dez chamadas simultaneas pedem UM token so', async () => {
    let buscas = 0
    const buscar = async () => {
      buscas++
      await new Promise((r) => setTimeout(r, 10))
      return { token: 'unico', expiraEmSegundos: 600 }
    }

    const todos = await Promise.all(
      Array.from({ length: 10 }, () => tokenDoGateway('cora', BigInt(1), buscar))
    )

    expect(buscas).toBe(1)
    expect(new Set(todos).size).toBe(1)
    expect(todos[0]).toBe('unico')
  })

  /**
   * A margem existe para renovar ANTES de falhar. Um token cuja validade
   * informada nao supera a margem nao deve ser guardado: guarda-lo seria
   * entregar na proxima chamada um token que ja vai vencer no caminho.
   */
  it('token de vida curta nao e reaproveitado', async () => {
    let buscas = 0
    const buscar = async () => {
      buscas++
      // 30 s de validade contra 60 s de margem: nao sobra tempo util.
      return { token: `curto${buscas}`, expiraEmSegundos: 30 }
    }

    expect(await tokenDoGateway('inter', BigInt(1), buscar)).toBe('curto1')
    expect(await tokenDoGateway('inter', BigInt(1), buscar)).toBe('curto2')
    expect(buscas).toBe(2)
  })

  /**
   * O gateway pode invalidar um token antes da hora — credencial trocada no
   * painel dele, sessao derrubada. Sem poder esquecer, o cache insistiria num
   * token morto ate a validade nominal acabar: ate 24 horas sem cobrar, no
   * caso da Cora.
   */
  it('esquecer forca a proxima busca', async () => {
    let buscas = 0
    const buscar = async () => {
      buscas++
      return { token: `t${buscas}`, expiraEmSegundos: 600 }
    }

    expect(await tokenDoGateway('cora', BigInt(3), buscar)).toBe('t1')
    esquecerToken('cora', BigInt(3))
    expect(await tokenDoGateway('cora', BigInt(3), buscar)).toBe('t2')
    expect(buscas).toBe(2)
  })

  /**
   * Falha nao fica em cache. Token negado por indisponibilidade momentanea
   * travaria a empresa ate o processo reiniciar se a falha fosse memorizada.
   */
  it('falha nao impede a proxima tentativa', async () => {
    let tentativas = 0
    const buscar = async () => {
      tentativas++
      if (tentativas === 1) throw new Error('gateway fora do ar')
      return { token: 'depois-deu-certo', expiraEmSegundos: 600 }
    }

    await expect(tokenDoGateway('efi', BigInt(9), buscar)).rejects.toThrow('gateway fora do ar')
    expect(await tokenDoGateway('efi', BigInt(9), buscar)).toBe('depois-deu-certo')
    expect(tentativas).toBe(2)
  })
})
