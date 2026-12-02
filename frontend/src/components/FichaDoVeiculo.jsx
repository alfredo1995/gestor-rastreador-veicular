/**
 * A FICHA DO VEÍCULO — ver a placa inteira sem abrir a porta que escreve.
 *
 * ─── Por que ela existe (pedido do dono, 08/10/2026) ──────────────────
 *
 * O cartão do veículo mostra cinco linhas: marca/modelo, cliente, ano · tipo,
 * cor e plano. Chassi, Renavam, combustível, município, nome na plataforma,
 * data de ativação e **o conjunto montado** (rastreador e chip) só existiam
 * dentro do formulário de EDIÇÃO — e abrir um formulário de vinte campos para
 * conferir um chassi é oferecer a porta errada: qualquer tecla ali reescreve o
 * cadastro.
 *
 * É o mesmo caminho que o Lead, o Indicador e o Ponto de Instalação fizeram
 * em 06–07/10/2026: ver, e só então mexer. As quatro fichas usam `Dado` e
 * `GradeDeDados` para se lerem sem reaprender nada.
 *
 * ─── O que ela busca sozinha ──────────────────────────────────────────
 *
 * A listagem já traz o cadastro inteiro (`SELECT v.*`), mas NÃO traz a
 * montagem. O conjunto rastreador + chip vem de `GET /vehicles/:id`, e é a
 * resposta da pergunta que mais chega no suporte: "qual aparelho e qual linha
 * estão neste carro?". Enquanto a busca não volta, a ficha já mostra tudo o
 * que o cartão sabia — tela que espera uma requisição para mostrar o que já
 * tem na mão é tela que parece lenta sem motivo.
 *
 * Falhou a busca? O bloco da montagem diz que não deu para carregar, e o
 * resto da ficha continua de pé. O cadastro não depende da montagem.
 */
import { useEffect, useState } from 'react'
import api from '../services/api'
import Dado, { GradeDeDados } from './DadoDeFicha'
import IconeDoVeiculo from './IconeDoVeiculo'
import { dataBr, formatCpfCnpj } from '../utils/formatting'
import { rotuloDoTipo } from '../utils/tipoDoVeiculo'
import { corDoVeiculo } from '../utils/corDoVeiculo'
import { IconeEtiqueta, IconeLocal, IconeDocumento, IconeDinheiro } from './IconesDeCampo'
import { IconePessoa } from './IconesDaMigracao'

const COR_STATUS = {
  ativo: '#34C759', inativo: '#8E8E93', suspenso: '#FF9500', cancelado: '#FF3B30',
}

const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Uma caixa da ficha. Sem título, como nas outras três (decisão de 07/10). */
function Secao({ espaco = false, children }) {
  return (
    <div style={{ marginTop: espaco ? 16 : 0 }}>
      <div className="ios-card" style={{ padding: 14 }}>{children}</div>
    </div>
  )
}

