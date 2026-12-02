/**
 * ASSINATURA DE CONTRATO — a página que o CLIENTE FINAL abre.
 *
 * ─── O que existia antes ──────────────────────────────────────────────
 *
 * A API de assinatura estava pronta desde a v4.3 e **nenhuma tela a
 * consumia**. O link que ia por WhatsApp era montado assim:
 *
 *     const signUrl = (input.base_url ?? '') + '/api/contracts/sign/' + token
 *
 * Como nada no painel mandava `base_url`, o cliente recebia o texto
 * `/api/contracts/sign/abc123` — um caminho relativo, que aplicativo de
 * mensagem nenhum transforma em link. E, se alguém completasse o domínio à
 * mão, chegava na rota da API e via `{"success":true,...}`.
 *
 * Ou seja: o contrato existia, o token existia, a assinatura funcionava por
 * `curl` — e nenhum cliente tinha como assinar.
 *
 * ─── Por que esta página é sóbria ─────────────────────────────────────
 *
 * Ela é um documento jurídico, não uma tela do sistema. Quem chega aqui não é
 * usuário do painel: é uma pessoa que recebeu um link no WhatsApp e precisa
 * entender, em cinco segundos, o que está assinando e em nome de quem. Por
 * isso o conteúdo do contrato vem antes de qualquer campo, o nome da empresa
 * aparece no topo, e o botão de assinar só acorda quando os dois campos estão
 * preenchidos.
 *
 * ─── O quadro de assinatura (24/09/2026) ──────────────────────────────
 *
 * Até aqui a página pedia nome e CPF, e o botão gravava nome, documento, data
 * e IP. Isso é um aceite eletrônico válido e continua sendo a prova que o
 * sistema guarda — mas **não era assinar**. Quem recebia o link preenchia dois
 * campos e apertava um botão: a sensação era de ter mandado um cadastro, não
 * de ter assinado um contrato. O relato do dono, depois de percorrer o link de
 * um contrato de demonstração: "quando clicar em assinar precisa ter a função
 * para assinar na tela".
 *
 * O traço vai para o banco como PNG e **aparece no PDF**, acima do bloco de
 * aceite. O que ele não faz é mudar a prova: nome, CPF, data e IP continuam
 * sendo o que sustenta o documento.
 *
 * ─── O que a página NÃO faz ───────────────────────────────────────────
 *
 * Não pede foto de documento, e o desenho é gravado como IMAGEM achatada —
 * nunca a sequência de pontos do gesto, que seria dado biométrico
 * comportamental e exige base legal própria (ver `dados-pessoais.catalogo.ts`).
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import api from '../services/api'
import TextoDoContrato from '../components/TextoDoContrato'

/** Sem sessão: o cliente não tem login, e um header vazio evita mandar token de outra aba. */
const SEM_AUTH = { headers: { Authorization: '' } }

const card = {
  /* `color` junto com `background`: sem ela o texto herda a cor do TEMA do
     aparelho, e num celular no modo escuro o contrato aparecia em letra
     branca sobre cartao branco. Ver FaturaPublica.jsx. */
  background: '#fff', color: '#1d1d1f', borderRadius: 16, padding: 32,
  boxShadow: '0 4px 16px rgba(0,0,0,0.08)',
}

const rotulo = {
  display: 'block', fontSize: 13, color: '#6e6e73',
  marginBottom: 6, fontWeight: 600,
}

const campo = {
  width: '100%', padding: '12px 14px', borderRadius: 10,
  border: '1px solid #d2d2d7', fontSize: 16, boxSizing: 'border-box',
}

/** Só dígitos, no formato que a pessoa reconhece. */
function formatarCpf(v) {
  const d = (v ?? '').replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) {
    return d
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4')
  }
  return d
    .replace(/(\d{2})(\d)/, '$1.$2')
    .replace(/(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/(\d{2})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3/$4')
    .replace(/(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})(\d)/, '$1.$2.$3/$4-$5')
}

