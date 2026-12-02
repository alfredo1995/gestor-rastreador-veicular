/**
 * O CAMPO QUE A EDICAO GRAVA E A CRIACAO JOGA FORA.
 *
 * `z.object` REMOVE chave que nao esta no schema — nao recusa, remove. Entao um
 * campo que a tela pede, o banco guarda e a edicao aceita, mas que falta no
 * schema de CRIACAO, e preenchido pela pessoa e descartado em silencio: a API
 * responde 200, a empresa nasce com o campo vazio, e so se descobre abrindo o
 * cadastro depois.
 *
 * Ja aconteceu DUAS vezes no mesmo arquivo:
 *
 *   bairro, cep          corrigidos antes, com o comentario no proprio schema
 *   site, dns_rastor     03/09/2026 — achados pelo dono cadastrando a primeira
 *                        empresa pela tela, e o comentario de bairro/cep estava
 *                        tres linhas acima
 *
 * Comentario nao impede a terceira vez. Este teste impede.
 */
import { describe, expect, it } from 'vitest'
import { camposDoDestino } from '../empresa/empresa.catalogo.js'
import { createSchema } from './tenants.schema.js'
import { UPDATABLE_FIELDS } from './tenants.service.js'

/**
 * O que a edicao aceita DE PROPOSITO e a criacao nao.
 *
 * Cada entrada carrega o motivo. Sem a lista, a guarda mandaria acrescentar ao
 * cadastro inicial coisas que nao existem no primeiro dia da empresa — e uma
 * guarda que pede o errado e desligada na primeira vez que incomoda.
 */
const SO_NA_EDICAO: Record<string, string> = {
  status: 'empresa nasce ativa; inativar e uma decisao posterior, com motivo',
  logo: 'upload de arquivo, que nao existe no formulario de criacao',
  integ_whatsapp_url: 'integracao se configura depois que a empresa existe',
  integ_whatsapp_token: 'idem',
  integ_whatsapp_session: 'idem',
  integ_billing_tipo: 'idem',
  integ_billing_url: 'idem',
  integ_billing_token: 'idem',
  integ_smtp_host: 'idem',
  integ_smtp_porta: 'idem',
  integ_smtp_usuario: 'idem',
  integ_smtp_senha: 'idem',
  integ_smtp_criptografia: 'idem',
  integ_smtp_remetente: 'idem',
  integ_sms_provedor: 'idem',
  integ_sms_url: 'idem',
  integ_sms_token: 'idem',
  integ_sms_remetente: 'idem',
}

const chavesDeCriacao = () => new Set(Object.keys(createSchema.shape))

