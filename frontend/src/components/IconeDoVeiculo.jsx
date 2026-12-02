/**
 * O ÍCONE DO VEÍCULO: a forma diz o TIPO, a cor diz a COR cadastrada.
 *
 * ─── Por que deixou de ser emoji (05/10/2026) ─────────────────────────
 *
 * Virou emoji de manhã, por escolha do dono, e durou um dia. Duas coisas o
 * derrubaram, nessa ordem:
 *
 * 1. O dono relatou: "o ícone de caminhonete não aparece no PC, só no celular".
 *    Medido no Chrome desta máquina, desenhando cada emoji num canvas e
 *    comparando com U+FFFF (que fonte nenhuma tem): o 🛻 pintou 430 pixels numa
 *    caixa de 31px de largura, contra ~1.800 pixels e 66px dos outros dez. É o
 *    retângulo vazio. O 🛻 é Emoji 13.0, de 2020, e a fonte do Windows 10 não
 *    tem o desenho — são 82 veículos (PICAPE 49 + CAMINHONETE 33) com um ícone
 *    quebrado em todo PC com Windows 10.
 *
 * 2. Em seguida o dono pediu a cor do veículo no ícone. Emoji NÃO ACEITA cor:
 *    o desenho vem pronto dentro da fonte. Era a contrapartida escrita na hora
 *    da escolha, e o pedido novo a tornou impeditiva.
 *
 * O desenho resolve as duas de uma vez: não depende de fonte nenhuma (aparece
 * igual em qualquer aparelho) e aceita cor.
 *
 * ─── O contorno não é enfeite ─────────────────────────────────────────
 *
 * 222 dos 568 veículos são BRANCOS e 35 são PRETOS. O painel é CLARO (tema
 * fixo desde 07/10/2026) — ou seja, os 222 brancos são o caso comum, não a
 * exceção. Branco sobre cartão
 * claro e preto sobre cartão escuro é um ícone INVISÍVEL — e invisível é pior que
 * errado, porque ninguém reclama do que não vê. Por isso o corpo é pintado com
 * a cor do veículo e sempre cercado por um traço neutro, o mesmo recurso que a
 * pastilha de cor desta tela já usava (`1px solid rgba(128,128,128,0.4)`).
 *
 * Sem cor cadastrada — 86 veículos — o ícone fica em `currentColor` e herda a
 * cor do texto, como os outros ícones do painel.
 */
import { corDoVeiculo, corQuaseInvisivel } from '../utils/corDoVeiculo'
import { tipoDoVeiculo } from '../utils/tipoDoVeiculo'

/* Cada desenho é um perfil visto de lado, em `viewBox 0 0 24 24`.
 *
 * Perfil, e não três quartos, porque a 16px o que separa um caminhão de uma van
 * é a SILHUETA — a cabine recuada, a caçamba, o eixo a mais. De frente, todos
 * viram um retângulo com dois faróis.
 *
 * O corpo vai em `fill`, para receber a cor do veículo; as rodas vão sempre em
 * cinza-escuro fixo, porque pneu não tem a cor do carro e pintá-lo junto fazia
 * o desenho virar uma mancha só. */
const RODA = '#3a3a3c'
const ARO = 'rgba(255,255,255,0.45)'

function Roda({ cx, cy, r = 2.6 }) {
  return (
    <>
      <circle cx={cx} cy={cy} r={r} fill={RODA} />
      <circle cx={cx} cy={cy} r={r * 0.38} fill={ARO} />
    </>
  )
}

