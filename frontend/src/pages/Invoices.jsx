/**
 * FATURAS.
 *
 * Três rotas deste módulo existiam sem nenhuma tela que as chamasse, achadas
 * em 25/08/2026 pela guarda de contrato de rotas:
 *
 *   POST /invoices/:id/pay        dar baixa
 *   GET  /invoices/:id/calculate  multa, juros e desconto de pontualidade
 *   GET  /invoices/overdue        as vencidas, com dias de atraso
 *
 * A do meio é a que mais pesa: o cálculo lê `multa_atraso`, `juros_atraso`,
 * `tolerancia_atraso_dias` e `desconto_pontualidade` do cadastro da empresa —
 * parâmetros que o operador configura em Configurações. Sem tela, ele
 * configurava e **nunca via o efeito**, que é exatamente o defeito dos "26
 * parâmetros órfãos" de 24/08.
 */

import { useState, useEffect } from 'react'
import CrudPage from '../components/CrudPage'
import api from '../services/api'
import { STATUS_FILTERS_INVOICES } from '../utils/statusFilters'
import { dataBr, formatCpfCnpj, copyToClipboard } from '../utils/formatting'
import { getStatusBadge } from '../utils/ui'

/** Dinheiro em pt-BR, como no resto do painel. */
const dinheiro = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const columns = [
  { key: 'client_nome', label: 'Cliente' },
  // A DESCRICAO FICA SOB O VALOR, e nao em coluna propria.
  //
  // Ela e o que EXPLICA o numero: a primeira fatura de uma placa sai
  // proporcional aos dias desde a ativacao (clausula 12.2 do contrato), e a
  // descricao carrega a conta — "Mensalidade 09/2026 (proporcional, 23 de 30
  // dias)". Em 08/09/2026 esse texto era calculado, gravado, e nao aparecia em
  // lugar nenhum da tela: quem visse R$ 7,67 num plano de R$ 10,00 nao tinha
  // como responder ao cliente por que.
  //
  // Sob o valor, e nao ao lado, porque e ali que a pergunta e feita.
  { key: 'valor', label: 'Valor', money: true, sub: 'descricao' },
  // Vencimento como CHIP azul: numa fatura a data e o que se procura
  // primeiro, e em texto corrido ela se perdia ao lado do valor. Azul e
  // data em todo o financeiro (Cobrancas, Regua) — e o mesmo vocabulario.
  { key: 'vencimento', label: 'Vencimento', date: true, chip: 'blue', chipIcone: '📅' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  /**
   * O CLIENTE SE ESCOLHE PELO NOME, E NÃO PELO ID.
   *
   * Era `type: 'number'` com o rótulo "ID Cliente", e o painel **não mostra o
   * id do cliente em lugar nenhum** — nem na lista de Clientes, nem no
   * detalhe, nem na exportação. Quem quisesse emitir uma fatura tinha de
   * adivinhar o número.
   *
   * Achado em 10/09/2026, no percurso manual: o dono digitou `21` numa empresa
   * com ZERO clientes. A chave estrangeira barrou — corretamente, é para isso
   * que ela existe desde a v6.8.15 — e a resposta foi 500 com "Estamos
   * passando por uma instabilidade". Um erro de preenchimento mandando acionar
   * o suporte técnico. (A tradução do P2003 entrou junto, em `error.ts`.)
   *
   * O detalhe é o CPF/CNPJ porque nome de cliente repete: dois "JOÃO DA SILVA"
   * na lista são indistinguíveis, e escolher o errado cobra a pessoa errada.
   */
  {
    key: 'client_id', label: 'Cliente', type: 'busca', required: true,
    secao: 'Cliente', secaoIcone: '👤',
    endpoint: '/clients', optionLabel: 'nome', optionDetail: 'cpf_cnpj',
    placeholder: 'Digite o nome ou o CPF/CNPJ',
    vazio: 'Nenhum cliente cadastrado nesta empresa',
  },
  { key: 'valor', label: 'Valor', type: 'number', required: true, secao: 'Cobrança', secaoIcone: '💳' },
  { key: 'vencimento', label: 'Vencimento', type: 'date', required: true, secao: 'Cobrança' },
  { key: 'provider', label: 'Provider', secao: 'Cobrança' },
]

const moeda = (v) =>
  Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * O cálculo, em uma frase.
 *
 * Some o que é zero: mostrar "multa R$ 0,00 · juros R$ 0,00 · desconto R$ 0,00"
 * numa fatura em dia obriga a pessoa a ler quatro números para descobrir que
 * nenhum deles importa.
 */
function resumoDoCalculo(d) {
  const partes = [`Valor ${moeda(d.valor_original)}`]
  if (d.dias_atraso > 0) partes.push(`${d.dias_atraso} dia(s) de atraso`)
  if (d.multa > 0) partes.push(`multa ${moeda(d.multa)}`)
  if (d.juros > 0) partes.push(`juros ${moeda(d.juros)}`)
  if (d.desconto > 0) partes.push(`desconto ${moeda(d.desconto)}`)
  partes.push(`total ${moeda(d.valor_total)}`)
  return partes.join(' · ')
}

/**
 * Ponte entre a acao de linha (declarada fora do componente, como as outras) e
 * o estado da pagina que abre o quadro. Uma funcao mutavel e feia; o contrario
 * seria mover `acoes` para dentro do componente e recria-lo a cada render, que
 * e justamente o que o lint do projeto proibe.
 */
let abrirFatura = () => {}

const acoes = [
  {
    // A FICHA DA FATURA, em leitura.
    //
    // Pedido do dono em 06/10/2026: "botao para visualizar a fatura". A tela
    // tinha editar, calcular, dar baixa e excluir — quatro acoes que MUDAM
    // alguma coisa — e nenhuma que apenas MOSTRE. Para conferir um valor com o
    // cliente ao telefone, a unica porta era abrir o formulario de edicao, que
    // e o lugar errado para olhar: um clique errado ali altera a cobranca.
    chave: 'ver',
    // A PALAVRA, desde 09/10/2026. O olho ja tinha saido em 07/10 por ser
    // ambiguo ("espiar" o que?) e dado lugar a folha 📄; com o botao padrao o
    // rotulo diz o mesmo sem depender de o leitor reconhecer o glifo.
    rotulo: 'Ver',
    titulo: 'Ver a fatura (sem alterar nada)',
    cor: 'var(--color-blue)',
    soLeitura: true,
    aoClicar: (item) => { abrirFatura(item) },
  },
  {
    chave: 'calcular',
    rotulo: 'Calcular',
    titulo: 'Calcular multa, juros e desconto',
    cor: 'var(--color-indigo)',
    // Só consulta: não recarrega a lista, porque nada mudou.
    soLeitura: true,
    aoClicar: async (item) => {
      const r = await api.get(`/invoices/${item.id}/calculate`)
      return resumoDoCalculo(r.data.data)
    },
  },
  {
    chave: 'pagar',
    rotulo: 'Dar baixa',
    titulo: 'Dar baixa: marcar a fatura como paga',
    cor: 'var(--color-green)',
    aparece: (item) => item.status !== 'pago' && item.status !== 'cancelado',
    aoClicar: (item) => api.post(`/invoices/${item.id}/pay`),
  },
]

const ROTULO_DA_FICHA = {
  fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
  color: 'var(--color-text-secondary)',
}

/** Um par rótulo/valor da ficha. Fora do componente: função-componente criada
 *  dentro do render perde estado a cada desenho, e o lint do projeto reprova. */
function LinhaDaFicha({ rotulo, valor, apoio }) {
  return (
    <div>
      <div style={ROTULO_DA_FICHA}>{rotulo}</div>
      <div style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{valor ?? '—'}</div>
      {apoio && (
        <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 1 }}>{apoio}</div>
      )}
    </div>
  )
}

