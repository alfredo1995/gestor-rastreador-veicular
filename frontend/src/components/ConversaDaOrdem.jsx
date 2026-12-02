/**
 * A CONVERSA DA ORDEM — o técnico escreve, o escritório responde.
 *
 * ─── O defeito que originou ───────────────────────────────────────────
 *
 * Pedido do dono em 06/10/2026: "tanto na vistoria quanto na conta de técnico,
 * ambos editam a MESMA mensagem. A intenção é o técnico mandar a mensagem dele,
 * e o auditor, admin, supervisor verem a mensagem e conseguirem responder."
 *
 * O que havia era UMA caixa de texto (`observacoes`) com duas pessoas digitando
 * dentro. Não era falta de recurso: era perda de dado em silêncio — o técnico
 * escrevia "aguardando a peça", o escritório abria o mesmo campo e escrevia a
 * resposta por cima, e o recado do técnico sumia sem ninguém ficar sabendo.
 *
 * ─── Por que balão, e não lista ───────────────────────────────────────
 *
 * Porque o que se procura aqui é DE QUEM é o recado, antes do texto. O balão do
 * técnico fica à esquerda e claro; o do escritório à direita e azul. É a mesma
 * leitura de qualquer aplicativo de mensagem, e quem usa não precisa aprender
 * nada. O lado sai do perfil de QUEM ESCREVEU (`do_tecnico`, decidido no
 * servidor) e não do perfil de quem está lendo: a mesma conversa tem de contar
 * a mesma história para o técnico e para o auditor. Quem está lendo se reconhece
 * pelo "(você)" ao lado do próprio nome — isso não move o balão de lado.
 *
 * O envio é otimista no desenho e pessimista no dado: a caixa só é limpa depois
 * do 200. Recado é combinação de trabalho — perder o texto digitado porque a
 * rede caiu no meio do pátio seria o pior desfecho possível.
 *
 * ─── O que mudou em 07/10/2026, e por quê ─────────────────────────────
 *
 * Pedido do dono, sobre esta tela: "melhorar o visual desse modal da conversa,
 * aplica um melhor UI/UX para a experiência do usuário ser mais intuitiva".
 * Com a agenda semeada (219 recados em 77 ordens da empresa de teste), o que
 * antes era uma caixa com três balões ficou com dez, e cinco coisas passaram a
 * atrapalhar de verdade:
 *
 *   · SEM SEPARADOR DE DIA. Dez recados seguidos, cada um com "06/10 14:32"
 *     embaixo, e nada dizendo onde a quarta-feira termina. A data virou faixa
 *     ("Hoje", "Ontem", "qui, 09/10") e o balão passou a mostrar só a HORA, que
 *     é o que se procura dentro de um dia.
 *   · AUTOR REPETIDO. Três recados seguidos da mesma pessoa repetiam o nome
 *     três vezes; agora recados seguidos do mesmo autor num intervalo curto
 *     formam um bloco, com o nome UMA vez.
 *   · QUEM FALOU, em texto cru. Saía "Marcelo Rocha · instalador", o nome da
 *     coluna do banco. Agora é "Marcelo Rocha · técnico em campo", com a
 *     inicial num círculo colorido pelo papel — a cor é o que separa DOIS
 *     autores do mesmo lado (supervisor e financeiro ficam os dois à direita).
 *   · A CAIXA DE ESCREVER rolava junto com a conversa: num modal cheio, o
 *     campo e o botão Enviar saíam da tela e a resposta parecia impossível
 *     (o mesmo defeito de 29/09/2026, `resposta-fora-do-campo-de-visao`).
 *     Agora ela fica fixa embaixo, e a conversa rola por cima.
 *   · ERRO ENGOLIDO. Falha ao carregar virava lista vazia, que afirma "não há
 *     recado nenhum" — mentira. O aviso aparece escrito, com "Tentar de novo".
 *
 * A rolagem automática só desce quando quem lê JÁ estava no fim: puxar a
 * conversa para baixo enquanto a pessoa lê um recado de três dias atrás é
 * arrancar a leitura da mão. Ao enviar, desce sempre — ali o fim é o que
 * interessa.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import api from '../services/api'
import { useAuth } from '../contexts/AuthContext'
import { papelDoAutor, iniciaisDoNome } from '../utils/autorDaMensagem'

/** 2.000 é o limite da API (`recados.ts`). O aviso começa antes de bater nele. */
const LIMITE = 2000
const AVISO_A_PARTIR_DE = 1700

