/**
 * O gateway de cobranca da empresa, pela tela de Empresas.
 *
 * ─── O defeito que originou este arquivo (11/09/2026) ─────────────────
 *
 * O painel oferecia TRES gateways — Asaas, MercadoPago e PayTrackMax — numa
 * lista escrita a mao em `Tenants.jsx`. O registro (`billing/registro.ts`) tem
 * CINCO, e nenhum deles se chama `paytrackmax`:
 *
 *   - Efi, Cora e Inter nao eram escolhiveis por tela nenhuma, apesar de terem
 *     adaptador escrito, ligado e com teste desde 23/08/2026;
 *   - `paytrackmax` ERA escolhivel e nao existe no registro: quem escolhesse
 *     recebia `Gateway "paytrackmax" nao existe no RASTOR` — uma recusa sobre
 *     uma opcao que o proprio painel acabou de oferecer.
 *
 * Duas listas para a mesma coisa divergem, e foi exatamente o que aconteceu:
 * uma ficou com tres gateways a menos e um fantasma a mais. A lista passa a
 * ser UMA — a tela pergunta `registroParaTela()` e nao guarda copia.
 *
 * ─── Escolher sem poder preencher nao e escolher ──────────────────────
 *
 * Corrigir so o `select` deixaria o operador escolher a Efi e receber
 * "sem credencial configurada", sem lugar nenhum onde digitar. As colunas
 * `tenants.integ_billing_*` sao TRES e so servem ao Asaas: a Cora precisa de
 * tres segredos e o Inter de quatro. Os quatro adaptadores novos leem
 * `tenant_integrations`, e ate hoje NENHUMA tela escrevia ali para eles —
 * `POST /integrations` e da propria empresa (`requireTenant` + `tid`), e o
 * super_admin nao tem `tenantId` para usa-la.
 *
 * Por isso este arquivo grava na tabela que os adaptadores leem, e SO os
 * campos que o gateway escolhido declara em `registro.credenciais`: campo fora
 * da declaracao e campo que o adaptador nunca le, e aceita-lo daria ao
 * operador a impressao de ter configurado algo.
 */

