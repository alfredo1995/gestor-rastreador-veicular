/**
 * O RASTREADOR, com a TECNOLOGIA dele nas ondas.
 *
 * ─── Por que a tecnologia, e não outra coisa ──────────────────────────
 *
 * Porque é o único campo do aparelho que varia de verdade e muda o que você
 * faz. Medido em produção em 05/10/2026, nos 591 rastreadores:
 *
 *   4G 469 · 2G 80 · 3G 1 · (não informado) 41
 *   comodato: 591 em "não" — zero variação, não serve para nada
 *
 * E 2G não é detalhe de catálogo: as operadoras estão desligando a rede, e um
 * aparelho 2G é uma troca que vai ter de acontecer. Quem abre a montagem no
 * pátio precisa ver isso sem ler a ficha — por isso o número de ondas.
 *
 * ─── Uma onda por geração ─────────────────────────────────────────────
 *
 *   2G → uma onda      3G → duas      4G / NB-IoT / LTE → três
 *   sem tecnologia → nenhuma, e a caixa sozinha
 *
 * Nenhuma onda NÃO é o mesmo que "sem sinal": é "o cadastro não diz". O estado
 * de comunicação do aparelho é outra coisa, mora no Mapa, e misturar os dois
 * num ícone só faria o técnico achar que o rastreador está mudo quando o que
 * falta é preencher um campo.
 *
 * ─── E a COR é o modelo (06/10/2026) ──────────────────────────────────
 *
 * Mesma cor da pastilha de modelo ao lado, vinda de `utils/corDoModelo.js`.
 * As ondas dizem a GERAÇÃO (o que vai dar trabalho: 2G está sendo desligado);
 * a cor diz o APARELHO (o que você tem na mão). São as duas perguntas de quem
 * abre a tela de estoque, e cada uma ficou numa dimensão do desenho.
 */
import { hexDoModelo } from '../utils/corDoModelo'

/** Quantas ondas cada tecnologia desenha. */
const ONDAS = {
  '2G': 1,
  '3G': 2,
  '4G': 3,
  LTE: 3,
  '4G LTE': 3,
  'NB-IOT': 3,
  NBIOT: 3,
  CAT1: 3,
  'CAT-1': 3,
  'CAT-M1': 3,
  CATM1: 3,
  '5G': 3,
}

function normalizar(v) {
  if (!v) return null
  return String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()
}

/**
 * Quantas ondas o aparelho merece. `null` quando o cadastro não diz.
 *
 * NÃO exportada: o `react-refresh` reclama de arquivo que exporta componente e
 * função junto, e por enquanto só este desenho usa a conta. No dia em que outra
 * tela precisar, ela muda para `utils/`, ao lado de `tipoDoVeiculo`.
 */
function ondasDaTecnologia(aparelho) {
  const t = normalizar(
    typeof aparelho === 'string' ? aparelho : (aparelho?.tecnologia ?? aparelho?.device_tecnologia)
  )
  if (!t) return null
  if (ONDAS[t] != null) return ONDAS[t]
  // Cadastro livre: "4G LTE Cat-1", "2G/3G". Vale a MAIOR geração citada, que é
  // a que o aparelho de fato usa.
  if (/5G|4G|LTE|NB|CAT/.test(t)) return 3
  if (/3G/.test(t)) return 2
  if (/2G|GPRS|GSM/.test(t)) return 1
  return null
}

export default function IconeDoRastreador({ aparelho, tamanho = 20, title, ...resto }) {
  const ondas = ondasDaTecnologia(aparelho)
  /* A COR vem do MODELO, e e a mesma da pastilha ao lado (pedido do dono em
   * 06/10/2026, logo depois da cor da operadora nos chips). O desenho e igual
   * para todos os aparelhos — caixa, antena e ondas —, entao sem cor a lista
   * de 166 rastreadores mostra 166 icones identicos. Com ela, bate o olho e se
   * ve quantos modelos diferentes ha na tela. */
  const cor = hexDoModelo(
    typeof aparelho === 'object' && aparelho !== null
      ? (aparelho.modelo ?? aparelho.device_modelo)
      : aparelho
  )
  return (
    <svg
      width={tamanho} height={tamanho} viewBox="0 0 24 24"
      // Sem modelo cadastrado, `currentColor`: o icone herda a cor do texto, e
      // nao inventa um modelo que ninguem preencheu.
      fill={cor || 'currentColor'}
      role={title ? 'img' : 'presentation'}
      aria-hidden={title ? undefined : 'true'}
      {...resto}
    >
      {title && <title>{title}</title>}
      {/* A caixa do rastreador, com o LED e a fenda VAZADOS.
        *
        * Vazados, e nao desenhados por cima em branco: branco sobre corpo
        * branco some no tema escuro, e foi o que a previa mostrou — a caixa
        * virava um retangulo liso. Com `fillRule="evenodd"` o furo deixa passar
        * o fundo do cartao, qualquer que seja ele. */}
      <path
        fillRule="evenodd"
        d="M5 10.5h8.5a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V12.5a2 2 0 0 1 2-2z
           M7.35 17.2a1.15 1.15 0 1 0-2.3 0 1.15 1.15 0 0 0 2.3 0z
           M9.4 16.4h2.8a.8.8 0 0 1 0 1.6H9.4a.8.8 0 0 1 0-1.6z"
      />
      {/* A haste da antena sai da caixa; as ondas crescem dela. */}
      <path d="M14.1 10.5V6.3h1.6v4.2z" />
      {ondas >= 1 && <path d="M16.6 9.2a3.1 3.1 0 0 0 0-4.3l1.1-1.1a4.6 4.6 0 0 1 0 6.5z" />}
      {ondas >= 2 && <path d="M18.8 11.2a6.1 6.1 0 0 0 0-8.4l1.1-1.1a7.7 7.7 0 0 1 0 10.6z" />}
      {ondas >= 3 && <path d="M21 13.2a9.2 9.2 0 0 0 0-12.4l1.1-1.1a10.8 10.8 0 0 1 0 14.6z" />}
    </svg>
  )
}
