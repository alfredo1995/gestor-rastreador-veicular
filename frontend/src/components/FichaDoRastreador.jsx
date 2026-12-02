/**
 * A FICHA DO RASTREADOR — ler o aparelho sem abrir a porta de escrita.
 *
 * Pedido do dono em 09/10/2026, com o print da tela de Rastreadores: "trocar o
 * botao editar por um botao ver, nesse botao que abrir adicionar opção de
 * editar". O cartao tinha lapis e lixeira, e as duas ESCREVEM: para conferir o
 * modelo, o chip ou onde o aparelho esta, era preciso abrir o formulario de
 * edicao — campos abertos e botao Salvar — e sair sem salvar. Abrir a porta de
 * escrita para fazer leitura acaba em dado trocado sem querer, e e a mesma
 * correcao que a Agenda levou em 07/10 e os Pontos de Instalacao antes dela.
 *
 * O que a ficha mostra e o que o CARTAO NAO CABE, e e por isso que ela se
 * paga: o cartao da listagem tem IMEI, modelo, fabricante, tecnologia e
 * status. A ficha responde as outras tres perguntas de quem abre um
 * rastreador:
 *
 *   ONDE ELE ESTA   em qual veiculo, de qual cliente, desde quando
 *   TEM CHIP?       qual ICCID, qual linha, qual operadora
 *   ELE FALOU?      `status_plataforma` e `ultima_comunicacao`
 *
 * As tres so existem em `GET /devices/:id` — `assignments` e `chip` saem de
 * outras tabelas, e a comunicacao foi tirada da listagem em 25/08/2026 para a
 * grade caber. Enquanto a consulta nao volta, o quadro ja desenha o que veio
 * do cartao: ficha que abre vazia parece travada.
 */
import { useState, useEffect } from 'react'
import api from '../services/api'
import IconeDoRastreador from './IconeDoRastreador'
import { IconeChave, IconeEtiqueta, IconeLocal, IconeCelular, IconeDinheiro, IconeNota } from './IconesDeCampo'
import { getStatusBadge } from '../utils/ui'
import { dataBr, dataDoInstanteBr } from '../utils/formatting'
import { corDoModelo } from '../utils/corDoModelo'

const ROTULO = {
  fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
  color: 'var(--color-text-secondary)',
  display: 'flex', alignItems: 'center', gap: 6,
}

/**
 * Um dado da ficha: rotulo com icone em cima, valor embaixo.
 *
 * Campo vazio mostra travessao em vez de sumir — numa ficha de leitura o
 * buraco informa. "Este aparelho nao tem fornecedor" e o que explica por que
 * ele nao entra no relatorio de compras; omitido, quem procura conclui que a
 * tela e que nao mostra.
 */
function Dado({ icone, rotulo, children }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={ROTULO}>
        <span style={{ display: 'inline-flex', flexShrink: 0 }}>{icone}</span>
        {rotulo}
      </div>
      <div style={{ fontSize: 15, marginTop: 3, overflowWrap: 'anywhere' }}>{children}</div>
    </div>
  )
}

function Secao({ icone, titulo, children }) {
  return (
    <div style={{ marginTop: 18 }}>
      <div style={ROTULO}>
        <span style={{ display: 'inline-flex', flexShrink: 0 }}>{icone}</span>
        {titulo}
      </div>
      <div style={{
        marginTop: 8, padding: '12px 14px', borderRadius: 10,
        background: 'var(--color-surface-tertiary)',
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14,
      }}>
        {children}
      </div>
    </div>
  )
}

