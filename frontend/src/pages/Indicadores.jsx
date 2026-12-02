/**
 * INDICADORES — quem traz cliente para a empresa sem ser cliente dela.
 *
 * O mecânico, o despachante, o corretor de seguro. Até 26/09/2026 indicador só
 * existia como CLIENTE (tela Indicações, no CRM), e esse parceiro — que costuma
 * ser quem mais traz placa — não tinha onde ser cadastrado. Pedido do dono,
 * dentro de Equipe, no mesmo formato de Instaladores e Vendedores.
 *
 * O nome do menu é "Indicadores (parceiros)" porque "Indicadores" sozinho já
 * existe DUAS vezes: os números da empresa, em Gestão, e o fechamento, em
 * Fechamentos. Três itens iguais no menu e ninguém sabe em qual clicar.
 *
 * ─── O que mudou em 07/10/2026 ────────────────────────────────────────
 *
 * Três pedidos do dono, em cima de dois prints desta tela:
 *
 *   1. ícone de telefone no cartão (ele estava escrito "Telefone: 44999770003",
 *      com a palavra ocupando metade da linha e o número cru);
 *   2. o formulário de editar mais bonito e mais claro;
 *   3. um botão para VER o indicador, ao lado do de editar.
 *
 * O terceiro é o que mudou o desenho da tela, e não só a aparência: o cartão
 * mostra quatro dados, e o cadastro tem nove. Chave PIX, e-mail, documento e
 * observação só existiam DENTRO do formulário de edição — para conferir a chave
 * antes de pagar era preciso abrir o modal que escreve, com o Salvar à mão.
 * A ficha abre o mesmo cadastro em modo de leitura, com a chave a um clique de
 * ser copiada e o telefone a um clique de ser chamado no WhatsApp.
 */
import { useState } from 'react'
import CrudPage from '../components/CrudPage'
import IconeDoCliente from '../components/IconeDoCliente'
import {
  IconeTelefone, IconeEmail, IconeLocal, IconeDocumento, IconeChave,
  IconeDinheiro, IconeNota,
} from '../components/IconesDeCampo'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'
import { getStatusBadge, Toast } from '../utils/ui'
import { formatPhone, formatCpfCnpj, copyToClipboard } from '../utils/formatting'

