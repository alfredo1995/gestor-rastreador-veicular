/**
 * O MODAL DA VISITA — ver a ordem da agenda, e editar no mesmo quadro.
 *
 * ─── O que o dono pediu, em 07/10/2026 ────────────────────────────────
 *
 * "Remove os ícones da setinha, colocar ícone de agenda para poder visualizar
 * os dados da agenda... aplicar conceito de UI/UX design para deixar esse modal
 * de abrir e editar no padrão bonito e intuitivo."
 *
 * O cartão da agenda tinha ◀ ▶ (mover na rota), 💬 e Editar — e NENHUM jeito de
 * so OLHAR a ordem. Quem quisesse conferir o endereço inteiro, o técnico ou a
 * situação precisava abrir a EDIÇÃO: um formulário com campos editáveis, botão
 * Salvar e o risco de sair gravando sem querer, para fazer uma leitura. Abrir a
 * porta de escrita para ler e o tipo de atalho que acaba em dado trocado.
 *
 * ─── As decisões de desenho, e o porquê de cada uma ───────────────────
 *
 *   · UM modal, dois modos. "Ver" e "Editar" mostram a MESMA ficha, na mesma
 *     ordem, nos mesmos lugares — muda so o que e campo e o que e texto. Dois
 *     quadros diferentes para a mesma ordem obrigariam a reaprender o layout no
 *     meio da tarefa, e e como as duas telas se afastam na manutencao.
 *   · Entra em LEITURA. O botao 📅 do cartao abre aqui; "Editar" abre no mesmo
 *     quadro ja em edicao. De dentro da leitura da para passar a editar sem
 *     fechar nada, e CANCELAR volta para a leitura — nao fecha o modal, que e o
 *     que faz perder o lugar.
 *   · SECOES com icone e caixa cinza, que e o padrao fixo do painel desde
 *     30/09/2026 (ver `padrao-form-em-secoes`). A ordem delas e a da pergunta
 *     que se faz na agenda: QUEM e onde, QUANDO, O QUE, e o recado.
 *   · A NOTA tem moldura laranja e etiqueta, igual a de `ModalDaConversa`: ela
 *     e da GESTAO e nao e recado para o tecnico. Confundir as duas foi o
 *     defeito de 06/10/2026, quando os dois lados escreviam no mesmo campo e
 *     quem salvasse por ultimo apagava o do outro.
 *   · A CONVERSA nao e copiada para ca — tem botao que abre o quadro dela. Duas
 *     caixas de escrever na mesma tela e exatamente o que confunde nota com
 *     recado, e `ModalDaConversa` ja faz isso bem.
 *
 * A regra de SALVAR mora aqui junto com o formulario, e manda somente o campo
 * que a pessoa mexeu — ver `corpoDaEdicao`, que carrega as tres recusas reais
 * que isso conserta.
 */
import { useState } from 'react'
import IconeDoVeiculo from './IconeDoVeiculo'
import MapaDoEndereco from './MapaDoEndereco'
import { STATUS_BADGE_MAP, dataBr, paraCampoDeData } from '../utils/formatting'
import { rotuloDoTipo } from '../utils/tipoDoVeiculo'

/** Concluída e cancelada não se editam — a API recusa (`exigirOrdemAberta`). */
const ENCERRADAS = ['concluida', 'cancelada']

/** Um par rótulo/valor da ficha: rótulo pequeno e maiúsculo, valor lido. */
function Dado({ rotulo, valor, largo = false }) {
  return (
    <div style={{ minWidth: 0, gridColumn: largo ? '1 / -1' : undefined }}>
      <div style={{
        fontSize: 10, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase',
        color: 'var(--color-text-secondary)', marginBottom: 2,
      }}>{rotulo}</div>
      <div style={{ fontSize: 13.5, overflowWrap: 'anywhere' }}>
        {valor || <span style={{ color: 'var(--color-text-secondary)' }}>—</span>}
      </div>
    </div>
  )
}

/** O cabeçalho de uma seção: ícone + título, no padrão das outras telas. */
function Secao({ icone, titulo, children, acima = 12 }) {
  return (
    <>
      <div className="ios-list-header" style={{ marginTop: acima, paddingLeft: 4 }}>{icone} {titulo}</div>
      {children}
    </>
  )
}

