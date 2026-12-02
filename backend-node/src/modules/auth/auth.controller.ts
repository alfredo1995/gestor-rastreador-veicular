import { permissoesEfetivas, type MapaDePermissoes } from '../../core/permissoes.js'
import { TELAS } from '../../core/permissoes.catalogo.js'
import { modulosContratados } from '../../core/modulos-contratados.js'
import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as authService from './auth.service.js'
import * as totpService from './totp.service.js'
import { success } from '../../core/response.js'
import { ttlSeconds } from '../../core/jwt.js'
import { errors } from '../../core/response.js'
import { prisma } from '../../config/database.js'
import { agoraParaRevogacao } from '../../middleware/auth.js'
import { rateLimit, clearRateLimit } from '../../core/security.js'
import { ipDoCliente } from '../../core/ip-do-cliente.js'
import { anotarNaTrilha } from '../../middleware/trilha-de-auditoria.js'

const loginSchema = z.object({
  email: z.string().email(),
  senha: z.string().min(1),
})

/**
 * Limites de forca bruta no login — os mesmos que o backend PHP aplicava
 * (Core\Security): por IP para conter varredura, e por email para conter
 * ataque dirigido a uma conta a partir de varios IPs.
 *
 * A protecao existia no PHP e nao foi portada nesta migracao: o `ip` chegava
 * a ser extraido e repassado ao service, mas nenhuma chamada de rateLimit
 * era feita, deixando o login sem freio algum.
 */
const LIMITE_IP = { acao: 'login_ip', tentativas: 5, janelaSegundos: 300 }
/**
 * O limite por conta e por (E-MAIL + IP), e nao so por e-mail.
 *
 * So por e-mail, qualquer pessoa da internet trancava a conta de qualquer
 * outra: dez senhas erradas a cada quinze minutos e o dono nunca mais entra,
 * mesmo digitando a senha certa. Inclusive o super_admin. Isso e negacao de
 * servico com dez requisicoes (analise de 17/09/2026).
 *
 * Por par, o atacante de outro IP nao alcanca a sessao do dono — ele so
 * queima a propria cota. E o ataque dirigido a uma conta a partir de VARIOS
 * IPs, que era o motivo do limite por e-mail, continua contido pelo teto
 * abaixo, cinco vezes maior: passar dele exige uma botnet, nao um script.
 */
const LIMITE_EMAIL_IP = { acao: 'login_email_ip', tentativas: 10, janelaSegundos: 900 }
const LIMITE_EMAIL_GLOBAL = { acao: 'login_email', tentativas: 50, janelaSegundos: 900 }

export const login: RequestHandler = async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body)
    const ip = ipDoCliente(req)
    const email = input.email.toLowerCase()

    if (!(await rateLimit(LIMITE_IP.acao, ip, LIMITE_IP.tentativas, LIMITE_IP.janelaSegundos))) {
      throw errors.tooMany('Muitas tentativas de login. Tente novamente em alguns minutos.')
    }
    const chaveEmailIp = `${email}|${ip}`
    if (!(await rateLimit(LIMITE_EMAIL_IP.acao, chaveEmailIp, LIMITE_EMAIL_IP.tentativas, LIMITE_EMAIL_IP.janelaSegundos))) {
      throw errors.tooMany('Muitas tentativas de login. Tente novamente em alguns minutos.')
    }
    if (!(await rateLimit(LIMITE_EMAIL_GLOBAL.acao, email, LIMITE_EMAIL_GLOBAL.tentativas, LIMITE_EMAIL_GLOBAL.janelaSegundos))) {
      throw errors.tooMany('Muitas tentativas de login. Tente novamente em alguns minutos.')
    }

    const result = await authService.login({ email: input.email, senha: input.senha, ip })

    // ─── Parou no primeiro fator ────────────────────────────────────────
    //
    // A senha estava certa, e isso NAO e entrar. Nada de trilha ("entrou") e
    // nada de zerar o limite de tentativas: os contadores existem para conter
    // quem esta adivinhando, e quem tem a senha e nao tem o codigo e
    // exatamente o caso que eles precisam continuar contando.
    if ('requer_segundo_fator' in result) {
      success(res, result, 'Digite o código do seu aplicativo autenticador.')
      return
    }

    // Sem isto o login entra na trilha ANONIMO: `/auth/login` e rota publica,
    // entao nao ha `req.auth` quando o gravador roda, e o evento mais
    // consultado de qualquer auditoria ("quem entrou, e de onde") ficaria sem
    // dono e sem empresa. Ver middleware/trilha-de-auditoria.ts.
    //
    // So no sucesso: na tentativa negada o sistema nao sabe quem tentou, e
    // atribuir a empresa pelo e-mail digitado seria acreditar no que o
    // atacante escreveu. Ali fica so o e-mail, como tentativa.
    anotarNaTrilha(req, {
      tenantId: result.tenant_id,
      usuarioId: result.user.id,
      usuarioNome: result.user.nome,
      resumo: `entrou: ${result.user.email}`,
    })

    // Login valido zera os contadores: quem sabe a senha nao deve ser punido
    // por tentativas anteriores (proprias ou de terceiros no mesmo IP).
    await Promise.all([
      clearRateLimit(LIMITE_IP.acao, ip),
      clearRateLimit(LIMITE_EMAIL_IP.acao, `${email}|${ip}`),
      clearRateLimit(LIMITE_EMAIL_GLOBAL.acao, email),
    ])

    success(res, result, 'Login realizado com sucesso.')
  } catch (err) {
    next(err)
  }
}