/**
 * QUADRO DE ASSINATURA — onde a pessoa desenha o traço.
 *
 * ─── Por que o canvas tem tamanho FIXO ────────────────────────────────
 *
 * 1200x400 sempre, e o CSS estica para a largura disponível. A alternativa
 * natural — medir o elemento e multiplicar por `devicePixelRatio` — faz o
 * arquivo exportado depender do aparelho: um celular com tela 3x produziria
 * quase 10x mais bytes que um notebook, no mesmo traço, numa rota PÚBLICA que
 * grava direto no banco. Com o tamanho fixo, o PNG tem o mesmo peso em todo
 * lugar, e 1200 px de largura já é mais resolução do que qualquer assinatura
 * precisa para ser reproduzida em 200 pt no PDF.
 *
 * ─── Por que Pointer Events, e não mouse + touch ──────────────────────
 *
 * Um par `mousedown/touchstart` significa escrever tudo duas vezes e ainda
 * tratar o navegador que dispara os DOIS no mesmo toque, desenhando o traço em
 * dobro. `pointerdown` cobre mouse, dedo e caneta com um código só, e o
 * `setPointerCapture` mantém o traço vivo quando o dedo sai do quadro no meio
 * do gesto — sem ele, arrastar para fora e voltar deixa um rabo solto.
 *
 * `touchAction: 'none'` no canvas é o que impede o celular de ROLAR A PÁGINA
 * enquanto a pessoa desenha. Sem essa linha, o quadro fica praticamente
 * inutilizável no telefone, que é onde a maioria dos contratos é assinada.
 */
function QuadroDeAssinatura({ canvasRef, temTraco, aoMudar }) {
  const desenhando = useRef(false)

  /** Coordenada do ponteiro no sistema do canvas, e não da tela. */
  const ponto = (e) => {
    const c = canvasRef.current
    const r = c.getBoundingClientRect()
    return {
      x: (e.clientX - r.left) * (c.width / r.width),
      y: (e.clientY - r.top) * (c.height / r.height),
    }
  }

  const contexto = () => {
    const ctx = canvasRef.current.getContext('2d')
    // Espessura na escala do canvas (1200 de largura), não na da tela: 4,5 px
    // aqui viram um traço de caneta quando a imagem encolhe para caber no PDF.
    ctx.lineWidth = 4.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#1d1d1f'
    return ctx
  }

  function comecar(e) {
    e.preventDefault()
    desenhando.current = true
    canvasRef.current.setPointerCapture?.(e.pointerId)
    const { x, y } = ponto(e)
    const ctx = contexto()
    ctx.beginPath()
    ctx.moveTo(x, y)
    // Um ponto isolado também é traço: quem assina com um toque curto (um
    // pingo, um acento) tem de deixar marca. Sem esta linha, o toque sem
    // arrasto não desenha nada e o botão continua dormindo.
    ctx.lineTo(x + 0.1, y)
    ctx.stroke()
    if (!temTraco) aoMudar(true)
  }

  function mover(e) {
    if (!desenhando.current) return
    e.preventDefault()
    const { x, y } = ponto(e)
    const ctx = contexto()
    ctx.lineTo(x, y)
    ctx.stroke()
  }

  function terminar() {
    desenhando.current = false
  }

  const limpar = useCallback(() => {
    const c = canvasRef.current
    if (!c) return
    c.getContext('2d').clearRect(0, 0, c.width, c.height)
    aoMudar(false)
  }, [canvasRef, aoMudar])

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <label style={rotulo}>Assine no quadro abaixo</label>
        {temTraco && (
          <button
            type="button"
            onClick={limpar}
            style={{
              background: 'none', border: 'none', padding: 0, cursor: 'pointer',
              color: '#007AFF', fontSize: 13, fontWeight: 600,
            }}
          >
            Limpar
          </button>
        )}
      </div>
      <canvas
        ref={canvasRef}
        width={1200}
        height={400}
        onPointerDown={comecar}
        onPointerMove={mover}
        onPointerUp={terminar}
        onPointerCancel={terminar}
        onPointerLeave={terminar}
        style={{
          width: '100%', height: 'auto', aspectRatio: '3 / 1',
          background: '#fff', borderRadius: 10, cursor: 'crosshair',
          // Tracejada e não sólida: o quadro é um campo a preencher, e a borda
          // pontilhada diz isso sem precisar de instrução escrita.
          border: `1px dashed ${temTraco ? '#007AFF' : '#d2d2d7'}`,
          touchAction: 'none', display: 'block',
        }}
      />
      <p style={{ fontSize: 12, color: '#86868b', marginTop: 6, textAlign: 'center' }}>
        {temTraco
          ? 'Se não ficou bom, toque em Limpar e assine de novo.'
          : 'Use o dedo, a caneta ou o mouse.'}
      </p>
    </div>
  )
}

