import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { env } from '../config/env.js'

/**
 * Para onde o sistema pode fazer requisicao de saida.
 *
 * ─── O ataque que isto fecha ──────────────────────────────────────────
 * Varias URLs de destino vem do BANCO ou do CORPO da requisicao — a URL da
 * plataforma de rastreamento, a do provedor de WhatsApp, a do gateway de SMS,
 * a que o importador de plataformas recebe em `POST /api/migration/read-tables`.
 * Nada conferia para onde elas apontavam.
 *
 * Como a API roda numa rede Docker junto com o banco e o nginx, um admin de
 * qualquer empresa podia gravar `http://mariadb:3306` ou
 * `http://127.0.0.1:3000` e usar o sistema como sonda: a mensagem de erro
 * (recusou / demorou / respondeu) ja diz se a porta esta aberta, e quando a
 * resposta e um JSON o corpo volta inteiro. Pior no caso das integracoes: o
 * `Authorization: Bearer <credencial do tenant>` sai junto, entregando a
 * credencial ao host que o atacante escolheu.
 *
 * O endereco de metadados das nuvens (169.254.169.254) e o caso classico: ele
 * responde sem autenticacao e devolve credencial da instancia.
 *
 * ─── O que fica de fora ───────────────────────────────────────────────
 * A checagem resolve o nome e olha o IP. Entre a resolucao e a conexao, um DNS
 * hostil pode responder outro endereco (DNS rebinding) — fechar isso exigiria
 * conectar no IP ja validado, prendendo o Host no header. Nao esta feito, e
 * fica registrado aqui: o que este modulo garante e que nome que RESOLVE para
 * a rede interna nao passa.
 */

/**
 * IPv6 por extenso: 16 bytes. `null` quando nao da para ler.
 *
 * ─── Por que ler o endereco, e nao casar texto ────────────────────────
 * Ate 16/09/2026 o IPv4 mapeado era reconhecido por regex sobre a forma
 * `::ffff:127.0.0.1`. Mas o `URL` do Node NORMALIZA o host:
 * `http://[::ffff:127.0.0.1]` chega aqui como `::ffff:7f00:1`, em hexadecimal,
 * e a regex nao casava — loopback, metadados da nuvem
 * (`[::ffff:169.254.169.254]`) e a rede do Docker passavam como "externos".
 * Comparar BYTES elimina a dependencia de como o endereco foi escrito.
 */
function bytesDoV6(ip: string): number[] | null {
  const grupos = gruposDoV6(sufixoV4EmHex(ip.toLowerCase().split('%')[0] ?? ''))
  if (!grupos || !grupos.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  return grupos.flatMap((g) => {
    const v = parseInt(g, 16)
    return [v >> 8, v & 0xff]
  })
}

/** `::ffff:1.2.3.4` -> `::ffff:102:304`. Octeto acima de 255 vira texto ilegivel. */
function sufixoV4EmHex(texto: string): string {
  const v4 = texto.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (!v4) return texto
  const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number]
  if (Math.max(a, b, c, d) > 255) return 'ilegivel'
  return texto.slice(0, v4.index) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16)
}

/** Os 8 grupos, com o `::` expandido. `null` quando a contagem nao fecha. */
function gruposDoV6(texto: string): string[] | null {
  const partes = texto.split('::')
  if (partes.length > 2) return null
  const lado = (p: string | undefined) => (p ? p.split(':') : [])
  if (partes.length === 1) return lado(partes[0]).length === 8 ? lado(partes[0]) : null
  const esquerda = lado(partes[0])
  const direita = lado(partes[1])
  const faltam = 8 - esquerda.length - direita.length
  return faltam < 0 ? null : [...esquerda, ...Array<string>(faltam).fill('0'), ...direita]
}

const zerados = (b: number[], de: number, ate: number) => b.slice(de, ate).every((x) => x === 0)

/** O IPv4 embutido no IPv6, quando o endereco e uma das formas que embutem. */
function v4Embutido(b: number[]): string | null {
  const mapeado = zerados(b, 0, 10) && b[10] === 0xff && b[11] === 0xff     // ::ffff:0:0/96
  const compativel = zerados(b, 0, 12)                                       // ::/96
  const nat64 = b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b[0] === 0 && zerados(b, 4, 12) // 64:ff9b::/96
  return mapeado || compativel || nat64 ? b.slice(12).join('.') : null
}

