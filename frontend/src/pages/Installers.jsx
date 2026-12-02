/**
 * INSTALADORES — quem vai ate o carro e monta o rastreador.
 *
 * ─── O que mudou em 07/10/2026 ────────────────────────────────────────
 *
 * Pedido do dono, logo depois da mesma faxina em Indicadores: "melhora a tela
 * de instaladores do mesmo jeito". O mesmo jeito sao quatro coisas — o fone no
 * lugar da palavra "Telefone:", o numero formatado, os icones desenhados no
 * lugar dos emoji, e um botao para VER o cadastro sem abrir o que escreve.
 *
 * Mas aqui a ficha nao e so leitura confortavel: **ela responde a pergunta que
 * a lista nunca soube responder.** O cartao mostra nome, cidade e valor, e
 * nenhum dos tres muda quando o tecnico para de trabalhar. Quantas ordens ele
 * tem? Quantas ficaram em aberto? E — a que custa dinheiro — ele CONSEGUE
 * abri-las no celular?
 *
 * Esse ultimo par e o motivo de a ficha existir. "Sem login" ja aparecia na
 * lista desde 29/09/2026, mas como texto cinza do lado de "Com login", com o
 * mesmo peso de uma cidade. Ele nao e um atributo: tecnico sem login nao
 * enxerga ordem nenhuma, a lista do celular esconde (o escopo esta certo) e a
 * conferencia de transmissao responde 404. **Nada da erro, e a instalacao
 * simplesmente nao acontece** — foi medido em producao com oito cadastros
 * assim, numa empresa que operava com os tres tecnicos dela sem acesso.
 *
 * Agora ele e um CHIP vermelho, e a ficha cruza os dois numeros: quando ha
 * ordem em aberto E nao ha login, ela diz em voz alta quantas visitas estao
 * paradas e o que fazer para destravar.
 */
import { useState, useEffect } from 'react'
import CrudPage from '../components/CrudPage'
import {
  IconeTelefone, IconeLocal, IconeDinheiro, IconeEtiqueta,
  IconeCelular, IconeTecnico, IconeOrdem,
} from '../components/IconesDeCampo'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'
import { getStatusBadge } from '../utils/ui'
import { formatPhone } from '../utils/formatting'
import api from '../services/api'

/** O tecnico consegue abrir ordem no celular? E a unica leitura deste campo. */
const temLogin = (item) => item?.acesso_app === 'Com login'

