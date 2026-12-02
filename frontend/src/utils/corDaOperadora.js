/**
 * A COR DA OPERADORA — vermelho é Claro, azul é TIM, roxo é Vivo.
 *
 * Pedido do dono em 06/10/2026: "ícone dos chips com sua respectiva cor".
 * Numa lista de 166 chips, todas as pastilhas de operadora eram roxas — a cor
 * não dizia nada, e descobrir de quem é a linha exigia ler palavra por palavra.
 *
 * ─── Por que isto não é uma tabela simples ────────────────────────────
 *
 * O cadastro de produção tem QUINZE grafias para seis operadoras (medido em
 * 06/10/2026): "CHIP MAX", "CHIPMAX BRASIL", "CHIP MAX 4G", "ALGAR/CHIP MAX",
 * "CHIP MAX/ALGAR", "CHIP TRACK MAX", "VIVO M2M"... Casar por igualdade exata
 * deixaria a maioria sem cor, e foi por isso que o ícone do chip, em 05/10,
 * escolheu marcar `multioperadora` em vez da operadora: a tabela de cores por
 * nome "nasceria errada no primeiro cadastro com a grafia número 17".
 *
 * A saída é casar por TRECHO, sobre o nome normalizado (sem acento, sem espaço,
 * em caixa alta) — e numa ORDEM que resolve os nomes compostos: "ALGAR/CHIP
 * MAX" é uma linha da Algar revendida pela Chip Max, então vale Algar.
 *
 * ─── Revendedor não é operadora ───────────────────────────────────────
 *
 * "Chip Max", "TrackMax" e "Max" são quem VENDE o chip, não quem transmite.
 * Eles ficam em cinza de propósito: a cor neutra é a informação de que ali
 * ninguém sabe (ainda) qual é a rede. São 246 dos 591 chips — mais de um
 * terço do parque —, e pintá-los com uma cor de marca inventaria um dado.
 */

/** Sem acento, sem espaço, em caixa alta: "Vivo M2M" e "VIVO  m2m" viram o mesmo. */
function normalizar(nome) {
  return String(nome ?? '')
    .normalize('NFD')
    // O intervalo dos acentos vai em escapes, e nao nos caracteres literais:
    // a forma literal depende de o arquivo continuar em UTF-8 por toda a vida
    // dele, e este repositorio ja converteu fim de linha e codificacao mais de
    // uma vez. Em escape, o padrao sobrevive a qualquer reencode.
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
}

/**
 * A ordem IMPORTA: o primeiro trecho que casar vence.
 *
 * As operadoras de verdade vêm antes dos revendedores, para que
 * "ALGAR/CHIP MAX" seja lida como Algar — a rede é dela. E `MAX` fica por
 * último, porque é o trecho mais curto e casaria dentro de "CHIPMAX".
 */
const OPERADORAS = [
  // O hexadecimal NAO e o pantone exato da marca, e isto e deliberado.
  //
  // O painel segue o tema do sistema, entao o mesmo icone e desenhado sobre
  // cartao claro E sobre cartao escuro. Os tons oficiais da Vivo (#660099) e
  // da TIM (#004691) tem luminancia ~48 e ~58: sobre o cartao escuro
  // (luminancia ~28) viram uma mancha que nao se le. O que precisa sobreviver
  // aqui e o RECONHECIMENTO — roxo e Vivo, azul e TIM, vermelho e Claro —, e
  // nao a fidelidade de marca. Por isso cada cor foi clareada ate ficar entre
  // 85 e 160 de luminancia, a faixa que funciona nos dois fundos.
  { trecho: 'VIVO', rotulo: 'Vivo', chip: 'purple', cor: '#8E24C8' },
  { trecho: 'CLARO', rotulo: 'Claro', chip: 'red', cor: '#E33B2E' },
  { trecho: 'TIM', rotulo: 'TIM', chip: 'blue', cor: '#2878D0' },
  { trecho: 'OI', rotulo: 'Oi', chip: 'yellow', cor: '#E0A000' },
  { trecho: 'ALGAR', rotulo: 'Algar', chip: 'green', cor: '#2BA35C' },
  { trecho: 'ARQIA', rotulo: 'Arqia', chip: 'orange', cor: '#F0812C' },
  { trecho: 'VODAFONE', rotulo: 'Vodafone', chip: 'red', cor: '#E33B2E' },
  { trecho: 'TRACKMAX', rotulo: 'TrackMax', chip: 'gray', cor: null },
  { trecho: 'CHIPMAX', rotulo: 'Chip Max', chip: 'gray', cor: null },
  { trecho: 'MAX', rotulo: 'Max', chip: 'gray', cor: null },
]

/** A operadora reconhecida, ou `null` quando o nome não casa com nenhuma. */
export function operadoraDe(nome) {
  const n = normalizar(nome)
  if (!n) return null
  return OPERADORAS.find((o) => n.includes(o.trecho)) ?? null
}

/**
 * A cor da pastilha, no vocabulário de cores do `CrudPage`
 * (`blue`, `purple`, `green`, `orange`, `red`, `yellow`, `gray`).
 *
 * Operadora desconhecida cai em cinza — a mesma cor dos revendedores, e pelo
 * mesmo motivo: ninguém sabe qual é a rede.
 */
export function corDaOperadora(nome) {
  return operadoraDe(nome)?.chip ?? 'gray'
}

/** A cor de marca em hexadecimal, para desenho (ícone). `null` sem marca. */
export function hexDaOperadora(nome) {
  return operadoraDe(nome)?.cor ?? null
}

/** Para a varredura e para quem precisar listar o que o sistema reconhece. */
export const OPERADORAS_CONHECIDAS = OPERADORAS.map((o) => o.rotulo)
