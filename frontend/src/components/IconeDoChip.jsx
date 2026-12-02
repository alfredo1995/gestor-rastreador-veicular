/**
 * O CHIP: a COR é a operadora, as ondas dizem se ele é MULTIOPERADORA.
 *
 * ─── A cor da operadora (06/10/2026) ──────────────────────────────────
 *
 * Pedido do dono: "ícone dos chips com sua respectiva cor — Claro vermelho,
 * TIM azul". Em 05/10 este ícone tinha deixado a operadora de fora de
 * propósito, com o argumento de que o cadastro tem quinze grafias para seis
 * operadoras e uma tabela por nome "nasceria errada na grafia número 17". O
 * argumento valia contra casar por nome EXATO; `utils/corDaOperadora.js` casa
 * por TRECHO sobre o nome normalizado, então "CHIPMAX BRASIL", "CHIP MAX 4G" e
 * "ALGAR/CHIP MAX" caem no lugar certo sem lista de exceções.
 *
 * Revendedor (Chip Max, TrackMax) continua em `currentColor`, cinza do texto:
 * é quem VENDE o chip, não quem transmite — são 246 dos 591, e pintá-los com
 * uma cor de marca inventaria um dado que o cadastro não tem.
 *
 * ─── As ondas ─────────────────────────────────────────────────────────
 *
 * `multioperadora` é um SIM que troca de rede sozinho quando a principal cai.
 * São poucos — 3 em 566, medidos em 05/10/2026 — e é justamente por serem
 * poucos que vale marcá-los: quando um veículo fica mudo numa região, saber
 * que aquele chip tinha rede reserva muda a conclusão.
 *
 * O ponto de partida é um SIM reconhecível: retângulo com o canto cortado e a
 * grade de contatos. Quem já trocou um chip reconhece a forma antes de ler.
 */
import { hexDaOperadora } from '../utils/corDaOperadora'

/**
 * O chip troca de rede sozinho? Aceita 1, '1', true e o nome do campo cru.
 *
 * NÃO exportada, pelo mesmo motivo do irmão `IconeDoRastreador`: arquivo que
 * exporta componente e função junto quebra o `react-refresh`, e nenhuma outra
 * tela precisa desta conta ainda.
 */
function ehMultioperadora(chip) {
  const v = typeof chip === 'object' && chip !== null
    ? (chip.multioperadora ?? chip.chip_multioperadora)
    : chip
  return v === 1 || v === '1' || v === true
}

export default function IconeDoChip({ chip, tamanho = 20, title, ...resto }) {
  const multi = ehMultioperadora(chip)
  // A operadora pode vir no objeto (`operadora`) ou com o apelido de quem
  // juntou as tabelas (`chip_operadora`, nas telas de rastreador e de OS).
  const cor = hexDaOperadora(
    typeof chip === 'object' && chip !== null
      ? (chip.operadora ?? chip.chip_operadora)
      : chip
  )
  return (
    <svg
      width={tamanho} height={tamanho} viewBox="0 0 24 24"
      // Sem operadora reconhecida, `currentColor`: o ícone herda a cor do
      // texto e some no fundo certo nos dois temas, como os outros do painel.
      fill={cor || 'currentColor'}
      role={title ? 'img' : 'presentation'}
      aria-hidden={title ? undefined : 'true'}
      {...resto}
    >
      {title && <title>{title}</title>}
      {/* Corpo do SIM com o canto cortado, e a janela de contatos VAZADA.
        *
        * Vazada com `fillRule="evenodd"`, e nao pintada de branco por cima:
        * branco sobre corpo branco some no tema escuro, e na previa o chip
        * virava uma folha em branco. O furo deixa passar o fundo do cartao. */}
      <path
        fillRule="evenodd"
        d="M5 4.6c0-1 .8-1.8 1.8-1.8h7.3L19 7.7v11.7c0 1-.8 1.8-1.8 1.8H6.8c-1 0-1.8-.8-1.8-1.8z
           M8.9 9.6h6.2a1.3 1.3 0 0 1 1.3 1.3v5a1.3 1.3 0 0 1-1.3 1.3H8.9a1.3 1.3 0 0 1-1.3-1.3v-5A1.3 1.3 0 0 1 8.9 9.6z"
      />
      {/* As trilhas do contato, DENTRO do furo: em `currentColor` elas aparecem
        * contra o fundo que o furo revelou, nos dois temas. */}
      <path d="M10.5 9.6h1.1v7.6h-1.1zM13.1 9.6h1.1v7.6h-1.1zM7.6 12.9h8.8v1.1H7.6z" />
      {multi && (
        /* As duas ondas do SIM que tem rede reserva. Ficam FORA do corpo, no
         * canto de baixo, para nao brigar com a grade de contatos — e so
         * aparecem nos 3 de 566 que realmente sao multioperadora. */
        <>
          <path d="M19.9 15.9a3.1 3.1 0 0 1 0 4.4l-1-1a1.7 1.7 0 0 0 0-2.4z" />
          <path d="M21.9 14.3a5.9 5.9 0 0 1 0 7.6l-1-1a4.5 4.5 0 0 0 0-5.6z" />
        </>
      )}
    </svg>
  )
}
