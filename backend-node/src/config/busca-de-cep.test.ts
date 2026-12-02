/**
 * A BUSCA DE CEP VIVE NUM LUGAR SO.
 *
 * Ela nasceu dentro de `Clients.jsx` na v5.3 e ficou la, sozinha, ate
 * 03/09/2026 — quando o cadastro de EMPRESA passou a precisar do mesmo
 * comportamento. Copiar teria criado a segunda versao de uma regra com tres
 * detalhes que so aparecem quando se erra:
 *
 *   1. o ViaCEP responde **HTTP 200 com `{ erro: true }`** para CEP que nao
 *      existe — conferir so o status apaga o endereco digitado com campos vazios;
 *   2. a busca dispara no OITAVO digito, e nao a cada tecla;
 *   3. o painel grava endereco em MAIUSCULAS SEM ACENTO, e a API devolve com
 *      acento e em caixa mista.
 *
 * Uma copia que esqueca o item 1 nao da erro: ela apaga o endereco em silencio.
 *
 * Esta guarda existe porque este projeto ja pagou por duplicacao equivalente
 * duas vezes no mesmo dia — `dataBr` em quatro telas (e errado em sete), e o
 * campo do cadastro de empresa em tres copias.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentarios } from '../test-support/sem-comentarios.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const PAINEL = path.resolve(AQUI, '../../../frontend/src')
const CASA_DA_BUSCA = 'frontend/src/utils/cep.js'

function arquivosDe(dir: string, ext: string[], acc: string[] = []): string[] {
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entrada.name)
    if (entrada.isDirectory()) arquivosDe(p, ext, acc)
    else if (ext.some((e) => entrada.name.endsWith(e))) acc.push(p)
  }
  return acc
}

const relativo = (p: string) =>
  path.relative(path.resolve(AQUI, '../../..'), p).split(path.sep).join('/')

/** Quem menciona o ViaCEP, fora de comentario. */
function quemChamaOViaCep(): string[] {
  const achados: string[] = []
  for (const caminho of arquivosDe(PAINEL, ['.js', '.jsx'])) {
    const codigo = semComentarios(fs.readFileSync(caminho, 'utf8'))
    if (codigo.includes('viacep')) achados.push(relativo(caminho))
  }
  return achados.sort()
}

describe('busca de CEP', () => {
  it('a varredura enxerga o painel', () => {
    // Varredura que nao acha arquivo nenhum tem o mesmo verde de varredura
    // satisfeita — e neste projeto guarda cega ja passou quatro vezes.
    expect(arquivosDe(PAINEL, ['.js', '.jsx']).length).toBeGreaterThan(40)
    expect(quemChamaOViaCep(), 'ninguem chama o ViaCEP — a busca sumiu?').not.toEqual([])
  })

  it('so o utilitario chama o ViaCEP', () => {
    const fora = quemChamaOViaCep().filter((a) => a !== CASA_DA_BUSCA)

    expect(
      fora,
      `Chamada ao ViaCEP fora de ${CASA_DA_BUSCA}. Importe ` +
      '`buscarEnderecoPorCep` de utils/cep: a copia solta esquece que o ViaCEP ' +
      'responde 200 com `{ erro: true }` para CEP inexistente, e ai o endereco ' +
      'que a pessoa digitou e apagado por campos vazios. ' + fora.join(', ')
    ).toEqual([])
  })

  it('o utilitario trata o CEP que nao existe', () => {
    const codigo = semComentarios(fs.readFileSync(path.join(PAINEL, 'utils/cep.js'), 'utf8'))

    // Sem isto a funcao devolveria um endereco todo vazio como se fosse achado.
    expect(codigo, 'utils/cep.js nao confere `dados.erro`').toContain('dados.erro')
    // E falha de rede nao pode derrubar o cadastro: endereco e opcional.
    expect(codigo).toContain('catch')
  })

  /**
   * As telas que preenchem endereco pelo CEP.
   *
   * Eram TRES copias quando fui contar, e nao duas: `CadastroEmpresa.jsx` tinha
   * a sua desde antes, escondida porque o removedor de comentarios apagava a
   * URL antes de a guarda procurar por ela. Ela era tambem a unica que gravava
   * o endereco COM acento e em caixa mista.
   */
  it('quem usa a busca importa do utilitario', () => {
    const telas = ['pages/Clients.jsx', 'pages/Tenants.jsx', 'components/CadastroEmpresa.jsx']
    for (const tela of telas) {
      const codigo = semComentarios(fs.readFileSync(path.join(PAINEL, tela), 'utf8'))
      expect(codigo, `${tela} nao importa a busca de CEP`).toContain('buscarEnderecoPorCep')
      expect(codigo, `${tela} nao importa a mascara de CEP`).toContain('mascaraDeCep')
    }
  })

  /**
   * A MASCARA TAMBEM VIVE NUM LUGAR SO.
   *
   * `CadastroEmpresa.jsx` mantinha um `formatCEP` proprio a quatro linhas da
   * propria chamada duplicada ao ViaCEP.
   */
  it('ninguem reimplementa a mascara de CEP', () => {
    const copias: string[] = []
    for (const caminho of arquivosDe(PAINEL, ['.js', '.jsx'])) {
      if (relativo(caminho) === CASA_DA_BUSCA) continue
      const codigo = semComentarios(fs.readFileSync(caminho, 'utf8'))
      if (/function\s+format(CEP|Cep)|const\s+format(CEP|Cep)\s*=/.test(codigo)) {
        copias.push(relativo(caminho))
      }
    }
    expect(
      copias,
      'Mascara de CEP reimplementada. Use `mascaraDeCep` de utils/cep. ' + copias.join(', ')
    ).toEqual([])
  })
})
