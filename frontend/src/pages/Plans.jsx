import { useState, useEffect, useRef } from 'react'
import CrudPage from '../components/CrudPage'
import Chip from '../components/ChipDeCartao'
import FichaDoPlanoDaEmpresa from '../components/FichaDoPlanoDaEmpresa'
import {
  IconeDinheiro, IconeEtiqueta, IconeRelogio, IconePlaca,
} from '../components/IconesDeCampo'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'
import { getStatusBadge, Toast } from '../utils/ui'
import { copyToClipboard } from '../utils/formatting'
import {
  fmtBRL, partesDoPreco, periodoDoPlano, equivalenteMensal, totalDoContrato, propostaDoPlano,
} from '../utils/precoDoPlano'
import api from '../services/api'
import { useAuth } from '../contexts/AuthContext'

/**
 * A TABELA DE PREÇOS — o cartão de um plano, desenhado como etiqueta de preço.
 *
 * ─── O que estava errado, e não era cosmético ─────────────────────────
 *
 * Esta tela mostrava quatro pílulas de 12px por plano: R$ 54,90, mensal,
 * 12 meses, e (às vezes) promocional. As quatro do mesmo tamanho, do mesmo
 * peso e da mesma altura — e três delas são contexto, enquanto UMA é a única
 * coisa que alguém abre esta tela para ver.
 *
 * O resultado é que comparar oito planos virava leitura linha a linha, com os
 * números guardados de cabeça. Numa tela chamada tabela de PREÇOS. Era o mesmo
 * defeito de fundo que o dono já tinha apontado em outras telas: cartão que
 * dá a todo campo o mesmo peso ainda é uma planilha, só que com bordas
 * arredondadas ([[cartao-em-faixa-ainda-e-planilha]]).
 *
 * ─── O que o cartão passa a fazer ─────────────────────────────────────
 *
 *   · o PREÇO é o elemento maior do cartão, em corpo de etiqueta
 *   · logo abaixo, a frase que o vendedor fala: "por mês, 12 meses de
 *     fidelidade" — texto corrido, não três pílulas
 *   · a descrição (o que o plano INCLUI) aparece para todo mundo; antes só
 *     existia dentro do formulário de edição, que o vendedor não abre
 *   · as pílulas sobraram para a EXCEÇÃO (promocional, carência, inativo) e
 *     para o uso (quantas placas), que é o que decide se dá para mexer no
 *     preço — a informação que a tela nunca teve
 *
 * ─── Por que continua sendo `CrudPage` ────────────────────────────────
 *
 * Porque só o CORPO do cartão é próprio (`corpoDoCartao`). Filtro por status,
 * busca, ordenação, paginação, formulário em seções, exclusão com motivo e
 * janela virtual já estão lá e já estão testados; reescrever a página inteira
 * à mão para trocar o desenho de um cartão trocaria um problema de leitura
 * por seis de comportamento.
 */

/**
 * As colunas continuam declaradas porque o CrudPage as usa para o que NÃO é o
 * cartão: a exportação em planilha e a busca. O desenho da tela não sai mais
 * daqui — sai de `corpoDoCartao`.
 *
 * `status` precisa estar na lista: é dela que vem a borda colorida à esquerda
 * do cartão e a coluna de status na planilha exportada.
 */
const colunas = [
  { key: 'nome', label: 'Plano' },
  { key: 'valor', label: 'Valor', money: true },
  { key: 'periodicidade', label: 'Periodicidade' },
  { key: 'tempo_contrato', label: 'Fidelidade (meses)' },
  { key: 'carencia_dias', label: 'Carência (dias)' },
  { key: 'promocional_label', label: 'Promocional' },
  { key: 'placas', label: 'Placas' },
  { key: 'placas_faturando', label: 'Placas faturando' },
  { key: 'descricao', label: 'O que inclui' },
  { key: 'status', label: 'Status' },
]

/**
 * A ordem em que a tabela de preços se lê.
 *
 * Menor preço primeiro, de propósito: é a ordem de uma tabela de preços de
 * verdade, e é a que responde "qual é o mais barato" sem ler nada. Nome fica
 * por último porque, com oito nomes que começam todos por "Frota" ou
 * "Rastreamento", o alfabeto não separa nada — era a ordem anterior.
 */
const ORDENACOES = [
  { chave: 'menor_valor', rotulo: 'Menor preço' },
  { chave: 'maior_valor', rotulo: 'Maior preço' },
  { chave: 'nome', rotulo: 'Nome' },
]

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

/**
 * O CORPO DO CARTÃO — a etiqueta de preço.
 *
 * A hierarquia é deliberada e tem três degraus: o preço (o que se procura), a
 * frase de condições (o que se fala ao cliente) e as pílulas (o que é
 * exceção). Quem bate o olho lê só o primeiro degrau, e isso basta para
 * comparar oito planos.
 */
