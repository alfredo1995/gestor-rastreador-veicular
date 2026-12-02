/**
 * O painel de campo da ordem de serviço: check-list, fotos e assinatura.
 *
 * A API destas três coisas existia e nenhuma tela a alcançava — `addPhoto`
 * chegou a existir por meses recebendo um caminho de arquivo em texto, sem
 * nenhuma rota capaz de gravar um byte de imagem.
 *
 * ─── Por que a foto não é um <img src="/uploads/..."> ─────────────────
 *
 * Porque a foto da instalação mostra ONDE o rastreador foi escondido no
 * veículo. O nginx nega a pasta e o download passa pela API, que confere a
 * empresa dona da OS. Um `<img src>` não manda o cabeçalho de autenticação,
 * então a imagem é buscada como blob e exibida por object URL — que é revogado
 * ao fechar, senão cada abertura do painel vaza memória do navegador.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../services/api'
import VisorDeImagem from './VisorDeImagem'

/** 0 não funciona · 1 funciona · 2 não se aplica. Espelha checklist.catalogo.ts. */
const ESTADOS = [
  { valor: 1, rotulo: 'OK', cor: '#34C759' },
  { valor: 0, rotulo: 'Falha', cor: '#FF3B30' },
  { valor: 2, rotulo: 'N/A', cor: '#8E8E93' },
]

export default function OrdemDeServicoCampo({ ordem, aoMudar, avisar }) {
  const id = ordem.id

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Checklist id={id} aoMudar={aoMudar} avisar={avisar} />
      <Fotos id={id} aoMudar={aoMudar} avisar={avisar} />
      <Itens id={id} aoMudar={aoMudar} avisar={avisar} />
      <Assinatura ordem={ordem} aoMudar={aoMudar} avisar={avisar} />
    </div>
  )
}

// ============================================================
// ITENS E PEÇAS
// ============================================================