function ehInternoV6(ip: string): boolean {
  const b = bytesDoV6(ip)
  if (!b) return true                                               // ilegivel: recusa
  if (zerados(b, 0, 15) && (b[15] ?? 0) <= 1) return true           // :: e ::1
  const v4 = v4Embutido(b)
  if (v4) return ehInterno(v4)
  const [p0 = 0, p1 = 0] = b
  // unique local fc00::/7, link-local fe80::/10, multicast ff00::/8
  return (p0 & 0xfe) === 0xfc || (p0 === 0xfe && (p1 & 0xc0) === 0x80) || p0 === 0xff
}

/** Faixas que nunca sao destino legitimo de integracao. */
function ehInterno(ip: string): boolean {
  if (isIP(ip) === 6) return ehInternoV6(ip)

  const o = ip.split('.').map(Number)
  if (o.length !== 4 || o.some((n) => Number.isNaN(n))) return true  // ilegivel: recusa
  const [a, b] = o as [number, number, number, number]

  if (a === 0) return true                       // 0.0.0.0/8
  if (a === 10) return true                      // 10/8
  if (a === 127) return true                     // loopback
  if (a === 169 && b === 254) return true        // link-local, inclui metadados da nuvem
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true  // CGNAT, 100.64/10
  if (a >= 224) return true                      // multicast e reservado
  return false
}

export class DestinoRecusado extends Error {
  constructor(motivo: string) {
    super(motivo)
    this.name = 'DestinoRecusado'
  }
}

/**
 * Recusa a saida quando o destino nao e legitimo. Lanca `DestinoRecusado`.
 *
 * `HTTP_PERMITIR_REDE_INTERNA=true` desliga a checagem — existe para
 * desenvolvimento contra um servico local, e nao para producao.
 */
export async function exigirDestinoPermitido(url: string): Promise<void> {
  if (env.HTTP_PERMITIR_REDE_INTERNA) return
  await validarDestino(url)
}

/**
 * A checagem em si, separada da chave que a liga.
 *
 * Existe assim porque a suite de testes precisa desligar a trava para apontar
 * o cliente da plataforma para um servidor local — e, se a validacao morasse
 * atras dessa mesma chave, ela ficaria sem teste nenhum justamente por causa
 * disso. Aqui a politica fica na borda e a regra continua verificavel.
 */
async function validarDestino(url: string): Promise<void> {
  let alvo: URL
  try {
    alvo = new URL(url)
  } catch {
    throw new DestinoRecusado('URL invalida.')
  }

  if (alvo.protocol !== 'http:' && alvo.protocol !== 'https:') {
    throw new DestinoRecusado(`Protocolo nao permitido: ${alvo.protocol}`)
  }

  const host = alvo.hostname.replace(/^\[|\]$/g, '')
  if (!host) throw new DestinoRecusado('URL sem host.')

  // Nome de servico da rede do compose (`mariadb`, `api`, `web`) nao tem ponto.
  // Um dominio publico sempre tem. Recusar cedo evita depender do resolvedor.
  if (isIP(host) === 0 && !host.includes('.')) {
    throw new DestinoRecusado(`Host da rede interna: ${host}`)
  }

  if (isIP(host) !== 0) {
    if (ehInterno(host)) throw new DestinoRecusado(`Endereco de rede interna: ${host}`)
    return
  }

  let enderecos: Array<{ address: string }>
  try {
    enderecos = await lookup(host, { all: true })
  } catch {
    throw new DestinoRecusado(`Nao foi possivel resolver o host: ${host}`)
  }

  // TODOS precisam ser externos: um nome que responde com dois enderecos, um
  // publico e um interno, nao pode passar pelo publico.
  for (const e of enderecos) {
    if (ehInterno(e.address)) {
      throw new DestinoRecusado(`O host ${host} aponta para a rede interna (${e.address}).`)
    }
  }
}

/** Exportados para teste: a regra, sem a chave que a liga ou desliga. */
export const _ehInterno = ehInterno
export const _validarDestino = validarDestino
