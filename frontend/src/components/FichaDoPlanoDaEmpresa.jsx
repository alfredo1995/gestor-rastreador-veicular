/**
 * A FICHA DO PLANO DA EMPRESA — o que o botão de VER abre no cartão de Planos.
 *
 * ─── O defeito que isto corrige ───────────────────────────────────────
 *
 * O cartão mostra preço, prazo e quantas placas estão no plano. Todo o resto
 * — a descrição (o que o vendedor LÊ para o cliente), a carência, o modelo de
 * contrato que o plano gera, e QUAIS placas estão nele — só existia dentro do
 * FORMULÁRIO de edição, que é a tela onde cada tecla reescreve a tabela de
 * preços da empresa. E metade disso o formulário também não mostrava: o
 * modelo de contrato aparecia como um seletor, não como um nome, e as placas
 * não apareciam em lugar nenhum.
 *
 * É o mesmo caminho que a ficha do Lead, a do Indicador, a do Ponto de
 * Instalação e a do plano da PLATAFORMA já tinham fechado (06–09/10/2026):
 * ler dentro da tela que escreve convida a salvar por cima de um campo que a
 * pessoa nem sabia que existia.
 *
 * ─── Por que a ficha BUSCA, em vez de usar a linha da listagem ────────
 *
 * Porque a listagem não traz `modelo_contrato_nome` nem as placas — quem traz
 * é `GET /plans/:id`. A faixa do topo usa o item que já está em mãos, então a
 * ficha abre preenchida e só o miolo espera a resposta: modal que abre em
 * branco parece travado.
 *
 * ─── Por que as PLACAS são a parte mais importante daqui ──────────────
 *
 * Porque a ação seguinte, depois de abrir um plano, é quase sempre mexer no
 * preço — e mexer no preço de um plano com 40 placas muda a próxima fatura de
 * 40 clientes. "Quem está neste plano" é a pergunta que decide se a edição é
 * rotina ou é aviso a dar; sem ela, as duas se clicam igual.
 */
import { useState, useEffect } from 'react'
import api from '../services/api'
import Dado, { GradeDeDados } from './DadoDeFicha'
import Chip from './ChipDeCartao'
import { getStatusBadge } from '../utils/ui'
import { dataDoInstanteBr, copyToClipboard } from '../utils/formatting'
import {
  IconeDinheiro, IconeDocumento, IconeNota, IconeRelogio, IconeCalendario, IconeEtiqueta, IconePlaca,
} from './IconesDeCampo'
import {
  fmtBRL, periodoDoPlano, equivalenteMensal, totalDoContrato, propostaDoPlano,
} from '../utils/precoDoPlano'

/** Mesma seção da ficha do Lead e da do plano da plataforma. */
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

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