function CorpoDoPlano({ plano, mostrarFaturando }) {
  const periodo = periodoDoPlano(plano.periodicidade)
  const preco = partesDoPreco(plano.valor)
  const porMes = equivalenteMensal(plano)
  const total = totalDoContrato(plano)
  const meses = Number(plano.tempo_contrato || 0)
  const carencia = Number(plano.carencia_dias || 0)
  const placas = Number(plano.placas || 0)
  const faturando = Number(plano.placas_faturando || 0)
  const promocional = Number(plano.promocional || 0) > 0
  const inativo = plano.status !== 'ativo'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      {/* ── NOME ─────────────────────────────────────────────────────────
          `overflowWrap: anywhere` porque "Rastreamento Premium com
          telemetria" não cabe numa linha de 300px e não tem onde quebrar
          sozinho num cartão estreito. */}
      <div style={{
        fontWeight: 700, fontSize: 15.5, lineHeight: 1.3,
        minWidth: 0, overflowWrap: 'anywhere',
      }}>{plano.nome}</div>

      {/* ── PREÇO ────────────────────────────────────────────────────────
          Os reais em 32px e os centavos em 15px, como numa etiqueta: os
          quatro dígitos no mesmo corpo obrigam a LER o número; separados,
          basta olhar. `tabular-nums` alinha a vírgula entre cartões vizinhos
          — sem isso, R$ 119,90 e R$ 49,90 ficam com as casas desencontradas e
          a coluna de preços não se compara de relance.

          Plano inativo sai em cinza, e não em verde: ele continua na lista
          (para consulta e para reativar), mas não é preço que se venda hoje,
          e verde é a cor de dinheiro vivo no painel inteiro. */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 2, flexWrap: 'wrap', minWidth: 0 }}>
        <span style={{
          fontSize: 14, fontWeight: 700, alignSelf: 'flex-start', paddingTop: 4,
          color: inativo ? 'var(--color-text-tertiary)' : 'var(--color-green)',
        }}>R$</span>
        <span style={{
          fontSize: 32, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.02em',
          fontVariantNumeric: 'tabular-nums',
          color: inativo ? 'var(--color-text-tertiary)' : 'var(--color-green)',
        }}>{preco.sinal}{preco.reais}</span>
        <span style={{
          fontSize: 15, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
          color: inativo ? 'var(--color-text-tertiary)' : 'var(--color-green)',
        }}>,{preco.centavos}</span>
        <span style={{
          fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)', marginLeft: 2,
        }}>{periodo.sufixo}</span>
      </div>

      {/* ── CONDIÇÕES, como se fala ──────────────────────────────────────
          Texto corrido e não pílulas: isto é o que o vendedor LÊ ao cliente,
          e "mensal" + "12 meses" em duas pílulas separadas não formam frase
          nenhuma. Cada linha só aparece quando diz alguma coisa. */}
      <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', lineHeight: 1.5, minWidth: 0 }}>
        {/* Só para quem não é mensal: dois planos de períodos diferentes não
            se comparam sem esta conta, e ela era feita de cabeça. */}
        {porMes != null && (
          <div>equivale a <strong style={{ color: 'var(--color-text-primary)' }}>{fmtBRL(porMes)}</strong> por mês</div>
        )}
        <div>
          {meses > 0
            ? <>fidelidade de <strong style={{ color: 'var(--color-text-primary)' }}>{plural(meses, 'mês', 'meses')}</strong>{total != null && <> · total de {fmtBRL(total)}</>}</>
            : 'sem fidelidade'}
        </div>
      </div>

      {/* ── O QUE INCLUI ─────────────────────────────────────────────────
          Existe no cadastro desde sempre e só aparecia DENTRO do formulário
          de edição — a tela que o vendedor não abre, e que o admin abre para
          escrever, não para ler. Teto de três linhas: a descrição inteira
          está na ficha, e um cartão que cresce com o texto desalinha a faixa.

          Vazio não some: é o texto que o vendedor leria ao cliente, e a
          ausência dele é um buraco de cadastro que vale ver. */}
      {plano.descricao ? (
        <div style={{
          fontSize: 13, lineHeight: 1.45, color: 'var(--color-text-primary)',
          display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
          overflow: 'hidden', overflowWrap: 'anywhere',
        }} title={plano.descricao}>{plano.descricao}</div>
      ) : (
        <div style={{ fontSize: 12.5, color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>
          sem descrição do que inclui
        </div>
      )}

      {/* ── PÍLULAS: a exceção e o uso ───────────────────────────────────
          Promocional, carência e inativo são EXCEÇÕES — aparecem só quando
          valem. "Promocional: Não" em oito cartões fazia o laranja deixar de
          significar exceção, que é o oposto do que a cor serve.

          As placas aparecem sempre, inclusive em zero: "nenhuma placa" é
          justamente a resposta que libera mexer no preço sem avisar ninguém,
          e a pílula ausente não diz isso — diz que a tela não sabe. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {inativo && getStatusBadge(plano.status)}
        {promocional && (
          <Chip cor="laranja" icone={<IconeEtiqueta tamanho={13} />}>promocional</Chip>
        )}
        {carencia > 0 && (
          <Chip cor="azul" icone={<IconeRelogio tamanho={13} />}
            title="Dias entre a ativação da placa e a primeira cobrança.">
            {plural(carencia, 'dia', 'dias')} de carência
          </Chip>
        )}
        <Chip
          cor={placas > 0 ? 'roxo' : 'cinza'}
          icone={<IconePlaca tamanho={13} />}
          title={placas > 0
            ? 'Placas neste plano. Mexer no preço aqui muda a próxima fatura de todas elas.'
            : 'Nenhuma placa usa este plano: mexer no preço não altera a fatura de ninguém.'}
        >{placas === 0 ? 'nenhuma placa' : plural(placas, 'placa', 'placas')}</Chip>
        {/* Placa vinculada não é placa cobrada: faturar exige o aparelho
            montado E a data de ativação. Com um número só, a tela prometeria
            doze mensalidades onde pode haver três. A pílula só aparece quando
            há diferença entre os dois números — repetir "4 placas · 4
            faturando" é gastar espaço para não dizer nada. */}
        {/* `mostrarFaturando`: quantas placas FATURAM é a conta de quem pode
            mexer no preço. Para o vendedor é ruído — ele lê esta tela para
            dizer um valor ao cliente, e "4 de 16 faturando" não entra em
            nenhuma frase dessa conversa. */}
        {mostrarFaturando && placas > 0 && faturando !== placas && (
          <Chip cor={faturando > 0 ? 'verde' : 'cinza'} icone={<IconeDinheiro tamanho={13} />}
            title="Placas comercialmente ativas: montadas e com data de ativação. São as que viram mensalidade.">
            {faturando} faturando
          </Chip>
        )}
      </div>
    </div>
  )
}

