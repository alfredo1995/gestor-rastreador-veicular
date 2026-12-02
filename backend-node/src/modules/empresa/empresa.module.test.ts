import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, CREDENCIAIS, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { isEncrypted } from '../../core/crypto.js'
import { CAMPOS, CAMPO_POR_CHAVE } from './empresa.catalogo.js'
import { parametros, variaveisDaEmpresa } from './empresa.parametros.js'

/**
 * Cadastro da Empresa — a base central de parametrizacao.
 *
 * Este modulo nasceu de um defeito silencioso: a MESMA empresa estava gravada
 * em duas tabelas, a tela gravava numa e a geracao de contrato lia da outra.
 * Corrigir o CNPJ na tela nao mudava o CNPJ do contrato, e nada avisava.
 *
 * Os testes abaixo cobrem, nesta ordem, as coisas que fazem esse defeito
 * voltar:
 *
 *   1. duas chaves iguais em destinos diferentes (a causa original);
 *   2. o contrato deixar de ler do cadastro;
 *   3. segredo apagado por salvar outro campo;
 *   4. o admin do tenant gravando campo que so o super_admin deveria;
 *   5. um tenant lendo o cadastro do outro.
 */

let api: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho

/** Todas as chaves que o catalogo servido pela API expoe. */
function chavesDoCatalogo(grupos: Array<{ campos: Array<{ chave: string }> }>): string[] {
  const saida: string[] = []
  for (const grupo of grupos) for (const campo of grupo.campos) saida.push(campo.chave)
  return saida
}

/** Restaura ao final o que os testes alteram no tenant do seed. */
let originalTenant: Record<string, unknown> | null = null

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
  const t = await prisma.tenants.findUnique({ where: { id: BigInt(tenantA) } })
  originalTenant = t as unknown as Record<string, unknown>
})

