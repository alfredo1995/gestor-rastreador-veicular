/**
 * Cobranças — gerar, acompanhar e dar baixa.
 *
 * A API do módulo estava completa e nenhuma tela a consumia: emitir, carnê,
 * assinatura, baixa manual e histórico só existiam por `curl`. Um módulo que o
 * gestor não alcança é um módulo que não existe para ele.
 *
 * ─── O que a tela decide sozinha ──────────────────────────────────────
 *
 * Nada. Ela pergunta ao backend o que o gateway da empresa sabe fazer
 * (`/cobrancas/gateway`) e oferece só isso. Sem essa consulta, o operador
 * escolheria "carnê", clicaria, e descobriria no erro que o gateway dele não
 * tem — que é exatamente o que `capacidades` existe para evitar.
 */
import { useEffect, useState } from 'react'
import api from '../services/api'
import { Toast } from '../utils/ui'
import { dataBr, fonteDoQrCode, paraCampoDeData } from '../utils/formatting'
import { useAuth } from '../contexts/AuthContext'
import GatewayDeCobranca from '../components/GatewayDeCobranca'
import PageHeader from '../components/PageHeader'

const dinheiro = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

// `dataBr` vive em utils/formatting: quatro telas mantinham a mesma copia, e
// as que NAO mantinham mostravam a data um dia antes.

const CORES_DE_STATUS = {
  pendente: 'ios-badge-blue',
  pago: 'ios-badge-green',
  atrasado: 'ios-badge-red',
  cancelado: 'ios-badge-gray',
  estornado: 'ios-badge-red',
}

/**
 * As formas de baixa manual. Espelham o enum da API — e a lista está aqui
 * porque é rótulo de tela; o que vale é a validação do backend.
 */
const FORMAS = [
  { valor: 'transferencia', rotulo: 'Transferência bancária' },
  { valor: 'pix_direto', rotulo: 'PIX direto na chave da empresa' },
  { valor: 'dinheiro', rotulo: 'Dinheiro' },
  { valor: 'cheque', rotulo: 'Cheque' },
  { valor: 'cartao_maquininha', rotulo: 'Cartão na maquininha' },
  { valor: 'acordo', rotulo: 'Acordo' },
  { valor: 'compensacao', rotulo: 'Compensação' },
  { valor: 'credito', rotulo: 'Crédito' },
  { valor: 'ajuste', rotulo: 'Ajuste administrativo' },
  { valor: 'outro', rotulo: 'Outro' },
]