/** Uma linha da conta: rótulo à esquerda, dinheiro alinhado à direita. */
function LinhaDeValor({ rotulo, valor, apoio, forte, sinal }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
      gap: 12, padding: forte ? '8px 0 0' : '2px 0',
      borderTop: forte ? '1px solid var(--color-separator)' : 'none',
      marginTop: forte ? 8 : 0,
    }}>
      <span style={{ fontSize: forte ? 15 : 13.5, color: forte ? 'var(--color-text-primary)' : 'var(--color-text-secondary)' }}>
        {rotulo}
        {apoio && <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}> · {apoio}</span>}
      </span>
      <strong style={{
        fontSize: forte ? 19 : 14, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        color: sinal === 'menos' ? 'var(--color-green)' : 'var(--color-text-primary)',
      }}>{sinal === 'menos' ? '−' : ''}{valor}</strong>
    </div>
  )
}

/**
 * O PRAZO em palavras — "vence em 3 dias", "venceu ontem", "atrasada há 12".
 *
 * A data sozinha obriga quem atende ao telefone a fazer a conta de cabeça com
 * o cliente esperando, e e justamente essa conta que decide o tom da conversa.
 */
function prazoEmPalavras(vencimento, diasAtraso) {
  if (!vencimento) return null
  if (diasAtraso > 0) return `atrasada há ${diasAtraso} dia${diasAtraso > 1 ? 's' : ''}`
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0)
  const alvo = new Date(String(vencimento).slice(0, 10) + 'T00:00:00')
  const dias = Math.round((alvo - hoje) / 86400000)
  if (dias === 0) return 'vence hoje'
  if (dias === 1) return 'vence amanhã'
  if (dias > 1) return `vence em ${dias} dias`
  return 'vencida'
}

