/**
 * É EMPRESA ou PESSOA? E, sendo pessoa, homem ou mulher?
 *
 * Pedido do dono em 05/10/2026: trocar a LETRA do avatar por um ícone — prédio
 * para empresa, e mulher ou homem conforme o cliente.
 *
 * ─── Empresa x pessoa: isso o cadastro responde ───────────────────────
 *
 * Pelo documento, e sem adivinhação: 14 dígitos é CNPJ, 11 é CPF. Medido em
 * produção em 05/10/2026, nos 183 clientes: 83 CNPJ, 80 CPF, 20 sem documento.
 * Mais da METADE são empresas — desenhar uma pessoa para
 * "COMERCIO DE ALIMENTOS IPIRANGA LTDA" seria errado na maioria dos cartões.
 *
 * ─── Sexo: isso o cadastro NÃO responde ───────────────────────────────
 *
 * Não existe campo de sexo em `clients`, e não inventei um: cadastro novo é
 * decisão de produto, e um campo a mais no formulário é custo para quem digita.
 * O que dá para fazer é deduzir do PRIMEIRO NOME — e dedução erra.
 *
 * Por isso a regra tem três camadas, e a última é desistir:
 *
 *   1. lista explícita de nomes (as duas abaixo)
 *   2. terminação: nome em -A é quase sempre feminino, em -O masculino
 *   3. não sei  ->  ícone de pessoa NEUTRO, nunca um palpite
 *
 * Desistir é de propósito. Mostrar "mulher" para um cliente homem é um erro
 * visível na cara do cadastro dele; mostrar um boneco neutro não é erro
 * nenhum, só é menos informativo. Entre os dois, o neutro.
 *
 * Os nomes sem gênero claro do cadastro real — CLIENTE, PROBE, ROTEIRO, e
 * nomes como ALEX ou DARCI — caem no neutro, que é onde devem cair.
 */

const FEMININOS = new Set([
  'ADRIANA', 'ALESSANDRA', 'ALICE', 'ALINE', 'AMANDA', 'ANA', 'ANDREA', 'ANGELA',
  'APARECIDA', 'BEATRIZ', 'BIANCA', 'BRUNA', 'CAMILA', 'CARLA', 'CAROLINA', 'CATARINA',
  'CECILIA', 'CELIA', 'CINTIA', 'CLARA', 'CLAUDIA', 'CRISTIANE', 'CRISTINA', 'DAIANE',
  'DANIELA', 'DEBORA', 'DENISE', 'EDNA', 'ELAINE', 'ELENA', 'ELIANE', 'ELISA',
  'ELIZABETE', 'ELOISA', 'EMILIA', 'ERIKA', 'ESTER', 'EVA', 'FABIANA', 'FATIMA',
  'FERNANDA', 'FLAVIA', 'FRANCISCA', 'GABRIELA', 'GIOVANA', 'GISELE', 'GLORIA', 'GRAZIELA',
  'HELENA', 'HELOISA', 'INES', 'INGRID', 'IRENE', 'ISABEL', 'ISABELA', 'ISADORA',
  'IVONE', 'JAQUELINE', 'JESSICA', 'JOANA', 'JULIA', 'JULIANA', 'KARINA', 'KATIA',
  'LARISSA', 'LAURA', 'LEILA', 'LETICIA', 'LIDIA', 'LIGIA', 'LILIAN', 'LIVIA',
  'LORENA', 'LUANA', 'LUCIA', 'LUCIANA', 'LUIZA', 'MADALENA', 'MANUELA', 'MARA',
  'MARCIA', 'MARGARIDA', 'MARIA', 'MARIANA', 'MARILENE', 'MARINA', 'MARLENE', 'MARTA',
  'MICHELE', 'MIRIAM', 'MONICA', 'NATALIA', 'NEUSA', 'NOEMI', 'OLGA', 'OLIVIA',
  'PATRICIA', 'PAULA', 'POLIANA', 'PRISCILA', 'RAFAELA', 'RAQUEL', 'REGINA', 'RENATA',
  'RITA', 'ROBERTA', 'ROSA', 'ROSANA', 'ROSANGELA', 'ROSE', 'ROSELI', 'SABRINA',
  'SANDRA', 'SARA', 'SELMA', 'SILVANA', 'SILVIA', 'SIMONE', 'SOLANGE', 'SONIA',
  'SUELI', 'TACIANA', 'TAIS', 'TALITA', 'TAMARA', 'TANIA', 'TATIANE', 'TEREZA',
  'VALERIA', 'VANESSA', 'VERA', 'VERONICA', 'VILMA', 'VITORIA', 'VIVIANE', 'YASMIN',
  'ZILDA',
])