const columns = [
  {
    key: 'nome', label: 'Nome',
    // O AVATAR DIZ SE O PARCEIRO É EMPRESA OU PESSOA.
    // Metade dos indicadores é um CNPJ (a oficina, a despachante, a corretora)
    // e metade é uma pessoa — e, lido de relance, "DESPACHANTE VALE DO IVAI
    // LTDA" e "JOSE CARLOS DE OLIVEIRA" eram duas linhas de texto iguais. O
    // mesmo desenho de Clientes e Indicações (prédio x pessoa, escolhido pelo
    // DOCUMENTO em `utils/pessoaOuEmpresa`), para o olho não ter de aprender
    // dois vocabulários.
    iconeDoTitulo: (item) => <IconeDoCliente cliente={item} tamanho={17} />,
  },
  // CHIPS, e nao "rotulo: valor" em texto. Os dois dados que se procuram num
  // parceiro sao ONDE ele atua e QUANTO foi combinado pagar — a mesma dupla
  // que Vendedores e Instaladores ja destacam. Em texto corrido eles tinham o
  // mesmo peso do telefone.
  //
  // DESENHO e nao emoji desde 07/10/2026: o 📍 sai VERMELHO dentro do chip
  // azul e o 💰 sai AMARELO dentro do verde — emoji nao aceita cor, entao
  // cada chip tinha duas cores brigando, a da informacao e a que a fonte do
  // sistema escolheu. Com `currentColor` o desenho e da cor do chip.
  { key: 'cidade', label: 'Cidade', chip: 'blue', chipIcone: <IconeLocal tamanho={12} /> },
  { key: 'recompensa_padrao', label: 'Recompensa', money: true, chip: 'green', chipIcone: <IconeDinheiro tamanho={12} /> },
  {
    key: 'telefone', label: 'Telefone',
    // `telefone` formata: o cartão mostrava os onze dígitos colados
    // (`44999770003`), que é como a importação gravou. Quem precisa do DDD
    // separava os números com o dedo na tela.
    telefone: true,
    // O desenho no lugar da palavra "Telefone:" (pedido do dono em
    // 07/10/2026). Num cartão de 320px, a palavra era o que faltava para o
    // número caber inteiro — e o fone diz a mesma coisa sem ocupar nada.
    icone: <IconeTelefone tamanho={14} />,
  },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'Dados', secaoIcone: <IconeDocumento tamanho={15} /> },
  {
    key: 'cpf_cnpj', label: 'CPF/CNPJ', placeholder: '000.000.000-00',
    // A MÁSCARA É O QUE FAZ O AVATAR FUNCIONAR, e não só enfeite: a figura do
    // cartão (prédio ou pessoa) é escolhida pela CONTAGEM DE DÍGITOS do
    // documento, e documento digitado sem máscara continua com a contagem
    // certa — mas quem lia `52000003192` na tela não conseguia conferir contra
    // o papel, que vem pontuado. Mascarado aqui e na abertura do formulário.
    mask: 'cpf_cnpj', secao: 'Dados',
  },
  { key: 'telefone', label: 'Telefone', mask: 'phone', maxDigits: 11, placeholder: '(00) 00000-0000', secao: 'Contato', secaoIcone: <IconeTelefone tamanho={15} /> },
  { key: 'email', label: 'E-mail', type: 'email', placeholder: 'email@exemplo.com', secao: 'Contato' },
  { key: 'cidade', label: 'Cidade', placeholder: 'Onde ele atua', secao: 'Contato' },
  // Minúsculas, e não o MAIÚSCULAS padrão da tela: chave PIX de e-mail
  // gravada como "FULANO@GMAIL.COM" é recusada pelo banco na hora de pagar.
  { key: 'chave_pix', label: 'Chave PIX', placeholder: 'Para pagar a recompensa', lowercase: true, secao: 'Recompensa', secaoIcone: <IconeChave tamanho={15} /> },
  {
    key: 'recompensa_padrao', label: 'Recompensa por indicação (R$)', type: 'number',
    secao: 'Recompensa',
    // `0,00` e não o rótulo repetido: sem `placeholder` declarado, a CrudPage
    // escreve o RÓTULO dentro do campo, e a linha ficava com
    // "Recompensa por indicação (R$)" duas vezes, uma encostada na outra.
    placeholder: '0,00',
    ajuda: 'Quanto foi combinado pagar por cliente indicado que fechou. Deixe vazio se não houver valor combinado.',
  },
  { key: 'observacao', label: 'Observação', type: 'textarea', secao: 'Observação', secaoIcone: <IconeNota tamanho={15} /> },
]

const ROTULO = {
  fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
  color: 'var(--color-text-secondary)',
  display: 'flex', alignItems: 'center', gap: 6,
}

/** Só os dígitos — é o que o `tel:` e o `wa.me` aceitam. */
const digitos = (v) => String(v ?? '').replace(/\D/g, '')