/** O dinheiro com duas casas; nulo e "nao informado", e nao zero. */
const emReais = (v) => (v == null || v === ''
  ? '—'
  : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`)

/* A montagem de hoje: `status` ativo e sem data de remocao. Remover uma
   montagem e baixa logica (`status='removido'` + `data_remocao`), entao a lista
   vem com o historico inteiro e a linha antiga continua la — pegar a primeira
   mostraria o veiculo ERRADO num aparelho que ja trocou de carro. */
const ehAtiva = (a) => a?.status === 'ativo' && !a?.data_remocao

export default function FichaDoRastreador({ rastreador, aoFechar, aoEditar }) {
  const [detalhe, setDetalhe] = useState(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    api.get(`/devices/${rastreador.id}`)
      .then(({ data }) => { if (vivo) setDetalhe(data.data) })
      /* Erro na consulta NAO apaga o quadro: o que veio do cartao continua
         valendo. Mas ele precisa DIZER que faltou — sem o aviso, um aparelho
         montado apareceria como "em estoque" so porque a consulta falhou, e
         essa e a pior resposta possivel nesta tela. */
      .catch(() => { if (vivo) setErro('Não foi possível carregar a montagem e o chip deste rastreador.') })
    return () => { vivo = false }
  }, [rastreador])

  const d = detalhe ?? rastreador
  const montagens = Array.isArray(detalhe?.assignments) ? detalhe.assignments : []
  const atual = montagens.find(ehAtiva) || null
  const anteriores = montagens.filter((a) => !ehAtiva(a))
  const chip = detalhe?.chip || null
  const linhaDoChip = chip?.linha || chip?.telefone || chip?.numero

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 580 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>Rastreador</h2>
          {/* O "Editar" no alto, do lado oposto ao Fechar: e o mesmo lugar do
              quadro da visita na Agenda, e quem le a ficha e decide corrigir
              procura o verbo onde ja o encontrou antes. */}
          <button className="ios-btn ios-btn-plain" onClick={aoEditar}>Editar</button>
        </div>
        <div className="ios-modal-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <span style={{
              width: 44, height: 44, borderRadius: 12, flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: 'rgba(88,86,214,0.14)',
            }}>
              <IconeDoRastreador aparelho={d} tamanho={26} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              {/* O IMEI com `tabular-nums`: sao 15 digitos que se conferem
                  contra o aparelho na mao, um a um. Fonte proporcional faz o
                  1 e o 7 mudarem de largura e o olho perder a coluna. */}
              <div style={{ fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {d.imei || '—'}
              </div>
              <div style={{ marginTop: 4 }}>{getStatusBadge(d.status)}</div>
            </div>
          </div>

          {erro && (
            <div style={{
              padding: '10px 12px', marginBottom: 14, borderRadius: 10, fontSize: 13,
              background: 'rgba(255,149,0,0.10)', color: 'var(--color-orange)',
            }}>{erro}</div>
          )}

          {/* ONDE ELE ESTA — a primeira coisa, e com destaque proprio.
              Um rastreador ou esta na prateleira ou esta num carro de alguem, e
              as duas respostas levam a acoes opostas (vender/instalar x ligar
              para o cliente). Perdida no meio de "Aquisicao" e "Especificacao",
              ela viraria mais um par rotulo-valor. */}
          <div style={{
            display: 'flex', gap: 10, alignItems: 'flex-start',
            padding: '12px 14px', borderRadius: 10,
            background: atual ? 'rgba(52,199,89,0.10)' : 'var(--color-surface-tertiary)',
          }}>
            <span style={{
              display: 'inline-flex', flexShrink: 0, marginTop: 1,
              color: atual ? 'var(--color-green)' : 'var(--color-text-secondary)',
            }}>
              <IconeLocal tamanho={16} />
            </span>
            <div style={{ fontSize: 13.5, lineHeight: 1.5, minWidth: 0 }}>
              {atual ? (
                <>
                  <strong style={{ fontSize: 15 }}>{atual.placa || 'veículo sem placa'}</strong>
                  {atual.veiculo_modelo ? ` · ${atual.veiculo_modelo}` : ''}
                  <br />
                  {atual.client_nome || 'Cliente não identificado'}
                  {atual.data_instalacao && (
                    <span style={{ color: 'var(--color-text-secondary)' }}>
                      {' '}· montado em {dataBr(atual.data_instalacao)}
                    </span>
                  )}
                </>
              ) : detalhe ? (
                <>
                  <strong>Não está montado em nenhum veículo.</strong>
                  <br />
                  <span style={{ color: 'var(--color-text-secondary)' }}>
                    A montagem com veículo e chip é feita em Dispositivos › Montar Veículo.
                  </span>
                </>
              ) : (
                <span style={{ color: 'var(--color-text-secondary)' }}>Procurando a montagem...</span>
              )}
            </div>
          </div>

          <Secao icone={<IconeChave tamanho={13} />} titulo="Identificação">
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Identificador (ID)">
              {d.identificador || '—'}
            </Dado>
            <Dado icone={<IconeCelular tamanho={13} />} rotulo="Comunicação">
              {/* `status_plataforma` e `ultima_comunicacao` sao o ESPELHO da
                  plataforma, e so existem em quem e sincronizado. Em empresa de
                  modo manual os dois sao nulos, e dizer "nunca comunicou"
                  acusaria de defeito um aparelho que ninguem nunca perguntou.
                  "O cadastro nao diz" e a verdade nesse caso. */}
              {d.ultima_comunicacao
                ? `${d.status_plataforma || 'visto'} · ${dataDoInstanteBr(d.ultima_comunicacao)}`
                : <span style={{ color: 'var(--color-text-secondary)' }}>sem registro de comunicação</span>}
            </Dado>
          </Secao>

          <Secao icone={<IconeEtiqueta tamanho={13} />} titulo="Especificação">
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Modelo">
              {/* A MESMA COR do chip da listagem e do icone la em cima.
                  `corDoModelo` devolve o par `{ cor, fundo }` pronto — nao um
                  nome da paleta de badges —, porque sao 21 modelos para sete
                  nomes de cor, e metade cairia no reserva (que e o AZUL, ou
                  seja, a cor de outro modelo). Modelo em branco devolve `null`
                  e o texto fica sem pastilha. */}
              {d.modelo ? (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', padding: '3px 10px',
                  borderRadius: 999, fontSize: 12, fontWeight: 600, maxWidth: '100%',
                  color: corDoModelo(d.modelo)?.cor ?? 'var(--color-text)',
                  background: corDoModelo(d.modelo)?.fundo ?? 'var(--color-surface-tertiary)',
                }}>{d.modelo}</span>
              ) : '—'}
            </Dado>
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Fabricante">{d.fabricante || '—'}</Dado>
            <Dado icone={<IconeCelular tamanho={13} />} rotulo="Tecnologia">{d.tecnologia || '—'}</Dado>
          </Secao>

          {/* O CHIP. Sem ele, um rastreador montado nao fala — e e a primeira
              coisa que se confere quando o veiculo some do mapa. Vem de
              `chips.device_id`, que e um por aparelho (unico no banco). */}
          <Secao icone={<IconeCelular tamanho={13} />} titulo="Chip">
            {chip ? (
              <>
                <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="ICCID">
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{chip.iccid || '—'}</span>
                </Dado>
                <Dado icone={<IconeCelular tamanho={13} />} rotulo="Linha">{linhaDoChip || '—'}</Dado>
                <Dado icone={<IconeLocal tamanho={13} />} rotulo="Operadora">{chip.operadora || '—'}</Dado>
                <Dado icone={<IconeChave tamanho={13} />} rotulo="APN">{chip.apn || '—'}</Dado>
              </>
            ) : (
              <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', gridColumn: '1 / -1' }}>
                {detalhe
                  ? 'Nenhum chip montado neste rastreador. O vínculo é feito na tela de Chips.'
                  : 'Procurando o chip...'}
              </div>
            )}
          </Secao>

          <Secao icone={<IconeDinheiro tamanho={13} />} titulo="Aquisição">
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Comodato">
              {Number(d.comodato) === 1 ? 'Sim' : 'Não'}
            </Dado>
            <Dado icone={<IconeLocal tamanho={13} />} rotulo="Fornecedor">{d.fornecedor || '—'}</Dado>
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Data da compra">{dataBr(d.data_compra)}</Dado>
            <Dado icone={<IconeDinheiro tamanho={13} />} rotulo="Valor">{emReais(d.valor)}</Dado>
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Lote">{d.lote || '—'}</Dado>
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Contingência">{d.contingencia || '—'}</Dado>
          </Secao>

          {d.observacoes && (
            <div style={{ marginTop: 18 }}>
              <div style={ROTULO}>
                <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeNota tamanho={13} /></span>
                Observações
              </div>
              <div style={{
                marginTop: 6, fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
              }}>{d.observacoes}</div>
            </div>
          )}

          {/* ONDE ELE JA ESTEVE. So aparece quando houve troca: num aparelho
              que nunca saiu do primeiro carro, a secao repetiria a faixa verde
              la de cima. A linha antiga fica porque a remocao e baixa logica —
              e e esse historico que responde "este rastreador ja deu problema
              em outro veiculo?". */}
          {anteriores.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={ROTULO}>
                <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeLocal tamanho={13} /></span>
                Montagens anteriores
              </div>
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {anteriores.map((a) => (
                  <div key={a.id} style={{
                    fontSize: 13, lineHeight: 1.45, padding: '8px 10px', borderRadius: 8,
                    background: 'var(--color-surface-tertiary)', overflowWrap: 'anywhere',
                  }}>
                    <strong>{a.placa || 'veículo sem placa'}</strong>
                    {a.client_nome ? ` · ${a.client_nome}` : ''}
                    <div style={{ color: 'var(--color-text-secondary)' }}>
                      {dataBr(a.data_instalacao)} → {a.data_remocao ? dataDoInstanteBr(a.data_remocao) : '—'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* O MESMO "Editar" do cabecalho, repetido no pe.
              Numa ficha que rola — e esta rola, com chip e historico —, o botao
              do topo some do campo de visao exatamente quando a pessoa termina
              de ler e decide corrigir. Resposta fora do campo de visao ja
              passou por botao morto nesta base antes. */}
          <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
            <button className="ios-btn ios-btn-secondary" style={{ flex: 1 }} onClick={aoEditar}>
              Editar cadastro
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
