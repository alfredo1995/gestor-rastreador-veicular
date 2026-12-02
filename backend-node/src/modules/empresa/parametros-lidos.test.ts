import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CAMPOS } from './empresa.catalogo.js'
import { DO_CLIENTE } from './empresa.parametros.js'

/**
 * TODO PARAMETRO DO CADASTRO PRECISA SER LIDO POR ALGUEM.
 *
 * ─── O defeito que esta guarda existe para impedir ────────────────────
 *
 * Em 24/08/2026 descobriu-se que `exigir_checklist`, `minimo_fotos` e
 * `exigir_assinatura_cliente` estavam no cadastro da empresa desde a v6.3.0:
 * apareciam na tela, o operador preenchia, a tela salvava — e `grep -rn`
 * achava TRES ocorrencias, as tres no proprio catalogo. Nenhuma linha de
 * codigo os lia.
 *
 * Quem ligasse "exigir assinatura do cliente" acreditaria que ninguem fecha
 * ordem de servico sem assinar. Fechava.
 *
 * O prejuizo nao e o campo inutil: e a CRENCA de que a regra esta valendo. Um
 * campo que nao faz nada e pior do que campo nenhum, porque campo nenhum
 * ninguem confia.
 *
 * ─── Por que ler o codigo-fonte, e nao testar comportamento ───────────
 *
 * Porque o defeito e a AUSENCIA de comportamento. Nao ha o que chamar para
 * descobrir que ninguem chama — so olhando quem menciona a chave.
 *
 * A guarda e grosseira de proposito: basta a chave aparecer em algum arquivo
 * fora do catalogo e dos testes. Nao prova que o valor e respeitado; prova que
 * alguem, em algum lugar, sabe que ele existe. E o suficiente para pegar o
 * caso real, que e o parametro que NUNCA foi ligado a nada.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(AQUI, '../..')
const RAIZ_REPO = path.resolve(SRC, '../..')

function arquivos(dir: string, exts: string[], acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) arquivos(p, exts, acc)
    else if (exts.some((x) => e.name.endsWith(x))) acc.push(p)
  }
  return acc
}

/**
 * Onde procurar. Inclui o frontend: um parametro que so a TELA usa (um rotulo,
 * um aviso) tambem esta sendo lido — o que nao vale e ninguem usar.
 */
const ONDE_PROCURAR = [
  ...arquivos(SRC, ['.ts']),
  ...arquivos(path.join(RAIZ_REPO, 'frontend/src'), ['.jsx', '.js']),
].filter((f) =>
  // O proprio catalogo nao conta: e ele que declara. Os testes tambem nao —
  // senao bastaria escrever um teste que menciona a chave para o alerta calar.
  !f.endsWith('empresa.catalogo.ts') && !f.includes('.test.')
)

const CONTEUDO = ONDE_PROCURAR.map((f) => fs.readFileSync(f, 'utf8')).join('\n')

/**
 * OS QUE JA ESTAVAM ORFAOS QUANDO ESTA GUARDA NASCEU.
 *
 * Sao 26, encontrados em 24/08/2026 — o mesmo defeito de `exigir_checklist`,
 * espalhado por seis grupos do cadastro. Cada um deles aparece na tela, o
 * operador preenche, a tela salva, e nada le.
 *
 * Ficam listados aqui, e nao apagados do catalogo, por duas razoes:
 *
 *  1. Cada um exige uma DECISAO: ligar a um comportamento (o `prefixo_numeracao`
 *     deveria mudar o `OS-000123`; `gerar_fatura_automatica` deveria mandar no
 *     worker de faturas) ou sair da tela. Decidir 26 de uma vez, sem o dono do
 *     negocio, seria decidir por ele.
 *  2. Enquanto estiverem aqui, sao 26 numeros que so podem DIMINUIR. E o mesmo
 *     mecanismo do teto de avisos do lint: o problema fica visivel, contado, e
 *     impedido de crescer.
 *
 * Tirar um daqui e o ato de resolve-lo. Acrescentar um so se justifica com o
 * motivo escrito ao lado.
 */
