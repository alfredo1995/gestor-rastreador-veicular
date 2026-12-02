/**
 * MIGRAÇÕES / SINCRONISMO — trazer uma base inteira de planilha, conferindo
 * antes de gravar.
 *
 * ─── O que mudou em 07/10/2026 (pedido do dono, em cima de um print) ──
 *
 * "Transformar em card o que for planilha" — e o print era justamente o passo
 * 3, Revisar e Editar, que JÁ era cartão. O que ele estava olhando não era a
 * falta de cartão: era um cartão que não aproveitava nada de ser cartão.
 *
 *   · faixa de largura cheia por linha, com um texto de 40 caracteres
 *     ocupando 1.200px — oito registros não cabiam numa tela, e conferir
 *     cem linhas virava meia hora de rolagem;
 *   · todo campo no MESMO chip cinza, com o rótulo do mesmo tamanho e da
 *     mesma cor do valor ("Nome: ANA PAULA", "Cidade: LONDRINA"), então o
 *     que mais se enxergava na tela era a palavra "Nome:" repetida;
 *   · o veredito da linha (OK / Erro) era um selo pequeno no canto, do
 *     mesmo peso do resto;
 *   · sem nenhum jeito de ver SÓ as linhas com erro — com 300 registros, as
 *     quatro recusadas tinham de ser caçadas rolando.
 *
 * Agora: grade de cartões (3 por linha num monitor), rótulo pequeno em caixa
 * alta com ícone sobre o valor, borda e faixa na cor do veredito, e um filtro
 * "Todos · Válidos · Com erro" no cabeçalho — porque numa importação o
 * trabalho é consertar o que ficou vermelho, e não reler o que já está certo.
 */
import { useState, useEffect, useMemo } from 'react'
import api, { carregarTodos } from '../services/api'
import { caixaDoPainel } from '../utils/formatting'
import PageHeader from '../components/PageHeader'
// `Secao` e nao `SecaoDaTela`: e o nome que o componente tem na tela, e e o
// que a vistoria de UI procura para dizer que o formulario esta agrupado.
import Secao from '../components/SecaoDaTela'
import PassosDoAssistente from '../components/PassosDoAssistente'
import Dado, { GradeDeDados } from '../components/DadoDeFicha'
import Chip from '../components/ChipDeCartao'
import StatusFilterCards from '../components/StatusFilterCards'
import {
  IconeEmpresa, IconePlanilha, IconeMapear, IconeConferir, IconeBandeira,
  IconeEnviarArquivo, IconeVisto, IconeAlerta, IconeEspera,
  IconeLapis, IconeLixeira, IconeLupa, IconeSeta,
  IconeCarro, IconePessoa, IconeRastreador, IconeSim, IconeFunil,
} from '../components/IconesDaMigracao'
import {
  IconeTelefone, IconeEmail, IconeLocal, IconeDocumento, IconeDinheiro,
  IconeNota, IconeEtiqueta, IconeCelular,
} from '../components/IconesDeCampo'

const ENTITY_TYPES = [
  {
    value: 'vehicles', label: 'Veículos',
    icone: <IconeCarro tamanho={22} />, cor: 'blue',
    resumo: 'Placa, marca, modelo, chassi. A placa pode ser consultada na API.',
    fields: [
    { key: 'placa', label: 'Placa', required: true },
    { key: 'marca', label: 'Marca' },
    { key: 'modelo', label: 'Modelo' },
    { key: 'ano_fabricacao', label: 'Ano Fab.' },
    { key: 'ano_modelo', label: 'Ano Modelo' },
    { key: 'cor', label: 'Cor' },
    { key: 'chassi', label: 'Chassi' },
    { key: 'tipo_veiculo', label: 'Tipo Veículo' },
    { key: 'combustivel', label: 'Combustível' },
    { key: 'municipio', label: 'Município' },
    { key: 'uf', label: 'UF' },
    { key: 'renavam', label: 'Renavam' },
    { key: 'status', label: 'Status' },
  ]},
  {
    value: 'clients', label: 'Clientes',
    icone: <IconePessoa tamanho={22} />, cor: 'green',
    resumo: 'Quem paga: nome, documento, contato e endereço.',
    fields: [
    { key: 'nome', label: 'Nome', required: true },
    { key: 'cpf_cnpj', label: 'CPF/CNPJ' },
    { key: 'email', label: 'E-mail' },
    { key: 'telefone', label: 'Telefone' },
    { key: 'endereco', label: 'Endereço' },
    { key: 'cidade', label: 'Cidade' },
    { key: 'estado', label: 'UF' },
    { key: 'cep', label: 'CEP' },
  ]},
  {
    value: 'devices', label: 'Dispositivos',
    icone: <IconeRastreador tamanho={22} />, cor: 'purple',
    resumo: 'Os rastreadores, pelo IMEI. Entram no estoque técnico.',
    fields: [
    { key: 'imei', label: 'IMEI', required: true },
    { key: 'modelo', label: 'Modelo' },
    // Gravado em `devices.identificador` — a coluna `numero_serie` nunca
    // existiu, e ate 17/09/2026 toda linha preenchida aqui virava erro.
    { key: 'numero_serie', label: 'Nº Série' },
    { key: 'status', label: 'Status' },
  ]},
  {
    value: 'chips', label: 'Chips',
    icone: <IconeSim tamanho={22} />, cor: 'teal',
    resumo: 'Pelo ICCID. É a planilha que completa o que a plataforma não informa.',
    fields: [
    { key: 'iccid', label: 'ICCID', required: true },
    { key: 'numero', label: 'Número' },
    { key: 'linha', label: 'Linha' },
    { key: 'telefone', label: 'Telefone' },
    { key: 'operadora', label: 'Operadora' },
    { key: 'apn', label: 'APN' },
    { key: 'pacote_dados', label: 'Pacote de Dados' },
    { key: 'fornecedor', label: 'Fornecedor' },
    { key: 'valor', label: 'Valor' },
    { key: 'status', label: 'Status' },
  ]},
  // A planilha de contatos que a empresa nova ja tem antes de existir sistema
  // (export do WhatsApp Business, do CRM antigo, a planilha do vendedor). Até
  // 07/10/2026 o funil só aceitava lead digitado um por um.
  //
  // `estagio` e `origem` são códigos que o código compara, não texto livre: o
  // servidor aceita "Em negociação" e "Facebook" e converte, mas recusa a
  // linha com um valor que não existe — estágio inventado não dá erro em
  // lugar nenhum e faz o lead desaparecer do quadro do funil.
  {
    value: 'leads', label: 'Leads (Funil)',
    icone: <IconeFunil tamanho={22} />, cor: 'orange',
    resumo: 'A agenda de contatos que a empresa já tinha. Quem está no funil é pulado, nunca reescrito.',
    fields: [
    { key: 'nome', label: 'Nome', required: true },
    { key: 'telefone', label: 'Telefone' },
    { key: 'whatsapp', label: 'WhatsApp' },
    { key: 'email', label: 'E-mail' },
    { key: 'cidade', label: 'Cidade' },
    { key: 'estagio', label: 'Estágio' },
    { key: 'origem', label: 'Origem' },
    { key: 'cpf_cnpj', label: 'CPF/CNPJ' },
    { key: 'email_secundario', label: 'E-mail secundário' },
    { key: 'endereco', label: 'Endereço' },
    { key: 'estado', label: 'UF' },
    { key: 'cep', label: 'CEP' },
    { key: 'veiculo_marca', label: 'Marca do Veículo' },
    { key: 'veiculo_modelo', label: 'Modelo do Veículo' },
    { key: 'veiculo_ano', label: 'Ano do Veículo' },
    { key: 'veiculo_placa', label: 'Placa' },
    // Tipo e cor existem no cadastro do lead desde 07/10/2026 e sao o que
    // DESENHA o icone no funil. Ficaram de fora desta lista por um dia, e o
    // efeito foi exatamente o que a importacao de planilha faz de pior: a
    // coluna "Tipo" da planilha caia no "— Ignorar —" sem ninguem notar, e as
    // oito linhas entravam com o desenho generico.
    { key: 'veiculo_tipo', label: 'Tipo do Veículo' },
    { key: 'veiculo_cor', label: 'Cor do Veículo' },
    { key: 'veiculo_quantidade', label: 'Qtd. Veículos' },
    { key: 'plano', label: 'Plano' },
    { key: 'valor_estimado', label: 'Valor Estimado' },
    { key: 'observacao', label: 'Observação' },
    { key: 'vendedor_email', label: 'E-mail do Vendedor' },
  ]},
]

