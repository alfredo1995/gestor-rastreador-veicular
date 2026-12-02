/**
 * A FICHA DA MONTAGEM — ver o conjunto inteiro sem copiar nada sem querer.
 *
 * ─── Por que ela existe (pedido do dono, 09/10/2026) ──────────────────
 *
 * O cartao de Montar Veiculo tinha TRES areas clicaveis (veiculo, rastreador e
 * chip) e todas faziam a mesma coisa: copiar. Quem clicava para LER o conjunto
 * — e e isso que se quer fazer num cartao — recebia um "Copiado!" e nenhuma
 * informacao nova. Pior: a copia e silenciosa no resultado, entao a area de
 * transferencia da pessoa era trocada por uma placa sem que ela tivesse pedido.
 *
 * Agora o clique no cartao ABRE esta ficha, e a copia continua existindo
 * DENTRO dela: cada valor que se confere digito a digito (placa, IMEI, ICCID,
 * linha) copia ao ser clicado, mas so depois de a pessoa ter escolhido abrir.
 *
 * ─── O que ela mostra que o cartao nao mostrava ───────────────────────
 *
 *   · fabricante e tecnologia do rastreador (2G importa: as operadoras estao
 *     desligando a rede)
 *   · ICCID **e** a linha do chip, que no cartao disputam o mesmo lugar
 *   · a data de remocao, quando o conjunto ja foi desmontado — `device_assignments`
 *     e baixa logica, a linha antiga fica para contar o historico de troca
 *   · a ORDEM DE SERVICO que gerou a montagem, com link para abri-la
 *
 * A ficha nao busca nada: a listagem ja traz o conjunto inteiro. Modal que
 * pisca "carregando" para mostrar o que ja estava na tela parece lento sem
 * motivo.
 */
import { Link } from 'react-router-dom'
import Dado, { GradeDeDados } from './DadoDeFicha'
import IconeDoVeiculo from './IconeDoVeiculo'
import IconeDoRastreador from './IconeDoRastreador'
import IconeDoChip from './IconeDoChip'
import { dataBr } from '../utils/formatting'
import { rotuloDoTipo } from '../utils/tipoDoVeiculo'
import { corDoVeiculo } from '../utils/corDoVeiculo'
import { getStatusBadge } from '../utils/ui'
import { corDaMontagem } from '../utils/corDaMontagem'
import { IconeEtiqueta, IconeCelular, IconeLocal, IconeChave, IconeOrdem } from './IconesDeCampo'
import { IconePessoa } from './IconesDaMigracao'

/** Uma caixa da ficha, com titulo. Mesmo desenho da ficha do chip. */
function Secao({ icone, titulo, children }) {
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{
        fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
        color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 6,
      }}>
        <span style={{ display: 'inline-flex', flexShrink: 0 }}>{icone}</span>
        {titulo}
      </div>
      <div className="ios-card" style={{ marginTop: 8, padding: 14 }}>{children}</div>
    </div>
  )
}

/**
 * Um valor que se confere digito a digito, e que copia ao ser clicado.
 *
 * `tabular-nums` porque IMEI (15), ICCID (20) e placa sao lidos coluna a
 * coluna contra o aparelho na mao: em fonte proporcional o 1 e o 7 mudam de
 * largura e o olho perde a linha.
 */
function Copiavel({ valor, aoCopiar }) {
  if (!valor) return ''
  return (
    <span
      role="button"
      tabIndex={0}
      title="Clique para copiar"
      onClick={() => aoCopiar(valor)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoCopiar(valor) } }}
      style={{
        fontVariantNumeric: 'tabular-nums', cursor: 'pointer',
        borderBottom: '1px dashed var(--color-separator)',
      }}
    >{valor}</span>
  )
}

