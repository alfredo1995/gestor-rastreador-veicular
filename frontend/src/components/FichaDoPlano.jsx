/**
 * A FICHA DO PLANO DA PLATAFORMA — o que o botão de VER abre no cartão.
 *
 * ─── O defeito que isto corrige ───────────────────────────────────────
 *
 * O cartão de "Planos da Plataforma" mostra cinco pílulas (status, teto de
 * veículos, valor, R$ por veículo e quantas empresas usam), e o único jeito de
 * ver qualquer outra coisa era abrir o FORMULÁRIO de edição — uma tela onde
 * toda tecla reescreve a tabela de preços que a plataforma cobra das empresas.
 * Ler dentro da tela que escreve é o mesmo caminho que a ficha do Lead, a do
 * Indicador e a do Ponto de Instalação já tinham fechado (06–07/10/2026).
 *
 * E o formulário também NÃO mostra tudo: `min_veiculos`, `valor_minimo`,
 * `setup`, `sob_consulta`, `referencia` e `ordem` existem na tabela, decidem
 * quanto a empresa paga, e não tinham lugar nenhum na interface. Quem quisesse
 * saber se a faixa "51 a 100" começa em 51 ou em 1 tinha de consultar o banco.
 *
 * ─── Por que a ficha BUSCA, em vez de usar a linha da listagem ────────
 *
 * Porque a listagem (`GET /admin/platform-plans`) devolve nove campos
 * escolhidos a mão — exatamente os do cartão — e nenhum dos seis acima. Quem
 * traz o registro inteiro, mais as empresas que estão no plano, é o
 * `GET /admin/platform-plans/:id`. A faixa do topo usa o item que já está em
 * mãos, então a ficha abre preenchida e só o miolo espera a resposta: modal
 * que abre em branco parece travado.
 */
import { useState, useEffect } from 'react'
import api from '../services/api'
import Dado, { GradeDeDados } from './DadoDeFicha'
import Chip from './ChipDeCartao'
import { getStatusBadge } from '../utils/ui'
import { dataDoInstanteBr } from '../utils/formatting'
import { IconeDinheiro, IconeEtiqueta, IconeDocumento } from './IconesDeCampo'
import IconeDoVeiculo from './IconeDoVeiculo'

const num = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const NOME_DA_PLATAFORMA = { trackmax: 'TrackMax', traccar: 'Traccar' }

/** Mesma seção da ficha do Lead: cabeçalho com ícone e a caixa com os dados. */
function SecaoDaFicha({ icone, titulo, espaco = false, children }) {
  return (
    <div style={{ marginTop: espaco ? 16 : 0 }}>
      <div className="ios-list-header" style={{
        paddingLeft: 4, display: 'flex', alignItems: 'center', gap: 7,
      }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 22, height: 22, borderRadius: 7, flexShrink: 0,
          background: 'var(--color-surface-tertiary)',
        }}>{icone}</span>
        {titulo}
      </div>
      <div className="ios-card" style={{ padding: 14 }}>{children}</div>
    </div>
  )
}

/**
 * A FAIXA de placas, escrita como se lê.
 *
 * `min_veiculos` existe justamente porque "51 a 100" e "até 100" cobram preços
 * diferentes pela mesma frota de 60 — e o cartão só sabe dizer "até". Zero é o
 * default da coluna e significa "começa do primeiro veículo", então ele vira
 * "até N" em vez de um "de 0 a N" que não quer dizer nada.
 */
function faixaDePlacas(plano) {
  const min = Number(plano?.min_veiculos ?? 0)
  const max = Number(plano?.max_veiculos ?? 0)
  if (min > 0) return `de ${num(min)} a ${num(max)} veículos`
  return `até ${num(max)} veículos`
}