const DESENHO = {
  /* Sedã: capô baixo, cabine recuada no meio. */
  CARRO: (
    <>
      <path d="M2.2 15.2c0-.7.5-1.3 1.2-1.4l1.3-.2 2.4-3.3c.4-.6 1.1-.9 1.8-.9h6.8c.7 0 1.4.3 1.8.9l2.4 3.3 1.3.2c.7.1 1.2.7 1.2 1.4v1.6c0 .5-.4.9-.9.9H3.1c-.5 0-.9-.4-.9-.9z" />
      <Roda cx={7.2} cy={17.4} />
      <Roda cx={16.8} cy={17.4} />
    </>
  ),
  /* Caminhão: baú alto atrás, cabine menor na frente, três eixos. */
  CAMINHAO: (
    <>
      <path d="M1.8 6.6c0-.6.5-1.1 1.1-1.1h9.6c.6 0 1.1.5 1.1 1.1v10.2H1.8z" />
      <path d="M14.6 10.1h3.3c.5 0 1 .25 1.3.68l2.4 3.42c.2.3.3.6.3 1v1.6h-7.3z" />
      <Roda cx={5} cy={17.4} r={2.4} />
      <Roda cx={10.2} cy={17.4} r={2.4} />
      <Roda cx={18.4} cy={17.4} r={2.4} />
    </>
  ),
  /* Moto: a primeira versão saiu BICICLETA — pneu fino, quadro vazado e nenhuma
   * massa. O que faz a silhueta ser moto é o volume entre as rodas (tanque e
   * banco) e o pneu grosso; conferido na prévia, lado a lado, a 16px. */
  MOTO: (
    <>
      <circle cx="5.4" cy="16" r="4" fill="none" stroke={RODA} strokeWidth="2.2" />
      <circle cx="18.6" cy="16" r="4" fill="none" stroke={RODA} strokeWidth="2.2" />
      <path d="M6.9 14.9c-.8-1.3-.2-3 1.2-3.5l3.4-1.2 1-1.7c.3-.5.8-.8 1.4-.8h2.8c.5 0 .9.4.9.9s-.4.9-.9.9h-2.1l-.6 1 2.9 1.6c1.2.7 1.8 2.1 1.4 3.4l-.2.7-2.6-1.6-1.5 1.3c-.5.4-1.2.6-1.8.4l-4.3-1.3z" />
      <path d="M15.7 6.1h4.6v1.8h-3.2l-1 1.1-1.3-1.1z" />
    </>
  ),
  /* Picape: cabine na frente, caçamba ABERTA atrás — a diferença para o carro
   * é justamente o rebaixo, e ele precisa aparecer a 16px. */
  PICAPE: (
    <>
      <path d="M2.2 15.3c0-.8.6-1.4 1.4-1.5l1-.1 2.2-3.4c.4-.6 1-.9 1.7-.9h3.9c.8 0 1.4.6 1.4 1.4v2.9h7.1c.5 0 .9.4.9.9v2.3c0 .5-.4.9-.9.9H3.1c-.5 0-.9-.4-.9-.9z" />
      <path d="M14.8 12.2h6.1c.6 0 1.1.5 1.1 1.1v.5h-7.2z" opacity="0.55" />
      <Roda cx={7} cy={17.4} />
      <Roda cx={17.4} cy={17.4} />
    </>
  ),
  /* Van: teto reto do começo ao fim, frente curta e inclinada. */
  VAN: (
    <>
      <path d="M3 6.6c0-.6.5-1.1 1.1-1.1h9.4c.6 0 1.2.3 1.6.8l4.9 5.9c.3.4.5.9.5 1.4v3.2H3z" />
      <Roda cx={7} cy={17.4} />
      <Roda cx={17} cy={17.4} />
    </>
  ),
  /* Ônibus: caixa longa e alta, janelas em faixa — e nenhum capô. */
  ONIBUS: (
    <>
      <path d="M2.4 6c0-.8.7-1.5 1.5-1.5h16.2c.8 0 1.5.7 1.5 1.5v10.8H2.4z" />
      <path d="M4.2 7.4h15.6v3.1H4.2z" opacity="0.4" />
      <Roda cx={6.4} cy={17.4} r={2.4} />
      <Roda cx={17.6} cy={17.4} r={2.4} />
    </>
  ),
  /* Trator: a roda traseira ENORME é a assinatura dele. */
  TRATOR: (
    <>
      <path d="M9.4 6.2c0-.6.5-1.1 1.1-1.1h4.3c.6 0 1.1.5 1.1 1.1V10h3.4c.6 0 1.1.5 1.1 1.1v4.6H9.4z" />
      <path d="M3.4 11.8h6.3v4H3.4z" />
      <circle cx="7.4" cy="15.6" r="4.2" fill={RODA} />
      <circle cx="7.4" cy="15.6" r="1.7" fill={ARO} />
      <circle cx="18.6" cy="17" r="2.6" fill={RODA} />
      <circle cx="18.6" cy="17" r="1" fill={ARO} />
    </>
  ),
  /* Off-road: carroceria quadrada, vão livre alto, rodas grandes. */
  OFFROAD: (
    <>
      <path d="M3 13.2 5.1 9c.3-.6.9-1 1.6-1h10.6c.7 0 1.3.4 1.6 1l2.1 4.2v3.1c0 .5-.4.9-.9.9H3.9c-.5 0-.9-.4-.9-.9z" />
      <path d="M6.6 9.6h10.8l1.4 2.8H5.2z" opacity="0.4" />
      <Roda cx={7} cy={17.2} r={3} />
      <Roda cx={17} cy={17.2} r={3} />
    </>
  ),
  /* Barco: casco e cabine. Sem rodas, que é o ponto. */
  BARCO: (
    <>
      <path d="M2.2 14.6h19.6l-2.3 3.6c-.3.5-.8.8-1.4.8H5.9c-.6 0-1.1-.3-1.4-.8z" />
      <path d="M7.2 8.4c0-.6.5-1.1 1.1-1.1h5.1c.4 0 .8.2 1 .6l2.6 4.3H7.2z" />
    </>
  ),
  /* Rastreador de PESSOA: gente, e não veículo — são 2 em produção, e desenhar
   * um carro neles mentiria sobre o que está sendo rastreado. */
  PESSOA: (
    <>
      <circle cx="12" cy="5.6" r="2.9" />
      <path d="M12 9.4c-2.4 0-4.3 1.9-4.3 4.3v3.1c0 .6.5 1.1 1.1 1.1h.9v3.4c0 .6.5 1.1 1.1 1.1h2.4c.6 0 1.1-.5 1.1-1.1v-3.4h.9c.6 0 1.1-.5 1.1-1.1v-3.1c0-2.4-1.9-4.3-4.3-4.3z" />
    </>
  ),
}
/* Caminhonete é o mesmo veículo que picape, com outro nome no cadastro. */
DESENHO.CAMINHONETE = DESENHO.PICAPE