/** A caixa cinza que agrupa os campos/dados de uma seção. */
function Caixa({ children, grade = false }) {
  return (
    <div className="ios-list" style={{
      background: 'var(--color-surface-secondary)',
      ...(grade ? {
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))',
        gap: '10px 14px', padding: '12px 14px',
      } : null),
    }}>{children}</div>
  )
}

/** Os valores que o formulário edita, lidos da ordem. */
function valoresDaOs(os, dataPadrao) {
  return {
    data_agendada: os.data_agendada ? String(os.data_agendada).slice(0, 10) : (dataPadrao || ''),
    hora_agendada: os.hora_agendada || '',
    installer_id: os.installer_id ? String(os.installer_id) : '',
    status: os.status,
    observacoes: os.observacoes || '',
  }
}

/**
 * Salvar manda SO o campo que mudou — e isso nao e economia de rede, e o
 * conserto de tres recusas medidas em producao em 06/10/2026:
 *
 *   · ordem SEM instalador: o modal mandava `installer_id: ''` e a API
 *     respondia "Dados invalidos" (campo em branco virava 0). Nao havia como
 *     marcar a hora de uma ordem que ainda nao tinha tecnico.
 *   · ordem em "aguardando peca": o modal reenviava o status atual, que a API
 *     nao aceitava gravar — nem para corrigir so a observacao.
 *   · o TECNICO levava 403 em TODA edicao ("sem permissao para alterar:
 *     installer_id"), porque quem atribui tecnico e a gestao e o modal mandava
 *     o campo mesmo sem ele ter tocado nele.
 *
 * `''` no instalador vira `null` de proposito: e assim que se DESATRIBUI, e a
 * API trata nulo como limpar o vinculo.
 */
function corpoDaEdicao(form, original) {
  const corpo = {}
  for (const campo of ['data_agendada', 'hora_agendada', 'installer_id', 'status', 'observacoes']) {
    const atual = form[campo] ?? ''
    if (String(atual) === String(original[campo] ?? '')) continue
    corpo[campo] = campo === 'installer_id' && atual === '' ? null : atual
  }
  return corpo
}

