/**
 * A FICHA DO CHIP — ler a linha sem abrir a porta que escreve.
 *
 * Pedido do dono em 09/10/2026, estendendo o que Rastreadores recebeu no mesmo
 * dia: "fazer o mesmo nas telas de chips e veiculos". O cartao do chip tinha
 * lapis e lixeira, e as duas ESCREVEM — conferir um ICCID digito a digito
 * contra o SIM na mao obrigava a abrir o formulario e sair sem salvar.
 *
 * ─── O que ela mostra que o cartao nao mostra ─────────────────────────
 *
 * A CADEIA: chip → rastreador → veiculo → cliente. O cartao sabe dizer o IMEI
 * do rastreador, e para. A pergunta que vem depois de olhar uma conta de
 * fornecedor de chips — "esta linha esta no carro de quem?" — custava tres
 * telas (Chips, depois Rastreadores, depois Veiculos), e agora cabe num
 * clique. Ela vem de `GET /chips/:id`, que passou a juntar os quatro.
 *
 * E o APN e o NUMERO, que nunca estiveram na listagem: o APN e o endereco que
 * o rastreador precisa para conectar, e e a primeira coisa que se confere
 * quando o aparelho esta montado, com chip, e mesmo assim nao fala.
 *
 * Enquanto a consulta nao volta, o quadro ja desenha o que veio do cartao:
 * ficha que abre vazia parece travada.
 */
import { useState, useEffect } from 'react'
import api from '../services/api'
import Dado, { GradeDeDados } from './DadoDeFicha'
import IconeDoChip from './IconeDoChip'
import IconeDoRastreador from './IconeDoRastreador'
import IconeDoVeiculo from './IconeDoVeiculo'
import { IconeChave, IconeEtiqueta, IconeLocal, IconeCelular, IconeDinheiro } from './IconesDeCampo'
import { getStatusBadge } from '../utils/ui'
import { corDaOperadora, hexDaOperadora } from '../utils/corDaOperadora'

/** Uma caixa da ficha, com titulo. Mesmo desenho da ficha do rastreador. */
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

