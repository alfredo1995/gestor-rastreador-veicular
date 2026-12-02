/**
 * A PLANILHA DE LEADS — ler, entender as colunas e montar o modelo.
 *
 * Pedido do dono em 07/10/2026: importar planilha "na parte de cadastrar lead".
 * A importação em massa existia só na área da plataforma (super_admin escolhe a
 * empresa); quem cadastra lead não chega lá — e a planilha de contatos é
 * justamente o que a empresa tem no primeiro dia.
 *
 * ─── Por que o apelido de coluna existe ───────────────────────────────
 *
 * Porque a planilha vem como ela é: "Fone", "Etapa", "Responsável", "Qtd". Quem
 * exporta do sistema antigo não renomeia coluna para agradar o novo. Cada
 * apelido aqui é uma coluna que, sem ele, cairia em "ignorar" — e uma coluna
 * ignorada não dá erro: o lead entra sem telefone, e isso só aparece no dia em
 * que alguém tenta ligar.
 *
 * A lista é a MESMA do servidor (`bulk-import.routes.ts`). Ela está repetida
 * aqui de propósito: o mapeamento é o que a pessoa CONFERE na tela antes de
 * gravar, e pedir ao servidor para adivinhar primeiro tiraria dela a chance de
 * corrigir. O servidor continua sendo quem decide o que grava.
 */

/** Os campos de lead que a planilha pode trazer, na ordem em que se lê um contato. */
export const CAMPOS_DO_LEAD = [
  { chave: 'nome', rotulo: 'Nome', obrigatorio: true },
  { chave: 'telefone', rotulo: 'Telefone' },
  { chave: 'whatsapp', rotulo: 'WhatsApp' },
  { chave: 'email', rotulo: 'E-mail' },
  { chave: 'cpf_cnpj', rotulo: 'CPF/CNPJ' },
  { chave: 'cidade', rotulo: 'Cidade' },
  { chave: 'estado', rotulo: 'UF' },
  { chave: 'estagio', rotulo: 'Estágio' },
  { chave: 'origem', rotulo: 'Origem' },
  { chave: 'veiculo_marca', rotulo: 'Marca do veículo' },
  { chave: 'veiculo_modelo', rotulo: 'Modelo do veículo' },
  { chave: 'veiculo_tipo', rotulo: 'Tipo do veículo' },
  { chave: 'veiculo_cor', rotulo: 'Cor do veículo' },
  { chave: 'veiculo_placa', rotulo: 'Placa' },
  { chave: 'veiculo_ano', rotulo: 'Ano do veículo' },
  { chave: 'veiculo_quantidade', rotulo: 'Qtd. de veículos' },
  { chave: 'plano', rotulo: 'Plano' },
  { chave: 'valor_estimado', rotulo: 'Valor estimado' },
  { chave: 'vendedor_email', rotulo: 'E-mail do vendedor' },
  { chave: 'observacao', rotulo: 'Observação' },
]

/** Como a coluna costuma vir escrita na planilha de quem já trabalhava sem o sistema. */
const APELIDOS = {
  fone: 'telefone', telefone1: 'telefone', fixo: 'telefone', celular: 'whatsapp',
  zap: 'whatsapp', contato: 'telefone',
  etapa: 'estagio', fase: 'estagio', funil: 'estagio', situacao: 'estagio',
  canal: 'origem', fonte: 'origem',
  documento: 'cpf_cnpj', cpf: 'cpf_cnpj', cnpj: 'cpf_cnpj',
  uf: 'estado', municipio: 'cidade',
  marca: 'veiculo_marca', modelo: 'veiculo_modelo', tipo: 'veiculo_tipo',
  cor: 'veiculo_cor', placa: 'veiculo_placa', ano: 'veiculo_ano',
  qtd: 'veiculo_quantidade', quantidade: 'veiculo_quantidade', veiculos: 'veiculo_quantidade',
  valor: 'valor_estimado', valorestimado: 'valor_estimado', ticket: 'valor_estimado',
  vendedor: 'vendedor_email', responsavel: 'vendedor_email', consultor: 'vendedor_email',
  obs: 'observacao', observacoes: 'observacao', anotacao: 'observacao',
}

/**
 * O ROTULO tambem e um apelido — e o mais importante deles.
 *
 * O modelo que a tela entrega usa os rotulos ("Marca do veiculo"), e a chave e
 * `veiculo_marca`: palavras na ordem trocada, entao nem o exato nem o parcial
 * casavam. Resultado medido em 07/10/2026: a planilha baixada do PROPRIO
 * botao "Baixar modelo" voltava com as SEIS colunas de veiculo na lista de
 * ignoradas. Ignorada nao da erro — o lead entraria sem veiculo, sem cor e sem
 * quantidade, e isso so apareceria na hora de montar a proposta.
 */
