/**
 * O AVATAR do cliente: prédio para empresa, pessoa para pessoa.
 *
 * Pedido do dono em 05/10/2026, em cima de dois prints: "em Indicações, em vez
 * da letra coloca o ícone de empresa" e "em Clientes, em vez da letra coloca o
 * ícone de mulher se for mulher, e homem se for homem".
 *
 * ─── Por que não é SÓ o prédio ────────────────────────────────────────
 *
 * Porque metade não é empresa. Medido em produção antes de desenhar, nos 183
 * clientes: 83 CNPJ, **80 CPF**, 20 sem documento. Um prédio fixo apareceria
 * errado em 80 cartões de pessoa física. Nas Indicações o mesmo: 7 indicadores
 * são CNPJ e 6 são CPF.
 *
 * Então a figura é escolhida pelo DOCUMENTO (`utils/pessoaOuEmpresa.js`), e
 * quem é empresa continua recebendo exatamente o prédio que foi pedido.
 *
 * ─── O que separa as três pessoas ─────────────────────────────────────
 *
 * Cabeça e ombros são os mesmos nos três; o que muda é o CABELO, que é o único
 * traço que se lê a 32px:
 *
 *   mulher  cabelo descendo pelos lados
 *   homem   cabelo curto, como uma aba sobre a testa
 *   pessoa  cabeça lisa — o "não sei dizer", que é melhor que chutar
 *
 * A letra que estava ali antes (o "C" de CARLA e o "C" de COMERCIO) não
 * distinguia nada: numa lista de 59 clientes, metade dos avatares era a mesma
 * letra.
 */
import { figuraDoCliente } from '../utils/pessoaOuEmpresa'

/* Cabeça e corpo, compartilhados pelas três figuras de pessoa. */
const Cabeca = () => <circle cx="12" cy="7.6" r="3.7" />
const Corpo = () => (
  <path d="M12 12.8c-3.7 0-6.7 2.7-6.7 6v1.1c0 .6.5 1.1 1.1 1.1h11.2c.6 0 1.1-.5 1.1-1.1v-1.1c0-3.3-3-6-6.7-6z" />
)

const FIGURA = {
  /* Prédio: dois blocos de alturas diferentes e as janelas VAZADAS.
   *
   * Vazadas com `fillRule="evenodd"`, e não pintadas de claro por cima: claro
   * sobre corpo claro some no tema escuro — foi o defeito que a prévia do
   * rastreador e do chip pegou algumas horas antes, no mesmo dia. */
  empresa: (
    <path
      fillRule="evenodd"
      d="M3.4 20.9V5.1c0-.8.7-1.5 1.5-1.5h7.4c.8 0 1.5.7 1.5 1.5v4.3h4.3c.8 0 1.5.7 1.5 1.5v10z
         M6.1 6.3h2.2v2.2H6.1z M10.3 6.3h2.2v2.2h-2.2z
         M6.1 10.5h2.2v2.2H6.1z M10.3 10.5h2.2v2.2h-2.2z
         M6.1 14.7h2.2v2.2H6.1z M10.3 14.7h2.2v2.2h-2.2z
         M16.3 12.1h2.2v2.2h-2.2z M16.3 16.3h2.2v2.2h-2.2z"
    />
  ),
  mulher: (
    <>
      {/* O cabelo desce pelos lados e passa da linha do queixo. */}
      <path d="M12 2.6c-3.4 0-5.6 2.3-5.6 5.6 0 1.6.3 3.3.9 5l1.7-.6c-.5-1.5-.8-2.9-.8-4.2 0-.5.1-1 .3-1.4 1.1.6 2.3.9 3.5.9s2.4-.3 3.5-.9c.2.4.3.9.3 1.4 0 1.3-.3 2.7-.8 4.2l1.7.6c.6-1.7.9-3.4.9-5 0-3.3-2.2-5.6-5.6-5.6z" />
      <Cabeca />
      <Corpo />
    </>
  ),
  homem: (
    <>
      {/* Cabelo curto: uma aba sobre a testa, sem passar da orelha. */}
      <path d="M12 2.6c-2.6 0-4.6 1.7-4.6 4 0 .5.1 1 .2 1.4l1.6-.5c0-.2-.1-.4-.1-.6 0-.3.2-.5.5-.4 2 .5 3.7.5 5.7 0 .3-.1.5.1.5.4 0 .2 0 .4-.1.6l1.6.5c.1-.4.2-.9.2-1.4 0-2.3-2-4-4.6-4z" />
      <Cabeca />
      <Corpo />
    </>
  ),
  /* Cabeça lisa: o cadastro não deixa dizer o sexo, e o avatar não finge. */
  pessoa: (
    <>
      <Cabeca />
      <Corpo />
    </>
  ),
}

/** Nome por extenso, para o `title` de quem passa o mouse ou usa leitor. */
const ROTULO = {
  empresa: 'Empresa',
  mulher: 'Pessoa física',
  homem: 'Pessoa física',
  pessoa: 'Pessoa',
}

export default function IconeDoCliente({ cliente, tamanho = 20, title, ...resto }) {
  const figura = figuraDoCliente(cliente)
  return (
    <svg
      width={tamanho} height={tamanho} viewBox="0 0 24 24"
      fill="currentColor"
      role={title === null ? 'presentation' : 'img'}
      aria-hidden={title === null ? 'true' : undefined}
      {...resto}
    >
      <title>{title ?? ROTULO[figura]}</title>
      {FIGURA[figura]}
    </svg>
  )
}