export default function FichaDoPlano({ plano, aoFechar, aoEditar, aoVerPlacas }) {
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')

  // Sem zerar estado aqui: a ficha é montada de novo a cada plano (`key` no
  // ponto de uso), então nasce vazia — e `setState` síncrono dentro do efeito
  // encadeia render à toa (o `react-hooks/set-state-in-effect` reprova).
  useEffect(() => {
    let vivo = true
    api.get(`/admin/platform-plans/${plano.id}`)
      .then((r) => { if (vivo) setDados(r.data.data) })
      .catch((e) => { if (vivo) setErro(e.response?.data?.message || 'Não foi possível ler este plano.') })
    return () => { vivo = false }
  }, [plano.id])

  // Enquanto a resposta não chega, vale o que o cartão já tinha: os campos que
  // só existem no registro completo aparecem como "—" e se preenchem sozinhos.
  const p = dados || plano
  const empresas = dados?.tenants || []
  const sobConsulta = Number(p.sob_consulta || 0) > 0

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2 title={plano.nome} style={{
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
          }}>{plano.nome}</h2>
          {/* O EDITAR mora no topo, como na ficha do Lead: no pé, numa ficha
              que rola, ele só aparece depois de ler tudo. */}
          <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={aoEditar}>
            Editar
          </button>
        </div>

        <div className="ios-modal-body">
          {/* O resumo responde numa linha "qual plataforma, que tamanho, por
              quanto, e está valendo?" — a mesma faixa do quadro de placas. */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
            padding: '10px 12px', marginBottom: 14, borderRadius: 10,
            background: 'var(--color-surface-secondary)',
          }}>
            {getStatusBadge(p.status)}
            <Chip cor={p.plataforma === 'traccar' ? 'verde' : 'azul'} icone={<IconeEtiqueta tamanho={13} />}>
              {NOME_DA_PLATAFORMA[p.plataforma] || p.plataforma}
            </Chip>
            <Chip cor="azul" icone={<IconeDoVeiculo veiculo={{}} tamanho={13} />}>
              {faixaDePlacas(p)}
            </Chip>
            <Chip cor="verde" icone={<IconeDinheiro tamanho={13} />}>
              {sobConsulta ? 'sob consulta' : `${fmtBRL(p.valor)}/mês`}
            </Chip>
          </div>

          {erro && (
            <div style={{
              padding: '12px 14px', marginBottom: 14, borderRadius: 10,
              borderLeft: '4px solid var(--color-red)',
              background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)', fontSize: 14,
            }}>{erro}</div>
          )}

          <SecaoDaFicha icone={<IconeDinheiro tamanho={14} />} titulo="Tamanho e preço">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeDoVeiculo veiculo={{}} tamanho={14} />} rotulo="Faixa de placas">
                {faixaDePlacas(p)}
              </Dado>
              <Dado icone={<IconeDinheiro tamanho={14} />} rotulo="Valor mensal">
                {sobConsulta ? 'Sob consulta' : fmtBRL(p.valor)}
              </Dado>
              <Dado rotulo="R$ por veículo" title="Valor mensal ÷ máximo de veículos — é ele que a empresa compara entre os planos.">
                {fmtBRL(p.valor_por_veiculo)}
              </Dado>
              {/* Os três abaixo só aparecem quando valem alguma coisa: zero em
                  `setup` é "implantação gratuita", que é o caso de todo plano
                  TrackMax, e uma linha "R$ 0,00" repetida em quinze cartões só
                  afasta o que interessa. `valor_minimo` nulo é faixa de valor
                  fixo, e não um piso de zero. */}
              {p.valor_minimo != null && Number(p.valor_minimo) > 0 && (
                <Dado rotulo="Valor mínimo" title="Piso da cobrança por placa: o que a empresa paga mesmo com a frota abaixo da faixa.">
                  {fmtBRL(p.valor_minimo)}
                </Dado>
              )}
              {Number(p.setup || 0) > 0 && (
                <Dado rotulo="Implantação" title="Cobrança única de instalação da empresa na plataforma.">
                  {fmtBRL(p.setup)}
                </Dado>
              )}
              {sobConsulta && (
                <Dado rotulo="Preço de tabela">
                  <span style={{ color: 'var(--color-orange)', fontWeight: 600 }}>Sob consulta</span>
                </Dado>
              )}
            </GradeDeDados>
          </SecaoDaFicha>

          {/* Quantas empresas usam o plano é o que diz se dá para mexer no
              preço sem avisar ninguém — e QUAIS empresas é o que diz a quem
              avisar. O cartão só sabia o número. */}
          <SecaoDaFicha espaco icone={<IconeDocumento tamanho={14} />} titulo="Quem usa este plano">
            {!dados && !erro ? (
              <div className="ios-loading" style={{ padding: '8px 0' }}><div className="ios-spinner" /></div>
            ) : empresas.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                Nenhuma empresa está neste plano. Mexer no preço aqui não altera cobrança de ninguém.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {empresas.map((e) => (
                    <div key={e.id} style={{
                      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                      paddingBottom: 8, borderBottom: '1px solid var(--color-separator)',
                    }}>
                      <span style={{ fontWeight: 600, fontSize: 14, flex: '1 1 0%', minWidth: 0, overflowWrap: 'anywhere' }}>
                        {e.empresa_nome}
                      </span>
                      {getStatusBadge(e.status)}
                    </div>
                  ))}
                </div>
                {/* O atalho para o quadro de placas: a pergunta seguinte a
                    "quais empresas" é sempre "quanto do limite elas já
                    ocuparam", e ela se responde um clique depois. */}
                {aoVerPlacas && (
                  <button
                    className="ios-btn ios-btn-secondary"
                    style={{ marginTop: 12, width: '100%' }}
                    onClick={aoVerPlacas}
                  >
                    Ver as placas que ocupam este plano
                  </button>
                )}
              </>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha espaco icone={<IconeEtiqueta tamanho={14} />} titulo="Cadastro">
            <GradeDeDados minimo={170}>
              <Dado rotulo="Plataforma">{NOME_DA_PLATAFORMA[p.plataforma] || p.plataforma}</Dado>
              {/* `referencia` marca as faixas vindas da tabela oficial: é por
                  ela que o seed atualiza o preço sem tocar em plano criado à
                  mão para um cliente. Quem for mexer no valor precisa saber de
                  qual dos dois tipos é o plano aberto. */}
              <Dado icone={<IconeDocumento tamanho={14} />} rotulo="Referência"
                title="Faixa da tabela oficial — o seed atualiza o preço por aqui. Vazio = plano criado à mão.">
                {p.referencia || ''}
              </Dado>
              <Dado rotulo="Ordem na lista">{dados ? num(p.ordem) : ''}</Dado>
              <Dado rotulo="Criado em">{dataDoInstanteBr(p.created_at, '')}</Dado>
              <Dado rotulo="Atualizado em">{dataDoInstanteBr(p.updated_at, '')}</Dado>
            </GradeDeDados>
          </SecaoDaFicha>
        </div>
      </div>
    </div>
  )
}