const columns = [
  {
    key: 'nome', label: 'Nome',
    iconeDoTitulo: () => <IconeTecnico tamanho={17} />,
  },
  // DESENHO e nao emoji nos chips (07/10/2026). O 📍 sai VERMELHO dentro do
  // chip azul e o 💰 sai AMARELO dentro do verde: emoji nao aceita cor, entao
  // cada chip tinha duas cores brigando — a da informacao e a que a fonte do
  // sistema escolheu. Com `currentColor` o desenho e da cor do chip.
  { key: 'cidade', label: 'Cidade', chip: 'blue', chipIcone: <IconeLocal tamanho={12} /> },
  { key: 'valor_instalacao', label: 'Valor', money: true, chip: 'green', chipIcone: <IconeDinheiro tamanho={12} /> },
  {
    // QUEM ESTA "Sem login" NAO RECEBE ORDEM NENHUMA NO CELULAR.
    //
    // O cadastro e o acesso sao duas coisas, e ate 29/09/2026 a diferenca nao
    // aparecia em lugar algum: dava para atribuir uma OS a um tecnico que nunca
    // conseguiria abri-la, sem erro e sem aviso. A coluna vem do servidor
    // (`acesso_app`), e nao do `user_id` cru, porque a resposta e o que interessa.
    //
    // CHIP, e com a cor dizendo o estado (07/10/2026): como texto cinza
    // "Acesso: Sem login" tinha o mesmo peso da cidade, e e o unico campo do
    // cartao que significa trabalho parado. Vermelho porque e isso que ele e —
    // nao um atributo do cadastro, e sim uma falta.
    //
    // Para dar acesso, crie a conta em Usuarios com perfil instalador: ela adota
    // o cadastro de mesmo nome sozinha (ver `users/cadastro-de-campo.ts`). Nao ha
    // campo de vinculo aqui de proposito, desde 26/09/2026.
    key: 'acesso_app', label: 'Acesso',
    chip: (item) => (temLogin(item) ? 'green' : 'red'),
    chipIcone: <IconeCelular tamanho={12} />,
  },
  {
    key: 'telefone', label: 'Telefone',
    // Formata na LISTA: o cadastro guarda os onze digitos colados, e quem
    // precisa ligar para o tecnico separava os numeros com o dedo na tela.
    telefone: true,
    // O desenho no lugar da palavra "Telefone:" — num cartao de 320px a
    // palavra era o que faltava para o numero caber inteiro.
    icone: <IconeTelefone tamanho={14} />,
  },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'Dados', secaoIcone: <IconeTecnico tamanho={15} /> },
  { key: 'telefone', label: 'Telefone', mask: 'phone', maxDigits: 11, placeholder: '(00) 00000-0000', secao: 'Dados' },
  { key: 'cidade', label: 'Cidade', placeholder: 'Onde ele atende', secao: 'Dados' },
  {
    key: 'valor_instalacao', label: 'Valor Instalação', type: 'number',
    secao: 'Trabalho', secaoIcone: <IconeDinheiro tamanho={15} />,
    // `0,00` e nao o rotulo repetido: sem `placeholder`, a CrudPage escreve o
    // ROTULO dentro do campo, e a linha saia com "Valor Instalação" duas vezes.
    placeholder: '0,00',
    ajuda: 'Quanto a empresa paga a ele por instalação feita.',
  },
  {
    key: 'codigo', label: 'Código', secao: 'Trabalho', placeholder: 'Opcional',
    // A ajuda diz o que o campo NAO e: ja houve quem procurasse aqui o acesso
    // ao aplicativo, por ser o unico campo que parece uma credencial.
    ajuda: 'Identificação interna da equipe. Não tem relação com o acesso ao aplicativo.',
  },
  // Sem o campo "Usuario do app" desde 26/09/2026: a conta com perfil
  // instalador, criada em Usuarios, ja nasce ligada a este cadastro (ou adota o
  // de mesmo nome). Ver `backend-node/src/modules/users/cadastro-de-campo.ts`.
  /*
    O ACESSO AO APLICATIVO NASCE COM O TECNICO.

    O caminho de ida existe desde 26/09 (criar a conta em Usuarios liga este
    cadastro). O de VOLTA, que e o mais usado, faltava: a empresa cadastra o
    tecnico quando ele entra e so depois alguem pensa em dar acesso.

    Medido em producao em 09/10/2026: 9 dos 21 instaladores nao tem login. Sem
    ele, `/agenda/me` devolve `installer: null` — o tecnico abre o aplicativo e
    nao ha visita nenhuma, sem erro em lugar nenhum.

    Some quando ja HA conta ligada, e isso nao e enfeite: um login em DOIS
    cadastros faz as ordens de um deles responderem 404 para o proprio tecnico
    (`um-login-um-cadastro.test.ts`).
  */
  { key: 'login.email', label: 'E-mail de acesso', type: 'email', placeholder: 'técnico@empresa.com.br',
    secao: 'Acesso ao aplicativo', secaoIcone: '🔑',
    ajuda: 'Opcional. Preenchendo e-mail e senha, o login do técnico já nasce ligado a este cadastro.',
    visivelSe: (_form, editando) => !editando || !editando.user_id },
  { key: 'login.senha', label: 'Senha', type: 'password',
    secao: 'Acesso ao aplicativo',
    visivelSe: (_form, editando) => !editando || !editando.user_id },
]

const ROTULO = {
  fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
  color: 'var(--color-text-secondary)',
  display: 'flex', alignItems: 'center', gap: 6,
}

/** So os digitos — e o que o `tel:` e o `wa.me` aceitam. */
const digitos = (v) => String(v ?? '').replace(/\D/g, '')

/**
 * Um dado da ficha: rotulo com icone em cima, valor embaixo.
 *
 * Campo vazio mostra travessao em vez de sumir: numa ficha de leitura o buraco
 * informa — "este tecnico nao tem valor combinado" e o que o financeiro precisa
 * saber ANTES de fechar o mes. Omitido, ele procuraria o valor que nao esta la
 * achando que a tela e que nao mostra.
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

/**
 * A FICHA DO INSTALADOR.
 *
 * Busca `GET /installers/:id` — e aqui a consulta se paga, diferente da ficha
 * do Indicador: o detalhe traz DUAS coisas que a listagem nao tem, e as duas
 * sao o motivo de a ficha existir.
 *
 *   `user`      quem e o login dele (nome e e-mail), e nao so "tem ou nao tem"
 *   `os_stats`  quantas ordens, quantas concluidas, quantas em aberto
 *
 * Enquanto carrega, o quadro ja mostra o que veio do cartao. Tela que abre
 * vazia e espera parece travada, e o nome e o telefone ja estao na mao.
 */