afterAll(async () => {
  if (originalTenant) {
    await prisma.tenants.update({
      where: { id: BigInt(tenantA) },
      data: {
        inscricao_estadual: (originalTenant.inscricao_estadual as string) ?? null,
        inscricao_municipal: (originalTenant.inscricao_municipal as string) ?? null,
        responsavel: (originalTenant.responsavel as string) ?? null,
        cnae: (originalTenant.cnae as string) ?? null,
        telefone: (originalTenant.telefone as string) ?? null,
      },
    })
  }
  await prisma.tenant_parametros.deleteMany({ where: { tenant_id: BigInt(tenantA) } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

// ────────────────────────────────────────────────────────────

describe('catalogo', () => {
  /**
   * A checagem de chave repetida vive no proprio catalogo e lanca na carga do
   * modulo. Este teste existe para que ela nao seja removida por parecer
   * defensiva demais: e exatamente a duplicidade que ela impede
   * (`empresa_nome` em `tenants` E em `tenant_settings`) que gerou o defeito.
   */
  it('nao admite a mesma chave em dois destinos', () => {
    const vistas = new Set<string>()
    for (const campo of CAMPOS) {
      expect(vistas.has(campo.chave), `chave repetida: ${campo.chave}`).toBe(false)
      vistas.add(campo.chave)
    }
  })

  it('todo campo de selecao declara opcoes', () => {
    for (const campo of CAMPOS) {
      if (campo.tipo !== 'selecao') continue
      expect(campo.opcoes?.length, `${campo.chave} sem opcoes`).toBeGreaterThan(0)
    }
  })

  it('padrao de campo de selecao esta entre as opcoes', () => {
    for (const campo of CAMPOS) {
      if (campo.tipo !== 'selecao' || campo.padrao === undefined) continue
      const valores = (campo.opcoes ?? []).map((o) => o.valor)
      expect(valores, `${campo.chave}: padrao "${campo.padrao}" fora das opcoes`).toContain(campo.padrao)
    }
  })

  /**
   * Campo com padrao nunca "falta" — ele sempre tem valor. Marcar um assim
   * como exigido por um modulo criaria uma pendencia que a tela mostra e o
   * operador nao consegue resolver preenchendo nada.
   */
  it('campo exigido por modulo nao tem padrao', () => {
    for (const campo of CAMPOS) {
      if (!campo.exigidoPor?.length) continue
      expect(campo.padrao, `${campo.chave} e exigido e tem padrao`).toBeUndefined()
    }
  })

  it('a API devolve o catalogo que a tela usa para se desenhar', async () => {
    const r = await api.get('/api/empresa/catalogo')
    expect(r.status).toBe(200)
    const grupos = r.json.data.grupos
    expect(Array.isArray(grupos)).toBe(true)
    expect(chavesDoCatalogo(grupos).length).toBe(CAMPOS.length)
  })
})

// ────────────────────────────────────────────────────────────

describe('leitura do cadastro', () => {
  it('devolve valores, prontidao e o que esta em padrao', async () => {
    const r = await api.get('/api/empresa')
    expect(r.status).toBe(200)
    const d = r.json.data
    expect(d.tenant_id).toBe(tenantA)
    expect(d.valores).toBeTypeOf('object')
    expect(Array.isArray(d.prontidao)).toBe(true)
    expect(Array.isArray(d.usando_padrao)).toBe(true)
  })

  /**
   * O padrao aplicado na leitura e o MESMO que o codigo usa na conta. Antes,
   * `invoices.calculate` trazia `?? 2` e `?? 1` escritos dentro da funcao: a
   * tela mostrava multa e juros em branco e a fatura saia com 2% assim mesmo.
   */
  it('campo em branco volta com o padrao do catalogo, marcado como padrao', async () => {
    const r = await api.get('/api/empresa')
    const d = r.json.data
    for (const chave of d.usando_padrao) {
      const campo = CAMPO_POR_CHAVE.get(chave)!
      expect(d.valores[chave], `${chave} marcado como padrao mas com outro valor`).toEqual(campo.padrao)
    }
  })

  it('o padrao da leitura e o mesmo que o codigo consome', async () => {
    const r = await api.get('/api/empresa')
    const doHttp = r.json.data.valores.multa_atraso
    const doCodigo = (await parametros(tenantA, ['multa_atraso'])).multa_atraso
    expect(Number(doCodigo)).toBe(Number(doHttp))
  })

  it('segredo nunca volta em texto claro', async () => {
    const r = await api.get('/api/empresa')
    for (const campo of CAMPOS) {
      if (campo.tipo !== 'segredo') continue
      expect(r.json.data.valores[campo.chave], `${campo.chave} voltou preenchido`).toBe('')
      expect(r.json.data.segredos_definidos).toHaveProperty(campo.chave)
    }
  })
})

// ────────────────────────────────────────────────────────────

describe('gravacao', () => {
  it('grava campo de tenants e le de volta', async () => {
    const r = await api.put('/api/empresa', { inscricao_estadual: '123456789' })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const lido = await api.get('/api/empresa')
    expect(lido.json.data.valores.inscricao_estadual).toBe('123456789')
  })

  it('grava parametro sem coluna propria (JSON por grupo)', async () => {
    const r = await api.put('/api/empresa', { vigencia_meses: 24, foro_comarca: 'Presidente Prudente' })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const lido = await api.get('/api/empresa')
    expect(lido.json.data.valores.vigencia_meses).toBe(24)
    // Volta em caixa alta porque a padronizacao e do servidor, nao da tela —
    // ver o bloco "caixa do texto" no fim deste arquivo.
    expect(lido.json.data.valores.foro_comarca).toBe('PRESIDENTE PRUDENTE')
  })

  /**
   * A tela envia so a aba aberta. Se a gravacao substituisse o JSON do grupo
   * em vez de mesclar, salvar o foro apagaria a vigencia — e o contrato
   * seguinte sairia com o padrao sem ninguem ter mexido nele.
   */
  it('gravar um parametro nao apaga os outros do mesmo grupo', async () => {
    await api.put('/api/empresa', { vigencia_meses: 36 })
    await api.put('/api/empresa', { aviso_previo_dias: 15 })
    const lido = await api.get('/api/empresa')
    expect(lido.json.data.valores.vigencia_meses).toBe(36)
    expect(lido.json.data.valores.aviso_previo_dias).toBe(15)
  })

  it('recusa chave que nao existe no catalogo', async () => {
    const r = await api.put('/api/empresa', { campo_que_nao_existe: 'x' })
    expect(r.status).toBe(422)
  })

  it('recusa valor fora da faixa declarada', async () => {
    const r = await api.put('/api/empresa', { dia_vencimento_padrao: 45 })
    expect(r.status).toBe(422)
  })

  it('recusa opcao fora da lista', async () => {
    const r = await api.put('/api/empresa', { regime_tributario: 'inventado' })
    expect(r.status).toBe(422)
  })

  it('a mensagem diz quantos campos foram salvos', async () => {
    const r = await api.put('/api/empresa', { responsavel: 'FULANO DE TAL', cnae: '8020001' })
    expect(r.status).toBe(200)
    expect(r.json.message).toContain('2')
  })
})

// ────────────────────────────────────────────────────────────

describe('segredos', () => {
  /**
   * Este e o defeito que ja aconteceu na tela antiga de empresas: a leitura
   * nao devolve o segredo, a tela devolve string vazia nele ao salvar
   * qualquer outra coisa, e a gravacao interpretava vazio como "apague".
   * Editar o telefone da empresa derrubava a sincronizacao com a plataforma.
   */
  it('segredo em branco nao apaga o que ja estava gravado', async () => {
    await prisma.tenants.update({
      where: { id: BigInt(tenantA) },
      data: { api_senha: 'ENC:qualquer-coisa-cifrada' },
    })
    const r = await api.put('/api/empresa', { telefone: '(18) 3908-1457', api_senha: '' })
    expect(r.status).toBe(200)
    const t = await prisma.tenants.findUnique({ where: { id: BigInt(tenantA) }, select: { api_senha: true } })
    expect(t?.api_senha, 'a senha da plataforma foi apagada ao salvar o telefone').toBe('ENC:qualquer-coisa-cifrada')
  })

  it('segredo novo entra cifrado no banco', async () => {
    const superApi = await subirApi()
    await superApi.autenticar(CREDENCIAIS.super)
    const claro = 'senha-em-texto-claro-987'
    const r = await superApi.put(`/api/admin/empresa/${tenantA}`, { api_senha: claro })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    const t = await prisma.tenants.findUnique({ where: { id: BigInt(tenantA) }, select: { api_senha: true } })
    expect(t?.api_senha).not.toBe(claro)
    expect(isEncrypted(t?.api_senha ?? '')).toBe(true)
    await superApi.encerrar()
  })
})

// ────────────────────────────────────────────────────────────

describe('quem pode alterar o que', () => {
  /**
   * Credencial da plataforma e plano contratado sao do dono do RASTOR, nao da
   * empresa que o usa. O admin do tenant enxerga (para saber como esta
   * configurado) mas nao grava.
   */
  it('admin do tenant nao grava campo restrito', async () => {
    const r = await api.put('/api/empresa', { api_url: 'https://servidor-do-invasor.invalido' })
    expect(r.status).toBe(403)
    const t = await prisma.tenants.findUnique({ where: { id: BigInt(tenantA) }, select: { api_url: true } })
    expect(t?.api_url).not.toBe('https://servidor-do-invasor.invalido')
  })

  it('campo restrito enviado junto de campo livre e recusado, o livre e salvo', async () => {
    const r = await api.put('/api/empresa', { cnae: '8020002', modo_operacao: 'manual' })
    expect(r.status).toBe(200)
    expect(r.json.data.recusados).toContain('modo_operacao')
    expect(r.json.data.gravados).toContain('cnae')
  })

  it('o catalogo marca o campo restrito como nao editavel para o admin', async () => {
    const r = await api.get('/api/empresa/catalogo')
    const plataforma = r.json.data.grupos.find((g: any) => g.chave === 'plataforma')
    expect(plataforma.editavel).toBe(false)
    expect(plataforma.campos.every((c: any) => c.editavel === false)).toBe(true)
  })

  it('super_admin grava campo restrito', async () => {
    const superApi = await subirApi()
    await superApi.autenticar(CREDENCIAIS.super)
    const r = await superApi.put(`/api/admin/empresa/${tenantA}`, { modo_operacao: 'manual' })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    expect(r.json.data.gravados).toContain('modo_operacao')
    await superApi.encerrar()
  })
})

// ────────────────────────────────────────────────────────────

describe('isolamento entre empresas', () => {
  it('o token de uma empresa nao alcanca o cadastro da outra', async () => {
    const intruso = await subirApi()
    await intruso.autenticar({ email: vizinho.email, senha: vizinho.senha })

    // A rota do tenant nao aceita id: ela usa o tenant do token.
    const r = await intruso.get('/api/empresa')
    expect(r.status).toBe(200)
    expect(r.json.data.tenant_id).toBe(Number(vizinho.tenantId))

    // A rota que aceita id exige super_admin.
    const alvo = await intruso.get(`/api/admin/empresa/${tenantA}`)
    expect(alvo.status, 'admin de outra empresa alcancou /admin/empresa').toBe(403)
    await intruso.encerrar()
  })

  it('gravar numa empresa nao altera a outra', async () => {
    const intruso = await subirApi()
    await intruso.autenticar({ email: vizinho.email, senha: vizinho.senha })
    await intruso.put('/api/empresa', { cnae: '9999999' })
    await intruso.encerrar()

    const t = await prisma.tenants.findUnique({ where: { id: BigInt(tenantA) }, select: { cnae: true } })
    expect(t?.cnae).not.toBe('9999999')
  })

  it('sem token, nao ha cadastro', async () => {
    const r = await api.get('/api/empresa', { token: null })
    expect(r.status).toBe(401)
  })
})

// ────────────────────────────────────────────────────────────

describe('o contrato le do cadastro', () => {
  /**
   * A garantia central deste modulo. Antes, a geracao de contrato conhecia da
   * empresa DOIS campos (`tenants.empresa_nome` e `tenants.cnpj`) e a tela de
   * Configuracoes gravava em `tenant_settings.empresa_*` — outra tabela.
   * Corrigir a inscricao estadual na tela nao chegava ao documento.
   */
  it('o que se grava no cadastro aparece nas variaveis do contrato', async () => {
    await api.put('/api/empresa', { inscricao_estadual: 'IE-DO-TESTE-42', responsavel: 'MARIA RESPONSAVEL' })
    const vars = await variaveisDaEmpresa(tenantA)
    expect(vars['{empresa_ie}']).toBe('IE-DO-TESTE-42')
    expect(vars['{empresa_responsavel}']).toBe('MARIA RESPONSAVEL')
  })

  it('foro em branco cai na cidade da empresa, e nao em vazio', async () => {
    await prisma.tenant_parametros.deleteMany({ where: { tenant_id: BigInt(tenantA), grupo: 'contratos' } })
    const t = await prisma.tenants.findUnique({ where: { id: BigInt(tenantA) }, select: { cidade: true } })
    const vars = await variaveisDaEmpresa(tenantA)
    if (t?.cidade) expect(vars['{foro}']).toBe(t.cidade)
  })

  it('toda variavel de empresa sai preenchida ou vazia, nunca "undefined"', async () => {
    const vars = await variaveisDaEmpresa(tenantA)
    for (const [chave, valor] of Object.entries(vars)) {
      expect(typeof valor, `${chave} nao e texto`).toBe('string')
      expect(valor, `${chave} saiu como "undefined"`).not.toContain('undefined')
    }
  })
})

// ────────────────────────────────────────────────────────────

describe('parametro consumido pelo codigo', () => {
  it('parametro fora do catalogo quebra na hora, e nao em producao', async () => {
    await expect(parametros(tenantA, ['nao_existe_no_catalogo'])).rejects.toThrow(/catalogo/i)
  })

  it('o valor gravado vence o padrao', async () => {
    await api.put('/api/empresa', { validade_link_assinatura_dias: 7 })
    const p = await parametros(tenantA, ['validade_link_assinatura_dias'])
    expect(p.validade_link_assinatura_dias).toBe(7)
  })

  it('booleano de coluna SmallInt volta como booleano', async () => {
    const p = await parametros(tenantA, ['bot_whatsapp_ativo'])
    expect(typeof p.bot_whatsapp_ativo).toBe('boolean')
  })
})

// ────────────────────────────────────────────────────────────

describe('o banco nao e a ultima linha de defesa', () => {
  /**
   * `tenants.empresa_nome` e NOT NULL. Sem a guarda no servico, apagar o campo
   * estoura a constraint dentro da transacao e chega ao operador como "erro
   * interno do servidor", sem dizer qual campo causou.
   */
  it('apagar campo NOT NULL devolve 422 dizendo qual e', async () => {
    const r = await api.put('/api/empresa', { empresa_nome: '' })
    expect(r.status).toBe(422)
    expect(r.texto.toLowerCase()).toContain('raz')
  })

  /** `tenants.cnpj` e UNIQUE — o choque precisa virar mensagem, nao 500. */
  it('CNPJ de outra empresa devolve 422, e nao erro interno', async () => {
    const outro = await prisma.tenants.findUnique({
      where: { id: vizinho.tenantId }, select: { cnpj: true },
    })
    const r = await api.put('/api/empresa', { cnpj: outro!.cnpj })
    expect(r.status, `devolveu ${r.status}: ${r.texto.slice(0, 160)}`).toBe(422)
    expect(r.texto).toContain('CNPJ')
  })

  it('o proprio CNPJ pode ser regravado sem falso conflito', async () => {
    const meu = await prisma.tenants.findUnique({
      where: { id: BigInt(tenantA) }, select: { cnpj: true },
    })
    const r = await api.put('/api/empresa', { cnpj: meu!.cnpj })
    expect(r.status, r.texto.slice(0, 160)).toBe(200)
  })
})

// ────────────────────────────────────────────────────────────

/**
 * Caixa do texto — a padronizacao e do SERVIDOR.
 *
 * O painel inteiro grava texto em maiusculas sem acento (`aplicarCaixa`, em
 * CrudPage.jsx), e este cadastro era o unico de fora: a mesma aba de Endereco
 * mostrava "JARDIM ORIENTAL" ao lado de "Rua dos Jequitibas" e "São Paulo",
 * conforme quem digitou e conforme o campo ter vindo de busca automatica.
 *
 * Os testes abaixo guardam as DUAS metades da regra, e a segunda e a que
 * importa: caixa alta em campo que o computador le nao padroniza nada, quebra.
 * `America/Sao_Paulo` em maiusculas nao e fuso horario nenhum.
 */
describe('caixa do texto', () => {
  it('texto livre volta em caixa alta, sem acento', async () => {
    const r = await api.put('/api/empresa', { bairro: 'Jardim São José', cidade: 'São Paulo' })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const lido = await api.get('/api/empresa')
    expect(lido.json.data.valores.bairro).toBe('JARDIM SAO JOSE')
    expect(lido.json.data.valores.cidade).toBe('SAO PAULO')
  })

  it('campo que o computador le nao e mexido', async () => {
    const r = await api.put('/api/empresa', { timezone: 'America/Sao_Paulo' })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const lido = await api.get('/api/empresa')
    expect(lido.json.data.valores.timezone).toBe('America/Sao_Paulo')
  })

  /**
   * A tela nao decide sozinha o que e maiusculo: ela le `caixa` do catalogo.
   * Sem este campo na resposta, ela teria que deduzir do tipo — e deduzir
   * "texto, entao maiusculo" e exatamente o que quebraria dominio e URL.
   */
  it('o catalogo entrega a caixa resolvida de cada campo', async () => {
    const r = await api.get('/api/empresa/catalogo')
    const campos = r.json.data.grupos.flatMap((g: { campos: Array<Record<string, unknown>> }) => g.campos)
    const porChave = new Map(campos.map((c: Record<string, unknown>) => [c.chave as string, c]))
    expect(campos.every((c: Record<string, unknown>) => c.caixa === 'alta' || c.caixa === 'livre')).toBe(true)
    expect(porChave.get('cidade')?.caixa).toBe('alta')
    expect(porChave.get('dns_rastor')?.caixa).toBe('livre')
    expect(porChave.get('email_financeiro')?.caixa).toBe('livre')
    expect(porChave.get('texto_contrato')?.caixa).toBe('livre')
  })
})
