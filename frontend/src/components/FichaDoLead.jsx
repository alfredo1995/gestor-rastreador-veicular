/**
 * A FICHA DO LEAD — o que o clique no cartão do funil abre.
 *
 * ─── Por que ler vem antes de escrever ────────────────────────────────
 *
 * Até 07/10/2026 clicar num cartão do funil abria o FORMULÁRIO de edição, com
 * vinte e tantos campos editáveis. Mas a pergunta de quem clica num cartão é
 * quase sempre de leitura — "quem é, o que quer, quanto vale, já ligaram?" —, e
 * ela era respondida dentro de uma tela onde qualquer tecla altera o cadastro.
 * Um clique errado no meio da conferência reescrevia o lead sem ninguém notar.
 *
 * Agora o clique abre esta ficha, que não edita nada, e o **Editar** dela abre
 * o formulário de sempre. É o mesmo caminho da ficha do Indicador e da do
 * Ponto de Instalação (06–07/10/2026): ver, e só então mexer.
 *
 * ─── O que a ficha faz ALÉM de mostrar ────────────────────────────────
 *
 * Mover de estágio e converter em cliente continuam aqui: num funil, a decisão
 * nasce da leitura ("já mandou proposta? então é Proposta"), e mandar a pessoa
 * abrir o formulário de edição só para arrastar o lead um estágio é pedir que
 * ela atravesse a tela que escreve para fazer algo que não é edição.
 *
 * ─── Onde cada ação mora (07/10/2026) ─────────────────────────────────
 *
 * **Converter em Cliente** e **Editar** ficam na FAIXA DO TOPO, no vão à
 * direita do estágio; **Mover para** fica no pé grudado. As duas primeiras
 * estavam no pé também, abaixo da fileira de estágios, e numa ficha que rola
 * isso as escondia até o fim da leitura — enquanto o topo já tinha espaço
 * vazio reservado para nada.
 */
import IconeDoVeiculo from './IconeDoVeiculo'
import Dado, { GradeDeDados } from './DadoDeFicha'
import { formatPhone, formatCpfCnpj, dataDoInstanteBr, instanteBr } from '../utils/formatting'
import { mascaraDeCep } from '../utils/cep'
import {
  IconeTelefone, IconeEmail, IconeLocal, IconeDocumento, IconeCelular,
  IconeEtiqueta, IconeNota, IconeDinheiro,
} from './IconesDeCampo'

const soDigitos = (v) => String(v || '').replace(/\D/g, '')
const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Uma seção da ficha: o cabeçalho (ícone + nome) e a caixa com os dados.
 *
 * `titulo` é OPCIONAL, e a seção sem título não desenha cabeçalho nenhum —
 * nem o ícone. Pedido do dono em 07/10/2026, primeiro para "Origem e
 * responsável" e "Acompanhamento" e no mesmo dia para as outras duas: hoje
 * NENHUMA seção da ficha tem título. O nome da seção não dizia nada que o
 * rótulo de cada campo já não dissesse ("TELEFONE", "E-MAIL", "VEÍCULO",
 * "PRÓXIMA AÇÃO"), e cada cabeçalho repetido empurrava a observação — que é o
 * que se lê de verdade — mais um pedaço para baixo da dobra.
 *
 * O parâmetro fica de pé porque a divisão em caixas continua sendo a mesma, e
 * uma seção futura pode precisar se nomear.
 *
 * O `marginTop` de `espaco` continua: sem título, é ELE que separa uma caixa
 * da outra. Zerado, as duas últimas viram um bloco cinza só.
 */
function SecaoDaFicha({ icone, titulo, espaco = false, children }) {
  return (
    <div style={{ marginTop: espaco ? 16 : 0 }}>
      {titulo && (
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
      )}
      <div className="ios-card" style={{ padding: 14 }}>{children}</div>
    </div>
  )
}