/**
 * O DESENHO que acompanha cada campo no cartao de revisao.
 *
 * Pedido do dono em 07/10/2026, na tela de Indicadores, e vale igual aqui: o
 * cartao escrevia "Telefone: (43) 3322-1190" e a PALAVRA ocupava metade da
 * linha util. O fone diz a mesma coisa sem ocupar nada, e o rotulo pequeno em
 * caixa alta fica embaixo dele para quem precisar conferir.
 *
 * Campo sem desenho proprio fica sem nenhum — inventar um icone generico para
 * "Ano Modelo" so poria uma figura sem significado ao lado do numero. O
 * rotulo ja esta escrito.
 */
const ICONE_DO_CAMPO = {
  nome: <IconePessoa tamanho={12} />,
  placa: <IconeEtiqueta tamanho={12} />,
  veiculo_placa: <IconeEtiqueta tamanho={12} />,
  telefone: <IconeTelefone tamanho={12} />,
  whatsapp: <IconeCelular tamanho={12} />,
  email: <IconeEmail tamanho={12} />,
  email_secundario: <IconeEmail tamanho={12} />,
  cidade: <IconeLocal tamanho={12} />,
  municipio: <IconeLocal tamanho={12} />,
  endereco: <IconeLocal tamanho={12} />,
  estado: <IconeLocal tamanho={12} />,
  uf: <IconeLocal tamanho={12} />,
  cep: <IconeLocal tamanho={12} />,
  cpf_cnpj: <IconeDocumento tamanho={12} />,
  chassi: <IconeDocumento tamanho={12} />,
  renavam: <IconeDocumento tamanho={12} />,
  valor: <IconeDinheiro tamanho={12} />,
  valor_estimado: <IconeDinheiro tamanho={12} />,
  observacao: <IconeNota tamanho={12} />,
  imei: <IconeRastreador tamanho={12} />,
  iccid: <IconeSim tamanho={12} />,
  numero: <IconeSim tamanho={12} />,
  linha: <IconeTelefone tamanho={12} />,
  estagio: <IconeFunil tamanho={12} />,
  marca: <IconeCarro tamanho={12} />,
  modelo: <IconeCarro tamanho={12} />,
  veiculo_marca: <IconeCarro tamanho={12} />,
  veiculo_modelo: <IconeCarro tamanho={12} />,
  vendedor_email: <IconeEmail tamanho={12} />,
}

/** A cor do cartao de cada entidade, no mesmo vocabulario do `PageHeader`. */
const PALETA = {
  blue: '#007AFF', green: '#34C759', purple: '#AF52DE',
  teal: '#30B0C7', orange: '#FF9500',
}

/**
 * Campos que o painel grava em MINUSCULAS, nas entidades importaveis.
 *
 * A lista nao e uma opiniao desta tela: e a mesma excecao ja declarada nos
 * formularios (`lowercase: true` em APNs, `caixa: 'baixa'` no protocolo do
 * modelo). Importar `trackmax.br` como `TRACKMAX.BR` poria o mesmo APN
 * escrito de dois jeitos lado a lado na tela de APNs — e o chip importado
 * apontaria para um APN que a lista nao reconhece.
 */
const CAMPOS_EM_MINUSCULAS = new Set(['email', 'apn', 'usuario', 'senha', 'site', 'protocolo'])

/**
 * Campos que ficam EXATAMENTE como a planilha trouxe.
 *
 * `estagio` e `origem` são códigos de opção, a mesma exceção que o servidor já
 * declara em `CAIXA_DO_LEAD`. Mostrar "NEGOCIAÇÃO" na revisão faria a tela
 * discordar do que vai ser gravado — quem confere cem linhas compara com a
 * planilha aberta ao lado.
 */
const CAMPOS_INTOCADOS = new Set(['estagio', 'origem'])

function ficaEmMinusculas(chave) {
  return CAMPOS_EM_MINUSCULAS.has(String(chave)) || String(chave).includes('email')
}

/**
 * A conferência da linha, num lugar só — e dizendo DE QUAL CAMPO é cada recusa.
 *
 * Até 07/10/2026 a mesma regra estava escrita três vezes (ao ler a planilha, ao
 * salvar a linha e ao consultar a placa) e produzia só uma lista de frases
 * soltas: `['Nome obrigatório', 'Placa inválida']`. A lista basta para o cartão,
 * que mostra a linha inteira — mas o modal de edição abre VINTE E QUATRO campos
 * no caso dos Leads, e a frase no topo não diz em qual deles clicar. Quem abre
 * esse modal abre para consertar exatamente o campo que recusou a linha.
 *
 * Devolve os dois formatos: `textos` para a tarja (como sempre foi) e `porCampo`
 * para marcar o campo na hora de desenhar o formulário.
 */
function conferirLinha(linha, entityType, entityConfig) {
  const porCampo = {}
  if (entityType === 'vehicles') {
    if (!linha.placa) porCampo.placa = 'Placa obrigatória'
    else if (!isValidPlaca(linha.placa)) porCampo.placa = 'Placa inválida'
  } else {
    entityConfig.fields.filter(f => f.required).forEach(f => {
      if (!linha[f.key]) porCampo[f.key] = `${f.label} obrigatório`
    })
  }
  return { textos: Object.values(porCampo), porCampo }
}

/**
 * O nome da coluna sem acento, sem caixa e sem separador.
 *
 * O acento TEM de sair antes do descarte de símbolos, e não é detalhe: com
 * `replace(/[^a-z0-9]/g, '')` sozinho, "Endereço" virava `endereo` e deixava
 * de casar com o campo `endereco` — a coluna aparecia como "ignorada" num
 * arquivo em português, que é o único idioma em que estas planilhas chegam.
 * Valia para Observação, Município, Combustível e Veículo também.
 */
const semSeparador = (t) =>
  String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * O cabeçalho que as planilhas REAIS trazem -> o campo desta tela.
 *
 * Ninguém exporta contato com o nome das colunas deste banco: vem "Celular",
 * "Obs", "Etapa", "Qtd Veículos", "Responsável". Sem os apelidos a coluna
 * nasce como "— Ignorar —", e quem está importando 300 linhas tem de mapear à
 * mão o que a ferramenta já sabia adivinhar.
 *
 * Só vale se o campo existir na entidade escolhida, e o nome EXATO sempre
 * vence o apelido: `marca` é campo de Veículos e apelido de `veiculo_marca`
 * em Leads, e cada um fica no seu.
 *
 * O servidor tem a lista equivalente (`APELIDOS` em `bulk-import.routes.ts`),
 * que vale para quem chama a API direto — esta tela manda as colunas já
 * mapeadas. As duas podem divergir sem quebrar nada: o passo "Mapear Colunas"
 * é a rede embaixo das duas, e mostra o nome e um exemplo de cada coluna.
 */
const APELIDOS_DE_COLUNA = {
  celular: 'whatsapp', whats: 'whatsapp', zap: 'whatsapp', whatsapp2: 'whatsapp',
  fone: 'telefone', telefone1: 'telefone', fixo: 'telefone',
  cpf: 'cpf_cnpj', cnpj: 'cpf_cnpj', documento: 'cpf_cnpj', doc: 'cpf_cnpj',
  uf: 'estado',
  marca: 'veiculo_marca', modelo: 'veiculo_modelo', ano: 'veiculo_ano', placa: 'veiculo_placa',
  qtd: 'veiculo_quantidade', quantidade: 'veiculo_quantidade',
  qtdveiculos: 'veiculo_quantidade', veiculos: 'veiculo_quantidade',
  etapa: 'estagio', fase: 'estagio', funil: 'estagio',
  valor: 'valor_estimado', ticket: 'valor_estimado',
  obs: 'observacao', observacoes: 'observacao', anotacoes: 'observacao',
  vendedor: 'vendedor_email', responsavel: 'vendedor_email', consultor: 'vendedor_email',
  serie: 'numero_serie', numeroserie: 'numero_serie',
}