/** "01/10 a 31/10" — o período que a fatura cobre, quando ele existe. */
function periodoDaFatura(f) {
  if (!f.periodo_inicio && !f.periodo_fim) return null
  return `${f.periodo_inicio ? dataBr(f.periodo_inicio) : '—'} a ${f.periodo_fim ? dataBr(f.periodo_fim) : '—'}`
}

/**
 * A FATURA EM LEITURA — o que se abre para conferir com o cliente no telefone.
 *
 * ─── O que ela respondia, e o que faltava (07/10/2026) ────────────────
 *
 * A primeira versao mostrava cliente, vencimento, valor, "competencia" e
 * pagamento, mais o calculo de encargos. Tres coisas estavam erradas, e as
 * duas primeiras eram CAMPO QUE NAO EXISTE:
 *
 *   - `fatura.competencia` nao e coluna de `invoices`. O rotulo dizia
 *     "Competencia" e o valor que aparecia era a DESCRICAO, por causa do
 *     `||` de reserva — e, quando a descricao tambem era vazia, a ficha
 *     exibia um travessao sem que nada estivesse faltando. O periodo de
 *     verdade esta em `periodo_inicio`/`periodo_fim`.
 *   - `fatura.observacao` tambem nao existe: o bloco nunca apareceu.
 *   - "Quanto pagar hoje" aparecia em fatura JA PAGA, oferecendo multa e
 *     juros de uma divida que nao existe mais. Numa ligacao com o cliente,
 *     isso e o oposto do que a tela deveria dizer.
 *
 * O que entrou junto: o valor em destaque (e o numero que se procura), o
 * prazo em palavras, a parcela do carne, o meio de pagamento, e as duas acoes
 * que um atendimento por telefone realmente usa — abrir o boleto e copiar a
 * linha digitavel.
 */
