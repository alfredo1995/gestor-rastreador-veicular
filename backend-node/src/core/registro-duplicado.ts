/**
 * O que dizer quando o BANCO recusa uma duplicata.
 *
 * ─── Por que isto precisou existir ────────────────────────────────────
 * Em 27/08/2026 os indices unicos de identidade entraram (IMEI, placa,
 * CPF/CNPJ e o id do aparelho na plataforma). Antes deles a duplicata passava
 * em silencio; depois deles ela seria recusada — e o middleware de erro NAO
 * tratava violacao de unicidade.
 *
 * O resultado seria trocar um defeito por outro: quem cadastrasse a mesma
 * placa duas vezes receberia **"Estamos passando por uma instabilidade.
 * Aguarde alguns instantes ou acione o suporte tecnico."** — a mensagem de
 * erro nao previsto. A pessoa esperaria, tentaria de novo, receberia o mesmo,
 * e ligaria para o suporte por causa de um campo repetido.
 *
 * Uma restricao que o usuario nao entende e pior do que restricao nenhuma: ela
 * bloqueia sem ensinar.
 *
 * ─── COMO O PRISMA IDENTIFICA A RESTRICAO (e a armadilha) ─────────────
 * A primeira versao deste arquivo indexava as mensagens pelo NOME do indice
 * (`uk_vehicles_placa`). Nao funciona. Medido contra o PostgreSQL de
 * desenvolvimento, com o erro DE VERDADE:
 *
 *     meta.target = ["tenant_id",
 *                    "upper(regexp_replace(placa::text",
 *                    "'[^A-Za-z0-9]'::text",
 *                    "''::text",
 *                    "'g'::text))"]
 *
 * O Prisma nao manda o nome do indice: manda a DEFINICAO da expressao, quebrada
 * nas virgulas dela propria. Nenhuma dessas cinco partes e
 * `uk_vehicles_placa`, entao o catalogo por nome nunca casaria e toda violacao
 * cairia na frase generica.
 *
 * O que pegou isso foi o teste ter provocado a violacao REAL, inserindo duas
 * vezes no banco. Um teste alimentando `{ target: 'uk_vehicles_placa' }` a mao
 * passaria verde e embarcaria uma mensagem que ninguem jamais veria — a mesma
 * licao das guardas cegas deste projeto.
 *
 * Entao a deteccao e por TEXTO: junta o que veio e procura o nome da coluna
 * dentro. Funciona para os dois formatos, e para os dois bancos — no
 * MySQL/MariaDB o alvo e o nome da chave, e o nome da chave contem a coluna.
 *
 * ─── A FRASE SOBRE FORMATO NAO E ENFEITE ──────────────────────────────
 * Os indices comparam o valor NORMALIZADO: `ABC-1234` e `ABC1234` sao a mesma
 * placa, e `12.345.678/0001-00` e o mesmo CNPJ de `12345678000100`.
 *
 * Entao existe um caminho garantido de confusao: a pessoa digita `ABC-1234`,
 * recebe "ja existe", vai conferir a lista e encontra `ABC1234` — um texto
 * diferente do que ela digitou. Sem o aviso, a conclusao natural e que o
 * sistema errou.
 */

/**
 * Como reconhecer cada restricao, e o que dizer.
 *
 * A ORDEM IMPORTA: a busca para no primeiro `token` encontrado no texto do
 * alvo. Os mais especificos vem primeiro — `id_traccar` antes de `placa`
 * porque os dois indices vivem na mesma tabela, e `cpf_cnpj` antes de `email`
 * porque `clients` tem as duas colunas.
 */
const CATALOGO: Array<{ token: string; mensagem: string }> = [
  {
    // Este nao e erro de digitacao, e sim cadastro apontando para um aparelho
    // que ja pertence a outra placa — normalmente uma montagem nao desfeita.
    token: 'id_traccar',
    mensagem:
      'Este aparelho da plataforma ja esta vinculado a outro veiculo desta empresa. ' +
      'Desfaca a montagem anterior em Montar Veiculo antes de vincular aqui.',
  },
  {
    token: 'cpf_cnpj',
    mensagem:
      'Ja existe um cliente com este CPF/CNPJ nesta empresa. ' +
      'A comparacao usa so os digitos: com mascara ou sem, e o mesmo documento.',
  },
  {
    token: 'placa',
    mensagem:
      'Ja existe um veiculo com esta placa nesta empresa. ' +
      'A comparacao ignora hifen, ponto e maiuscula: ABC-1234 e ABC1234 sao a mesma placa.',
  },
  {
    token: 'imei',
    mensagem:
      'Ja existe um rastreador com este IMEI nesta empresa. ' +
      'A comparacao usa so os digitos, entao pontuacao nao cria um IMEI diferente.',
  },
  { token: 'iccid', mensagem: 'Já existe um chip com este ICCID.' },
  {
    // A frase sobre formato precisa estar aqui: o indice compara so os
    // digitos, entao quem digita "(11) 98755-2412" e recebe "ja existe" vai
    // procurar esse texto na lista, encontrar `5511987552412`, e concluir que
    // o sistema errou.
    token: 'linha',
    mensagem:
      'Ja existe um chip com esta linha nesta empresa. ' +
      'A comparacao usa so os digitos: com mascara ou sem, e o mesmo numero.',
  },
  { token: 'device_id', mensagem: 'Este rastreador já tem um chip vinculado.' },
  { token: 'email', mensagem: 'Já existe um registro com este e-mail.' },
]

/**
 * O texto do alvo, venha ele como for.
 *
 * PostgreSQL manda um array com a definicao da expressao quebrada nas
 * virgulas; MySQL/MariaDB manda o nome da chave, ou a lista de colunas.
 * Tratar so um dos formatos faria a mensagem certa aparecer num banco e sumir
 * no outro — e este projeto roda os dois.
 *
 * Exportada porque o teste afirma sobre ela: sem enxergar o texto extraido,
 * "a mensagem esta certa" e indistinguivel de "caiu no galho generico".
 */
export function textoDoAlvo(e: unknown): string {
  if (typeof e !== 'object' || e === null || !('meta' in e)) return ''
  const meta = (e as { meta?: unknown }).meta
  if (typeof meta !== 'object' || meta === null) return ''

  const alvo = (meta as { target?: unknown }).target
  if (typeof alvo === 'string') return alvo
  if (Array.isArray(alvo)) return alvo.filter((c) => typeof c === 'string').join(',')
  return ''
}

/**
 * A mensagem para uma violacao de unicidade.
 *
 * O ultimo galho e generico de proposito, e diz o que sabe: uma restricao que
 * o catalogo nao conhece ainda e melhor anunciada como "ja existe" do que como
 * instabilidade do sistema. O texto do alvo sai junto para quem for investigar
 * — sem ele, uma restricao nova viraria uma reclamacao sem pista.
 */
export function mensagemDeDuplicado(e: unknown): string {
  const texto = textoDoAlvo(e)
  if (!texto) return 'Ja existe um registro com este valor.'

  for (const { token, mensagem } of CATALOGO) {
    if (texto.includes(token)) return mensagem
  }

  // `tenant_id` participa de todo indice composto e nunca e o campo que a
  // pessoa repetiu; anuncia-lo sozinho seria apontar para o lado errado.
  const resto = texto.split(',').map((p) => p.trim()).filter((p) => p && p !== 'tenant_id')
  return resto.length
    ? `Ja existe um registro com este valor (restricao ${resto.join(', ')}).`
    : 'Ja existe um registro com este valor.'
}