export default function ModalDaVisita({
  ordem, ehTecnico = false, instaladores = [], dataPadrao = '', salvando = false,
  modoInicial = 'ver', onSalvar, onFechar, onAbrirConversa,
}) {
  // O formulário nasce do que a ordem JÁ tem, e NÃO há efeito que o recarregue
  // quando a ordem muda: quem abre passa `key={ordem.id + modo}`, e trocar a
  // chave monta o quadro do zero. Sincronizar estado com prop dentro de um
  // `useEffect` é a receita da renderização em cascata — e, pior aqui, de um
  // quadro mostrando a visita nova com os valores da anterior no instante
  // entre o render e o efeito; um Salvar nesse instante grava na ordem errada.
  const [modo, setModo] = useState(modoInicial)
  const [form, setForm] = useState(() => valoresDaOs(ordem ?? {}, dataPadrao))

  if (!ordem) return null

  const editando = modo === 'editar'
  const encerrada = ENCERRADAS.includes(ordem.status)
  const nota = String(ordem.observacoes ?? '').trim()
  const quantasMensagens = Number(ordem.mensagens ?? 0)
  const quando = [
    ordem.data_agendada ? dataBr(ordem.data_agendada, '') : '',
    ordem.hora_agendada ? `às ${ordem.hora_agendada}` : '',
  ].filter(Boolean).join(' ')

  const placa = ordem.vehicle_placa ? (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <IconeDoVeiculo veiculo={ordem} tamanho={16}
        title={[rotuloDoTipo(ordem), ordem.vehicle_cor].filter(Boolean).join(' ') || 'Veículo'} />
      {ordem.vehicle_placa}
    </span>
  ) : null

  function salvar() {
    const corpo = corpoDaEdicao(form, valoresDaOs(ordem, dataPadrao))
    onSalvar(corpo, () => setModo('ver'))
  }

  return (
    <div className="ios-modal-overlay" onClick={onFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        {/* CABEÇALHO: a identidade da ordem à esquerda, a situação como badge.
            O botão da direita é o VERBO do momento — "Editar" quando se está
            lendo, "Salvar" quando se está escrevendo —, e nunca os dois. */}
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={editando && modoInicial === 'ver' ? () => setModo('ver') : onFechar}>
            {editando && modoInicial === 'ver' ? 'Cancelar' : 'Fechar'}
          </button>
          {/* HORA, NUMERO, SITUAÇÃO E SERVIÇO no cabeçalho — tudo junto.
              Pedido do dono em 07/10/2026, apontando o quadro: "colocar essas
              informações, horário, concluído e retirada, junto onde está o
              OS-000092".

              Elas moravam numa faixa logo abaixo, e eram as mesmas quatro
              coisas que o cabeçalho já começava a dizer: o número no meio e a
              situação à direita. Duas linhas para uma identidade só — e, num
              modal de altura fixa, a faixa custava ~60px que a ficha e o mapa
              aproveitam melhor.

              `numero_os` já vem como "OS-000064"; o prefixo escrevia
              "OS OS-000064" no título. */}
          {/* O NÚMERO DA ORDEM e as duas pastilhas — sem a hora.
              Terceiro ajuste do dono no mesmo quadro, em 07/10/2026: "remove
              só o horário, deixa a OS no título".

              A hora não se perde: ela está em Agendamento, em "Quando", duas
              seções abaixo, junto da data — que é a leitura completa, e não só
              o relógio. No topo ela era a terceira vez que o mesmo horário
              aparecia para quem veio do cartão da agenda, onde ele já é a
              maior coisa da tela.

              `flexWrap` fica, pelo mesmo motivo de antes: a 390px nada pode
              sair pela borda do modal. */}
          <div style={{
            flex: 1, minWidth: 0, display: 'flex', alignItems: 'center',
            justifyContent: 'center', gap: 8, flexWrap: 'wrap',
          }}>
            {/* O NÚMERO como pastilha, do mesmo tamanho das outras duas
                (pedido do dono em 07/10/2026: "transforma esse título de OS em
                um botão não clicado, com a mesma medida, igual indicação e
                agendada"). Três coisas na mesma linha com pesos diferentes
                faziam o número parecer um título solto no meio de dois chips.

                Continua sendo `h2`, e não `span`: é o NOME deste quadro para
                quem usa leitor de tela — um diálogo que abre sem dizer de que
                ordem é vira só "diálogo". A classe muda a aparência; o papel
                no documento fica.

                `cursor: default` existe porque a pastilha tem cara de botão e
                NÃO é: sem ele, a mão do ponteiro promete um clique que não
                acontece. */}
            <h2 className="ios-badge ios-badge-gray"
              style={{ margin: 0, fontSize: 12, fontWeight: 600, cursor: 'default' }}>
              {ordem.numero_os || `OS ${ordem.id}`}
            </h2>
            <span className={`ios-badge ${STATUS_BADGE_MAP[ordem.status] || 'ios-badge-gray'}`}>
              {String(ordem.status ?? '').replace(/_/g, ' ') || 'sem situação'}
            </span>
            {ordem.tipo_servico && (
              <span className="ios-badge ios-badge-blue">🔧 {String(ordem.tipo_servico).replace(/_/g, ' ')}</span>
            )}
          </div>
          {editando ? (
            <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={salvar} disabled={salvando}>
              {salvando ? '...' : 'Salvar'}
            </button>
          ) : encerrada ? (
            /* Ordem encerrada não se edita: a API recusa, e oferecer o botão
               era mandar a pessoa bater numa porta fechada (06/10/2026). */
            /* O que falta dizer é que NÃO SE EDITA — a situação em si já está
               no badge, dois dedos à esquerda, desde que ela subiu para o
               cabeçalho. Repetir a palavra aqui gastava o único canto que
               explica por que não há botão. */
            <span style={{ fontSize: 11, color: 'var(--color-text-secondary)', maxWidth: 96, textAlign: 'right' }}>
              não se edita
            </span>
          ) : ehTecnico ? (
            /* O TECNICO NAO EDITA A VISITA (decisao do dono, 07/10/2026). O
               unico campo que lhe sobrava aqui era a situacao, e isso tem porta
               propria: "Iniciar" no cartao, e concluir em Minhas Ordens — com
               check-list, fotos e materiais, que e o que fecha uma ordem de
               verdade. Sem botao, este quadro e so leitura para ele. */
            <span style={{ width: 60 }} />
          ) : (
            <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={() => setModo('editar')}>
              Editar
            </button>
          )}
        </div>

        <div className="ios-modal-body">
          {/* A faixa de identidade que ficava AQUI — hora, situação e serviço
              — subiu para o cabeçalho em 07/10/2026, a pedido do dono: eram as
              mesmas quatro coisas que o cabeçalho já dizia pela metade, em
              duas linhas, e num modal de altura fixa cada linha repetida é
              conteúdo a menos. */}

          {/* QUEM e ONDE — nunca é campo: cliente, telefone e endereço são da
              ordem de serviço, e mudam na tela dela, não na agenda.

              SEM cabeçalho de seção (decisão do dono, 07/10/2026, apontando o
              "CLIENTE E LOCAL" no print). Ele era a única seção do quadro que
              não precisava se apresentar: cada dado aqui dentro já traz o
              próprio rótulo — CLIENTE, TELEFONE, VEÍCULO, ENDEREÇO —, e o
              cabeçalho só repetia em maiúsculas duas das quatro palavras que
              vêm logo abaixo. É a primeira coisa do corpo do quadro: a caixa
              começa onde o olho já estava. As outras seções (Agendamento,
              Situação, Nota) seguem com cabeçalho, porque ali ele separa
              blocos que de outro modo se confundiriam. */}
          <div style={{ marginTop: 14 }}>
            <Caixa grade>
              <Dado rotulo="Cliente" valor={ordem.client_nome} largo />
              <Dado rotulo="Telefone" valor={ordem.client_telefone
                ? <a href={`tel:${String(ordem.client_telefone).replace(/\D/g, '')}`}>{ordem.client_telefone}</a>
                : null} />
              <Dado rotulo="Veículo" valor={placa} />
              <Dado rotulo="Endereço" valor={ordem.endereco} largo />
            </Caixa>

            {/* O ENDEREÇO DESENHADO, logo abaixo do escrito.
                Pedido do dono em 07/10/2026, com o print deste quadro aberto:
                "mostrar o mapa onde está mostrando o endereço". É a mesma ordem
                que ele escolheu na ficha do ponto de instalação e na ordem de
                serviço: primeiro o endereço por escrito, depois o lugar
                desenhado, na largura inteira.

                Só aparece com COORDENADA gravada. Sem ela o componente diria
                "sem mapa" embaixo de um endereço que acabou de ser lido — ruído
                onde já há resposta —, e cravar um pino em (0, 0) cai no Golfo da
                Guiné e parece informação. A coordenada vem de
                `service_orders.latitude`, resolvida quando o endereço é gravado
                (`modules/service-orders/mapa-do-atendimento.ts`): enquanto a
                ordem não tiver a dela, este quadro fica como estava. */}
            {ordem.latitude != null && ordem.longitude != null && (
              <div style={{ marginTop: 10 }}>
                <MapaDoEndereco
                  latitude={ordem.latitude} longitude={ordem.longitude}
                  titulo={ordem.client_nome} endereco={ordem.endereco} altura={200}
                />
              </div>
            )}
          </div>

          {/* QUANDO. Para o técnico isto é LEITURA mesmo em edição: remarcar
              visita é combinar com o cliente, e quem fala com o cliente é o
              escritório (decisão do dono, 06/10/2026). A API também recusa. */}
          <Secao icone="📅" titulo="Agendamento">
            {editando && !ehTecnico ? (
              <Caixa>
                <div className="ios-form-row">
                  <label>Data</label>
                  <input type="date" value={paraCampoDeData(form.data_agendada || '')}
                    onChange={(e) => setForm({ ...form, data_agendada: e.target.value })} />
                </div>
                <div className="ios-form-row">
                  <label>Hora</label>
                  <input type="time" value={paraCampoDeData(form.hora_agendada || '', 'time')}
                    onChange={(e) => setForm({ ...form, hora_agendada: e.target.value })} />
                </div>
                <div className="ios-form-row">
                  <label>Instalador</label>
                  <select value={form.installer_id || ''}
                    onChange={(e) => setForm({ ...form, installer_id: e.target.value })}>
                    <option value="">Sem técnico atribuído</option>
                    {instaladores.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
                  </select>
                </div>
              </Caixa>
            ) : (
              <Caixa grade>
                <Dado rotulo="Quando" valor={quando || 'sem data marcada'} />
                <Dado rotulo="Técnico" valor={ordem.installer_nome} />
                {editando && ehTecnico && (
                  <div style={{ gridColumn: '1 / -1', fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                    Para remarcar, fale com o escritório.
                  </div>
                )}
              </Caixa>
            )}
          </Secao>

          {/* A SITUAÇÃO é o único campo que o técnico edita aqui. Concluir e
              cancelar NÃO entram na lista: cada um tem porta própria, com
              check-list, assinatura, ativação da placa e rastro. A lista
              oferecia os seis e a API grava estes quatro — as outras duas
              davam "Dados inválidos". */}
          {editando && (
            <Secao icone="🔧" titulo="Situação da ordem">
              <Caixa>
                <div className="ios-form-row">
                  <label>Situação</label>
                  <select value={form.status || 'agendada'} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="aberta">Aberta</option>
                    <option value="agendada">Agendada</option>
                    <option value="em_andamento">Em andamento</option>
                    <option value="aguardando_peca">Aguardando peça</option>
                  </select>
                </div>
              </Caixa>
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', margin: '6px 4px 0' }}>
                Concluir ou cancelar a ordem é feito na tela de Ordens de Serviço.
              </div>
            </Secao>
          )}

          {/* A NOTA DA ORDEM. Em leitura ela tem moldura laranja e etiqueta —
              a mesma de `ModalDaConversa` —, porque a diferença entre NOTA (da
              gestão, fixa) e RECADO (conversa, com autor e hora) precisa ser
              vista, e não explicada: confundi-las foi o defeito que apagava
              mensagem em silêncio até 06/10/2026.
              Quem escreve é a gestão; o técnico lê. */}
          {editando && !ehTecnico ? (
            <Secao icone="📝" titulo="Nota da ordem (da gestão)">
              <Caixa>
                {/* `cadastro-campo`, e NAO `ios-form-row`: a linha de Ajustes
                    do iOS poe o rotulo a esquerda e o controle a direita, numa
                    linha so — com um `textarea` dentro, a caixa de escrever
                    sai espremida num canto, com duas palavras por linha. Era
                    assim que a nota aparecia no modal antigo. Aqui o campo e
                    um bloco: rotulo em cima, caixa de largura cheia embaixo. */}
                <div className="cadastro-campo">
                  <label htmlFor="visita-nota">Nota</label>
                  <textarea id="visita-nota" rows={3} maxLength={2000}
                    value={form.observacoes || ''}
                    onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
                    placeholder="Ex.: cliente só libera o veículo depois das 14h; portaria exige crachá." />
                </div>
              </Caixa>
              <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)', margin: '6px 4px 0', lineHeight: 1.5 }}>
                Fica visível no cartão da agenda e na ordem, para toda a equipe — é o recado fixo
                da visita, e vale até alguém reescrever.
                <strong> Não é mensagem para o técnico:</strong> para falar com ele use a conversa,
                que guarda autor, hora e as duas respostas.
              </div>
            </Secao>
          ) : nota ? (
            <Secao icone="📝" titulo="Nota da ordem">
              <div style={{
                borderLeft: '3px solid var(--color-orange)',
                background: 'var(--color-surface-secondary)',
                borderRadius: '0 10px 10px 0', padding: '9px 12px',
              }}>
                <div style={{
                  fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase',
                  color: 'var(--color-orange)', marginBottom: 3,
                }}>escrita pela gestão</div>
                <div style={{ fontSize: 13.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {nota}
                </div>
              </div>
            </Secao>
          ) : null}

          {/* A CONVERSA mora no quadro dela, e aqui fica a PORTA. Duas caixas
              de escrever na mesma tela é o que volta a misturar nota com
              recado; e o número diz se há algo esperando resposta antes do
              clique. O botão ocupa a largura toda e fica centralizado, que é o
              padrão de botão do painel desde 02/10/2026. */}
          {onAbrirConversa && (
            <div style={{ marginTop: 16, display: 'flex', justifyContent: 'center' }}>
              <button
                className={`ios-btn ${quantasMensagens ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
                style={{ width: '100%', maxWidth: 320 }}
                onClick={() => onAbrirConversa(ordem)}
                title={quantasMensagens
                  ? `Ver e responder — ${quantasMensagens} mensagem(ns)`
                  : 'Abrir a conversa da ordem (nenhuma mensagem ainda)'}>
                💬 Conversa com {ehTecnico ? 'o escritório' : 'o técnico'}
                {quantasMensagens ? ` · ${quantasMensagens}` : ''}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