export default function Plans() {
  const { user } = useAuth()
  // Vendedor e supervisor LEEM a tabela para vender; só o admin muda preço (a
  // API recusa a escrita aos outros). Sem `readOnly` a tela oferecia "Novo" e
  // "Editar" que terminavam em "Perfil sem permissão".
  const soLeitura = user?.perfil !== 'admin'
  const [contractOptions, setContractOptions] = useState([])
  /** O plano cuja ficha está aberta (null = fechada). */
  const [vendo, setVendo] = useState(null)
  const [recado, setRecado] = useState('')
  /** A porta para o formulário de edição, que vive dentro do CrudPage. */
  const abrirEdicao = useRef(null)

  useEffect(() => {
    // `/contracts` é só do admin: para os demais, o seletor do formulário
    // (que eles nem abrem) daria um 403 a cada visita.
    if (soLeitura) return
    api.get('/contracts').then(r => {
      const templates = r.data.data || []
      setContractOptions(templates.map(t => ({ value: String(t.id), label: t.nome })))
    }).catch(() => {})
  }, [soLeitura])

  // Campos agrupados em seções (padrão de todo formulário): Dados do plano,
  // Cobrança e Contrato. A ordem mantém cada seção consecutiva — carência e
  // promocional sobem para perto de valor/periodicidade (Cobrança).
  const formFields = [
    { key: 'nome', label: 'Nome', required: true, secao: 'Dados do plano', secaoIcone: '📋' },
    { key: 'descricao', label: 'Descrição', type: 'textarea', secao: 'Dados do plano',
      // O rótulo diz para que serve o campo: é o texto que o vendedor lê ao
      // cliente, e metade dos planos está sem ele.
      placeholder: 'O que este plano inclui — é o que o vendedor lê para o cliente.' },
    { key: 'valor', label: 'Valor', type: 'number', required: true, secao: 'Cobrança', secaoIcone: '💳' },
    { key: 'periodicidade', label: 'Periodicidade', type: 'select', secao: 'Cobrança', options: [
      { value: 'mensal', label: 'Mensal' },
      { value: 'bimestral', label: 'Bimestral' },
      { value: 'trimestral', label: 'Trimestral' },
      { value: 'semestral', label: 'Semestral' },
      { value: 'anual', label: 'Anual' },
    ]},
    { key: 'carencia_dias', label: 'Carência para Cobrança (dias)', type: 'number', placeholder: 'Ex: 30', secao: 'Cobrança' },
    { key: 'promocional', label: 'Promocional', type: 'select', secao: 'Cobrança', options: [
      { value: '0', label: 'Não' },
      { value: '1', label: 'Sim' },
    ]},
    { key: 'tempo_contrato', label: 'Tempo de Contrato (meses)', type: 'number', placeholder: 'Ex: 12', secao: 'Contrato', secaoIcone: '📄' },
    { key: 'modelo_contrato_id', label: 'Modelo de Contrato', type: 'select', options: contractOptions, secao: 'Contrato' },
  ]

  return (
    <>
      <CrudPage
        title={soLeitura ? 'Tabela de Preços' : 'Planos'}
        subtitle={soLeitura
          ? 'Planos vigentes e o valor de cada um. Preço quem define é o administrador.'
          : 'O que a empresa cobra do cliente final por placa rastreada.'}
        /* Emoji, e não a sigla "PL": sigla precisa ser decifrada, e quem abre
           a tela pela primeira vez não decifra — é a regra do painel desde
           01/10/2026, e o cabeçalho desta tela tinha escapado dela porque a
           vistoria só enxergava o `icon=` do PageHeader, nunca o `pageIcon=`
           que o CrudPage repassa ([[guarda-so-ve-onde-voce-aponta]]). */
        pageIcon="🏷️" pageColor="teal" endpoint="/plans"
        columns={colunas} formFields={formFields}
        statusFilters={STATUS_FILTERS_ATIVO_INATIVO} readOnly={soLeitura}
        ordenacoes={ORDENACOES}
        emptyIcon="🏷️"
        /* Cartões LADO A LADO: um plano é um preço e duas linhas de condição,
           e numa faixa de 1.200px sobravam dois terços de branco à direita. A
           grade mostra três ou quatro por faixa, que é como se COMPARA preço —
           a pergunta desta tela é "qual vale mais", nunca "quanto custa um".

           320px nos dois perfis desde 09/10/2026: a descrição passou a
           aparecer para todo mundo (antes era uma coluna só do vendedor, que
           esticava o cartão para 380px), e com teto de três linhas ela não
           precisa mais de largura extra. */
        grade larguraDoCartao={320}
        corpoDoCartao={(plano) => <CorpoDoPlano plano={plano} mostrarFaturando={!soLeitura} />}
        /* O lápis sai do cartão: editar mora dentro da ficha, que é onde se vê
           o que está sendo mudado — e, num plano com 40 placas, quantas
           faturas a edição alcança. Mesmo caminho dos planos da plataforma
           (09/10/2026): cartão que oferece "escrever" antes de "ler" convida a
           salvar por cima de um campo que a pessoa nem sabia que existia. */
        editarSoNaFicha
        portaDeEdicao={abrirEdicao}
        rowActions={[
          {
            chave: 'ver',
            /* A PALAVRA, desde 09/10/2026 (botão padrão). O desenho da pilha
               estava aqui porque, num quadrado de 32x32, só cabia glifo — e um
               olho genérico não diria para onde leva, sendo este botão a única
               porta do plano com o lápis fora do cartão. "Ficha" diz. */
            rotulo: 'Ficha',
            antesDoEditar: true,
            titulo: soLeitura ? 'Ver a ficha deste plano' : 'Ver a ficha deste plano (e editar)',
            cor: 'var(--color-blue)',
            soLeitura: true,
            aoClicar: (item) => { setVendo(item) },
          },
          {
            chave: 'copiar',
            /* A PROPOSTA pronta para colar no WhatsApp. O vendedor já passa
               preço por mensagem — é para isso que ele lê esta tela desde
               22/09/2026 —, e o que ele fazia era digitar de novo. Texto
               digitado de novo é onde o preço vigente vira o preço de ontem.
               À esquerda do lápis porque não escreve nada no cadastro. */
            rotulo: 'Proposta',
            antesDoEditar: true,
            titulo: 'Copiar a proposta deste plano (nome, preço, fidelidade e o que inclui)',
            cor: 'var(--color-green)',
            soLeitura: true,
            aoClicar: (item) => { copyToClipboard(propostaDoPlano(item), setRecado) },
          },
        ]}
      />

      {vendo && (
        <FichaDoPlanoDaEmpresa
          key={vendo.id}
          plano={vendo}
          aviso={setRecado}
          aoFechar={() => setVendo(null)}
          /* Só quem pode escrever recebe o Editar: sem isto, o vendedor veria
             um botão que termina em "Perfil sem permissão". */
          aoEditar={soLeitura ? undefined : () => {
            const item = vendo
            setVendo(null)
            abrirEdicao.current?.(item)
          }}
        />
      )}

      <Toast message={recado} />
    </>
  )
}
