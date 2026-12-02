/**
 * Criar o usuario que o CLIENTE usa para ver o proprio veiculo.
 *
 * ─── O que estava faltando ────────────────────────────────────────────
 *
 * `TraccarService` tem `createUser`, `enableUser` e `disableUser` desde sempre,
 * e em 28/08/2026 uma varredura mostrou **zero chamadas** fora do proprio
 * servico: capacidade construida e sem porta, a mesma classe das 46 rotas orfas
 * da v6.8.6. Na pratica, quando uma empresa entrava, alguem criava o usuario a
 * mao na plataforma e nada ligava os dois lados.
 *
 * ─── As decisoes que este arquivo toma ────────────────────────────────
 *
 * **1. A senha vem de quem esta na tela, e nao daqui.** Gerar senha pareceria
 * conveniente e criaria o problema de entrega-la: ela apareceria na resposta da
 * API, no log de quem depura, e no histórico do navegador. Quem cria digita, e
 * o RASTOR nunca guarda — ela vai para a plataforma e sai da memoria.
 *
 * **2. NAO entra na fila de repique.** `fila-de-repique.ts` existe para a
 * escrita que a plataforma recusou por estar fora, e esta escrita nao serve
 * para isso por dois motivos: guardar a senha numa tabela para retentar depois
 * seria criar um deposito de segredo que hoje nao existe; e criar o usuario
 * vinte minutos depois, sem ninguem esperando, e um ato que ninguem escolheu.
 * E a mesma razao pela qual `DEVICE_COMANDO` ficou de fora da fila.
 *
 * **3. Vincula ao CLIENTE do RASTOR, quando ele existe.** Sem isso o usuario
 * nasce na plataforma sem nada para ver, e a pessoa entra num sistema vazio
 * achando que esta quebrado. Com o cliente, os dispositivos das placas dele sao
 * vinculados na sequencia — e a resposta diz quantos, porque vincular metade e
 * pior que nao vincular: parece que funcionou.
 *
 * **4. A trava de somente-leitura vale aqui**, e nao precisou de linha nenhuma:
 * `req()` recusa todo metodo diferente de GET num ponto so. O que este arquivo
 * faz e TRADUZIR a recusa — "escrita bloqueada" nao diz nada a quem clicou.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import type { TraccarService } from '../../services/tracking/traccar-service.js'

export interface PedidoDeUsuario {
  nome: string
  email: string
  senha: string
  /** Cliente do RASTOR cujos veiculos este usuario deve enxergar. */
  client_id?: number | null
  /** Usuario que so ve, sem mandar comando no rastreador. */
  somente_leitura?: boolean
}

export interface ResultadoDoUsuario {
  ok: boolean
  usuario_id?: number
  vinculados: number
  sem_vinculo: number
  motivo?: string
  detalhe?: string
}

/**
 * A frase que a tela mostra depois de criar.
 *
 * Fica aqui, ao lado da regra que produz os numeros, e nao na rota: e ela que
 * sabe o que 'sem_vinculo' significa. E a mensagem diz o que ACONTECEU, e nao
 * 'ok' — quem cria precisa saber se o usuario vai enxergar veiculo ao entrar,
 * agora, e nao quando o cliente reclamar.
 */
export function descreverResultado(r: ResultadoDoUsuario, temCliente: boolean): string {
  const partes = [`Usuario criado na plataforma (id ${r.usuario_id}).`]
  if (r.vinculados) partes.push(`${r.vinculados} veiculo(s) vinculado(s)`)
  if (r.sem_vinculo) partes.push(`${r.sem_vinculo} sem vinculo (placa ainda nao sincronizada)`)
  if (!temCliente) partes.push('sem cliente vinculado: ele nao vera nenhum veiculo ate ser vinculado na plataforma')
  return partes.join(' · ')
}

/**
 * Le e confere o corpo da requisicao.
 *
 * Fica aqui, e nao na rota, porque as tres regras sao de NEGOCIO e nao de HTTP:
 * o minimo de 6 caracteres e da plataforma (recusar antes evita uma ida a rede
 * para receber um 400 que nao explica nada), e o e-mail e o login de quem vai
 * entrar. Devolve a mensagem em vez de lancar: quem chama decide o status.
 */
export function lerPedido(body: Record<string, unknown>): PedidoDeUsuario | { erro: string } {
  const nome = String(body.nome ?? '').trim()
  const email = String(body.email ?? '').trim().toLowerCase()
  const senha = String(body.senha ?? '')

  if (!nome) return { erro: 'Informe o nome do usuario.' }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { erro: 'Informe um e-mail valido.' }
  if (senha.length < 6) return { erro: 'A senha precisa ter ao menos 6 caracteres.' }

  return {
    nome, email, senha,
    client_id: body.client_id == null || body.client_id === '' ? null : Number(body.client_id),
    somente_leitura: body.somente_leitura === true || body.somente_leitura === 'true',
  }
}

/** A recusa da trava chega com `http_code: 0` e o texto da variavel. */
function ehTrava(erro: string): boolean {
  return erro.includes('TRACKING_SOMENTE_LEITURA')
}

