import { randomInt } from 'node:crypto'
import { prisma } from '../config/database.js'

/**
 * Codigo de indicacao do cliente.
 *
 * ─── Por que precisa de aleatoriedade ─────────────────────────────
 * O codigo aparece na URL de uma rota PUBLICA:
 *
 *   GET /api/portal/indique/:code
 *
 * Quem acerta um codigo existente descobre o nome do cliente indicador e o
 * nome da empresa, e pode registrar indicacoes em nome dele. Se os codigos
 * forem sequenciais (IND0001, IND0002...), varrer a base inteira e trivial —
 * o rate limit por IP atrasa, mas nao resolve, porque o espaco de busca e
 * pequeno demais.
 *
 * ─── O alfabeto ───────────────────────────────────────────────────
 * Sem 0/O, 1/I/L e 5/S: o codigo e lido em voz alta, digitado a mao e
 * impresso em material de divulgacao. Confundir caractere gera indicacao
 * perdida e reclamacao de cliente.
 *
 * Com 8 caracteres num alfabeto de 28, sao ~28^8 = 3,7x10^11 combinacoes.
 * Mesmo com uma base de 100 mil clientes, a chance de acertar um codigo por
 * tentativa fica em torno de 1 em 3,7 milhoes.
 */

const ALFABETO = 'ABCDEFGHJKMNPQRTUVWXYZ2346789'
const COMPRIMENTO = 8
const PREFIXO = 'IND'
const MAX_TENTATIVAS = 10

/** Gera um codigo sem consultar o banco. */
export function gerarCodigoIndicacao(): string {
  let s = ''
  for (let i = 0; i < COMPRIMENTO; i++) {
    // randomInt do node:crypto — Math.random nao serve para identificador
    // que protege acesso.
    s += ALFABETO[randomInt(ALFABETO.length)]
  }
  return `${PREFIXO}${s}`
}

/**
 * Gera um codigo garantidamente livre.
 *
 * A coluna e UNIQUE, entao uma colisao viraria erro na criacao do cliente.
 * Com o espaco de busca acima a colisao e improvavel, mas verificar custa uma
 * consulta barata e evita falha em cadastro — que e o momento em que o usuario
 * menos entenderia o erro.
 */
export async function gerarCodigoIndicacaoUnico(): Promise<string> {
  for (let i = 0; i < MAX_TENTATIVAS; i++) {
    const codigo = gerarCodigoIndicacao()
    const existe = await prisma.clients.findFirst({
      where: { referral_code: codigo },
      select: { id: true },
    })
    if (!existe) return codigo
  }
  // Dez colisoes seguidas indica problema real (alfabeto reduzido por engano,
  // base gigantesca), nao azar — falhar alto e melhor que gerar duplicado.
  throw new Error('nao foi possivel gerar codigo de indicacao unico apos 10 tentativas')
}

/** `true` se o codigo tem o formato esperado — usado para recusar cedo. */
export function pareceCodigoDeIndicacao(codigo: string): boolean {
  const re = new RegExp(`^${PREFIXO}[${ALFABETO}]{${COMPRIMENTO}}$`)
  return re.test(codigo.trim().toUpperCase())
}