const POR_ROTULO = {}

/** "Valor Estimado (R$)" e "valor_estimado" viram a mesma palavra. */
function semSeparador(texto) {
  return String(texto ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Lê o texto da planilha. Separador descoberto no cabeçalho — tabulação,
 * ponto e vírgula ou vírgula, nessa ordem: o Excel em português salva com `;`
 * porque a vírgula é o separador DECIMAL, e um arquivo salvo assim lido como
 * vírgula quebra "159,80" em duas colunas e desalinha a linha inteira.
 */
export function lerCsv(texto) {
  const linhas = String(texto ?? '').split(/\r?\n/).filter((l) => l.trim())
  if (linhas.length < 2) return { colunas: [], linhas: [] }
  const sep = linhas[0].includes('\t') ? '\t' : linhas[0].includes(';') ? ';' : ','
  const limpar = (v) => String(v ?? '').trim().replace(/^["']|["']$/g, '')
  const colunas = linhas[0].split(sep).map(limpar)
  const dados = []
  for (let i = 1; i < linhas.length; i++) {
    const valores = linhas[i].split(sep).map(limpar)
    if (!valores.some((v) => v)) continue
    const linha = {}
    colunas.forEach((c, idx) => { linha[c] = valores[idx] ?? '' })
    dados.push(linha)
  }
  return { colunas, linhas: dados }
}

/**
 * De cada coluna da planilha para um campo de lead — exato, apelido e só então
 * o parcial MAIS LONGO.
 *
 * O desempate por tamanho não é capricho: sem ele, "E-mail do vendedor" casa
 * com `email` (o primeiro campo cujo nome está contido nela) e o responsável
 * de cada linha vira o e-mail do contato. A ordem dos campos na lista deixaria
 * de ser cosmética e passaria a decidir o que se perde.
 */
export function mapearColunas(colunas) {
  const chaves = CAMPOS_DO_LEAD.map((c) => c.chave)
  if (!Object.keys(POR_ROTULO).length) {
    for (const c of CAMPOS_DO_LEAD) POR_ROTULO[semSeparador(c.rotulo)] = c.chave
  }
  const mapa = {}
  for (const coluna of colunas) {
    const normal = semSeparador(coluna)
    const exato = chaves.find((k) => semSeparador(k) === normal) || POR_ROTULO[normal]
    const apelido = APELIDOS[normal]
    const parcial = chaves
      .filter((k) => normal.includes(semSeparador(k)) || semSeparador(k).includes(normal))
      .sort((a, b) => semSeparador(b).length - semSeparador(a).length)[0]
    const achado = exato || (chaves.includes(apelido) ? apelido : null) || parcial
    if (achado) mapa[coluna] = achado
  }
  return mapa
}

/** As linhas já com o nome de campo que o servidor entende. */
export function linhasMapeadas(linhas, mapa) {
  return linhas.map((linha) => {
    const saida = {}
    for (const [coluna, campo] of Object.entries(mapa)) {
      if (!campo) continue
      const valor = linha[coluna]
      if (valor !== undefined && valor !== '') saida[campo] = valor
    }
    return saida
  })
}

/**
 * O MODELO para baixar — cabeçalho e duas linhas de exemplo.
 *
 * Separador `;` e BOM UTF-8 pelos mesmos motivos de `utils/planilha.js`: é o
 * que faz o Excel em português abrir o arquivo com as colunas separadas e com
 * "João" escrito direito. Planilha de modelo que abre torta ensina a desconfiar
 * da importação antes de tentar.
 */
export function modeloDeLeads() {
  const cabecalho = CAMPOS_DO_LEAD.map((c) => c.rotulo).join(';')
  const exemplos = [
    'AUTO PEÇAS SÃO JORGE LTDA;(43) 3322-1190;(43) 99812-4477;contato@saojorge.com.br;;LONDRINA;PR;qualificado;indicacao;FIAT;FIORINO;van;BRANCO;;2022;2;Rastreamento Plus;159,80;;Indicado pelo cliente da padaria',
    'MARIA APARECIDA DO NASCIMENTO;(43) 99133-2020;;;;CAMBE;PR;novo;whatsapp;HONDA;BIZ 125;moto;VERMELHO;;2023;1;;44,90;;Moto de entrega',
  ]
  return '﻿' + [cabecalho, ...exemplos].join('\r\n') + '\r\n'
}