export default function AssinarContrato() {
  const { token } = useParams()
  const [info, setInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [nome, setNome] = useState('')
  const [cpf, setCpf] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [assinado, setAssinado] = useState(null)
  const canvasRef = useRef(null)
  // Guardado em estado, e não lido do canvas na hora: um canvas em branco
  // exporta uma data URL perfeitamente válida, então "tem PNG" não responde
  // "tem traço". A única fonte confiável é ter havido um `pointerdown`.
  const [temTraco, setTemTraco] = useState(false)

  useEffect(() => {
    setLoading(true)
    api.get(`/contracts/sign/${token}`, SEM_AUTH)
      .then((r) => {
        const d = r.data.data
        setInfo(d)
        // O contrato já assinado responde 200 com `status: assinado` — e não
        // erro. Quem abre o link duas vezes precisa ver a confirmação, não uma
        // tela vermelha dizendo que algo deu errado.
        if (d.status === 'assinado') setAssinado({ assinado_em: d.assinado_em })
        else {
          setNome(d.client_nome ?? '')
          setCpf(formatarCpf(d.client_cpf ?? ''))
        }
      })
      .catch((err) => setErro(
        err.response?.data?.message || 'Não foi possível abrir este contrato.'
      ))
      .finally(() => setLoading(false))
  }, [token])

  const podeAssinar =
    nome.trim().length > 2 && cpf.replace(/\D/g, '').length >= 11 && temTraco

  async function assinar() {
    if (!podeAssinar || enviando) return
    setEnviando(true)
    setErro('')
    try {
      /**
       * O traço vai como PNG, montado só AQUI — na hora do envio.
       *
       * Exportar a cada traço deixaria a página remontando uma data URL de
       * dezenas de KB a cada movimento do dedo, e o desenho engasgaria
       * exatamente no aparelho mais fraco, que é onde ele mais precisa
       * funcionar.
       */
      const desenho = canvasRef.current?.toDataURL('image/png') ?? null

      const r = await api.post(
        `/contracts/sign/${token}`,
        {
          nome: nome.trim(),
          cpf: cpf.replace(/\D/g, ''),
          assinatura_imagem: desenho,
        },
        SEM_AUTH
      )
      // O desenho volta para a tela de confirmação a partir do CANVAS, e não da
      // resposta: a API já gravou, e devolver os mesmos ~50 KB de imagem só
      // para exibi-los seria pagar a viagem duas vezes — na conexão de celular
      // em que o contrato costuma ser assinado.
      setAssinado({ ...r.data.data, assinatura_imagem: desenho })
    } catch (err) {
      setErro(err.response?.data?.message || 'Não foi possível registrar a assinatura.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: 16, background: 'linear-gradient(135deg, #007AFF 0%, #5856D6 100%)',
    }}>
      <div style={{ ...card, maxWidth: 720, width: '100%', margin: '24px 0' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
            <div style={{ fontSize: 14, color: '#86868b' }}>Carregando o contrato...</div>
          </div>
        ) : assinado ? (
          <div style={{ textAlign: 'center', padding: '24px 8px' }}>
            <div style={{ fontSize: 52, lineHeight: 1, marginBottom: 12 }}>✅</div>
            <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Contrato assinado</h1>
            {/*
              QUEM ASSINOU E A PESSOA, E NAO A EMPRESA.

              Ate 08/09/2026 esta linha mostrava `info.empresa` — a CONTRATADA.
              Quem acabava de assinar lia "Assinatura registrada para ALFREDO
              TESTER TESTER" e via o nome de OUTRO no lugar do seu, na ultima
              tela do processo e sem nada para conferir. O dado gravado sempre
              esteve certo (`assinatura_nome`); era so a exibicao.

              `nome` e o que a pessoa acabou de digitar. `client_nome` cobre a
              REVISITA: quando o contrato ja esta assinado, a pagina abre direto
              nesta tela e o formulario nunca existiu, entao `nome` esta vazio.
              A empresa continua dita, como a outra parte — que e a informacao
              que ela de fato acrescenta aqui.
            */}
            <p style={{ color: '#6e6e73', fontSize: 15, margin: 0 }}>
              {(nome || info?.assinatura_nome || info?.client_nome)
                ? <>Assinatura registrada em nome de <strong>{nome || info.assinatura_nome || info.client_nome}</strong>.</>
                : 'Assinatura registrada.'}
            </p>
            {info?.empresa && (
              <p style={{ color: '#86868b', fontSize: 13, marginTop: 6 }}>
                Contrato com {info.empresa}.
              </p>
            )}
            {/*
              O PRÓPRIO TRAÇO, de volta na confirmação.

              Dois caminhos, porque são duas situações: `assinado` traz o traço
              que acabou de sair do canvas, e `info` traz o que veio do banco na
              REVISITA — quando a página abre direto nesta tela e o quadro nunca
              existiu. Só o primeiro deixaria a revisita muda, e é justamente na
              volta, quando a pessoa quer se certificar de que assinou, que
              reconhecer a própria assinatura vale mais do que ler o nome.
            */}
            {(assinado.assinatura_imagem || info?.assinatura_imagem) && (
              <img
                src={assinado.assinatura_imagem || info.assinatura_imagem}
                alt="Assinatura registrada"
                style={{
                  display: 'block', margin: '14px auto 0', maxWidth: 240, width: '100%',
                  borderBottom: '1px solid #d2d2d7', paddingBottom: 6,
                }}
              />
            )}
            {assinado.assinado_em && (
              <p style={{ color: '#86868b', fontSize: 13, marginTop: 10 }}>
                {/* No fuso de quem le. Fatiar o texto cru mostrava UTC, e o
                    cliente via a propria assinatura tres horas no futuro. */}
                Em {new Date(assinado.assinado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
              </p>
            )}
            {/*
              A VIA DO CONTRATANTE.

              Até 26/08/2026 o cliente assinava e ficava sem cópia: para ter o
              documento, precisava pedir à empresa que está do outro lado do
              contrato. Guardar a própria via não é favor.

              O PDF traz a impressão SHA-256 do conteúdo no rodapé de cada
              página — é com ela que duas cópias se provam iguais, e é o que se
              cita numa disputa.
            */}
            <a
              className="ios-btn ios-btn-primary"
              href={`/api/contracts/sign/${token}/pdf`}
              target="_blank"
              rel="noreferrer"
              style={{ textDecoration: 'none', display: 'inline-block', marginTop: 18 }}
            >
              Baixar o contrato em PDF
            </a>
            <p style={{ color: '#86868b', fontSize: 13, marginTop: 18 }}>
              Você pode fechar esta página. Guarde este link: ele continua abrindo o contrato assinado.
            </p>
          </div>
        ) : erro && !info ? (
          <div style={{ textAlign: 'center', padding: '26px 8px' }}>
            {/* Era titulo e texto, sem icone: a tela de erro tinha o mesmo
                peso visual da de sucesso, e as duas chegam pelo mesmo link. */}
            <div style={{ fontSize: 48, lineHeight: 1, marginBottom: 12 }}>⏳</div>
            <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Contrato indisponível</h1>
            <p style={{ color: '#6e6e73', fontSize: 15 }}>{erro}</p>
            <p style={{ color: '#86868b', fontSize: 13, marginTop: 16 }}>
              Links de assinatura têm prazo de validade. Peça um novo à empresa.
            </p>
          </div>
        ) : (
          <>
            <div style={{ borderBottom: '1px solid #ececec', paddingBottom: 16, marginBottom: 20 }}>
              <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: '#86868b', fontWeight: 700 }}>
                {info?.empresa || 'Contrato'}
              </div>
              <h1 style={{ fontSize: 22, margin: '6px 0 0' }}>{info?.template || 'Contrato de prestação de serviços'}</h1>
              {/* A validade era uma linha cinza de 13px, do tamanho de
                  qualquer rodape — e e um PRAZO: depois dele o link morre e a
                  pessoa precisa pedir outro. Em chip laranja ela e vista. */}
              {info?.expires_at && (
                <div style={{ marginTop: 9 }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                    padding: '4px 11px', borderRadius: 999, fontSize: 12.5, fontWeight: 700,
                    color: '#FF9500', background: 'rgba(255,149,0,0.14)',
                  }}>⏳ Este link vale até {new Date(info.expires_at).toLocaleDateString('pt-BR')}</span>
                </div>
              )}
            </div>

            {/* O documento vem ANTES dos campos: ninguém assina o que não leu. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 16, lineHeight: 1.2 }} aria-hidden="true">📄</span>
              <span style={{
                fontSize: 12, fontWeight: 700, textTransform: 'uppercase',
                letterSpacing: 0.5, color: '#6e6e73',
              }}>O que você está assinando</span>
            </div>
            {/* DESENHADO, e nao cru.
                `white-space: pre-wrap` mostrava o Markdown do modelo como ele
                esta escrito: `**TERMO DE ADESAO No**`, crases em volta das
                lacunas, e as seis tabelas achatadas em 112 linhas de `|`. O
                PDF que o cliente recebe depois SEMPRE desenhou tudo isso — o
                que ele lia antes de assinar e o que ele guardava depois eram
                dois documentos diferentes. Ver `TextoDoContrato`. */}
            <div style={{
              maxHeight: 380, overflowY: 'auto', padding: '16px 18px', marginBottom: 24,
              background: '#fafafa', border: '1px solid #ececec', borderRadius: 12,
              fontSize: 14, lineHeight: 1.7, color: '#1d1d1f',
            }}>
              <TextoDoContrato texto={info?.conteudo} />
            </div>

            {/* Os dois campos e o quadro de assinatura vinham soltos logo
                abaixo do documento, sem nada dizendo que ali comeca o ATO de
                assinar — que e irreversivel e tem valor juridico. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 16, lineHeight: 1.2 }} aria-hidden="true">✍️</span>
              <span style={{
                fontSize: 12, fontWeight: 700, textTransform: 'uppercase',
                letterSpacing: 0.5, color: '#6e6e73',
              }}>Assinar</span>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={rotulo}>Nome completo de quem assina</label>
              <input style={campo} value={nome} onChange={(e) => setNome(e.target.value)}
                placeholder="Como consta no documento" autoComplete="name" />
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={rotulo}>CPF ou CNPJ</label>
              <input style={campo} value={cpf} onChange={(e) => setCpf(formatarCpf(e.target.value))}
                placeholder="000.000.000-00" inputMode="numeric" />
            </div>

            <QuadroDeAssinatura
              canvasRef={canvasRef}
              temTraco={temTraco}
              aoMudar={setTemTraco}
            />

            {erro && (
              <div style={{
                padding: '10px 14px', marginBottom: 16, borderRadius: 10,
                background: 'rgba(255,59,48,0.08)', color: '#FF3B30', fontSize: 14,
              }}>{erro}</div>
            )}

            <button
              onClick={assinar}
              disabled={!podeAssinar || enviando}
              style={{
                width: '100%', padding: '14px 16px', borderRadius: 12, border: 'none',
                background: podeAssinar ? '#007AFF' : '#c7c7cc', color: '#fff',
                fontSize: 16, fontWeight: 600, cursor: podeAssinar ? 'pointer' : 'default',
              }}
            >
              {enviando ? 'Registrando...' : 'Assinar contrato'}
            </button>

            {/*
              BOTÃO DESLIGADO QUE DIZ O QUE FALTA.

              O botão já nascia cinza com os campos vazios, e isso bastava
              enquanto eram dois campos logo acima dele. Com o quadro no meio, a
              pessoa que preencheu nome e CPF e não desenhou fica olhando um
              botão morto sem nada explicando — e a causa mais provável é
              justamente a parte nova da tela. Mesma correção que o botão de
              envio do painel recebeu em 23/09/2026.
            */}
            {!podeAssinar && !enviando && (
              <p style={{ fontSize: 13, color: '#8a6d0b', marginTop: 10, textAlign: 'center' }}>
                {nome.trim().length <= 2
                  ? 'Preencha o nome completo de quem assina.'
                  : cpf.replace(/\D/g, '').length < 11
                    ? 'Preencha o CPF ou CNPJ de quem assina.'
                    : 'Falta assinar no quadro acima.'}
              </p>
            )}

            {/* Dito antes, e não depois: a assinatura registra o endereço de
                onde ela partiu, e a pessoa tem direito de saber disso na hora. */}
            <p style={{ fontSize: 12, color: '#86868b', marginTop: 14, lineHeight: 1.6, textAlign: 'center' }}>
              Ao assinar, ficam registrados seu nome, documento, a data e o endereço de
              rede (IP) de onde a assinatura partiu — é o que dá validade ao aceite.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