/**
 * Um dado da ficha: rótulo com ícone em cima, valor embaixo.
 *
 * Campo vazio mostra travessão em vez de sumir: numa ficha de leitura, o
 * buraco informa — "este parceiro não tem chave PIX cadastrada" é exatamente o
 * que o financeiro precisa saber ANTES de tentar pagar. Omitido, ele procuraria
 * a chave que não está lá achando que a tela é que não mostra.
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
 * A FICHA DO INDICADOR — o cadastro inteiro, sem o risco de escrever nele.
 *
 * Pedido do dono em 07/10/2026: "adicionar um botão pra visualizar os
 * indicadores do lado do botão editar".
 *
 * O desenho é o mesmo da ficha do Ponto de Instalação, de ontem: cabeçalho com
 * o nome, uma grade de dados e as ações embaixo. Duas fichas do painel com o
 * mesmo formato se leem sem reaprender nada.
 *
 * Não busca nada na API. `GET /indicadores/:id` existe, mas devolveria
 * exatamente as mesmas colunas que a listagem já trouxe — uma consulta a mais
 * para redesenhar o que está na tela. Quando o indicador passar a ter histórico
 * de indicações (hoje `referrals` aponta para `clients`, não para cá), é aqui
 * que ele entra, e aí a consulta se justifica.
 */