describe('cadastro de empresa: nenhum campo se perde entre criar e editar', () => {
  /**
   * AFIRMA SOBRE A COLHEITA ANTES DO RESULTADO.
   *
   * Schema vazio, ou lista vazia, dariam o mesmo verde de guarda satisfeita.
   */
  it('a guarda enxerga os dois lados', () => {
    expect(UPDATABLE_FIELDS.length).toBeGreaterThan(30)
    expect(chavesDeCriacao().size).toBeGreaterThan(15)
    // os campos do defeito de 03/09/2026 tem de estar nos DOIS lados
    for (const campo of ['site', 'dns_rastor', 'bairro', 'cep']) {
      expect(UPDATABLE_FIELDS as readonly string[], `edicao perdeu ${campo}`).toContain(campo)
      expect(chavesDeCriacao(), `criacao perdeu ${campo}`).toContain(campo)
    }
  })

  it('todo campo que a edicao grava, a criacao aceita — ou esta declarado', () => {
    const criacao = chavesDeCriacao()
    const perdidos = (UPDATABLE_FIELDS as readonly string[])
      .filter((campo) => !criacao.has(campo))
      .filter((campo) => !(campo in SO_NA_EDICAO))
      .sort()

    expect(
      perdidos,
      'Campo aceito na EDICAO e ausente do schema de CRIACAO. Quem preencher ' +
      'esse campo no cadastro de Nova Empresa vai perde-lo em silencio, com ' +
      'resposta 200 — `z.object` remove chave desconhecida em vez de recusar. ' +
      'Acrescente ao createSchema (e ao `create` do service, senao ele passa a ' +
      'validacao e mesmo assim nao e gravado), ou declare em SO_NA_EDICAO com ' +
      'o motivo. ' + perdidos.join(', ')
    ).toEqual([])
  })

  /**
   * `modulos` esta na lista acima porque grava NOUTRA tabela. Se um dia ele
   * deixar de gravar em lugar nenhum, a excecao vira exatamente o silencio que
   * esta suite existe para pegar — e ninguem notaria, porque a lista o isenta.
   */
  it('`modulos` grava em tenant_assinaturas, e nao so passa pela validacao', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const aqui = path.dirname(fileURLToPath(import.meta.url))
    const codigo = fs.readFileSync(path.join(aqui, 'tenants.service.ts'), 'utf8')

    // Afirma sobre o ARQUIVO, e nao sobre o corpo de `create`: a gravacao vive
    // numa funcao extraida (`contratarModulos`, tirada de la para caber no
    // teto de linhas do lint), e amarrar a guarda ao corpo faria um refactor
    // legitimo parecer defeito — que e como guarda vira ruido e e desligada.
    expect(codigo.length, 'nao achei o service').toBeGreaterThan(1000)
    expect(
      codigo,
      '`modulos` e aceito pelo createSchema e esta isento de `tenantData`. ' +
      'Se ele nao virar linha em tenant_assinaturas, o operador escolhe os ' +
      'modulos no cadastro e eles somem em silencio, com resposta 201.'
    ).toContain('tenant_assinaturas.createMany')

    // E a gravacao precisa estar LIGADA ao create: a funcao pode existir e
    // ninguem chama-la — foi o caso de `interpretarWebhook` na v6.7.0, codigo
    // morto que parecia vivo.
    const corpo = codigo.split('export async function create(')[1] ?? ''
    expect(corpo.length, 'nao achei o corpo de create()').toBeGreaterThan(200)
    expect(
      corpo,
      'create() nao passa `input.modulos` adiante: a escolha do operador nao ' +
      'chega a quem grava.'
    ).toContain('input.modulos')
  })

  it('nenhuma excecao de SO_NA_EDICAO esta vencida', () => {
    const edicao = new Set(UPDATABLE_FIELDS as readonly string[])
    const criacao = chavesDeCriacao()

    const vencidas = Object.keys(SO_NA_EDICAO)
      .filter((campo) => !edicao.has(campo) || criacao.has(campo))
      .sort()

    expect(
      vencidas,
      'Excecao que deixou de ser verdade: o campo saiu da edicao, ou passou a ' +
      'ser aceito na criacao. Tire da lista — excecao que sobra depois de o ' +
      'codigo mudar e o comentario velho que manda procurar o que nao ha. ' +
      vencidas.join(', ')
    ).toEqual([])
  })

  /**
   * O CAMPO PRECISA TER NOME NA MENSAGEM DE ERRO.
   *
   * A tela traduz `errors` para "Razao Social: obrigatorio | CNPJ: obrigatorio".
   * Campo sem rotulo em `ROTULO_DO_CAMPO` volta a aparecer pela chave crua
   * (`admin_senha`), que e melhor que "Required" mas ainda e o nome da coluna,
   * e nao o que esta escrito na tela.
   */
  it('todo campo do createSchema tem nome na mensagem de erro da tela', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const aqui = path.dirname(fileURLToPath(import.meta.url))
    const tela = path.resolve(aqui, '../../../../frontend/src/pages/Tenants.jsx')

    const codigo = fs.readFileSync(tela, 'utf8')
    const bloco = codigo.split('const ROTULO_DO_CAMPO = {')[1]?.split('}')[0] ?? ''
    expect(bloco.length, 'nao achei ROTULO_DO_CAMPO em Tenants.jsx').toBeGreaterThan(200)

    const semRotulo = [...chavesDeCriacao()]
      .filter((campo) => !bloco.includes(campo + ':'))
      .sort()

    expect(
      semRotulo,
      'Campo do createSchema sem rotulo em ROTULO_DO_CAMPO (frontend/src/pages/' +
      'Tenants.jsx). A faixa de erro mostraria o nome da COLUNA em vez do nome ' +
      'que esta na tela. ' + semRotulo.join(', ')
    ).toEqual([])
  })

  /**
   * Aceitar no schema e METADE do trabalho: `create` monta `tenantData` campo a
   * campo, e o que nao estiver la nao chega ao banco mesmo tendo passado pela
   * validacao. Foi assim que `site` ficou de fora nos DOIS lugares.
   */
  it('o que a criacao aceita, o service grava', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const aqui = path.dirname(fileURLToPath(import.meta.url))
    const codigo = fs.readFileSync(path.join(aqui, 'tenants.service.ts'), 'utf8')

    const corpo = codigo.split('export async function create(')[1] ?? ''
    const tenantData = corpo.split('return prisma.$transaction')[0] ?? ''
    expect(tenantData.length, 'nao achei o bloco tenantData de create()').toBeGreaterThan(200)

    /**
     * Campos que `create` resolve de outro jeito, e nao por `input.<campo>`.
     *
     * `modulos` nao e coluna de `tenants`: ele vira linha em
     * `tenant_assinaturas`, gravada na MESMA transacao logo abaixo do
     * `tenants.create`. Declarar aqui e o preco de nao afrouxar a guarda — ela
     * existe para o campo que passa na validacao e nao chega a lugar NENHUM, e
     * este chega, so que a outra tabela.
     */
    const naoVemDoInput = new Set(['admin_nome', 'admin_email', 'admin_senha', 'status', 'logo', 'modulos'])

    const semGravar = [...chavesDeCriacao()]
      .filter((campo) => !naoVemDoInput.has(campo))
      .filter((campo) => !tenantData.includes('input.' + campo))
      .sort()

    expect(
      semGravar,
      'Campo aceito pelo createSchema que `create` nao copia para `tenantData`. ' +
      'Ele passa na validacao e mesmo assim nao chega ao banco — o mesmo ' +
      'silencio, um passo depois. ' + semGravar.join(', ')
    ).toEqual([])
  })
})

