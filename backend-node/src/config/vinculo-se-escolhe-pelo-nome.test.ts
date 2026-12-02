/**
 * Guarda: nenhum formulario do painel pede um ID cru — e o banco, ao recusar
 * um vinculo, explica em vez de mandar procurar instabilidade.
 *
 * ─── O defeito que originou ───────────────────────────────────────────
 *
 * Em 10/09/2026, no percurso manual, o dono tentou emitir uma fatura. O
 * formulario pedia **`ID Cliente`, do tipo numero** — e o painel NAO mostra o
 * id do cliente em lugar nenhum: nao esta na lista de Clientes, nem no
 * detalhe, nem na exportacao. Conferido lendo a tela: o id so aparece dentro
 * do codigo, para buscar os veiculos.
 *
 * Ele digitou `21` numa empresa com ZERO clientes. O que aconteceu:
 *
 *     Foreign key constraint violated: `fk_invoices_client_id (index)`
 *     P2003 -> nao tratado -> HTTP 500
 *     "Estamos passando por uma instabilidade... acione o suporte tecnico"
 *
 * A chave estrangeira fez o trabalho dela: barrou uma fatura orfa, que e
 * exatamente o motivo de ela existir desde a v6.8.15. **Quem falhou foi a
 * mensagem** — um erro de PREENCHIMENTO virou falha de sistema, e quem opera
 * fica esperando o servico voltar de uma pane que nao existe.
 *
 * Sao dois defeitos, e por isso a guarda tem duas metades. Consertar so a
 * mensagem deixaria a pessoa adivinhando o id com um erro mais bonito;
 * consertar so o campo deixaria a proxima tela repetir o 500.
 *
 * ─── A regra, em uma frase ────────────────────────────────────────────
 *
 * **Vinculo se escolhe, nao se digita.** Campo cujo nome termina em `_id`
 * aponta para outro registro; oferecer uma caixa de numero e pedir que a
 * pessoa saiba uma chave primaria que a interface esconde dela.
 *
 * A peca certa ja existia — `SeletorComBusca`, escrita para as Ordens de
 * Servico —, e o que faltava era o caminho PADRAO usa-la. Mesma forma do
 * `opcoesDeStatus` na v6.8.46.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentarios, codigoDe } from '../test-support/sem-comentarios.js'
import { mensagemDeVinculoInexistente, ehVinculoInexistente } from './database.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const TELAS = path.resolve(AQUI, '../../../frontend/src/pages')

/** Tipos que fazem a pessoa ESCOLHER de uma lista. */
const ESCOLHE = new Set(['select', 'multi-select', 'busca'])

interface CampoDeVinculo { arquivo: string; chave: string; tipo: string | null }

/**
 * Todo campo `*_id` declarado em `formFields`, com o tipo que ele usa.
 *
 * A declaracao pode ocupar varias linhas — em `Sellers.jsx` o `type` vem tres
 * linhas depois da `key` —, entao a leitura pega o BLOCO da declaracao, e nao
 * a linha. Ler linha a linha acusaria `user_id` de ser campo cru quando ele e
 * um `select` correto: guarda que grita a toa e guarda que sera desligada.
 */
function camposDeVinculo(): CampoDeVinculo[] {
  const achados: CampoDeVinculo[] = []

  for (const arquivo of fs.readdirSync(TELAS).filter((f) => f.endsWith('.jsx'))) {
    const codigo = semComentarios(fs.readFileSync(path.join(TELAS, arquivo), 'utf8'))

    for (const m of codigo.matchAll(/key:\s*'(\w+_id)'/g)) {
      const chave = m[1]!
      // O bloco da declaracao: do `key` ate a chave que a fecha. 400
      // caracteres cobrem com folga a maior declaracao do painel (a de
      // `user_id` em SupportTickets, com `endpoint` e `ajuda` em linhas
      // proprias) sem alcancar o campo seguinte.
      const bloco = codigo.slice(m.index!, m.index! + 400)
      const fim = bloco.indexOf('},')
      const declaracao = fim > 0 ? bloco.slice(0, fim) : bloco
      const tipo = /type:\s*'([\w-]+)'/.exec(declaracao)?.[1] ?? null
      achados.push({ arquivo, chave, tipo })
    }
  }
  return achados
}

