/**
 * O MODAL DA CONVERSA DA ORDEM — a ficha da visita e os recados, num quadro só.
 *
 * ─── Por que existe um componente para isto ───────────────────────────
 *
 * Pedido do dono em 07/10/2026: "melhorar o visual desse modal da conversa,
 * aplica um melhor UI/UX design para a experiência do usuário ser mais
 * intuitiva". O que havia era o corpo do modal escrito solto dentro da Agenda,
 * e três coisas atrapalhavam quem o abria:
 *
 *   · DE QUAL VISITA É ISTO? O quadro trazia o número da ordem e uma linha de
 *     texto com cliente e técnico. Faltava o que se precisa saber antes de
 *     responder um recado: a situação da ordem, a placa, o dia e a hora
 *     marcados, o endereço. Quem responde "pode usar o chicote do estoque"
 *     precisa saber se a visita é hoje ou na semana que vem.
 *   · A OBSERVAÇÃO E A CONVERSA pareciam a mesma coisa — dois blocos de texto
 *     iguais, um embaixo do outro. São coisas diferentes, e CONFUNDI-LAS FOI O
 *     DEFEITO ORIGINAL (06/10/2026): a observação é a NOTA da ordem, escrita
 *     pela gestão; a conversa é o recado, com autor e hora. Agora a nota tem
 *     moldura, cor e etiqueta próprias, e diz em uma linha o que é.
 *   · A CAIXA DE ESCREVER rolava para fora da tela junto com a conversa. Num
 *     modal com dez recados, o campo e o botão Enviar simplesmente não estavam
 *     visíveis, e a resposta parecia impossível — o mesmo defeito de
 *     29/09/2026 (`resposta-fora-do-campo-de-visao`). Aqui o quadro tem altura
 *     fixa, a ficha e a nota não rolam, e só a conversa rola: a caixa de
 *     escrever fica sempre no mesmo lugar, embaixo.
 *
 * Componente separado, e não mais um pedaço da Agenda, porque o detalhe da
 * ordem (`ServiceOrders`) e o celular do técnico pedem o mesmo quadro — e a
 * segunda cópia é como uma das duas fica para trás.
 */
import ConversaDaOrdem from './ConversaDaOrdem'
import { STATUS_BADGE_MAP, dataBr } from '../utils/formatting'

/** Um par rótulo/valor da ficha. O rótulo é pequeno e maiúsculo; o valor, lido. */
function Dado({ rotulo, valor, largo = false }) {
  if (!valor) return null
  return (
    <div style={{ minWidth: 0, gridColumn: largo ? '1 / -1' : undefined }}>
      <div style={{
        fontSize: 10, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase',
        color: 'var(--color-text-secondary)', marginBottom: 1,
      }}>{rotulo}</div>
      <div style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{valor}</div>
    </div>
  )
}

export default function ModalDaConversa({ ordem, onFechar, podeEscrever = true }) {
  if (!ordem) return null

  const nota = String(ordem.observacoes ?? '').trim()
  const quando = [
    ordem.data_agendada ? dataBr(ordem.data_agendada, '') : '',
    ordem.hora_agendada ? `às ${ordem.hora_agendada}` : '',
  ].filter(Boolean).join(' ')

  return (
    <div className="ios-modal-overlay" onClick={onFechar}>
      <div
        className="ios-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 620,
          // Altura FIXA, e não "cresce com o conteúdo": é ela que garante que a
          // caixa de escrever fique no rodapé do quadro mesmo com trinta
          // recados. `min()` para o celular, onde 88vh é menos que 720px.
          height: 'min(88vh, 720px)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={onFechar}>Fechar</button>
          <h2>{ordem.numero_os || `OS ${ordem.id}`}</h2>
          <span className={`ios-badge ${STATUS_BADGE_MAP[ordem.status] || 'ios-badge-gray'}`}>
            {String(ordem.status ?? '').replace(/_/g, ' ') || 'sem situação'}
          </span>
        </div>

        <div className="ios-modal-body" style={{
          flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12,
          // O corpo NÃO rola: quem rola é a conversa, lá dentro. Com o corpo
          // rolando, a caixa de escrever sai da tela.
          overflow: 'hidden',
        }}>
          {/* DUAS LINHAS DE FICHA, e nao seis.
              Pedido do dono em 07/10/2026: "agora que ja tem o botao de ver,
              no botao de comentario nao precisa mais das informacoes acima da
              mensagem — apenas deixar informacao de servico e quando".

              A ficha completa (cliente, tecnico, placa, endereco, e o mapa)
              nasceu aqui porque este quadro era o UNICO jeito de ver a ordem
              sem abrir a edicao. Isso acabou hoje de manha, quando o cartao
              ganhou o botao 📅 Ver: a ficha tem lugar proprio, e repeti-la
              aqui so empurra a conversa para baixo — num modal de altura fixa,
              cada linha de ficha e uma linha de mensagem a menos.

              Ficam as duas que servem para RESPONDER o recado: o servico (do
              que se esta falando) e quando (se a visita e hoje ou na semana
              que vem — "pode usar o chicote do estoque" depende disso). O
              numero da ordem e a situacao ja estao no cabecalho. */}
          <div style={{
            background: 'var(--color-surface-secondary)', borderRadius: 12, padding: '10px 12px',
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))',
            gap: '8px 14px',
          }}>
            <Dado rotulo="Serviço" valor={String(ordem.tipo_servico ?? '').replace(/_/g, ' ')} />
            <Dado rotulo="Quando" valor={quando || 'sem data marcada'} />
          </div>

          {/* A NOTA da ordem, em LEITURA e com cara própria.
              Ela é da gestão e vive em `service_orders.observacoes`; a conversa
              é outra coisa. Em 06/10/2026 as duas disputavam o mesmo campo e o
              recado do técnico era apagado por quem salvasse depois. A moldura
              laranja e a etiqueta existem para a diferença ser vista, e não
              explicada. */}
          {nota && (
            <div style={{
              borderLeft: '3px solid var(--color-orange)',
              background: 'var(--color-surface-secondary)',
              borderRadius: '0 10px 10px 0', padding: '8px 12px',
              maxHeight: 110, overflowY: 'auto',
            }}>
              <div style={{
                fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase',
                color: 'var(--color-orange)', marginBottom: 3,
              }}>📝 Nota da ordem · escrita pela gestão</div>
              <div style={{ fontSize: 13.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {nota}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <div className="ios-list-header" style={{ padding: 0 }}>💬 Mensagens</div>
            {/* Dizer de quem é cada lado custa uma linha e evita a leitura
                errada mais comum: achar que o balão da direita é "meu". */}
            <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
              técnico à esquerda · escritório à direita
            </div>
          </div>

          <ConversaDaOrdem ordemId={ordem.id} podeEscrever={podeEscrever} preencher />
        </div>
      </div>
    </div>
  )
}
