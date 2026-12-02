/**
 * O QUE O CADASTRO DE EMPRESA ACEITA — UM LUGAR SO.
 *
 * Este arquivo existe porque o mesmo campo vivia em TRES copias: este schema,
 * a interface `CreateTenantInput` do service, e o bloco `tenantData` que grava.
 * Bastava esquecer uma para o campo ser aceito e nao gravado, ou digitado e
 * descartado — e foi o que aconteceu duas vezes: `bairro`/`cep` primeiro,
 * `site`/`dns_rastor` depois, achados em 03/09/2026 pelo dono cadastrando a
 * primeira empresa pela tela.
 *
 * Agora o tipo do service SAI daqui (`z.infer`), entao restam duas copias e o
 * compilador acusa a divergencia. A terceira (o `tenantData`) e coberta por
 * `tenants.campos.test.ts`, que le o codigo do `create`.
 *
 * Fica separado do controller para o service poder importar sem ciclo: o
 * controller ja importa o service.
 */
import { z } from 'zod'
import { campoDeSenha } from '../../core/senha.js'
import { MODULOS } from '../precos/precos.catalogo.js'

/**
 * OS MODULOS QUE A EMPRESA JA CONTRATA NO PRIMEIRO DIA.
 *
 * O cadastro terminava no plano da plataforma, e os modulos (NF-e, Cobranca,
 * Captura de Notas, Consulta de Placa, WhatsApp, SMS) so podiam ser
 * contratados DEPOIS, noutra tela. Quem cadastra a empresa vendeu o pacote
 * inteiro na mesma conversa — separar as duas coisas obriga a lembrar de
 * voltar, e o que nao se lembra nao e cobrado.
 *
 * A chave sai do CATALOGO (`precos.catalogo.ts`), e nao de uma lista escrita
 * aqui: modulo novo passa a ser aceito sem ninguem editar dois lugares, e
 * modulo que sair deixa de ser aceito em vez de virar assinatura de algo que
 * nao existe.
 *
 * `pacote_id` nulo NAO e "nao contratar" — e contratar no AVULSO, que e como
 * `POST /admin/assinaturas` ja trata. Quem nao quer o modulo simplesmente nao
 * manda a entrada.
 */
const CHAVES_DE_MODULO = MODULOS.map((m) => m.chave) as [string, ...string[]]

const moduloContratado = z.object({
  modulo: z.enum(CHAVES_DE_MODULO),
  pacote_id: z.coerce.number().int().positive().nullable().optional(),
  valor_negociado: z.coerce.number().min(0).max(99999999).nullable().optional(),
})

/**
 * `<select>` VAZIO MANDA STRING VAZIA, e `z.coerce.number()` a converte para
 * ZERO — que passa por `min(0)` e reprova em `min(1)`. Nos dois casos o valor
 * e uma invencao: ninguem escolheu nada.
 *
 * O `preprocess` transforma '' (e o `undefined` de campo ausente) em nulo
 * ANTES da regra, entao "nao informado" atravessa intacto; o resto vira numero
 * de verdade (o <select> manda '15', nao 15) e continua sendo conferido —
 * texto que nao e numero vira NaN, que `z.number()` recusa.
 */
const numeroDeSelecao = (regra: z.ZodNumber) =>
  z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? null : Number(v)),
    regra.nullable(),
  ).optional()

export const createSchema = z.object({
  empresa_nome: z.string().min(1).max(255),
  nome_fantasia: z.string().max(255).optional().nullable(),
  cnpj: z.string().min(1).max(20),
  email: z.string().email().max(255),
  telefone: z.string().max(20).optional().nullable(),
  endereco: z.string().max(255).optional().nullable(),
  // `numero` e `complemento` sao o TERCEIRO caso do mesmo defeito, e o mais
  // caro: as colunas existem desde 21/08/2026 e faltavam na tela, no schema, no
  // `tenantData` e em `UPDATABLE_FIELDS` ao mesmo tempo — entao a guarda, que
  // compara criacao com edicao, ficava verde sobre os dois lados errados.
  // Logradouro sem numero nao identifica imovel nenhum, e e esse endereco que
  // sai no preambulo do contrato assinado e no prestador da nota fiscal.
  // Achado em 12/09/2026 pelo dono, cadastrando empresa pela tela.
  numero: z.string().max(20).optional().nullable(),
  complemento: z.string().max(100).optional().nullable(),
  // bairro e cep existem no banco e na edicao, e faltavam AQUI: quem cadastrava
  // a empresa preenchendo os dois via API os perdia em silencio, com resposta
  // 200, e so descobria abrindo o cadastro depois.
  bairro: z.string().max(255).optional().nullable(),
  cep: z.string().max(10).optional().nullable(),
  cidade: z.string().max(100).optional().nullable(),
  estado: z.string().max(2).optional().nullable(),
  // `site` e `dns_rastor` sao o MESMO defeito de `bairro` e `cep` acima, e o
  // comentario deles ja estava aqui: a tela de Nova Empresa pede os dois, o
  // banco tem as colunas, a EDICAO grava — e a criacao os descartava em
  // silencio, porque `z.object` remove chave que nao esta no schema. Resposta
  // 200, campo vazio, e ninguem sabe por que. Achado em 03/09/2026 pelo dono,
  // ao cadastrar a primeira empresa pela tela.
  site: z.string().max(255).optional().nullable(),
  dns_rastor: z.string().max(255).optional().nullable(),
  plano: z.string().max(50).optional().nullable(),
  platform_plan_id: z.coerce.number().int().positive().optional().nullable(),
  modo_operacao: z.enum(['manual', 'api']).optional().nullable(),
  /**
   * COMO A PLATAFORMA COBRA ESTA EMPRESA — o combinado que vinha na ficha de
   * papel do contratante e nao tinha onde morar (28/09/2026, DRIVE
   * RASTREAMENTO).
   *
   * `faturamento_dia` NAO e `dia_vencimento_padrao` de `tenant_parametros`:
   * aquele e o dia em que a empresa cobra os CLIENTES dela. Mesma palavra,
   * pontas opostas do negocio.
   *
   * `faturamento_emite_nota` e 1/0 e nao booleano por causa da coluna, que
   * segue `api_verify_tls` (SMALLINT nos dois bancos). Ausente = nao
   * combinado, e e diferente de 0 ("combinado que NAO emite").
   */
  faturamento_dia: numeroDeSelecao(z.number().int().min(1).max(31)),
  faturamento_emite_nota: numeroDeSelecao(z.number().int().min(0).max(1)),
  api_plataforma: z.string().optional().nullable(),
  api_url: z.string().optional().nullable(),
  api_porta: z.string().optional().nullable(),
  api_email: z.string().optional().nullable(),
  api_senha: z.string().optional().nullable(),
  api_token: z.string().optional().nullable(),
  api_verify_tls: z.coerce.number().int().min(0).max(1).optional().nullable(),
  /**
   * Opcional de proposito: cadastro sem modulo nenhum continua valendo, que e
   * o caso de quem so quer a plataforma de rastreamento.
   */
  modulos: z.array(moduloContratado).max(MODULOS.length).optional(),
  admin_nome: z.string().min(1).max(255),
  admin_email: z.string().email().max(255),
  admin_senha: campoDeSenha(),
})
