import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { semComentarios } from '../test-support/sem-comentarios.js'

/**
 * TODA PORTA QUE GRAVA SENHA PASSA PELA MESMA POLITICA.
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 *
 * A politica de 12 caracteres NAO e nova: `prisma/seed-base.mjs` ja a exigia
 * para criar o primeiro login de um servidor de producao, desde que aquele
 * arquivo foi escrito. Ela simplesmente nunca alcancou a API, que aceitava
 * `z.string().min(6)` em tres lugares:
 *
 *   users.controller.ts   createSchema.senha        (criar usuario)
 *   users.controller.ts   updateSchema.senha        (trocar senha)
 *   tenants.schema.ts     admin_senha              (o admin da empresa nova)
 *
 * Uma regra escrita num lugar e copiada em nenhum e uma regra que vale so
 * onde alguem lembrou. E a mesma forma dos outros achados de 08/09/2026: a
 * defesa existe, esta correta, e nao alcanca o lugar por onde as contas
 * realmente nascem.
 *
 * ─── Por que uma guarda de TEXTO ──────────────────────────────────────
 *
 * Os testes de `core/senha.test.ts` provam a REGRA. Eles continuariam verdes
 * com a regra nao sendo chamada por ninguem — que era exatamente o estado ate
 * hoje, e e a licao que a v6.8.34 pagou caro ("testar a regra nao testa a
 * porta"). O que faz a politica valer e ela estar LIGADA em cada rota, e isso
 * so se afirma olhando o arquivo.
 *
 * A guarda afirma sobre a COLHEITA antes do resultado: conta os campos de
 * senha que achou e exige que os tres conhecidos estejam entre eles. Guarda
 * que varre zero arquivo tem o mesmo verde de guarda satisfeita.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(AQUI, '..')
const RAIZ = path.resolve(AQUI, '../../..')

/**
 * TODO arquivo de modulo, e nao so `*.routes|controller|schema.ts`.
 *
 * A varredura era por sufixo de nome ate 09/10/2026, e isso abriu um buraco no
 * dia em que o schema de senha passou a morar noutro lugar: o acesso que nasce
 * com o vendedor e com o instalador e definido em
 * `users/login-do-cadastro.ts`, compartilhado pelos dois controladores. Pelo
 * nome do arquivo ele nao era lido — a politica estava ligada, por sorte, e a
 * guarda nao tinha como saber.
 *
 * Varrer tudo custa um `match` por linha em algumas centenas de arquivos e
 * tira a pergunta "este arquivo tem o sufixo certo?" do caminho. O que decide
 * agora e o que o arquivo FAZ (declara um campo `senha` num schema Zod), que e
 * a pergunta que importa.
 */
function schemasDeRota(): string[] {
  const achados: string[] = []
  const andar = (dir: string) => {
    for (const nome of fs.readdirSync(dir)) {
      const cheio = path.join(dir, nome)
      if (fs.statSync(cheio).isDirectory()) andar(cheio)
      else if (nome.endsWith('.ts') && !nome.endsWith('.test.ts')) achados.push(cheio)
    }
  }
  andar(path.join(SRC, 'modules'))
  return achados
}

/** Campo cujo nome termina em `senha`, numa definicao de schema Zod. */
const CAMPO_DE_SENHA = /^\s*((?:nova_|admin_|confirmar_)?senha)\s*:\s*(.+)$/

/**
 * Campos que se CHAMAM senha e nao sao senha DESTE sistema.
 *
 * Declaradas uma a uma, com o motivo, e nao filtradas por um padrao esperto:
 * a lista tem de doer para crescer. Um `senha:` novo num arquivo que nao esta
 * aqui reprova, e quem for acrescenta-lo precisa escrever por que ele nao
 * deve seguir a politica — que e a pergunta certa.
 */
