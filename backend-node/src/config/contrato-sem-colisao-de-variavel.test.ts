/**
 * NENHUMA VARIAVEL DA EMPRESA PODE TER O NOME DE UMA VARIAVEL DO CLIENTE.
 *
 * ─── O defeito que originou esta guarda ───────────────────────────────
 *
 * `contracts.routes.ts` monta as variaveis do CLIENTE e do VEICULO e espalha
 * as da EMPRESA por ULTIMO, de proposito. `variaveisDaEmpresa` emitia
 * `{<chave>}` para toda chave do catalogo — e sete tinham exatamente o nome que
 * o contrato usa para o cliente:
 *
 *     {telefone}  {email}  {endereco}  {bairro}  {cidade}  {estado}  {cep}
 *
 * Resultado: o bloco **CONTRATANTE** saia com o endereco, o telefone e o
 * e-mail da **CONTRATADA**. E o nome e o CPF ficavam certos, porque
 * `{cliente_nome}` e `{cpf_cnpj}` nao colidem — entao o documento parecia
 * perfeito. Num contrato assinado.
 *
 * Achado em 08/09/2026 ao gerar o primeiro contrato da empresa de teste: o
 * cliente tinha telefone NULO e o contrato imprimiu o telefone da empresa.
 *
 * ─── Por que a guarda, e nao so a correcao ────────────────────────────
 *
 * Porque o laco que gera as chaves genericas existe justamente para que campo
 * novo do catalogo vire variavel **sem ninguem lembrar de atualizar duas
 * listas** — e essa virtude e o que reabre o buraco: no dia em que alguem
 * acrescentar `nome`, `whatsapp` ou `cpf_cnpj` ao cadastro da empresa, a
 * variavel do cliente e sequestrada de novo, em silencio e num documento com
 * valor juridico.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CAMPOS } from '../modules/empresa/empresa.catalogo.js'
import { DO_CLIENTE } from '../modules/empresa/empresa.parametros.js'
import { semComentarios } from '../test-support/sem-comentarios.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const CATALOGO_DO_DOCUMENTO = path.resolve(AQUI, '../modules/contracts/contracts.variaveis.ts')
/** A rota ainda importa para UMA coisa: a ORDEM do espalhamento, que vive la. */
const ROTA = path.resolve(AQUI, '../modules/contracts/contracts.routes.ts')

/**
 * Os nomes que o contrato usa para CLIENTE e VEICULO.
 *
 * Lidos do proprio `vars` da rota, e nao de uma copia: copia envelhece, e o dia
 * em que uma variavel nova de cliente entrar e exatamente o dia em que esta
 * guarda precisa saber dela.
 */
function variaveisDoClienteEVeiculo(): string[] {
  // Elas moravam como literais `'{chave}':` dentro do mapa `vars` da rota. Em
  // 10/09/2026 viraram catalogo em `contracts.variaveis.ts`, para que a TELA
  // pudesse lista-las sem manter copia — e esta guarda reprovou na hora,
  // dizendo que nao lia variavel de cliente nenhuma. Era a assercao de
  // colheita fazendo o servico dela: sem ela, o extrator teria passado a ler
  // ZERO chaves e o teste ficaria verde por cegueira, afirmando "nenhuma
  // colisao" sobre um conjunto vazio.
  const codigo = semComentarios(fs.readFileSync(CATALOGO_DO_DOCUMENTO, 'utf8'))
  const inicio = codigo.indexOf('export const VARIAVEIS_DO_DOCUMENTO')
  expect(inicio, 'nao achei VARIAVEIS_DO_DOCUMENTO em contracts.variaveis.ts').toBeGreaterThan(-1)

  const trecho = codigo.slice(inicio)
  return [...trecho.matchAll(/chave:\s*'([a-z_]+)'/g)].map((m) => m[1]!).sort()
}

const PARAMETROS = path.resolve(AQUI, '../modules/empresa/empresa.parametros.ts')

/**
 * As chaves NUAS que `variaveisDaEmpresa` emite a partir do catalogo.
 *
 * ATENCAO — esta funcao aplica `DO_CLIENTE` como o CODIGO deveria aplicar, e
 * por isso ela SOZINHA nao prova nada: se alguem remover o filtro da producao,
 * ela continua devolvendo a lista filtrada e o teste passa verde sobre o
 * defeito. Foi exatamente o que aconteceu na primeira versao deste arquivo,
 * exercitada contra o defeito replantado — 5 de 5 passaram.
 *
 * Quem prova que o filtro EXISTE e `o laco generico aplica o filtro`, abaixo,
 * que le a fonte. Os dois juntos cobrem as duas formas de reabrir o buraco:
 * remover o filtro, e acrescentar um campo novo que colida.
 */
function chavesNuasDaEmpresa(): string[] {
  return CAMPOS.map((c) => c.chave).filter((c) => !DO_CLIENTE.has(c)).sort()
}

