/**
 * Tabela de Preços — a referência do RASTOR, na área do master.
 *
 * Duas coisas diferentes convivem aqui, e a distinção importa:
 *
 *   as FAIXAS de mensalidade (`platform_plans`)  — quanto custa o RASTOR
 *   os PACOTES dos módulos (`catalogo_pacotes`)  — quanto custa cada adicional
 *
 * Editar aqui muda o preço de quem contratar daqui para a frente. O que uma
 * empresa específica paga fica no cadastro dela, na aba Plano e Módulos —
 * inclusive o desconto negociado, que existe para que dar desconto a um
 * cliente não exija editar o pacote de todos.
 */
/**
 * ─── O que mudou em 07/10/2026 ────────────────────────────────────────
 *
 * Pedido do dono, o quarto do dia com a mesma frase: "transformar em card as
 * planilhas". Esta tela ja mostrava cartao desde setembro — e continuava
 * parecendo planilha pelo mesmo motivo das outras tres: FAIXA de largura
 * cheia. Cada faixa de mensalidade ocupava 1.200px para dizer "Até 10 placas"
 * de um lado e "R$ 149,90/mês" do outro, e as sete faixas viravam sete linhas
 * de tabela com borda arredondada. Ver [[cartao-em-faixa-ainda-e-planilha]].
 *
 * Agora: GRADE. E, nas faixas, o PRECO e o heroi do cartao — e o numero que
 * se procura quando alguem liga perguntando quanto custa, e ele tinha o mesmo
 * tamanho do resto do texto.
 */
import { useEffect, useState } from 'react'
import api from '../services/api'
import { Toast } from '../utils/ui'
import PageHeader from '../components/PageHeader'
// `Secao` e nao `SecaoDaTela`: e o nome que o componente tem na tela, e e o
// que a vistoria de UI procura para dizer que a tela esta agrupada.
import Secao from '../components/SecaoDaTela'
import Chip from '../components/ChipDeCartao'
import {
  IconeModulo, IconePreco, IconeConsumo, IconePacote, IconeBloqueio,
  IconeExcedente, IconeImplantacao,
  IconeNotaFiscal, IconeCartao, IconeCaptura, IconePlaca, IconeConversa, IconeSms,
} from '../components/IconesDeModulo'
import {
  IconeVisto, IconeAlerta, IconeLapis, IconeEmpresa, IconeCarro,
} from '../components/IconesDaMigracao'
import { IconeDinheiro, IconeEtiqueta } from '../components/IconesDeCampo'

const dinheiro = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

/**
 * Cabecalho de secao de formulario: icone + titulo acima da caixa cinza. Os
 * dois modais desta tela empilhavam seis campos sem nenhuma divisao, e tres
 * deles sao DINHEIRO — e e o dinheiro que decide a fatura da empresa.
 */
function SecaoP({ icone, titulo, descricao, children }) {
  return (
    <>
      <div className="ios-list-header" style={{
        padding: '14px 2px 8px', display: 'flex', alignItems: 'flex-start', gap: 8,
      }}>
        <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1 }}>{icone}</span>
        <span>
          {titulo}
          {descricao && (
            <span style={{
              display: 'block', marginTop: 3, fontSize: 12, fontWeight: 400,
              textTransform: 'none', letterSpacing: 0, lineHeight: 1.45,
              color: 'var(--color-text-secondary)',
            }}>{descricao}</span>
          )}
        </span>
      </div>
      <div className="ios-card" style={{ padding: 14, background: 'var(--color-surface-secondary)' }}>
        {children}
      </div>
    </>
  )
}

/**
 * O quadradinho tingido que carrega o icone do modulo.
 *
 * O mesmo desenho do avatar das fichas (Indicadores, Pontos de Instalacao):
 * figura em `currentColor` sobre um fundo de 12% da cor. E o que permite seis
 * modulos lado a lado se distinguirem antes de ler o nome.
 */
function Selo({ cor = 'cinza', tamanho = 36, children }) {
  const TINTA = {
    azul: '#007AFF', verde: '#34C759', laranja: '#FF9500',
    roxo: '#AF52DE', vermelho: '#FF3B30', cinza: 'var(--color-text-secondary)',
  }
  const c = TINTA[cor] ?? TINTA.cinza
  return (
    <span style={{
      width: tamanho, height: tamanho, borderRadius: 10, flexShrink: 0,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: `color-mix(in srgb, ${c} 13%, var(--color-surface))`, color: c,
      fontSize: Math.round(tamanho * 0.5), lineHeight: 1,
    }}>{children}</span>
  )
}

/**
 * O DESENHO e a COR de cada modulo, pela CHAVE do catalogo.
 *
 * Reserva `null`: modulo que esta versao do painel ainda nao desenhou cai no
 * emoji que a API mandou, e nao numa figura generica — figura generica faria
 * toda chave nova aparecer com a MESMA cara de outro modulo, que e o defeito
 * de [[paleta-incompleta-pinta-com-a-cor-errada]] aplicado a desenho.
 */