/**
 * @param {object}  veiculo  qualquer objeto com `tipo`/`tipo_veiculo` e `cor`
 * @param {number}  tamanho  lado do ícone em px
 * @param {boolean} semCor   ignora a cor cadastrada e usa `currentColor`
 */
export default function IconeDoVeiculo({ veiculo, tamanho = 20, semCor = false, title, ...resto }) {
  const tipo = tipoDoVeiculo(veiculo) || 'CARRO'
  const cor = semCor ? null : corDoVeiculo(veiculo)
  const desenho = DESENHO[tipo] || DESENHO.CARRO
  return (
    <svg
      width={tamanho} height={tamanho} viewBox="0 0 24 24"
      fill={cor || 'currentColor'}
      // O contorno só entra quando a cor pode sumir no fundo (branco, preto).
      // Pôr sempre engrossaria o desenho de graça nos outros 251 veículos.
      stroke={cor && corQuaseInvisivel(cor) ? 'rgba(128,128,128,0.75)' : 'none'}
      strokeWidth={cor && corQuaseInvisivel(cor) ? 0.7 : 0}
      strokeLinejoin="round"
      role={title ? 'img' : 'presentation'}
      aria-hidden={title ? undefined : 'true'}
      {...resto}
    >
      {title && <title>{title}</title>}
      {desenho}
    </svg>
  )
}