/** Recados do mesmo autor dentro desta janela viram um bloco só. */
const JANELA_DO_BLOCO_MS = 10 * 60 * 1000

/** "14:32" — dentro de um dia, a hora é o que situa o recado. */
function hora(valor) {
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

/**
 * A faixa de data: "Hoje", "Ontem" ou "qui, 09/10".
 *
 * Comparação por DIA do calendário, e não por diferença de horas: "menos de 24h
 * atrás" chamaria de "Hoje" um recado de ontem às 23h.
 */
function faixaDoDia(valor) {
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return 'sem data'
  const hoje = new Date()
  const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diferenca = Math.round((dia(hoje) - dia(d)) / 86400000)
  if (diferenca === 0) return 'Hoje'
  if (diferenca === 1) return 'Ontem'
  const rotulo = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })
  // O `toLocaleDateString` do pt-BR devolve "qui., 09/10" — o ponto depois da
  // abreviação do dia some, que é como o resto do painel escreve data curta.
  return rotulo.replace('.,', ',')
}

/**
 * O DIA do calendário de quem lê, como chave.
 *
 * Local, e não os dez primeiros caracteres do ISO: o `created_at` chega em UTC, e
 * um recado das 02:00 UTC é do dia ANTERIOR no Brasil. Cortando a string, a faixa
 * trocaria à meia-noite de Londres e um bloco carregaria dois dias nossos com o
 * rótulo de um só (memória `tres-relogios-vps-app-banco`).
 */
function chaveDoDia(valor) {
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return 'sem-data'
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/** "07/10 às 14:32" — quando a conversa foi encerrada. */
function quandoFechou(valor) {
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return ''
  const dia = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  return `${dia} às ${hora(d)}`
}

/** Mesma pessoa? Pelo id quando há, pelo nome+perfil quando a conta foi apagada. */
function mesmoAutor(a, b) {
  if (a.user_id != null && b.user_id != null) return String(a.user_id) === String(b.user_id)
  return a.autor_nome === b.autor_nome && a.autor_perfil === b.autor_perfil
}

/**
 * As mensagens em FAIXAS DE DIA e BLOCOS DE AUTOR, na ordem em que chegaram.
 *
 * Feito aqui e não no servidor porque "Hoje" depende do relógio de quem lê — o
 * mesmo recado é "Hoje" para o técnico em campo e "Ontem" para quem abre a
 * ordem na madrugada seguinte.
 */
function agrupar(mensagens) {
  const saida = []
  let diaAtual = null
  let bloco = null
  for (const m of mensagens) {
    // A troca de faixa e decidida pelo DIA, e nao pelo rotulo: "qui, 09/10" de
    // dois anos diferentes e o mesmo texto, e a conversa de uma ordem reaberta
    // pode atravessar o ano.
    const dia = chaveDoDia(m.created_at)
    if (dia !== diaAtual) {
      diaAtual = dia
      bloco = null
      saida.push({ tipo: 'dia', chave: `dia-${m.id}`, rotulo: faixaDoDia(m.created_at) })
    }
    const perto = bloco
      && mesmoAutor(bloco.itens[bloco.itens.length - 1], m)
      && Math.abs(new Date(m.created_at) - new Date(bloco.itens[bloco.itens.length - 1].created_at)) < JANELA_DO_BLOCO_MS
    if (perto) {
      bloco.itens.push(m)
      continue
    }
    bloco = { tipo: 'bloco', chave: `bloco-${m.id}`, autor: m, itens: [m] }
    saida.push(bloco)
  }
  return saida
}

function FaixaDoDia({ rotulo }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 2px' }}>
      <span style={{ flex: 1, height: 1, background: 'var(--color-separator)' }} />
      <span style={{
        fontSize: 11, fontWeight: 600, letterSpacing: 0.3, textTransform: 'uppercase',
        color: 'var(--color-text-secondary)',
      }}>{rotulo}</span>
      <span style={{ flex: 1, height: 1, background: 'var(--color-separator)' }} />
    </div>
  )
}

/** O círculo com a inicial de quem escreveu, na cor do papel dele. */
function Inicial({ nome, cor }) {
  const iniciais = iniciaisDoNome(nome)
  return (
    <span aria-hidden="true" style={{
      flex: '0 0 auto', width: 28, height: 28, borderRadius: '50%',
      background: `${cor}22`, color: cor, border: `1px solid ${cor}55`,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 11, fontWeight: 700, letterSpacing: 0.2, lineHeight: 1,
    }}>{iniciais}</span>
  )
}

