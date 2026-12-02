import { useEffect, useState, useCallback } from 'react'
import api from '../services/api'

/**
 * Escolher o gateway de cobrança e preencher a credencial dele.
 *
 * ─── O defeito que originou este componente (11/09/2026) ──────────────
 *
 * O painel oferecia TRÊS gateways, numa lista escrita à mão em `Tenants.jsx`:
 * Asaas, MercadoPago e PayTrackMax. O registro do backend tem CINCO, e nenhum
 * deles se chama `paytrackmax`:
 *
 *   - Efí, Cora e Inter não eram escolhíveis por tela nenhuma, apesar de terem
 *     adaptador escrito, ligado e testado desde 23/08/2026;
 *   - `paytrackmax` ERA escolhível e não existe: quem escolhesse recebia
 *     `Gateway "paytrackmax" nao existe no RASTOR` — uma recusa sobre a opção
 *     que o próprio painel acabou de oferecer.
 *
 * Por isso a lista vem do BACKEND e não há cópia aqui. Uma segunda lista foi
 * exatamente o que divergiu.
 *
 * ─── E escolher sem poder preencher não é escolher ────────────────────
 *
 * Só o `select` deixaria o operador escolher a Efí e receber "sem credencial
 * configurada", sem lugar nenhum onde digitar: `tenants.integ_billing_*` são
 * três colunas e só servem ao Asaas, enquanto a Cora precisa de três segredos
 * e o Inter de quatro. Os campos saem de `credenciais`, declarado pelo mesmo
 * registro que o adaptador consome — campo que aparece aqui é campo que
 * alguém lê do outro lado.
 *
 * ─── "Testar" é o que separa salvo de funcionando ─────────────────────
 *
 * O botão AUTENTICA contra o banco e não escreve nada: não cria pagador, não
 * emite cobrança, não move um centavo. Sem ele, a diferença entre credencial
 * certa e errada só apareceria na primeira cobrança de um cliente real.
 */

/**
 * Verde = já falou com a API de verdade; laranja = tem código e nunca falou.
 *
 * Diz "exercitado", e não "em produção": o Mercado Pago foi exercitado em
 * 11/09/2026 contra a API de TESTE, e chamar isso de produção seria a tela
 * afirmando mais do que aconteceu. O quanto cada um andou está na `observacao`,
 * que aparece logo abaixo do seletor.
 */
function selo(g) {
  if (!g) return null
  return g.exercitado
    ? <span className="ios-badge ios-badge-green">exercitado</span>
    : <span className="ios-badge ios-badge-orange">não homologado</span>
}

/**
 * `aoMudar` avisa a TELA, e não só este quadro.
 *
 * Medido em 11/09/2026, ligando o Mercado Pago pela primeira vez: salvar
 * gravava a credencial e recarregava este componente — e a tela em volta
 * continuava com o estado antigo. O quadro dizia "Gateway salvo e credencial
 * gravada" enquanto a faixa acima dele dizia "Sem gateway de pagamento,
 * preencha a credencial no quadro abaixo", e as faturas seguiam sem os botões
 * de emitir, que só aparecem quando a tela sabe que há gateway.
 *
 * Quem acabou de salvar lê a contradição e conclui que não salvou — e a saída
 * (recarregar a página) ninguém adivinha. Recarregar só a si mesmo não basta
 * para um quadro cuja escolha muda o que o resto da tela oferece.
 */