export default function Cobrancas() {
  const { user } = useAuth()
  const [gateway, setGateway] = useState(null)
  const [faturas, setFaturas] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [toast, setToast] = useState('')
  const [detalhe, setDetalhe] = useState(null)
  const [baixando, setBaixando] = useState(null)
  const [novoCarne, setNovoCarne] = useState(null)

  function avisar(m) { setToast(m); setTimeout(() => setToast(''), 3200) }

  async function carregar() {
    setCarregando(true)
    try {
      const [g, f] = await Promise.all([
        api.get('/cobrancas/gateway'),
        api.get('/invoices?per_page=50'),
      ])
      setGateway(g.data.data)
      setFaturas(f.data.data ?? [])
      setErro('')
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível carregar as cobranças.')
    } finally {
      setCarregando(false)
    }
  }
  useEffect(() => { carregar() }, [])

  async function emitir(fatura, meio) {
    try {
      const { data } = await api.post(`/cobrancas/faturas/${fatura.id}/emitir`, { meio })
      // A mensagem vem do backend e diz o que REALMENTE saiu — inclusive
      // quando a cobrança foi criada mas o cliente não foi avisado.
      avisar(data.message)
      setDetalhe(data.data)
      carregar()
    } catch (e) {
      setErro(e?.response?.data?.message || 'Erro ao emitir.')
    }
  }

  async function sincronizar(fatura) {
    try {
      const { data } = await api.post(`/cobrancas/faturas/${fatura.id}/sincronizar`)
      avisar(data.message)
      carregar()
    } catch (e) {
      setErro(e?.response?.data?.message || 'Erro ao conferir no gateway.')
    }
  }

  async function confirmarBaixa(e) {
    e.preventDefault()
    try {
      const b = baixando
      const { data } = await api.post(`/cobrancas/faturas/${b.fatura.id}/baixa-manual`, {
        valor: Number(b.valor),
        data_pagamento: b.data_pagamento,
        forma_pagamento: b.forma_pagamento,
        observacao: b.observacao,
      })
      setBaixando(null)
      avisar(data.message)
      carregar()
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro ao dar baixa.')
    }
  }

  async function criarCarne(e) {
    e.preventDefault()
    try {
      const c = novoCarne
      const { data } = await api.post('/cobrancas/carnes', {
        client_id: Number(c.client_id),
        valor_total: Number(c.valor_total),
        parcelas: Number(c.parcelas),
        primeiro_vencimento: c.primeiro_vencimento,
        descricao: c.descricao,
        meio: c.meio,
      })
      setNovoCarne(null)
      avisar(data.message)
      carregar()
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro ao criar carnê.')
    }
  }

  if (carregando) return <div className="ios-card" style={{ padding: 40, textAlign: 'center' }}>Carregando…</div>

  const cap = gateway?.capacidades

  return (
    <div>
      <PageHeader
        title="Cobranças"
        icon="💰"
        color="red"
        subtitle="Emitir, acompanhar no gateway e dar baixa."
        right={gateway?.pronto && cap?.carne ? (
          <button
            className="ios-btn ios-btn-primary"
            onClick={() => setNovoCarne({
              client_id: '', valor_total: '', parcelas: 12,
              primeiro_vencimento: new Date().toISOString().slice(0, 10),
              descricao: '', meio: 'boleto',
            })}
          >+ Novo carnê</button>
        ) : null}
      />

      <SituacaoDoGateway gateway={gateway} />

      {/*
        Quem escolhe o banco é a EMPRESA, e não a plataforma: a conta é dela, o
        dinheiro cai nela e a tarifa é paga por ela. Até 11/09/2026 a única tela
        que escolhia gateway era a de Empresas, do super_admin.
        Só `admin`: trocar o gateway redireciona para onde o dinheiro entra.
      */}
      {user?.perfil === 'admin' && (
        <GatewayDeCobranca
          base="/cobrancas/gateway"
          urlTeste="/cobrancas/gateway/testar"
          // O Inter nao tem painel de webhook: o endereco so entra por API.
          urlWebhook="/cobrancas/gateway/webhook"
          // Escolher o gateway muda a faixa do topo E os botões de emitir de
          // cada fatura. Sem isto, os dois ficam com a resposta anterior.
          aoMudar={carregar}
        />
      )}

      {erro ? (
        <div className="ios-card" style={{ padding: 14, marginBottom: 16, borderLeft: '4px solid #FF3B30', color: 'var(--color-red)', fontSize: 14 }}>
          ⚠️ {erro}
        </div>
      ) : null}

      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>🧾</span>Faturas
      </div>

      {faturas.length === 0 ? (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🧾</div>
          <div className="ios-empty-title">Nenhuma fatura</div>
          <div className="ios-empty-text">Elas nascem em Financeiro › Faturas, ou de um carnê.</div>
        </div>
      ) : (
        // Cada fatura num CARTÃO, e os cartões em GRADE. A tabela antiga tinha
        // sete colunas e rolava para o lado no celular — e o que rolava para
        // fora era justamente a coluna de AÇÕES: emitir, conferir e dar baixa.
        // Depois dela veio uma faixa de largura cheia por fatura, que resolveu
        // a rolagem e trouxe outro problema: #id, cliente, valor e vencimento
        // ocupavam o terço da esquerda de uma linha de 1.200px, e a lista
        // voltou a ter cara de planilha empilhada. Em grade cabem três por
        // faixa — o mesmo desenho de Clientes, Faturas e Indicações.
        //
        // 330px é o mínimo porque o pior caso são os dois botões de emitir
        // ("Emitir PIX" e "Emitir boleto") na mesma linha de ações.
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(330px, 100%), 1fr))', gap: 12 }}>
          {faturas.map((f) => (
            <CartaoDaFatura
              key={f.id}
              f={f}
              gateway={gateway}
              onEmitir={emitir}
              onSincronizar={sincronizar}
              onVer={() => verDetalhe(f.id, setDetalhe, setErro)}
              onBaixar={() => setBaixando({
                fatura: f,
                valor: f.valor,
                data_pagamento: new Date().toISOString().slice(0, 10),
                forma_pagamento: 'transferencia',
                observacao: '',
              })}
            />
          ))}
        </div>
      )}

      {detalhe ? <Detalhe dados={detalhe} onFechar={() => setDetalhe(null)} avisar={avisar} /> : null}
      {baixando ? <FormularioDeBaixa estado={baixando} setEstado={setBaixando} onSalvar={confirmarBaixa} /> : null}
      {novoCarne ? <FormularioDeCarne estado={novoCarne} setEstado={setNovoCarne} onSalvar={criarCarne} /> : null}

      <Toast message={toast} />
    </div>
  )
}