/**
 * O dado que também é um ATALHO: telefone que disca, e-mail que abre o cliente
 * de e-mail, WhatsApp que abre a conversa.
 *
 * Numa ficha de leitura o número não é só informação — é o próximo passo. Sem
 * isto era selecionar, copiar e sair da tela.
 */
function DadoComAtalho({ icone, rotulo, valor, href, cor, titulo }) {
  if (!valor) return <Dado icone={icone} rotulo={rotulo}>{''}</Dado>
  return (
    <Dado icone={icone} rotulo={rotulo}>
      {/* Sem `wrap`, e com o VALOR encolhivel (`minWidth: 0`): o icone e o
          atalho DAQUELE dado, e precisa ficar colado nele como o do WhatsApp.
          Com `flexWrap: 'wrap'` um e-mail longo ocupava a linha inteira da
          coluna e empurrava o icone para a linha de baixo, onde ele parece
          um botao solto que nao pertence a nada. Agora quem quebra e o texto,
          dentro do proprio espaco, e o icone fica ao lado. */}
      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{valor}</span>
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            title={titulo}
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: 26, height: 26, borderRadius: 8, flexShrink: 0,
              color: cor, background: `color-mix(in srgb, ${cor} 14%, transparent)`,
            }}
          >{icone}</a>
        )}
      </span>
    </Dado>
  )
}

