import CrudPage from '../components/CrudPage'

const columns = [
  { key: 'nome', label: 'Nome' },
  { key: 'cnpj', label: 'CNPJ' },
  { key: 'contato', label: 'Contato' },
  { key: 'telefone', label: 'Telefone' },
  { key: 'email', label: 'E-mail' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'Dados', secaoIcone: '🏢' },
  { key: 'cnpj', label: 'CNPJ', mask: 'cnpj', placeholder: '00.000.000/0001-00', secao: 'Dados' },
  { key: 'contato', label: 'Contato', secao: 'Contato', secaoIcone: '📞' },
  { key: 'telefone', label: 'Telefone', mask: 'phone', maxDigits: 11, placeholder: '(00) 00000-0000', secao: 'Contato' },
  { key: 'email', label: 'E-mail', lowercase: true, secao: 'Contato' },
  { key: 'site', label: 'Site', lowercase: true, secao: 'Contato' },
  { key: 'observacao', label: 'Observação', type: 'textarea', secao: 'Observação', secaoIcone: '📝' },
]

export default function Fornecedores() {
  return (
    <CrudPage
      title="Fornecedores"
      endpoint="/fornecedores"
      // GRADE de cartoes, e nao uma faixa de largura cheia por fornecedor:
      // CNPJ, contato, telefone e e-mail ocupavam o terco da esquerda de uma
      // faixa de 1.200px e o resto ficava branco ate os botoes.
      //
      // 330px e a largura dos cartoes do RESTO do painel (Clientes,
      // Cobrancas), e nao um numero escolhido aqui. Nao subir dela sem
      // medir: num celular de 360 CSS px sobram 336 dentro do
      // `.app-content`, entao de 340 para cima o cartao ja e mais largo que
      // o util — e so nao rola a pagina de lado porque a grade do CrudPage
      // trava o minimo da trilha com `min(..., 100%)`.
      // O E-MAIL e o campo que mais gostaria de um cartao maior; quando nao
      // cabe, quebra para a linha de baixo — custa altura, nao leitura.
      grade
      larguraDoCartao={330}
      columns={columns}
      formFields={formFields}
      emptyIcon="🏢"
    />
  )
}