/**
 * O SEGUNDO PASSO do login.
 *
 * Rota PUBLICA, e tem de ser: quem chega aqui ainda nao tem token — e o token
 * e justamente o que ela entrega. O que autoriza e o desafio assinado, que
 * carrega de quem ele e e quando morre.
 *
 * O limite de tentativas do CODIGO vive no service (por usuario E por IP);
 * aqui fica so o limite por IP da rota, contra quem dispara desafios em massa.
 */
const segundoFatorSchema = z.object({
  desafio: z.string().min(1),
  // `max` porque o codigo de resgate tem 14 caracteres com os hifens e o do
  // aplicativo tem 6. Campo sem teto aceitaria um corpo de megabytes.
  codigo: z.string().min(1).max(32),
})

export const loginSegundoFator: RequestHandler = async (req, res, next) => {
  try {
    const input = segundoFatorSchema.parse(req.body)
    const ip = ipDoCliente(req)

    if (!(await rateLimit('login_2fa_ip', ip, 20, 300))) {
      throw errors.tooMany('Muitas tentativas. Tente novamente em alguns minutos.')
    }

    const userId = totpService.lerDesafio(input.desafio)
    const via = await totpService.conferirNoLogin(userId, input.codigo, ip)

    const result = await authService.sessaoDoUsuario(userId)

    anotarNaTrilha(req, {
      tenantId: result.tenant_id,
      usuarioId: result.user.id,
      usuarioNome: result.user.nome,
      // O MEIO fica registrado: entrar por codigo de resgate significa que a
      // pessoa perdeu o aplicativo, e e isso que se procura depois.
      resumo: `entrou com segundo fator (${via}): ${result.user.email}`,
    })

    await clearRateLimit('login_2fa_ip', ip)

    const restantes = via === 'resgate' ? await totpService.resgatesDisponiveis(userId) : null

    success(
      res,
      { ...result, resgates_restantes: restantes },
      restantes == null
        ? 'Login realizado com sucesso.'
        : `Login realizado com um código de resgate. Restam ${restantes}.`
    )
  } catch (err) {
    next(err)
  }
}

/**
 * Campos do tenant que o `/me` devolve em `tenant`.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 * A tela de Integracoes le `me.tenant` desde sempre, e `tenant` nunca foi
 * devolvido aqui: o resultado era `{}`, e as cinco integracoes apareciam
 * vazias. Quatro delas estavam certas por acaso — nada configurado —, mas o
 * cartao da Plataforma de Rastreamento dizia **manual** para uma empresa em
 * modo API, porque `manual` e o ultimo galho do fallback quando nao ha dado.
 * Errar mostrando o padrao e a pior forma de errar: parece resposta.
 *
 * ─── Por que uma lista, e nao o registro inteiro ──────────────────────
 * `tenants` guarda `api_senha`, `api_token`, `integ_*_token`, `integ_smtp_senha`
 * e `portal_api_token_hash`. Devolver a linha toda poria as credenciais da
 * plataforma no JSON de toda troca de tela, para qualquer perfil logado.
 * A lista abaixo e so o que a tela mostra.
 */
const TENANT_PARA_O_ME = {
  modo_operacao: true,
  api_plataforma: true,
  api_url: true,
  api_porta: true,
  integ_whatsapp_url: true,
  integ_whatsapp_session: true,
  integ_billing_tipo: true,
  integ_billing_url: true,
  integ_smtp_host: true,
  integ_smtp_porta: true,
  integ_smtp_usuario: true,
  integ_smtp_criptografia: true,
  integ_smtp_remetente: true,
  integ_sms_provedor: true,
  integ_sms_url: true,
  integ_sms_remetente: true,
  empresa_nome: true,
  nome_fantasia: true,
} as const