const NAO_E_SENHA_DE_CONTA: Record<string, string> = {
  // ─── Credencial de TERCEIRO ───────────────────────────────────────
  // O RASTOR nao escolhe estas: ele guarda, cifrada, a que o provedor
  // definiu. Exigir 12 caracteres recusaria uma credencial VALIDA do Asaas,
  // da operadora ou do servidor SMTP por ser curta demais — e nao ha nada a
  // fazer sobre isso a nao ser deixar de gravar a integracao.
  'modules/apns/apns.routes.ts': 'senha do APN da operadora — credencial de terceiro',
  // O MESMO APN, pela porta do cadastro da operadora: desde 09/10/2026 a
  // operadora nasce com o APN dela no mesmo Salvar. E a mesma credencial de
  // terceiro da linha acima — exigir 12 caracteres recusaria o que a
  // operadora de fato entrega (a da Vivo e "vivo"), e nao ha nada a fazer
  // sobre isso a nao ser deixar de gravar o APN.
  //
  // A senha DE CONTA desta mesma onda de mudancas (o login que nasce com o
  // vendedor e com o instalador) NAO esta aqui de proposito: ela usa
  // `campoDeSenha()` em `users/login-do-cadastro.ts`, e e por isso que o
  // arquivo entrou na lista de conhecidos da colheita, logo abaixo.
  'modules/operadoras/operadoras.routes.ts': 'senha do APN da operadora — credencial de terceiro',
  'modules/integrations/integrations.routes.ts': 'credencial de gateway/WhatsApp/SMTP — de terceiro',

  // ─── O login ──────────────────────────────────────────────────────
  // Ele CONFERE senha ja gravada, nao grava nenhuma. Ver o teste proprio
  // abaixo e o cabecalho de core/senha.ts.
  'modules/auth/auth.controller.ts': 'login — confere hash existente, nao grava',
}

function ehExcecaoDeclarada(arquivo: string): string | undefined {
  const normalizado = arquivo.split(path.sep).join('/')
  for (const [chave, motivo] of Object.entries(NAO_E_SENHA_DE_CONTA)) {
    if (normalizado.endsWith(chave)) return motivo
  }
  return undefined
}

interface Campo {
  arquivo: string
  nome: string
  definicao: string
}

function camposDeSenha(): Campo[] {
  const campos: Campo[] = []
  for (const arquivo of schemasDeRota()) {
    const linhas = semComentarios(fs.readFileSync(arquivo, 'utf8')).split('\n')
    for (const linha of linhas) {
      const m = linha.match(CAMPO_DE_SENHA)
      if (!m) continue
      // So definicao de schema Zod. `senha: hash` e atribuicao de objeto.
      if (!/z\.|campoDeSenha/.test(m[2])) continue
      campos.push({ arquivo: path.relative(RAIZ, arquivo), nome: m[1], definicao: m[2].trim() })
    }
  }
  return campos
}

describe('politica de senha ligada em toda porta que grava', () => {
  const campos = camposDeSenha()

  it('a guarda achou os campos que devia achar', () => {
    // A COLHEITA, antes do resultado.
    expect(campos.length, 'nenhum campo de senha encontrado — a varredura quebrou').toBeGreaterThanOrEqual(3)

    const conhecidos = [
      'backend-node/src/modules/users/users.controller.ts',
      'backend-node/src/modules/tenants/tenants.schema.ts',
      // Fora do padrao de nome de proposito: e o que prova que a varredura
      // deixou de depender do sufixo do arquivo. Voltando a filtrar por
      // `*.routes|controller|schema.ts`, esta linha fica vermelha.
      'backend-node/src/modules/users/login-do-cadastro.ts',
    ]
    for (const arquivo of conhecidos) {
      const achou = campos.some((c) => c.arquivo.split(path.sep).join('/').endsWith(arquivo.replace('backend-node/', '')))
      expect(achou, `a varredura nao alcancou ${arquivo}`).toBe(true)
    }
  })

  it('toda excecao declarada continua existindo', () => {
    // Excecao que vence vira comentario velho. Se o arquivo sumir ou o campo
    // deixar de existir, a linha sai da lista em vez de ficar protegendo nada.
    for (const chave of Object.keys(NAO_E_SENHA_DE_CONTA)) {
      const achou = campos.some((c) => c.arquivo.split(path.sep).join('/').endsWith(chave))
      expect(achou, `${chave} esta declarado como excecao e nao tem mais campo de senha`).toBe(true)
    }
  })

  it('nenhum campo de senha DE CONTA usa z.string() solto', () => {
    const soltos = campos
      .filter((c) => !ehExcecaoDeclarada(c.arquivo))
      .filter((c) => !c.definicao.includes('campoDeSenha'))

    expect(
      soltos.map((c) => `${c.arquivo}: ${c.nome}: ${c.definicao}`),
      'Estes campos gravam senha sem passar pela politica. Use `campoDeSenha()` de ' +
        '`core/senha.ts`. Um `z.string().min(N)` proprio aqui recria a divergencia que ' +
        'deixou o minimo de 12 do seed nunca chegar a API: comprimento sem teto de 72 ' +
        'bytes (o bcrypt trunca em silencio) e sem recusar as senhas que estao escritas ' +
        'neste repositorio.',
    ).toEqual([])
  })

  it('o login NAO aplica a politica — de proposito', () => {
    // Aplicar ali trancaria para fora quem tem senha antiga, sem melhorar
    // nada: o login confere o hash do que ja esta gravado. Ver o cabecalho de
    // core/senha.ts. Se um dia alguem "corrigir" isto por simetria, o teste
    // explica por que nao.
    const auth = semComentarios(fs.readFileSync(path.join(SRC, 'modules/auth/auth.controller.ts'), 'utf8'))

    expect(auth).toMatch(/senha:\s*z\.string\(\)\.min\(1\)/)
    expect(
      auth.includes('campoDeSenha'),
      'O login nao pode exigir a politica: ele confere senha JA GRAVADA. Exigir 12 ' +
        'caracteres ali recusaria o login de toda conta criada antes de 08/09/2026 — ' +
        'trocaria um problema de forca de senha por um de acesso.',
    ).toBe(false)
  })
})