function FichaDaFatura({ fatura, aoFechar }) {
  const [calculo, setCalculo] = useState(null)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')

  const pago = fatura.status === 'pago'
  const cancelada = fatura.status === 'cancelado'

  useEffect(() => {
    // Fatura paga ou cancelada nao tem o que recalcular: o encargo de hoje so
    // faz sentido enquanto ha o que pagar.
    if (pago || cancelada) return undefined
    let vivo = true
    api.get(`/invoices/${fatura.id}/calculate`)
      .then(({ data }) => { if (vivo) setCalculo(data.data) })
      .catch((e) => { if (vivo) setErro(e.response?.data?.message || 'Não deu para calcular agora.') })
    return () => { vivo = false }
  }, [fatura, pago, cancelada])

  /* `copyToClipboard` nao devolve nada: ele AVISA por um `setToast` que a
     tela passa, e cuida sozinho de limpar o aviso depois. Reusar esse contrato
     (em vez de um `await` que devolveria `undefined` e nunca mostraria o
     "Copiado!") mantem o tempo do aviso igual ao das outras telas. */
  function copiar(texto, oQue) {
    copyToClipboard(texto, (msg) => setCopiado(msg ? oQue : ''))
  }

  const periodo = periodoDaFatura(fatura)
  const prazo = prazoEmPalavras(fatura.vencimento, calculo?.dias_atraso ?? 0)
  const cfg = calculo?.config

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          {/* O NUMERO no titulo: e por ele que a fatura e citada no WhatsApp,
              no gateway e na conversa com o cliente. "Fatura", sozinho, nao
              identifica qual das cento e dez esta aberta. */}
          <h2>Fatura #{fatura.id}</h2>
          <span style={{ width: 60 }} />
        </div>
        <div className="ios-modal-body">
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 2, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 17 }}>{fatura.client_nome || 'Cliente'}</strong>
            {getStatusBadge(fatura.status)}
          </div>
          {fatura.client_cpf_cnpj && (
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
              {formatCpfCnpj(fatura.client_cpf_cnpj)}
            </div>
          )}

          {/* O VALOR em destaque. Era um par rotulo/valor igual aos outros
              quatro, do mesmo tamanho da competencia — e e a primeira coisa
              que se procura ao abrir uma fatura. */}
          <div style={{
            display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
            gap: 12, flexWrap: 'wrap', padding: '12px 14px', borderRadius: 10,
            background: 'var(--color-surface-secondary)', marginBottom: 14,
          }}>
            <div>
              <div style={ROTULO_DA_FICHA}>Valor da fatura</div>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                {dinheiro(fatura.valor)}
              </div>
            </div>
            {fatura.parcela && fatura.total_parcelas && (
              <span className="ios-badge ios-badge-blue">
                Parcela {fatura.parcela}/{fatura.total_parcelas}
              </span>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
            <LinhaDaFicha
              rotulo="Vencimento"
              valor={dataBr(fatura.vencimento)}
              apoio={!pago && !cancelada ? prazo : null}
            />
            {/* Periodo, e nao "competencia": e o que a coluna guarda. Some da
                ficha quando a fatura nao tem periodo, em vez de mostrar um
                travessao que parece dado faltando. */}
            {periodo && <LinhaDaFicha rotulo="Período coberto" valor={periodo} />}
            <LinhaDaFicha
              rotulo="Pagamento"
              valor={fatura.data_pagamento ? dataBr(fatura.data_pagamento) : 'em aberto'}
              apoio={fatura.meio_pagamento || null}
            />
            {fatura.descricao && <LinhaDaFicha rotulo="Descrição" valor={fatura.descricao} />}
          </div>

          {/* ─── O dinheiro, conforme o estado da fatura ─────────────── */}
          {pago && (
            <div style={{
              marginTop: 16, padding: '12px 14px', borderRadius: 10,
              background: 'rgba(52,199,89,0.10)', border: '1px solid rgba(52,199,89,0.25)',
            }}>
              <div style={{ ...ROTULO_DA_FICHA, color: 'var(--color-green)', marginBottom: 4 }}>
                Pagamento registrado
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.6 }}>
                {dinheiro(fatura.valor)}
                {fatura.data_pagamento ? ` em ${dataBr(fatura.data_pagamento)}` : ''}
                {fatura.meio_pagamento ? ` · ${fatura.meio_pagamento}` : ''}.
              </div>
            </div>
          )}

          {cancelada && (
            <div style={{
              marginTop: 16, padding: '12px 14px', borderRadius: 10,
              background: 'var(--color-surface-secondary)', fontSize: 14,
              color: 'var(--color-text-secondary)',
            }}>
              Fatura cancelada — não há o que cobrar.
            </div>
          )}

          {!pago && !cancelada && (
            <div style={{
              marginTop: 16, padding: '12px 14px', borderRadius: 10,
              background: 'var(--color-surface-secondary)',
            }}>
              <div style={{ ...ROTULO_DA_FICHA, marginBottom: 6 }}>Quanto pagar hoje</div>
              {erro && <div style={{ fontSize: 14, color: 'var(--color-red)' }}>{erro}</div>}
              {!erro && !calculo && <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>Calculando...</div>}
              {calculo && (
                <>
                  <LinhaDeValor rotulo="Valor da fatura" valor={dinheiro(calculo.valor_original ?? fatura.valor)} />
                  {Number(calculo.multa) > 0 && (
                    <LinhaDeValor rotulo="Multa" apoio={cfg ? `${cfg.multa_percent}%` : null} valor={dinheiro(calculo.multa)} />
                  )}
                  {Number(calculo.juros) > 0 && (
                    <LinhaDeValor rotulo="Juros" apoio={cfg ? `${cfg.juros_percent}% ao mês` : null} valor={dinheiro(calculo.juros)} />
                  )}
                  {Number(calculo.desconto) > 0 && (
                    <LinhaDeValor rotulo="Desconto por pontualidade" apoio={cfg ? `${cfg.desconto_percent}%` : null}
                      valor={dinheiro(calculo.desconto)} sinal="menos" />
                  )}
                  <LinhaDeValor rotulo="Total" valor={dinheiro(calculo.valor_total ?? fatura.valor)} forte />
                  {/* A CARENCIA explica o caso que mais gera ligacao: venceu,
                      e mesmo assim nao ha multa. Sem a frase, o atendente
                      conclui que o sistema errou. */}
                  {calculo.dias_atraso > 0 && Number(calculo.multa) === 0 && calculo.dias_de_carencia > 0 && (
                    <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 8 }}>
                      Vencida há {calculo.dias_atraso} dia(s), ainda dentro da carência de {calculo.dias_de_carencia} —
                      sem multa nem juros até lá.
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ─── O que o atendimento faz com a fatura aberta ─────────── */}
          {(fatura.link_boleto || fatura.pdf || fatura.linha_digitavel || fatura.qr_code) && (
            <div style={{ marginTop: 16 }}>
              <div style={{ ...ROTULO_DA_FICHA, marginBottom: 6 }}>Cobrança</div>
              <div className="acoes-cartao" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(fatura.link_boleto || fatura.pdf) && (
                  <a className="ios-btn ios-btn-secondary ios-btn-sm"
                    href={fatura.link_boleto || fatura.pdf} target="_blank" rel="noreferrer">
                    Abrir boleto
                  </a>
                )}
                {fatura.linha_digitavel && (
                  <button className="ios-btn ios-btn-secondary ios-btn-sm"
                    onClick={() => copiar(fatura.linha_digitavel, 'linha')}>
                    {copiado === 'linha' ? 'Copiada!' : 'Copiar linha digitável'}
                  </button>
                )}
                {fatura.qr_code && (
                  <button className="ios-btn ios-btn-secondary ios-btn-sm"
                    onClick={() => copiar(fatura.qr_code, 'pix')}>
                    {copiado === 'pix' ? 'Copiado!' : 'Copiar código PIX'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Invoices() {
  const [vencidas, setVencidas] = useState(null)
  const [carregando, setCarregando] = useState(false)
  const [vendo, setVendo] = useState(null)
  // Liga a acao de linha (declarada fora) ao estado desta pagina.
  abrirFatura = setVendo

  /**
   * As vencidas vêm de rota PRÓPRIA, e não do filtro por status.
   *
   * `GET /invoices/overdue` faz o que a lista comum não faz: cruza com o
   * cliente e devolve os dias de atraso já calculados, com a mesma regra de
   * dia civil do resto do sistema. Reproduzir isso no filtro daria dois
   * lugares calculando atraso — e foi assim que o cartão "Atrasadas" mostrou
   * zero com 26 faturas vencidas em 24/08.
   */
  async function verVencidas() {
    setCarregando(true)
    try {
      const r = await api.get('/invoices/overdue')
      setVencidas(r.data.data || [])
    } catch {
      setVencidas([])
    } finally {
      setCarregando(false)
    }
  }

  const acoesDoCabecalho = (
    <button className="ios-btn ios-btn-secondary" onClick={verVencidas} disabled={carregando}>
      {carregando ? 'Buscando...' : 'Ver vencidas'}
    </button>
  )

  return (
    <>
      {vendo && <FichaDaFatura fatura={vendo} aoFechar={() => setVendo(null)} />}
      {vencidas && (
        <div className="ios-card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
            <strong>
              {vencidas.length === 0
                ? 'Nenhuma fatura vencida'
                : `${vencidas.length} fatura(s) vencida(s)`}
            </strong>
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setVencidas(null)}>
              Fechar
            </button>
          </div>
          {vencidas.length > 0 && (
            // GRADE de cartoes, e nao a lista de duas colunas que estava aqui.
            //
            // Era `nome ......... R$ 120,00  3 dia(s)` — uma linha por fatura,
            // nome a esquerda e numero a direita, separados por meia tela de
            // branco: a forma mais pura de planilha. E este painel so e aberto
            // quando ha MUITA linha (o caso real do comentario acima e 26
            // faturas vencidas), entao era justamente quando havia volume que
            // ele ficava mais dificil de ler.
            //
            // O atraso vira CHIP vermelho porque e o que ordena a decisao:
            // quem esta ha 40 dias devendo nao se trata como quem venceu
            // ontem, e em texto cinza ao lado do valor os dois pareciam o
            // mesmo tipo de informacao.
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))', gap: 10 }}>
              {vencidas.map((f) => (
                <div key={f.id} className="ios-card" style={{
                  padding: 12, paddingLeft: 14,
                  height: '100%', boxSizing: 'border-box',
                  borderLeft: '4px solid var(--color-red)',
                }}>
                  <div style={{
                    fontWeight: 600, fontSize: 14, marginBottom: 6,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }} title={f.client_nome || `Cliente ${f.client_id}`}>
                    {f.client_nome || `Cliente ${f.client_id}`}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: 5,
                      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                      color: 'var(--color-green)', background: 'rgba(52,199,89,0.14)',
                      fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                    }}>💰 {moeda(f.valor)}</span>
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: 5,
                      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                      color: 'var(--color-red)', background: 'rgba(255,59,48,0.12)',
                      whiteSpace: 'nowrap',
                    }}>⏰ {f.dias_atraso} dia(s)</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <CrudPage
        title="Faturas"
        pageIcon="🧾"
        emptyIcon="🧾"
        pageColor="red"
        endpoint="/invoices"
        columns={columns}
        formFields={formFields}
        statusFilters={STATUS_FILTERS_INVOICES}
        rowActions={acoes}
        headerActions={acoesDoCabecalho}
        /* GRADE de cartoes, e nao uma faixa por fatura. O cartao daqui tem
           quatro informacoes — cliente, status, vencimento e valor — e numa
           faixa de 1.200px elas ocupavam o terco da esquerda: o resto era
           branco, e cem faturas viravam cem linhas de planilha. Em grade cabem
           tres por faixa. 320px e o minimo porque o pior caso e um nome de
           razao social inteiro em cima de quatro botoes de acao. */
        grade
        larguraDoCartao={320}
      />
    </>
  )
}