/** Dinheiro com duas casas; vazio e "nao informado", e nao zero. */
const emReais = (v) => (v == null || v === ''
  ? ''
  : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`)

export default function FichaDoChip({ chip, aoFechar, aoEditar }) {
  const [detalhe, setDetalhe] = useState(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    api.get(`/chips/${chip.id}`)
      .then(({ data }) => { if (vivo) setDetalhe(data.data) })
      /* Erro na consulta NAO apaga o quadro — o que veio do cartao continua
         valendo. Mas ele precisa DIZER que faltou: sem o aviso, um chip
         montado num carro apareceria como "sem rastreador" so porque a
         consulta falhou, e essa e a pior resposta possivel aqui. */
      .catch(() => { if (vivo) setErro('Não foi possível carregar o rastreador e a montagem deste chip.') })
    return () => { vivo = false }
  }, [chip])

  const c = detalhe ?? chip
  const rastreador = detalhe?.rastreador ?? null
  const montagem = detalhe?.montagem ?? null
  // A listagem manda `rastreador_imei`; o detalhe manda o objeto inteiro. O
  // cartao ja sabia do vinculo, entao o bloco abaixo nao espera a consulta
  // para dizer que ele existe.
  const imei = rastreador?.imei ?? c.rastreador_imei ?? null
  /* Duas formas da mesma cor, e cada uma serve a um lugar:
     `hexDaOperadora` e a tinta (null quando e revendedor ou grafia nova, e ai
     o icone fica em `currentColor`), e `corDaOperadora` e o NOME da paleta de
     badges, que e o que a pastilha usa — a mesma da listagem. */
  const tinta = hexDaOperadora(c.operadora)
  const paleta = corDaOperadora(c.operadora)
  const veiculo = montagem && {
    placa: montagem.placa, marca: montagem.marca, modelo: montagem.veiculo_modelo,
  }

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 580 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>Chip</h2>
          {/* O "Editar" no alto, do lado oposto ao Fechar — mesmo lugar da
              ficha do rastreador e do quadro da visita na Agenda. */}
          <button className="ios-btn ios-btn-plain" onClick={aoEditar}>Editar</button>
        </div>
        <div className="ios-modal-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <span style={{
              width: 44, height: 44, borderRadius: 12, flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: tinta ? `${tinta}22` : 'var(--color-surface-tertiary)',
            }}>
              <IconeDoChip chip={c} tamanho={26} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              {/* ICCID com `tabular-nums`: sao 20 digitos conferidos um a um
                  contra o corpo do SIM. Fonte proporcional faz o 1 e o 7
                  mudarem de largura e o olho perder a coluna. */}
              <div style={{ fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {c.iccid || 'sem ICCID'}
              </div>
              <div style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                {getStatusBadge(c.status)}
                {c.operadora && (
                  <span className={`ios-badge ios-badge-${paleta}`}>{c.operadora}</span>
                )}
              </div>
            </div>
          </div>

          {erro && (
            <div style={{
              padding: '10px 12px', marginBottom: 14, borderRadius: 10, fontSize: 13,
              background: 'rgba(255,149,0,0.10)', color: 'var(--color-orange)',
            }}>{erro}</div>
          )}

          {/* ONDE ESTA ESTA LINHA — a cadeia inteira, no topo e com destaque.
              Um chip ou esta na gaveta ou esta transmitindo o carro de alguem,
              e as duas respostas levam a acoes opostas (vincular x ligar para o
              cliente). No meio das outras secoes isto viraria mais um par
              rotulo-valor. */}
          <div style={{
            display: 'flex', gap: 10, alignItems: 'flex-start',
            padding: '12px 14px', borderRadius: 10,
            background: imei ? 'rgba(52,199,89,0.10)' : 'var(--color-surface-tertiary)',
          }}>
            <span style={{
              display: 'inline-flex', flexShrink: 0, marginTop: 1,
              color: imei ? 'var(--color-green)' : 'var(--color-text-secondary)',
            }}>
              <IconeDoRastreador aparelho={rastreador ?? {}} tamanho={17} />
            </span>
            <div style={{ fontSize: 13.5, lineHeight: 1.5, minWidth: 0 }}>
              {imei ? (
                <>
                  <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{imei}</strong>
                  {rastreador?.modelo ? ` · ${rastreador.modelo}` : ''}
                  <br />
                  {/* O carro so aparece quando o rastreador esta MONTADO: chip
                      dentro de aparelho na bancada e um estado legitimo, e
                      inventar um veiculo ali seria pior que nao dizer nada. */}
                  {veiculo ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <IconeDoVeiculo veiculo={{ placa: veiculo.placa, modelo: veiculo.modelo }} tamanho={14} />
                      <strong>{veiculo.placa || 'veículo sem placa'}</strong>
                      <span style={{ color: 'var(--color-text-secondary)' }}>
                        {[veiculo.marca, veiculo.modelo].filter(Boolean).join(' ')}
                        {montagem.client_nome ? ` · ${montagem.client_nome}` : ''}
                      </span>
                    </span>
                  ) : detalhe ? (
                    <span style={{ color: 'var(--color-text-secondary)' }}>
                      O rastreador não está montado em nenhum veículo.
                    </span>
                  ) : (
                    <span style={{ color: 'var(--color-text-secondary)' }}>Procurando o veículo...</span>
                  )}
                </>
              ) : detalhe ? (
                <>
                  <strong>Não está em nenhum rastreador.</strong>
                  <br />
                  <span style={{ color: 'var(--color-text-secondary)' }}>
                    O vínculo é feito pelo botão "Vincular a rastreadores", no alto desta tela.
                  </span>
                </>
              ) : (
                <span style={{ color: 'var(--color-text-secondary)' }}>Procurando o rastreador...</span>
              )}
            </div>
          </div>

          <Secao icone={<IconeChave tamanho={13} />} titulo="A linha">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeCelular tamanho={13} />} rotulo="Linha">
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{c.linha || ''}</span>
              </Dado>
              <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Número">{c.numero || ''}</Dado>
              <Dado icone={<IconeLocal tamanho={13} />} rotulo="Operadora">{c.operadora || ''}</Dado>
              {/* O APN e o endereco que o rastreador usa para conectar — e o
                  campo que explica aparelho montado, com chip, e mudo. Nunca
                  esteve na listagem. */}
              <Dado icone={<IconeChave tamanho={13} />} rotulo="APN">{c.apn || ''}</Dado>
              <Dado icone={<IconeCelular tamanho={13} />} rotulo="Multioperadora"
                title="SIM que troca de rede sozinho quando a principal cai">
                {Number(c.multioperadora) === 1 ? 'Sim' : 'Não'}
              </Dado>
            </GradeDeDados>
          </Secao>

          <Secao icone={<IconeDinheiro tamanho={13} />} titulo="Fornecimento">
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeLocal tamanho={13} />} rotulo="Fornecedor">{c.fornecedor || ''}</Dado>
              <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Pacote de dados">{c.pacote_dados || ''}</Dado>
              <Dado icone={<IconeDinheiro tamanho={13} />} rotulo="Valor mensal">{emReais(c.valor)}</Dado>
            </GradeDeDados>
          </Secao>

          {/* O MESMO "Editar" do cabecalho, repetido no pe: a ficha rola, e o
              botao do topo sai do campo de visao exatamente quando a pessoa
              termina de ler e decide corrigir. */}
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