export default function FichaDoPlanoDaEmpresa({ plano, aoFechar, aoEditar, aviso }) {
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    api.get(`/plans/${plano.id}`)
      .then((r) => { if (vivo) setDados(r.data.data) })
      .catch((e) => { if (vivo) setErro(e.response?.data?.message || 'Não foi possível ler este plano.') })
    return () => { vivo = false }
  }, [plano.id])

  // Enquanto a resposta não chega vale o que o cartão já tinha; os campos que
  // só o registro completo traz aparecem como "—" e se preenchem sozinhos.
  const p = dados || plano
  const periodo = periodoDoPlano(p.periodicidade)
  const porMes = equivalenteMensal(p)
  const total = totalDoContrato(p)
  const meses = Number(p.tempo_contrato || 0)
  const carencia = Number(p.carencia_dias || 0)
  const placas = Number(p.placas || 0)
  const faturando = Number(p.placas_faturando || 0)
  const veiculos = dados?.veiculos || []

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2 title={p.nome} style={{
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
          }}>{p.nome}</h2>
          {/* O Editar mora no topo (padrão das outras fichas): no pé de uma
              ficha que rola, ele só aparece depois de ler tudo. Some para
              quem não pode escrever — vendedor e supervisor leem a tabela. */}
          {aoEditar
            ? <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={aoEditar}>Editar</button>
            : <div style={{ width: 44 }} />}
        </div>

        <div className="ios-modal-body">
          {/* O PREÇO em destaque, e não mais uma pílula entre pílulas: é a
              única coisa que se procura ao abrir um plano, e na listagem
              antiga ele tinha o mesmo corpo de "mensal" e "12 meses". */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
            padding: '14px 16px', marginBottom: 14, borderRadius: 12,
            background: 'var(--color-surface-secondary)',
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{
                fontSize: 30, fontWeight: 800, lineHeight: 1.05,
                fontVariantNumeric: 'tabular-nums', color: 'var(--color-green)',
              }}>
                {fmtBRL(p.valor)}
                <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--color-text-secondary)' }}>{periodo.sufixo}</span>
              </div>
              {porMes != null && (
                <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 3 }}>
                  equivale a {fmtBRL(porMes)} por mês
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginLeft: 'auto' }}>
              {getStatusBadge(p.status)}
              {Number(p.promocional || 0) > 0 && (
                <Chip cor="laranja" icone={<IconeEtiqueta tamanho={13} />}>promocional</Chip>
              )}
              <Chip
                cor={placas > 0 ? 'roxo' : 'cinza'}
                icone={<IconePlaca tamanho={13} />}
                title="Placas vinculadas a este plano. Mexer no preço aqui muda a fatura de todas elas."
              >{plural(placas, 'placa', 'placas')}</Chip>
              {placas > 0 && faturando !== placas && (
                <Chip cor={faturando > 0 ? 'verde' : 'cinza'} icone={<IconeDinheiro tamanho={13} />}
                  title="Placas comercialmente ativas: montadas e com data de ativação. São as que viram mensalidade.">
                  {faturando} faturando
                </Chip>
              )}
            </div>
          </div>

          {erro && (
            <div style={{
              padding: '12px 14px', marginBottom: 14, borderRadius: 10,
              borderLeft: '4px solid var(--color-red)',
              background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)', fontSize: 14,
            }}>{erro}</div>
          )}

          <SecaoDaFicha icone={<IconeDinheiro tamanho={14} />} titulo="Preço e cobrança">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeDinheiro tamanho={14} />} rotulo="Valor">
                {fmtBRL(p.valor)}{periodo.sufixo}
              </Dado>
              <Dado icone={<IconeRelogio tamanho={14} />} rotulo="Periodicidade">
                {periodo.nome}
              </Dado>
              {/* Só quando a periodicidade NÃO é mensal: num plano mensal esta
                  linha repete a de "Valor", palavra por palavra, e linha que
                  repete a vizinha ensina a pular as duas. */}
              {porMes != null && (
                <Dado rotulo="Equivalente mensal" title="É por este número que dois planos de períodos diferentes se comparam.">
                  {fmtBRL(porMes)}
                </Dado>
              )}
              {/* Carência zero é a regra, e um "0 dias" repetido em toda ficha
                  afasta o que importa. Só aparece quando adia alguma coisa. */}
              {carencia > 0 && (
                <Dado icone={<IconeRelogio tamanho={14} />} rotulo="Carência"
                  title="Dias entre a ativação da placa e a primeira cobrança.">
                  {plural(carencia, 'dia', 'dias')}
                </Dado>
              )}
              <Dado icone={<IconeEtiqueta tamanho={14} />} rotulo="Promocional">
                {Number(p.promocional || 0) > 0
                  ? <span style={{ color: 'var(--color-orange)', fontWeight: 600 }}>Sim</span>
                  : 'Não'}
              </Dado>
            </GradeDeDados>
          </SecaoDaFicha>

          <SecaoDaFicha espaco icone={<IconeCalendario tamanho={14} />} titulo="Contrato">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeCalendario tamanho={14} />} rotulo="Fidelidade">
                {meses > 0 ? plural(meses, 'mês', 'meses') : 'Sem fidelidade'}
              </Dado>
              {total != null && (
                <Dado rotulo="Total do contrato" title="O que o cliente paga do começo ao fim da fidelidade — a pergunta que vem depois da mensalidade.">
                  {fmtBRL(total)}
                </Dado>
              )}
              {/* O modelo vinha como NÚMERO (`modelo_contrato_id`): sozinho ele
                  não responde "qual contrato este plano gera". */}
              <Dado icone={<IconeDocumento tamanho={14} />} rotulo="Modelo de contrato"
                title="O documento que a venda deste plano gera.">
                {dados ? (p.modelo_contrato_nome || '') : ''}
              </Dado>
            </GradeDeDados>
          </SecaoDaFicha>

          <SecaoDaFicha espaco icone={<IconeNota tamanho={14} />} titulo="O que o cliente recebe">
            {p.descricao
              ? <div style={{ fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{p.descricao}</div>
              : (
                /* Descrição vazia não é detalhe de cadastro: é o texto que o
                   vendedor lê ao cliente, e sem ele a venda sai improvisada.
                   Por isso diz o que falta, em vez de sumir. */
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                  Sem descrição cadastrada — não há o que ler ao cliente sobre o que este plano inclui.
                </div>
              )}
            <button
              className="ios-btn ios-btn-secondary"
              style={{ marginTop: 12, width: '100%' }}
              onClick={() => copyToClipboard(propostaDoPlano(p), aviso)}
              title="Copia nome, preço, equivalente mensal, fidelidade e descrição — pronto para colar no WhatsApp."
            >
              Copiar proposta
            </button>
          </SecaoDaFicha>

          <SecaoDaFicha espaco icone={<IconePlaca tamanho={14} />} titulo="Quem está neste plano">
            {!dados && !erro ? (
              <div className="ios-loading" style={{ padding: '8px 0' }}><div className="ios-spinner" /></div>
            ) : placas === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                Nenhuma placa está neste plano. Mexer no preço aqui não altera a fatura de ninguém.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                  <Chip cor="roxo" icone={<IconePlaca tamanho={13} />}>
                    {plural(placas, 'placa', 'placas')}
                  </Chip>
                  {/* Placa vinculada não é placa cobrada: quem fatura precisa
                      estar montada E ativada. Um número só faria a ficha
                      prometer receita que não existe. */}
                  <Chip cor={faturando > 0 ? 'verde' : 'cinza'} icone={<IconeDinheiro tamanho={13} />}
                    title="Placas comercialmente ativas: montadas e com data de ativação. São as que viram mensalidade.">
                    {faturando} faturando
                  </Chip>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {veiculos.map((v) => (
                    <div key={v.vehicle_id} style={{
                      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                      paddingBottom: 8, borderBottom: '1px solid var(--color-separator)',
                    }}>
                      <span style={{ fontWeight: 700, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
                        {v.placa || 'sem placa'}
                      </span>
                      <span style={{
                        fontSize: 13, color: 'var(--color-text-secondary)',
                        flex: '1 1 0%', minWidth: 0, overflowWrap: 'anywhere',
                      }}>
                        {v.cliente_nome || 'sem cliente'}
                      </span>
                      <Chip cor={v.faturando ? 'verde' : 'cinza'}>
                        {v.faturando ? 'faturando' : 'não ativada'}
                      </Chip>
                    </div>
                  ))}
                </div>
                {/* O corte é ANUNCIADO: lista que para em silêncio se lê como
                    "e só isso que existe". */}
                {Number(dados?.veiculos_nao_listados || 0) > 0 && (
                  <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 10 }}>
                    e mais {dados.veiculos_nao_listados} não listadas aqui.
                  </div>
                )}
              </>
            )}
          </SecaoDaFicha>

          <SecaoDaFicha espaco icone={<IconeEtiqueta tamanho={14} />} titulo="Cadastro">
            <GradeDeDados minimo={170}>
              <Dado rotulo="Criado em">{dataDoInstanteBr(p.created_at, '')}</Dado>
              <Dado rotulo="Atualizado em">{dataDoInstanteBr(p.updated_at, '')}</Dado>
            </GradeDeDados>
          </SecaoDaFicha>
        </div>
      </div>
    </div>
  )
}
