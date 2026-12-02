import { Router } from 'express'
import { z } from 'zod'
import qr from 'qrcode-generator'
import { requireAuth } from '../../middleware/auth.js'
import { success } from '../../core/response.js'
import { ipDoCliente } from '../../core/ip-do-cliente.js'
import { errors } from '../../core/response.js'
import { prisma } from '../../config/database.js'
import * as totp from './totp.service.js'

/**
 * A configuracao do segundo fator, na conta de quem esta logado.
 *
 * ─── Sempre a PROPRIA conta, e isso e a regra ─────────────────────────
 *
 * Nenhuma rota aqui aceita um id de usuario. Um administrador **nao** liga nem
 * desliga o segundo fator de outra pessoa: ligar exigiria entregar o segredo a
 * ele, e desligar seria remover a protecao de terceiro — que e exatamente o
 * caminho que um invasor com conta de admin usaria para chegar nas outras.
 *
 * Quem perdeu o celular usa um codigo de resgate. Quem perdeu os dois perde a
 * conta, e ela e recriada — que e o preco correto de um segundo fator que
 * funciona.
 */
export const totpRouter = Router()

/**
 * De quem e a sessao.
 *
 * Lanca em vez de devolver `undefined`: toda rota daqui muda a credencial de
 * ALGUEM, e operar sobre "usuario nenhum" nao e um caso a tratar mais adiante.
 */
function usuarioDaSessao(req: { auth?: { userId: number } }): number {
  if (!req.auth?.userId) throw errors.unauthorized('Sessão não identificada.')
  return req.auth.userId
}

totpRouter.use('/auth/2fa', requireAuth)

/**
 * O QR Code como SVG num `data:` URI.
 *
 * ─── Por que SVG, e nao PNG ───────────────────────────────────────────
 * Ele e texto: nao ha codificacao de imagem, fica nitido em qualquer tamanho e
 * imprime bem — e imprimir a pagina de configuracao e o que muita gente faz.
 *
 * ─── Por que `data:` URI, e nao SVG embutido no HTML ──────────────────
 * O painel poe isto num `<img src>`, e a CSP declara `img-src 'self' data:`.
 * SVG embutido viria pelo `innerHTML`, que e o vetor que a propria CSP existe
 * para fechar — nao se abre um buraco para desenhar um quadrado.
 *
 * A margem de 4 modulos ("quiet zone") NAO e enfeite: sem ela, a camera nao
 * separa o codigo do fundo e a leitura falha de forma intermitente.
 */
function qrComoDataUri(texto: string): string {
  // 0 = a menor versao que couber. `M` = 15% de correcao de erro, o padrao dos
  // autenticadores: sobra tolerancia para tela suja ou foto tremida sem
  // inflar o codigo a ponto de a camera nao resolver os modulos.
  const codigo = qr(0, 'M')
  codigo.addData(texto)
  codigo.make()

  const n = codigo.getModuleCount()
  const margem = 4
  const lado = n + margem * 2

  let caminho = ''
  for (let linha = 0; linha < n; linha++) {
    for (let col = 0; col < n; col++) {
      if (codigo.isDark(linha, col)) caminho += `M${col + margem} ${linha + margem}h1v1h-1z`
    }
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges">` +
    `<rect width="${lado}" height="${lado}" fill="#fff"/>` +
    `<path d="${caminho}" fill="#000"/>` +
    `</svg>`

  // Preto no branco SEMPRE, mesmo no tema escuro: leitor de QR espera modulo
  // escuro sobre fundo claro, e inverter faz parte dos aplicativos recusar.
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`
}

// GET /auth/2fa — o estado, para a tela saber o que oferecer
totpRouter.get('/auth/2fa', async (req, res, next) => {
  try {
    const userId = usuarioDaSessao(req)
    const u = await prisma.users.findUnique({
      where: { id: BigInt(userId) },
      select: { totp_ativado_em: true, totp_segredo: true },
    })

    success(res, {
      ativo: u?.totp_ativado_em != null,
      ativado_em: u?.totp_ativado_em ?? null,
      // Distingue "nunca configurou" de "comecou e nao confirmou" — sem isso a
      // tela nao teria como oferecer "continuar de onde parou".
      configuracao_pendente: u?.totp_segredo != null && u.totp_ativado_em == null,
      resgates_disponiveis: u?.totp_ativado_em ? await totp.resgatesDisponiveis(userId) : 0,
    })
  } catch (e) {
    next(e)
  }
})

// POST /auth/2fa/iniciar — gera o segredo e devolve o QR Code
totpRouter.post('/auth/2fa/iniciar', async (req, res, next) => {
  try {
    const userId = usuarioDaSessao(req)
    const inicio = await totp.iniciarAtivacao(userId)

    success(
      res,
      { ...inicio, qrcode: qrComoDataUri(inicio.endereco) },
      'Leia o QR Code no seu aplicativo e digite o código para confirmar.'
    )
  } catch (e) {
    next(e)
  }
})

const codigoSchema = z.object({ codigo: z.string().min(1).max(32) })

// POST /auth/2fa/confirmar — o primeiro codigo certo LIGA o segundo fator
totpRouter.post('/auth/2fa/confirmar', async (req, res, next) => {
  try {
    const userId = usuarioDaSessao(req)
    const { codigo } = codigoSchema.parse(req.body ?? {})
    const r = await totp.confirmarAtivacao(userId, codigo, ipDoCliente(req))

    success(
      res,
      r,
      // A mensagem carrega o aviso porque os codigos aparecem UMA vez: eles
      // sao gravados como hash, e nem o suporte consegue mostra-los de novo.
      'Segundo fator ligado. Guarde os códigos de resgate agora — eles não serão mostrados outra vez.'
    )
  } catch (e) {
    next(e)
  }
})

const senhaSchema = z.object({ senha: z.string().min(1) })

// POST /auth/2fa/desligar — exige a SENHA, e nao so a sessao
totpRouter.post('/auth/2fa/desligar', async (req, res, next) => {
  try {
    const userId = usuarioDaSessao(req)
    const { senha } = senhaSchema.parse(req.body ?? {})
    await totp.desligar(userId, senha)

    success(res, null, 'Segundo fator desligado.')
  } catch (e) {
    next(e)
  }
})