function Bloco({ bloco, euSou }) {
  const { autor, itens } = bloco
  const doTecnico = !!autor.do_tecnico
  const { papel, cor } = papelDoAutor(autor.autor_perfil)
  const sou = euSou != null && autor.user_id != null && String(euSou) === String(autor.user_id)

  return (
    <div style={{
      display: 'flex', gap: 8, alignItems: 'flex-end',
      flexDirection: doTecnico ? 'row' : 'row-reverse',
      // `align-self` em vez de margem: o bloco ocupa só a largura do texto e
      // encosta no lado de quem escreveu.
      alignSelf: doTecnico ? 'flex-start' : 'flex-end',
      maxWidth: '88%', minWidth: 0,
    }}>
      <Inicial nome={autor.autor_nome} cor={cor} />
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div style={{
          fontSize: 11.5, color: 'var(--color-text-secondary)', lineHeight: 1.3,
          textAlign: doTecnico ? 'left' : 'right', overflowWrap: 'anywhere',
        }}>
          <strong style={{ color: cor, fontWeight: 600 }}>{autor.autor_nome || 'Autor não registrado'}</strong>
          {sou && <span> (você)</span>}
          <span> · {papel}</span>
        </div>
        {itens.map((m, idx) => (
          <div key={m.id} style={{
            background: doTecnico ? 'var(--color-surface)' : 'var(--color-blue)',
            color: doTecnico ? 'var(--color-text)' : '#FFFFFF',
            border: doTecnico ? '1px solid var(--color-separator)' : 'none',
            // O canto "mordido" aponta para o autor, e só no ÚLTIMO balão do
            // bloco: é o que faz três recados seguidos parecerem uma fala só.
            borderRadius: 16,
            borderBottomLeftRadius: doTecnico && idx === itens.length - 1 ? 5 : 16,
            borderBottomRightRadius: !doTecnico && idx === itens.length - 1 ? 5 : 16,
            padding: '8px 12px 6px', fontSize: 14, lineHeight: 1.45,
            whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
            boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
          }}>
            {m.texto}
            <span style={{
              display: 'block', marginTop: 2, fontSize: 10.5,
              textAlign: 'right', fontVariantNumeric: 'tabular-nums',
              color: doTecnico ? 'var(--color-text-secondary)' : 'rgba(255,255,255,0.8)',
            }}>{hora(m.created_at)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Três balões cinzentos enquanto carrega — "Carregando..." não tem forma. */
function Esqueleto() {
  const larguras = ['62%', '45%', '72%']
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden="true">
      {larguras.map((largura, i) => (
        <div key={largura} style={{
          alignSelf: i % 2 === 0 ? 'flex-start' : 'flex-end',
          width: largura, height: 38, borderRadius: 16,
          background: 'var(--color-surface)', border: '1px solid var(--color-separator)',
          opacity: 0.6,
        }} />
      ))}
    </div>
  )
}

export default function ConversaDaOrdem({
  ordemId,
  podeEscrever = true,
  altura = 300,
  /** `true` dentro de um modal: a conversa ocupa a altura que sobrar. */
  preencher = false,
}) {
  const { user } = useAuth()
  const [mensagens, setMensagens] = useState([])
  /** `null` = conversa aberta; objeto = quem encerrou e quando. */
  const [encerrada, setEncerrada] = useState(null)
  const [fechando, setFechando] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState(null)
  const [erroAoEnviar, setErroAoEnviar] = useState(null)
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const rolagem = useRef(null)
  const campo = useRef(null)
  /** Quem lê estava no fim da conversa? Decide se a rolagem pode descer. */
  const noFim = useRef(true)

  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!silencioso) setCarregando(true)
    try {
      const { data } = await api.get(`/service-orders/${ordemId}/mensagens`)
      // A resposta virou OBJETO em 07/10/2026 (`{ mensagens, encerrada }`), para
      // a tela saber na MESMA chamada se ainda pode escrever. O `Array.isArray`
      // aceita o formato antigo: durante um deploy, a tela nova conversa alguns
      // minutos com a API velha, e cair para lista vazia ali seria dizer "nao ha
      // recado nenhum" — a afirmacao falsa que este componente inteiro evita.
      const corpo = data.data
      setMensagens(Array.isArray(corpo) ? corpo : (corpo?.mensagens ?? []))
      setEncerrada(Array.isArray(corpo) ? null : (corpo?.encerrada ?? null))
      setErro(null)
    } catch (e) {
      // O erro aparece ESCRITO. Conversa que falha ao carregar e vira lista
      // vazia diz "não há recado nenhum", que é uma afirmação falsa — foi o
      // mesmo engano do NPS em 06/10/2026, quando um 502 virou tela vazia.
      setErro(e.response?.data?.message ?? 'Não foi possível carregar as mensagens.')
    } finally {
      setCarregando(false)
    }
  }, [ordemId])

  useEffect(() => { void carregar() }, [carregar])

  const blocos = useMemo(() => agrupar(mensagens), [mensagens])

  const descer = useCallback((forcar = false) => {
    const el = rolagem.current
    if (!el) return
    if (!forcar && !noFim.current) return
    el.scrollTop = el.scrollHeight
  }, [])

  useEffect(() => { descer() }, [blocos.length, carregando, descer])

  function aoRolar() {
    const el = rolagem.current
    if (!el) return
    // 48px de tolerância: "no fim" para quem lê é ver a última mensagem, e não
    // estar no pixel final.
    noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }

  /** A caixa cresce com o texto, até cinco linhas — depois ela mesma rola. */
  function ajustarAltura() {
    const el = campo.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`
  }

  async function enviar() {
    const t = texto.trim()
    if (!t || enviando) return
    setEnviando(true)
    try {
      const { data } = await api.post(`/service-orders/${ordemId}/mensagens`, { texto: t })
      setMensagens((antes) => [...antes, data.data])
      setTexto('')
      setErroAoEnviar(null)
      // Depois de enviar, o fim é o que interessa — desce mesmo que a pessoa
      // estivesse lendo mais acima.
      noFim.current = true
      requestAnimationFrame(() => { descer(true); ajustarAltura() })
    } catch (e) {
      setErroAoEnviar(e.response?.data?.message ?? 'Não foi possível enviar. O texto continua aqui.')
    } finally {
      setEnviando(false)
    }
  }

  /**
   * Encerrar e reabrir — so para quem e gestao.
   *
   * A confirmacao existe porque encerrar tira o canal de TODOS, inclusive do
   * tecnico que esta no cliente agora. Reabrir nao pergunta nada: voltar atras
   * nao tira nada de ninguem.
   */
  async function mudarEstado(fechar) {
    if (fechando) return
    if (fechar && !window.confirm(
      'Encerrar a conversa desta ordem?\n\n'
      + 'As mensagens continuam à vista, mas ninguém poderá escrever — nem você, '
      + 'nem o técnico — até que a conversa seja reaberta.'
    )) return
    setFechando(true)
    try {
      const alvo = fechar ? 'encerrar' : 'reabrir'
      const { data } = await api.post(`/service-orders/${ordemId}/mensagens/${alvo}`)
      setEncerrada(fechar ? (data.data ?? { em: new Date().toISOString(), por_nome: user?.nome ?? null }) : null)
      setErroAoEnviar(null)
    } catch (e) {
      setErroAoEnviar(e.response?.data?.message ?? 'Não foi possível mudar o estado da conversa.')
    } finally {
      setFechando(false)
    }
  }

  function aoTeclar(e) {
    // Enter envia, Shift+Enter pula linha — o mesmo de qualquer aplicativo de
    // mensagem. `enterKeyHint="send"` faz o teclado do celular mostrar "enviar"
    // em vez de "nova linha", senão o técnico pularia linha sem querer.
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void enviar()
    }
  }

  // Encerrar a conversa e ato da GESTAO: o tecnico nao cala o escritorio no
  // meio de uma pendencia. A rota recusa o perfil dele (422/403); aqui o botao
  // nem aparece, para ele nao bater numa porta fechada.
  const ehGestao = user?.perfil === 'admin' || user?.perfil === 'supervisor'
  const sobrando = LIMITE - texto.length
  const corpo = {
    display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0,
    ...(preencher ? { flex: 1, minHeight: 0 } : {}),
  }

  return (
    <div style={corpo}>
      <div
        ref={rolagem}
        onScroll={aoRolar}
        role="log"
        aria-live="polite"
        aria-label="Mensagens da ordem de serviço"
        style={{
          ...(preencher ? { flex: 1, minHeight: 120 } : { maxHeight: altura }),
          overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10,
          background: 'var(--color-surface-secondary)', borderRadius: 12, padding: 12,
        }}
      >
        {carregando && <Esqueleto />}

        {!carregando && erro && (
          <div className="ios-alert ios-alert-error" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <span style={{ flex: 1, minWidth: 180 }}>{erro}</span>
            <button className="ios-btn ios-btn-secondary" type="button" onClick={() => void carregar()}>
              Tentar de novo
            </button>
          </div>
        )}

        {!carregando && !erro && !mensagens.length && (
          <div style={{ textAlign: 'center', padding: '18px 8px' }}>
            <div style={{ fontSize: 30, marginBottom: 6 }}>💬</div>
            <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 3 }}>Nenhuma mensagem ainda</div>
            <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
              O que for escrito aqui fica no histórico da ordem, com autor e hora.
              Ninguém apaga o recado de ninguém.
            </div>
          </div>
        )}

        {blocos.map((b) => (
          b.tipo === 'dia'
            ? <FaixaDoDia key={b.chave} rotulo={b.rotulo} />
            : <Bloco key={b.chave} bloco={b} euSou={user?.id} />
        ))}
      </div>

      {/* CONVERSA ENCERRADA: no lugar da caixa de escrever, quem fechou e
          quando — e o botao de reabrir para quem pode.
          A caixa some, e nao fica desabilitada: campo cinza que aceita foco e
          recusa o envio faz a pessoa digitar o recado inteiro para so entao
          descobrir que nao vai. */}
      {encerrada && (
        <div style={{
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
          background: 'var(--color-surface-secondary)', border: '1px solid var(--color-separator)',
          borderRadius: 12, padding: '10px 12px',
        }}>
          <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', flex: 1, minWidth: 180 }}>
            🔒 <strong style={{ color: 'var(--color-text)' }}>Conversa encerrada</strong>
            {encerrada.por_nome ? ` por ${encerrada.por_nome}` : ''}
            {encerrada.em ? ` · ${quandoFechou(encerrada.em)}` : ''}
            {' — ninguém escreve aqui até ser reaberta.'}
          </span>
          {ehGestao && (
            <button className="ios-btn ios-btn-secondary" type="button"
              onClick={() => void mudarEstado(false)} disabled={fechando}>
              {fechando ? 'Reabrindo...' : 'Reabrir conversa'}
            </button>
          )}
        </div>
      )}

      {podeEscrever && !encerrada && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {erroAoEnviar && (
            <div className="ios-alert ios-alert-error">{erroAoEnviar}</div>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <textarea
              ref={campo}
              rows={1}
              value={texto}
              maxLength={LIMITE}
              enterKeyHint="send"
              onChange={(e) => { setTexto(e.target.value); ajustarAltura() }}
              onKeyDown={aoTeclar}
              placeholder="Escreva uma mensagem..."
              aria-label="Nova mensagem"
              style={{
                flex: 1, minWidth: 0, resize: 'none', overflowY: 'auto',
                borderRadius: 12, padding: '9px 12px', minHeight: 40, maxHeight: 112,
                border: '1px solid var(--color-separator)', background: 'var(--color-surface)',
                color: 'var(--color-text)', fontFamily: 'inherit', lineHeight: 1.45,
                // 16px é o mínimo para o iOS não dar zoom automático ao focar o
                // campo — e este é o campo que o técnico usa no celular.
                fontSize: 16,
              }}
            />
            <button className="ios-btn ios-btn-primary" type="button"
              onClick={() => void enviar()} disabled={enviando || !texto.trim()}>
              {enviando ? 'Enviando...' : 'Enviar'}
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', fontSize: 11, color: 'var(--color-text-secondary)', flexWrap: 'wrap' }}>
            <span>Enter envia · Shift+Enter pula linha</span>
            {/* ENCERRAR fica aqui embaixo, discreto e longe do Enviar: e um ato
                raro e de mao unica, e botao de fechar ao lado do de mandar
                mensagem e clique errado esperando acontecer. So a gestao o ve —
                e a rota tambem o recusa para o tecnico, porque tela escondida
                nao e trava. */}
            {ehGestao && (
              <button className="ios-btn ios-btn-plain" type="button"
                onClick={() => void mudarEstado(true)} disabled={fechando}>
                {fechando ? 'Encerrando...' : '🔒 Encerrar conversa'}
              </button>
            )}
            {/* O contador só aparece perto do limite: número de caracteres
                visível desde o primeiro toque é ruído, e a recusa da API por
                passar de 2.000 sem nenhum aviso antes é pior. */}
            {texto.length >= AVISO_A_PARTIR_DE && (
              <span style={{ color: sobrando <= 0 ? 'var(--color-red)' : undefined }}>
                {sobrando} caractere(s)
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
