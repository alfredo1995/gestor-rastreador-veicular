/**
 * AS VARIAVEIS DO CONTRATO — UMA LISTA, E NAO DUAS.
 *
 * ─── O defeito que este arquivo existe para fechar ────────────────────
 *
 * Ate 10/09/2026 havia duas listas de variaveis de contrato, e elas nao se
 * conheciam:
 *
 *   backend  `variaveisDaEmpresa` + os literais de `contracts.routes.ts`
 *   painel   `templateVars`, escrita a mao em `Contracts.jsx`
 *
 * A do backend cresceu na v6.3.0, quando o Cadastro da Empresa virou fonte
 * unica e as variaveis de empresa passaram de DUAS para dezenas. **A do painel
 * ficou parada nas duas.** Medido no dia: painel conhecia 21 chaves, o
 * catalogo da empresa sozinho tinha 112.
 *
 * O estrago nao era um alarme falso, eram tres — porque a mesma lista alimenta
 * tres coisas na tela:
 *
 *   Analisar     acusava 13 variaveis "invalidas" no contrato PADRAO do
 *                proprio sistema, sendo que a geracao entrega todas elas
 *   Visualizar   mostrava `{multa_atraso}` cru na pre-visualizacao, como se
 *                fosse sair assim no documento assinado
 *   Painel       nao oferecia as variaveis de empresa para inserir; quem
 *                quisesse `{juros_atraso}` tinha de saber que existe, digitar
 *                a mao — e entao levar "invalida" de volta
 *
 * As duas primeiras sao piores que ruido: elas mandam a pessoa "consertar" um
 * contrato que estava certo.
 *
 * ─── Por que a correcao nao foi so mandar o painel ler uma rota ───────
 *
 * Isso trocaria duas listas por duas listas mais distantes uma da outra. O que
 * fecha o defeito e a geracao e a tela lerem **o mesmo objeto**: cada variavel
 * declara aqui o rotulo (o que a tela mostra), o exemplo (o que a
 * pre-visualizacao substitui) e `valor()` (o que a geracao grava). Nao ha como
 * acrescentar uma variavel a geracao sem que ela apareca na tela, nem o
 * contrario.
 *
 * As variaveis de EMPRESA nao entram nesta lista de proposito: elas ja sao
 * derivadas do catalogo por `variaveisDaEmpresa`, que resolveu este mesmo
 * problema do lado dele em 24/08/2026 (ver o comentario de la — havia 26
 * chaves fixas enquanto o catalogo crescia). Copia-las aqui reabriria o
 * buraco. A rota junta as duas fontes na hora de responder.
 */

/** O que a geracao sabe sobre o negocio, no momento de montar o documento. */
export interface ContextoDoDocumento {
  cliente: {
    nome?: string | null
    cpf_cnpj?: string | null
    telefone?: string | null
    email?: string | null
    endereco?: string | null
    bairro?: string | null
    cidade?: string | null
    estado?: string | null
    cep?: string | null
    forma_pagamento?: string | null
  }
  /** A placa do contrato. Nulo quando o cliente ainda nao tem veiculo ativo. */
  veiculo: {
    placa?: string | null
    marca?: string | null
    modelo?: string | null
    ano?: string | number | null
    cor?: string | null
    chassi?: string | null
  } | null
  /** Ja resolvida: plano da placa primeiro, cadastro do cliente como retorno. */
  mensalidade: number
  hoje: Date
}

export interface VariavelDoDocumento {
  chave: string
  rotulo: string
  /** O que a pre-visualizacao mostra no lugar dela. */
  exemplo: string
  /** O que a geracao grava no documento. */
  valor: (ctx: ContextoDoDocumento) => string
}

export interface GrupoDeVariaveis {
  grupo: string
  variaveis: VariavelDoDocumento[]
}

const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v))