function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return { headers: [], rows: [] }
  const firstLine = lines[0]
  const sep = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ','
  const headers = lines[0].split(sep).map(h => h.trim().replace(/^["']|["']$/g, ''))
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(sep).map(v => v.trim().replace(/^["']|["']$/g, ''))
    if (vals.some(v => v)) {
      const row = {}
      headers.forEach((h, idx) => { row[h] = vals[idx] || '' })
      rows.push(row)
    }
  }
  return { headers, rows }
}

function isValidPlaca(placa) {
  if (!placa || placa.length < 7) return false
  const clean = placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  return /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(clean)
}

export default function BulkImport() {
  const [tenants, setTenants] = useState([])
  const [selectedTenant, setSelectedTenant] = useState('')
  const [entityType, setEntityType] = useState('vehicles')
  // Só vale para chips: é a única entidade em que a planilha chega depois
  // do cadastro, para completar o que a plataforma não informa.
  const [modo, setModo] = useState('completar')
  const [file, setFile] = useState(null)
  const [parsed, setParsed] = useState(null)
  const [mapping, setMapping] = useState({})
  const [step, setStep] = useState(1) // 1=upload, 2=mapear, 3=editar, 4=migrar
  const [editRows, setEditRows] = useState([])
  const [editingRow, setEditingRow] = useState(null) // index
  const [editForm, setEditForm] = useState({})
  const [lookingUp, setLookingUp] = useState({}) // { rowIndex: true }
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  /**
   * O filtro da revisao: `todos`, `ok` ou `erro`.
   *
   * Numa planilha de 300 contatos, as que interessam sao as 4 que o validador
   * recusou — e ate 07/10/2026 elas so podiam ser achadas rolando a lista
   * inteira procurando a tarja vermelha. O contador "4 com erro" ficava no
   * topo dizendo que existiam, sem dizer onde.
   */
  const [filtro, setFiltro] = useState('todos')
  /** O arquivo esta sendo arrastado por cima da area de soltar? */
  const [arrastando, setArrastando] = useState(false)

  useEffect(() => {
    // Mesma armadilha da tela de veiculos: per_page=500 e recusado com 422
    // (teto de 100) e o catch vazio deixava o seletor de empresas em branco.
    carregarTodos('/admin/tenants').then(setTenants).catch(() => {})
  }, [])

  const entityConfig = ENTITY_TYPES.find(e => e.value === entityType)
  const fieldKeys = entityConfig.fields.map(f => f.key)

  function resetAll() {
    setFile(null)
    setParsed(null)
    setMapping({})
    setEditRows([])
    setEditingRow(null)
    setResult(null)
    setError('')
    setFiltro('todos')
    setStep(1)
  }

  function handleFileChange(e) {
    const f = e.target.files[0]
    if (!f) return
    setFile(f)
    setParsed(null)
    setMapping({})
    setEditRows([])
    setResult(null)
    setError('')

    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target.result
      const data = parseCSV(text)
      if (data.rows.length === 0) {
        setError('Nenhum dado encontrado na planilha.')
        return
      }
      setParsed(data)
      // Auto-map
      const autoMap = {}
      data.headers.forEach(h => {
        const normalized = semSeparador(h)
        // Exato, depois o apelido, e só então o parcial MAIS LONGO.
        //
        // Sem o desempate por tamanho, a coluna "E-mail secundário" cai em
        // `email` — o primeiro da lista cujo nome está contido nela — e os
        // dois e-mails do contato entram como um só, sem erro nenhum. A ordem
        // dos campos na tela deixava de ser cosmética e passava a decidir o
        // que se perde.
        const exato = fieldKeys.find(f => semSeparador(f) === normalized)
        const apelido = APELIDOS_DE_COLUNA[normalized]
        const parcial = fieldKeys
          .filter(f => normalized.includes(semSeparador(f)) || semSeparador(f).includes(normalized))
          .sort((a, b) => semSeparador(b).length - semSeparador(a).length)[0]
        const match = exato
          || (fieldKeys.includes(apelido) ? apelido : null)
          || parcial
        if (match) autoMap[h] = match
      })
      setMapping(autoMap)
      setStep(2)
    }
    reader.readAsText(f, 'UTF-8')
  }

  function buildEditRows() {
    if (!parsed) return
    const mappedHeaders = Object.entries(mapping).filter(([, v]) => v)
    if (mappedHeaders.length === 0) {
      setError('Mapeie pelo menos um campo.')
      return
    }
    const rows = parsed.rows.map((row, idx) => {
      const mapped = { _index: idx, _status: 'pendente', _errors: [] }
      mappedHeaders.forEach(([header, field]) => {
        let val = row[header] || ''
        // A MESMA caixa das telas de cadastro, e nao so para veiculos.
        //
        // Ate 28/09/2026 so `vehicles` subia em maiusculas. Cliente importado
        // de planilha entrava como estava no arquivo — "Rua das Flores",
        // "sao paulo" — enquanto o mesmo cliente digitado na tela entrava
        // "RUA DAS FLORES". Quem importa nao ve a diferenca no dia; ela
        // aparece depois, na busca que nao acha e no relatorio que conta a
        // mesma cidade duas vezes.
        //
        // E-mail fica de fora, em minusculas: e endereco de envio, e a caixa
        // nao o identifica — mas duas grafias do mesmo endereco contam como
        // dois contatos.
        if (typeof val === 'string' && !CAMPOS_INTOCADOS.has(field)) {
          val = ficaEmMinusculas(field) ? val.toLowerCase() : caixaDoPainel(val)
        }
        mapped[field] = val
      })
      const { textos, porCampo } = conferirLinha(mapped, entityType, entityConfig)
      // A placa só se normaliza quando passou na conferência: `replace` numa
      // placa inválida produziria uma placa de aparência boa e errada.
      if (entityType === 'vehicles' && !porCampo.placa) {
        mapped.placa = mapped.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
      }
      mapped._errors = textos
      mapped._errosPorCampo = porCampo
      mapped._status = textos.length === 0 ? 'ok' : 'erro'
      return mapped
      // Linha vazia da planilha fora: sobra a que tem ao menos UM campo com
      // conteúdo. Contava as chaves do objeto (`> 3`) contra o número de chaves
      // internas — e esse número muda quando se acrescenta uma, como o
      // `_errosPorCampo`, descartando silenciosamente a planilha inteira.
    }).filter(r => fieldKeys.some(k => r[k]))
    setEditRows(rows)
    setStep(3)
    setError('')
  }

  function openEditRow(idx) {
    const row = editRows[idx]
    const form = {}
    fieldKeys.forEach(k => { form[k] = row[k] || '' })
    setEditForm(form)
    setEditingRow(idx)
  }

  /**
   * Grava o que está no formulário na linha e devolve a lista já atualizada.
   *
   * Separado do `saveEditRow` porque a navegação entre linhas (Anterior /
   * Próxima, dentro do próprio modal) precisa gravar a atual ANTES de trocar —
   * sem isso, andar uma linha joga fora o que a pessoa acabou de digitar, sem
   * aviso e sem desfazer.
   */
  function linhasComAEdicaoGravada() {
    const updated = [...editRows]
    const row = { ...updated[editingRow] }
    fieldKeys.forEach(k => { row[k] = editForm[k] || '' })
    const { textos, porCampo } = conferirLinha(row, entityType, entityConfig)
    if (entityType === 'vehicles' && !porCampo.placa) {
      row.placa = row.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
    }
    row._errors = textos
    row._errosPorCampo = porCampo
    row._status = textos.length === 0 ? 'ok' : 'erro'
    updated[editingRow] = row
    return updated
  }

  function saveEditRow() {
    if (editingRow === null) return
    setEditRows(linhasComAEdicaoGravada())
    setEditingRow(null)
  }

  /**
   * Salva a linha aberta e abre OUTRA sem sair do modal.
   *
   * O trabalho desta tela é percorrer as linhas recusadas, e até aqui cada uma
   * custava fechar o modal, achar o cartão na grade e clicar no lápis de novo —
   * com o agravante de que a linha recém-corrigida sai do filtro "Com erro" e
   * reembaralha a grade debaixo do dedo.
   */
  function irParaLinha(destino) {
    if (editingRow === null || destino == null) return
    const linhas = linhasComAEdicaoGravada()
    setEditRows(linhas)
    const form = {}
    fieldKeys.forEach(k => { form[k] = linhas[destino][k] || '' })
    setEditForm(form)
    setEditingRow(destino)
  }

  function removeRow(idx) {
    setEditRows(prev => prev.filter((_, i) => i !== idx))
  }

  async function lookupPlaca(idx) {
    const row = editRows[idx]
    const placa = (row.placa || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
    if (!placa || placa.length < 7) return
    setLookingUp(prev => ({ ...prev, [idx]: true }))
    try {
      const { data } = await api.get('/plates/lookup', { params: { placa } })
      const fields = data.data?.fields || {}
      const updated = [...editRows]
      const r = { ...updated[idx] }
      if (fields.marca) r.marca = (fields.marca || '').toUpperCase()
      if (fields.modelo) r.modelo = (fields.modelo || '').toUpperCase()
      if (fields.ano_fabricacao) r.ano_fabricacao = fields.ano_fabricacao
      if (fields.ano_modelo) r.ano_modelo = fields.ano_modelo
      if (fields.cor) r.cor = (fields.cor || '').toUpperCase()
      if (fields.chassi) r.chassi = (fields.chassi || '').toUpperCase()
      if (fields.tipo_veiculo) r.tipo_veiculo = (fields.tipo_veiculo || '').toUpperCase()
      if (fields.combustivel) r.combustivel = (fields.combustivel || '').toUpperCase()
      if (fields.municipio) r.municipio = (fields.municipio || '').toUpperCase()
      if (fields.uf) r.uf = (fields.uf || '').toUpperCase()
      // Reconferir, e não declarar `ok`: a consulta preenche marca/modelo/cor,
      // e não torna válida uma placa que a conferência recusou.
      const { textos, porCampo } = conferirLinha(r, entityType, entityConfig)
      r._errors = textos
      r._errosPorCampo = porCampo
      r._status = textos.length === 0 ? 'ok' : 'erro'
      updated[idx] = r
      setEditRows(updated)
    } catch {
      // silenciar erro de consulta
    } finally {
      setLookingUp(prev => ({ ...prev, [idx]: false }))
    }
  }

  async function lookupAllPlacas() {
    const validRows = editRows
      .map((r, i) => ({ idx: i, placa: r.placa }))
      .filter(r => r.placa && isValidPlaca(r.placa))

    for (const { idx } of validRows) {
      const row = editRows[idx]
      // Só consulta se faltam dados
      if (!row.marca && !row.modelo) {
        await lookupPlaca(idx)
        // Pequeno delay entre consultas
        await new Promise(resolve => setTimeout(resolve, 300))
      }
    }
  }

  async function handleMigrate() {
    if (!selectedTenant) { setError('Selecione uma empresa.'); return }
    const validRows = editRows.filter(r => r._status === 'ok')
    if (validRows.length === 0) { setError('Nenhum registro válido para migrar.'); return }

    if (!confirm(`Migrar ${validRows.length} registro(s) de ${entityConfig.label}?`)) return

    setImporting(true)
    setError('')
    setResult(null)

    const rows = validRows.map(r => {
      const clean = {}
      fieldKeys.forEach(k => { if (r[k]) clean[k] = r[k] })
      return clean
    })

    try {
      const { data } = await api.post('/admin/bulk-import', {
        tenant_id: parseInt(selectedTenant),
        entity: entityType,
        rows,
        modo,
      })
      setResult(data.data || data)
      setStep(4)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao migrar.')
    } finally {
      setImporting(false)
    }
  }

  // O motivo de cada linha recusada, pelo nome que a API usa (`errorDetails`)
  // e pelo antigo, que esta tela lia sozinho — e por isso nunca mostrava nada.
  const motivosDasLinhas = result?.errorDetails || result?.error_details || []

  const okCount = editRows.filter(r => r._status === 'ok').length
  const errCount = editRows.filter(r => r._status === 'erro').length

  /**
   * As linhas que o filtro deixa ver, com o indice ORIGINAL preso a cada uma.
   *
   * O indice tem de viajar junto: `openEditRow`, `removeRow` e `lookupPlaca`
   * recebem a posicao dentro de `editRows`, e filtrando a lista o `map` daria
   * a posicao dentro do FILTRO — editar a segunda linha com erro mexeria na
   * segunda linha da planilha, que pode estar certa. E o tipo de defeito que
   * nao da erro em lugar nenhum e grava o dado trocado.
   */
  const linhasVisiveis = useMemo(() => (
    editRows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => (
        filtro === 'todos' ? true
          : filtro === 'ok' ? row._status === 'ok'
            : row._status !== 'ok'
      ))
  ), [editRows, filtro])

  const PASSOS = [
    { n: 1, rotulo: 'Carregar planilha', icone: <IconePlanilha tamanho={15} /> },
    { n: 2, rotulo: 'Mapear colunas', icone: <IconeMapear tamanho={15} /> },
    { n: 3, rotulo: 'Revisar e editar', icone: <IconeConferir tamanho={15} /> },
    { n: 4, rotulo: 'Resultado', icone: <IconeBandeira tamanho={15} /> },
  ]

  const colunasMapeadas = parsed
    ? parsed.headers.filter(h => mapping[h]).length
    : 0

  const empresaEscolhida = tenants.find(t => String(t.id) === String(selectedTenant))

  return (
    <div>
      <PageHeader
        title="Migrações / Sincronismo"
        icon={<IconePlanilha tamanho={22} />}
        color="orange"
        subtitle="Trazer uma base inteira de fora, conferindo antes de gravar."
        right={step > 1 ? (
          <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={resetAll}>Nova importação</button>
        ) : null}
      />

      {/* A trilha de passos agora e a MESMA de "Migrar API" (o item de menu
          vizinho), e o passo ja concluido volta com um toque — quem errou o
          mapeamento so descobre na revisao, e ali a unica saida era o botao
          do rodape, um passo por vez.

          No passo 4 ela fica inerte de proposito: a migracao ja foi gravada,
          e voltar a revisao mostraria uma lista que nao corresponde mais ao
          banco. Dali so se comeca de novo. */}
      <PassosDoAssistente
        passos={PASSOS}
        atual={step}
        aoIr={step < 4 ? (n) => setStep(n) : undefined}
      />

      {error && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '12px 16px', marginBottom: 16, borderRadius: 10,
          borderLeft: '4px solid var(--color-red)',
          background: 'rgba(255,59,48,0.08)', fontSize: 14, color: 'var(--color-red)',
        }}>
          <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeAlerta tamanho={16} /></span>
          {error}
        </div>
      )}

      {/* ======== PASSO 1: empresa, tipo de dado e arquivo ======== */}
      {step === 1 && (
        <>
          <Secao
            icone={<IconeEmpresa tamanho={15} />}
            titulo="Para qual empresa"
            descricao="A planilha entra NESTA empresa, e importação escreve em cima de dado real. Confira antes de carregar o arquivo."
          />
          <div className="ios-card" style={{ padding: 20, marginBottom: 18 }}>
            <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
              <div className="ios-form-row">
                <label>Empresa</label>
                <select value={selectedTenant} onChange={e => setSelectedTenant(e.target.value)}>
                  <option value="">-- Selecione --</option>
                  {tenants.map(t => (
                    <option key={t.id} value={t.id}>{t.empresa_nome} {t.cnpj ? `(${t.cnpj})` : ''}</option>
                  ))}
                </select>
              </div>
            </div>
            {/* A empresa escolhida repetida em VERDE embaixo do seletor.
                Num `<select>` fechado o nome fica em letra de formulario, do
                mesmo tamanho do rotulo — e esta e a escolha que decide em qual
                base de producao as 300 linhas vao cair. */}
            {empresaEscolhida && (
              <div style={{ marginTop: 12 }}>
                <Chip cor="green" icone={<IconeEmpresa tamanho={12} />}>
                  {empresaEscolhida.empresa_nome}
                </Chip>
              </div>
            )}
          </div>

          <Secao
            icone={<IconeConferir tamanho={15} />}
            titulo="O que vai ser importado"
            descricao="Cada tipo tem seus campos e sua regra de duplicidade. Trocar o tipo recomeça a importação."
          />
          <div className="ios-card" style={{ padding: 20, marginBottom: 18 }}>
            {/* CARTAO POR TIPO, e nao um `<select>` com cinco palavras.
                A escolha muda tudo o que vem depois — os campos do mapeamento,
                a validacao e a regra de "ja existe" — e num seletor fechado
                ela tinha o mesmo peso visual de um filtro de ordenacao. */}
            <div style={{
              display: 'grid', gap: 10,
              gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
            }}>
              {ENTITY_TYPES.map(t => {
                const escolhido = entityType === t.value
                const cor = PALETA[t.cor] || 'var(--color-blue)'
                return (
                  <div
                    key={t.value}
                    onClick={() => { setEntityType(t.value); resetAll() }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEntityType(t.value); resetAll() } }}
                    style={{
                      padding: 14, borderRadius: 12, cursor: 'pointer', minWidth: 0,
                      border: `2px solid ${escolhido ? cor : 'var(--color-border)'}`,
                      background: escolhido ? `color-mix(in srgb, ${cor} 8%, var(--color-surface))` : 'var(--color-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span style={{
                        width: 38, height: 38, borderRadius: 10, flexShrink: 0,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        background: `color-mix(in srgb, ${cor} 14%, var(--color-surface))`, color: cor,
                      }}>{t.icone}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 15, overflowWrap: 'anywhere' }}>{t.label}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--color-text-tertiary)', marginTop: 1 }}>
                          {t.fields.length} campos
                        </div>
                      </div>
                    </div>
                    <div style={{
                      fontSize: 12, color: 'var(--color-text-secondary)',
                      marginTop: 9, lineHeight: 1.45,
                    }}>{t.resumo}</div>
                  </div>
                )
              })}
            </div>

            {entityType === 'leads' && (
              <div style={{
                marginTop: 14, padding: '12px 14px', borderRadius: 10,
                borderLeft: '4px solid var(--color-orange)',
                background: 'rgba(255,149,0,0.08)',
                fontSize: 12.5, color: 'var(--color-text-secondary)', lineHeight: 1.55,
              }}>
                O lead é localizado por <b>documento, telefone/WhatsApp ou e-mail</b>: quem
                já está no funil é pulado, nunca reescrito — a planilha é a foto de um dia,
                e o lead no banco está sendo trabalhado.<br />
                <b>Estágio</b> e <b>Origem</b> aceitam o que a planilha escreve ("Em
                negociação", "Facebook", "Indicado") e são convertidos; valor que não existe
                no funil recusa a linha, com o número dela.<br />
                <b>E-mail do Vendedor</b> define o responsável — ele precisa ter login nesta
                empresa, senão o lead ficaria invisível para quem deve trabalhá-lo.
              </div>
            )}

            {entityType === 'chips' && (
              <div style={{ marginTop: 14 }}>
                <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                  <div className="ios-form-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                    <label>Chip que já existe</label>
                    <select value={modo} onChange={e => setModo(e.target.value)}>
                      <option value="completar">Completar o que está vazio (recomendado)</option>
                      <option value="substituir">Substituir pelo valor da planilha</option>
                      <option value="ignorar">Ignorar a linha</option>
                    </select>
                  </div>
                </div>
                <div style={{
                  marginTop: 10, fontSize: 12.5, lineHeight: 1.55,
                  color: 'var(--color-text-secondary)',
                }}>
                  O chip é localizado pelo ICCID. <b>Completar</b> não apaga nada: preenche
                  só os campos em branco — é o modo para a planilha de pacote de dados, que
                  a plataforma de rastreamento não sabe informar.
                </div>
              </div>
            )}
          </div>

          <Secao
            icone={<IconeEnviarArquivo tamanho={15} />}
            titulo="A planilha"
            descricao="CSV, TSV ou TXT, com a PRIMEIRA LINHA de cabeçalho. Nada é gravado agora: o arquivo só é lido no navegador."
          />
          <div className="ios-card" style={{ padding: 20 }}>
            {/* ARRASTAR E SOLTAR, alem do clique. O `<input type=file>` cru
                aparecia como o botao cinza do sistema operacional, de 90px,
                encostado na borda do cartao — a unica acao de um passo
                inteiro, com a cara de um detalhe. Um `<label>` embrulha o
                input (escondido) e vira a area toda. */}
            <label
              onDragOver={e => { e.preventDefault(); setArrastando(true) }}
              onDragLeave={() => setArrastando(false)}
              onDrop={e => {
                e.preventDefault()
                setArrastando(false)
                if (e.dataTransfer.files?.length) handleFileChange({ target: { files: e.dataTransfer.files } })
              }}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                gap: 8, padding: '28px 18px', borderRadius: 14, cursor: 'pointer',
                border: `2px dashed ${arrastando ? 'var(--color-blue)' : 'var(--color-border-strong)'}`,
                background: arrastando ? 'rgba(0,122,255,0.06)' : 'var(--color-surface-secondary)',
                textAlign: 'center',
              }}
            >
              <span style={{ color: 'var(--color-blue)' }}><IconeEnviarArquivo tamanho={34} /></span>
              <span style={{ fontSize: 15, fontWeight: 600 }}>
                Toque para escolher o arquivo, ou arraste aqui
              </span>
              <span style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                .csv, .tsv ou .txt — separador vírgula, ponto e vírgula ou tabulação
              </span>
              <input
                type="file" accept=".csv,.tsv,.txt" onChange={handleFileChange}
                style={{ display: 'none' }}
              />
            </label>

            {file && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 10, marginTop: 14,
                padding: '12px 14px', borderRadius: 10,
                borderLeft: '4px solid var(--color-green)',
                background: 'rgba(52,199,89,0.08)',
              }}>
                <span style={{ color: 'var(--color-green)', display: 'inline-flex' }}><IconePlanilha tamanho={20} /></span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{file.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                    {(file.size / 1024).toFixed(1)} KB
                  </div>
                </div>
              </div>
            )}

            {/* SEGUIR COM O ARQUIVO QUE JA ESTA CARREGADO.
                Sem este botao, voltar ao passo 1 pela trilha — para trocar a
                empresa, que e o motivo numero um de voltar — deixava a pessoa
                presa: o arquivo continuava lido, as linhas continuavam na
                memoria, e a unica forma de seguir era escolher o MESMO arquivo
                de novo, perdendo as correcoes feitas na revisao. */}
            {parsed && (
              <div style={{
                marginTop: 16, display: 'flex', justifyContent: 'space-between',
                gap: 10, flexWrap: 'wrap', alignItems: 'center',
              }}>
                <span style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                  {parsed.rows.length} {parsed.rows.length === 1 ? 'linha lida' : 'linhas lidas'}
                  {editRows.length > 0 && ', já revisadas'}
                </span>
                <button className="ios-btn ios-btn-primary" onClick={() => setStep(editRows.length > 0 ? 3 : 2)}>
                  {editRows.length > 0 ? 'Voltar para a revisão →' : 'Continuar o mapeamento →'}
                </button>
              </div>
            )}

            {/* OS CAMPOS QUE ESTA IMPORTACAO ACEITA, antes de abrir a planilha.
                Quem prepara o arquivo precisa saber o que o sistema sabe
                receber — e isso so aparecia no passo 2, DEPOIS de montar e
                carregar um arquivo que podia estar com as colunas erradas.
                O obrigatorio sai em vermelho. */}
            <div style={{ marginTop: 18 }}>
              <div style={{
                fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                textTransform: 'uppercase', color: 'var(--color-text-secondary)', marginBottom: 8,
              }}>
                Colunas aceitas em {entityConfig.label}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {entityConfig.fields.map(f => (
                  <Chip key={f.key} cor={f.required ? 'red' : 'cinza'}>
                    {f.label}{f.required ? ' *' : ''}
                  </Chip>
                ))}
              </div>
              <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginTop: 8, lineHeight: 1.5 }}>
                O cabeçalho não precisa bater letra por letra: "Celular", "Obs", "Etapa" e
                "Qtd Veículos" são reconhecidos, e o que sobrar você aponta à mão no próximo passo.
              </div>
            </div>
          </div>
        </>
      )}

      {/* ======== PASSO 2: mapear colunas ======== */}
      {step === 2 && parsed && (
        <>
          <Secao
            icone={<IconeMapear tamanho={15} />}
            titulo="Mapear colunas"
            descricao="Cada cartão é uma COLUNA da sua planilha. Verde: já achou o campo do RASTOR. Cinza: vai ser ignorada."
          />
          <div className="ios-card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
              <Chip cor="azul" icone={<IconePlanilha tamanho={12} />}>
                {parsed.rows.length} {parsed.rows.length === 1 ? 'linha' : 'linhas'}
              </Chip>
              <Chip cor="verde" icone={<IconeVisto tamanho={12} />}>
                {colunasMapeadas} de {parsed.headers.length} colunas mapeadas
              </Chip>
              {colunasMapeadas < parsed.headers.length && (
                <Chip cor="cinza">
                  {parsed.headers.length - colunasMapeadas} serão ignoradas
                </Chip>
              )}
            </div>

            {/* Uma coluna da planilha por CARTAO, em GRADE. Era tabela de tres
                colunas, e a terceira — o SELETOR do campo RASTOR, que e o
                trabalho desta etapa — ficava a direita, atras do rolamento
                lateral. Depois virou uma faixa por coluna, e um arquivo de 30
                colunas pedia 30 rolagens de tela. */}
            <div style={{
              display: 'grid', gap: 10,
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
            }}>
              {parsed.headers.map((h, i) => (
                <div key={i} className="ios-card" style={{
                  padding: 14, minWidth: 0,
                  borderLeft: `4px solid ${mapping[h] ? 'var(--color-green)' : 'var(--color-text-tertiary)'}`,
                }}>
                  <div style={{
                    fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                    textTransform: 'uppercase', color: 'var(--color-text-secondary)',
                  }}>
                    Na planilha
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 2, overflowWrap: 'anywhere' }}>{h}</div>
                  {parsed.rows[0]?.[h] ? (
                    <div style={{ marginTop: 7 }}>
                      <Chip cor="cinza" title={String(parsed.rows[0][h])} truncar>
                        ex.: {parsed.rows[0][h]}
                      </Chip>
                    </div>
                  ) : null}

                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 7, marginTop: 11,
                    color: mapping[h] ? 'var(--color-green)' : 'var(--color-text-tertiary)',
                  }}>
                    <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeSeta tamanho={15} /></span>
                    <select
                      className="ios-input"
                      value={mapping[h] || ''}
                      onChange={e => setMapping(prev => ({ ...prev, [h]: e.target.value }))}
                      style={{ width: '100%', minWidth: 0 }}
                    >
                      <option value="">— Ignorar esta coluna —</option>
                      {entityConfig.fields.map(f => (
                        <option key={f.key} value={f.key}>{f.label} ({f.key})</option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>

            <div style={{
              marginTop: 20, display: 'flex', justifyContent: 'space-between',
              gap: 10, flexWrap: 'wrap',
            }}>
              <button className="ios-btn ios-btn-plain" onClick={() => setStep(1)}>← Voltar</button>
              <button className="ios-btn ios-btn-primary" onClick={buildEditRows}>
                Revisar os dados →
              </button>
            </div>
          </div>
        </>
      )}

      {/* ======== PASSO 3: revisar e editar ======== */}
      {step === 3 && (
        <div>
          <Secao
            icone={<IconeConferir tamanho={15} />}
            titulo="Revisar e editar"
            descricao="Um cartão por linha da planilha, com a borda na cor do veredito. Nada foi gravado ainda."
            acao={entityType === 'vehicles' ? (
              <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={lookupAllPlacas}>
                Consultar placas na API
              </button>
            ) : null}
          />

          {/* Os contadores TAMBEM FILTRAM — e o mesmo cartao de contagem de
              Clientes e Indicacoes. Com 300 linhas, as 4 recusadas estavam
              anunciadas no topo e tinham de ser cacadas rolando a lista. */}
          <StatusFilterCards
            filters={[
              { key: 'todos', label: 'Todos', color: '#007AFF' },
              { key: 'ok', label: 'Válidos', color: '#34C759' },
              { key: 'erro', label: 'Com erro', color: '#FF3B30' },
            ]}
            active={filtro}
            counts={{ todos: editRows.length, ok: okCount, erro: errCount }}
            onChange={setFiltro}
          />

          {/* Dava para remover UMA A UMA todas as linhas da planilha, e a
              tela ficava com o cabecalho "0 registros" e nada embaixo —
              nenhuma palavra dizendo o que fazer. */}
          {editRows.length === 0 && (
            <div className="ios-empty">
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10, color: 'var(--color-text-tertiary)' }}>
                <IconePlanilha tamanho={46} />
              </div>
              <div className="ios-empty-title">Nenhuma linha sobrou</div>
              <div className="ios-empty-text">
                Todas as linhas da planilha foram removidas. Volte ao
                {' '}<strong>mapeamento</strong> para recomeçar, ou troque o arquivo.
              </div>
            </div>
          )}

          {/* O filtro pode esvaziar a lista sem a planilha estar vazia, e os
              dois casos precisam de respostas diferentes: "nao sobrou linha"
              manda trocar o arquivo, "nenhuma com erro" e uma BOA noticia. */}
          {editRows.length > 0 && linhasVisiveis.length === 0 && (
            <div className="ios-empty">
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10, color: 'var(--color-green)' }}>
                <IconeVisto tamanho={46} />
              </div>
              <div className="ios-empty-title">
                {filtro === 'erro' ? 'Nenhuma linha com erro' : 'Nenhuma linha válida'}
              </div>
              <div className="ios-empty-text">
                {filtro === 'erro'
                  ? <>As {editRows.length} linhas passaram na validação. Pode migrar.</>
                  : <>Nenhuma linha está pronta para migrar. Veja as que estão <strong>com erro</strong>.</>}
              </div>
            </div>
          )}

          {/* GRADE de cartoes, e nao uma faixa de largura cheia por linha.
              Era o que o dono olhava no print de 07/10/2026: oito registros de
              quatro campos ocupando oito telas, cada um com meia tela de
              branco a direita. Num monitor cabem tres por linha; no celular,
              um. Mesmo desenho de Clientes, Indicacoes e do Funil. */}
          <div style={{
            display: 'grid', gap: 12,
            gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
          }}>
            {linhasVisiveis.map(({ row, idx }) => {
              const erro = row._status === 'erro'
              const ok = row._status === 'ok'
              const cor = erro ? 'var(--color-red)' : ok ? 'var(--color-green)' : 'var(--color-orange)'
              /* Os campos PREENCHIDOS, ate oito. Mostrar os vazios encheria o
                 cartao de travessoes: numa planilha de leads, metade das 24
                 colunas vem em branco em quase toda linha. O que falta de
                 OBRIGATORIO ja sai na tarja de erro, escrito. */
              const preenchidos = entityConfig.fields.filter(f => row[f.key]).slice(0, 8)
              return (
                /* `flex` em coluna com as acoes em `marginTop: auto`: numa
                   grade, os cartoes da mesma linha ja tem a mesma ALTURA, mas
                   o conteudo de cada um e de um tamanho — e o lapis e a
                   lixeira ficavam cada um numa altura diferente, tres linhas
                   de botoes desalinhadas lado a lado. Agora encostam todos no
                   pe do cartao. */
                <div key={idx} className="ios-card" style={{
                  padding: 14, minWidth: 0, borderLeft: `4px solid ${cor}`,
                  display: 'flex', flexDirection: 'column',
                }}>
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    flexWrap: 'wrap', marginBottom: 12,
                  }}>
                    <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--color-text-tertiary)' }}>
                      #{idx + 1}
                    </span>
                    {ok && <Chip cor="verde" icone={<IconeVisto tamanho={12} />}>Válida</Chip>}
                    {erro && <Chip cor="vermelho" icone={<IconeAlerta tamanho={12} />}>Com erro</Chip>}
                    {row._status === 'pendente' && (
                      <Chip cor="laranja" icone={<IconeEspera tamanho={12} />}>Pendente</Chip>
                    )}
                  </div>

                  <GradeDeDados minimo={130}>
                    {preenchidos.map(f => (
                      <Dado key={f.key} icone={ICONE_DO_CAMPO[f.key]} rotulo={f.label}>
                        {row[f.key]}
                      </Dado>
                    ))}
                  </GradeDeDados>

                  {erro && row._errors?.length > 0 && (
                    <div style={{
                      display: 'flex', alignItems: 'flex-start', gap: 7, marginTop: 12,
                      fontSize: 12.5, color: 'var(--color-red)',
                      background: 'rgba(255,59,48,0.10)', borderRadius: 8, padding: '8px 10px',
                      lineHeight: 1.45,
                    }}>
                      <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1 }}>
                        <IconeAlerta tamanho={14} />
                      </span>
                      {row._errors.join(' · ')}
                    </div>
                  )}

                  {/* `flexBasis: 'auto'` ANULANDO a classe, e nao por capricho:
                      `.acoes-cartao` traz `flex-basis: 100%`, escrito para
                      cartao cujo conteudo e uma LINHA flex que quebra — ali
                      "100%" e a largura, e serve para a linha de acoes ocupar
                      a faixa inteira. Neste cartao o eixo principal e a
                      COLUNA, e o mesmo 100% virou ALTURA: a caixa dos botoes
                      esticava para a altura do cartao e comia a margem
                      automatica, deixando os botoes no ar, no meio do branco.
                      Mesma familia do TableScroller fora de tabela. */}
                  <div className="acoes-cartao" style={{
                    display: 'flex', gap: 6, flexWrap: 'wrap',
                    flexBasis: 'auto', flexShrink: 0, marginTop: 'auto', paddingTop: 12,
                  }}>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => openEditRow(idx)} title="Editar esta linha">
                      <IconeLapis tamanho={15} />
                    </button>
                    {entityType === 'vehicles' && row.placa && isValidPlaca(row.placa) && (
                      <button
                        className="ios-btn ios-btn-secondary ios-btn-sm"
                        onClick={() => lookupPlaca(idx)}
                        disabled={lookingUp[idx]}
                        title="Buscar marca, modelo e cor pela placa"
                      >
                        <IconeLupa tamanho={15} />
                      </button>
                    )}
                    <button className="ios-btn ios-btn-destructive ios-btn-sm" onClick={() => removeRow(idx)} title="Remover esta linha da importação">
                      <IconeLixeira tamanho={15} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* O botao de migrar existia SO no topo. Com cinquenta linhas na
              lista, quem acabou de conferir a ultima tinha de rolar a pagina
              inteira de volta para achar o botao. */}
          <div style={{
            marginTop: 16, display: 'flex', justifyContent: 'space-between',
            gap: 10, flexWrap: 'wrap',
          }}>
            <button className="ios-btn ios-btn-plain" onClick={() => setStep(2)}>← Voltar ao mapeamento</button>
            {editRows.length > 0 && (
              <button className="ios-btn ios-btn-primary" onClick={handleMigrate} disabled={importing || okCount === 0}>
                {importing ? 'Migrando...' : `Migrar ${okCount} registro(s)`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ======== MODAL EDITAR LINHA ======== */}
      {/* O modal existe para CONSERTAR a linha que a conferência recusou, e é
          por aí que ele foi refeito em 07/10/2026 (pedido do dono em cima de um
          print):

          · o erro não dizia ONDE. Vinha como uma frase no topo
            ("Nome obrigatório · Telefone inválido") e, logo abaixo, vinte e
            quatro campos iguais — achar qual era trabalho de leitura. Agora o
            campo recusado tem faixa e fundo vermelhos, e a frase embaixo DELE;
          · o campo vazio parecia preenchido: o `text-transform: uppercase` do
            input vale também para o placeholder, então "Telefone" saía
            "TELEFONE" em cinza, com a mesma cara de um dado importado. E o
            placeholder só repetia o rótulo que já está à esquerda — saiu;
          · corrigir a segunda linha recusada custava fechar o modal, achar o
            cartão na grade e clicar no lápis — com a grade reembaralhando,
            porque a linha corrigida sai do filtro "Com erro". O rodapé agora
            anda de linha em linha e pula direto para a próxima recusada;
          · as seções usavam o cabeçalho de PÁGINA. Dentro de um modal o padrão
            é o do formulário: rótulo pequeno em caixa alta e a caixa cinza
            (`--color-surface-secondary`), como em todo Novo/Editar da CrudPage. */}
      {editingRow !== null && (() => {
        const linha = editRows[editingRow] || {}
        const errosPorCampo = linha._errosPorCampo || {}
        const primeiroCampoComErro = Object.keys(errosPorCampo)[0]
        const outrasComErro = editRows
          .map((r, i) => (r._status === 'erro' && i !== editingRow ? i : null))
          .filter(i => i !== null)
        // A próxima recusada DEPOIS desta; não havendo, volta à primeira — com
        // três linhas erradas, parar na última obrigaria a fechar e recomeçar.
        const proximaComErro = outrasComErro.find(i => i > editingRow) ?? outrasComErro[0] ?? null
        return (
          <div className="ios-modal-overlay" onClick={() => setEditingRow(null)}>
            <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
              <div className="ios-modal-header">
                <button className="ios-btn ios-btn-plain" onClick={() => setEditingRow(null)}>Cancelar</button>
                {/* O veredito vem junto do número: o cartão mostra
                    "Válida"/"Com erro" e o modal abria sem dizer em que estado
                    a linha está — e é o estado que diz se ainda há o que fazer. */}
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  Linha #{editingRow + 1}
                  <Chip
                    cor={linha._status === 'erro' ? 'red' : 'green'}
                    icone={linha._status === 'erro' ? <IconeAlerta tamanho={12} /> : <IconeVisto tamanho={12} />}
                  >{linha._status === 'erro' ? 'Com erro' : 'Válida'}</Chip>
                </h2>
                <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={saveEditRow}>Salvar</button>
              </div>

              <div className="ios-modal-body">
                {/* A tarja só quando há MAIS DE UM campo recusado. Com um só,
                    ela repetia palavra por palavra a mensagem que já está no
                    campo — "Nome obrigatório" aparecia três vezes em 300px,
                    contando o selo do cabeçalho. Com dois ou mais ela ganha
                    função: diz quantos são, antes de rolar a lista. */}
                {linha._errors?.length > 1 && (
                  <div style={{
                    display: 'flex', alignItems: 'flex-start', gap: 8,
                    padding: '10px 14px', marginBottom: 16, borderRadius: 8,
                    borderLeft: '4px solid var(--color-red)',
                    background: 'rgba(255,59,48,0.08)', fontSize: 13, color: 'var(--color-red)',
                    lineHeight: 1.45,
                  }}>
                    <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1 }}>
                      <IconeAlerta tamanho={14} />
                    </span>
                    <span>{linha._errors.length} campos recusados — estão marcados abaixo.</span>
                  </div>
                )}

                {/* O formulário em SEÇÕES: obrigatório em cima, o resto embaixo.
                    Uma lista corrida de 24 campos (o caso dos Leads) não tem
                    onde o olho parar. */}
                {[
                  { titulo: 'Obrigatórios', icone: <IconeAlerta tamanho={14} />, campos: entityConfig.fields.filter(f => f.required) },
                  { titulo: 'Demais campos', icone: <IconeNota tamanho={14} />, campos: entityConfig.fields.filter(f => !f.required) },
                ].filter(g => g.campos.length > 0).map((g, idx) => (
                  <div key={g.titulo}>
                    <div className="ios-list-header" style={{
                      marginTop: idx ? 14 : 0, paddingLeft: 4,
                      display: 'flex', alignItems: 'center', gap: 7,
                    }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>{g.icone}</span>
                      {g.titulo}
                    </div>
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                      {g.campos.map(f => {
                        const erro = errosPorCampo[f.key]
                        return (
                          <div
                            key={f.key}
                            className="ios-form-row"
                            style={erro ? {
                              // Faixa na borda ALÉM do fundo: no tema escuro um
                              // fundo de 7% quase não aparece, e a faixa é o que
                              // sobrevive aos dois temas.
                              display: 'block',
                              background: 'rgba(255,59,48,0.07)',
                              boxShadow: 'inset 3px 0 0 var(--color-red)',
                            } : undefined}
                          >
                            {/* `display: contents` no caso normal: o invólucro
                                existe só para o campo com erro poder empilhar a
                                mensagem embaixo, e sem ele a linha deixaria de
                                ser o flex de rótulo+valor que o `.ios-form-row`
                                desenha. */}
                            <div style={erro ? { display: 'flex', alignItems: 'center' } : { display: 'contents' }}>
                              <label>
                                {f.label}
                                {f.required && <span style={{ color: 'var(--color-red)', marginLeft: 4 }}>*</span>}
                              </label>
                              {/* A MESMA regra de caixa do passo de revisão, e não
                                  uma própria. `estagio` e `origem` estão em
                                  `CAMPOS_INTOCADOS`: o servidor compara esses dois
                                  com a lista de códigos e recusa a linha inteira com
                                  um valor que não reconhece. Este campo era o único
                                  lugar da tela que os punha em MAIÚSCULAS — abrir a
                                  linha para consertar o nome mudava o estágio junto,
                                  sem ninguém ter digitado nele. */}
                              <input
                                type="text"
                                autoFocus={f.key === primeiroCampoComErro}
                                /* O traço, e não o rótulo repetido. Numa linha de
                                   Leads a maioria dos 24 campos vem vazia, e sem
                                   NADA à direita a lista vira uma coluna de
                                   rótulos inertes — não há sinal de que ali se
                                   digita. O traço marca a vaga sem fingir dado:
                                   "TELEFONE" em cinza, que era o que estava
                                   escrito aqui, tem a mesma cara de um valor que
                                   veio da planilha. */
                                placeholder="—"
                                value={editForm[f.key] || ''}
                                onChange={e => setEditForm(prev => ({
                                  ...prev,
                                  [f.key]: CAMPOS_INTOCADOS.has(f.key) ? e.target.value
                                    : ficaEmMinusculas(f.key) ? e.target.value.toLowerCase()
                                      : caixaDoPainel(e.target.value)
                                }))}
                                style={{
                                  textTransform: CAMPOS_INTOCADOS.has(f.key) ? 'none'
                                    : ficaEmMinusculas(f.key) ? 'lowercase' : 'uppercase',
                                  /* O campo recusado ganha CAIXA: borda, fundo
                                     branco e espaço interno. É o único lugar do
                                     modal onde alguém TEM de digitar, e num campo
                                     vazio sem moldura não havia o que clicar —
                                     a linha vermelha mostrava o problema e
                                     escondia a solução. */
                                  ...(erro ? {
                                    border: '1px solid var(--color-red)',
                                    borderRadius: 8,
                                    background: 'var(--color-surface)',
                                    padding: '6px 10px',
                                  } : null),
                                }}
                              />
                            </div>
                            {erro && (
                              <div style={{
                                fontSize: 12, color: 'var(--color-red)', textAlign: 'right',
                                marginTop: 2, lineHeight: 1.35,
                              }}>{erro}</div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Rodapé GRUDADO embaixo (`sticky`): quem rola os 24 campos dos
                  Leads chega ao fim da lista, e a navegação sumiria de vista se
                  só acompanhasse o conteúdo. O modal é o container da rolagem
                  (`.ios-modal { overflow-y: auto }`), então `bottom: 0` basta. */}
              <div style={{
                position: 'sticky', bottom: 0, zIndex: 1,
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 8, flexWrap: 'wrap',
                padding: '12px 20px', background: 'var(--color-surface)',
                borderTop: '0.5px solid var(--color-separator)',
              }}>
                <button
                  className="ios-btn ios-btn-secondary ios-btn-sm"
                  disabled={editingRow === 0}
                  onClick={() => irParaLinha(editingRow - 1)}
                >← Anterior</button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                    {editingRow + 1} de {editRows.length}
                  </span>
                  {/* O atalho que faz o trabalho desta tela: numa planilha de 300
                      linhas com 4 recusadas, andar de uma em uma não é percurso,
                      é caçada. Some quando não há mais nenhuma. */}
                  {proximaComErro !== null && (
                    <button
                      className="ios-btn ios-btn-secondary ios-btn-sm"
                      style={{ color: 'var(--color-red)' }}
                      onClick={() => irParaLinha(proximaComErro)}
                    >Próxima com erro</button>
                  )}
                </div>

                <button
                  className="ios-btn ios-btn-secondary ios-btn-sm"
                  disabled={editingRow >= editRows.length - 1}
                  onClick={() => irParaLinha(editingRow + 1)}
                >Próxima →</button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ======== PASSO 4: resultado ======== */}
      {step === 4 && result && (
        <>
          <Secao
            icone={<IconeBandeira tamanho={15} />}
            titulo="Migração concluída"
            descricao={`${entityConfig.label}${empresaEscolhida ? ` · ${empresaEscolhida.empresa_nome}` : ''}`}
          />
          <div className="ios-card" style={{ padding: 20 }}>
            <div style={{
              display: 'grid', gap: 12, marginBottom: 20,
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            }}>
              {[
                { rotulo: 'Importados', valor: result.imported || 0, cor: 'var(--color-green)', icone: <IconeVisto tamanho={18} /> },
                { rotulo: 'Completados', valor: result.updated || 0, cor: 'var(--color-blue)', icone: <IconeLapis tamanho={18} /> },
                { rotulo: 'Ignorados', valor: result.skipped || 0, cor: 'var(--color-orange)', icone: <IconeEspera tamanho={18} /> },
                { rotulo: 'Erros', valor: result.errors || 0, cor: 'var(--color-red)', icone: <IconeAlerta tamanho={18} /> },
              ].map(c => (
                <div key={c.rotulo} className="ios-card" style={{
                  padding: 16, textAlign: 'center', borderLeft: `4px solid ${c.cor}`,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'center', color: c.cor, marginBottom: 6 }}>{c.icone}</div>
                  <div style={{ fontSize: 28, fontWeight: 700, color: c.cor, lineHeight: 1 }}>{c.valor}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 5 }}>{c.rotulo}</div>
                </div>
              ))}
            </div>

            {/* A API responde `errorDetails`, em camelCase — esta tela lia
                `error_details` e NUNCA mostrava nada. O efeito era o pior
                possivel numa importacao: o contador dizia "4 erros" e a pessoa
                nao tinha como saber QUAIS linhas, com a planilha aberta ao
                lado. Os dois nomes ficam aceitos para o caso de a resposta
                mudar. */}
            {motivosDasLinhas.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{
                  fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                  textTransform: 'uppercase', color: 'var(--color-text-secondary)', marginBottom: 8,
                }}>
                  As linhas que o servidor recusou
                </div>
                <div style={{ display: 'grid', gap: 8, maxHeight: 260, overflow: 'auto' }}>
                  {motivosDasLinhas.map((e, i) => (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'flex-start', gap: 8,
                      padding: '10px 12px', borderRadius: 10,
                      borderLeft: '4px solid var(--color-red)',
                      background: 'rgba(255,59,48,0.07)', fontSize: 13, lineHeight: 1.45,
                    }}>
                      <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1, color: 'var(--color-red)' }}>
                        <IconeAlerta tamanho={14} />
                      </span>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        <strong>Linha {e.line}</strong> — {e.message}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button className="ios-btn ios-btn-primary" onClick={resetAll} style={{ width: '100%' }}>
              Nova migração
            </button>
          </div>
        </>
      )}
    </div>
  )
}