const dinheiro = (v) =>
  `R$ ${Number(v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

/**
 * Peças e materiais gastos na ordem.
 *
 * `POST /service-orders/:id/items` existia desde o início e nenhuma tela a
 * alcançava — o custo real da instalação (chicote, fusível, sirene, hora
 * técnica) não tinha por onde ser lançado, e a OS só carregava o valor
 * cobrado. Sem os itens, "quanto essa instalação custou" não tem resposta.
 */
function Itens({ id, aoMudar, avisar }) {
  const [itens, setItens] = useState([])
  const [novo, setNovo] = useState({ descricao: '', quantidade: '1', valor: '' })
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get(`/service-orders/${id}`)
      setItens(data?.data?.items ?? [])
    } catch { /* o painel continua util sem a lista */ }
  }, [id])

  useEffect(() => { void carregar() }, [carregar])

  const total = itens.reduce((s, i) => s + Number(i.valor ?? 0) * Number(i.quantidade ?? 1), 0)

  async function adicionar(e) {
    e.preventDefault()
    if (!novo.descricao.trim()) { avisar('Descreva o item.'); return }
    setSalvando(true)
    try {
      await api.post(`/service-orders/${id}/items`, {
        descricao: novo.descricao.trim(),
        quantidade: Number(novo.quantidade) || 1,
        valor: novo.valor === '' ? 0 : Number(novo.valor),
      })
      setNovo({ descricao: '', quantidade: '1', valor: '' })
      await carregar()
      aoMudar?.()
    } catch (e2) {
      avisar(e2.response?.data?.message ?? 'Falha ao adicionar o item.')
    } finally { setSalvando(false) }
  }

  async function remover(item) {
    try {
      await api.delete(`/service-orders/${id}/items/${item.id}`)
      await carregar()
      aoMudar?.()
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Falha ao remover.')
    }
  }

  return (
    <Bloco titulo="Itens e peças" acao={
      <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
        {itens.length ? dinheiro(total) : '—'}
      </span>
    }>
      {itens.length === 0 && (
        <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: '0 0 12px' }}>
          Nada lançado. Sem os itens, o custo real da instalação não tem resposta.
        </p>
      )}

      {itens.map((i) => (
        <div key={i.id} style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
          gap: 12, padding: '8px 0', borderBottom: '1px solid var(--color-separator)',
        }}>
          <span style={{ fontSize: 14, flex: 1 }}>
            {i.descricao}
            {Number(i.quantidade ?? 1) !== 1 && (
              <span style={{ color: 'var(--color-text-secondary)' }}> × {i.quantidade}</span>
            )}
          </span>
          <span style={{ fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
            {dinheiro(Number(i.valor ?? 0) * Number(i.quantidade ?? 1))}
          </span>
          <button className="ios-btn" type="button" onClick={() => remover(i)}
            style={{ border: 'none', background: 'none', color: '#FF3B30', cursor: 'pointer' }}>
            Remover
          </button>
        </div>
      ))}

      <form onSubmit={adicionar} style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <input className="ios-input" style={{ flex: '2 1 180px' }} placeholder="Peça ou serviço"
          value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} />
        <input className="ios-input" style={{ flex: '0 1 80px' }} type="number" min="1" placeholder="Qtd"
          value={novo.quantidade} onChange={(e) => setNovo({ ...novo, quantidade: e.target.value })} />
        <input className="ios-input" style={{ flex: '0 1 110px' }} type="number" step="0.01" min="0" placeholder="Valor un."
          value={novo.valor} onChange={(e) => setNovo({ ...novo, valor: e.target.value })} />
        <button type="submit" className="ios-btn ios-btn-secondary" disabled={salvando}>
          {salvando ? '...' : 'Adicionar'}
        </button>
      </form>
    </Bloco>
  )
}

// ============================================================
// CHECK-LIST
// ============================================================

/**
 * As duas passagens do check-list.
 *
 * ANTES é a vistoria de chegada — o que já estava quebrado — e defende o
 * instalador. DEPOIS é a de saída, e é a única prova de que a instalação não
 * quebrou nada. O sistema compara as duas e aponta o item que regrediu.
 */
const MOMENTOS = [
  { valor: 'antes', rotulo: 'Antes', ajuda: 'O que já estava quebrado quando cheguei' },
  { valor: 'depois', rotulo: 'Depois', ajuda: 'O que continua funcionando quando saí' },
]

function Checklist({ id, aoMudar, avisar }) {
  const [forma, setForma] = useState('carro')
  const [itens, setItens] = useState([])
  /** Respostas POR MOMENTO: { antes: {...}, depois: {...} }. */
  const [porMomento, setPorMomento] = useState({ antes: {}, depois: {} })
  const [momento, setMomento] = useState('antes')
  const [piorou, setPiorou] = useState([])
  const [salvando, setSalvando] = useState(false)

  const respostas = porMomento[momento] ?? {}
  const setRespostas = (fn) => setPorMomento((p) => ({
    ...p, [momento]: typeof fn === 'function' ? fn(p[momento] ?? {}) : fn,
  }))

  const carregar = useCallback(async (formaPedida) => {
    try {
      const { data } = await api.get(`/service-orders/${id}/checklist-modelo`, {
        params: formaPedida ? { forma: formaPedida } : undefined,
      })
      setForma(data.data.forma)
      setItens(data.data.itens)
      if (formaPedida) {
        // Trocar de modelo zera as respostas: as chaves de carro e de moto são
        // diferentes, e aproveitar as antigas guardaria resposta de item que o
        // novo modelo nem tem. Zera AS DUAS passagens, pelo mesmo motivo.
        setPorMomento({ antes: {}, depois: {} })
        return
      }
      // Respostas já gravadas voltam para a tela — quem reabre a OS precisa ver
      // o que já foi respondido, não uma lista em branco.
      const detalhe = await api.get(`/service-orders/${id}`)
      const gravadas = { antes: {}, depois: {} }
      for (const linha of detalhe.data?.data?.checklists ?? []) {
        const m = linha.momento === 'depois' ? 'depois' : 'antes'
        if (linha.chave) gravadas[m][linha.chave] = linha.status
      }
      setPorMomento(gravadas)
      setPiorou(detalhe.data?.data?.comparacao?.piorou ?? [])
    } catch {
      avisar('Não foi possível carregar o checklist.')
    }
  }, [id, avisar])

  useEffect(() => { void carregar() }, [carregar])

  const respondidos = itens.filter((i) => respostas[i.chave] !== undefined).length

  async function salvar() {
    const lista = itens
      .filter((i) => respostas[i.chave] !== undefined)
      .map((i) => ({ chave: i.chave, status: respostas[i.chave] }))
    if (!lista.length) { avisar('Responda ao menos um item.'); return }
    setSalvando(true)
    try {
      await api.post(`/service-orders/${id}/checklist`, { forma, momento, respostas: lista })
      avisar(momento === 'depois' ? 'Check-list DEPOIS salvo.' : 'Check-list ANTES salvo.')
      aoMudar?.()
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Falha ao salvar o checklist.')
    } finally { setSalvando(false) }
  }

  /** Responde todos de uma vez. O caso comum é um veículo sem nenhuma avaria. */
  function marcarTodos(valor) {
    const todos = {}
    for (const i of itens) todos[i.chave] = valor
    setRespostas(todos)
  }

  let grupoAnterior = null

  return (
    <Bloco titulo="Check-list da instalação" acao={
      <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
        {respondidos} de {itens.length}
      </span>
    }>
      {/* A passagem vem PRIMEIRO e ocupa a largura toda: é a escolha que muda
          o significado de tudo abaixo, e responder a lista achando que está no
          antes quando está no depois é o erro caro desta tela. */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
        {MOMENTOS.map((m) => {
          const ativo = momento === m.valor
          const preenchidos = Object.keys(porMomento[m.valor] ?? {}).length
          return (
            <button key={m.valor} type="button"
              className={`ios-btn ${ativo ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
              style={{ flex: 1, fontWeight: 600 }}
              onClick={() => setMomento(m.valor)}>
              {m.rotulo}{preenchidos > 0 ? ` · ${preenchidos}` : ''}
            </button>
          )
        })}
      </div>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
        {MOMENTOS.find((m) => m.valor === momento)?.ajuda}
      </div>

      {/* A lista curta que alguém realmente lê: o que funcionava e parou. Sem
          ela, conferir 21 pares a olho é o que ninguém faz. */}
      {piorou.length > 0 && (
        <div style={{
          border: '1px solid var(--color-red)', borderRadius: 10, padding: '10px 12px',
          marginBottom: 12, fontSize: 13,
        }}>
          <strong style={{ color: 'var(--color-red)' }}>
            {piorou.length === 1
              ? '1 item funcionava antes e não funciona depois'
              : `${piorou.length} itens funcionavam antes e não funcionam depois`}
          </strong>
          <div style={{ marginTop: 6, color: 'var(--color-text-secondary)' }}>
            {piorou.map((i) => i.item).join(' · ')}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {['carro', 'moto'].map((f) => (
          <button key={f} type="button"
            className={`ios-btn ${forma === f ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
            
            onClick={() => { if (f !== forma) void carregar(f) }}>
            {f === 'carro' ? 'Carro' : 'Moto'}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" className="ios-btn ios-btn-secondary"
          
          onClick={() => marcarTodos(1)}>Tudo OK</button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {itens.map((item) => {
          const cabecalho = item.grupo !== grupoAnterior ? item.grupo : null
          grupoAnterior = item.grupo
          return (
            <div key={item.chave}>
              {cabecalho && (
                <div style={{
                  fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                  textTransform: 'uppercase', color: 'var(--color-text-secondary)',
                  marginTop: 14, marginBottom: 4,
                }}>{cabecalho}</div>
              )}
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
                gap: 12, padding: '7px 0',
                borderBottom: '1px solid var(--color-separator)',
              }}>
                <span style={{ fontSize: 14 }}>{item.rotulo}</span>
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  {ESTADOS.map((e) => {
                    const ativo = respostas[item.chave] === e.valor
                    return (
                      <button className="ios-btn" key={e.valor} type="button"
                        onClick={() => setRespostas((p) => ({ ...p, [item.chave]: e.valor }))}
                        style={{ minWidth: 52, fontWeight: 600,
                          borderRadius: 8, cursor: 'pointer',
                          border: `1px solid ${ativo ? e.cor : 'var(--color-separator)'}`,
                          background: ativo ? e.cor : 'transparent',
                          color: ativo ? '#FFF' : 'var(--color-text-secondary)' }}>{e.rotulo}</button>
                    )
                  })}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <button type="button" className="ios-btn ios-btn-primary"
        style={{ marginTop: 14 }} disabled={salvando} onClick={salvar}>
        {salvando ? 'Salvando...' : `Salvar check-list ${momento === 'depois' ? 'DEPOIS' : 'ANTES'}`}
      </button>

      <TesteDeTransmissao id={id} aoMudar={aoMudar} />
    </Bloco>
  )
}

// ============================================================
// O RASTREADOR ESTÁ TRANSMITINDO?
// ============================================================

/**
 * Como cada resultado é pintado.
 *
 * ─── Três cores, e não duas ──────────────────────────────────────────
 *
 * Vermelho é reprovação MEDIDA: o aparelho está na plataforma e está calado.
 * Âmbar é "não deu para medir" — a empresa é manual, a placa não tem par lá,
 * a plataforma não respondeu. Pintar isso de vermelho mandaria o técnico
 * desmontar o painel do carro por causa de um servidor fora do ar; pintar de
 * verde encerraria a instalação de um aparelho mudo. As duas cores erradas
 * custam caro, em direções opostas.
 *
 * É a mesma separação que o backend faz em `transmissao.ts`, onde
 * `transmitindo` é `true | false | null` — aqui ela só ganha cor.
 */
const CORES_DA_TRANSMISSAO = {
  transmitindo:            { cor: '#34C759', rotulo: 'Transmitindo' },
  sem_posicao:             { cor: '#FF3B30', rotulo: 'Sem posição' },
  posicao_antiga:          { cor: '#FF3B30', rotulo: 'Posição antiga' },
  sem_montagem:            { cor: '#FF9500', rotulo: 'Falta montar' },
  sem_veiculo:             { cor: '#FF9500', rotulo: 'Sem placa' },
  sem_vinculo:             { cor: '#FF9500', rotulo: 'Sem par na plataforma' },
  sem_plataforma:          { cor: '#8E8E93', rotulo: 'Modo manual' },
  plataforma_indisponivel: { cor: '#FF9500', rotulo: 'Plataforma fora do ar' },
}

/**
 * A SEGUNDA pergunta: transmitindo, sim — mas DE ONDE?
 *
 * ─── O erro que o verde não pega ─────────────────────────────────────
 *
 * IMEI trocado na montagem (um dígito, ou o aparelho de cima da caixa) faz a
 * montagem apontar para um rastreador que está em outro carro, ou na
 * prateleira do escritório. Esse aparelho está ligado, então reporta posição,
 * então "Transmitindo" aparece em verde e a instalação é encerrada. O cliente
 * descobre semanas depois, abrindo o mapa e vendo o carro de outra pessoa.
 *
 * A única pista em campo é que a posição reportada não fica onde o técnico
 * está. Por isso a divergência é VERMELHA mesmo com a transmissão verde — é o
 * único aviso que existe antes de a fatura sair.
 *
 * `sem_referencia` é âmbar e diz o que fazer: a comparação precisa de uma
 * coordenada do atendimento, e ela vem da foto ou da assinatura.
 */
const CORES_DO_LOCAL = {
  confere:        { cor: '#34C759', rotulo: 'Local confere' },
  divergente:     { cor: '#FF3B30', rotulo: 'Local divergente' },
  sem_referencia: { cor: '#FF9500', rotulo: 'Sem referência para comparar' },
  sem_coordenada: { cor: '#8E8E93', rotulo: 'Posição sem GPS' },
}

/** "180 m" / "2,4 km" — a mesma regra de `core/distancia.ts`, no navegador. */
function distanciaEmTexto(metros) {
  if (metros === null || metros === undefined) return null
  return metros < 1000 ? `${metros} m` : `${(metros / 1000).toFixed(1).replace('.', ',')} km`
}

/**
 * O texto do veredito do local.
 *
 * Escrito aqui, e não recebido pronto, porque este quadro também aparece na
 * releitura da ordem — quando só existem o status e a distância gravados.
 */
function textoDoLocal(local) {
  const quanto = distanciaEmTexto(local.distancia_m)
  if (local.status === 'confere') {
    return quanto
      ? `A posição reportada fica a ${quanto} do local do atendimento.`
      : 'A posição reportada fica no local do atendimento.'
  }
  if (local.status === 'divergente') {
    return `A posição reportada fica a ${quanto ?? 'muita distância'} do local do atendimento. `
      + 'Confira se o IMEI montado é o do aparelho que está neste veículo — '
      + 'rastreador de outro carro também responde "transmitindo".'
  }
  if (local.status === 'sem_referencia') {
    return 'Falta uma coordenada do atendimento para comparar. Tire a foto da instalação '
      + '(ou colha a assinatura) com o GPS do celular ligado e confira de novo.'
  }
  return 'A posição veio sem coordenada utilizável, então não há como conferir o local.'
}

/**
 * As três linhas de estado do aparelho: ignição, corte de motor e suspensão.
 *
 * ─── Por que "Não informado" é uma resposta, e não uma linha escondida ─
 *
 * Quem confere uma instalação precisa saber a diferença entre "o aparelho
 * disse que o motor está liberado" e "este aparelho não sabe responder isso".
 * A primeira é medição; a segunda é limitação do equipamento, e o vendedor
 * precisa conhecê-la antes de prometer bloqueio ao cliente. Omitindo a linha,
 * as duas viram a mesma coisa: silêncio.
 *
 * ─── Por que os DOIS bloqueios aparecem separados ─────────────────────
 *
 * `bloqueio_motor` para o carro; `suspensao_rastreamento` corta o serviço de
 * quem não pagou e não para nada. Um rótulo único "Bloqueado" faria alguém
 * mandar guincho para um veículo que está rodando — ou garantir ao cliente que
 * o carro está livre com o motor cortado.
 *
 * ─── Sobre a cópia ────────────────────────────────────────────────────
 *
 * A MESMA regra existe em `mobile/src/lib/transmissao.ts` (`estadoEmLinhas`),
 * que é a versão com teste — o app não tem suíte, então a regra dele mora onde
 * a suíte do backend alcança. Aqui ela está repetida porque o navegador não
 * importa código do React Native. Ao mudar rótulo, cor ou regra, mude NOS DOIS:
 * uma divergência aqui aparece como "o painel diz uma coisa e o app diz outra".
 */
function LinhasDeEstado({ r }) {
  // Sem `id_na_plataforma` a plataforma nem chegou a ser consultada ("falta
  // montar", "modo manual"): três linhas de "Não informado" diriam que o
  // aparelho não respondeu, quando na verdade ninguém perguntou.
  if (!r?.id_na_plataforma) return null

  const naoInformado = { valor: 'Não informado', cor: 'var(--color-text-tertiary)', atencao: false }
  const linhas = [
    r.ignicao === 1 ? { rotulo: 'Ignição', valor: 'Ligada', cor: '#34C759', atencao: false }
      : r.ignicao === 0 ? { rotulo: 'Ignição', valor: 'Desligada', cor: 'var(--color-text-secondary)', atencao: false }
      : { rotulo: 'Ignição', ...naoInformado },
    r.bloqueio_motor === true ? { rotulo: 'Motor', valor: 'BLOQUEADO', cor: '#FF9500', atencao: true }
      : r.bloqueio_motor === false ? { rotulo: 'Motor', valor: 'Liberado', cor: 'var(--color-text-secondary)', atencao: false }
      : { rotulo: 'Motor', ...naoInformado },
    r.suspensao_rastreamento?.suspenso === true ? { rotulo: 'Rastreamento', valor: 'SUSPENSO', cor: '#FF9500', atencao: true }
      : r.suspensao_rastreamento?.suspenso === false ? { rotulo: 'Rastreamento', valor: 'Ativo', cor: 'var(--color-text-secondary)', atencao: false }
      : { rotulo: 'Rastreamento', ...naoInformado },
  ]

  const loc = r.localizacao
  return (
    <div style={{
      marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--color-separator)',
    }}>
      {linhas.map((l) => (
        <div key={l.rotulo} style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          gap: 12, padding: '3px 0',
        }}>
          <span style={{
            fontSize: 11, fontWeight: 700, letterSpacing: 0.4,
            textTransform: 'uppercase', color: 'var(--color-text-secondary)',
          }}>{l.rotulo}</span>
          <span style={{ fontSize: 13, fontWeight: l.atencao ? 700 : 600, color: l.cor }}>
            {l.valor}
          </span>
        </div>
      ))}

      {loc && (
        <div style={{ marginTop: 8 }}>
          <div style={{
            fontSize: 11, fontWeight: 700, letterSpacing: 0.4,
            textTransform: 'uppercase', color: 'var(--color-text-secondary)',
          }}>Localização</div>
          {loc.endereco && <div style={{ fontSize: 13, marginTop: 2 }}>{loc.endereco}</div>}
          <div style={{ fontSize: 12, marginTop: 2, color: 'var(--color-text-secondary)' }}>
            {loc.latitude.toFixed(5).replace('.', ',')}, {loc.longitude.toFixed(5).replace('.', ',')}
            {loc.precisao_m != null && ` · ±${loc.precisao_m} m`}
            {loc.velocidade_kmh != null && ` · ${loc.velocidade_kmh} km/h`}
          </div>
          {/* A URL leva PONTO decimal sempre: a vírgula que a tela mostra é
              formatação, e mandá-la no link quebraria o mapa. */}
          <a href={`https://maps.google.com/?q=${loc.latitude},${loc.longitude}`}
            target="_blank" rel="noreferrer"
            className="ios-btn ios-btn-secondary"
            style={{ display: 'inline-block', marginTop: 8, padding: '6px 12px', fontSize: 13 }}>
            Abrir no mapa
          </a>
        </div>
      )}
    </div>
  )
}

function LinhaDoLocal({ local }) {
  // `nao_medido` não vira quadro: sem posição na plataforma não há o que
  // comparar, e a linha de cima já explicou o porquê. Repetir aqui só
  // encheria a tela de aviso que não pede ação nenhuma.
  const visual = CORES_DO_LOCAL[local?.status]
  if (!visual) return null

  return (
    <div style={{
      marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--color-separator)',
      display: 'flex', gap: 8, alignItems: 'flex-start',
    }}>
      <span style={{
        width: 10, height: 10, borderRadius: 5, background: visual.cor,
        flexShrink: 0, marginTop: 4,
      }} />
      <div style={{ minWidth: 0 }}>
        <strong style={{ fontSize: 12, color: visual.cor }}>{visual.rotulo}</strong>
        <div style={{ fontSize: 12, marginTop: 2, lineHeight: 1.45 }}>{textoDoLocal(local)}</div>
      </div>
    </div>
  )
}

/**
 * O único item do check-list que a MÁQUINA responde.
 *
 * Os outros 21 são o técnico olhando para o farol e para a seta; este é a
 * plataforma de rastreamento dizendo se o aparelho recém-instalado falou. Por
 * isso ele fica no fim do bloco, e não no meio da lista: só faz sentido
 * DEPOIS que o conjunto foi montado, e perguntar antes disso responde sempre
 * "falta montar".
 */
function TesteDeTransmissao({ id, aoMudar }) {
  const [resultado, setResultado] = useState(null)
  const [conferindo, setConferindo] = useState(false)

  // O último resultado gravado volta do detalhe da OS: quem reabre a ordem
  // precisa ver o que já foi medido, e não um quadro em branco que convida a
  // gastar outra chamada na plataforma.
  useEffect(() => {
    let vivo = true
    api.get(`/service-orders/${id}`).then(({ data }) => {
      const o = data?.data
      if (!vivo || !o?.transmissao_status) return
      setResultado({
        status: o.transmissao_status,
        mensagem: o.transmissao_detalhe,
        medido_em: o.transmissao_em,
        // O veredito do LOCAL volta reduzido: o banco guarda status e
        // distância, não a frase. Por isso `LinhaDoLocal` sabe escrever o
        // texto sozinha a partir dos dois — se ela dependesse da mensagem do
        // backend, reabrir a ordem mostraria o quadro do local em branco
        // justamente na consulta que não gasta chamada à plataforma.
        local: o.transmissao_local_status
          ? { status: o.transmissao_local_status, distancia_m: o.transmissao_distancia_m }
          : null,
      })
    }).catch(() => { /* o bloco continua útil sem o histórico */ })
    return () => { vivo = false }
  }, [id])

  async function conferir() {
    setConferindo(true)
    try {
      const { data } = await api.post(`/service-orders/${id}/transmissao`)
      setResultado(data?.data ?? null)
      aoMudar?.()
    } catch (e) {
      // A rota responde 200 mesmo com o rastreador mudo — cair aqui é a rede
      // do celular ou a sessão, e NÃO um veredito sobre o equipamento. Dizer
      // "não transmite" neste ponto seria inventar uma medição que não houve.
      setResultado({
        status: 'plataforma_indisponivel',
        mensagem: e.response?.data?.message
          ?? 'Não foi possível conferir agora. Isto não diz nada sobre o rastreador — tente de novo.',
        medido_em: new Date().toISOString(),
      })
    } finally { setConferindo(false) }
  }

  const visual = CORES_DA_TRANSMISSAO[resultado?.status] ?? null
  // A MOLDURA segue o pior dos dois vereditos. Aparelho falando em verde com o
  // local divergente é o caso perigoso — provavelmente é o rastreador de outro
  // carro —, e um quadro verde com um aviso vermelho pequeno dentro é lido como
  // aprovado por quem está com pressa no sol.
  const corDaMoldura = resultado?.local?.status === 'divergente' ? '#FF3B30' : visual?.cor

  return (
    <div style={{
      marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--color-separator)',
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, flexWrap: 'wrap',
      }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>O rastreador está transmitindo?</div>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
            Confira depois de montar o conjunto, antes de sair do local. Também
            confere se a posição vem do local da instalação.
          </div>
        </div>
        <button type="button" className="ios-btn ios-btn-secondary"
          style={{ flexShrink: 0 }}
          disabled={conferindo} onClick={conferir}>
          {conferindo ? 'Consultando...' : 'Conferir agora'}
        </button>
      </div>

      {visual && (
        <div style={{
          marginTop: 12, padding: '10px 12px', borderRadius: 10,
          border: `1px solid ${corDaMoldura}`,
          background: `color-mix(in srgb, ${corDaMoldura} 10%, transparent)`,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              width: 10, height: 10, borderRadius: 5, background: visual.cor, flexShrink: 0,
            }} />
            <strong style={{ fontSize: 13, color: visual.cor }}>{visual.rotulo}</strong>
            {resultado.medido_em && (
              <span style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginLeft: 'auto' }}>
                {new Date(resultado.medido_em).toLocaleString('pt-BR')}
              </span>
            )}
          </div>
          <div style={{ fontSize: 13, marginTop: 6, lineHeight: 1.45 }}>{resultado.mensagem}</div>
          <LinhasDeEstado r={resultado} />
          <LinhaDoLocal local={resultado.local} />
        </div>
      )}
    </div>
  )
}