export default function GatewayDeCobranca({ base, urlTeste, urlWebhook, catalogo, aoMudar, titulo = '💳 Gateway de cobrança' }) {
  const [dados, setDados] = useState(null)
  const [tipo, setTipo] = useState('')
  const [credenciais, setCredenciais] = useState({})
  const [salvando, setSalvando] = useState(false)
  const [testando, setTestando] = useState(false)
  const [cadastrando, setCadastrando] = useState(false)
  const [aviso, setAviso] = useState(null)

  // Sem `base` a empresa ainda não existe (cadastro novo): dá para ver o
  // catálogo e escolher, mas não há onde gravar credencial ainda.
  const url = base || catalogo

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get(url)
      setDados(data.data)
      setTipo(data.data.escolhido || '')
      setCredenciais({})
    } catch (e) {
      setAviso({ ok: false, texto: e?.response?.data?.message || 'Não foi possível carregar os gateways.' })
    }
  }, [url])

  useEffect(() => { carregar() }, [carregar])

  const escolhido = (dados?.disponiveis ?? []).find(g => g.chave === tipo) ?? null

  async function salvar() {
    if (!base) return
    setSalvando(true)
    setAviso(null)
    try {
      const { data } = await api.put(base, { tipo, credenciais })
      // Segredo nunca volta do servidor: limpar os campos depois de gravar é o
      // que faz o marcador "Gravado — digite para trocar" aparecer, em vez de
      // o valor digitado ficar na tela parecendo que veio de lá.
      setCredenciais({})
      setAviso({ ok: true, texto: data.message || 'Gateway salvo.' })
      await carregar()
      await aoMudar?.()
    } catch (e) {
      setAviso({ ok: false, texto: e?.response?.data?.message || 'Não foi possível salvar.' })
    } finally {
      setSalvando(false)
    }
  }

  /**
   * O caminho do teste vem PRONTO da tela, e não montado aqui.
   *
   * Não é estilo: `api.post(base + '/testar')` é invisível para a guarda
   * `rotas-com-tela`, que varre o painel procurando caminhos literais. Ela
   * reprovou as duas rotas de teste como "rota que nenhuma tela chama" — e
   * estaria certa, porque uma rota que só aparece concatenada é uma rota que
   * ninguém encontra ao procurar quem a usa.
   */
  async function testar() {
    if (!urlTeste) return
    setTestando(true)
    setAviso(null)
    try {
      const { data } = await api.post(urlTeste)
      setAviso({ ok: Boolean(data.data?.ok), texto: data.data?.mensagem || 'Sem resposta do gateway.' })
    } catch (e) {
      setAviso({ ok: false, texto: e?.response?.data?.message || 'Falha ao testar a conexão.' })
    } finally {
      setTestando(false)
    }
  }

  /**
   * Cadastra o webhook NO gateway — só para quem não tem painel onde fazê-lo.
   *
   * O Banco Inter é o único dos cinco sem painel de webhook: o endereço só
   * entra por API. Sem este botão, o passo dependeria de alguém com acesso ao
   * servidor rodar um script — e quem liga o gateway por aqui não teria como
   * saber que ele existe. Configuração invisível é configuração que ninguém
   * faz, e o resultado é o pior estado de uma cobrança: o cliente paga, a
   * fatura fica pendente e a régua persegue quem já pagou.
   *
   * O endereço NÃO é enviado: quem o monta é o servidor, com o id da empresa
   * da sessão. Ver `registrarWebhookDaEmpresa`.
   *
   * Caminho literal, e não `base + '/webhook'`: concatenação é invisível para
   * a guarda `rotas-com-tela`, e rota que só aparece concatenada é rota que
   * ninguém encontra ao procurar quem a usa.
   */
  async function cadastrarWebhook() {
    if (!urlWebhook) return
    setCadastrando(true)
    setAviso(null)
    try {
      const { data } = await api.post(urlWebhook)
      setAviso({ ok: Boolean(data.data?.ok), texto: data.data?.mensagem || 'Sem resposta do gateway.' })
    } catch (e) {
      setAviso({ ok: false, texto: e?.response?.data?.message || 'Falha ao cadastrar o webhook.' })
    } finally {
      setCadastrando(false)
    }
  }

  if (!dados) return null

  return (
    <div className="ios-card" style={{ padding: 18, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div style={{ fontWeight: 700 }}>{titulo}</div>
        {selo(escolhido)}
      </div>

      <div className="ios-form-row">
        <label>Gateway</label>
        <select value={tipo} onChange={e => { setTipo(e.target.value); setCredenciais({}); setAviso(null) }}>
          <option value="">Nenhum</option>
          {/* Quem aparece aqui e decisao DO REGISTRO (`selecionavel` em
              services/billing/registro.ts), e nao desta tela: lista de gateway
              escrita no painel ja divergiu nos dois sentidos — oferecia um que
              nao existia e escondia tres que existiam (11/09/2026). */}
          {dados.disponiveis.filter(g => g.selecionavel !== false).map(g => (
            <option key={g.chave} value={g.chave}>
              {g.nome}{g.exercitado ? '' : ' (não homologado)'}
            </option>
          ))}
        </select>
      </div>

      {escolhido?.observacao && (
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: '8px 0 4px' }}>
          {escolhido.observacao}
        </div>
      )}

      {/* A credencial antiga do Asaas mora nas colunas do cadastro da empresa, e
          é de lá que a cobrança sai enquanto não houver credencial aqui. Sem
          este aviso, o formulário apareceria vazio para quem está emitindo
          normalmente — e alguém "consertaria" o que não está quebrado. */}
      {dados.legado && (
        <div style={{ fontSize: 13, color: 'var(--color-orange, #FF9500)', margin: '8px 0' }}>
          A credencial em uso é a antiga, gravada no cadastro da empresa. Preencher abaixo passa a valer no lugar dela.
        </div>
      )}

      {escolhido && (
        <div className="ios-list" style={{ marginTop: 8 }}>
          {escolhido.credenciais.map(c => (
            <div className="ios-form-row" key={c.campo}>
              <label>{c.rotulo}</label>
              <input
                type={c.segredo ? 'password' : 'text'}
                /*
                 * Campo ABERTO volta preenchido; segredo, nunca.
                 *
                 * O que obrigou a separar os dois foi a URL da API: é ela que
                 * diz em que ambiente a empresa está, e "Gravado" não responde
                 * isso. Quem não consegue LER a URL só descobre que estava em
                 * produção quando a cobrança de teste chega ao cliente.
                 *
                 * Não digitar continua significando "não mexi": o valor
                 * mostrado não entra em `credenciais`, então o PUT não o
                 * reenvia e o gravado permanece.
                 */
                value={credenciais[c.campo] ?? (c.segredo ? '' : (dados.abertos?.[c.campo] ?? ''))}
                placeholder={
                  c.segredo && dados.definidos?.[c.campo]
                    ? 'Gravado — digite para trocar'
                    : (c.ajuda || c.rotulo)
                }
                onChange={e => setCredenciais({ ...credenciais, [c.campo]: e.target.value })}
              />
            </div>
          ))}
        </div>
      )}

      {escolhido && escolhido.credenciais.some(c => c.ajuda) && (
        <ul style={{ fontSize: 12, color: 'var(--color-text-secondary)', margin: '10px 0 0 18px' }}>
          {escolhido.credenciais.filter(c => c.ajuda).map(c => (
            <li key={c.campo}><strong>{c.rotulo}:</strong> {c.ajuda}</li>
          ))}
        </ul>
      )}

      {/*
        O endereço que a empresa cola no painel do banco — do gateway
        SELECIONADO, e não do gravado. Mostrar o do gravado fazia a tela exibir
        o endereço da Efí com "Mercado Pago" escolhido logo acima: um endereço
        plausível, que o gateway aceita cadastrar e que nunca casaria com
        cobrança nenhuma.
        Sem ele, quem abre a conta não tem como saber o que cadastrar — o id da
        empresa não aparece em lugar nenhum do painel. E errar não dá erro
        visível: o banco entrega a um 404, desiste, e a partir daí o cliente
        paga e a fatura fica pendente para sempre, com a régua perseguindo quem
        já pagou. Foi o que aconteceu em 28/08/2026 com o Asaas.
      */}
      {tipo && dados.webhooks?.[tipo] && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
            Cadastre este endereço no painel do gateway (notificações / webhook):
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <code style={{
              flex: 1, fontSize: 12, padding: '8px 10px', borderRadius: 8, overflowX: 'auto',
              background: 'var(--color-fill-secondary, rgba(120,120,128,0.12))', whiteSpace: 'nowrap',
            }}>
              {dados.webhooks[tipo]}
            </code>
            <button
              type="button"
              className="ios-btn ios-btn-plain"
              onClick={() => {
                navigator.clipboard?.writeText(dados.webhooks[tipo])
                setAviso({ ok: true, texto: 'Endereço copiado.' })
              }}
            >
              Copiar
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6 }}>
            Sem ele o pagamento é confirmado no banco e o RASTOR não fica sabendo: a fatura
            continua pendente e a cobrança segue indo para quem já pagou.
          </div>
        </div>
      )}

      {!base && (
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 10 }}>
          Salve a empresa primeiro — a credencial é gravada depois que ela existe.
        </div>
      )}

      {aviso && (
        <div style={{
          marginTop: 12, padding: '10px 12px', borderRadius: 8, fontSize: 13,
          background: aviso.ok ? 'rgba(52,199,89,0.12)' : 'rgba(255,59,48,0.10)',
          color: aviso.ok ? 'var(--color-green, #34C759)' : 'var(--color-red, #FF3B30)',
        }}>
          {aviso.texto}
        </div>
      )}

      {base && (
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button type="button" className="ios-btn ios-btn-primary" onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando...' : 'Salvar gateway'}
          </button>
          {/* Só aparece depois de escolhido e salvo: sem gateway ativo não há o
              que testar, e um botão que só sabe falhar ensina a ignorá-lo. */}
          {dados.escolhido && urlTeste && (
            <button type="button" className="ios-btn ios-btn-plain" onClick={testar} disabled={testando}>
              {testando ? 'Testando...' : 'Testar conexão'}
            </button>
          )}
          {/* `cadastraWebhook` vem do ADAPTADOR montado, e não de uma lista
              nesta tela: quem cadastra no painel do banco não recebe um botão
              que só sabe responder "aqui não". */}
          {dados.escolhido && urlWebhook && dados.cadastraWebhook && (
            <button type="button" className="ios-btn ios-btn-plain" onClick={cadastrarWebhook} disabled={cadastrando}>
              {cadastrando ? 'Cadastrando...' : 'Cadastrar webhook'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