describe('as variaveis do contrato nao se atropelam', () => {
  it('a leitura enxerga os dois lados', () => {
    // A COLHEITA ANTES DO RESULTADO: dois extratores vazios dariam o mesmo
    // verde de "nao ha colisao".
    const doCliente = variaveisDoClienteEVeiculo()
    expect(doCliente.length, 'nao li variavel de cliente nenhuma').toBeGreaterThan(10)
    expect(doCliente).toContain('cliente_nome')
    expect(doCliente).toContain('telefone')
    expect(doCliente).toContain('placa')

    expect(CAMPOS.length, 'o catalogo da empresa veio vazio').toBeGreaterThan(30)
    expect(chavesNuasDaEmpresa().length).toBeGreaterThan(10)
  })

  it('nenhuma chave nua da empresa tem o nome de uma variavel do cliente', () => {
    const doCliente = new Set(variaveisDoClienteEVeiculo())
    const colidem = chavesNuasDaEmpresa().filter((c) => doCliente.has(c))

    expect(
      colidem,
      'Estas chaves do cadastro da EMPRESA sao emitidas com o mesmo nome de uma ' +
        'variavel do CLIENTE, e vencem (o espalhamento vem por ultimo). O bloco ' +
        'CONTRATANTE do contrato sairia com o dado da CONTRATADA, parecendo ' +
        'perfeito. Acrescente a chave em `DO_CLIENTE` (empresa.parametros.ts) — a ' +
        'empresa continua alcancavel pelo apelido `{empresa_<algo>}`.',
    ).toEqual([])
  })

  it('os sete nomes disputados tem apelido proprio para a empresa', () => {
    // Tirar a chave nua so e legitimo porque a empresa continua endereçavel.
    // Sem o apelido, o modelo de contrato perderia o dado da contratada.
    const fonte = fs.readFileSync(
      path.resolve(AQUI, '../modules/empresa/empresa.parametros.ts'), 'utf8',
    )
    const apelidos: Record<string, string> = {
      telefone: '{empresa_telefone}',
      email: '{empresa_email}',
      endereco: '{empresa_logradouro}',
      bairro: '{empresa_bairro}',
      cidade: '{empresa_cidade}',
      estado: '{empresa_uf}',
      cep: '{empresa_cep}',
    }
    for (const chave of DO_CLIENTE) {
      const apelido = apelidos[chave]
      expect(apelido, `\`${chave}\` entrou em DO_CLIENTE sem apelido de empresa declarado aqui`).toBeTruthy()
      expect(fonte, `${apelido} nao existe — a empresa ficou sem como ser escrita`).toContain(apelido!)
    }
  })

  it('o laco generico aplica o filtro — lido na FONTE, e nao deduzido', () => {
    /**
     * ESTE E O TESTE QUE PROVA A CORRECAO.
     *
     * Os outros comparam conjuntos que o proprio teste calcula: removida a
     * linha do filtro em producao, eles seguem verdes, porque continuam
     * filtrando por conta propria. So a fonte diz o que o codigo faz.
     */
    const codigo = semComentarios(fs.readFileSync(PARAMETROS, 'utf8'))
    const inicio = codigo.indexOf('for (const campo of CAMPOS)')
    expect(inicio, 'nao achei o laco que gera as chaves genericas').toBeGreaterThan(-1)

    const corpo = codigo.slice(inicio, inicio + 260)
    expect(
      corpo,
      'O laco que emite `{<chave>}` para toda chave do catalogo voltou a NAO pular ' +
        'as que pertencem ao cliente. Como as variaveis da empresa sao espalhadas por ' +
        'ultimo, {telefone}, {email}, {endereco}, {bairro}, {cidade}, {estado} e {cep} ' +
        'voltam a vencer — e o bloco CONTRATANTE do contrato sai com o dado da ' +
        'CONTRATADA, parecendo perfeito.',
    ).toContain('DO_CLIENTE.has(campo.chave)')
  })

  it('a empresa continua vencendo onde o nome NAO e disputado', () => {
    // A ordem original existe por um motivo real, e nao foi desfeita: o
    // espalhamento continua por ultimo. O que mudou foi o conjunto de chaves.
    const codigo = semComentarios(fs.readFileSync(ROTA, 'utf8'))
    expect(codigo, 'o espalhamento das variaveis da empresa saiu do fim do mapa').toContain('...varsEmpresa')
    expect(chavesNuasDaEmpresa()).toContain('cnpj')
  })
})

describe('a guarda enxerga a colisao', () => {
  it('detecta a chave disputada quando ela volta a ser emitida', () => {
    // Sem isto, "0 colisoes" seria indistinguivel de "nao sei comparar".
    const doCliente = new Set(variaveisDoClienteEVeiculo())
    const comoEra = CAMPOS.map((c) => c.chave).sort() // sem o filtro de DO_CLIENTE
    const colidiriam = comoEra.filter((c) => doCliente.has(c))

    expect(colidiriam.length, 'o extrator nao acha as colisoes que existiam').toBeGreaterThanOrEqual(7)
    for (const esperada of ['telefone', 'email', 'endereco', 'bairro', 'cidade', 'estado', 'cep']) {
      expect(colidiriam, `${esperada} deveria colidir sem o filtro`).toContain(esperada)
    }
  })
})