/**
 * O TERCEIRO PONTO DE APOIO: O CATALOGO.
 *
 * Os testes acima comparam CRIACAO com EDICAO, e as duas sao copias escritas a
 * mao do mesmo fato. Copia contra copia fica VERDE quando as duas esquecem o
 * mesmo campo — e foi exatamente isso em 12/09/2026: `numero` e `complemento`
 * existem no banco desde 21/08, o catalogo os declara, a tela de Cadastro da
 * Empresa os grava, e o cadastro de Nova Empresa nao os tinha em lista nenhuma.
 * A guarda passava sobre os dois lados errados.
 *
 * `empresa.catalogo.ts` e a fonte unica do cadastro da empresa desde a v6.3.0.
 * Comparar com ele e o que enxerga o campo que NINGUEM copiou.
 *
 * Nao e uma ordem para o formulario de Nova Empresa pedir tudo: metade do
 * catalogo e dado que a empresa so tem depois do primeiro dia. O que a guarda
 * exige e que a ausencia seja DECLARADA, com o motivo — porque a diferenca
 * entre "nao pedimos de proposito" e "esquecemos" nao esta escrita em lugar
 * nenhum, e sem ela o esquecimento tem a mesma cara da decisao.
 */
/*
 * Todos estes SAO gravaveis — por `PUT /empresa`, que escreve qualquer campo do
 * catalogo com destino `tenants` (empresa.service). O que a declaracao afirma e
 * que eles nao pertencem ao formulario de CRIAR a empresa, e nao que se perdem.
 */
const SO_NO_CADASTRO_COMPLETO: Record<string, string> = {
  pais: 'coluna tem padrao "BRASIL"; pedir no primeiro dia seria um campo que ja vem respondido',
  responsavel: 'quem responde pela empresa se preenche no cadastro completo, junto do CPF e da data de abertura',
  cpf_responsavel: 'idem',
  data_abertura: 'idem',
  email_financeiro: 'em branco cai no e-mail principal, que a criacao ja exige',
  whatsapp: 'canal de envio; se configura junto das integracoes, depois que a empresa existe',
  logo_url: 'upload de arquivo, que nao existe no formulario de criacao (mesmo motivo de `logo`)',
  icone_url: 'upload de arquivo, igual ao logo — e no primeiro dia a empresa ainda nem tem dominio proprio onde a aba apareceria',
  inscricao_estadual: 'dado fiscal: so faz falta para quem emite nota, e ha empresa que nunca emite',
  inscricao_municipal: 'idem',
  cnae: 'idem',
  regime_tributario: 'idem',
}

describe('cadastro de empresa: o catalogo nao tem campo que ninguem copiou', () => {
  const doCatalogo = () => camposDoDestino('tenants').map((c) => c.chave)

  it('a guarda enxerga o catalogo', () => {
    const chaves = doCatalogo()
    expect(chaves.length).toBeGreaterThan(25)
    // os campos do defeito de 12/09/2026 tem de estar nos TRES lados
    for (const campo of ['numero', 'complemento']) {
      expect(chaves, `catalogo perdeu ${campo}`).toContain(campo)
      expect(UPDATABLE_FIELDS as readonly string[], `edicao perdeu ${campo}`).toContain(campo)
      expect(chavesDeCriacao(), `criacao perdeu ${campo}`).toContain(campo)
    }
  })

  it('todo campo do catalogo que grava em tenants e aceito aqui — ou esta declarado', () => {
    const edicao = new Set(UPDATABLE_FIELDS as readonly string[])
    const criacao = chavesDeCriacao()

    const orfaos = doCatalogo()
      .filter((chave) => !edicao.has(chave) && !criacao.has(chave))
      .filter((chave) => !(chave in SO_NO_CADASTRO_COMPLETO))
      .sort()

    expect(
      orfaos,
      'Campo que o catalogo declara gravando em `tenants` e que nem a criacao ' +
      'nem a edicao de empresa aceitam. Quem o preencher pela tela de Nova ' +
      'Empresa ou por PUT /admin/tenants/:id o perde em silencio. Acrescente ' +
      'aos dois lados, ou declare em SO_NO_CADASTRO_COMPLETO com o motivo. ' +
      orfaos.join(', ')
    ).toEqual([])
  })

  it('nenhuma excecao de SO_NO_CADASTRO_COMPLETO esta vencida', () => {
    const edicao = new Set(UPDATABLE_FIELDS as readonly string[])
    const criacao = chavesDeCriacao()
    const catalogo = new Set(doCatalogo())

    const vencidas = Object.keys(SO_NO_CADASTRO_COMPLETO)
      .filter((c) => !catalogo.has(c) || edicao.has(c) || criacao.has(c))
      .sort()

    expect(
      vencidas,
      'Excecao que deixou de ser verdade: o campo saiu do catalogo, ou passou ' +
      'a ser aceito. Tire da lista. ' + vencidas.join(', ')
    ).toEqual([])
  })
})