describe('vinculo se escolhe pelo nome, nao se digita', () => {
  it('nenhum formulario pede um id cru', () => {
    const crus = camposDeVinculo().filter((c) => !c.tipo || !ESCOLHE.has(c.tipo))

    expect(
      crus.map((c) => `${c.arquivo}: ${c.chave} (${c.tipo ?? 'texto'})`),
      'Campo de VINCULO oferecido como digitacao. A pessoa teria de saber um id\n' +
        'que o painel nao mostra em lugar nenhum — e errando, a chave estrangeira\n' +
        'barra e a tela diz "instabilidade". Use `type: \'busca\'` com `endpoint`\n' +
        '(ver Invoices.jsx) ou `type: \'select\'`:\n  '
        + crus.map((c) => `${c.arquivo}: ${c.chave}`).join('\n  ')
    ).toEqual([])
  })

  it('todo campo de busca diz de onde vem a lista', () => {
    // `busca` sem `endpoint` nasce com a lista vazia e nao ha o que escolher —
    // troca "digite um id que voce nao sabe" por "escolha entre nada".
    const semFonte = camposDeVinculo().filter((c) => c.tipo === 'busca')
      .filter((c) => {
        const codigo = semComentarios(fs.readFileSync(path.join(TELAS, c.arquivo), 'utf8'))
        const m = new RegExp(`key:\\s*'${c.chave}'`).exec(codigo)
        const bloco = codigo.slice(m!.index, m!.index + 400)
        return !/endpoint:\s*'/.test(bloco.slice(0, bloco.indexOf('},') + 1 || undefined))
      })

    expect(semFonte.map((c) => `${c.arquivo}: ${c.chave}`), 'campo de busca sem endpoint').toEqual([])
  })

  it('o P2003 vira recusa explicada, e antes do 500', () => {
    const erro = codigoDe('src/middleware/error.ts')

    const trata = erro.indexOf('ehVinculoInexistente(err)')
    // `res.status(500)`, e nao `MENSAGEM_INSTABILIDADE`: a constante e DEFINIDA
    // no topo do arquivo, entao procura-la pelo nome acha a definicao e nao o
    // ramo que responde. A primeira versao desta guarda reprovou por isso — e
    // reprovou certo, porque estava medindo a posicao errada.
    const cai500 = erro.indexOf('res.status(500)')

    expect(trata, 'o tratamento de P2003 sumiu de error.ts').toBeGreaterThan(-1)
    expect(cai500, 'nao achei o ramo de 500 — a guarda perdeu o alvo').toBeGreaterThan(-1)
    expect(
      trata < cai500,
      'O tratamento de P2003 ficou DEPOIS do 500 generico. Como o handler devolve ' +
        'na primeira condicao que bate, a violacao de chave estrangeira volta a ' +
        'sair como "Estamos passando por uma instabilidade".'
    ).toBe(true)
  })

  it('a mensagem nomeia o vinculo, e nao inventa quando nao sabe', () => {
    // O formato de `meta.field_name` DIFERE por banco: o PostgreSQL devolveu
    // `fk_invoices_client_id (index)` e o MariaDB costuma devolver so a coluna.
    // Os dois precisam cair na mesma frase.
    const comoNoPostgres = { code: 'P2003', meta: { field_name: 'fk_invoices_client_id (index)' } }
    const comoNoMariaDb = { code: 'P2003', meta: { field_name: 'client_id' } }

    for (const erro of [comoNoPostgres, comoNoMariaDb]) {
      expect(ehVinculoInexistente(erro)).toBe(true)
      expect(mensagemDeVinculoInexistente(erro)).toContain('cliente')
    }

    // Sem nome reconhecido, NAO promete um campo: apontar o errado e pior que
    // nao apontar nenhum.
    const desconhecido = { code: 'P2003', meta: { field_name: 'fk_alguma_coisa_nova' } }
    const generica = mensagemDeVinculoInexistente(desconhecido)
    expect(generica).toContain('vinculos')
    expect(generica).not.toContain('cliente')

    // E o mais especifico vence: `installation_point_id` contem `point_id`, e
    // ordenar errado faria a fatura falar de ponto de instalacao.
    expect(
      mensagemDeVinculoInexistente({ code: 'P2003', meta: { field_name: 'fk_service_orders_installation_point_id' } })
    ).toContain('ponto de instalacao')
  })

  /** A colheita, antes do resultado — a licao do byte 0x08. */
  it('o extrator enxerga de verdade', () => {
    const todos = camposDeVinculo()

    expect(todos.length, 'nao li campo `_id` nenhum das telas').toBeGreaterThan(3)

    // ─── A ancora da leitura por BLOCO ──────────────────────────────────
    //
    // Era `user_id` em Sellers.jsx, que saiu em 26/09/2026 junto com o campo
    // (`66e55ec`: a conta de vendedor ja nasce ligada, entao nao ha mais o que
    // escolher a mao). A guarda ficou apontando para uma tela que nao existe e
    // reprovava por isso — ancora de auto-teste nao pode morrer em silencio.
    //
    // A substituta e `user_id` em SupportTickets.jsx, a maior declaracao do
    // painel: `endpoint` e `ajuda` em linhas proprias. Se o extrator lesse so
    // a linha da `key`, ele pararia antes delas — e a asercao de que a
    // declaracao REALMENTE ocupa mais de uma linha e o que impede a ancora de
    // virar um caso trivial sem ninguem perceber.
    const doChamado = todos.find((c) => c.arquivo === 'SupportTickets.jsx' && c.chave === 'user_id')
    expect(doChamado, 'nao achei user_id em SupportTickets.jsx').toBeTruthy()
    expect(doChamado!.tipo, 'o extrator nao leu o type de uma declaracao multilinha').toBe('select')

    const fonte = semComentarios(fs.readFileSync(path.join(TELAS, 'SupportTickets.jsx'), 'utf8'))
    const inicio = fonte.indexOf("key: 'user_id'")
    const fimDaLinha = fonte.indexOf(String.fromCharCode(10), inicio)
    expect(
      fonte.slice(inicio, fimDaLinha).includes('},'),
      'a declaracao de user_id virou uma linha so: esta ancora parou de provar a ' +
      'leitura por bloco. Escolha outra declaracao multilinha e troque aqui.'
    ).toBe(false)

    // E os dois que foram corrigidos hoje continuam sendo vistos.
    for (const arquivo of ['Invoices.jsx', 'SupportTickets.jsx']) {
      const c = todos.find((x) => x.arquivo === arquivo && x.chave === 'client_id')
      expect(c, `nao achei client_id em ${arquivo}`).toBeTruthy()
      expect(c!.tipo).toBe('busca')
    }
  })
})