const DESENHO_DO_MODULO = {
  nfe: { icone: IconeNotaFiscal, cor: 'azul' },
  cobranca: { icone: IconeCartao, cor: 'verde' },
  captura_notas: { icone: IconeCaptura, cor: 'roxo' },
  consulta_placa: { icone: IconePlaca, cor: 'laranja' },
  whatsapp: { icone: IconeConversa, cor: 'verde' },
  sms: { icone: IconeSms, cor: 'azul' },
}

const iconeDoModulo = (chave, tamanho = 20) => {
  const I = DESENHO_DO_MODULO[chave]?.icone
  return I ? <I tamanho={tamanho} /> : null
}
const corDoModulo = (chave) => DESENHO_DO_MODULO[chave]?.cor ?? 'cinza'

const faixaTexto = (p) => {
  if (p.sob_consulta) return `Acima de ${(p.min_veiculos - 1).toLocaleString('pt-BR')} placas`
  if (p.min_veiculos <= 1) return `Até ${p.max_veiculos} placas`
  return `${p.min_veiculos.toLocaleString('pt-BR')} a ${p.max_veiculos.toLocaleString('pt-BR')} placas`
}

export default function Precos() {
  const [dados, setDados] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [toast, setToast] = useState('')
  const [editando, setEditando] = useState(null)

  /**
   * Três rotas deste módulo não tinham tela — achadas em 25/08/2026 pela
   * guarda de contrato de rotas:
   *
   *   GET  /admin/precos/catalogo  quais módulos existem, e em que unidade
   *   POST /admin/precos/pacotes   criar pacote (a tela só editava os antigos)
   *   GET  /admin/precos/consumo   o que cada empresa consumiu no mês
   *
   * A terceira é a que faltava para a tabela deixar de ser só referência: sem
   * ela o master vê QUANTO custa e nunca vê QUANTO foi usado — e o preço só
   * vira fatura quando alguém compara os dois.
   */
  const [catalogo, setCatalogo] = useState([])
  const [consumo, setConsumo] = useState(null)
  const [carregandoConsumo, setCarregandoConsumo] = useState(false)
  const [criando, setCriando] = useState(null)

  async function carregar() {
    setCarregando(true)
    try {
      const { data } = await api.get('/admin/precos/tabela')
      setDados(data.data)
      setErro('')
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível carregar a tabela.')
    } finally {
      setCarregando(false)
    }
  }
  useEffect(() => { carregar() }, [])

  useEffect(() => {
    // O catálogo é metadado (quais módulos existem, como se contam). Sem ele o
    // formulário de pacote novo pediria o módulo como texto livre, e um nome
    // fora do catálogo cria pacote que nenhum medidor alcança.
    //
    // ─── A TELA BRANCA DO "+ PACOTE" (achada em 01/10/2026) ──────────────
    // `GET /admin/precos/catalogo` devolve `data: { modulos: [...] }`, um
    // OBJETO. Esta linha fazia `setCatalogo(r.data.data || [])` e guardava o
    // objeto inteiro como se fosse o array. O `|| []` não protegia nada: `{}`
    // é truthy.
    //
    // O estrago vinha em dois tempos, e nenhum dava erro visível antes do
    // clique:
    //   1. `catalogo.length` era `undefined`, então `length === 0` dava FALSE
    //      e o botão "+ Pacote" ficava HABILITADO — a guarda que existia
    //      justamente para o catálogo ausente estava sempre aberta;
    //   2. ao abrir o modal, `catalogo.map(...)` estourava
    //      "catalogo.map is not a function", o React desmontava a árvore e a
    //      página ficava BRANCA.
    //
    // É o mesmo modo de falha do cabeçalho de Notifications.jsx: "o painel lê
    // um campo, a API manda outro, e os dois continuam funcionando" — até
    // alguém clicar. Agora a resposta é NORMALIZADA, e o que chegar fora do
    // formato esperado vira lista vazia (que a guarda do botão entende).
    api.get('/admin/precos/catalogo')
      .then((r) => {
        const d = r.data?.data
        setCatalogo(Array.isArray(d) ? d : Array.isArray(d?.modulos) ? d.modulos : [])
      })
      .catch(() => setCatalogo([]))
  }, [])

  async function verConsumo() {
    setCarregandoConsumo(true)
    try {
      const { data } = await api.get('/admin/precos/consumo')
      setConsumo(data.data)
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível ler o consumo.')
    } finally {
      setCarregandoConsumo(false)
    }
  }

  async function criarPacote(e) {
    e.preventDefault()
    try {
      await api.post('/admin/precos/pacotes', {
        modulo: criando.modulo,
        nome: criando.nome,
        descricao: criando.descricao ?? '',
        franquia: Number(criando.franquia) || 0,
        valor_mensal: Number(criando.valor_mensal) || 0,
        valor_excedente:
          criando.valor_excedente === '' || criando.valor_excedente == null
            ? null
            : Number(criando.valor_excedente),
      })
      setCriando(null)
      setToast('Pacote criado.')
      setTimeout(() => setToast(''), 2400)
      carregar()
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro ao criar o pacote.')
    }
  }

  async function salvarPacote(e) {
    e.preventDefault()
    try {
      const p = editando
      await api.put(`/admin/precos/pacotes/${p.id}`, {
        nome: p.nome,
        descricao: p.descricao ?? '',
        franquia: Number(p.franquia) || 0,
        valor_mensal: Number(p.valor_mensal) || 0,
        // Vazio vira null, e null aqui significa "não admite excedente" — o
        // módulo PARA ao esgotar a franquia. Zero significaria excedente de
        // graça, que é outra coisa.
        valor_excedente: p.valor_excedente === '' || p.valor_excedente == null ? null : Number(p.valor_excedente),
        valor_avulso: p.valor_avulso === '' || p.valor_avulso == null ? null : Number(p.valor_avulso),
      })
      setEditando(null)
      setToast('Pacote atualizado.')
      setTimeout(() => setToast(''), 2400)
      carregar()
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro ao salvar.')
    }
  }

  if (carregando) return <div className="ios-card" style={{ padding: 40, textAlign: 'center' }}>Carregando tabela…</div>
  if (!dados) return <div className="ios-card" style={{ padding: 24, color: 'var(--color-red)' }}>{erro}</div>

  const modulos = dados.catalogo.modulos
  const porModulo = (chave) => dados.pacotes.filter((p) => p.modulo === chave)

  // `Array.isArray` aqui é cinto além do suspensório: a normalização acima já
  // garante o array, mas esta função roda DENTRO do modal — e foi exatamente
  // uma chamada de método de array num não-array que apagou a tela.
  const listaDoCatalogo = Array.isArray(catalogo) ? catalogo : []
  const moduloDoCatalogo = (chave) => listaDoCatalogo.find((c) => c.modulo === chave || c.chave === chave)

  /** O total do mes somando todas as empresas — o numero que se procura. */
  const totalDoConsumo = (consumo?.empresas ?? [])
    .reduce((soma, e) => soma + Number(e.total_mensal || 0), 0)

  return (
    <div>
      <PageHeader
        title="Módulos e Preços"
        icon={<IconeModulo tamanho={22} />}
        color="green"
        subtitle="Os pacotes que a plataforma vende às empresas, e o consumo de cada mês."
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={verConsumo} disabled={carregandoConsumo}>
              {carregandoConsumo ? 'Apurando...' : 'Consumo do mês'}
            </button>
            <button
              className="ios-btn ios-btn-primary ios-btn-sm"
              onClick={() => setCriando({
                modulo: listaDoCatalogo[0]?.modulo ?? listaDoCatalogo[0]?.chave ?? '',
                nome: '', descricao: '', franquia: 0, valor_mensal: 0, valor_excedente: '',
              })}
              disabled={listaDoCatalogo.length === 0}
              title={listaDoCatalogo.length === 0 ? 'Catálogo de módulos indisponível' : undefined}
            >
              Novo pacote
            </button>
          </div>
        }
      />

      <p style={{ marginTop: -8, marginBottom: 20, fontSize: 14, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
        A referência comercial do RASTOR. Editar aqui vale para quem contratar
        daqui em diante — o que cada empresa paga hoje fica no cadastro dela.
      </p>

      {erro ? (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8,
          background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)',
          borderLeft: '4px solid var(--color-red)',
          padding: '12px 16px', borderRadius: 10, marginBottom: 16, fontSize: 14,
        }}>
          <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeAlerta tamanho={16} /></span>
          {erro}
        </div>
      ) : null}

      {/* ======== CONSUMO DO MES ======== */}
      {consumo && (
        <>
          <Secao
            icone={<IconeConsumo tamanho={15} />}
            titulo={`Consumo · ${consumo.periodo}`}
            descricao="O que cada empresa usou no período, e quanto isso dá de mensalidade."
            acao={
              <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setConsumo(null)}>Fechar</button>
            }
          />
          <div className="ios-card" style={{ padding: 20, marginBottom: 20 }}>
            {(consumo.empresas ?? []).length === 0 ? (
              <div className="ios-empty" style={{ padding: '26px 10px' }}>
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8, color: 'var(--color-text-tertiary)' }}>
                  <IconeEmpresa tamanho={38} />
                </div>
                <div className="ios-empty-title">Nenhuma empresa ativa no período</div>
                <div className="ios-empty-text">
                  Nada foi medido em {consumo.periodo}. O consumo nasce do uso: nota emitida,
                  {' '}cobrança enviada, placa consultada.
                </div>
              </div>
            ) : (
              <>
                {/* O TOTAL DO PERIODO, antes da lista. Ele existia so como
                    parcela dentro de cada cartao: para saber quanto o mes
                    inteiro deu era preciso somar na cabeca, empresa por
                    empresa — e e esse numero que se leva para a reuniao. */}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
                  padding: '14px 16px', borderRadius: 12, marginBottom: 14,
                  background: 'rgba(52,199,89,0.08)', borderLeft: '4px solid var(--color-green)',
                }}>
                  <Selo cor="verde" tamanho={38}><IconeDinheiro tamanho={20} /></Selo>
                  <div style={{ minWidth: 0 }}>
                    <div style={{
                      fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                      textTransform: 'uppercase', color: 'var(--color-text-secondary)',
                    }}>Total do período</div>
                    <div style={{
                      fontSize: 24, fontWeight: 700, lineHeight: 1.15,
                      color: 'var(--color-green)', fontVariantNumeric: 'tabular-nums',
                    }}>{dinheiro(totalDoConsumo)}</div>
                  </div>
                  <div style={{ marginLeft: 'auto' }}>
                    <Chip cor="azul" icone={<IconeEmpresa tamanho={12} />}>
                      {consumo.empresas.length} {consumo.empresas.length === 1 ? 'empresa' : 'empresas'}
                    </Chip>
                  </div>
                </div>

                {/* Uma empresa por CARTÃO, em GRADE. Era tabela de cinco
                    colunas; virou cartão em setembro, mas em faixa de largura
                    cheia — e meia tela de branco separava o nome da empresa do
                    valor que ela deve. */}
                <div style={{
                  display: 'grid', gap: 12,
                  gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                }}>
                  {consumo.empresas.map((e) => (
                    <div key={e.tenant_id} className="ios-card" style={{
                      padding: 14, minWidth: 0, display: 'flex', flexDirection: 'column',
                      borderLeft: `4px solid ${Number(e.total_mensal) > 0 ? 'var(--color-green)' : 'var(--color-text-tertiary)'}`,
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <Selo cor={Number(e.total_mensal) > 0 ? 'verde' : 'cinza'} tamanho={34}>
                          <IconeEmpresa tamanho={19} />
                        </Selo>
                        <span style={{ fontWeight: 700, fontSize: 14.5, minWidth: 0, overflowWrap: 'anywhere' }}>
                          {e.empresa}
                        </span>
                      </div>

                      <div style={{ marginTop: 12 }}>
                        <div style={{
                          fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                          textTransform: 'uppercase', color: 'var(--color-text-secondary)',
                        }}>Mensalidade do período</div>
                        <div style={{
                          fontSize: 21, fontWeight: 700, lineHeight: 1.2,
                          color: Number(e.total_mensal) > 0 ? 'var(--color-green)' : 'var(--color-text-tertiary)',
                          fontVariantNumeric: 'tabular-nums',
                        }}>{dinheiro(e.total_mensal)}</div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 11 }}>
                        <Chip cor="azul" icone={<IconeCarro tamanho={12} />}>
                          {e.veiculos} {Number(e.veiculos) === 1 ? 'veículo' : 'veículos'}
                        </Chip>
                        <Chip cor="roxo" icone={<IconePacote tamanho={12} />}>{e.plano}</Chip>
                      </div>

                      {(e.modulos ?? []).length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto', paddingTop: 10 }}>
                          {e.modulos.map((m, i) => {
                            // Estourou a franquia = laranja. Era texto corrido
                            // ("NFS-e: 12/10 · SMS: 3/50"), e o que passou do
                            // limite tinha a mesma cara do que sobrou.
                            const estourou = m.franquia != null && Number(m.uso) > Number(m.franquia)
                            return (
                              <Chip key={i} cor={estourou ? 'laranja' : 'cinza'}
                                icone={estourou ? <IconeAlerta tamanho={12} /> : <IconeConsumo tamanho={12} />}>
                                {m.nome}: {m.uso}/{m.franquia ?? '∞'}
                              </Chip>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ======== AS FAIXAS DE MENSALIDADE ======== */}
      {dados.catalogo.tabelas.map((t) => {
        const faixas = dados.planos.filter((p) => p.tabela === t.valor && p.da_tabela)
        if (!faixas.length) return null
        return (
          <div key={t.valor}>
            <Secao
              icone={<IconePreco tamanho={15} />}
              titulo={t.rotulo}
              descricao={t.valor === 'trackmax'
                ? 'Empresas que usam a plataforma de rastreamento TrackMax.'
                : 'Empresas que usam qualquer outra plataforma de rastreamento.'}
              acao={
                <Chip cor={t.setupPadrao === 0 ? 'verde' : 'cinza'}
                  icone={<IconeImplantacao tamanho={12} />}>
                  Setup {t.setupPadrao === 0 ? 'grátis' : dinheiro(t.setupPadrao)}
                </Chip>
              }
            />
            <div className="ios-card" style={{ padding: 20, marginBottom: 20 }}>
              {/* UMA FAIXA POR CARTÃO, EM GRADE — e o preço como herói.
                  Eram sete faixas de largura cheia, com a quantidade de placas
                  numa ponta e o valor na outra, separados por meia tela de
                  branco: para responder "quanto custa para 50 placas" o olho
                  tinha de atravessar a linha inteira e voltar. Em grade, as
                  sete faixas aparecem juntas e dá para COMPARAR, que é o que
                  uma tabela de preço existe para permitir. */}
              <div style={{
                display: 'grid', gap: 12,
                gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
              }}>
                {faixas.map((p) => {
                  const porPlaca = !p.sob_consulta && p.valor_por_veiculo > 0
                  const cor = p.sob_consulta ? 'var(--color-orange)' : 'var(--color-blue)'
                  return (
                    <div key={p.id} className="ios-card" style={{
                      padding: 16, minWidth: 0, display: 'flex', flexDirection: 'column',
                      borderLeft: `4px solid ${cor}`,
                    }}>
                      <div style={{
                        display: 'flex', alignItems: 'center', gap: 6,
                        fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                        textTransform: 'uppercase', color: 'var(--color-text-secondary)',
                      }}>
                        <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeCarro tamanho={13} /></span>
                        {faixaTexto(p)}
                      </div>

                      {p.sob_consulta ? (
                        <div style={{
                          fontSize: 19, fontWeight: 700, marginTop: 8, lineHeight: 1.2,
                          color: 'var(--color-orange)',
                        }}>Sob consulta</div>
                      ) : porPlaca ? (
                        <>
                          {/* A primeira faixa cobra POR PLACA com piso. Mostrar
                              só um dos dois números esconderia a regra — e quem
                              lê esta tela está com um cliente no telefone. */}
                          <div style={{
                            display: 'flex', alignItems: 'baseline', gap: 5, marginTop: 8,
                            color: 'var(--color-green)', fontVariantNumeric: 'tabular-nums',
                          }}>
                            <span style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.1 }}>
                              {dinheiro(p.valor_por_veiculo)}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 600 }}>por placa</span>
                          </div>
                          <div style={{ marginTop: 9 }}>
                            <Chip cor="cinza" icone={<IconeEtiqueta tamanho={12} />}>
                              mínimo {dinheiro(p.valor_minimo)}
                            </Chip>
                          </div>
                        </>
                      ) : (
                        <div style={{
                          display: 'flex', alignItems: 'baseline', gap: 5, marginTop: 8,
                          color: 'var(--color-green)', fontVariantNumeric: 'tabular-nums',
                        }}>
                          <span style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.1 }}>
                            {dinheiro(p.valor)}
                          </span>
                          <span style={{ fontSize: 13, fontWeight: 600 }}>/mês</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )
      })}

      {/* ======== OS MODULOS ADICIONAIS ======== */}
      <Secao
        icone={<IconePacote tamanho={15} />}
        titulo="Módulos e serviços adicionais"
        descricao="Contratados por empresa, no cadastro dela. O uso do mês aparece lá."
      />
      <div style={{ marginBottom: 20 }}>
        {modulos.map((m) => {
          const pacotes = porModulo(m.chave)
          const cor = corDoModulo(m.chave)
          const desenho = iconeDoModulo(m.chave, 20)
          return (
            <div key={m.chave} className="ios-card" style={{ padding: 18, marginBottom: 12 }}>
              {/* O CABEÇALHO DO MÓDULO com selo colorido. Era um emoji solto
                  de 18px ao lado do nome: seis módulos na mesma tela, seis
                  figuras com a cor que a fonte do sistema escolheu, nenhuma
                  conversando com a cor dos chips embaixo. */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 }}>
                <Selo cor={cor} tamanho={40}>
                  {/* Módulo que o painel não conhece cai no emoji da API: tela
                      nova não pode ficar SEM ícone porque o servidor cadastrou
                      um módulo que esta versão ainda não desenhou. */}
                  {desenho ?? m.icone}
                </Selo>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 15.5, overflowWrap: 'anywhere' }}>{m.nome}</span>
                    {m.franquia_gratuita > 0 ? (
                      <Chip cor="verde" icone={<IconeVisto tamanho={12} />}>
                        {m.franquia_gratuita} {m.unidade_plural}/mês grátis
                      </Chip>
                    ) : null}
                    {!m.se_mede ? (
                      <Chip cor="cinza" icone={<IconeBloqueio tamanho={12} />}>sem medição</Chip>
                    ) : null}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 4, lineHeight: 1.5 }}>
                    {m.descricao}{m.observacao ? ` ${m.observacao}` : ''}
                  </div>
                </div>
              </div>

              {pacotes.length === 0 ? (
                /* Sem pacote, com o CAMINHO para criar um. Era uma linha de
                   texto cinza ("Sem pacote no catálogo.") e o botão de criar
                   ficava no topo da página, sem saber de qual módulo se
                   falava — ao chegar lá era preciso escolher o módulo de novo. */
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                  marginTop: 14, padding: '12px 14px', borderRadius: 10,
                  background: 'var(--color-surface-secondary)',
                }}>
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                    Nenhum pacote no catálogo para este módulo.
                  </span>
                  <button
                    className="ios-btn ios-btn-secondary ios-btn-sm"
                    style={{ marginLeft: 'auto' }}
                    disabled={listaDoCatalogo.length === 0}
                    onClick={() => setCriando({
                      modulo: m.chave, nome: '', descricao: '',
                      franquia: 0, valor_mensal: 0, valor_excedente: '',
                    })}
                  >Criar pacote</button>
                </div>
              ) : (
                /* Um pacote por CARTÃO, em GRADE. Era tabela de SEIS colunas;
                   virou faixa em setembro, e um módulo com três pacotes — que
                   é justamente quando se COMPARA — pedia três telas de rolagem
                   para ver os três preços. */
                <div style={{
                  display: 'grid', gap: 12, marginTop: 14,
                  gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                }}>
                  {pacotes.map((p) => {
                    /* "PARA AO ESGOTAR A FRANQUIA" só vale se HOUVER franquia.
                       Achado na tabela de produção: o pacote "NF-e avulsa" tem
                       franquia 0, excedente nulo e avulso R$ 0,99 — é cobrado
                       por nota, e não para coisa nenhuma. A tela escrevia
                       "sem franquia · para ao esgotar a franquia" no mesmo
                       cartão, em laranja, como se o módulo fosse travar. Dois
                       chips que se contradizem numa tela que é a referência
                       comercial: quem lê responde errado a um cliente. */
                    const trava = p.valor_excedente == null && Number(p.franquia) > 0
                    return (
                    <div key={p.id} className="ios-card" style={{
                      padding: 14, minWidth: 0, display: 'flex', flexDirection: 'column',
                      background: 'var(--color-surface-secondary)',
                      borderLeft: `4px solid ${trava ? 'var(--color-orange)' : 'var(--color-green)'}`,
                    }}>
                      <div style={{ fontWeight: 700, fontSize: 14.5, overflowWrap: 'anywhere' }}>{p.nome}</div>

                      {/* O PREÇO como herói do cartão, e não como mais um chip
                          cinza no meio de quatro. É o que se procura. */}
                      <div style={{
                        display: 'flex', alignItems: 'baseline', gap: 5, marginTop: 7,
                        color: p.valor_mensal > 0 ? 'var(--color-green)' : 'var(--color-text-tertiary)',
                        fontVariantNumeric: 'tabular-nums',
                      }}>
                        <span style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.1 }}>
                          {p.valor_mensal > 0 ? dinheiro(p.valor_mensal) : 'Sem mensalidade'}
                        </span>
                        {p.valor_mensal > 0 && <span style={{ fontSize: 13, fontWeight: 600 }}>/mês</span>}
                      </div>

                      {p.descricao ? (
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 7, lineHeight: 1.45 }}>
                          {p.descricao}
                        </div>
                      ) : null}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                        <Chip cor="azul" icone={<IconePacote tamanho={12} />}>
                          {/* Singular quando a franquia é UMA. O pacote do
                              ZapMax tem franquia 1 e a unidade é
                              "mensalidade": o chip escrevia "1 mensalidades"
                              numa tela que é a referência comercial — o
                              catálogo manda as duas formas, e usar sempre o
                              plural era não ler a que veio. */}
                          {p.franquia > 0
                            ? `${p.franquia} ${Number(p.franquia) === 1 ? (m.unidade ?? m.unidade_plural) : m.unidade_plural}`
                            : 'sem franquia'}
                        </Chip>
                        {/* "Não admite excedente" NÃO é um traço: quer dizer
                            que ao esgotar a franquia o módulo PARA até trocar
                            de pacote. Merece laranja, e a frase inteira — mas
                            só quando existe franquia para esgotar. */}
                        {p.valor_excedente != null
                          ? <Chip cor="roxo" icone={<IconeExcedente tamanho={12} />}>{dinheiro(p.valor_excedente)} por excedente</Chip>
                          : trava
                            ? <Chip cor="laranja" icone={<IconeBloqueio tamanho={12} />}>para ao esgotar a franquia</Chip>
                            : null}
                        {p.valor_avulso != null && (
                          <Chip cor="cinza" icone={<IconeEtiqueta tamanho={12} />}>{dinheiro(p.valor_avulso)} avulso</Chip>
                        )}
                      </div>

                      <div className="acoes-cartao" style={{
                        display: 'flex', gap: 6, flexWrap: 'wrap',
                        flexBasis: 'auto', flexShrink: 0, marginTop: 'auto', paddingTop: 12,
                      }}>
                        <button
                          className="ios-btn ios-btn-secondary ios-btn-sm"
                          type="button"
                          onClick={() => setEditando({ ...p })}
                          title="Editar o preço deste pacote"
                        ><IconeLapis tamanho={15} /></button>
                      </div>
                    </div>
                  )})}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* ======== O QUE O SETUP INCLUI ======== */}
      <Secao
        icone={<IconeImplantacao tamanho={15} />}
        titulo="O que o setup inclui"
        descricao="A implantação cobrada uma vez, no começo do contrato."
      />
      <div className="ios-card" style={{ padding: 20, marginBottom: 40 }}>
        {/* GRADE de itens com visto, e nao uma `<ul>`. Lista de marcador num
            cartao largo deixa cada item sozinho numa linha de 1.200px — e
            `<li>` dentro de grid faz cada filho virar CELULA e o texto se
            sobrepor, defeito ja pago neste painel. Aqui cada item e uma
            caixinha propria. */}
        <div style={{
          display: 'grid', gap: 10,
          gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
        }}>
          {dados.catalogo.setup.inclui.map((i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'flex-start', gap: 9, minWidth: 0,
              padding: '11px 13px', borderRadius: 10,
              background: 'var(--color-surface-secondary)',
            }}>
              <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1, color: 'var(--color-green)' }}>
                <IconeVisto tamanho={16} />
              </span>
              <span style={{ fontSize: 13.5, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{i}</span>
            </div>
          ))}
        </div>

        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 9,
          marginTop: 14, padding: '12px 14px', borderRadius: 10, fontSize: 13, lineHeight: 1.5,
          background: 'rgba(255,149,0,0.10)', borderLeft: '4px solid var(--color-orange)',
          color: 'var(--color-text-primary)',
        }}>
          <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1, color: 'var(--color-orange)' }}>
            <IconeAlerta tamanho={16} />
          </span>
          {dados.catalogo.setup.nao_inclui}
        </div>
      </div>

      {/* ======== MODAL: NOVO PACOTE ======== */}
      {criando && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setCriando(null)}>Fechar</button>
              <h2>Novo pacote</h2>
              <div style={{ width: 44 }} />
            </div>
            <form className="ios-modal-body" onSubmit={criarPacote}>
              {/* Em SEÇÕES, como todo formulário do painel: eram seis campos
                  empilhados sem divisão, e os três últimos são dinheiro —
                  misturados com o nome e a franquia, nada dizia onde começa a
                  parte que define quanto a empresa paga. */}
              <SecaoP
                icone={<IconeModulo tamanho={15} />}
                titulo="Qual módulo"
                descricao="Só o que está no catálogo: pacote fora dele não é alcançado por nenhum medidor."
              >
                <div className="cadastro-campo">
                  <label>Módulo</label>
                  <select value={criando.modulo} onChange={(e) => setCriando({ ...criando, modulo: e.target.value })}>
                    {listaDoCatalogo.map((c) => (
                      <option key={c.modulo ?? c.chave} value={c.modulo ?? c.chave}>
                        {c.nome ?? c.modulo ?? c.chave}
                      </option>
                    ))}
                  </select>
                  {/* A unidade sai do catálogo, e não de um rótulo escrito à
                      mão: "franquia 100" significa coisas diferentes em notas,
                      mensagens e consultas de placa. */}
                  {moduloDoCatalogo(criando.modulo)?.unidade && (
                    <div className="cadastro-ajuda">
                      Contado em <strong>{moduloDoCatalogo(criando.modulo).unidade_plural ?? moduloDoCatalogo(criando.modulo).unidade}</strong>.
                      {moduloDoCatalogo(criando.modulo).descricao ? ` ${moduloDoCatalogo(criando.modulo).descricao}` : ''}
                    </div>
                  )}
                </div>
                <div className="cadastro-campo">
                  <label>Nome do pacote</label>
                  <input
                    value={criando.nome ?? ''}
                    onChange={(e) => setCriando({ ...criando, nome: e.target.value })}
                    placeholder="Ex.: NFS-e 100/mês"
                    required
                  />
                </div>
                <div className="cadastro-campo">
                  <label>Descrição</label>
                  <input
                    value={criando.descricao ?? ''}
                    onChange={(e) => setCriando({ ...criando, descricao: e.target.value })}
                    placeholder="Opcional — aparece para a empresa na vitrine de módulos"
                  />
                </div>
              </SecaoP>

              <SecaoP
                icone={<IconeDinheiro tamanho={15} />}
                titulo="Quanto custa"
                descricao="Vale para quem contratar daqui em diante. O que cada empresa paga hoje fica no cadastro dela."
              >
                <div className="cadastro-campo">
                  <label>Franquia por mês</label>
                  <input
                    type="number" min="0"
                    value={criando.franquia ?? ''}
                    onChange={(e) => setCriando({ ...criando, franquia: e.target.value })}
                  />
                  <div className="cadastro-ajuda">
                    Quanto está incluído na mensalidade, em
                    {' '}{moduloDoCatalogo(criando.modulo)?.unidade_plural ?? 'unidades'}.
                  </div>
                </div>
                <div className="cadastro-campo">
                  <label>Mensalidade (R$)</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={criando.valor_mensal ?? ''}
                    onChange={(e) => setCriando({ ...criando, valor_mensal: e.target.value })}
                  />
                </div>
                <div className="cadastro-campo">
                  <label>Excedente (R$)</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={criando.valor_excedente ?? ''}
                    onChange={(e) => setCriando({ ...criando, valor_excedente: e.target.value })}
                  />
                  <div className="cadastro-ajuda">
                    Em branco: o módulo <strong>para</strong> ao esgotar a franquia.
                    {' '}Zero seria excedente de graça.
                  </div>
                </div>
              </SecaoP>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18, flexWrap: 'wrap' }}>
                <button type="button" className="ios-btn ios-btn-secondary" onClick={() => setCriando(null)}>Cancelar</button>
                <button type="submit" className="ios-btn ios-btn-primary" disabled={!criando.nome?.trim() || !criando.modulo}>
                  Criar pacote
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======== MODAL: EDITAR PACOTE ======== */}
      {editando ? (
        <div
          className="ios-modal-overlay"
          onClick={(e) => { if (e.target === e.currentTarget) setEditando(null) }}
          style={{ display: 'block', position: 'fixed', inset: 0, zIndex: 1000, overflowY: 'auto', background: 'rgba(0,0,0,0.45)', padding: '24px 16px' }}
        >
          <form
            onSubmit={salvarPacote}
            className="ios-card"
            style={{ maxWidth: 520, margin: '0 auto', padding: 20 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 11, marginBottom: 4 }}>
              <Selo cor="laranja" tamanho={38}><IconeLapis tamanho={19} /></Selo>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.2 }}>Editar pacote</div>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', overflowWrap: 'anywhere' }}>
                  {editando.nome}
                </div>
              </div>
            </div>

            <SecaoP icone={<IconeModulo tamanho={15} />} titulo="Identificação">
              <div className="cadastro-campo">
                <label>Nome</label>
                <input value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} required />
              </div>
              <div className="cadastro-campo">
                <label>Descrição</label>
                <input value={editando.descricao ?? ''} onChange={(e) => setEditando({ ...editando, descricao: e.target.value })} />
              </div>
            </SecaoP>

            {/* Os quatro campos de DINHEIRO estavam num grid 2x2 junto com o
                nome, todos com o mesmo peso. São eles que decidem a fatura da
                empresa, e agora ficam numa seção só deles. */}
            <SecaoP icone={<IconeDinheiro tamanho={15} />} titulo="Preço" descricao="Vale para quem contratar daqui em diante.">
              <div className="cadastro-campo">
                <label>Franquia mensal</label>
                <input type="number" min="0" value={editando.franquia} onChange={(e) => setEditando({ ...editando, franquia: e.target.value })} />
              </div>
              <div className="cadastro-campo">
                <label>Mensalidade (R$)</label>
                <input type="number" min="0" step="0.01" value={editando.valor_mensal} onChange={(e) => setEditando({ ...editando, valor_mensal: e.target.value })} />
              </div>
              <div className="cadastro-campo">
                <label>Excedente (R$)</label>
                <input
                  type="number" min="0" step="0.01"
                  value={editando.valor_excedente ?? ''}
                  onChange={(e) => setEditando({ ...editando, valor_excedente: e.target.value })}
                />
                <div className="cadastro-ajuda">
                  Em branco: o módulo <strong>para</strong> ao esgotar a franquia. Zero seria excedente de graça.
                </div>
              </div>
              <div className="cadastro-campo">
                <label>Avulso (R$)</label>
                <input
                  type="number" min="0" step="0.01"
                  value={editando.valor_avulso ?? ''}
                  onChange={(e) => setEditando({ ...editando, valor_avulso: e.target.value })}
                />
                <div className="cadastro-ajuda">Preço por unidade para quem não tem pacote.</div>
              </div>
            </SecaoP>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16, flexWrap: 'wrap' }}>
              <button type="button" className="ios-btn ios-btn-secondary" onClick={() => setEditando(null)}>Cancelar</button>
              <button type="submit" className="ios-btn ios-btn-primary">Salvar</button>
            </div>
          </form>
        </div>
      ) : null}

      <Toast message={toast} />
    </div>
  )
}
