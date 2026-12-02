import { prisma } from '../config/database.js'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'

/**
 * O DOMINIO POR ONDE O CLIENTE *DAQUELA* EMPRESA ALCANCA O SISTEMA.
 *
 * ─── O defeito que este arquivo corrige ───────────────────────────────
 *
 * `core/url-publica.ts` monta todo link que vai ao cliente final a partir de
 * `APP_URL`, e `APP_URL` e UMA por processo. Numa instalacao com varias
 * empresas — que e o caso desde sempre — isso significa que o cliente da
 * empresa X recebe a cobranca, a pesquisa de satisfacao e o contrato para
 * assinar num dominio que nao e o dela, e que o PDF do contrato dela imprime
 * o endereco de conferencia com a marca de outra.
 *
 * A coluna `tenants.dns_rastor` existe desde o PHP e aparece na tela de
 * Cadastro da Empresa com o rotulo "Dominio proprio"
 * (`modules/empresa/empresa.catalogo.ts`). Ate 24/09/2026 **nada no sistema
 * lia essa coluna**: o super_admin digitava o dominio da empresa, salvava, nao
 * dava erro nenhum — e continuava tudo saindo no dominio da instalacao. E o
 * mesmo formato de defeito que este repositorio ja registrou seis vezes: a
 * configuracao existe, nao reclama, e nao faz efeito. Pior aqui do que em
 * outros lugares, porque a tela PROMETE marca propria e quem confia nela so
 * descobre pelo cliente do outro lado.
 *
 * ─── O que este arquivo NAO faz ───────────────────────────────────────
 *
 * Ele nao roteia nada. O dominio continua sem participar de autenticacao: o
 * tenant sai do JWT, e nao do `Host` — cabecalho que qualquer um forja. Aqui
 * o dominio e so a MARCA com que o link sai. Um `Host` falsificado nao abre
 * porta nenhuma porque nada le `Host`.
 *
 * Ele tambem nao faz o dominio funcionar. Apontar o DNS para esta VPS e
 * emitir o certificado continuam sendo trabalho de servidor
 * (`deploy/vps/nginx-painel.modelo.conf` + certbot). Gravar `dns_rastor` de um
 * dominio que nao resolve, ou cujo certificado venceu, produz link que abre
 * com erro de seguranca na mao do cliente — e nada aqui percebe isso.
 */

/**
 * Quanto tempo o dominio de uma empresa fica lembrado.
 *
 * A regua de cobranca monta um link por fatura, em serie: sem cache, uma
 * rodada de 500 faturas faria 500 consultas identicas a `tenants`. Com 60
 * segundos, a rodada inteira faz uma.
 *
 * O preco, dito na cara: trocar o dominio na tela leva ate um minuto para
 * valer nos links. E aceitavel porque a troca e rara e ninguem a faz no meio
 * de uma cobranca; o contrario — consultar sempre — pagaria um custo a cada
 * mensagem para um dado que muda uma vez por ano.
 */
const LEMBRAR_POR_MS = 60_000

const lembrados = new Map<string, { base: string; ate: number }>()

/**
 * Host valido: rotulos separados por ponto, com TLD, e porta opcional.
 *
 * Nao aceita caminho, nao aceita `usuario@`, nao aceita espaco. O campo e
 * texto livre digitado a mao, e o que se combate aqui e o valor QUASE certo:
 * `painel.empresa.com.br/` ou `https://painel.empresa.com.br/painel` viram
 * link que abre em 404 em vez de abrir a fatura.
 */
const HOST_VALIDO = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+(:\d{1,5})?$/

/**
 * Transforma o que foi digitado em `dns_rastor` numa base de URL, ou em nada.
 *
 * Aceita com ou sem esquema — a tela sugere `rastor.empresa.com.br`, sem
 * `https://`, e obrigar o esquema faria metade dos cadastros serem recusados
 * por um detalhe que o sistema sabe completar.
 *
 * **`http://` e recusado**, e nao promovido a `https://`. Promover em silencio
 * seria decidir por conta propria que existe certificado do outro lado; quem
 * escreveu `http://` de proposito receberia HTTPS sem saber, e quem escreveu
 * por engano nunca saberia do engano. Recusar cai no `APP_URL`, que e o
 * dominio que comprovadamente tem certificado.
 *
 * Devolve `null` para qualquer coisa que nao sirva — e `null` aqui significa
 * "usa o dominio da instalacao", nunca "manda link quebrado".
 */
export function normalizarDominioProprio(bruto: unknown): string | null {
  if (typeof bruto !== 'string') return null

  const texto = bruto.trim().replace(/\/+$/, '')
  if (!texto) return null
  if (/^http:\/\//i.test(texto)) return null

  const host = texto.replace(/^https:\/\//i, '').toLowerCase()
  if (!HOST_VALIDO.test(host)) return null

  return `https://${host}`
}

/**
 * A base publica da empresa: o dominio proprio dela, ou o da instalacao.
 *
 * NUNCA lanca e nunca devolve vazio. Esta funcao e chamada no meio do envio de
 * cobranca, de contrato e de pesquisa — um erro de banco aqui nao pode virar
 * mensagem que deixou de sair. Falhou a consulta, cai no `APP_URL`: o link
 * fica com a marca errada, que e ruim, e nao inexistente, que e pior.
 */
export async function baseDoTenant(tenantId: number | bigint | null | undefined): Promise<string> {
  const padrao = env.APP_URL.replace(/\/+$/, '')
  if (tenantId === null || tenantId === undefined) return padrao

  const chave = String(tenantId)
  const lembrado = lembrados.get(chave)
  if (lembrado && lembrado.ate > Date.now()) return lembrado.base

  let base = padrao
  try {
    const t = await prisma.tenants.findUnique({
      where: { id: BigInt(tenantId) },
      select: { dns_rastor: true },
    })
    const proprio = normalizarDominioProprio(t?.dns_rastor)
    if (proprio) base = proprio
    else if (t?.dns_rastor) {
      // O campo foi preenchido e nao serve. Sem este aviso, o sintoma para
      // quem cadastrou e nenhum: ele digita, salva, e os links continuam
      // saindo no dominio antigo sem explicacao.
      logger.warn(
        { tenantId: chave, dns_rastor: t.dns_rastor },
        'dominio proprio invalido, ignorado; links saem em APP_URL'
      )
    }
  } catch (e) {
    logger.warn({ tenantId: chave, err: e }, 'nao foi possivel ler o dominio proprio; usando APP_URL')
  }

  lembrados.set(chave, { base, ate: Date.now() + LEMBRAR_POR_MS })
  return base
}

/**
 * Esquece o que foi lembrado.
 *
 * Existe para o teste, que troca `dns_rastor` e confere o link no mesmo
 * segundo — sem isto ele leria o valor de um minuto atras e passaria (ou
 * falharia) por motivo nenhum.
 */
export function esquecerDominiosDoTenant(): void {
  lembrados.clear()
}
