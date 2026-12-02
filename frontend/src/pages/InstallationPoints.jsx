import { useState, useEffect } from 'react'
import CrudPage from '../components/CrudPage'
import MapaDoEndereco from '../components/MapaDoEndereco'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'
import api from '../services/api'

/**
 * Pontos de instalacao, em GRADE de cartoes (02/10/2026).
 *
 * A faixa de largura cheia desenhava uma LINHA DE PLANILHA sem cabecalho:
 * "Responsavel: X   Cidade: Y   UF: PR   Valor/Instalacao: R$ 80,00" numa
 * linha so, e meia tela de branco ate a borda direita. Um ponto de instalacao
 * tem pouco dado — cabe num cartao de ~320px, e tres ou quatro cabem na faixa
 * que antes mostrava um.
 *
 * Cidade e valor viram CHIPS coloridos porque sao o que se procura aqui: para
 * onde mando o tecnico, e quanto a empresa paga por instalacao naquele ponto.
 * O telefone entrou na lista (ja existia no formulario e nao aparecia em lugar
 * nenhum): e o cartao que diz para quem ligar antes de mandar o carro.
 */
const columns = [
  { key: 'nome', label: 'Nome' },
  { key: 'cidade', label: 'Cidade', chip: 'gray', chipIcone: '📍' },
  { key: 'valor_por_instalacao', label: 'Valor/Instalação', money: true, chip: 'green', chipIcone: '💰' },
  { key: 'estado', label: 'UF' },
  { key: 'responsavel', label: 'Responsável' },
  { key: 'telefone', label: 'Telefone' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome do Ponto', required: true, secao: 'Ponto', secaoIcone: '📍' },
  { key: 'responsavel', label: 'Responsável', secao: 'Ponto' },
  {
    key: 'endereco', label: 'Endereço', secao: 'Endereço', secaoIcone: '🗺️',
    // A ajuda diz o que o endereço faz, e não o que ele é: com rua e cidade o
    // sistema acha o ponto no mapa ao salvar; sem cidade, não acha.
    ajuda: 'Rua e número. Com a cidade preenchida, o ponto aparece no mapa.',
  },
  { key: 'cidade', label: 'Cidade', secao: 'Endereço' },
  { key: 'estado', label: 'UF', secao: 'Endereço' },
  { key: 'telefone', label: 'Telefone', secao: 'Contato e valor', secaoIcone: '📞' },
  { key: 'valor_por_instalacao', label: 'Valor por Instalação', type: 'number', secao: 'Contato e valor' },
]

const ROTULO = {
  fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
  color: 'var(--color-text-secondary)',
}

/**
 * A FICHA DO PONTO, com o endereço no mapa.
 *
 * Pedido do dono em 06/10/2026: um botão para visualizar o ponto, e o endereço
 * desenhado no mapa dentro do quadro que abre.
 *
 * As contagens de ordens vêm de `GET /installation-points/:id`, que as apura
 * pela COLUNA `installation_point_id` da ordem — e não pelo nome do ponto
 * dentro do endereço, que é como era até hoje e creditava um ponto chamado
 * "CENTRO" por qualquer endereço que tivesse a palavra.
 */
function FichaDoPonto({ ponto, aoFechar }) {
  const [detalhe, setDetalhe] = useState(null)

  useEffect(() => {
    let vivo = true
    api.get(`/installation-points/${ponto.id}`)
      .then(({ data }) => { if (vivo) setDetalhe(data.data) })
      .catch(() => { if (vivo) setDetalhe({ ...ponto, os_stats: null }) })
    return () => { vivo = false }
  }, [ponto])

  const p = detalhe ?? ponto
  const endereco = [p.endereco, [p.cidade, p.estado].filter(Boolean).join('/')].filter(Boolean).join(' — ')
  const stats = detalhe?.os_stats

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>{p.nome}</h2>
          <span style={{ width: 60 }} />
        </div>
        <div className="ios-modal-body">
          <MapaDoEndereco
            latitude={p.latitude} longitude={p.longitude}
            titulo={p.nome} endereco={endereco} altura={220} cor="#0FA3A3"
          />

          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: 12, marginTop: 14,
          }}>
            <div>
              <div style={ROTULO}>Endereço</div>
              <div style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{endereco || '—'}</div>
            </div>
            <div>
              <div style={ROTULO}>Responsável</div>
              <div style={{ fontSize: 15 }}>{p.responsavel || '—'}</div>
            </div>
            <div>
              <div style={ROTULO}>Telefone</div>
              <div style={{ fontSize: 15 }}>
                {p.telefone
                  ? <a href={`tel:${String(p.telefone).replace(/\D/g, '')}`}>{p.telefone}</a>
                  : '—'}
              </div>
            </div>
            <div>
              <div style={ROTULO}>Valor por instalação</div>
              <div style={{ fontSize: 15 }}>
                {p.valor_por_instalacao != null
                  ? `R$ ${Number(p.valor_por_instalacao).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                  : '—'}
              </div>
            </div>
          </div>

          {/* As ordens deste ponto: é o que transforma a ficha em prestação de
              contas com a oficina parceira. */}
          <div style={{ marginTop: 16 }}>
            <div style={{ ...ROTULO, marginBottom: 6 }}>Ordens de serviço neste ponto</div>
            {stats ? (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="ios-badge ios-badge-blue">{stats.total_os} no total</span>
                <span className="ios-badge ios-badge-green">{stats.concluidas} concluídas</span>
                <span className="ios-badge ios-badge-orange">{stats.pendentes} em aberto</span>
              </div>
            ) : (
              <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                {detalhe ? 'Sem ordens registradas neste ponto.' : 'Carregando...'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function InstallationPoints() {
  const [vendo, setVendo] = useState(null)

  // 🏪 e nao as letras "PI": o padrao do painel e icone POR TIPO de coisa, e
  // sigla no lugar do icone ja sobreviveu a tres correcoes por viver fora de
  // onde a vistoria olhava. O ponto de instalacao e a oficina onde o carro
  // entra.
  return (
    <>
      <CrudPage
        title="Pontos de Instalação" pageIcon="🏪" pageColor="teal"
        endpoint="/installation-points"
        columns={columns} formFields={formFields}
        statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
        grade larguraDoCartao={320}
        rowActions={[{
          chave: 'ver',
          // "Mapa", e nao o 🗺️ que esteve aqui desde 07/10/2026. O pedido
          // daquele dia era que o botao dissesse o que entrega — o ponto COM O
          // ENDERECO NO MAPA, e nao "alguma coisa para olhar" —, e o glifo era
          // o jeito de dizer isso num quadrado de 32x32. Com o botao padrao
          // (09/10/2026) a palavra diz melhor, e sem depender de medir tinta.
          rotulo: 'Mapa',
          // A ESQUERDA do lapis (pedido do dono em 07/10/2026: "deixar o ver
          // mapa a esquerda e o editar no meio"). Olhar vem antes de mexer, e
          // sem esta chave o CrudPage poe toda acao do modulo entre o lapis e
          // a lixeira — a leitura ficava espremida entre as duas que escrevem.
          antesDoEditar: true,
          titulo: 'Ver o ponto e o endereço no mapa',
          cor: 'var(--color-blue)',
          // `soLeitura`: abre um quadro, não muda nada — recarregar a lista
          // aqui seria uma consulta a mais sem nada ter mudado.
          soLeitura: true,
          aoClicar: (item) => { setVendo(item) },
        }]}
      />
      {vendo && <FichaDoPonto ponto={vendo} aoFechar={() => setVendo(null)} />}
    </>
  )
}