import { prisma } from '../../config/database.js'
import { maybeDecrypt, maybeEncrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { errors } from '../../core/response.js'
import { urlDeWebhookDeCobranca } from '../../core/url-publica.js'
import {
  CHAVES_DE_GATEWAY, GATEWAY_POR_CHAVE, gatewayDaEmpresa, registroParaTela,
  type CampoDeCredencial,
} from './registro.js'

/**
 * As colunas cifradas de `tenant_integrations`.
 *
 * A lista e a MESMA de `integrations.routes.ts` (`ENCRYPTED_FIELDS`), e nao
 * pode ser outra: um campo cifrado aqui e lido cru la — ou o contrario —
 * devolveria `ENC:...` ao gateway como se fosse a credencial.
 */
const CIFRADOS = ['api_key', 'api_secret', 'senha', 'token'] as const

/**
 * O que de fato vai para o banco, ja cifrado onde precisa.
 *
 * Campo em branco quer dizer "nao mexi", e nunca "apague": a tela nunca recebe
 * segredo de volta, entao ela devolve vazio em tudo que nao foi digitado. Sem
 * esta guarda, corrigir a URL apagaria a chave de API.
 */
function paraGravar(credenciais: Record<string, unknown>): Record<string, unknown> {
  const dados: Record<string, unknown> = {}
  for (const [campo, valor] of Object.entries(credenciais)) {
    const texto = String(valor ?? '').trim()
    if (!texto) continue
    dados[campo] = (CIFRADOS as readonly string[]).includes(campo)
      ? maybeEncrypt(texto, env.APP_KEY)
      : texto
  }
  return dados
}

/** O gateway escolhido e quais campos dele ja tem valor. Nunca os valores. */
async function empresa(tenantId: number) {
  const t = await prisma.tenants.findUnique({
    where: { id: BigInt(tenantId) },
    select: { integ_billing_tipo: true, integ_billing_token: true },
  })
  if (!t) throw errors.notFound('Empresa não encontrada.')
  return t
}

/**
 * Quais campos ja tem valor gravado.
 *
 * NOME de campo, nunca valor — a mesma regra de `prepararParaEdicao`, pelo
 * mesmo motivo: sem isto a tela mostra o campo vazio e quem configurou conclui
 * que nao salvou. Aconteceu com a chave do Asaas em 28/08/2026.
 */
function camposComValor(
  declarados: ReadonlyArray<{ campo: string }>,
  linha: Record<string, unknown> | null
): Record<string, boolean> {
  const definidos: Record<string, boolean> = {}
  for (const c of declarados) {
    const v = linha?.[c.campo]
    definidos[c.campo] = typeof v === 'string' && v.trim().length > 0
  }
  return definidos
}

/**
 * O valor dos campos que o registro declara como ABERTOS.
 *
 * ─── Por que isto nao contraria a regra de cima ──────────────────────
 *
 * `camposComValor` existe para nunca devolver SEGREDO. Este devolve o que o
 * proprio registro diz que nao e segredo — hoje o Client ID e a URL da API —,
 * e a distincao nao e cosmetica: a URL e o campo que diz EM QUE AMBIENTE a
 * empresa esta, e "definido: true" nao responde isso. A pessoa precisa ler
 * `stage` antes de clicar em emitir; do contrario a unica forma de descobrir
 * que estava em producao e a cobranca real chegando no cliente.
 *
 * Campo cifrado nunca passa por aqui, porque `segredo: true` o exclui na
 * origem — a mesma lista que monta o formulario.
 *
 * O que continua valendo: campo em branco no PUT quer dizer "nao mexi", e nao
 * "apague". Isso significa que, pela tela, da para SAIR de producao (digitando
 * a URL de stage) e nao da para voltar apagando o campo — para voltar,
 * digite a URL de producao do gateway. E o sentido seguro dos dois.
 */
function valoresAbertos(
  declarados: ReadonlyArray<CampoDeCredencial>,
  linha: Record<string, unknown> | null
): Record<string, string> {
  const abertos: Record<string, string> = {}
  for (const c of declarados) {
    if (c.segredo) continue
    const v = linha?.[c.campo]
    if (typeof v !== 'string' || !v.trim()) continue

    // DECIFRA antes de mostrar, e isto nao e detalhe de formatacao.
    //
    // `gravarCredencialDeCobranca` cifra por COLUNA (`ENCRYPTED_FIELDS`), e nao
    // por "e segredo?": `api_key` entra cifrada mesmo sendo `segredo: false`.
    // Sem decifrar aqui, o Client ID da Cora aparecia na tela como
    // `ENC:QmObT3+r//uhpiVcQ6WCIed3MwE+/eF...` — visto em 16/09/2026, na
    // primeira empresa a ter a credencial gravada.
    //
    // O estrago nao e so feio. Este campo e declarado aberto EXATAMENTE para
    // o operador conferir contra o painel do banco antes de emitir, e um
    // texto cifrado nao se confere contra nada: quem visse aquilo concluiria
    // que a credencial foi gravada errada e a regravaria, ou pior, copiaria o
    // `ENC:...` de volta para o campo achando que era o valor.
    //
    // So alcanca campo NAO-segredo: o `continue` acima ja barrou os demais, e
    // segredo continua saindo como `<campo>_definido: true`. `maybeDecrypt`
    // devolve o proprio texto quando ele nao tem o prefixo, entao credencial
    // antiga gravada em claro segue funcionando.
    abertos[c.campo] = maybeDecrypt(v.trim(), env.APP_KEY).trim()
  }
  return abertos
}

/**
 * A credencial de Asaas que mora nas colunas ANTIGAS do cadastro ainda e a que
 * vale?
 *
 * `carregarConfigAsaas` tenta `tenant_integrations` PRIMEIRO e so cai em
 * `tenants.integ_billing_*` quando nao acha linha. Enquanto for de la que a
 * cobranca sai, a tela precisa dizer — senao o formulario novo aparece vazio
 * para uma empresa que esta emitindo normalmente, e alguem "conserta" o que
 * nao esta quebrado.
 */
function usaCredencialLegada(
  escolhido: string,
  linha: unknown | null,
  tokenAntigo: string | null
): boolean {
  if (escolhido !== 'asaas' || linha) return false
  return (tokenAntigo ?? '').trim().length > 0
}

/**
 * Este gateway cadastra o proprio webhook por API?
 *
 * Sai do ADAPTADOR montado, e nao de uma bandeira escrita no registro: uma
 * declaracao a mao seria uma segunda copia do fato "o adaptador implementa
 * `registrarWebhook`" — e copia divergindo do codigo foi como a tela passou a
 * oferecer tres gateways que o registro nao tinha (v6.8.47).
 *
 * A tela usa isto para NAO oferecer o botao a quem cadastra no painel do
 * banco: ali o caminho certo e copiar o endereco, e um botao que so sabe
 * responder "aqui nao" ensina a ignorar os outros.
 */
async function cadastraOProprioWebhook(tenantId: number, escolhido: string): Promise<boolean> {
  if (!escolhido) return false
  const montado = await gatewayDaEmpresa(BigInt(tenantId), escolhido)
  return Boolean(montado.gateway?.registrarWebhook)
}

export async function situacaoDoGateway(tenantId: number) {
  const tenant = await empresa(tenantId)
  const escolhido = (tenant.integ_billing_tipo ?? '').trim()
  const registro = escolhido ? GATEWAY_POR_CHAVE.get(escolhido) : undefined

  const linha = escolhido
    ? await prisma.tenant_integrations.findFirst({
        where: { tenant_id: BigInt(tenantId), tipo: escolhido },
      })
    : null

  /**
   * Este gateway cadastra o proprio webhook por API?
   *
   * Sai do ADAPTADOR montado, e nao de uma bandeira escrita no registro: uma
   * declaracao a mao seria uma segunda copia do fato "o adaptador implementa
   * `registrarWebhook`" — e copia divergindo do codigo foi como a tela passou
   * a oferecer tres gateways que o registro nao tinha (v6.8.47).
   *
   * Vive AQUI, e nao na rota de Cobrancas, porque as duas telas perguntam o
   * mesmo: a empresa e o suporte. Em duas copias, a do suporte divergiria — e
   * ela e justamente a que se usa quando algo ja esta errado.
   *
   * A tela usa isto para NAO oferecer o botao a quem cadastra no painel do
   * banco: ali o caminho certo e copiar o endereco, e um botao que so sabe
   * responder "aqui nao" ensina a ignorar os outros.
   */
  return {
    cadastraWebhook: await cadastraOProprioWebhook(tenantId, escolhido),
    disponiveis: registroParaTela(),
    escolhido: escolhido || null,
    definidos: camposComValor(registro?.credenciais ?? [], linha),
    abertos: valoresAbertos(registro?.credenciais ?? [], linha),
    legado: usaCredencialLegada(escolhido, linha, tenant.integ_billing_token),
    /**
     * O endereco a colar no painel do gateway, de CADA UM.
     *
     * Sai daqui, e nao e montado na tela: o id da empresa nao aparece em lugar
     * nenhum do painel, e o dominio vem de `APP_URL` — escrever qualquer um
     * dos dois no navegador faria a segunda instalacao apontar o webhook para
     * o painel da primeira.
     *
     * Um por gateway, e nao so o do escolhido: a tela mostra o endereco do que
     * esta SELECIONADO no momento, que nem sempre e o gravado. Com um so, quem
     * trocasse de gateway sem salvar veria o endereco do anterior e o colaria
     * no painel do novo — um endereco plausivel, que o gateway aceita cadastrar
     * e que nunca vai casar com cobranca nenhuma.
     */
    webhooks: Object.fromEntries(
      CHAVES_DE_GATEWAY.map((c) => [c, urlDeWebhookDeCobranca(c, tenantId)])
    ) as Record<string, string>,
  }
}

/**
 * Grava a credencial do gateway na tabela que os adaptadores leem.
 *
 * Recusa campo que o gateway nao declara: `registro.credenciais` e o que a
 * tela renderiza E o que o adaptador consome, entao aceitar qualquer coluna
 * aqui criaria campo preenchido que ninguem le.
 */
export async function gravarCredencialDeCobranca(
  tenantId: number,
  tipo: string,
  credenciais: Record<string, unknown>
): Promise<{ alterados: string[] }> {
  await empresa(tenantId)

  const registro = GATEWAY_POR_CHAVE.get(tipo)
  if (!registro) throw errors.unprocessable(`Gateway "${tipo}" não existe no RASTOR.`)

  const declarados = new Set(registro.credenciais.map((c) => c.campo))
  const desconhecidos = Object.keys(credenciais).filter((k) => !declarados.has(k))
  if (desconhecidos.length > 0) {
    throw errors.unprocessable(
      `${registro.nome} não usa ${desconhecidos.join(', ')} — o adaptador nunca leria esse campo.`
    )
  }

  const dados = paraGravar(credenciais)

  const existente = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: BigInt(tenantId), tipo },
    select: { id: true },
  })

  /**
   * Nada digitado e nenhuma linha: NAO cria.
   *
   * Linha vazia em `tenant_integrations` nao e neutra. `carregarConfigAsaas`
   * tenta essa tabela primeiro, entao uma linha em branco ESCONDERIA a
   * credencial legada do cadastro — e o Asaas pararia de emitir sem ninguem
   * ter tocado numa credencial. Salvar o cadastro da empresa nao pode derrubar
   * a cobranca dela.
   */
  if (!existente && Object.keys(dados).length === 0) return { alterados: [] }

  if (existente) {
    if (Object.keys(dados).length === 0) return { alterados: [] }
    await prisma.tenant_integrations.update({
      where: { id: existente.id },
      data: { ...dados, status: 'ativo', updated_at: new Date() },
    })
  } else {
    await prisma.tenant_integrations.create({
      data: {
        tenant_id: BigInt(tenantId),
        tipo,
        ...dados,
        status: 'ativo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
  }

  return { alterados: Object.keys(dados) }
}

/**
 * Qual gateway esta empresa usa.
 *
 * Vive em `tenants.integ_billing_tipo` — a mesma coluna que `gatewayDoTenant`
 * le. Recusa chave que o registro nao conhece: era assim que `paytrackmax`
 * podia ser gravado, e o operador so descobria na hora de emitir, com uma
 * recusa que parecia defeito do sistema.
 *
 * Vazio e um valor VALIDO: e como se desliga a cobranca automatica de uma
 * empresa sem apagar a credencial dela.
 */
export async function escolherGateway(tenantId: number, tipo: string): Promise<void> {
  const escolha = (tipo ?? '').trim()
  if (escolha && !GATEWAY_POR_CHAVE.has(escolha)) {
    throw errors.unprocessable(`Gateway "${escolha}" não existe no RASTOR.`)
  }
  await empresa(tenantId)
  await prisma.tenants.update({
    where: { id: BigInt(tenantId) },
    data: { integ_billing_tipo: escolha || null, updated_at: new Date() },
  })
}

/**
 * O RASTOR alcanca o gateway desta empresa com a credencial gravada?
 *
 * ─── O que prova, e o que nao faz ─────────────────────────────────────
 *
 * AUTENTICA e nao escreve: nao cria pagador, nao emite cobranca, nao move um
 * centavo. E a unica pergunta que se responde sem envolver cliente de verdade
 * — ate aqui, a diferenca entre "salvo" e "funcionando" so aparecia na
 * primeira cobranca real, que e o pior lugar para descobrir.
 *
 * Mora aqui, e nao na rota, porque as DUAS telas perguntam o mesmo: a empresa
 * pela tela de Cobrancas, e o suporte pela tela de Empresas. Duas copias
 * divergiriam, e a do suporte e justamente a que se usa quando algo ja esta
 * errado.
 */
/**
 * Cadastra no gateway o endereco que ele deve chamar ao receber o pagamento.
 *
 * ─── Por que existe, sendo que nos outros quatro isso e feito no painel ──
 *
 * O Banco Inter **nao tem painel de webhook**. O endereco so entra por API, e
 * quem nao o cadastrar fica sem aviso para sempre: o cliente paga, a fatura
 * segue pendente e a regua persegue quem ja pagou. Nao ha erro, nao ha nem
 * requisicao — o silencio E o defeito, como no incidente do Asaas em 28/08.
 *
 * Sem este caminho, o cadastro dependeria de alguem com acesso ao servidor
 * rodar um script — e a empresa que liga o gateway pela tela nao teria como
 * saber que existe um passo invisivel. Configuracao que so um script faz e
 * configuracao que ninguem faz.
 *
 * ─── A URL nao vem do corpo da requisicao, e isso e deliberado ──────────
 *
 * Ela sai de `urlDeWebhookDeCobranca`, com o dominio de `APP_URL` e o id da
 * empresa DA SESSAO. Aceita-la de fora deixaria um admin apontar o aviso de
 * pagamento para outro lugar — ou, mais provavel, para o id de OUTRA empresa:
 * ai a notificacao chega no tenant errado, o tratador monta o adaptador com a
 * credencial dele, consulta uma cobranca que nao e dele, nao acha e nao
 * atualiza nada. E a armadilha que ficou registrada na Cora (o endpoint de
 * producao aponta para a empresa 62), fechada aqui por construcao.
 *
 * ─── Cadastrar e diferente de estar valendo ────────────────────────────
 *
 * Por isso a resposta CONFERE depois, com `estadoDoWebhook`, e devolve o que o
 * proprio gateway diz. No Inter so ha UM webhook por conta: registrar
 * substitui o que estava la, sem aviso — e a confirmacao e o unico jeito de
 * saber qual endereco ficou valendo.
 */
export async function registrarWebhookDaEmpresa(tenantId: number): Promise<{
  ok: boolean; mensagem: string; url?: string; naoSuportado?: boolean
}> {
  const t = await empresa(tenantId)
  const r = await gatewayDaEmpresa(BigInt(tenantId), t.integ_billing_tipo)

  const recusa = porQueNaoDaParaCadastrar(r)
  if (recusa) return recusa

  const gateway = r.gateway!
  const url = urlDeWebhookDeCobranca(gateway.chave, tenantId)
  const feito = await gateway.registrarWebhook!(url)
  if (!feito.ok) return { ok: false, mensagem: `${gateway.nome} recusou: ${feito.erro}` }

  return confirmarCadastro(gateway, url)
}

/** As duas razoes de nem tentar, reunidas: sem gateway, e gateway com painel proprio. */
function porQueNaoDaParaCadastrar(
  r: Awaited<ReturnType<typeof gatewayDaEmpresa>>
): { ok: false; mensagem: string; naoSuportado?: boolean } | null {
  if (!r.gateway) return { ok: false, mensagem: r.mensagem ?? 'Sem gateway de cobrança.' }
  if (!r.gateway.registrarWebhook) {
    return {
      ok: false,
      naoSuportado: true,
      mensagem:
        `O webhook do ${r.gateway.nome} se cadastra no painel dele, e nao por aqui. ` +
        `Copie o endereco mostrado nesta tela e cole la.`,
    }
  }
  return null
}

/**
 * Cadastrado nao e o mesmo que VALENDO — entao pergunta ao proprio gateway.
 *
 * No Inter so ha UM webhook por conta, e registrar SUBSTITUI o que estava la
 * sem aviso nenhum. Confirmar e o unico jeito de saber qual endereco ficou — e
 * de perceber, no mesmo instante, se ele nao ficou.
 */
async function confirmarCadastro(
  gateway: NonNullable<Awaited<ReturnType<typeof gatewayDaEmpresa>>['gateway']>,
  url: string
): Promise<{ ok: boolean; mensagem: string; url?: string }> {
  const estado = gateway.estadoDoWebhook ? await gateway.estadoDoWebhook() : null

  if (estado?.ok && !estado.dados.ativo) {
    const porque = estado.dados.motivo ? ` (${estado.dados.motivo})` : ''
    return {
      ok: false,
      url,
      mensagem: `${gateway.nome} aceitou o cadastro e continua sem webhook ativo${porque}.`,
    }
  }

  const confirmada = (estado?.ok ? estado.dados.url : null) ?? url
  return { ok: true, url: confirmada, mensagem: `Webhook cadastrado no ${gateway.nome}: ${confirmada}` }
}

export async function testarGatewayDaEmpresa(tenantId: number): Promise<{
  ok: boolean; mensagem: string; ambiente?: string; naoSuportado?: boolean
}> {
  const t = await empresa(tenantId)
  const r = await gatewayDaEmpresa(BigInt(tenantId), t.integ_billing_tipo)

  if (!r.gateway) return { ok: false, mensagem: r.mensagem ?? 'Sem gateway de cobrança.' }

  // Gateway sem teste responde "nao suportado", e nao um verde inventado: a
  // tela precisa separar "nao consegui perguntar" de "perguntei e esta bom".
  if (!r.gateway.testarConexao) {
    return { ok: false, naoSuportado: true, mensagem: `${r.gateway.nome} não sabe responder a um teste de conexao.` }
  }

  const teste = await r.gateway.testarConexao()
  if (!teste.ok) return { ok: false, mensagem: `${r.gateway.nome} recusou: ${teste.erro}` }

  const detalhe = teste.dados.detalhe ? ` — ${teste.dados.detalhe}` : ''
  return {
    ok: true,
    ambiente: teste.dados.ambiente,
    mensagem: `Conexao com ${r.gateway.nome} OK (${teste.dados.ambiente})${detalhe}.`,
  }
}