/**
 * Segredos NAO saem daqui. A tela so precisa saber se existe algo gravado,
 * para desenhar os bullets — entao vai um booleano no lugar do valor.
 */
const SEGREDOS_DO_TENANT = {
  api_senha: true,
  api_token: true,
  integ_whatsapp_token: true,
  integ_billing_token: true,
  integ_smtp_senha: true,
  integ_sms_token: true,
} as const

function preenchido(v: unknown): boolean {
  return typeof v === 'string' && v.trim() !== ''
}

export const me: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) throw errors.unauthorized()
    // Acresce branding (logo + nome do tenant) e modo_operacao ao /me para
    // o frontend recarregar identidade visual sem precisar de novo login.
    let tenant_logo_url: string | null = null
    let tenant_nome: string | null = null
    let modo_operacao = 'manual'
    let tenant: Record<string, unknown> | null = null
    if (req.auth.tenantId) {
      // O logo saiu de `tenant_settings.empresa_logo_url` para `tenants.logo_url`
      // em 21/08/2026, junto do resto do cadastro da empresa. Uma consulta a
      // menos aqui, e o dado passa a vir da mesma tabela que o nome que o
      // acompanha na tela.
      const t = await prisma.tenants.findFirst({
        where: { id: BigInt(req.auth.tenantId) },
        select: { ...TENANT_PARA_O_ME, ...SEGREDOS_DO_TENANT, logo_url: true },
      })
      tenant_logo_url = (t?.logo_url as string | null) ?? null
      tenant_nome = t?.nome_fantasia || t?.empresa_nome || null
      modo_operacao = t?.modo_operacao ?? 'manual'

      if (t) {
        const visivel: Record<string, unknown> = {}
        for (const campo of Object.keys(TENANT_PARA_O_ME)) {
          visivel[campo] = (t as Record<string, unknown>)[campo] ?? null
        }
        // Cada segredo vira `<campo>_configurado: boolean`. O nome muda de
        // proposito: se um dia alguem devolver o valor real por engano, o
        // contrato quebra em vez de vazar em silencio.
        for (const campo of Object.keys(SEGREDOS_DO_TENANT)) {
          visivel[`${campo}_configurado`] = preenchido((t as Record<string, unknown>)[campo])
        }
        tenant = visivel
      }
    }
    // O menu e as telas leem daqui o que esta conta ve e altera — o MESMO
    // calculo que a API usa para recusar (`core/permissoes.ts`). `telas` leva
    // os prefixos para a tela descobrir a propria permissao pelo endpoint.
    const permissoes = {
      personalizado: !!req.auth.permissoes,
      efetivas: permissoesEfetivas(req.auth.perfil, (req.auth.permissoes ?? null) as MapaDePermissoes | null),
      telas: TELAS.map((t) => ({ chave: t.chave, prefixos: t.prefixos })),
    }
    // Os modulos pagos que a empresa contratou: o menu esconde o que nao foi
    // (Nota Fiscal, por exemplo). Ver core/modulos-contratados.ts.
    const modulos_contratados = req.auth.tenantId ? await modulosContratados(req.auth.tenantId) : []
    success(res, { ...req.auth.user, tenant, tenant_logo_url, tenant_nome, modo_operacao, permissoes, modulos_contratados })
  } catch (err) {
    next(err)
  }
}

/**
 * Sair da conta DERRUBA as sessoes daquele usuario.
 *
 * Ate 17/09/2026 esta rota so respondia 200 ("JWT stateless: logout limpa
 * client-side"). Quem clicava em Sair por desconfiar de um acesso indevido
 * nao desfazia nada: o token continuava valendo, e renovavel para sempre.
 *
 * Derruba TODAS as sessoes do usuario, e nao so a que chamou: quem sai por
 * suspeita quer exatamente isso, e o JWT nao carrega identidade de sessao.
 * O preco e o celular do proprio dono pedir login de novo.
 */
export const logout: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.auth?.userId
    if (userId) {
      await prisma.users.update({
        where: { id: BigInt(userId) },
        data: { sessoes_validas_apos: agoraParaRevogacao(), updated_at: new Date() },
      })
    }
    success(res, null, 'Logout realizado com sucesso.')
  } catch (err) {
    next(err)
  }
}

export const refresh: RequestHandler = async (req, res, next) => {
  try {
    const auth = req.headers.authorization ?? ''
    const match = auth.match(/Bearer\s+(.+)/i)
    if (!match || !match[1]) throw errors.unauthorized('Token não fornecido.')

    const newToken = await authService.refreshToken(match[1])
    success(res, {
      access_token: newToken,
      token_type: 'bearer',
      expires_in: ttlSeconds(),
    }, 'Token renovado com sucesso.')
  } catch (err) {
    next(err)
  }
}