export default function FichaDoVeiculo({ veiculo, aoFechar, aoEditar }) {
  /* A montagem vem de `GET /vehicles/:id`; `null` = ainda buscando,
     `false` = a busca falhou, array = resposta (vazia inclusive). Três
     estados, e não um booleano: "ainda não chegou" e "não tem conjunto
     montado" dizem coisas opostas para quem está no telefone com o cliente. */
  const [montagens, setMontagens] = useState(null)

  useEffect(() => {
    let vivo = true
    api.get(`/vehicles/${veiculo.id}`)
      .then(({ data }) => { if (vivo) setMontagens(data?.data?.device_assignments || []) })
      .catch(() => { if (vivo) setMontagens(false) })
    return () => { vivo = false }
  }, [veiculo.id])

  const cor = COR_STATUS[veiculo.status] || '#8E8E93'
  const identidade = veiculo.placa || veiculo.nome_plataforma || 'Sem placa'
  const modelo = [veiculo.marca, veiculo.modelo].filter(Boolean).join(' ')
  const ano = [veiculo.ano_fabricacao, veiculo.ano_modelo].filter(Boolean)
  const anoExibido = ano.length === 2 && ano[0] !== ano[1] ? ano.join('/') : (ano[0] || '')
  const pastilha = corDoVeiculo(veiculo.cor)
  const plano = veiculo.plano_nome
    ? `${veiculo.plano_nome} · ${fmtBRL(veiculo.plano_valor)}`
    : ''
  const municipio = [veiculo.municipio, veiculo.uf].filter(Boolean).join(' · ')
  /* A montagem ATIVA é a que importa; as removidas ficam na linha de baixo
     como histórico (`device_assignments` é baixa lógica — a linha antiga
     fica). */
  const ativa = Array.isArray(montagens)
    ? montagens.find((m) => m.status === 'ativo') || null
    : null
  const removidas = Array.isArray(montagens)
    ? montagens.filter((m) => m.status !== 'ativo').length
    : 0

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2 title={identidade} style={{
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
          }}>{identidade}</h2>
          <div style={{ width: 44 }} />
        </div>

        <div className="ios-modal-body">
          {/* A faixa do topo é a mesma da ficha do lead: estado à esquerda,
              identidade no meio, a ação que ESCREVE na ponta direita. */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            padding: '9px 12px', marginBottom: 14, borderRadius: 10,
            background: `${cor}12`, borderLeft: `3px solid ${cor}`,
          }}>
            <span style={{
              padding: '2px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700,
              background: cor, color: '#fff', whiteSpace: 'nowrap', flexShrink: 0,
              textTransform: 'uppercase',
            }}>{veiculo.status || 'sem status'}</span>
            {/* Base 0 no elástico: com `flex: 1 1 auto`, "MERCEDES-BENZ ACCELO
                1016" empurrava o botão para uma segunda linha em vez de ser
                espremido — `flex-wrap` decide pelo tamanho hipotético. */}
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 0%',
              fontSize: 12.5, color: 'var(--color-text-secondary)',
            }}>
              <IconeDoVeiculo veiculo={veiculo} tamanho={16} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {modelo || 'sem marca e modelo'}
              </span>
            </span>
            {plano && (
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-green)', flexShrink: 0 }}>
                {fmtBRL(veiculo.plano_valor)}
              </span>
            )}
            <button
              type="button" className="ios-btn ios-btn-primary ios-btn-sm"
              style={{ flexShrink: 0 }}
              onClick={aoEditar}
            >Editar</button>
          </div>

          <Secao>
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeEtiqueta tamanho={14} />} rotulo="Placa">{veiculo.placa || ''}</Dado>
              {/* O nome na plataforma é o APELIDO da mesma placa lá no
                  rastreamento. Quando os dois diferem, é por ele que o técnico
                  acha o carro na TrackMax — e é a primeira coisa que falta
                  quando "o veículo não aparece no mapa". */}
              <Dado icone="📡" rotulo="Nome na plataforma">{veiculo.nome_plataforma || ''}</Dado>
              <Dado icone={<IconeDoVeiculo veiculo={veiculo} tamanho={14} />} rotulo="Marca e modelo">{modelo}</Dado>
              <Dado icone="📅" rotulo="Ano">{anoExibido}</Dado>
              <Dado icone="🏷️" rotulo="Tipo">{rotuloDoTipo(veiculo) || ''}</Dado>
              <Dado
                icone={pastilha
                  ? <span style={{
                    display: 'inline-block', width: 11, height: 11, borderRadius: '50%',
                    background: pastilha, border: '1px solid rgba(128,128,128,0.4)',
                  }} />
                  : '🎨'}
                rotulo="Cor"
              >{veiculo.cor || ''}</Dado>
              <Dado icone={<IconeDocumento tamanho={14} />} rotulo="Chassi">{veiculo.chassi || ''}</Dado>
              <Dado icone={<IconeDocumento tamanho={14} />} rotulo="Renavam">{veiculo.renavam || ''}</Dado>
              <Dado icone="⛽" rotulo="Combustível">{veiculo.combustivel || ''}</Dado>
              <Dado icone={<IconeLocal tamanho={14} />} rotulo="Município">{municipio}</Dado>
            </GradeDeDados>
          </Secao>

          <Secao espaco>
            <GradeDeDados minimo={170}>
              <Dado icone={<IconePessoa tamanho={14} />} rotulo="Cliente">{veiculo.client_nome || ''}</Dado>
              <Dado icone={<IconeDocumento tamanho={14} />} rotulo="CPF/CNPJ do cliente">
                {formatCpfCnpj(veiculo.client_cpf_cnpj || '')}
              </Dado>
              <Dado icone={<IconeDinheiro tamanho={14} />} rotulo="Plano">{plano}</Dado>
              {/* ATIVAÇÃO é a data em que esta placa passou a ser COBRADA, e
                  ela nasce da conclusão da ordem de instalação — não do
                  cadastro. Placa sem ela não entra em fatura nem no MRR, e
                  essa é a diferença entre "cadastrei" e "estou cobrando". */}
              <Dado icone="💰" rotulo="Início da cobrança">
                {veiculo.ativado_em
                  ? dataBr(veiculo.ativado_em)
                  : 'sem ativação — não é cobrada'}
              </Dado>
            </GradeDeDados>
          </Secao>

          <Secao espaco>
            {montagens === null && (
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                Carregando o conjunto montado...
              </div>
            )}
            {montagens === false && (
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                Não foi possível carregar o conjunto montado agora. Isto não diz nada
                sobre o rastreador — o cadastro acima continua valendo.
              </div>
            )}
            {Array.isArray(montagens) && !ativa && (
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                🔌 Nenhum rastreador montado nesta placa. O conjunto
                (rastreador + chip + veículo) é montado pela gestão, em
                <strong> Dispositivos › Montar Veículo</strong>
                {removidas > 0 && ` — há ${removidas} montagem(ns) encerrada(s) no histórico`}.
              </div>
            )}
            {ativa && (
              <GradeDeDados minimo={170}>
                <Dado icone="📟" rotulo="Rastreador (IMEI)">{ativa.imei || ''}</Dado>
                <Dado icone="📟" rotulo="Modelo do rastreador">{ativa.device_modelo || ''}</Dado>
                <Dado icone="📶" rotulo="Chip (ICCID)">{ativa.chip_iccid || ''}</Dado>
                <Dado icone="📞" rotulo="Linha">
                  {[ativa.chip_linha, ativa.chip_operadora].filter(Boolean).join(' · ')}
                </Dado>
                <Dado icone="🔧" rotulo="Montado em">{dataBr(ativa.data_instalacao, '')}</Dado>
                {removidas > 0 && (
                  <Dado icone="🕗" rotulo="Montagens anteriores">{`${removidas}`}</Dado>
                )}
              </GradeDeDados>
            )}
          </Secao>
        </div>
      </div>
    </div>
  )
}
