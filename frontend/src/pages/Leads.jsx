// Funil de Vendas (Pipeline) - kanban visual de leads em 6 estagios.
//
// Endpoints:
//   GET    /leads (lista com filtros)
//   GET    /leads/funnel (metricas)
//   POST   /leads
//   PUT    /leads/:id
//   POST   /leads/:id/transition  { estagio, motivo_perda?, motivo_detalhe? }
//   POST   /leads/:id/convert     -> cria client + marca lead ganho

import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import api, { carregarTodos } from '../services/api'
import { useAuth } from '../contexts/AuthContext'
import PageHeader from '../components/PageHeader'
import TableScroller from '../components/TableScroller'
import { caixaDoPainel, paraCampoDeData, formatPhone, formatCpfCnpj, removeAccents, motivoDeTelefoneInvalido, telefoneMudou } from '../utils/formatting'
import { buscarEnderecoPorCep, digitosDoCep, mascaraDeCep } from '../utils/cep'
import { IconePessoa, IconeSeta } from '../components/IconesDaMigracao'
import { IconeEtiqueta, IconeNota, IconeTelefone, IconeCelular } from '../components/IconesDeCampo'
import T, { BolhaDeDica } from '../components/Term'
import IconeDoVeiculo from '../components/IconeDoVeiculo'
import ImportarLeads from '../components/ImportarLeads'
import FichaDoLead from '../components/FichaDoLead'
import { TIPOS_CONHECIDOS, ROTULO_DO_TIPO, tipoDaConsultaDePlaca } from '../utils/tipoDoVeiculo'
import { MARCAS_DE_VEICULO } from '../utils/marcasDeVeiculo'
import { CORES_CONHECIDAS, corDoVeiculo, nomeDaCorConhecida } from '../utils/corDoVeiculo'

const ESTAGIOS = [
  { key: 'novo',         label: 'Novos',        color: '#007AFF' },
  { key: 'qualificado',  label: 'Qualificados', color: '#5856D6' },
  { key: 'proposta',     label: 'Proposta',     color: '#FF9500' },
  { key: 'negociacao',   label: 'Negociação',   color: '#FFCC00' },
  { key: 'ganho',        label: 'Ganhos',       color: '#34C759' },
  { key: 'perdido',      label: 'Perdidos',     color: '#8E8E93' },
]

const ORIGENS = ['site', 'whatsapp', 'indicacao', 'instagram', 'google_ads', 'facebook_ads', 'telefone', 'outdoor', 'outros']
const MOTIVOS_PERDA = [
  { value: 'preco',           label: 'Preço alto' },
  { value: 'sem_interesse',   label: 'Sem interesse' },
  { value: 'concorrente',     label: 'Foi para concorrente' },
  { value: 'sem_contato',     label: 'Sem contato' },
  { value: 'plano_nao_serve', label: 'Plano não serve' },
  { value: 'outros',          label: 'Outros' },
]

// O valor da opcao que representa o plano DIGITADO a mao num lead antigo —
// nunca um id de `plans`, para nao colidir com plano de verdade.
const FORA_DA_TABELA = '__fora_da_tabela__'

/**
 * Preco do plano x quantidade de veiculos, que e o que o lead vale por mes.
 *
 * ARREDONDADO EM CENTAVOS, e isso nao e capricho: `79.90 * 3` em ponto
 * flutuante da `239.70000000000002`, e foi exatamente isso que o campo Valor
 * Estimado mostrou na primeira vez que esta tela foi aberta depois da
 * mudanca. Dinheiro com doze casas assusta quem esta cadastrando e viajaria
 * assim para `clients.valor_mensal` na conversao.
 */
const valorDoPlano = (plano, quantidade) =>
  Math.round(Number(plano.valor || 0) * Math.max(1, Number(quantidade) || 1) * 100) / 100

/**
 * Texto reduzido a uma chave comparavel: sem acento, sem caixa, sem espaco duplo.
 *
 * O acento sai DEPOIS do `normalize('NFD')` (e o que `removeAccents` faz):
 * apagar `[^A-Z0-9 ]` direto deletaria a letra acentuada, e "Basico" nunca
 * casaria com "Basico".
 *
 * Serve ao plano e ao veiculo pelo mesmo motivo: o cadastro tem a mesma coisa
 * escrita de varios jeitos ("Plano Basico"/"PLANO BASICO", "Mercedes-Benz"/
 * "MERCEDES BENZ"), e casar pelo texto cru deixaria o campo sem sugestao
 * justamente onde ela ja existe.
 */
const chaveComparavel = (texto) => removeAccents(String(texto || '')).toUpperCase().replace(/\s+/g, ' ').trim()

const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')
/**
 * A idade do lead, no canto do cartão.
 *
 * O `Math.max(0, …)` não é defensivo à toa: `Math.floor` de um número
 * NEGATIVO desce, então uma diferença de −3 segundos virava `-1` e o cartão
 * de um lead recém-criado anunciava **"-1d"** no lugar de "hoje". O carimbo
 * (`created_at`) vem do relógio do SERVIDOR, e o cálculo é feito com o
 * relógio do NAVEGADOR: bastam segundos de diferença entre os dois — medido
 * em 08/10/2026 no funil da empresa 66, com os relógios 3s apartados. Idade
 * negativa não existe; o que existe é relógio desencontrado.
 */
const daysAgo = (d) => {
  if (!d) return '-'
  const ms = Date.now() - new Date(d).getTime()
  const days = Math.max(0, Math.floor(ms / 86400000))
  if (days === 0) return 'hoje'
  if (days === 1) return 'ontem'
  if (days < 30) return `${days}d`
  return `${Math.floor(days / 30)}mes`
}

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '14px 16px' }

/** Cor e ícone da ORIGEM do lead — cada canal com sua identidade, como os
 *  chips de informação das outras telas. */
const ORIGEM_INFO = {
  whatsapp:     { cor: '#25D366', icone: '💬' },
  site:         { cor: '#007AFF', icone: '🌐' },
  indicacao:    { cor: '#AF52DE', icone: '🤝' },
  instagram:    { cor: '#E1306C', icone: '📷' },
  google_ads:   { cor: '#FF9500', icone: '🔍' },
  facebook_ads: { cor: '#1877F2', icone: '👍' },
  telefone:     { cor: '#34C759', icone: '📞' },
  outdoor:      { cor: '#30B0C7', icone: '📢' },
  outros:       { cor: '#8E8E93', icone: '•' },
}

/** Piso de largura de uma coluna do quadro, em px.
 *
 * Acima dele as seis colunas dividem a tela em partes iguais e casam com os
 * seis KPIs; abaixo, o quadro transborda e as setas do TableScroller entram.
 * 176 poe esse limite em 1.116px de area util — folga para a janela estreita
 * sem espremer o cartao a ponto de o valor nao caber. */
const LARGURA_MINIMA_DA_COLUNA = 176

/** Altura unica do cartao de lead, em px.
 *
 * Cabe o pior caso que a tela mostra: nome de duas linhas, cidade, tres chips
 * em tres linhas (o do veiculo raramente divide a linha com outro) e a linha
 * da proxima acao. Mexer aqui sem conferir os tres chips corta o de baixo. */
const ALTURA_DO_CARTAO = 176

/** Chip de atributo colorido (cor + fundo explícitos).
 *
 * `whiteSpace: nowrap` sozinho fazia o chip VARAR o cartao: nome de veiculo
 * como "VOLKSWAGEN GOL 1.6 TRENDLINE" nao quebra e nao encolhe, entao o texto
 * saia pela direita por cima da coluna vizinha. Pior, o transbordo contava no
 * `scrollWidth` do quadro e acendia as setas de rolagem num quadro que cabia
 * inteiro na tela.
 *
 * Agora o chip e limitado a largura do cartao e o texto corta com reticencias;
 * o nome completo fica no `title`, para quem passar o mouse. */
function Chip({ cor, fundo, titulo, children }) {
  return (
    <span title={titulo} style={{
      display: 'inline-flex', alignItems: 'center', padding: '2px 9px',
      borderRadius: 999, fontSize: 11, fontWeight: 600, color: cor, background: fundo,
      maxWidth: '100%', minWidth: 0, overflow: 'hidden',
    }}>
      {/* O texto vai num span PROPRIO porque `text-overflow: ellipsis` nao age
          em caixa flex — no chip de fora ele era ignorado e o nome do veiculo
          era cortado a seco, sem as reticencias que avisam que falta texto. */}
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{children}</span>
    </span>
  )
}