const MESES = [
  'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

export const dataCurta = (d: Date): string =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`

export const dataPorExtenso = (d: Date): string =>
  `${String(d.getDate()).padStart(2, '0')} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`

/**
 * Dinheiro com virgula e duas casas, como o contrato imprime.
 *
 * Sem as duas casas fixas, R$ 79,90 sairia "79,9" num documento assinado.
 */
export const emReais = (n: number): string =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * Cliente, veiculo e data.
 *
 * Os exemplos sao FICTICIOS de proposito — a pre-visualizacao de um modelo
 * acontece antes de existir cliente escolhido, e inventar um nome plausivel e
 * melhor que mostrar chave crua. Os dados da EMPRESA, ao contrario, saem reais
 * na pre-visualizacao: sao os da propria empresa de quem esta olhando, e ver o
 * proprio CNPJ no lugar certo e o que prova que o cadastro esta preenchido.
 */
export const VARIAVEIS_DO_DOCUMENTO: GrupoDeVariaveis[] = [
  {
    grupo: 'Cliente',
    variaveis: [
      { chave: 'cliente_nome', rotulo: 'Nome / Razão Social', exemplo: 'JOÃO DA SILVA LTDA', valor: (c) => texto(c.cliente.nome) },
      { chave: 'cpf_cnpj', rotulo: 'CPF / CNPJ', exemplo: '123.456.789-09', valor: (c) => texto(c.cliente.cpf_cnpj) },
      { chave: 'telefone', rotulo: 'Telefone', exemplo: '(18) 99999-8877', valor: (c) => texto(c.cliente.telefone) },
      { chave: 'email', rotulo: 'E-mail', exemplo: 'cliente@exemplo.com.br', valor: (c) => texto(c.cliente.email) },
      { chave: 'endereco', rotulo: 'Endereço', exemplo: 'RUA DAS ACACIAS, 100', valor: (c) => texto(c.cliente.endereco) },
      { chave: 'bairro', rotulo: 'Bairro', exemplo: 'CENTRO', valor: (c) => texto(c.cliente.bairro) },
      { chave: 'cidade', rotulo: 'Cidade', exemplo: 'PRESIDENTE PRUDENTE', valor: (c) => texto(c.cliente.cidade) },
      { chave: 'estado', rotulo: 'UF', exemplo: 'SP', valor: (c) => texto(c.cliente.estado) },
      { chave: 'cep', rotulo: 'CEP', exemplo: '19010-000', valor: (c) => texto(c.cliente.cep) },
      { chave: 'valor_mensal', rotulo: 'Mensalidade', exemplo: '79,90', valor: (c) => emReais(c.mensalidade) },
      { chave: 'forma_pagamento', rotulo: 'Forma de pagamento', exemplo: 'BOLETO', valor: (c) => texto(c.cliente.forma_pagamento) },
    ],
  },
  {
    grupo: 'Veículo',
    variaveis: [
      { chave: 'placa', rotulo: 'Placa', exemplo: 'ABC1D23', valor: (c) => texto(c.veiculo?.placa) },
      { chave: 'veiculo_marca', rotulo: 'Marca', exemplo: 'FIAT', valor: (c) => texto(c.veiculo?.marca) },
      { chave: 'veiculo_modelo', rotulo: 'Modelo', exemplo: 'STRADA', valor: (c) => texto(c.veiculo?.modelo) },
      { chave: 'veiculo_ano', rotulo: 'Ano', exemplo: '2022', valor: (c) => texto(c.veiculo?.ano) },
      { chave: 'veiculo_cor', rotulo: 'Cor', exemplo: 'BRANCA', valor: (c) => texto(c.veiculo?.cor) },
      { chave: 'chassi', rotulo: 'Chassi', exemplo: '9BD123456R7654321', valor: (c) => texto(c.veiculo?.chassi) },
    ],
  },
  {
    grupo: 'Sistema',
    variaveis: [
      { chave: 'data_atual', rotulo: 'Data de hoje', exemplo: '10/09/2026', valor: (c) => dataCurta(c.hoje) },
      { chave: 'data_extenso', rotulo: 'Data por extenso', exemplo: '10 de setembro de 2026', valor: (c) => dataPorExtenso(c.hoje) },
    ],
  },
]

/**
 * O que a geracao grava, como `{chave} -> valor`.
 *
 * As de EMPRESA sao aplicadas DEPOIS desta, no chamador, para que um dado da
 * empresa nunca seja sobrescrito por homonimo do cliente ou do veiculo —
 * `{cidade}` e do cliente, `{empresa_cidade}` e da empresa, e a ordem e o que
 * mantem isso verdadeiro.
 */
export function valoresDoDocumento(ctx: ContextoDoDocumento): Record<string, string> {
  const fora: Record<string, string> = {}
  for (const g of VARIAVEIS_DO_DOCUMENTO) {
    for (const v of g.variaveis) fora[`{${v.chave}}`] = v.valor(ctx)
  }
  return fora
}