async function verDetalhe(id, setDetalhe, setErro) {
  try {
    const { data } = await api.get(`/cobrancas/faturas/${id}`)
    const hist = await api.get(`/cobrancas/faturas/${id}/pagamentos`)
    setDetalhe({ ...data.data, historico: hist.data.data })
  } catch (e) {
    setErro(e?.response?.data?.message || 'Erro ao abrir a fatura.')
  }
}

// ────────────────────────────────────────────────────────────

/**
 * A situação do gateway em uma faixa.
 *
 * As três razões de não haver gateway pedem ações diferentes: escolher um,
 * esperar o que ainda não saiu, ou preencher a credencial. Dizer só "gateway
 * indisponível" faria o operador procurar a credencial que falta num gateway
 * que nunca vai funcionar.
 */
/**
 * Três estados, e não dois.
 *
 * "Tem código" e "esse código já falou com a API" são perguntas diferentes, e
 * a lista as separa: verde é o que já foi exercitado contra a API de verdade,
 * laranja é o que está escrito e nunca falou com ela, cinza é o que nem
 * existe. Juntar os dois primeiros faria o operador escolher um gateway não
 * homologado achando que era igual ao Asaas.
 *
 * O verde NÃO quer dizer "em produção", e dizia até 11/09/2026. O Mercado Pago
 * foi exercitado nesse dia contra a API de TESTE — emissão, consulta, webhook e
 * pagamento aprovado —, e chamar isso de produção seria a tela afirmando mais
 * do que aconteceu. Quanto cada um andou está na `observacao`, que aparece
 * logo abaixo.
 */
function corDoGateway(g) {
  if (!g.implementado) return 'ios-badge-gray'
  return g.exercitado ? 'ios-badge-green' : 'ios-badge-orange'
}

function rotuloDoGateway(g) {
  if (!g.implementado) return ' · em breve'
  return g.exercitado ? '' : ' · não homologado'
}