/**
 * Os dispositivos da plataforma que correspondem as placas deste cliente.
 *
 * Sai de `vehicles.id_traccar`, que a sincronizacao preenche. Placa que ainda
 * nao sincronizou nao tem id la e nao pode ser vinculada — ela e CONTADA em
 * `sem_vinculo` em vez de sumir, senao o operador acha que vinculou tudo.
 */
async function dispositivosDoCliente(
  tenantId: number, clientId: number
): Promise<{ ids: number[]; semId: number }> {
  const placas = await prisma.vehicles.findMany({
    where: { tenant_id: BigInt(tenantId), client_id: BigInt(clientId), status: 'ativo' },
    select: { id_traccar: true },
  })
  const ids: number[] = []
  let semId = 0
  for (const p of placas) {
    const n = Number(p.id_traccar ?? 0)
    if (n > 0) ids.push(n)
    else semId++
  }
  return { ids, semId }
}

/**
 * Cria o usuario na plataforma e, se houver cliente, vincula os veiculos dele.
 *
 * Nao lanca: devolve o motivo como dado, que e o contrato do cliente Traccar e
 * o que permite a rota traduzir cada recusa numa frase que quem clicou entende.
 */
/**
 * A criacao em si, e a TRADUCAO de cada recusa.
 *
 * Separada do vinculo porque sao duas perguntas diferentes: "o usuario existe?"
 * e "ele ve alguma coisa?". Juntas passavam do teto de complexidade, e a
 * mistura escondia o que importa — as tres recusas ficavam espalhadas no meio
 * do laco de vinculo.
 */
async function criarSo(
  traccar: TraccarService, pedido: PedidoDeUsuario
): Promise<{ id: number } | ResultadoDoUsuario> {
  const criado = await traccar.createUser({
    name: pedido.nome,
    email: pedido.email,
    password: pedido.senha,
    // Nenhum destes vem do corpo da requisicao, de proposito: um
    // `administrator: true` viajando pelo JSON criaria um administrador da
    // plataforma inteira a partir de uma tela de cadastro de cliente.
    administrator: false,
    readonly: pedido.somente_leitura === true,
    deviceReadonly: pedido.somente_leitura === true,
    disabled: false,
  })

  if (!criado.success) {
    const erro = String(criado.error ?? '')
    if (ehTrava(erro)) {
      return {
        ok: false, vinculados: 0, sem_vinculo: 0,
        motivo: 'plataforma_somente_leitura',
        detalhe: 'A escrita na plataforma esta travada (TRACKING_SOMENTE_LEITURA). ' +
                 'Nada foi criado. Desligue a trava no .env da API e recrie o container.',
      }
    }
    // 400 aqui e quase sempre e-mail repetido — o Traccar nao diz isso com
    // todas as letras, e adivinhar errado manda o operador procurar no lugar
    // errado. A mensagem oferece a hipotese sem afirma-la.
    const dica = criado.http_code === 400
      ? ' A causa mais comum e um usuario ja existente com este e-mail na plataforma.'
      : ''
    return {
      ok: false, vinculados: 0, sem_vinculo: 0,
      motivo: 'falha_ao_criar',
      detalhe: `A plataforma recusou (HTTP ${criado.http_code ?? '?'}).${dica}`,
    }
  }

  const corpo = criado.data as { id?: number } | undefined
  const id = Number(corpo?.id ?? 0)
  // Aceitar a criacao e nao devolver id deixaria o RASTOR sem saber a quem
  // vincular. Melhor recusar dizendo isso do que vincular a ninguem.
  if (!id) {
    return {
      ok: false, vinculados: 0, sem_vinculo: 0,
      motivo: 'sem_id',
      detalhe: 'A plataforma aceitou a criacao mas nao devolveu o id do usuario.',
    }
  }
  return { id }
}

/**
 * Cria o usuario na plataforma e, se houver cliente, vincula os veiculos dele.
 *
 * Nao lanca: devolve o motivo como dado, que e o contrato do cliente Traccar e
 * o que permite a rota traduzir cada recusa numa frase que quem clicou entende.
 */
export async function criarUsuarioNaPlataforma(
  traccar: TraccarService, tenantId: number, pedido: PedidoDeUsuario
): Promise<ResultadoDoUsuario> {
  const r = await criarSo(traccar, pedido)
  if (!('id' in r)) return r
  const usuarioId = r.id

  if (!pedido.client_id) {
    return { ok: true, usuario_id: usuarioId, vinculados: 0, sem_vinculo: 0 }
  }

  const { ids, semId } = await dispositivosDoCliente(tenantId, pedido.client_id)
  let vinculados = 0
  for (const deviceId of ids) {
    // Sequencial: sao poucas placas por cliente, e o Traccar nao aceita vinculo
    // em lote. Falha de UMA nao derruba as outras — o usuario ja existe, e
    // desfazer tudo deixaria a pessoa sem acesso a nada em vez de com acesso a
    // quase tudo.
    const v = await traccar.linkDeviceToUser(String(usuarioId), String(deviceId))
    if (v.success) vinculados++
    else logger.warn({ evento: 'vinculo_de_veiculo_falhou', usuarioId, deviceId }, 'vinculo recusado pela plataforma')
  }

  return {
    ok: true,
    usuario_id: usuarioId,
    vinculados,
    sem_vinculo: semId + (ids.length - vinculados),
  }
}