function LeadCard({ lead, onClick }) {
  const proxima = lead.proxima_acao ? new Date(lead.proxima_acao) : null
  const proximaAtrasada = proxima && proxima < new Date()
  // Borda na cor do estágio; vira vermelha quando a próxima ação venceu —
  // esse é o sinal que faz o vendedor voltar ao lead.
  const corEstagio = ESTAGIOS.find((e) => e.key === lead.estagio)?.color || '#8E8E93'
  const corBorda = proximaAtrasada ? '#FF3B30' : corEstagio
  const og = ORIGEM_INFO[lead.origem] || ORIGEM_INFO.outros
  const veiculo = lead.veiculo_modelo
    ? `${[lead.veiculo_marca, lead.veiculo_modelo].filter(Boolean).join(' ')}${lead.veiculo_quantidade > 1 ? ` x${lead.veiculo_quantidade}` : ''}`
    : null
  return (
    <div onClick={onClick} style={{
      ...card, padding: '12px 12px 12px 13px', cursor: 'pointer', marginBottom: 8,
      borderLeft: `3px solid ${corBorda}`,
      // ALTURA FIXA, e nao "o que o conteudo pedir". O cartao crescia com nome
      // de tres linhas, com cidade, com chip a mais — e ai a segunda linha de
      // cada coluna comecava numa altura diferente, escalonada de ponta a
      // ponta do quadro. Com todos do mesmo tamanho as linhas casam entre as
      // seis colunas, que e como se le um kanban.
      height: ALTURA_DO_CARTAO, boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 3 }}>
        {/* Duas linhas no maximo: "LOCADORA DE VEICULOS GUARANI LTDA" ocupava
            tres e empurrava os chips para fora do cartao. */}
        <span title={lead.nome} style={{
          fontWeight: 700, fontSize: 14, lineHeight: 1.25, minWidth: 0,
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>{lead.nome}</span>
        <span style={{ fontSize: 11, color: 'var(--color-text-tertiary)', flexShrink: 0 }}>{daysAgo(lead.created_at)}</span>
      </div>
      {/* A linha da cidade fica RESERVADA mesmo vazia: sem isso o cartao sem
          cidade subia os chips e desalinhava o conteudo entre dois cartoes de
          mesma altura. */}
      <div style={{
        fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 6, minHeight: 17,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>{lead.cidade ? `📍 ${lead.cidade}` : ''}</div>
      {/* Atributos como CHIPS: valor (verde), veículo (cinza), origem (cor do canal). */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignContent: 'flex-start', flex: 1, overflow: 'hidden' }}>
        {Number(lead.valor_estimado) > 0 && (
          <Chip cor="#34C759" fundo="rgba(52,199,89,0.14)">💳 {fmtBRL(lead.valor_estimado)}</Chip>
        )}
        {veiculo && (
          <Chip cor="var(--color-text-secondary)" fundo="var(--color-surface-tertiary)" titulo={veiculo}>
            {/* O desenho sai no TIPO e na COR que o lead declarou (colunas
                `veiculo_tipo`/`veiculo_cor`, de 07/10/2026). Antes disso ele
                entrava com `null` — carro para tudo, inclusive para a moto e
                para o caminhao, no quadro inteiro. */}
            <IconeDoVeiculo veiculo={lead} tamanho={13} /> {veiculo}
          </Chip>
        )}
        {lead.origem && (
          <Chip cor={og.cor} fundo={`${og.cor}1A`}>{og.icone} {lead.origem.replace(/_/g, ' ')}</Chip>
        )}
      </div>
      {/* Mesmo sem proxima acao a linha existe, pelo mesmo motivo da cidade. */}
      <div style={{ fontSize: 11, minHeight: 15, fontWeight: proximaAtrasada ? 600 : 400, color: proximaAtrasada ? '#FF3B30' : 'var(--color-text-secondary)' }}>
        {proxima ? `${proximaAtrasada ? '⚠ Atrasada' : '📅 Próxima'} · ${new Date(lead.proxima_acao).toLocaleDateString('pt-BR')}` : ''}
      </div>
    </div>
  )
}

/**
 * Um dos seis indicadores da faixa, que se EXPLICA ao receber o mouse.
 *
 * O rotulo sozinho nao diz o que o numero mede: "Total (3m)" nao conta que o
 * recorte sao os leads CRIADOS nos ultimos tres meses, e "Ganhos" nao conta
 * que o 9 daqui e o 12 da coluna logo abaixo respondem a perguntas
 * diferentes — a faixa olha tres meses, o quadro olha a empresa inteira. Essa
 * e a confusao mais facil de cometer nesta tela, e ela nasce justamente de
 * ninguem ter onde ler o que cada caixa significa.
 *
 * O toque tambem abre (`onClick`), porque no celular nao ha mouse e o cartao
 * nao leva a lugar nenhum — o clique estava sobrando.
 */
function KpiBox({ label, value, color, dica, ancora }) {
  const [aberta, setAberta] = useState(false)
  if (!dica) {
    return (
      <div style={{ ...card, textAlign: 'center', padding: '14px 16px' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
        <div style={{ fontSize: 22, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      </div>
    )
  }
  return (
    <div
      // `tabIndex`/`onFocus`: a dica tem que ser alcancavel pelo teclado, senao
      // ela so existe para quem usa mouse.
      tabIndex={0}
      aria-label={`${typeof label === 'string' ? label : ''}: ${dica}`}
      onMouseEnter={() => setAberta(true)}
      onMouseLeave={() => setAberta(false)}
      onFocus={() => setAberta(true)}
      onBlur={() => setAberta(false)}
      onClick={() => setAberta((v) => !v)}
      style={{ ...card, textAlign: 'center', padding: '14px 16px', position: 'relative', cursor: 'help' }}
    >
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {aberta && <BolhaDeDica ancora={ancora}>{dica}</BolhaDeDica>}
    </div>
  )
}

/**
 * O CABEÇALHO DE SEÇÃO do modal, com DESENHO e não emoji.
 *
 * Os cinco cabeçalhos deste formulário estavam escritos cinco vezes, e quatro
 * deles com emoji (👤 ➡️ 🎯 📝). Emoji não aceita cor: no cinza do cabeçalho o
 * 👤 saía amarelo e o 🎯 vermelho, cada um puxando o olho para um lado enquanto
 * o texto ao lado é cinza — e no Windows 10 há emoji que a fonte do sistema
 * nem desenha. Com `currentColor`, o desenho pertence ao cabeçalho.
 *
 * `espaco` é a folga de cima que separa uma seção da anterior; a primeira não
 * leva, senão abre um vão depois do bloco de ações.
 */
function SecaoDoModal({ icone, titulo, espaco = false }) {
  return (
    <div className="ios-list-header" style={{
      marginTop: espaco ? 12 : 0, paddingLeft: 4,
      display: 'flex', alignItems: 'center', gap: 7,
    }}>
      <span style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 22, height: 22, borderRadius: 7, flexShrink: 0,
        background: 'var(--color-surface-tertiary)',
      }}>{icone}</span>
      {titulo}
    </div>
  )
}

const soDigitos = (v) => String(v || '').replace(/\D/g, '')

/**
 * O link da conversa, com o 55 na frente quando o número é brasileiro.
 *
 * `wa.me` exige o país: sem o 55, `wa.me/43994551120` abre o WhatsApp dizendo
 * que o número é inválido — o que parece defeito do cadastro e é do link.
 * Só monta o link com 10 ou 11 dígitos (fixo com DDD ou celular); abaixo disso
 * o número está incompleto e o botão não aparece.
 */
function linkDoWhatsapp(valor) {
  const d = soDigitos(valor)
  if (d.length < 10) return null
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}`
}

/**
 * Linha de telefone: o campo mascarado e, ao lado, o botão que FALA com a
 * pessoa.
 *
 * Num funil de vendas a ação seguinte a abrir a ficha quase sempre é ligar ou
 * mandar mensagem — e para isso era preciso selecionar o número, copiar e sair
 * da tela. O botão só existe quando há número suficiente para discar: botão
 * que abre o WhatsApp num número pela metade é pior que botão nenhum.
 */
function LinhaDeTelefone({ rotulo, valor, onChange, acao, soCelular = false }) {
  const digitados = soDigitos(valor).length
  const alcancavel = digitados >= 10 && acao.href
  /*
   * O aviso do nono dígito fica COLADO no campo, dentro do modal — o banner de
   * erro da página é desenhado atrás dele, e quem está digitando não veria
   * resposta nenhuma (o mesmo motivo do resultado da consulta de placa, logo
   * abaixo). Ele aparece enquanto se digita e some sozinho quando o número
   * fecha: não é recusa de tecla, é o campo dizendo o que falta.
   *
   * O PISO DE OITO DÍGITOS existe desde 09/10/2026, quando a regra passou a
   * recusar número pela metade: sem ele, o campo acusava "incompleto: 1 de 10"
   * na PRIMEIRA tecla e ficava vermelho durante a digitação inteira. Aviso que
   * aparece antes de a pessoa ter chance de errar é ruído, e ruído é o que faz
   * parar de ler os avisos — ver [[alarme-repetido-desliga-o-verdadeiro]].
   * Oito é onde falta pouco: o que sobra é o DDD ou o nono dígito.
   */
  const motivo = digitados >= 8 ? motivoDeTelefoneInvalido(valor, { soCelular }) : null
  return (
    <>
    <div className="ios-form-row">
      <label>{rotulo}</label>
      <input
        value={valor || ''}
        placeholder="(00) 00000-0000"
        onChange={(e) => onChange(formatPhone(e.target.value))}
      />
      {alcancavel ? (
        <a
          href={acao.href}
          target="_blank"
          rel="noreferrer"
          title={acao.titulo}
          style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 28, height: 28, borderRadius: 8, marginLeft: 8, flexShrink: 0,
            color: acao.cor, background: `color-mix(in srgb, ${acao.cor} 14%, transparent)`,
          }}
        >{acao.icone}</a>
      ) : (
        /* O vão fica reservado: sem ele, digitar o décimo dígito faz o campo
           encolher 36px de repente, debaixo do dedo de quem está digitando. */
        <span aria-hidden="true" style={{ width: 36, flexShrink: 0 }} />
      )}
    </div>
    {motivo && (
      <div style={{
        padding: '6px 14px 8px', fontSize: 12.5, lineHeight: 1.35,
        color: 'var(--color-red)', background: 'rgba(255,59,48,0.10)',
      }}>
        {motivo}
      </div>
    )}
    </>
  )
}


export default function Leads() {
  const [items, setItems] = useState([])
  const [meta, setMeta] = useState({ stageCounts: {}, total: 0 })
  const [funnel, setFunnel] = useState(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [origem, setOrigem] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({})

  /**
   * Um campo do lead, ja no formato em que o painel grava.
   *
   * O funil e a PORTA DE ENTRADA do cadastro: "Converter em Cliente" copia
   * estes campos para `clients`, e a tela de Clientes grava em maiusculas sem
   * acento desde sempre. Sem esta funcao, o mesmo cliente nascia "Joao Silva"
   * quando vinha do funil e "JOAO SILVA" quando era cadastrado a mao — duas
   * grafias do mesmo nome, e a busca nao junta as duas.
   *
   * O e-mail vai para MINUSCULAS, e nao fica como veio: e endereco de envio,
   * e "Joao@Empresa.com" e "joao@empresa.com" sao o mesmo destinatario que
   * conta como dois na hora de conferir duplicado.
   */
  function mudar(chave, valor) {
    const soMinuscula = chave === 'email'
    setForm((f) => ({ ...f, [chave]: soMinuscula ? String(valor).toLowerCase() : caixaDoPainel(valor) }))
  }

  /**
   * O CEP PUXA O ENDERECO — a mesma busca da tela de Clientes.
   *
   * Pedido do dono em 08/10/2026, com o print do Novo Lead: quem anota um
   * interessado no telefone nao vai digitar rua, cidade e UF enquanto conversa
   * — e cidade e o campo pelo qual o funil se organiza e por onde a visita e
   * roteirizada depois. Com o CEP, sao oito digitos e o resto vem pronto.
   *
   * A chamada vive em `utils/cep` e NAO e copiada para ca: la esta escrito que
   * o ViaCEP responde `{ erro: true }` com HTTP 200 e que o painel grava
   * endereco em maiusculas sem acento. Copia solta esquece os dois — e ha um
   * auto-teste (`config/busca-de-cep.test.ts`) que reprova quem chamar o
   * ViaCEP fora dali.
   *
   * O lead nao tem coluna de bairro nem de numero (`client_leads` guarda
   * `endereco`, `cidade`, `estado` e `cep`): entra o LOGRADOURO, e o resto do
   * endereco se completa no cadastro do cliente, depois da conversao.
   *
   * Nao achou o CEP? Nada e apagado. Endereco e opcional no lead, e recusar o
   * que a pessoa digitou porque um servico de terceiro nao respondeu troca uma
   * conveniencia por um bloqueio.
   */
  const [buscandoCep, setBuscandoCep] = useState(false)
  async function puxarEnderecoDoCep(valor) {
    setBuscandoCep(true)
    const achado = await buscarEnderecoPorCep(valor)
    setBuscandoCep(false)
    if (!achado) return
    setForm((f) => ({
      ...f,
      endereco: achado.endereco || f.endereco,
      cidade: achado.cidade || f.cidade,
      estado: achado.estado || f.estado,
    }))
  }
  const [saving, setSaving] = useState(false)
  const [showLost, setShowLost] = useState(null)
  const [perdaForm, setPerdaForm] = useState({ motivo_perda: '', motivo_detalhe: '' })
  const [vendedores, setVendedores] = useState([])
  const [indicadores, setIndicadores] = useState([])
  // A TABELA DE PRECOS da empresa, para o campo Plano do lead.
  //
  // O campo era um texto livre: cada pessoa escrevia o nome do plano como
  // lembrava ("BASICO", "Plano Basico", "basico 1"), e nada disso casa com
  // `plans.nome` — que e o nome que a cobranca usa. O prejuizo nao e estetico:
  // "Converter em Cliente" copia este campo para `clients.modelo_contrato`, e
  // o valor estimado vira `clients.valor_mensal`. Plano escrito a mao entrava
  // no cadastro do cliente como um plano que a empresa nao vende.
  // As sugestoes de Marca e Modelo: o que ESTA empresa ja cadastrou, por
  // frequencia (ver `/leads/veiculos-conhecidos`). A mesma picape entrava como
  // "VW", "VOLKSWAGEN" e "VOLKS" — tres veiculos diferentes para a busca, e o
  // icone do funil, que le marca e modelo, depende de quem digitou melhor.
  const [veiculosConhecidos, setVeiculosConhecidos] = useState({ marcas: [], modelos: [] })
  const [planos, setPlanos] = useState([])
  // O Valor Estimado foi DIGITADO por alguem? Enquanto nao foi, ele segue o
  // plano escolhido (preco x quantidade de veiculos). Depois de digitado, nao
  // se mexe mais: preco negociado nao pode ser apagado por trocar de plano.
  const [valorTocado, setValorTocado] = useState(false)
  const [toast, setToast] = useState('')
  const [importando, setImportando] = useState(false)
  // A CONSULTA DE PLACA do formulario: `null` enquanto ninguem consultou,
  // depois `{ ok, texto }`. O resultado fica AQUI, e nao no `error` da pagina:
  // aquele banner e desenhado atras do modal, onde quem acabou de clicar no
  // botao nao ve nada acontecer. Ver [[resposta-fora-do-campo-de-visao]].
  const [consultaDaPlaca, setConsultaDaPlaca] = useState(null)
  const [consultandoPlaca, setConsultandoPlaca] = useState(false)
  // O lead cuja FICHA esta aberta. Separado de `editing` de proposito: os dois
  // modais convivem no mesmo fluxo (ficha -> Editar -> formulario), e um
  // estado so obrigaria a adivinhar qual deles mostrar.
  const [vendo, setVendo] = useState(null)
  const [parametros, setParametros] = useSearchParams()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = {}
      if (search) params.search = search
      if (origem) params.origem = origem
      const [resList, resFunnel] = await Promise.all([
        api.get('/leads', { params }),
        api.get('/leads/funnel', { params: { meses: 3 } }),
      ])
      setItems(resList.data.data || [])
      setMeta(resList.data.meta || { stageCounts: {}, total: 0 })
      setFunnel(resFunnel.data.data)
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro ao carregar')
    } finally { setLoading(false) }
  }, [search, origem])

  useEffect(() => { load() }, [load])

  /**
   * `?abrir=<id>` ABRE a ficha daquele lead assim que a tela monta.
   *
   * E o outro lado do botao "Abrir no funil" do resultado da busca da Agenda
   * (08/10/2026): a busca encontra o compromisso marcado com quem ainda e
   * lead, e sem isto o botao levaria ao QUADRO INTEIRO do funil, onde a pessoa
   * teria de achar o cartao na coluna certa — o trabalho que o botao existe
   * para evitar. Mesmo arranjo de `?abrir=` em Ordens de Servico.
   *
   * O parametro sai da URL depois de usado (`replace`): sem isso, recarregar a
   * pagina ou voltar no navegador reabriria a ficha sem ninguem ter pedido.
   * Erra em silencio de proposito — lead de outra empresa, numero inventado ou
   * lead que o vendedor nao alcanca respondem 404, e a pessoa fica no funil,
   * que e o destino do botao de qualquer jeito.
   */
  useEffect(() => {
    const pedido = parametros.get('abrir')
    if (!pedido) return
    setParametros({}, { replace: true })
    api.get(`/leads/${pedido}`)
      .then((r) => setVendo(r.data.data))
      .catch(() => { /* o funil ja esta na tela */ })
  }, [parametros, setParametros])

  const { user } = useAuth()
  const ehVendedor = user?.perfil === 'vendedor'

  useEffect(() => {
    // `/users` e so do admin: para o vendedor a chamada era um 403 a cada
    // visita e o seletor "Responsavel" ficava vazio. O responsavel do lead
    // que ele abre e ele mesmo (a API tambem preenche, se vier vazio).
    if (ehVendedor) {
      setVendedores([{ id: user.id, nome: user.nome }])
      return
    }
    api.get('/users').then((r) => {
      const list = r.data.data || []
      setVendedores(list.filter((u) => ['vendedor', 'admin', 'supervisor'].includes(u.perfil)))
    }).catch(() => {})
  }, [ehVendedor, user?.id, user?.nome])

  // So planos ATIVOS: o inativo continua precificando quem ja o tem, mas
  // oferece-lo numa venda nova e vender o que a empresa parou de vender.
  // (Mesma leitura da tela de Veiculos.) `/plans` aceita vendedor, admin e
  // supervisor — os perfis que abrem esta tela.
  useEffect(() => {
    carregarTodos('/plans', { params: { status: 'ativo' } })
      .then(setPlanos)
      .catch(() => setPlanos([]))
  }, [])

  useEffect(() => {
    api.get('/leads/veiculos-conhecidos')
      .then((r) => setVeiculosConhecidos(r.data?.data || { marcas: [], modelos: [] }))
      .catch(() => {})
  }, [])

  // O plano da tabela de precos que corresponde ao que esta GRAVADO no lead.
  //
  // Casar pelo texto cru nao serve: ate 08/10/2026 este campo era digitado e
  // `mudar()` gravava em MAIUSCULAS SEM ACENTO, entao "Plano Basico" do
  // cadastro esta aqui como "PLANO BASICO". Sem a comparacao por chave, todo
  // lead anterior abriria com o seletor vazio.
  const planoEscolhido = planos.find((p) => chaveComparavel(p.nome) === chaveComparavel(form.plano))

  // AS MARCAS SUGERIDAS: as da empresa na frente, por uso; o catalogo base
  // embaixo, sem repetir. A ordem e o que a lista nativa mostra primeiro, e a
  // grafia que esta empresa adotou tem que ganhar da generica.
  const marcasDaEmpresa = veiculosConhecidos.marcas || []
  const jaTem = new Set(marcasDaEmpresa.map(chaveComparavel))
  const marcasSugeridas = [
    ...marcasDaEmpresa,
    ...MARCAS_DE_VEICULO.filter((m) => !jaTem.has(chaveComparavel(m))),
  ]

  /**
   * OS MODELOS SUGERIDOS, filtrados pela marca que esta no formulario.
   *
   * Sem o filtro, o campo Modelo ofereceria os 253 modelos da empresa inteira
   * (medido na APOLLOSAT em 08/10/2026) para quem acabou de escrever "HONDA".
   * Marca que a empresa ainda nao tem cai na lista inteira, de proposito: e
   * melhor oferecer demais do que oferecer nada no primeiro cadastro dela.
   */
  const marcaNoForm = chaveComparavel(form.veiculo_marca)
  const modelosDaMarca = marcaNoForm
    ? (veiculosConhecidos.modelos || []).filter((m) => chaveComparavel(m.marca) === marcaNoForm)
    : []
  const modelosSugeridos = [
    ...new Set((modelosDaMarca.length ? modelosDaMarca : (veiculosConhecidos.modelos || []))
      .map((m) => m.modelo)),
  ]

  /**
   * Escrever o MODELO pode preencher a marca sozinho.
   *
   * Quem recebe "quero rastrear um PALIO" digita o modelo, nao a marca — e o
   * lead ficava sem marca, que e o campo pelo qual o funil agrupa. So preenche
   * quando o modelo escolhido pertence a UMA marca so no cadastro desta
   * empresa: "RANGER" de duas marcas diferentes viraria um palpite, e palpite
   * em campo de cadastro e pior do que campo vazio.
   */
  function mudarModelo(valor) {
    const chave = chaveComparavel(valor)
    const marcas = [...new Set((veiculosConhecidos.modelos || [])
      .filter((m) => chaveComparavel(m.modelo) === chave)
      .map((m) => m.marca))]
    setForm((f) => ({
      ...f,
      veiculo_modelo: caixaDoPainel(valor),
      veiculo_marca: !f.veiculo_marca && marcas.length === 1 ? marcas[0] : f.veiculo_marca,
    }))
  }

  // Os parceiros de Equipe › Indicadores. Lista enxuta (id e nome) para o
  // vendedor também enxergar — o cadastro completo tem CPF e chave PIX.
  useEffect(() => {
    api.get('/leads/indicadores').then((r) => setIndicadores(r.data.data || [])).catch(() => {})
  }, [])

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 1800) }

  function openCreate() {
    setEditing({ id: null })
    // A recusa da ficha ANTERIOR não vale para esta: sem limpar, o modal abre
    // acusando um telefone que não está mais na tela.
    setError('')
    setValorTocado(false)
    setConsultaDaPlaca(null)
    setForm({
      nome: '', telefone: '', whatsapp: '', email: '',
      cep: '', endereco: '', cidade: '', estado: '',
      veiculo_placa: '', veiculo_modelo: '', veiculo_marca: '', veiculo_quantidade: 1,
      veiculo_tipo: '', veiculo_cor: '', veiculo_ano: '',
      plano: '', valor_estimado: 0, origem: 'site', estagio: 'novo',
      observacao: '', proxima_acao: '', vendedor_id: ehVendedor ? user.id : '', indicador_id: '',
    })
  }

  /**
   * Trocar de plano no formulario do lead.
   *
   * Grava o nome EXATO de `plans.nome`, e nao o que a pessoa digitou: e esse
   * texto que "Converter em Cliente" copia para `clients.modelo_contrato`, e
   * plano com outra grafia e plano que a cobranca nao encontra.
   */
  function escolherPlano(valor) {
    // `__fora__` e a opcao do texto antigo, que nao esta na tabela de precos.
    // Escolhe-la nao e uma troca: so mantem o que ja estava escrito.
    if (valor === FORA_DA_TABELA) return
    const plano = planos.find((p) => String(p.id) === String(valor))
    setForm((f) => ({
      ...f,
      plano: plano ? plano.nome : '',
      valor_estimado: valorTocado || !plano
        ? f.valor_estimado
        : valorDoPlano(plano, f.veiculo_quantidade),
    }))
  }

  /**
   * Quantidade de veiculos — e o Valor Estimado atras dela.
   *
   * O plano e preco POR VEICULO; o valor estimado do lead e o da frota toda
   * (na conversao ele vira `clients.valor_mensal`). Mudar de 1 para 10
   * veiculos deixando R$ 50 no valor estimado fazia o negocio de dez placas
   * entrar no funil valendo uma.
   */
  function mudarQuantidade(valor) {
    setForm((f) => {
      const plano = planos.find((p) => chaveComparavel(p.nome) === chaveComparavel(f.plano))
      return {
        ...f,
        veiculo_quantidade: valor,
        valor_estimado: valorTocado || !plano ? f.valor_estimado : valorDoPlano(plano, valor),
      }
    })
  }

  /**
   * A PLACA, como ela e gravada: so letra e numero, em maiusculas.
   *
   * O lead chega com a placa escrita do jeito que a pessoa mandou no WhatsApp
   * ("abc-1d23", "ABC 1D23"). A consulta ao fornecedor rejeita o que nao for
   * o formato limpo, e gravar duas grafias da mesma placa faz o cruzamento com
   * `vehicles.placa` (que e sempre limpa) nao encontrar o veiculo depois.
   */
  function mudarPlaca(valor) {
    const limpa = String(valor).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7)
    setForm((f) => ({ ...f, veiculo_placa: limpa }))
    // Resultado de OUTRA placa nao pode ficar na tela: o "Preenchido pela
    // consulta" do verde anterior passaria a falar de uma placa que ja nao
    // esta no campo.
    setConsultaDaPlaca(null)
  }

  /**
   * CONSULTAR A PLACA e preencher o veiculo do lead.
   *
   * Pedido do dono em 08/10/2026: a placa e o primeiro dado que o lead manda,
   * e marca/modelo/cor digitados a mao entram errados — e e com esse texto
   * que "Converter em Cliente" cria o cadastro do cliente.
   *
   * A consulta e PAGA (franquia mensal por empresa, `modules/precos`), entao
   * ela so acontece no clique: nenhum `onBlur`, nenhum automatico ao digitar
   * a setima letra. Corrigir um digito em campo que consulta sozinho gastaria
   * uma consulta por tentativa.
   *
   * Tipo e cor passam por tradutor, e nao vao crus: o documento diz
   * "AUTOMOVEL" e "Branca", e nenhum dos dois existe nas listas do seletor —
   * gravado cru, o campo fica preenchido na tela e some ao reabrir a ficha.
   */
  async function consultarPlaca() {
    const placa = String(form.veiculo_placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (placa.length < 7) {
      setConsultaDaPlaca({ ok: false, texto: 'Digite a placa completa (7 caracteres).' })
      return
    }
    setConsultandoPlaca(true)
    setConsultaDaPlaca(null)
    try {
      const { data } = await api.get('/plates/lookup', { params: { placa } })
      const campos = data.data?.fields || {}
      const tipo = tipoDaConsultaDePlaca(campos.tipo_veiculo)
      const cor = nomeDaCorConhecida(campos.cor)
      const preenchidos = []
      setForm((f) => {
        const novo = { ...f, veiculo_placa: placa }
        const por = (chave, valor, rotulo) => {
          const texto = String(valor ?? '').trim()
          if (!texto) return
          novo[chave] = caixaDoPainel(texto)
          preenchidos.push(rotulo)
        }
        por('veiculo_marca', campos.marca, 'marca')
        por('veiculo_modelo', campos.modelo, 'modelo')
        por('veiculo_ano', String(campos.ano_fabricacao || campos.ano || '').slice(0, 4), 'ano')
        if (tipo) { novo.veiculo_tipo = tipo; preenchidos.push('tipo') }
        if (cor) { novo.veiculo_cor = cor; preenchidos.push('cor') }
        return novo
      })
      // A CIDADE/UF do lead so entram se estiverem VAZIAS: o municipio do
      // documento e onde o veiculo esta emplacado, que nem sempre e onde a
      // pessoa mora — sobrescrever o que ela mesma informou seria trocar o
      // dado certo pelo provavel.
      setForm((f) => ({
        ...f,
        cidade: f.cidade || caixaDoPainel(campos.municipio || ''),
        estado: f.estado || String(campos.uf || '').toUpperCase().slice(0, 2),
      }))

      // "Nada veio" NAO pode parecer sucesso: a consulta responde 200 com os
      // campos em branco quando o fornecedor so tem a placa, e um visto verde
      // ali mandaria a pessoa salvar um veiculo vazio achando que preencheu.
      if (!preenchidos.length) {
        setConsultaDaPlaca({ ok: false, texto: 'A consulta respondeu, mas não trouxe nenhum dado do veículo. Preencha à mão.' })
      } else {
        const custo = data.data?.source === 'cache' ? ' (já consultada antes, sem custo)' : ''
        setConsultaDaPlaca({ ok: true, texto: `Preenchido pela consulta: ${preenchidos.join(', ')}${custo}.` })
      }
    } catch (err) {
      const codigo = err.response?.status
      let texto = mensagemDeErro(err, 'Não foi possível consultar a placa.')
      // Os tres motivos que a pessoa precisa distinguir para saber o que
      // fazer: tentar de novo, conferir a placa, ou falar com o administrador.
      if (codigo === 429) texto = 'Limite de consultas do fornecedor atingido. Tente mais tarde.'
      if (codigo === 403) texto = 'Seu perfil não pode consultar placa. Peça ao administrador.'
      setConsultaDaPlaca({ ok: false, texto })
    } finally {
      setConsultandoPlaca(false)
    }
  }

  function openEdit(lead) {
    setEditing(lead)
    setError('')
    setConsultaDaPlaca(null)
    // Lead que JA tem valor combinado nao recalcula ao abrir: esse numero pode
    // ser desconto fechado com o cliente, e sobrescreve-lo pelo preco de
    // tabela seria desfazer a negociacao em silencio.
    setValorTocado(Number(lead.valor_estimado || 0) > 0)
    setForm({
      nome: lead.nome || '',
      // MASCARADOS NA ABERTURA, e nao so quando se digita.
      //
      // O lead chega de formulario do site, de planilha e de bot: no banco ele
      // e `43994551120`. A ficha mostrava isso cru, e era o mesmo numero que o
      // "Converter em Cliente" copiava para o cadastro de cliente — entao o
      // telefone do cliente nascia sem mascara, diferente de todo telefone
      // digitado na tela. Mascarar so no `onChange` conserta a linha de quem
      // reescreve o campo, e deixa intacta a de quem so clica em Salvar.
      cpf_cnpj: formatCpfCnpj(lead.cpf_cnpj || ''),
      telefone: formatPhone(lead.telefone || ''),
      whatsapp: formatPhone(lead.whatsapp || ''),
      email: lead.email || '',
      cidade: lead.cidade || '',
      estado: lead.estado || '',
      endereco: lead.endereco || '',
      // MASCARADO NA ABERTURA, pelo mesmo motivo do telefone duas linhas
      // acima: o lead que veio de planilha ou do site tem `87050000` cru no
      // banco, e quem abre a ficha e salva sem tocar no campo devolveria o cru
      // — cada lead ficaria com um formato de CEP.
      cep: mascaraDeCep(lead.cep || ''),
      veiculo_placa: lead.veiculo_placa || '',
      veiculo_modelo: lead.veiculo_modelo || '',
      veiculo_marca: lead.veiculo_marca || '',
      veiculo_ano: lead.veiculo_ano || '',
      veiculo_quantidade: lead.veiculo_quantidade || 1,
      veiculo_tipo: lead.veiculo_tipo || '',
      veiculo_cor: lead.veiculo_cor || '',
      plano: lead.plano || '',
      valor_estimado: lead.valor_estimado || 0,
      origem: lead.origem || 'site',
      estagio: lead.estagio || 'novo',
      observacao: lead.observacao || '',
      // O recorte NAO se faz aqui. `proxima_acao` e um instante, e cortar o
      // ISO em 16 caracteres apaga o `Z` — que e justamente o que diz a
      // `paraCampoDeData` que aquele valor precisa ser convertido para o fuso
      // de quem le. Sem o `Z`, ela nao tinha como distinguir "17:30 em
      // Greenwich" de "17:30 no relogio da pessoa", e o agendamento abria tres
      // horas adiante. Ver o comentario de `datetime-local` em `formatting.js`.
      proxima_acao: paraCampoDeData(lead.proxima_acao || '', 'datetime-local'),
      vendedor_id: lead.vendedor_id || '',
      indicador_id: lead.indicador_id || '',
    })
  }

  /**
   * O texto que o erro do servidor realmente diz.
   *
   * O 422 de validacao traz `message: 'Dados invalidos.'` e o motivo de
   * verdade em `errors`, por campo. Lendo so `message`, a tela dizia "Dados
   * invalidos" e a pessoa ficava sem saber QUAL campo — desde 31/08/2026 o
   * CPF/CNPJ do lead e conferido aqui tambem (a conversao copia o documento
   * para o cliente), entao esse caso deixou de ser hipotetico.
   */
  function mensagemDeErro(err, padrao) {
    const data = err.response?.data
    const porCampo = data?.errors && typeof data.errors === 'object'
      ? Object.values(data.errors).flat().filter(Boolean)
      : []
    if (porCampo.length) return porCampo.join(' · ')
    return data?.message || err.message || padrao
  }

  /**
   * O corpo que vai para a API — com a Proxima Acao como INSTANTE declarado.
   *
   * O `<input type="datetime-local">` entrega "2026-10-09T14:30": hora de
   * parede, sem fuso. Mandar isso cru funcionava por coincidencia — o backend
   * resolvia com `new Date()`, e o container da API roda em
   * `TZ=America/Sao_Paulo`, o mesmo relogio de quem digita. No dia em que esse
   * fuso mudar (o cron do HOST, por exemplo, roda em Berlin — ver
   * [[tres-relogios-vps-app-banco]]), todo agendamento do painel passaria a
   * ser gravado em outra hora, em silencio e sem nada no codigo apontando para
   * a causa.
   *
   * O navegador converte com o relogio de quem esta agendando, que e a unica
   * fonte confiavel disso, e manda o instante explicito.
   */
  function corpoDoLead() {
    if (!form.proxima_acao) return form
    const d = new Date(form.proxima_acao)
    if (Number.isNaN(d.getTime())) return form
    return { ...form, proxima_acao: d.toISOString() }
  }

  async function handleSave() {
    /*
     * O celular incompleto para AQUI, antes da chamada.
     *
     * O backend recusa igual (`core/telefone.ts`), e é lá que a regra vale —
     * o site, o bot e a planilha entram por outras portas. Esta conferência
     * existe para a pessoa que está com o cliente na linha ver o que falta no
     * campo, e não como "Dados inválidos" depois do Salvar.
     */
    // `soCelular` só no WhatsApp: é esse campo que vira `wa.me` e mensagem da
    // régua, e fixo ali não devolve erro, devolve silêncio.
    for (const [campo, rotulo, soCelular] of [['telefone', 'Telefone', false], ['whatsapp', 'WhatsApp', true]]) {
      // Só confere o que está MUDANDO — ver `telefoneMudou`. Sem isto, o lead
      // com número fora da regra não podia mudar de estágio nem receber
      // próxima ação, e o erro apontava um campo que ninguém tocou.
      if (!telefoneMudou(form[campo], editing?.[campo])) continue
      const motivo = motivoDeTelefoneInvalido(form[campo], { soCelular })
      if (motivo) { setError(`${rotulo}: ${motivo}`); return }
    }
    setSaving(true)
    try {
      const corpo = corpoDoLead()
      if (editing?.id) await api.put(`/leads/${editing.id}`, corpo)
      else await api.post('/leads', corpo)
      setEditing(null)
      flash('Lead salvo')
      await load()
    } catch (err) {
      setError(mensagemDeErro(err, 'Erro ao salvar'))
    } finally { setSaving(false) }
  }

  async function handleTransition(lead, novoEstagio) {
    if (novoEstagio === 'perdido') {
      setShowLost(lead)
      setPerdaForm({ motivo_perda: '', motivo_detalhe: '' })
      return
    }
    try {
      await api.post(`/leads/${lead.id}/transition`, { estagio: novoEstagio })
      flash(`Movido para ${novoEstagio}`)
      await load()
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    }
  }

  async function handleConfirmLost() {
    if (!showLost) return
    if (!perdaForm.motivo_perda) { setError('Selecione o motivo'); return }
    try {
      await api.post(`/leads/${showLost.id}/transition`, {
        estagio: 'perdido',
        motivo_perda: perdaForm.motivo_perda,
        motivo_detalhe: perdaForm.motivo_detalhe || null,
      })
      setShowLost(null)
      flash('Lead marcado como perdido')
      await load()
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    }
  }

  async function handleConvert(lead) {
    if (!confirm(`Converter ${lead.nome} em cliente? Isso criará um cadastro completo.`)) return
    try {
      const res = await api.post(`/leads/${lead.id}/convert`)
      flash('Cliente criado!')
      await load()
      if (editing) setEditing(null)
      console.log('Cliente criado:', res.data.data)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao converter')
    }
  }

  async function handleDelete(lead) {
    if (!confirm(`Excluir lead ${lead.nome}?`)) return
    try {
      await api.delete(`/leads/${lead.id}`)
      flash('Lead removido')
      setEditing(null)
      await load()
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    }
  }

  // O estagio em que o lead ESTA — o resumo do modal e a fileira de mover
  // dependem dele, e `editing` pode ser o lead novo (sem estagio nenhum).
  const estagioAtual = ESTAGIOS.find((e) => e.key === editing?.estagio) || ESTAGIOS[0]

  const itemsByStage = ESTAGIOS.reduce((acc, e) => {
    acc[e.key] = items.filter((l) => l.estagio === e.key)
    return acc
  }, {})

  return (
    <div>
      <PageHeader
        title="Funil de Vendas"
        subtitle={<><T term="PIPELINE">Pipeline</T> de <T term="LEAD">leads</T> em 6 estágios</>}
        icon="🎯"
        color="indigo"
        right={(
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {/* IMPORTAR PLANILHA (07/10/2026): a empresa que chega tem a
                carteira de contatos numa planilha, e cadastrar na mao um por
                um e o motivo mais comum de o funil nascer vazio. A importacao
                existia so na area da plataforma, onde o super_admin escolhe a
                empresa — quem cadastra lead nunca chegava la. */}
            <button className="ios-btn ios-btn-secondary" onClick={() => setImportando(true)}>
              Importar planilha
            </button>
            <button className="ios-btn ios-btn-primary" onClick={openCreate}>+ Novo Lead</button>
          </div>
        )}
      />

      {/* Filtros FORA do cabecalho (22/09/2026): no celular, busca e origem
          dentro do `right` espremiam o titulo numa coluna de uma palavra por
          linha, e o select cobria o "+ Novo Lead" — o vendedor, cuja tela
          inicial e esta, nao conseguia abrir um lead. Mesmo arranjo da lista
          de OS. */}
      <div className="ios-filtros-compactos">
        <input className="ios-input" placeholder="Buscar por nome, documento ou telefone"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="ios-input" value={origem} onChange={(e) => setOrigem(e.target.value)}
          aria-label="Origem">
          <option value="">Todas origens</option>
          {ORIGENS.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
        </select>
      </div>

      {/* KPIs do funil (ultimos 3 meses).
        *
        * A ORDEM TERMINA EM GANHOS E PERDIDOS de proposito (07/10/2026): sao os
        * dois unicos indicadores que tem coluna de mesmo nome no quadro logo
        * abaixo, e nas pontas eles caem EM CIMA dela. Antes vinham em terceiro e
        * quarto lugar, sobre Proposta e Negociacao — duas caixas verdes
        * desalinhadas da coluna verde, lado a lado com numeros diferentes
        * (9 aqui, 12 ali), que e a receita para alguem ler um pelo outro.
        * O Win Rate fica imediatamente a esquerda do par porque e calculado
        * exatamente com esses dois numeros.
        *
        * `minmax(176px, ...)` e o mesmo piso de coluna do quadro
        * (LARGURA_MINIMA_DA_COLUNA) e o gap e o mesmo 12: assim as duas faixas
        * passam de seis colunas para menos na MESMA largura de janela. Com o
        * minimo em 160 havia uma faixa de larguras em que os KPIs ja eram seis e
        * o quadro ainda nao, e o alinhamento prometido aqui desmanchava. */}
      {funnel && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(176px, 1fr))', gap: 12, marginBottom: 16 }}>
          <KpiBox
            label="Total (3m)" value={fmtNum(funnel.total_leads)} color="#007AFF" ancora="esquerda"
            dica="Leads cadastrados nos últimos 3 meses, em qualquer estágio — inclusive os que já foram ganhos ou perdidos. É a base de cálculo dos outros indicadores."
          />
          <KpiBox
            label="Em andamento" value={fmtNum(funnel.em_andamento)} color="#FF9500"
            dica="Dos últimos 3 meses, quantos ainda não foram fechados: tudo que está em Novos, Qualificados, Proposta ou Negociação. É o trabalho pendente."
          />
          <KpiBox
            label="Conversão Total" value={`${funnel.conversao_total_pct}%`} color="#5856D6"
            dica="De tudo que entrou nos últimos 3 meses, quanto virou venda (ganhos ÷ total). Conta também quem ainda está em aberto, por isso fica abaixo do Win Rate."
          />
          {/* O rotulo perdeu o <T term="WIN_RATE">: com o cartao inteiro
              explicando-se, a palavra sublinhada abria uma SEGUNDA bolha por
              cima da primeira, com outro texto, sempre que o mouse passava
              exatamente sobre ela. */}
          <KpiBox
            label="Win Rate" value={`${funnel.win_rate_pct}%`} color={funnel.win_rate_pct >= 30 ? '#34C759' : '#FF9500'}
            dica="Dos leads já fechados nos últimos 3 meses, quantos foram venda (ganhos ÷ ganhos + perdidos). Quem ainda está em andamento não entra na conta."
          />
          <KpiBox
            label="Ganhos" value={fmtNum(funnel.ganhos)} color="#34C759"
            dica="Leads dos últimos 3 meses que fecharam venda. A coluna Ganhos do quadro abaixo conta o histórico INTEIRO da empresa, e por isso costuma mostrar um número maior."
          />
          <KpiBox
            label="Perdidos" value={fmtNum(funnel.perdidos)} color="#FF3B30" ancora="direita"
            dica="Leads dos últimos 3 meses encerrados sem venda, com motivo registrado. A coluna Perdidos do quadro abaixo conta o histórico INTEIRO da empresa."
          />
        </div>
      )}

      {error && (
        <div style={{ ...card, borderColor: '#FF3B30', background: 'rgba(255,59,48,0.06)', marginBottom: 16, padding: 12 }}>
          <div style={{ color: '#FF3B30', fontWeight: 600 }}>{error}</div>
        </div>
      )}

      {loading ? (
        <div style={{ ...card, textAlign: 'center', padding: 40 }}>
          <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Carregando pipeline...</div>
        </div>
      ) : items.length === 0 ? (
        /* O funil vazio eram CINCO colunas com a palavra "Vazio" no meio, e
           mais nada: ninguem que abre a tela pela primeira vez descobre dali
           o que e um lead, nem por onde ele entra. Numa empresa nova (e toda
           empresa comeca assim) esta e a primeira coisa que a tela mostra. */
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🎯</div>
          <div className="ios-empty-title">Funil vazio</div>
          <div className="ios-empty-text">
            Lead é o cliente que ainda <strong>não é cliente</strong> — quem pediu orçamento,
            {' '}quem foi indicado, quem ligou. Ele atravessa as cinco colunas até fechar
            {' '}negócio, e é do lead ganho que nascem o contrato e a ordem de instalação.
            {' '}Comece em <strong>+ Novo Lead</strong>, ou espere a primeira indicação cair aqui.
          </div>
        </div>
      ) : (
        // As colunas da direita so eram alcancaveis pela barra de rolagem no PE do
        // quadro, e o quadro e mais alto que a tela: era preciso rolar a pagina
        // inteira ate o fim para achar a barra e so entao voltar. As setas do
        // TableScroller ficam no TOPO, onde o quadro comeca.
        <TableScroller titulo="Use as setas para ver os demais estagios" rolaSempre>
          {/* `gap: 12` e as colunas em `1 1 0` repetem a MESMA divisao do grid de
              KPIs logo acima (seis caixas, `1fr` cada). Enquanto as colunas
              tinham largura propria (260-280px fixos), a borda de cada estagio
              caia no meio da caixa de cima e o quadro ainda transbordava a
              tela — duas reguas diferentes para as mesmas seis colunas. */}
          <div style={{ display: 'flex', gap: 12, paddingBottom: 12 }}>
            {ESTAGIOS.map((e) => {
              const stage = meta.stageCounts?.[e.key] || { qtd: 0, total: 0 }
              return (
                // `1 1 0` (e nao `0 0 auto`): as seis colunas dividem a largura em
                // partes iguais, como os KPIs. O `minWidth` so entra em tela
                // estreita — ai o quadro transborda e as setas do TableScroller
                // aparecem; no desktop ele cabe inteiro e elas nem surgem.
                <div key={e.key} className="coluna-do-funil" style={{ flex: '1 1 0', minWidth: LARGURA_MINIMA_DA_COLUNA, scrollSnapAlign: 'start' }}>
                  <div style={{
                    ...card, padding: '10px 14px', marginBottom: 8,
                    borderLeft: `4px solid ${e.color}`,
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: e.color }}>{e.label}</div>
                      <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>{fmtBRL(stage.total)}</div>
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: e.color }}>{fmtNum(stage.qtd)}</div>
                  </div>
                  {/* A coluna ROLA POR DENTRO, e nao estica a pagina.
                    *
                    * Medido na empresa 66 em 05/10/2026: a coluna "Novos" tinha
                    * 29 cartoes e sozinha levou o quadro a 5.904px — seis telas
                    * de altura. Quem olha o funil quer COMPARAR os estagios, e
                    * a comparacao morre quando cinco colunas acabam na primeira
                    * tela e a sexta continua por mais cinco: a pessoa rola um
                    * quadro inteiro de espaco vazio para chegar ao fim de uma
                    * coluna so.
                    *
                    * O numero de cada estagio ja esta no cabecalho da coluna
                    * acima, entao a rolagem nao esconde quantidade — so o
                    * detalhe, que e o que se abre quando interessa. */}
                  <div style={{ minHeight: 200, maxHeight: '62vh', overflowY: 'auto' }}>
                    {(itemsByStage[e.key] || []).map((lead) => (
                      <LeadCard key={lead.id} lead={lead} onClick={() => setVendo(lead)} />
                    ))}
                    {(itemsByStage[e.key] || []).length === 0 && (
                      <div style={{
                        padding: '22px 12px', textAlign: 'center', fontSize: 12,
                        color: 'var(--color-text-tertiary)',
                        border: '1px dashed var(--color-border)', borderRadius: 12,
                      }}>
                        <div style={{ fontSize: 20, marginBottom: 4, lineHeight: 1, opacity: 0.6 }} aria-hidden="true">📂</div>
                        Nenhum lead aqui
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </TableScroller>
      )}

      {/* Origens performance */}
      {funnel && funnel.por_origem && funnel.por_origem.length > 0 && (
        <div style={{ ...card, marginTop: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', marginBottom: 12 }}>
            🎯 Conversão por Origem (últimos 3 meses)
          </div>
          {/* GRADE, e nao linha: as caixas dividem a largura e chegam ate a
              borda direita do painel (pedido do dono em 02/10 - "estica os
              botoes pra ficarem distribuido na pagina sem ter esse espaco em
              branco"). Em linha, cada caixa tinha a largura do proprio texto e
              sobrava meia tela de branco a direita do ultimo canal.

              Quantas colunas: EXATAMENTE o numero de origens (`--origens`), para
              que todas caibam numa linha so — ver `.funil-origens` no
              cupertino.css, que tambem cuida da quebra no celular. O texto de
              dentro fica em duas linhas (canal em cima, volume e taxa embaixo)
              porque numa so ele quebrava onde calhava e deixava cada cartao com
              uma altura diferente. */}
          <div className="funil-origens" style={{ '--origens': funnel.por_origem.length }}>
            {funnel.por_origem.map((o) => {
              // Cada canal com a cor e o icone dele (mesmo dos chips do card),
              // com borda e fundo tenue na propria cor — no lugar da pilula
              // cinza generica que nao distinguia origem nenhuma.
              const og = ORIGEM_INFO[o.origem] || ORIGEM_INFO.outros
              const nome = o.origem.replace(/_/g, ' ')
              return (
                <div key={o.origem} style={{
                  padding: '8px 10px', borderRadius: 10, background: `${og.cor}12`,
                  borderLeft: `3px solid ${og.cor}`,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: 2, textAlign: 'center', minWidth: 0,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, maxWidth: '100%', minWidth: 0 }}>
                    <span aria-hidden="true">{og.icone}</span>
                    {/* `title`: com muitos canais a coluna fica estreita e o nome
                        e cortado — o nome inteiro continua alcancavel no hover. */}
                    <span title={nome} style={{
                      fontWeight: 600, textTransform: 'capitalize', color: og.cor, fontSize: 14,
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0,
                    }}>{nome}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, whiteSpace: 'nowrap' }}>
                    <span style={{ color: 'var(--color-text-secondary)' }}>{fmtNum(o.qtd)} leads</span>
                    <span style={{ color: 'var(--color-text-tertiary)' }}>·</span>
                    <span style={{
                      fontWeight: 700,
                      color: o.taxa_conv_pct >= 30 ? '#34C759' : o.taxa_conv_pct >= 15 ? '#FF9500' : '#FF3B30',
                    }}>{o.taxa_conv_pct}%</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ───── FICHA DO LEAD (leitura) ─────
          O clique no cartao abre ESTA, e nao o formulario: a pergunta de quem
          clica e quase sempre de leitura, e ela era respondida dentro de uma
          tela onde qualquer tecla altera o cadastro. O "Editar" da faixa do
          topo abre o formulario de sempre. */}
      {vendo && (
        <FichaDoLead
          lead={vendo}
          estagios={ESTAGIOS}
          vendedorNome={vendedores.find((v) => String(v.id) === String(vendo.vendedor_id))?.nome}
          indicadorNome={indicadores.find((i) => String(i.id) === String(vendo.indicador_id))?.nome}
          aoFechar={() => setVendo(null)}
          aoEditar={() => { const l = vendo; setVendo(null); openEdit(l) }}
          aoMover={(estagio) => { const l = vendo; setVendo(null); handleTransition(l, estagio) }}
          aoConverter={() => { const l = vendo; setVendo(null); handleConvert(l) }}
        />
      )}

      {/* MODAL EDIT/CREATE */}
      {editing && (
        <div className="ios-modal-overlay" onClick={() => setEditing(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 600 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setEditing(null)}>Cancelar</button>
              {/* O NOME, e nao "Lead #25". Quem abre o quadro trabalha dez
                  leads seguidos: o numero nao diz de quem e a ficha aberta, e
                  o nome e a primeira coisa que se confere antes de mexer. O
                  numero continua, no resumo logo abaixo. */}
              <h2 title={editing.id ? form.nome : undefined} style={{
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
              }}>{editing.id ? (form.nome || `Lead #${editing.id}`) : 'Novo Lead'}</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={handleSave} disabled={saving}>
                {saving ? '...' : 'Salvar'}
              </button>
            </div>
            <div className="ios-modal-body">
              {/* O ERRO DO SALVAR, DENTRO DO MODAL.
                  `error` também é desenhado na página, atrás do overlay: com a
                  ficha aberta, "Dados inválidos" e qualquer recusa do servidor
                  caíam fora do campo de visão, e o Salvar parecia um botão
                  morto. O mesmo motivo do resultado da consulta de placa, mais
                  abaixo. */}
              {error && (
                <div style={{
                  margin: '0 0 12px', padding: '10px 14px', borderRadius: 10,
                  background: 'rgba(255,59,48,0.10)', color: 'var(--color-red)',
                  fontSize: 13, fontWeight: 600, lineHeight: 1.35,
                }}>{error}</div>
              )}
              {/* ─── O RESUMO, e depois o que fazer com o lead ──────────────
                  Eram cinco botoes soltos no topo, sem rotulo e sem o estagio
                  ATUAL em lugar nenhum: a fileira mostrava so para onde dava
                  para ir, e quem abria a ficha nao sabia de onde estava
                  saindo. O "Converter em Cliente" vinha junto, do mesmo
                  tamanho, sem dizer o que cria.

                  Agora o resumo responde "quem e, em que ponto, quanto vale e
                  desde quando" numa linha, e as acoes vem rotuladas. */}
              {editing.id && (
                <>
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                    padding: '9px 12px', marginBottom: 12, borderRadius: 10,
                    background: `${estagioAtual.color}12`,
                    borderLeft: `3px solid ${estagioAtual.color}`,
                  }}>
                    <span style={{
                      padding: '2px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700,
                      background: estagioAtual.color, color: '#fff', whiteSpace: 'nowrap',
                    }}>{estagioAtual.label}</span>
                    {Number(form.valor_estimado) > 0 && (
                      <span style={{ fontSize: 13, fontWeight: 700, color: '#34C759' }}>
                        {fmtBRL(form.valor_estimado)}
                      </span>
                    )}
                    {form.veiculo_modelo && (
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0,
                        fontSize: 12, color: 'var(--color-text-secondary)',
                      }}>
                        <IconeDoVeiculo veiculo={form} tamanho={15} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {[form.veiculo_marca, form.veiculo_modelo].filter(Boolean).join(' ')}
                          {Number(form.veiculo_quantidade) > 1 ? ` x${form.veiculo_quantidade}` : ''}
                        </span>
                      </span>
                    )}
                    <span style={{
                      marginLeft: 'auto', fontSize: 11, color: 'var(--color-text-tertiary)', whiteSpace: 'nowrap',
                    }}>#{editing.id} · {daysAgo(editing.created_at)}</span>
                  </div>

                  {/* ➡️ e não a seta "→": a vistoria de UI exige ÍCONE no
                      cabeçalho de seção, e sinal de pontuação não conta — é a
                      mesma regra que tirou as letras-como-ícone do painel. */}
                  <SecaoDoModal icone={<IconeSeta tamanho={16} />} titulo="Mover para" />
                  <div style={{
                    background: 'var(--color-surface-secondary)', borderRadius: 10,
                    padding: '10px 12px', marginBottom: 14,
                  }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {ESTAGIOS.filter((e) => e.key !== editing.estagio).map((e) => (
                        <button className="ios-btn ios-btn-sm" key={e.key} type="button"
                          onClick={() => handleTransition(editing, e.key)}
                          style={{ borderRadius: 999, fontWeight: 600, cursor: 'pointer',
                            border: `1px solid ${e.color}`, background: `${e.color}12`, color: e.color }}>{e.label}</button>
                      ))}
                    </div>
                    {editing.estagio !== 'ganho' && (
                      <div style={{
                        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                        marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--color-separator)',
                      }}>
                        <button className="ios-btn ios-btn-secondary ios-btn-sm" type="button" onClick={() => handleConvert(editing)}>
                          Converter em Cliente
                        </button>
                        {/* O botao sozinho nao dizia o que faz, e o que ele faz
                            nao tem volta: cria cadastro de cliente. */}
                        <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', flex: 1, minWidth: 180 }}>
                          Cria o cliente com estes dados e marca o lead como ganho.
                        </span>
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Desenho, e não emoji, nos cabeçalhos: emoji não aceita cor —
                  no cinza do cabeçalho o 👤 saía amarelo e o 🎯 vermelho, cada
                  um puxando o olho para um lado enquanto o texto ao lado é
                  cinza. A seção "Veículo e plano" já era assim; as outras
                  quatro tinham ficado para trás. */}
              <SecaoDoModal icone={<IconePessoa tamanho={16} />} titulo="Contato" />
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row"><label>Nome *</label><input value={form.nome || ''} placeholder="—" onChange={(e) => mudar('nome', e.target.value)} /></div>
                {/* O formato no `placeholder`, e não o rótulo repetido: o campo
                    vazio ficava sem nada à direita, sem sinal de que ali se
                    digita, e sem dizer o que se espera dele. */}
                <div className="ios-form-row"><label>CPF/CNPJ</label><input value={form.cpf_cnpj || ''} placeholder="000.000.000-00" onChange={(e) => setForm({ ...form, cpf_cnpj: formatCpfCnpj(e.target.value) })} /></div>
                {/* Mexeu no telefone, o aviso do Salvar ANTERIOR sai.
                    Sem isto, quem corrigia o numero continuava lendo "falta o
                    9" em vermelho sobre um numero que ja estava certo — e a
                    tela passava a acusar um defeito que ela mesma ja tinha
                    deixado de ter. Medido no roteiro `conferir-nono-digito`,
                    que reprovou exatamente nesse passo. */}
                <LinhaDeTelefone
                  rotulo="Telefone"
                  valor={form.telefone}
                  onChange={(v) => { setForm({ ...form, telefone: v }); setError('') }}
                  acao={{ href: `tel:${soDigitos(form.telefone)}`, titulo: 'Ligar', icone: <IconeTelefone tamanho={14} />, cor: 'var(--color-blue)' }}
                />
                <LinhaDeTelefone
                  rotulo="WhatsApp"
                  soCelular
                  valor={form.whatsapp}
                  onChange={(v) => { setForm({ ...form, whatsapp: v }); setError('') }}
                  acao={{ href: linkDoWhatsapp(form.whatsapp), titulo: 'Abrir conversa no WhatsApp', icone: <IconeCelular tamanho={14} />, cor: '#25D366' }}
                />
                <div className="ios-form-row"><label>Email</label><input type="email" value={form.email || ''} placeholder="nome@exemplo.com" onChange={(e) => mudar('email', e.target.value)} /></div>
                {/* O CEP vem ANTES de endereco, cidade e UF porque e ele que
                    preenche os tres: campo que se digita depois do que ele
                    preenche vira retrabalho. A busca dispara no oitavo digito,
                    sozinha — sem botao "Buscar", que seria um clique a mais
                    para a unica coisa que esse campo faz. */}
                <div className="ios-form-row">
                  <label>CEP</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
                    <input
                      value={form.cep || ''}
                      placeholder="00000-000"
                      inputMode="numeric"
                      style={{ flex: 1 }}
                      onChange={(e) => {
                        const valor = e.target.value
                        setForm((f) => ({ ...f, cep: mascaraDeCep(valor) }))
                        if (digitosDoCep(valor).length === 8) puxarEnderecoDoCep(valor)
                      }}
                    />
                    {/* O estado da busca fica NO CAMPO. Sem ele, os oito
                        digitos e o endereco aparecendo meio segundo depois sao
                        dois eventos sem ligacao visivel — e quem nao viu
                        ligacao digita por cima. */}
                    {buscandoCep && <div className="ios-spinner" style={{ width: 18, height: 18 }} aria-label="Buscando o endereço" />}
                  </div>
                </div>
                <div className="ios-form-row"><label>Endereço</label><input value={form.endereco || ''} placeholder="RUA, AVENIDA..." onChange={(e) => mudar('endereco', e.target.value)} /></div>
                <div className="ios-form-row"><label>Cidade</label><input value={form.cidade || ''} placeholder="—" onChange={(e) => mudar('cidade', e.target.value)} /></div>
                <div className="ios-form-row"><label>UF</label><input maxLength={2} value={form.estado || ''} placeholder="—" onChange={(e) => mudar('estado', e.target.value)} /></div>
              </div>

              {/* O icone da secao e o DESENHO do que esta selecionado: trocar o
                  tipo ou a cor aqui embaixo muda o icone aqui em cima, e e
                  assim que se ve que o cadastro ficou certo sem sair da tela.
                  Pedido do dono em 07/10/2026, apontando este icone. */}
              <SecaoDoModal icone={<IconeDoVeiculo veiculo={form} tamanho={16} />} titulo="Veículo e plano" espaco />
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                {/* PLACA + CONSULTAR, no topo da secao e nao no fim: e o
                    primeiro dado que o lead manda, e o botao preenche tudo o
                    que vem abaixo dele. Mesmo desenho da ficha de Veiculos,
                    de proposito — quem ja usou a consulta la reconhece. */}
                <div className="ios-form-row">
                  <label>Placa</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1, minWidth: 0 }}>
                    <input
                      value={form.veiculo_placa || ''}
                      placeholder="ABC1D23"
                      maxLength={7}
                      onChange={(e) => mudarPlaca(e.target.value)}
                      style={{ flex: 1, minWidth: 0, textTransform: 'uppercase', fontWeight: 600 }}
                    />
                    <button
                      type="button"
                      className="ios-btn ios-btn-primary ios-btn-sm"
                      onClick={consultarPlaca}
                      disabled={consultandoPlaca || (form.veiculo_placa || '').length < 7}
                      title="Busca marca, modelo, ano, tipo e cor pela placa"
                      style={{ whiteSpace: 'nowrap', flex: '0 0 auto' }}
                    >
                      {consultandoPlaca ? 'Consultando…' : 'Consultar'}
                    </button>
                  </div>
                </div>
                {/* O resultado fica COLADO no botao, dentro do modal. O banner
                    de erro da pagina e desenhado atras dele, e quem clicou nao
                    veria resposta nenhuma. */}
                {consultaDaPlaca && (
                  <div style={{
                    padding: '8px 14px', fontSize: 12.5, lineHeight: 1.35,
                    color: consultaDaPlaca.ok ? 'var(--color-green)' : 'var(--color-red)',
                    background: consultaDaPlaca.ok ? 'rgba(52,199,89,0.10)' : 'rgba(255,59,48,0.10)',
                  }}>
                    {consultaDaPlaca.texto}
                  </div>
                )}
                {/* SUGESTAO, e nao lista fechada. Nao existe catalogo de
                    modelos no RASTOR, e nenhuma lista cobriria o que entra na
                    frota todo ano — um `select` aqui recusaria o veiculo que o
                    cliente tem. O `list` oferece o que a empresa ja cadastrou
                    (por uso) e deixa digitar o resto; e assim que a segunda
                    pessoa escreve igual a primeira. */}
                <div className="ios-form-row">
                  <label>Marca</label>
                  <input list="marcas-de-veiculo" value={form.veiculo_marca || ''} placeholder="—"
                    onChange={(e) => mudar('veiculo_marca', e.target.value)} />
                  <datalist id="marcas-de-veiculo">
                    {marcasSugeridas.map((m) => <option key={m} value={m} />)}
                  </datalist>
                </div>
                <div className="ios-form-row">
                  <label>Modelo</label>
                  <input list="modelos-de-veiculo" value={form.veiculo_modelo || ''} placeholder="—"
                    onChange={(e) => mudarModelo(e.target.value)} />
                  <datalist id="modelos-de-veiculo">
                    {modelosSugeridos.map((m) => <option key={m} value={m} />)}
                  </datalist>
                </div>
                {/* O ANO ganhou campo junto com a consulta: a coluna
                    `veiculo_ano` sempre existiu e nenhuma tela a mostrava, e
                    preencher um campo invisivel com dado que a empresa PAGOU
                    para obter e a forma mais silenciosa de perde-lo. */}
                <div className="ios-form-row"><label>Ano</label><input maxLength={4} inputMode="numeric" value={form.veiculo_ano || ''} placeholder="—" onChange={(e) => mudar('veiculo_ano', e.target.value.replace(/\D/g, ''))} /></div>
                {/* Tipo e cor sao o que o icone desenha — no cartao do funil, no
                    resumo acima e no cabecalho desta secao. Sem eles o quadro
                    inteiro saia com carro cinza, moto e caminhao inclusive. */}
                <div className="ios-form-row">
                  <label>Tipo</label>
                  <select value={form.veiculo_tipo || ''} onChange={(e) => setForm({ ...form, veiculo_tipo: e.target.value })}>
                    <option value="">Não informado</option>
                    {TIPOS_CONHECIDOS.map((t) => <option key={t} value={t}>{ROTULO_DO_TIPO[t]}</option>)}
                  </select>
                </div>
                <div className="ios-form-row">
                  <label>Cor</label>
                  <span style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 8, minWidth: 0 }}>
                    {/* A pastilha da cor escolhida, do mesmo jeito da tela de
                        Veiculos: o nome sozinho obriga a imaginar o tom. */}
                    <i style={{
                      width: 15, height: 15, borderRadius: '50%', flexShrink: 0,
                      background: corDoVeiculo(form) || 'transparent',
                      border: corDoVeiculo(form) ? '1px solid rgba(128,128,128,0.45)' : '1px dashed rgba(128,128,128,0.45)',
                    }} />
                    <select style={{ flex: '0 1 auto' }} value={form.veiculo_cor || ''} onChange={(e) => setForm({ ...form, veiculo_cor: e.target.value })}>
                      <option value="">Não informada</option>
                      {CORES_CONHECIDAS.map((c) => (
                        <option key={c} value={c.toUpperCase()}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>
                      ))}
                    </select>
                  </span>
                </div>
                <div className="ios-form-row"><label>Quantidade</label><input type="number" min={1} value={form.veiculo_quantidade || 1} onChange={(e) => mudarQuantidade(e.target.value)} /></div>
                {/* A TABELA DE PRECOS, e nao um campo em branco. Com texto
                    livre, o plano do lead era um palpite de grafia que nao
                    casava com `plans.nome` — e e esse nome que vai para o
                    cadastro do cliente na conversao. */}
                <div className="ios-form-row">
                  <label>Plano</label>
                  <select
                    value={planoEscolhido ? String(planoEscolhido.id) : (form.plano ? FORA_DA_TABELA : '')}
                    onChange={(e) => escolherPlano(e.target.value)}
                  >
                    <option value="">{planos.length === 0 ? 'Nenhum plano ativo cadastrado' : 'Sem plano'}</option>
                    {planos.map((p) => (
                      <option key={p.id} value={p.id}>{p.nome} — {fmtBRL(p.valor)}</option>
                    ))}
                    {/* O que esta gravado e nao e plano ativo FICA A VISTA, em
                        vez de o seletor abrir vazio: lead antigo tem texto
                        livre aqui, e abrir vazio faria o Salvar apagar o plano
                        escrito sem ninguem notar. */}
                    {!!form.plano && !planoEscolhido && (
                      <option value={FORA_DA_TABELA}>{form.plano} (fora da tabela)</option>
                    )}
                  </select>
                </div>
                {/* Digitar aqui TRAVA o calculo automatico: preco negociado nao
                    se perde por trocar de plano ou de quantidade depois. */}
                <div className="ios-form-row"><label>Valor Estimado (R$)</label><input type="number" step="0.01" value={form.valor_estimado || 0} onChange={(e) => { setValorTocado(true); setForm({ ...form, valor_estimado: e.target.value }) }} /></div>
              </div>

              <SecaoDoModal icone={<IconeEtiqueta tamanho={16} />} titulo="Origem e responsável" espaco />
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row">
                  <label>Origem</label>
                  <select value={form.origem || 'site'} onChange={(e) => setForm({ ...form, origem: e.target.value })}>
                    {ORIGENS.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
                  </select>
                </div>
                {/* Esta lista sai de `users` (perfil vendedor/admin/supervisor), e
                    NAO de Equipe > Vendedores, que e outra tabela. As duas se
                    chamavam "Vendedor" e ninguem podia saber qual era qual —
                    quem esta so no cadastro comercial nao aparece aqui. */}
                <div className="ios-form-row" style={{ flexWrap: 'wrap' }}>
                  <label>Responsável</label>
                  <select value={form.vendedor_id || ''} onChange={(e) => setForm({ ...form, vendedor_id: e.target.value })}>
                    <option value="">-</option>
                    {vendedores.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
                  </select>
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4, textAlign: 'right', flexBasis: '100%' }}>
                    Usuários do painel. O cadastro comercial fica em Equipe › Vendedores.
                  </div>
                </div>
                {/* O parceiro que trouxe o lead. É ele que entra no Fechamento
                    de Indicadores quando o lead vira GANHO, com a recompensa
                    combinada no cadastro dele congelada naquele dia. */}
                <div className="ios-form-row" style={{ flexWrap: 'wrap' }}>
                  <label>Indicado por</label>
                  <select
                    value={form.indicador_id || ''}
                    onChange={(e) => setForm({ ...form, indicador_id: e.target.value, ...(e.target.value ? { origem: 'indicacao' } : {}) })}
                  >
                    <option value="">Ninguém</option>
                    {indicadores.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
                  </select>
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4, textAlign: 'right', flexBasis: '100%' }}>
                    Parceiros de Equipe › Indicadores. Quando o lead vira ganho, a recompensa dele entra no fechamento.
                  </div>
                </div>
              </div>

              <SecaoDoModal icone={<IconeNota tamanho={16} />} titulo="Acompanhamento" espaco />
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row"><label>Próxima Ação</label><input type="datetime-local" value={paraCampoDeData(form.proxima_acao || '', 'datetime-local')} onChange={(e) => setForm({ ...form, proxima_acao: e.target.value })} /></div>
                <div className="ios-form-row"><label>Observação</label><textarea rows={3} value={form.observacao || ''} onChange={(e) => mudar('observacao', e.target.value)} /></div>
              </div>

              {editing.id && (
                <button className="ios-btn" type="button" onClick={() => handleDelete(editing)}
                  style={{ marginTop: 16, width: '100%', background: 'rgba(255,59,48,0.1)', color: '#FF3B30', border: '1px solid rgba(255,59,48,0.3)', borderRadius: 10, fontWeight: 600, cursor: 'pointer' }}>
                  Excluir Lead
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL PERDA */}
      {showLost && (
        <div className="ios-modal-overlay" onClick={() => setShowLost(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowLost(null)}>Cancelar</button>
              <h2>Marcar como Perdido</h2>
              <span />
            </div>
            <div className="ios-modal-body">
              <div style={{ marginBottom: 12, fontSize: 13, color: 'var(--color-text-secondary)' }}>
                {showLost.nome}
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, display: 'block' }}>Motivo *</label>
                {MOTIVOS_PERDA.map((m) => (
                  <label key={m.value} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 14 }}>
                    <input type="radio" name="motivo" value={m.value} checked={perdaForm.motivo_perda === m.value} onChange={() => setPerdaForm({ ...perdaForm, motivo_perda: m.value })} />
                    {m.label}
                  </label>
                ))}
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 13, fontWeight: 600, marginBottom: 4, display: 'block' }}>Detalhe (opcional)</label>
                <textarea value={perdaForm.motivo_detalhe} onChange={(e) => setPerdaForm({ ...perdaForm, motivo_detalhe: e.target.value })} rows={3}
                  style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px solid var(--color-separator)', fontSize: 14 }} />
              </div>
              {/* `ios-btn-lg` e o que ocupa a linha inteira (o tamanho e um
                  so desde 02/10/2026); `destructive` e a cor do que nao tem
                  volta. Antes isto era vermelho cheio escrito a mao. */}
              <button className="ios-btn ios-btn-destructive ios-btn-lg" onClick={handleConfirmLost} disabled={!perdaForm.motivo_perda}>
                Confirmar Perda
              </button>
            </div>
          </div>
        </div>
      )}

      {importando && (
        <ImportarLeads
          aoFechar={() => { setImportando(false); void load() }}
          aoImportar={() => { void load() }}
        />
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.85)', color: '#fff', padding: '10px 18px', borderRadius: 999, fontSize: 13, fontWeight: 500, zIndex: 9999 }}>
          {toast}
        </div>
      )}
    </div>
  )
}