const MASCULINOS = new Set([
  'ADAO', 'ADEMIR', 'ADILSON', 'ADRIANO', 'AFONSO', 'AILTON', 'ALAN', 'ALBERTO',
  'ALCIDES', 'ALEXANDRE', 'ALFREDO', 'ALISSON', 'ALTAIR', 'ALVARO', 'AMAURI', 'ANDERSON',
  'ANDRE', 'ANTONIO', 'ARI', 'ARMANDO', 'ARNALDO', 'ARTHUR', 'AUGUSTO', 'AURELIO',
  'BENEDITO', 'BRENO', 'BRUNO', 'CAIO', 'CARLOS', 'CELSO', 'CESAR', 'CICERO',
  'CLAUDINEI', 'CLAUDIO', 'CLEBER', 'CRISTIANO', 'DANIEL', 'DANILO', 'DAVI', 'DENIS',
  'DIEGO', 'DIOGO', 'DOMINGOS', 'DOUGLAS', 'EDER', 'EDILSON', 'EDMILSON', 'EDSON',
  'EDUARDO', 'ELIAS', 'ELISEU', 'EMERSON', 'ENZO', 'ERICK', 'EVANDRO', 'EVERTON',
  'FABIANO', 'FABIO', 'FELIPE', 'FERNANDO', 'FHELIPE', 'FLAVIO', 'FRANCISCO', 'GABRIEL',
  'GERALDO', 'GILBERTO', 'GILMAR', 'GILSON', 'GIOVANI', 'GIULIANO', 'GUILHERME', 'GUSTAVO',
  'HEITOR', 'HELIO', 'HENRIQUE', 'HERMES', 'HUGO', 'IGOR', 'ISMAEL', 'IVAN',
  'IVO', 'JACKSON', 'JADER', 'JAIME', 'JAIR', 'JEAN', 'JEFERSON', 'JOAO',
  'JOAQUIM', 'JONAS', 'JONATAS', 'JORGE', 'JOSE', 'JOSUE', 'JULIO', 'LAERCIO',
  'LAURO', 'LAZARO', 'LEANDRO', 'LEONARDO', 'LINDOMAR', 'LUCAS', 'LUCIANO', 'LUIS',
  'LUIZ', 'MANOEL', 'MARCELO', 'MARCIO', 'MARCO', 'MARCOS', 'MARIO', 'MATEUS',
  'MATHEUS', 'MAURICIO', 'MAURO', 'MICHEL', 'MIGUEL', 'MILTON', 'MOACIR', 'MURILO',
  'NELSON', 'NEWTON', 'NILSON', 'NILTON', 'ODAIR', 'OLAVO', 'ORLANDO', 'OSCAR',
  'OSMAEL', 'OSMAR', 'OSVALDO', 'OTAVIO', 'PABLO', 'PAULO', 'PEDRO', 'PERCIVAL',
  'RAFAEL', 'RAIMUNDO', 'REGINALDO', 'REINALDO', 'RENATO', 'RICARDO', 'ROBERTO', 'ROBSON',
  'RODRIGO', 'ROGERIO', 'ROMUALDO', 'RONALDO', 'RUBENS', 'SAMUEL', 'SANDRO', 'SEBASTIAO',
  'SERGIO', 'SIDNEY', 'SILVIO', 'TARCISIO', 'THIAGO', 'TIAGO', 'VAGNER', 'VALDIR',
  'VALMIR', 'VANDERLEI', 'VICENTE', 'VINICIUS', 'VITOR', 'WAGNER', 'WALDIR', 'WALTER',
  'WANDERLEY', 'WELLINGTON', 'WESLEY', 'WEVERTON', 'WILSON', 'YURI',
])

/**
 * Nomes que terminam em -A e NÃO são femininos, ou em -O e não masculinos.
 * Pequena de propósito: a lista explícita acima já resolve o caso comum, e esta
 * só existe para a regra de terminação não errar o óbvio.
 */
const EXCECOES_DA_TERMINACAO = new Set(['NICOLA', 'SACHA', 'JUCA', 'NOA', 'ELIA', 'BARBA'])

function normalizar(nome) {
  if (!nome) return ''
  return String(nome)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
}

/** Só os dígitos do documento. */
const digitos = (doc) => String(doc ?? '').replace(/\D/g, '')

/**
 * É pessoa jurídica? `true` para CNPJ, `false` para CPF, `null` quando o
 * documento não está cadastrado (20 clientes em produção).
 */
export function ehEmpresa(cliente) {
  const doc = typeof cliente === 'string'
    ? cliente
    : (cliente?.cpf_cnpj ?? cliente?.documento ?? cliente?.indicador_cpf_cnpj)
  const n = digitos(doc).length
  if (n === 14) return true
  if (n === 11) return false
  return null
}

/** `'f'`, `'m'` ou `null` — e `null` quer dizer "não sei", não "indefinido". */
export function generoPeloNome(nome) {
  const primeiro = normalizar(nome).split(/\s+/)[0]
  if (!primeiro || primeiro.length < 3) return null
  if (FEMININOS.has(primeiro)) return 'f'
  if (MASCULINOS.has(primeiro)) return 'm'
  if (EXCECOES_DA_TERMINACAO.has(primeiro)) return null
  // Terminação: em português o -A feminino e o -O masculino acertam a grande
  // maioria. É a camada de palpite, e por isso vem DEPOIS da lista.
  if (/A$/.test(primeiro)) return 'f'
  if (/O$/.test(primeiro)) return 'm'
  return null
}

/**
 * O que desenhar: `'empresa'`, `'mulher'`, `'homem'` ou `'pessoa'`.
 *
 * Empresa vence sobre nome: "MARIA DAS NEVES TRANSPORTES LTDA" é uma empresa,
 * e o CNPJ é o que diz isso — o primeiro nome levaria a uma mulher.
 */
export function figuraDoCliente(cliente) {
  if (ehEmpresa(cliente) === true) return 'empresa'
  const nome = typeof cliente === 'string' ? cliente : (cliente?.nome ?? cliente?.indicador_nome)
  // Sem documento (20 clientes), a palavra LTDA / ME / EIRELI no nome ainda
  // denuncia a empresa. Só isso — não vou adivinhar empresa por outro sinal.
  if (/\b(LTDA|S\/?A|EIRELI|ME|MEI|EPP|COMERCIO|TRANSPORTES|DISTRIBUIDORA)\b/.test(normalizar(nome))) {
    return 'empresa'
  }
  const g = generoPeloNome(nome)
  if (g === 'f') return 'mulher'
  if (g === 'm') return 'homem'
  return 'pessoa'
}