const ORFAOS_CONHECIDOS = new Set<string>([
  // VAZIA — os 26 foram resolvidos em 24/08/2026, um a um.
  //
  // Dezoito ganharam COMPORTAMENTO: o prefixo passou a numerar a ordem, o dia
  // de vencimento passou a mandar no worker de faturas, o desconto por
  // pontualidade entrou no calculo, o pagamento parcial passou a ser recusado
  // quando a empresa nao o aceita, a nota automatica passou a sair na baixa.
  //
  // Dez foram marcados `uso: 'documento'` — existem para preencher variavel de
  // contrato, recibo ou politica, e `variaveisDaEmpresa` agora expoe TODA
  // chave do catalogo, e nao mais uma lista escrita a mao.
  //
  // Um foi RETIRADO: `exigir_geolocalizacao` prometia uma exigencia que o
  // sistema nao consegue cumprir — nao ha coluna de coordenada em
  // `service_orders` nem captura em lugar nenhum.
  //
  // Acrescentar algo aqui exige o motivo escrito ao lado, e e divida assumida.
])

describe('nenhum parametro do cadastro e enfeite', () => {
  it('a varredura encontrou arquivos — senao a guarda passa sem olhar nada', () => {
    // Um caminho errado faria `CONTEUDO` ficar vazio e TODOS os testes abaixo
    // falharem — o que e barulhento, e portanto seguro. Mas se alguem
    // "consertasse" invertendo a asserção, ficaria cego. Este teste marca a
    // expectativa de que ha material para procurar.
    expect(ONDE_PROCURAR.length).toBeGreaterThan(100)
    expect(CONTEUDO).toContain('exigir_checklist')
  })

  it('nenhum parametro NOVO nasce orfao', () => {
    const novos = CAMPOS
      .filter((c) => !CONTEUDO.includes(c.chave))
      // `uso: 'documento'` e a terceira resposta valida, ao lado de "tem
      // comportamento" e "saiu do catalogo": o campo existe para preencher
      // variavel de contrato ou politica, e `variaveisDaEmpresa` expoe TODAS as
      // chaves de uma vez, sem mencionar nenhuma pelo nome. O teste abaixo
      // impede que a marca vire desculpa.
      .filter((c) => c.uso !== 'documento')
      .filter((c) => !ORFAOS_CONHECIDOS.has(c.chave))
      .map((c) => `${c.grupo}.${c.chave} ("${c.rotulo}")`)

    expect(
      novos,
      'Este parametro aparece na tela, o operador preenche, a tela salva — e nada ' +
      'o le. Ha tres saidas: ligue a um comportamento, marque `uso: "documento"` ' +
      'se o proposito dele e preencher variavel de documento, ou tire do catalogo. ' +
      'Campo que nao faz nada e pior do que campo nenhum, porque cria a crenca de ' +
      'que a regra esta valendo.'
    ).toEqual([])
  })

  /**
   * OS SETE QUE NAO TEM CHAVE NUA, E O APELIDO QUE OS SALVA.
   *
   * `variaveisDaEmpresa` NAO emite `{cep}`, `{telefone}`, `{email}`,
   * `{endereco}`, `{bairro}`, `{cidade}` nem `{estado}` — de proposito, e a
   * razao esta escrita em `empresa.parametros.ts`: esses sete nomes sao os que
   * o contrato usa para o CLIENTE, e a empresa vencia a colisao. O bloco
   * CONTRATANTE saia preenchido com o endereco, o telefone e o e-mail da
   * CONTRATADA, com o nome e o CPF certos ao lado — um documento que parecia
   * perfeito.
   *
   * Este teste exigia `{<chave>}` para TODA chave do catalogo e nao descontava
   * a supressao, entao reprovava em `{cep}` desde que ela existe. Produto
   * certo, teste incompleto — e teste que falha por estar errado ensina a
   * ignorar a suite, que e o unico jeito de a proxima falha de verdade passar
   * despercebida.
   *
   * ─── Por que o APELIDO e cobrado, e nao so a excecao ──────────────
   *
   * Pular os sete devolveria o verde e deixaria um buraco: e o apelido
   * `{empresa_cep}` que torna a supressao segura. Sem ele, a empresa ficaria
   * inalcancavel num contrato, e NADA pegaria isso hoje. Cobrando os dois, a
   * guarda passa a afirmar o que realmente importa — todo campo do catalogo
   * chega ao documento por ALGUM nome.
   *
   * ─── Por que um mapa declarado, e nao `{empresa_<chave>}` ─────────
   *
   * Porque `estado` vira **`{empresa_uf}`**, e `{empresa_estado}` nao existe.
   * A regra por concatenacao reprovaria um campo que esta certo.
   */
  const APELIDO_DA_EMPRESA: Record<string, string> = {
    telefone: '{empresa_telefone}',
    email: '{empresa_email}',
    endereco: '{empresa_endereco}',
    bairro: '{empresa_bairro}',
    cidade: '{empresa_cidade}',
    estado: '{empresa_uf}',
    cep: '{empresa_cep}',
  }

  it('o mapa de apelidos cobre exatamente as chaves suprimidas', () => {
    // Chave nova que colidir com o cliente entra em DO_CLIENTE e some do
    // contrato. Sem esta afirmacao, ela sumiria tambem deste teste — em
    // silencio, que e como a colisao original passou.
    expect([...DO_CLIENTE].sort()).toEqual(Object.keys(APELIDO_DA_EMPRESA).sort())
  })

  it('quem se diz "documento" chega mesmo ao documento', async () => {
    // A marca `uso: 'documento'` so vale porque `variaveisDaEmpresa` expoe
    // TODA chave do catalogo. Se alguem voltar a escrever ali uma lista a mao,
    // os dez campos marcados voltam a nao ir a lugar nenhum — e a marca
    // passaria a ser exatamente a desculpa que ela nao pode ser.
    const { variaveisDaEmpresa } = await import('./empresa.parametros.js')
    const vars = await variaveisDaEmpresa(1)

    // Afirma sobre a COLHEITA antes do resultado: um objeto vazio daria o
    // mesmo verde de "nada colide".
    expect(Object.keys(vars).length).toBeGreaterThan(50)

    for (const c of CAMPOS) {
      const nome = DO_CLIENTE.has(c.chave) ? APELIDO_DA_EMPRESA[c.chave] : `{${c.chave}}`
      expect(
        Object.keys(vars),
        DO_CLIENTE.has(c.chave)
          ? `${nome} precisa existir: "${c.chave}" e suprimido por colidir com a ` +
            'variavel do CLIENTE, e o apelido e o unico caminho que sobra para a empresa'
          : `{${c.chave}} precisa existir como variavel`
      ).toContain(nome)
    }
  })

  it('a lista de orfaos conhecidos so pode diminuir', () => {
    // Mesmo mecanismo do teto de avisos do lint. Quem resolver um parametro
    // tira-o da lista; quem esquecer de tirar ve este teste falhar, o que e o
    // lembrete certo na hora certa.
    const aindaOrfaos = [...ORFAOS_CONHECIDOS].filter((chave) => !CONTEUDO.includes(chave))
    const jaResolvidos = [...ORFAOS_CONHECIDOS].filter((chave) => CONTEUDO.includes(chave))

    expect(
      jaResolvidos,
      'Estes parametros ja sao lidos por alguem: tire-os de ORFAOS_CONHECIDOS. ' +
      'Lista que nao encolhe deixa de ser divida e vira paisagem.'
    ).toEqual([])
    expect(aindaOrfaos.length).toBeLessThanOrEqual(ORFAOS_CONHECIDOS.size)
  })

  it('os tres que originaram esta guarda continuam ligados', () => {
    // Regressao explicita. Se alguem desfizer a ligacao feita em 24/08, e aqui
    // que aparece — e nao numa ordem de servico fechada sem assinatura.
    for (const chave of ['exigir_checklist', 'minimo_fotos', 'exigir_assinatura_cliente']) {
      const serviceOrders = fs.readFileSync(
        path.join(SRC, 'modules/service-orders/service-orders.service.ts'), 'utf8'
      )
      expect(serviceOrders, chave).toContain(chave)
    }
  })

  it('os prazos de retencao sao lidos pelo worker que apaga', () => {
    // Mesma armadilha, um dia depois: tres prazos novos entraram no cadastro
    // com a LGPD. Prometer descarte e nao descartar e pior do que nao prometer.
    const worker = fs.readFileSync(path.join(SRC, 'workers/retencao-de-dados.ts'), 'utf8')
    for (const chave of ['retencao_historico_rota_dias', 'retencao_mensagens_dias', 'retencao_leads_dias']) {
      expect(worker, chave).toContain(chave)
    }
  })
})