export default function FichaDaMontagem({ montagem: m, aoFechar, aoCopiar, aoDesmontar }) {
  const cor = corDaMontagem(m.status)
  const modelo = [m.marca, m.veiculo_modelo].filter(Boolean).join(' ')
  const pastilha = corDoVeiculo(m.cor)
  // O veiculo da listagem chama o modelo de `veiculo_modelo` (o SELECT junta
  // tres tabelas que tem `modelo`), e os icones esperam o nome do cadastro.
  const veiculo = { ...m, modelo: m.veiculo_modelo }
  const aparelho = { ...m, modelo: m.device_modelo }

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 580 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>Montagem</h2>
          {/* Nada do lado direito do cabecalho: a unica acao que ESCREVE aqui
              e Desmontar, e botao destrutivo no canto onde as outras fichas
              puseram "Editar" e um clique de distancia do errado. Ele fica no
              pe, depois da leitura. */}
          <div style={{ width: 44 }} />
        </div>

        <div className="ios-modal-body">
          {/* A mesma barra colorida do cartao que foi clicado, no mesmo lado:
              e o que diz, sem ler nada, que o quadro aberto e aquele cartao. */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4,
            paddingLeft: 12, borderLeft: `4px solid ${cor}`,
          }}>
            <span style={{
              width: 44, height: 44, borderRadius: 12, flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: 'rgba(0,122,255,0.12)',
            }}>
              <IconeDoVeiculo veiculo={veiculo} tamanho={26} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {m.placa || 'sem placa'}
              </div>
              <div style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                {getStatusBadge(m.status)}
                <span style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                  {modelo || 'sem marca e modelo'}
                </span>
              </div>
            </div>
          </div>

          {/* ATIVACAO COMERCIAL no topo, em faixa propria: e a unica linha da
              ficha que decide DINHEIRO. Montada e nao ativada nao entra em
              fatura — de proposito, desde o caso da DRIVE em 28/09/2026 —, e
              quem abre esta ficha quase sempre esta perguntando exatamente
              isso ("por que esta placa nao esta sendo cobrada?"). */}
          {m.status === 'ativo' && (
            <div style={{
              marginTop: 14, padding: '10px 12px', borderRadius: 10, fontSize: 13.5, lineHeight: 1.5,
              background: m.ativado_em ? 'rgba(52,199,89,0.10)' : 'rgba(255,149,0,0.10)',
              borderLeft: `3px solid ${m.ativado_em ? 'var(--color-green)' : 'var(--color-orange)'}`,
            }}>
              {m.ativado_em ? (
                <>
                  <strong>Ativada em {dataBr(m.ativado_em, '-')}</strong> — a placa entra em fatura.
                </>
              ) : (
                <>
                  <strong>Não ativada</strong> — montada, mas sem cobrança. A ativação é um ato da
                  gestão, no topo desta tela.
                </>
              )}
            </div>
          )}

          <Secao icone={<IconeDoVeiculo veiculo={veiculo} tamanho={13} />} titulo="O veículo">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Placa">
                <Copiavel valor={m.placa} aoCopiar={aoCopiar} />
              </Dado>
              <Dado icone={<IconeDoVeiculo veiculo={veiculo} tamanho={13} />} rotulo="Marca e modelo">{modelo}</Dado>
              <Dado icone="📅" rotulo="Ano">{m.ano ? String(m.ano) : ''}</Dado>
              <Dado icone="🏷️" rotulo="Tipo">{rotuloDoTipo(veiculo) || ''}</Dado>
              <Dado
                icone={pastilha
                  ? <span style={{
                    display: 'inline-block', width: 11, height: 11, borderRadius: '50%',
                    background: pastilha, border: '1px solid rgba(128,128,128,0.4)',
                  }} />
                  : '🎨'}
                rotulo="Cor"
              >{m.cor || ''}</Dado>
              <Dado icone={<IconePessoa tamanho={13} />} rotulo="Cliente">{m.client_nome || ''}</Dado>
            </GradeDeDados>
          </Secao>

          <Secao icone={<IconeDoRastreador aparelho={aparelho} tamanho={13} />} titulo="O rastreador">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeChave tamanho={13} />} rotulo="IMEI">
                <Copiavel valor={m.imei} aoCopiar={aoCopiar} />
              </Dado>
              <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Modelo">{m.device_modelo || ''}</Dado>
              <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Fabricante">{m.fabricante || ''}</Dado>
              {/* 2G nao e detalhe tecnico: e o aparelho que vai ter de ser
                  trocado antes de a operadora desligar a rede. */}
              <Dado icone={<IconeCelular tamanho={13} />} rotulo="Tecnologia"
                title="2G é a rede que as operadoras estão desligando — aparelho 2G precisa de troca">
                {m.tecnologia || ''}
              </Dado>
            </GradeDeDados>
          </Secao>

          <Secao icone={<IconeDoChip chip={m} tamanho={13} />} titulo="O chip">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeChave tamanho={13} />} rotulo="ICCID">
                <Copiavel valor={m.iccid} aoCopiar={aoCopiar} />
              </Dado>
              {/* No cartao a linha e o ICCID disputam o mesmo lugar (um OU o
                  outro). Aqui cabem os dois, e e por isso que a ficha existe:
                  o ICCID identifica o SIM, a linha e para quem liga. */}
              <Dado icone={<IconeCelular tamanho={13} />} rotulo="Número da linha">
                <Copiavel valor={m.chip_numero} aoCopiar={aoCopiar} />
              </Dado>
              <Dado icone={<IconeLocal tamanho={13} />} rotulo="Operadora">{m.operadora || ''}</Dado>
              <Dado icone={<IconeCelular tamanho={13} />} rotulo="Multioperadora"
                title="SIM que troca de rede sozinho quando a principal cai">
                {Number(m.multioperadora) === 1 ? 'Sim' : 'Não'}
              </Dado>
            </GradeDeDados>
          </Secao>

          <Secao icone={<IconeOrdem tamanho={13} />} titulo="A montagem">
            <GradeDeDados minimo={170}>
              <Dado icone="🔧" rotulo="Montado em">{dataBr(m.data_instalacao, '')}</Dado>
              <Dado icone="💰" rotulo="Início da cobrança">
                {m.ativado_em ? dataBr(m.ativado_em) : 'sem ativação — não é cobrada'}
              </Dado>
              {/* Desmontar e baixa logica: a linha fica, com a data. Sem este
                  campo, um conjunto encerrado e um conjunto ativo se leem
                  igual fora do selo do topo. */}
              {m.data_remocao && (
                <Dado icone="🕗" rotulo="Desmontado em">{dataBr(m.data_remocao, '')}</Dado>
              )}
              <Dado icone={<IconeOrdem tamanho={13} />} rotulo="Ordem de serviço">
                {m.service_order_id
                  ? (
                    <Link to={`/service-orders?abrir=${m.service_order_id}`} onClick={aoFechar}>
                      #{String(m.service_order_id)}
                    </Link>
                  )
                  /* Montagem sem OS e legitima: a gestao monta direto por "Nova
                     Montagem", e as montagens anteriores a 26/08/2026 nasceram
                     antes de o vinculo existir. */
                  : 'montada sem ordem'}
              </Dado>
            </GradeDeDados>
          </Secao>

          {m.status === 'ativo' && aoDesmontar && (
            <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
              <button className="ios-btn ios-btn-destructive" style={{ flex: 1 }} onClick={aoDesmontar}>
                Desmontar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