/**
 * O SEED E A API DEIXARAM DE SER A MESMA PERGUNTA (01/10/2026).
 *
 * Esta guarda exigia que o `senha.length < 12` do `seed-base.mjs` fosse o
 * mesmo numero de `MINIMO_DE_CARACTERES`, com um motivo correto: eram duas
 * copias da MESMA regra, e a de baixo vencia sem ninguem perceber.
 *
 * Em 01/10/2026 o dono retirou a exigencia de comprimento das senhas que
 * nascem pela TELA, e a partir dai as duas pararam de ser a mesma coisa:
 *
 *   - o seed confere `SEED_ADMIN_SENHA`/`SEED_SUPER_SENHA`, variaveis de
 *     ambiente de quem levanta um servidor de producao. E uma conta que nasce
 *     sem ninguem olhando, de uma variavel que costuma ficar escrita em
 *     arquivo — o lugar onde um minimo ainda vale a pena;
 *   - a API atende uma pessoa cadastrando a senha combinada com o cliente.
 *
 * Exigir que os dois numeros sejam iguais agora obrigaria a desligar o do
 * seed junto — seria a guarda arrastando uma decisao que ninguem tomou.
 *
 * O que sobra para afirmar e que **o seed nao perdeu a conferencia dele por
 * descuido**: se um dia ela sair, que saia por decisao, e nao junto de uma
 * mudanca na API.
 */
describe('o seed guarda a propria porta', () => {
  it('o seed continua conferindo o comprimento da senha de bootstrap', () => {
    const seed = fs.readFileSync(path.join(RAIZ, 'backend-node/prisma/seed-base.mjs'), 'utf8')
    const noSeed = seed.match(/senha\.length\s*<\s*(\d+)/)

    expect(
      noSeed,
      'o seed deixou de conferir comprimento de senha. Ele cria o PRIMEIRO login ' +
        'de um servidor de producao a partir de variavel de ambiente, sem ninguem ' +
        'olhando — nao e a mesma porta da tela de Usuarios.',
    ).not.toBeNull()
    expect(Number(noSeed![1])).toBeGreaterThan(0)
  })

  it('a regra da API declara o minimo dela, mesmo quando e zero', () => {
    // Zero e um valor legitimo desde 01/10/2026 — ver `core/senha.ts`. O que
    // nao pode e a constante SUMIR: ela e o unico lugar por onde o minimo
    // volta, e e o que `config/minimo-da-senha.test.ts` compara com a tela.
    const regra = fs.readFileSync(path.join(SRC, 'core/senha.ts'), 'utf8')
    expect(regra).toMatch(/MINIMO_DE_CARACTERES\s*=\s*\d+/)
  })
})