// ============================================================
// FOTOS
// ============================================================

function Fotos({ id, aoMudar, avisar }) {
  const [fotos, setFotos] = useState([])
  const [enviando, setEnviando] = useState(false)
  /* A foto ampliada: o object URL que a miniatura JA carregou, e nao uma
     segunda requisicao — a imagem ja esta na memoria do navegador. */
  const [ampliada, setAmpliada] = useState(null)
  /**
   * O momento que as PRÓXIMAS fotos recebem. Vazio = sem classificar, e é o
   * padrão de propósito: o técnico também fotografa a nota fiscal e o chassi,
   * que não são nem antes nem depois. Rótulo forçado seria pior que rótulo
   * ausente.
   */
  const [momentoFoto, setMomentoFoto] = useState('')
  const entrada = useRef(null)

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get(`/service-orders/${id}`)
      setFotos(data?.data?.photos ?? [])
    } catch { /* o painel continua util sem a lista */ }
  }, [id])

  useEffect(() => { void carregar() }, [carregar])

  async function enviar(arquivos) {
    if (!arquivos?.length) return
    setEnviando(true)
    try {
      // Uma por vez: a rota aceita um arquivo por chamada (`files: 1`), e mandar
      // tudo junto faria o servidor ler N imagens na memória para usar uma.
      for (const arquivo of arquivos) {
        const corpo = new FormData()
        corpo.append('file', arquivo)
        if (momentoFoto) corpo.append('momento', momentoFoto)
        await api.post(`/service-orders/${id}/photos`, corpo, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      }
      avisar(arquivos.length > 1 ? `${arquivos.length} fotos enviadas.` : 'Foto enviada.')
      await carregar()
      aoMudar?.()
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Falha ao enviar a foto.')
    } finally {
      setEnviando(false)
      if (entrada.current) entrada.current.value = ''
    }
  }

  async function remover(foto) {
    try {
      await api.delete(`/service-orders/${id}/photos/${foto.id}`)
      await carregar()
      aoMudar?.()
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Falha ao remover.')
    }
  }

  return (
    <Bloco titulo="Fotos da instalação" acao={
      <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{fotos.length}</span>
    }>
      {/* A classificação vem ANTES dos botões porque vale para o que for
          enviado a seguir — escolhida depois, não teria como ser aplicada. */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Marcar como</span>
        {[
          { valor: '', rotulo: 'Sem marcar' },
          { valor: 'antes', rotulo: 'Antes' },
          { valor: 'depois', rotulo: 'Depois' },
        ].map((m) => (
          <button key={m.valor || 'nenhum'} type="button"
            className={`ios-btn ${momentoFoto === m.valor ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
            
            onClick={() => setMomentoFoto(m.valor)}>{m.rotulo}</button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <label className="ios-btn ios-btn-secondary" style={{ cursor: 'pointer', margin: 0 }}>
          {enviando ? 'Enviando...' : 'Escolher arquivo'}
          <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp" multiple
            style={{ display: 'none' }} disabled={enviando}
            onChange={(e) => void enviar(Array.from(e.target.files ?? []))} />
        </label>
        {/*
          `capture` faz o celular abrir a câmera direto em vez da galeria. No
          computador o atributo é ignorado e o campo continua sendo um seletor
          de arquivo comum — por isso os dois botões convivem.
        */}
        <label className="ios-btn ios-btn-secondary" style={{ cursor: 'pointer', margin: 0 }}>
          Tirar foto
          <input type="file" accept="image/*" capture="environment"
            style={{ display: 'none' }} disabled={enviando}
            onChange={(e) => void enviar(Array.from(e.target.files ?? []))} />
        </label>
      </div>

      {fotos.length === 0 && (
        <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: 0 }}>
          Nenhuma foto. Em disputa com o cliente, a foto é a prova da instalação.
        </p>
      )}

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {fotos.map((f) => (
          <Miniatura key={f.id} url={`/service-orders/${id}/photos/${f.id}`}
            descricao={f.descricao} momento={f.momento} onRemover={() => remover(f)}
            aoAmpliar={(src) => setAmpliada({
              src,
              legenda: [f.momento, f.descricao].filter(Boolean).join(' · '),
            })} />
        ))}
      </div>

      {ampliada && (
        <VisorDeImagem src={ampliada.src} legenda={ampliada.legenda}
          aoFechar={() => setAmpliada(null)} />
      )}
    </Bloco>
  )
}

/**
 * A imagem vem por `fetch` autenticado e vira object URL.
 *
 * Sem revogar no desmonte, cada abertura do painel deixa o blob preso na
 * memória do navegador até a aba fechar — e o técnico abre dezenas de OS por dia.
 */
/**
 * Imagem servida pela API, buscada com o cabecalho de autenticacao.
 *
 * `<img src="/api/...">` nao manda o Bearer, e a API recusa — por isso a
 * imagem vem por `fetch` e vira object URL, revogada no desmonte. E a mesma
 * mecanica da `Miniatura`, extraida para servir tambem a assinatura.
 */
export function ImagemDaApi({ url, alt, altura = 160, children, aoAmpliar }) {
  const [src, setSrc] = useState(null)
  const [erro, setErro] = useState(false)

  useEffect(() => {
    let objectUrl = null
    let cancelado = false
    api.get(url, { responseType: 'blob' })
      .then(({ data }) => {
        if (cancelado) return
        objectUrl = URL.createObjectURL(data)
        setSrc(objectUrl)
      })
      .catch(() => { if (!cancelado) setErro(true) })
    return () => {
      cancelado = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url])

  if (erro) {
    return (
      <div style={{
        height: altura, borderRadius: 10, border: '1px dashed var(--color-separator)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 13, color: 'var(--color-text-secondary)',
      }}>Imagem indisponível</div>
    )
  }
  if (!src) {
    return (
      <div style={{
        height: altura, borderRadius: 10, background: 'var(--color-surface-secondary)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 13, color: 'var(--color-text-secondary)',
      }}>Carregando...</div>
    )
  }
  return (
    <div style={{ position: 'relative' }}>
      {/* Com `aoAmpliar`, a imagem vira BOTAO: clicar abre o visor em tela
          cheia. O `role`/`tabIndex`/`onKeyDown` entram junto porque uma imagem
          que responde a clique e nao responde a Enter e um controle que so
          existe para quem usa mouse. Sem `aoAmpliar` nada muda — e o caso da
          assinatura dentro do painel de campo, que nao precisa ampliar. */}
      <img src={src} alt={alt}
        onClick={aoAmpliar ? () => aoAmpliar(src) : undefined}
        onKeyDown={aoAmpliar ? (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoAmpliar(src) }
        } : undefined}
        role={aoAmpliar ? 'button' : undefined}
        tabIndex={aoAmpliar ? 0 : undefined}
        title={aoAmpliar ? 'Clique para ver em tamanho real' : undefined}
        style={{
          width: '100%', height: altura, objectFit: 'contain', display: 'block',
          borderRadius: 10, border: '1px solid var(--color-separator)', background: '#FFFFFF',
          cursor: aoAmpliar ? 'zoom-in' : undefined,
        }} />
      {children}
    </div>
  )
}

function Miniatura({ url, descricao, momento, onRemover, aoAmpliar }) {
  const [src, setSrc] = useState(null)
  const [erro, setErro] = useState(false)

  useEffect(() => {
    let objectUrl = null
    let cancelado = false
    api.get(url, { responseType: 'blob' })
      .then(({ data }) => {
        if (cancelado) return
        objectUrl = URL.createObjectURL(data)
        setSrc(objectUrl)
      })
      .catch(() => { if (!cancelado) setErro(true) })
    return () => {
      cancelado = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url])

  return (
    <figure style={{ margin: 0, width: 120 }}>
      <div style={{
        width: 120, height: 120, borderRadius: 10, overflow: 'hidden',
        background: 'var(--color-surface-secondary)', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
      }}>
        {/* A miniatura e cortada (`objectFit: cover`) para a grade ficar
            alinhada — ou seja, ela NAO mostra a foto inteira. Clicar abre o
            original, que e o que prova o estado do veiculo. */}
        {src
          ? <img src={src} alt={descricao || 'Foto da instalação'}
              onClick={() => aoAmpliar?.(src)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoAmpliar?.(src) }
              }}
              role="button" tabIndex={0} title="Clique para ver em tamanho real"
              style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'zoom-in' }} />
          : <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              {erro ? 'indisponível' : '...'}
            </span>}
      </div>
      <figcaption style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 4 }}>
        {/* O momento aparece na miniatura porque é o que separa "o painel já
            estava amassado" de "eu amassei": sem o rótulo visível, as duas
            fotos são a mesma imagem de um painel amassado. */}
        {momento && (
          <span style={{
            display: 'inline-block', marginRight: 4, padding: '1px 6px', borderRadius: 6,
            fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
            background: 'var(--color-surface-secondary)',
          }}>{momento}</span>
        )}
        {descricao || (momento ? '' : ' ')}
      </figcaption>
      <button className="ios-btn" type="button" onClick={onRemover}
        style={{ border: 'none', background: 'none', color: '#FF3B30', cursor: 'pointer' }}>Remover</button>
    </figure>
  )
}

// ============================================================
// ASSINATURA
// ============================================================

/**
 * Assinatura desenhada, e não digitada.
 *
 * O aplicativo do técnico pedia ao cliente DIGITAR o nome e guardava o texto na
 * coluna `assinatura`. Nome digitado por quem está segurando o celular do
 * técnico não prova nada.
 */
function Assinatura({ ordem, aoMudar, avisar }) {
  const canvas = useRef(null)
  const desenhando = useRef(false)
  const temTraco = useRef(false)
  const [nome, setNome] = useState(ordem.assinatura_nome ?? '')
  const [salvando, setSalvando] = useState(false)
  const [existente, setExistente] = useState(ordem.assinatura ?? null)
  /**
   * A ASSINATURA SALVA PRECISA APARECER — e nao aparecia.
   *
   * Ate 06/10/2026 este bloco so tinha o quadro EM BRANCO para desenhar.
   * Quem abria a ordem depois — a gestao, a auditoria, o proprio tecnico no
   * dia seguinte — via um retangulo vazio e concluia que a assinatura nao
   * tinha sido salva. Ela estava salva: o arquivo existe
   * (`/uploads/ordens/...png`) e a API o entrega em
   * `GET /service-orders/:id/assinatura`. Era so ninguem pedir.
   *
   * `desenhando` separa os dois modos: com assinatura, mostra o desenho; o
   * botao "Substituir assinatura" e que traz o quadro de volta.
   */
  const [redesenhando, setRedesenhando] = useState(false)
  const mostrandoSalva = !!existente && !redesenhando

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    // O canvas é redimensionado para a densidade da tela: sem isso o traço sai
    // borrado no celular, que é onde a assinatura é colhida.
    const escala = window.devicePixelRatio || 1
    const largura = c.clientWidth
    c.width = largura * escala
    c.height = 160 * escala
    const ctx = c.getContext('2d')
    ctx.scale(escala, escala)
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111'
    // `mostrandoSalva` nas dependencias: o quadro so existe no DOM quando
    // ninguem esta vendo a assinatura salva, entao ele precisa ser medido de
    // novo toda vez que volta — sem isso, o traco sairia borrado ou fora do
    // lugar depois de clicar em "Substituir assinatura".
  }, [mostrandoSalva])

  function ponto(evento) {
    const r = canvas.current.getBoundingClientRect()
    return { x: evento.clientX - r.left, y: evento.clientY - r.top }
  }

  function comecar(evento) {
    evento.preventDefault()
    canvas.current.setPointerCapture(evento.pointerId)
    const ctx = canvas.current.getContext('2d')
    const p = ponto(evento)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    desenhando.current = true
  }

  function mover(evento) {
    if (!desenhando.current) return
    evento.preventDefault()
    const ctx = canvas.current.getContext('2d')
    const p = ponto(evento)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    temTraco.current = true
  }

  function terminar() { desenhando.current = false }

  function limpar() {
    const c = canvas.current
    c.getContext('2d').clearRect(0, 0, c.width, c.height)
    temTraco.current = false
  }

  async function salvar() {
    if (!temTraco.current) { avisar('Peça ao cliente para assinar no quadro.'); return }
    setSalvando(true)
    try {
      // Fundo branco por baixo do traço: o canvas é transparente, e um PNG
      // transparente aberto num visualizador de fundo escuro fica ilegível —
      // justamente no dia em que a assinatura precisar ser mostrada.
      const c = canvas.current
      const plano = document.createElement('canvas')
      plano.width = c.width
      plano.height = c.height
      const ctx = plano.getContext('2d')
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, plano.width, plano.height)
      ctx.drawImage(c, 0, 0)

      const { data } = await api.post(`/service-orders/${ordem.id}/assinatura`, {
        imagem: plano.toDataURL('image/png'),
        nome: nome || undefined,
      })
      setExistente(data?.data?.assinatura ?? '1')
      setRedesenhando(false)
      avisar('Assinatura registrada.')
      aoMudar?.()
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Falha ao registrar a assinatura.')
    } finally { setSalvando(false) }
  }

  return (
    <Bloco titulo="Assinatura do cliente" acao={
      existente
        ? <span className="ios-badge ios-badge-green">assinada</span>
        : <span className="ios-badge ios-badge-gray">pendente</span>
    }>
      <input className="ios-input" placeholder="Nome de quem assinou"
        value={nome} onChange={(e) => setNome(e.target.value)}
        style={{ marginBottom: 10 }} />

      {mostrandoSalva ? (
        <ImagemDaApi url={`/service-orders/${ordem.id}/assinatura`}
          alt={`Assinatura de ${ordem.assinatura_nome || 'quem recebeu'}`} />
      ) : (
        <canvas ref={canvas}
          onPointerDown={comecar} onPointerMove={mover}
          onPointerUp={terminar} onPointerLeave={terminar}
          style={{
            width: '100%', height: 160, borderRadius: 10,
            border: '1px dashed var(--color-separator)', background: '#FFFFFF',
            touchAction: 'none', cursor: 'crosshair', display: 'block',
          }} />
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        {mostrandoSalva ? (
          <button type="button" className="ios-btn ios-btn-secondary"
            onClick={() => setRedesenhando(true)}>
            Substituir assinatura
          </button>
        ) : (
          <>
            <button type="button" className="ios-btn ios-btn-primary"
              disabled={salvando} onClick={salvar}>
              {salvando ? 'Salvando...' : 'Salvar assinatura'}
            </button>
            <button type="button" className="ios-btn ios-btn-secondary" onClick={limpar}>
              Limpar
            </button>
            {existente && (
              <button type="button" className="ios-btn ios-btn-secondary"
                onClick={() => setRedesenhando(false)}>
                Cancelar
              </button>
            )}
          </>
        )}
      </div>
    </Bloco>
  )
}

// ============================================================

function Bloco({ titulo, acao, children }) {
  return (
    <section className="ios-card" style={{ padding: 16 }}>
      <header style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, marginBottom: 12,
      }}>
        <h3 style={{
          margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '.06em',
          textTransform: 'uppercase', color: 'var(--color-text-secondary)',
        }}>{titulo}</h3>
        {acao}
      </header>
      {children}
    </section>
  )
}