export default function FichaDoLead({
  lead, estagios, aoFechar, aoEditar, aoMover, aoConverter,
  // Os NOMES vem de fora: a listagem do funil devolve a linha crua de
  // `client_leads`, com `vendedor_id` e `indicador_id` e mais nada. Quem ja
  // tem as duas listas carregadas e a tela (os seletores do formulario usam as
  // mesmas) — resolver aqui obrigaria a ficha a buscar `/users` sozinha, e o
  // vendedor leva 403 nessa rota.
  vendedorNome, indicadorNome,
}) {
  const estagio = estagios.find((e) => e.key === lead.estagio) || estagios[0]
  const telefone = formatPhone(lead.telefone || '')
  const whatsapp = formatPhone(lead.whatsapp || '')
  const veiculo = [lead.veiculo_marca, lead.veiculo_modelo].filter(Boolean).join(' ')
  const cidade = [lead.cidade, lead.estado].filter(Boolean).join(' · ')
  /* O logradouro e o CEP passaram a existir no lead em 08/10/2026, quando o
     formulario ganhou a busca por CEP. Dado que a tela preenche e nao mostra e
     dado que ninguem confere — e e por este endereco que a visita vai ser
     marcada depois da conversao. */
  const endereco = [lead.endereco, lead.cep ? `CEP ${mascaraDeCep(lead.cep)}` : '']
    .filter(Boolean).join(' · ')

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2 title={lead.nome} style={{
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
          }}>{lead.nome}</h2>
          <div style={{ width: 44 }} />
        </div>

        <div className="ios-modal-body">
          {/* O MESMO resumo do formulário, de propósito: quem vai da ficha para
              a edição encontra a mesma linha no mesmo lugar, e não precisa
              reconferir de quem é a tela que abriu.

              A diferença é a ponta DIREITA: **Converter em Cliente** e
              **Editar** moram aqui, e não no pé (pedido do dono em
              07/10/2026). No pé elas ficavam abaixo da fileira "Mover para" e
              só apareciam depois de rolar a ficha inteira; aqui em cima a
              faixa já tinha um vão vazio à espera, e as duas ações ficam
              visíveis no instante em que a ficha abre. */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            padding: '9px 12px', marginBottom: 14, borderRadius: 10,
            background: `${estagio.color}12`,
            borderLeft: `3px solid ${estagio.color}`,
          }}>
            <span style={{
              padding: '2px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700,
              background: estagio.color, color: '#fff', whiteSpace: 'nowrap', flexShrink: 0,
            }}>{estagio.label}</span>
            {Number(lead.valor_estimado) > 0 && (
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-green)', flexShrink: 0 }}>
                {fmtBRL(lead.valor_estimado)}
              </span>
            )}
            {lead.veiculo_modelo && (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0,
                // O ELÁSTICO da linha. Com os botões na mesma faixa, alguém tem
                // de ceder quando o nome do veículo é longo — e é este, que já
                // corta com reticências. Teto fixo (`maxWidth`) não servia: ou
                // sobrava espaço morto, ou o grupo da direita era empurrado
                // para fora e a faixa quebrava em duas linhas.
                //
                // A BASE É ZERO, e isso não é detalhe: com `flex: 1 1 auto` a
                // faixa continuava quebrando em "VOLKSWAGEN GOL 1.6 TRENDLINE
                // x23", porque `flex-wrap` decide pelo tamanho HIPOTÉTICO do
                // item (a base), antes de encolher ninguém — item que não cabe
                // na base vai para a linha de baixo e nunca chega a ser
                // espremido. Com base 0 ele nunca força a quebra: cresce para
                // o que sobrar e corta o resto.
                flex: '1 1 0%',
                fontSize: 12, color: 'var(--color-text-secondary)',
              }}>
                <IconeDoVeiculo veiculo={lead} tamanho={15} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {veiculo}{Number(lead.veiculo_quantidade) > 1 ? ` x${lead.veiculo_quantidade}` : ''}
                </span>
              </span>
            )}
            {/* As duas ações no fim da MESMA linha do estágio (07/10/2026).
                Antes vinha aqui um "#409 · hoje" — o número interno do lead e
                a idade dele —, e o dono mandou tirar: o número não é por onde
                ninguém procura um lead, a idade já está no cartão do funil de
                onde se veio, e "Criado em" está na própria ficha, mais abaixo.
                O que ele ocupava era o espaço que os botões precisavam para
                caber nesta linha em vez de cair numa segunda.

                `flexShrink: 0` mantém o par inteiro: quem cede espaço é o nome
                do veículo, ao lado, que já corta com reticências. */}
            <div style={{
              marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0,
            }}>
              {lead.estagio !== 'ganho' && (
                <button
                  type="button" className="ios-btn ios-btn-secondary ios-btn-sm" onClick={aoConverter}
                  title="Cria o cliente com estes dados e marca o lead como ganho"
                >Converter em Cliente</button>
              )}
              {/* EDITAR é a porta para o formulário, e fica na ponta: é a ação
                  que escreve, e a ficha inteira abaixo dela não escreve nada. */}
              <button
                type="button" className="ios-btn ios-btn-primary ios-btn-sm"
                onClick={aoEditar}
              >Editar</button>
            </div>
          </div>

          {/* Sem titulo: "CONTATO" e "VEICULO E PLANO" saem na mesma decisao
              das duas ultimas secoes (dono, 07/10/2026) — o rotulo de cada
              campo ja diz TELEFONE, WHATSAPP, E-MAIL, VEICULO, PLANO, e o
              cabecalho so empurrava o conteudo para baixo da dobra. */}
          <SecaoDaFicha>
            <GradeDeDados minimo={170}>
              <DadoComAtalho
                icone={<IconeTelefone tamanho={14} />} rotulo="Telefone" valor={telefone}
                href={soDigitos(telefone).length >= 10 ? `tel:${soDigitos(telefone)}` : null}
                cor="var(--color-blue)" titulo="Ligar"
              />
              {/* WhatsApp e e-mail SEM o botao de atalho (dono, 08/10/2026):
                  o quadradinho verde e o laranja colados ao valor pareciam
                  parte do dado e nao acao, e so o telefone mantem o atalho.
                  Por isso estes dois sao <Dado> cru, e nao <DadoComAtalho>. */}
              <Dado icone={<IconeCelular tamanho={14} />} rotulo="WhatsApp">{whatsapp}</Dado>
              <Dado icone={<IconeEmail tamanho={14} />} rotulo="E-mail">{lead.email || ''}</Dado>
              <Dado icone={<IconeDocumento tamanho={14} />} rotulo="CPF/CNPJ">
                {formatCpfCnpj(lead.cpf_cnpj || '')}
              </Dado>
              <Dado icone={<IconeLocal tamanho={14} />} rotulo="Cidade">{cidade}</Dado>
              <Dado icone={<IconeLocal tamanho={14} />} rotulo="Endereço">{endereco}</Dado>
            </GradeDeDados>
          </SecaoDaFicha>

          <SecaoDaFicha espaco>
            <GradeDeDados minimo={170}>
              <Dado icone={<IconeDoVeiculo veiculo={lead} tamanho={14} />} rotulo="Veículo">{veiculo}</Dado>
              {/* PLACA e ANO na ficha porque a consulta de placa do formulario
                  (08/10/2026) passou a traze-los: dado que a empresa pagou
                  para obter e que so aparecia dentro do modal de edicao e dado
                  que ninguem consulta. */}
              <Dado rotulo="Placa">{lead.veiculo_placa}</Dado>
              <Dado rotulo="Ano">{lead.veiculo_ano}</Dado>
              <Dado rotulo="Cor">{lead.veiculo_cor}</Dado>
              <Dado rotulo="Quantidade">{lead.veiculo_quantidade || 1}</Dado>
              <Dado icone={<IconeEtiqueta tamanho={14} />} rotulo="Plano">{lead.plano}</Dado>
              <Dado icone={<IconeDinheiro tamanho={14} />} rotulo="Valor estimado">
                {Number(lead.valor_estimado) > 0 ? fmtBRL(lead.valor_estimado) : ''}
              </Dado>
            </GradeDeDados>
          </SecaoDaFicha>

          {/* Sem título, por decisão do dono (07/10/2026) — ver `SecaoDaFicha`. */}
          <SecaoDaFicha espaco>
            <GradeDeDados minimo={170}>
              <Dado rotulo="Origem">{String(lead.origem || '').replace(/_/g, ' ')}</Dado>
              <Dado rotulo="Responsável">{vendedorNome}</Dado>
              <Dado rotulo="Indicado por">{indicadorNome}</Dado>
            </GradeDeDados>
          </SecaoDaFicha>

          <SecaoDaFicha espaco>
            <GradeDeDados minimo={170}>
              {/* Com a HORA: e o horario combinado com o cliente, e ate 09/10/2026
                  ele so existia dentro do formulario de Editar. Ver `instanteBr`. */}
              <Dado rotulo="Próxima ação">{instanteBr(lead.proxima_acao, '')}</Dado>
              <Dado rotulo="Criado em">{dataDoInstanteBr(lead.created_at, '')}</Dado>
            </GradeDeDados>
            {/* A observação fora da grade: é texto corrido, e numa coluna de
                170px cada frase virava sete linhas. */}
            <div style={{ marginTop: 12 }}>
              <Dado icone={<IconeNota tamanho={14} />} rotulo="Observação">{lead.observacao}</Dado>
            </div>
          </SecaoDaFicha>
        </div>

        {/* O pé GRUDADO, agora só com a fileira de estágios: ele rola junto
            com a ficha e, sem o `sticky`, "Mover para" sumiria justamente no
            fim da leitura, que é quando se decide o estágio. Converter e
            Editar saíram daqui para a faixa do topo em 07/10/2026. */}
        <div style={{
          position: 'sticky', bottom: 0, zIndex: 1,
          padding: '12px 20px', background: 'var(--color-surface)',
          borderTop: '0.5px solid var(--color-separator)',
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
          }}>
            <span style={{
              fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
              textTransform: 'uppercase', color: 'var(--color-text-secondary)',
              marginRight: 2,
            }}>Mover para</span>
            {estagios.filter((e) => e.key !== lead.estagio).map((e) => (
              <button
                key={e.key} type="button" className="ios-btn ios-btn-sm"
                onClick={() => aoMover(e.key)}
                style={{
                  borderRadius: 999, fontWeight: 600, cursor: 'pointer',
                  border: `1px solid ${e.color}`, background: `${e.color}12`, color: e.color,
                }}
              >{e.label}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