function FichaDoIndicador({ indicador, aoFechar, aoEditar, aviso }) {
  const i = indicador
  const fone = digitos(i.telefone)

  return (
    <div className="ios-modal-overlay" onClick={aoFechar}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 580 }}>
        <div className="ios-modal-header">
          <button className="ios-btn ios-btn-plain" onClick={aoFechar}>Fechar</button>
          <h2>Indicador</h2>
          <span style={{ width: 60 }} />
        </div>
        <div className="ios-modal-body">
          {/* O NOME NÃO CABE NO LUGAR DO TÍTULO DO MODAL.
              "ANA PAULA RIBEIRO - CORRETORA DE SEGUROS" tem 40 caracteres e o
              cabeçalho do modal tem os dois botões ao lado — ali ele sairia
              cortado. Aqui ele tem a largura toda, o avatar à esquerda e o
              estado à direita, que é a primeira coisa que se olha numa ficha:
              este parceiro ainda está ativo? */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
            <span style={{
              width: 44, height: 44, borderRadius: 12, flexShrink: 0,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: 'rgba(52,199,89,0.12)', color: 'var(--color-green)',
            }}>
              <IconeDoCliente cliente={i} tamanho={26} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 17, fontWeight: 700, overflowWrap: 'anywhere' }}>{i.nome}</div>
              <div style={{ marginTop: 4 }}>{getStatusBadge(i.status)}</div>
            </div>
          </div>

          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: 14,
          }}>
            <Dado icone={<IconeTelefone tamanho={13} />} rotulo="Telefone">
              {fone ? <a href={`tel:${fone}`}>{formatPhone(i.telefone)}</a> : '—'}
            </Dado>
            <Dado icone={<IconeEmail tamanho={13} />} rotulo="E-mail">
              {i.email ? <a href={`mailto:${i.email}`}>{i.email}</a> : '—'}
            </Dado>
            <Dado icone={<IconeDocumento tamanho={13} />} rotulo="CPF/CNPJ">
              {i.cpf_cnpj ? formatCpfCnpj(i.cpf_cnpj) : '—'}
            </Dado>
            <Dado icone={<IconeLocal tamanho={13} />} rotulo="Cidade">
              {i.cidade || '—'}
            </Dado>
            <Dado icone={<IconeChave tamanho={13} />} rotulo="Chave PIX">
              {i.chave_pix ? (
                // Clicar COPIA: a chave é digitada no aplicativo do banco, e
                // chave redigitada à mão é chave errada — o dinheiro vai para
                // outra pessoa e não volta.
                <span
                  onClick={() => copyToClipboard(i.chave_pix, aviso)}
                  title="Clique para copiar"
                  style={{ cursor: 'pointer', color: 'var(--color-blue)' }}
                >{i.chave_pix}</span>
              ) : '—'}
            </Dado>
            <Dado icone={<IconeDinheiro tamanho={13} />} rotulo="Recompensa">
              {/* Nulo é "sem valor combinado", e não zero — zero seria
                  "combinamos não pagar", que é outra coisa. A coluna do banco
                  distingue os dois, e a ficha também. */}
              {i.recompensa_padrao != null && i.recompensa_padrao !== ''
                ? `R$ ${Number(i.recompensa_padrao).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                : 'Sem valor combinado'}
            </Dado>
          </div>

          {i.observacao && (
            <div style={{ marginTop: 18 }}>
              <div style={ROTULO}>
                <span style={{ display: 'inline-flex', flexShrink: 0 }}><IconeNota tamanho={13} /></span>
                Observação
              </div>
              {/* `pre-wrap`: a observação é digitada numa área de texto, com
                  quebras de linha. Sem isto ela volta como um parágrafo só. */}
              <div style={{
                fontSize: 14, marginTop: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
                background: 'var(--color-surface-secondary)', borderRadius: 10, padding: '10px 12px',
              }}>{i.observacao}</div>
            </div>
          )}

          {/* As duas ações que a ficha habilita, e que o cartão não tem onde
              pôr: falar com o parceiro, e ir editar o que acabou de ler. */}
          <div style={{ display: 'flex', gap: 8, marginTop: 20, flexWrap: 'wrap' }}>
            {fone && (
              <a
                className="ios-btn ios-btn-secondary"
                /* `textDecoration: none` porque é uma âncora: `.ios-btn` foi
                   escrita para `<button>` e não desliga o sublinhado do link,
                   então o botão verde saía com a palavra sublinhada. */
                style={{ flex: 1, minWidth: 150, textDecoration: 'none' }}
                /* `55` na frente: o `wa.me` exige o país, e o telefone é
                   gravado só com DDD. Sem ele o WhatsApp abre dizendo que o
                   número é inválido. */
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

export default function Indicadores() {
  const [vendo, setVendo] = useState(null)
  /** Mensagem do "Copiado!" — o Toast da CrudPage não alcança este modal. */
  const [recado, setRecado] = useState('')

  return (
    <>
      <CrudPage
        title="Indicadores (parceiros)"
        pageIcon="📇"
        pageColor="green"
        endpoint="/indicadores"
        // GRADE de cartoes, e nao uma faixa de largura cheia por parceiro: nome,
        // telefone, cidade, recompensa e status cabem num cartao de 320px, e numa
        // faixa de 1.200 sobrava meia tela de branco entre o texto e os botoes.
        // Mesmo desenho de Clientes, Indicacoes e do Funil.
        grade
        larguraDoCartao={320}
        columns={columns}
        formFields={formFields}
        statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
        rowActions={[{
          chave: 'ver',
          // A PALAVRA, e nao o icone: o botao padrao de 09/10/2026 cabe texto, e a
          // escolha entre emoji e desenho so existia porque o quadradinho de
          // 32x32 nao cabia palavra nenhuma.
          rotulo: 'Ficha',
          // À ESQUERDA do lápis: olhar vem antes de mexer, e excluir fica na
          // ponta. Mesma ordem dos Pontos de Instalação.
          antesDoEditar: true,
          titulo: 'Ver a ficha do indicador',
          cor: 'var(--color-blue)',
          // `soLeitura`: abre um quadro e não muda nada — recarregar a lista
          // aqui seria uma consulta a mais sem nada ter mudado.
          soLeitura: true,
          aoClicar: (item) => { setVendo(item) },
        }]}
      />
      {vendo && (
        <FichaDoIndicador
          indicador={vendo}
          aviso={setRecado}
          aoFechar={() => setVendo(null)}
          /* Editar a partir da ficha: fecha a ficha e clica no lápis do mesmo
             cartão. O botão de editar vive dentro da CrudPage, que não expõe
             como abri-lo de fora — e duplicar o formulário aqui criaria uma
             segunda tela de edição para o mesmo cadastro, que é como dois
             formulários passam a divergir. */
          aoEditar={() => {
            const cartao = document.querySelector(`[data-editar="${vendo.id}"]`)
            setVendo(null)
            cartao?.click()
          }}
        />
      )}
      <Toast message={recado} />
    </>
  )
}