function SituacaoDoGateway({ gateway }) {
  if (!gateway) return null

  if (gateway.pronto) {
    const c = gateway.capacidades ?? {}
    const sabe = Object.entries(c).filter(([, v]) => v).map(([k]) => k)
    // `exercitado: false` = há adaptador escrito e ligado, mas ele nunca falou
    // com a API de verdade — só com um cliente falso nos testes. A tela PRECISA
    // dizer isso: sem o aviso, este gateway fica indistinguível do Asaas, que
    // roda em produção há meses, e a diferença só apareceria na primeira
    // cobrança de um cliente real.
    const naoExercitado = gateway.exercitado === false
    return (
      <div
        className="ios-card"
        style={{
          padding: '12px 18px', marginBottom: 16,
          borderLeft: `4px solid ${naoExercitado ? 'var(--color-orange, #FF9500)' : 'var(--color-green)'}`,
        }}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700 }}>{gateway.nome}</span>
          <span className={`ios-badge ${naoExercitado ? 'ios-badge-orange' : 'ios-badge-green'}`}>
            {naoExercitado ? 'NÃO HOMOLOGADO' : 'ATIVO'}
          </span>
          <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            {sabe.join(' · ')}
          </span>
        </div>
        {naoExercitado && (
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 8 }}>
            {gateway.observacao || 'Este gateway ainda não foi exercitado contra a API real.'}
          </div>
        )}
      </div>
    )
  }

  const acao = {
    nao_escolhido: 'Escolha um gateway no quadro abaixo.',
    sem_credencial: 'Preencha a credencial no quadro abaixo.',
    nao_implementado: 'Escolha outro gateway enquanto este não sai.',
  }[gateway.motivo] ?? ''

  return (
    <div className="ios-card" style={{ padding: 18, marginBottom: 16, borderLeft: '4px solid var(--color-orange, #FF9500)' }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>⚠️ Sem gateway de pagamento</div>
      <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 10 }}>
        {gateway.mensagem} {acao}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {/* Quem aparece aqui sai de `selecionavel` no registro do backend, e
            nao de filtro escrito nesta tela: era `g.chave !== 'inter'` em dois
            arquivos do painel, e lista de gateway mantida a mao ja divergiu nos
            dois sentidos (11/09/2026). */}
        {(gateway.disponiveis ?? []).filter((g) => g.selecionavel !== false).map((g) => (
          <span
            key={g.chave}
            title={g.observacao || (g.exercitado ? 'Exercitado contra a API' : 'Disponível')}
            className={`ios-badge ${corDoGateway(g)}`}
          >
            {g.nome}{rotuloDoGateway(g)}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Cor da borda do cartão, por situação da fatura. */
const HEX_DO_STATUS = {
  pendente: '#007AFF', pago: '#34C759', atrasado: '#FF3B30',
  cancelado: '#8E8E93', estornado: '#FF3B30',
}

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Cabeçalho de seção do formulário: ícone + título acima da caixa cinza. */
function Secao({ icone, titulo, children, colunas = 1 }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="ios-list-header" style={{ padding: '4px 2px 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>{icone}</span>{titulo}
      </div>
      <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
        <div className={colunas > 1 ? 'grid-2' : undefined}
          style={colunas > 1 ? { display: 'grid', gridTemplateColumns: '1fr 1fr' } : undefined}>
          {children}
        </div>
      </div>
    </div>
  )
}

/**
 * Chip colorido por TIPO de informação (padrão do painel).
 *
 * `cortavel` CORTA COM RETICÊNCIAS em vez de vazar, e existe por um defeito
 * que a GRADE criou. O chip tem `whiteSpace: nowrap` e o `.ios-card` tem
 * `overflow: hidden`: na faixa de largura cheia havia ~1.150px e nada nunca
 * encostava na borda, mas num cartão de 330px sobram 296px internos e uma
 * razão social de verdade ("COMERCIAL J PERES DISTRIBUIDORA DE PNEUS LTDA")
 * pede uns 345. O nome saía CORTADO NO MEIO DA PALAVRA, sem reticências e sem
 * `title` — não havia como saber de quem era a fatura, que é a primeira coisa
 * que se procura numa.
 *
 * Opt-in e não padrão: valor, data e parcela são curtos e previsíveis, e
 * encolher um deles esconderia dígito de dinheiro. Quem corta é texto livre.
 */
function Chip({ cor = 'blue', icone, children, cortavel, title }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span title={title} style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
      ...(cortavel ? { maxWidth: '100%', minWidth: 0 } : null),
    }}>
      {icone && <span style={{ flexShrink: 0 }}>{icone}</span>}
      {cortavel
        ? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{children}</span>
        : children}
    </span>
  )
}

/**
 * Uma fatura, em cartão.
 *
 * Os botões diziam `V`, `C` e `$`: a letra só fazia sentido com o mouse parado
 * em cima, e no celular não existe parar o mouse em cima. Agora cada ação tem
 * o nome escrito — e continuam aparecendo só as que o gateway declara saber
 * fazer (`capacidades`), para ninguém clicar em "PIX" num gateway sem PIX.
 */
function CartaoDaFatura({ f, gateway, onEmitir, onSincronizar, onVer, onBaixar }) {
  const emitida = Boolean(f.provider_id)
  const finalizada = f.status === 'pago' || f.status === 'cancelado'
  const cap = gateway?.capacidades ?? {}

  return (
    // `height: 100%` + coluna: a grade já estica a célula até a altura da
    // faixa, e sem isto um cartão sem chip de parcela terminava mais alto que
    // o vizinho e a faixa saía escalonada. As ações descem para o pé com
    // `marginTop: auto`, na mesma linha em todos os cartões da faixa.
    <div className="ios-card" style={{
      padding: 14, paddingLeft: 16,
      display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box',
      borderLeft: `4px solid ${HEX_DO_STATUS[f.status] ?? '#8E8E93'}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <span style={{ fontWeight: 700, fontSize: 15 }}>Fatura #{f.id}</span>
        <span className="badge-no-titulo">
          <span className={`ios-badge ${CORES_DE_STATUS[f.status] ?? 'ios-badge-gray'}`}>{String(f.status).toUpperCase()}</span>
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 10 }}>
        <span className="badge-nos-atributos">
          <span className={`ios-badge ${CORES_DE_STATUS[f.status] ?? 'ios-badge-gray'}`}>{String(f.status).toUpperCase()}</span>
        </span>
        {/* `cortavel`: razão social não cabe em 296px de cartão. */}
        <Chip cor="gray" icone="👤" cortavel title={f.client_nome ?? ''}>{f.client_nome ?? '—'}</Chip>
        <Chip cor="green" icone="💰">{dinheiro(f.valor)}</Chip>
        <Chip cor="blue" icone="📅">vence {dataBr(f.vencimento)}</Chip>
        {f.parcela ? <Chip cor="purple" icone="🔢">parcela {f.parcela}/{f.total_parcelas}</Chip> : null}
        {/* Emitida ou não é a pergunta da tela: sem cobrança no gateway, não
            há o que o cliente pague — e isso não pode ficar implícito.
            Mas só enquanto a fatura está ABERTA: numa fatura paga por baixa
            manual, "cobrança não emitida" é verdade e é ruído — ela foi paga,
            e dizer que falta emitir ao lado do verde PAGO confunde. */}
        {emitida
          ? <Chip cor="purple" icone="🏦" cortavel title={`${f.provider} · ${f.meio_pagamento ?? 'meio indefinido'}`}>{f.provider} · {f.meio_pagamento ?? 'meio indefinido'}</Chip>
          : !finalizada
            ? <Chip cor="orange" icone="⏳">cobrança não emitida</Chip>
            : null}
      </div>

      {/* `flexBasis: 'auto'` desfaz o `flex-basis: 100%` da classe: o eixo
          principal do cartão agora é a COLUNA, então aquele 100% passa a valer
          como ALTURA e a linha de botões esticaria até o pé, crescendo os
          botões junto. `marginTop: auto` é o que cola as ações embaixo. */}
      <div className="acoes-cartao" style={{
        display: 'flex', gap: 8, flexWrap: 'wrap',
        marginTop: 'auto', flexBasis: 'auto', justifyContent: 'center', paddingTop: 2,
      }}>
        {/* Só os meios que o gateway declara saber fazer. */}
        {!finalizada && gateway?.pronto && !emitida ? (
          <>
            {cap.pix ? <Acao onClick={() => onEmitir(f, 'pix')}>Emitir PIX</Acao> : null}
            {cap.boleto ? <Acao onClick={() => onEmitir(f, 'boleto')}>Emitir boleto</Acao> : null}
          </>
        ) : null}
        {emitida ? <Acao onClick={onVer}>Ver cobrança</Acao> : null}
        {emitida && !finalizada && cap.consulta ? (
          <Acao onClick={() => onSincronizar(f)}>Conferir no gateway</Acao>
        ) : null}
        {!finalizada ? (
          <Acao onClick={onBaixar}>Dar baixa</Acao>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Botão de ação do cartão.
 *
 * Alvo de toque de 36px e o nome escrito por extenso. Antes era um quadrado de
 * 34x30 com UMA letra (`V`, `C`, `$`) e o significado só no `title` — que no
 * celular ninguém vê, porque não existe parar o mouse em cima.
 */
const Acao = ({ onClick, children }) => (
  // Sem `cor` desde 09/10/2026: o botao de acao do painel e um so
  // (`ios-btn-secondary`), e a cor deixou de separar "emitir PIX" de "emitir
  // boleto" — quem separa e a palavra, que ja esta escrita por extenso aqui
  // desde que o quadrado de UMA letra saiu.
  <button className="ios-btn ios-btn-secondary ios-btn-sm"
    type="button" onClick={onClick}
  >{children}</button>
)

// ────────────────────────────────────────────────────────────

/** O que o cliente precisa para pagar, e o histórico de quem mexeu na fatura. */
function Detalhe({ dados, onFechar, avisar }) {
  function copiar(texto, oque) {
    navigator.clipboard?.writeText(texto).then(() => avisar(`${oque} copiado.`)).catch(() => {})
  }

  return (
    <Sobreposicao onFechar={onFechar}>
      <div className="ios-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 14 }}>
          <div style={{ fontSize: 17, fontWeight: 700 }}>Fatura #{dados.invoice_id ?? dados.id}</div>
          <button className="ios-btn ios-btn-plain" onClick={onFechar}>Fechar</button>
        </div>

        {dados.pix_qrcode_imagem ? (
          <div style={{ textAlign: 'center', marginBottom: 14 }}>
            <img
              src={fonteDoQrCode(dados.pix_qrcode_imagem)}
              alt="QR Code do PIX"
              style={{ width: 190, height: 190, imageRendering: 'pixelated' }}
            />
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Aponte a câmera do app do banco
            </div>
          </div>
        ) : null}

        {dados.pix_copia_cola ? (
          <Campo rotulo="PIX copia e cola" valor={dados.pix_copia_cola} onCopiar={() => copiar(dados.pix_copia_cola, 'Código PIX')} quebra />
        ) : null}
        {dados.linha_digitavel ? (
          <Campo rotulo="Linha digitável" valor={dados.linha_digitavel} onCopiar={() => copiar(dados.linha_digitavel, 'Linha digitável')} />
        ) : null}
        {dados.link_pagamento || dados.pdf ? (
          <Campo rotulo="Página de pagamento" valor={dados.link_pagamento ?? dados.pdf} link />
        ) : null}
        {dados.link_boleto ? <Campo rotulo="Boleto (PDF)" valor={dados.link_boleto} link /> : null}

        {dados.envio ? <ResumoDoEnvio envio={dados.envio} /> : null}
        {dados.historico?.length ? <Historico linhas={dados.historico} /> : null}
      </div>
    </Sobreposicao>
  )
}

function Campo({ rotulo, valor, onCopiar, link, quebra }) {
  return (
    <div className="cadastro-campo">
      <label>{rotulo}</label>
      {link ? (
        <a href={valor} target="_blank" rel="noreferrer" style={{ fontSize: 13, wordBreak: 'break-all' }}>{valor}</a>
      ) : (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <code style={{
            flex: 1, fontSize: 12, padding: '8px 10px', borderRadius: 8,
            background: 'var(--color-surface-secondary, #f5f5f7)',
            wordBreak: quebra ? 'break-all' : 'normal',
          }}>{valor}</code>
          {onCopiar ? <button type="button" className="ios-btn ios-btn-secondary ios-btn-sm" onClick={onCopiar}>Copiar</button> : null}
        </div>
      )}
    </div>
  )
}

/**
 * O que saiu e o que não saiu.
 *
 * "Cobrança emitida" sem dizer que o e-mail falhou faz o gestor achar que o
 * cliente foi avisado — e ele só descobre quando a fatura vence.
 */
function ResumoDoEnvio({ envio }) {
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--color-separator, #e5e5e7)' }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Envio ao cliente</div>
      {envio.enviados.map((e) => (
        <div key={e.canal} style={{ fontSize: 13, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ color: e.enviado ? 'var(--color-green)' : 'var(--color-red)' }}>
            {e.enviado ? '✓' : '✕'}
          </span>
          <span style={{ minWidth: 78 }}>{e.canal}</span>
          <span style={{ color: 'var(--color-text-secondary)' }}>{e.destino ?? e.motivo}</span>
        </div>
      ))}
    </div>
  )
}

/** Quem mexeu no dinheiro desta fatura, e por quê. */
function Historico({ linhas }) {
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--color-separator, #e5e5e7)' }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Pagamentos registrados</div>
      {linhas.map((l) => (
        <div key={l.id} style={{ fontSize: 13, marginBottom: 8 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <strong>{dinheiro(l.valor)}</strong>
            <span className={`ios-badge ${l.origem === 'manual' ? 'ios-badge-orange' : 'ios-badge-gray'}`}>
              {l.origem === 'manual' ? 'BAIXA MANUAL' : 'GATEWAY'}
            </span>
            <span style={{ color: 'var(--color-text-secondary)' }}>{l.metodo}</span>
            <span style={{ color: 'var(--color-text-secondary)' }}>{dataBr(l.data_pagamento)}</span>
          </div>
          {l.origem === 'manual' ? (
            <div style={{ color: 'var(--color-text-secondary)', paddingLeft: 2 }}>
              por {l.usuario ?? '—'} · {l.observacao}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}

// ────────────────────────────────────────────────────────────

function FormularioDeBaixa({ estado, setEstado, onSalvar }) {
  const diferenca = Number(estado.valor) - Number(estado.fatura.valor)
  return (
    <Sobreposicao onFechar={() => setEstado(null)}>
      <form onSubmit={onSalvar} className="ios-card" style={{ padding: 20 }}>
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>Baixa manual — fatura #{estado.fatura.id}</div>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14 }}>
          Para dinheiro que <strong>não passou pelo gateway</strong>. Fica registrado
          com seu usuário, data e hora.
        </div>

        <Secao icone="💰" titulo="O que entrou" colunas={2}>
          <div className="cadastro-campo">
            <label>Valor recebido (R$)</label>
            <input type="number" step="0.01" min="0.01" required
              value={estado.valor}
              onChange={(e) => setEstado({ ...estado, valor: e.target.value })} />
            {diferenca !== 0 && !Number.isNaN(diferenca) ? (
              <div className="cadastro-ajuda" style={{ color: 'var(--color-orange, #8a5200)' }}>
                {diferenca > 0 ? 'R$ ' + diferenca.toFixed(2) + ' a MAIS' : 'R$ ' + Math.abs(diferenca).toFixed(2) + ' a MENOS'} que o valor da fatura ({dinheiro(estado.fatura.valor)}).
              </div>
            ) : null}
          </div>
          <div className="cadastro-campo">
            <label>Data do pagamento</label>
            <input type="date" required
              value={paraCampoDeData(estado.data_pagamento)}
              onChange={(e) => setEstado({ ...estado, data_pagamento: e.target.value })} />
            <div className="cadastro-ajuda">Quando o dinheiro entrou, não hoje.</div>
          </div>
        </Secao>

        <Secao icone="💳" titulo="Como entrou">
          <div className="cadastro-campo">
            <label>Forma de pagamento</label>
            <select value={estado.forma_pagamento}
              onChange={(e) => setEstado({ ...estado, forma_pagamento: e.target.value })}>
              {FORMAS.map((f) => <option key={f.valor} value={f.valor}>{f.rotulo}</option>)}
            </select>
          </div>
        </Secao>

        <Secao icone="📝" titulo="Por quê">
          <div className="cadastro-campo">
            <label>Motivo / observação</label>
            <textarea rows={3} required minLength={5}
              value={estado.observacao}
              onChange={(e) => setEstado({ ...estado, observacao: e.target.value })}
              placeholder="Ex.: transferência recebida no Banco do Brasil em 20/08, comprovante no e-mail." />
            <div className="cadastro-ajuda">
              Obrigatório. Seis meses depois, uma baixa sem motivo é indistinguível
              de erro de digitação — e é esta linha que a auditoria pede.
            </div>
          </div>
        </Secao>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="ios-btn ios-btn-plain" onClick={() => setEstado(null)}>Cancelar</button>
          <button type="submit" className="ios-btn ios-btn-primary">Registrar baixa</button>
        </div>
      </form>
    </Sobreposicao>
  )
}

function FormularioDeCarne({ estado, setEstado, onSalvar }) {
  const parcela = Number(estado.valor_total) / Number(estado.parcelas || 1)
  return (
    <Sobreposicao onFechar={() => setEstado(null)}>
      <form onSubmit={onSalvar} className="ios-card" style={{ padding: 20 }}>
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>Novo carnê</div>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14 }}>
          Cria as parcelas com vencimento mensal. <strong>Só a primeira é emitida
          e enviada</strong> — doze boletos de uma vez enchem a caixa do cliente.
        </div>

        <Secao icone="👤" titulo="De quem">
          <div className="cadastro-campo">
            <label>ID do cliente</label>
            <input type="number" min="1" required value={estado.client_id}
              onChange={(e) => setEstado({ ...estado, client_id: e.target.value })} />
          </div>
        </Secao>

        <Secao icone="💰" titulo="Valor e parcelas" colunas={2}>
          <div className="cadastro-campo">
            <label>Valor total (R$)</label>
            <input type="number" step="0.01" min="0.01" required value={estado.valor_total}
              onChange={(e) => setEstado({ ...estado, valor_total: e.target.value })} />
          </div>
          <div className="cadastro-campo">
            <label>Parcelas</label>
            <input type="number" min="2" max="60" required value={estado.parcelas}
              onChange={(e) => setEstado({ ...estado, parcelas: e.target.value })} />
            {Number.isFinite(parcela) && parcela > 0 ? (
              <div className="cadastro-ajuda">
                ≈ {dinheiro(parcela)} por parcela. Os centavos da divisão vão na 1ª.
              </div>
            ) : null}
          </div>
        </Secao>

        <Secao icone="📅" titulo="Quando e como" colunas={2}>
          <div className="cadastro-campo">
            <label>1º vencimento</label>
            <input type="date" required value={paraCampoDeData(estado.primeiro_vencimento)}
              onChange={(e) => setEstado({ ...estado, primeiro_vencimento: e.target.value })} />
          </div>
          <div className="cadastro-campo">
            <label>Meio</label>
            <select value={estado.meio} onChange={(e) => setEstado({ ...estado, meio: e.target.value })}>
              <option value="boleto">Boleto</option>
              <option value="pix">PIX</option>
              <option value="indefinido">Deixar o cliente escolher</option>
            </select>
          </div>
        </Secao>

        <Secao icone="📝" titulo="Descrição">
          <div className="cadastro-campo">
            <label>Aparece para o cliente</label>
            <input required maxLength={200} value={estado.descricao}
              onChange={(e) => setEstado({ ...estado, descricao: e.target.value })}
              placeholder="Ex.: Mensalidade de rastreamento" />
          </div>
        </Secao>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="ios-btn ios-btn-plain" onClick={() => setEstado(null)}>Cancelar</button>
          <button type="submit" className="ios-btn ios-btn-primary">Criar carnê</button>
        </div>
      </form>
    </Sobreposicao>
  )
}

/**
 * `display: block` sobrescrevendo o `flex` da classe, de propósito — ver o
 * comentário em Tenants.jsx: alinhamento de flex com filho mais alto que o
 * contêiner corta o topo e o scroll não alcança.
 */
function Sobreposicao({ children, onFechar }) {
  return (
    <div
      className="ios-modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onFechar() }}
      style={{
        display: 'block', position: 'fixed', inset: 0, zIndex: 1000,
        overflowY: 'auto', background: 'rgba(0,0,0,0.45)', padding: '24px 16px',
      }}
    >
      <div style={{ maxWidth: 560, margin: '0 auto' }} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}