function FichaDoInstalador({ instalador, aoFechar, aoEditar }) {
  const [detalhe, setDetalhe] = useState(null)

  useEffect(() => {
    let vivo = true
    api.get(`/installers/${instalador.id}`)
      .then(({ data }) => { if (vivo) setDetalhe(data.data) })
      // Erro na consulta NAO apaga o quadro: o que veio do cartao continua
      // valendo, e so os numeros das ordens ficam sem resposta.
      .catch(() => { if (vivo) setDetalhe({ ...instalador, os_stats: null }) })
    return () => { vivo = false }
  }, [instalador])

  const i = detalhe ?? instalador
  const fone = digitos(i.telefone)
  const stats = detalhe?.os_stats
  const comLogin = temLogin(i)
  /* O CRUZAMENTO QUE JUSTIFICA A FICHA: ordem esperando um tecnico que nao
     consegue abrir o celular. Cada um dos dois numeros, sozinho, nao alarma
     ninguem — "sem login" parece pendencia de cadastro, e "3 em aberto" parece
     agenda normal. Juntos sao trabalho parado AGORA. */
  const paradas = !comLogin && stats && stats.pendentes > 0 ? stats.pendentes : 0

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 580 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>Instalador</h2>
          <span style={{ width: 60 }} />
        </div>
        <div className="ios-modal-body">
          {/* O nome tem a largura toda aqui, e nao no cabecalho do modal: ali
              ele divide a linha com os dois botoes e sairia cortado. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
            <span style={{
              width: 44, height: 44, borderRadius: 12, flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: 'rgba(255,149,0,0.14)', color: 'var(--color-orange)',
            }}>
              <IconeTecnico tamanho={26} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 17, fontWeight: 700, overflowWrap: 'anywhere' }}>{i.nome}</div>
              <div style={{ marginTop: 4 }}>{getStatusBadge(i.status)}</div>
            </div>
          </div>

          {paradas > 0 && (
            /* A FAIXA SO APARECE QUANDO HA O QUE FAZER.
               Aviso que aparece sempre vira moldura e para de ser lido — e o
               cadastro sem login de um tecnico que nao tem ordem nenhuma nao e
               problema de ninguem hoje. */
            <div style={{
              display: 'flex', gap: 10, alignItems: 'flex-start',
              padding: '12px 14px', marginBottom: 16, borderRadius: 10,
              background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)',
            }}>
              <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1 }}>
                <IconeCelular tamanho={16} />
              </span>
              <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                <strong>
                  {paradas === 1
                    ? '1 ordem em aberto, e ele não consegue abrir no celular.'
                    : `${paradas} ordens em aberto, e ele não consegue abrir no celular.`}
                </strong>
                <br />
                Crie a conta dele em Usuários com o perfil <strong>instalador</strong> —
                ela se liga a este cadastro sozinha, pelo nome.
              </div>
            </div>
          )}

          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: 14,
          }}>
            <Dado icone={<IconeTelefone tamanho={13} />} rotulo="Telefone">
              {fone ? <a href={`tel:${fone}`}>{formatPhone(i.telefone)}</a> : '—'}
            </Dado>
            <Dado icone={<IconeLocal tamanho={13} />} rotulo="Cidade">
              {i.cidade || '—'}
            </Dado>
            <Dado icone={<IconeDinheiro tamanho={13} />} rotulo="Valor por instalação">
              {/* Nulo e "sem valor combinado", e nao zero — zero seria
                  "combinamos nao pagar", que e outra coisa. */}
              {i.valor_instalacao != null && i.valor_instalacao !== ''
                ? `R$ ${Number(i.valor_instalacao).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                : 'Sem valor combinado'}
            </Dado>
            <Dado icone={<IconeEtiqueta tamanho={13} />} rotulo="Código">
              {i.codigo || '—'}
            </Dado>
            <Dado icone={<IconeCelular tamanho={13} />} rotulo="Acesso ao aplicativo">
              <span style={{ color: comLogin ? 'var(--color-green)' : 'var(--color-red)', fontWeight: 600 }}>
                {comLogin ? 'Com login' : 'Sem login'}
              </span>
              {/* QUEM e o login, e nao so "tem": com dois cadastros ligados ao
                  mesmo e-mail, as ordens de um deles passam a responder 404
                  para o proprio tecnico (`escopoDoTecnico` escolhe um). O
                  e-mail a vista e o que deixa a duplicidade ser notada. */}
              {comLogin && detalhe?.user && (
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 2 }}>
                  {detalhe.user.email}
                </div>
              )}
            </Dado>
          </div>

          <div style={{ marginTop: 18 }}>
            <div style={ROTULO}>
              <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeOrdem tamanho={13} /></span>
              Ordens de serviço deste técnico
            </div>
            <div style={{ marginTop: 6 }}>
              {stats ? (
                stats.total_os > 0 ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <span className="ios-badge ios-badge-blue">{stats.total_os} no total</span>
                    <span className="ios-badge ios-badge-green">{stats.concluidas} concluídas</span>
                    <span className="ios-badge ios-badge-orange">{stats.pendentes} em aberto</span>
                  </div>
                ) : (
                  /* ZERO E RESPOSTA, e nao tela vazia: "nunca recebeu ordem" e
                     o que diz que o cadastro esta ali sem uso. Tres pastilhas
                     zeradas diriam a mesma coisa ocupando tres vezes o espaco. */
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                    Nenhuma ordem atribuída a ele até agora.
                  </span>
                )
              ) : (
                <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                  {detalhe ? 'Não foi possível contar as ordens.' : 'Carregando...'}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 20, flexWrap: 'wrap' }}>
            {fone && (
              <a
                className="ios-btn ios-btn-secondary"
                /* `textDecoration: none` porque e uma ancora: `.ios-btn` foi
                   escrita para `<button>` e nao desliga o sublinhado do link. */
                style={{ flex: 1, minWidth: 150, textDecoration: 'none' }}
                /* `55` na frente: o `wa.me` exige o pais, e o telefone e
                   gravado so com DDD. Sem ele o WhatsApp abre dizendo que o
                   numero e invalido. */
                href={`https://wa.me/55${fone}`}
                target="_blank" rel="noopener noreferrer"
              >Chamar no WhatsApp</a>
            )}
            <button className="ios-btn ios-btn-secondary" style={{ flex: 1, minWidth: 150 }} onClick={aoEditar}>
              Editar cadastro
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Installers() {
  const [vendo, setVendo] = useState(null)

  return (
    <>
      <CrudPage
        title="Instaladores"
        pageIcon="👷"
        pageColor="orange"
        endpoint="/installers"
        // GRADE de cartoes, e nao uma faixa de largura cheia por tecnico: nome,
        // telefone, cidade, valor, acesso e status cabem num cartao de 320px, e
        // numa faixa de 1.200 sobrava meia tela de branco entre o texto e os
        // botoes. Mesmo desenho de Clientes, Indicacoes e do Funil.
        grade
        larguraDoCartao={320}
        columns={columns}
        formFields={formFields}
        statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
        emptyIcon="🔧"
        rowActions={[{
          chave: 'ver',
          // A PALAVRA, e nao o icone: o botao padrao de 09/10/2026 cabe texto, e a
          // escolha entre emoji e desenho so existia porque o quadradinho de
          // 32x32 nao cabia palavra nenhuma.
          rotulo: 'Ficha',
          // A ESQUERDA do lapis: olhar vem antes de mexer, e excluir fica na
          // ponta. Mesma ordem de Pontos de Instalacao e Indicadores.
          antesDoEditar: true,
          titulo: 'Ver a ficha do instalador',
          cor: 'var(--color-blue)',
          // `soLeitura`: abre um quadro e nao muda nada — recarregar a lista
          // aqui seria uma consulta a mais sem nada ter mudado.
          soLeitura: true,
          aoClicar: (item) => { setVendo(item) },
        }]}
      />
      {vendo && (
        <FichaDoInstalador
          instalador={vendo}
          aoFechar={() => setVendo(null)}
          /* Editar a partir da ficha: fecha a ficha e clica no lapis do mesmo
             cartao (`data-editar`). O formulario vive dentro da CrudPage, e
             duplica-lo aqui criaria uma segunda tela de edicao para o mesmo
             cadastro — que e como dois formularios passam a divergir. */
          aoEditar={() => {
            const cartao = document.querySelector(`[data-editar="${vendo.id}"]`)
            setVendo(null)
            cartao?.click()
          }}
        />
      )}
    </>
  )
}
