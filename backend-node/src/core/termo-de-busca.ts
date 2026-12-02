/**
 * O TEXTO QUE A PESSOA DIGITA NUMA BARRA DE PESQUISA — e como ele encontra o
 * que esta gravado.
 *
 * ─── Por que existe um arquivo so para isto ───────────────────────────
 *
 * Tres consultas usam isto hoje: a busca da Agenda (ordens de servico e
 * compromissos do funil) e a listagem de Ordens de Servico. Todas sao SQL cru.
 * Se cada uma montasse o seu
 * "contem este texto", bastaria uma esquecer o acento ou o telefone com
 * mascara para a mesma palavra achar numa lista e nao achar na outra — e a
 * pessoa concluiria que o compromisso "sumiu". Mesma familia da memoria
 * `guarda-entre-duas-copias-fica-verde`.
 *
 * ─── Tres armadilhas reais, e o que cada uma exige ────────────────────
 *
 * 1. MAIUSCULAS. O cadastro grava em maiusculas (`caixaDoPainel`) e gente
 *    digita em minusculas. No PostgreSQL `LIKE` compara literalmente, entao
 *    "isabela" nao acha "ISABELA" — o mesmo corte de 19/08/2026 que
 *    `core/busca.ts` documenta para o Prisma. Aqui a resposta e `ILIKE`.
 *
 * 2. ACENTO. "jose" nao acha "JOSÉ", e quem digita rapido nao acentua. O
 *    `unaccent` do PostgreSQL e uma EXTENSAO (pode nao estar instalada no
 *    banco do cliente), entao a dobra e feita com `translate`, que e SQL
 *    padrao e nao depende de nada. Os DOIS lados precisam ser dobrados: so
 *    tirar o acento da coluna faria "JOSÉ" digitado parar de achar
 *    `JOSE` — e e por isso que `normalizar` existe. Ver
 *    [[normalizar-sem-tirar-o-acento-primeiro]].
 *
 * 3. MASCARA. O telefone esta gravado "(43) 99988-7766" e a pessoa digita
 *    "43999887766" (foi o que ela copiou do WhatsApp). `LIKE` sobre o texto
 *    com mascara nao acha. Por isso telefone e documento sao comparados em
 *    DIGITOS dos dois lados.
 */
import type { Prisma } from '@prisma/client'
import { sql, join, raw } from '../config/database.js'
import { ehPostgres } from '../config/dialeto.js'

/** As letras acentuadas que aparecem em nome, endereco e cidade no Brasil. */
const COM_ACENTO = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ'
const SEM_ACENTO = 'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'

/**
 * O termo do jeito que a consulta vai compara-lo: sem acento e sem espaco
 * sobrando. NAO vai para maiusculas — quem cuida disso e o `ILIKE`.
 */
export function normalizarTermo(bruto: string): string {
  // `\p{Diacritic}` em vez da faixa de combinantes escrita a mao: os sinais
  // de acento isolados sao INVISIVEIS num editor, e a linha ficaria com cara
  // de `/[-]/g` — uma limpeza futura a apagaria sem ver o que ela faz.
  return bruto.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim()
}

/** Os digitos do termo, para casar telefone e documento com mascara. */
export function digitosDoTermo(bruto: string): string {
  return bruto.replace(/\D/g, '')
}

/** `%termo%`, com os curingas do proprio termo escapados.
 *
 *  Sem isto, digitar `%` devolveria a agenda inteira e `_` casaria qualquer
 *  letra — nao e falha de seguranca (o valor viaja como parametro), mas e um
 *  resultado que a pessoa nao pediu e nao consegue explicar. */
function curinga(termo: string): string {
  return `%${termo.replace(/[!%_]/g, (c) => `!${c}`)}%`
}

/** O operador de "contem", insensivel a maiusculas no banco ativo. */
function contemNoBanco(): Prisma.Sql {
  return raw(ehPostgres ? 'ILIKE' : 'LIKE')
}

/**
 * A coluna sem acento. No MariaDB a collation `_ai_ci` ja ignora acento
 * sozinha, entao la a coluna vai crua — chamar `translate` seria erro de
 * sintaxe, a funcao nao existe nesse banco.
 */
function semAcento(coluna: string): Prisma.Sql {
  if (!/^[a-z_]+\.[a-z_]+$/.test(coluna)) throw new Error(`coluna invalida na busca: ${coluna}`)
  return ehPostgres
    ? sql`translate(${raw(coluna)}, ${COM_ACENTO}, ${SEM_ACENTO})`
    : raw(coluna)
}

/** So os digitos da coluna, para comparar com `digitosDoTermo`. */
function soDigitos(coluna: string): Prisma.Sql {
  if (!/^[a-z_]+\.[a-z_]+$/.test(coluna)) throw new Error(`coluna invalida na busca: ${coluna}`)
  return raw(ehPostgres
    ? `regexp_replace(${coluna}, '[^0-9]', '', 'g')`
    : `REGEXP_REPLACE(${coluna}, '[^0-9]', '')`)
}

export interface CamposDaBusca {
  /** Colunas de texto (`tabela.coluna`) onde o termo e procurado. */
  texto: string[]
  /** Colunas que guardam numero com mascara: telefone, whatsapp, documento. */
  digitos?: string[]
}

/**
 * A pessoa digitou um NUMERO, e nao palavras?
 *
 * ─── O defeito, medido na tela em 08/10/2026 ──────────────────────────
 *
 * Procurar `43999887766` em Ordens de Servico achava 8 ordens. Procurar
 * `(43) 99988-7766` — o MESMO telefone, copiado da ficha do cliente, que e
 * onde ele esta escrito assim — nao achava nenhuma.
 *
 * A causa: a busca quebra o termo em palavras e exige todas. `(43)` virava
 * uma palavra com dois digitos, abaixo do piso de tres, entao ela nao era
 * comparada por digitos; sobrava a comparacao de TEXTO, que procurava o
 * literal "(43)" dentro do nome e da placa. Nunca casava, e um `AND` com uma
 * parte falsa derruba o resto.
 *
 * Isso e pior que nao achar: achar SEM a mascara e nao achar COM ela ensina
 * que a busca e capricho, e e o tipo de coisa que nao se reporta como defeito
 * — simplesmente se para de usar o campo.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * Termo SEM NENHUMA LETRA e um numero so — telefone, CPF, CNPJ, CEP —, por
 * mais espacos, pontos, tracos e parenteses que tenha. Nesse caso ele NAO se
 * quebra em palavras: vale inteiro, pelos digitos.
 *
 * Com letra no meio ("jose 99988-7766"), continua valendo palavra a palavra:
 * ali cada pedaco e um criterio diferente, e `99988-7766` sozinho ja tem
 * digitos suficientes para ser comparado como numero.
 */
function ehNumeroSozinho(termo: string): boolean {
  return /\d/.test(termo) && !/\p{L}/u.test(termo)
}

/**
 * A condicao de busca de UM termo, que pode ter varias palavras.
 *
 * Devolve `null` quando nao ha o que procurar — quem chama trata isso como
 * "sem filtro de texto" em vez de montar um `WHERE ()` vazio.
 *
 * ─── Cada PALAVRA e procurada por si, e todas precisam casar ──────────
 *
 * A primeira versao comparava o texto digitado inteiro, de uma vez. Isso
 * parece certo e falha no uso normal: o cliente esta gravado "JOSE ANDRE
 * SILVA" e quem procura digita "jose silva" — que nao e pedaco de nenhum
 * campo, porque "ANDRE" esta no meio. A busca respondia "nada encontrado"
 * para um nome que existe, que e exatamente o engano que ela veio evitar.
 * Medido escrevendo o teste: `busca-na-agenda.test.ts` reprovou nesse caso.
 *
 * Entao: cada palavra tem de aparecer em ALGUMA das colunas (OR entre as
 * colunas), e todas as palavras tem de casar (AND entre elas). Isso tambem
 * faz funcionar o jeito como as pessoas de fato filtram — "jose instalacao",
 * "maringa vistoria", "ZS1 manutencao" —, misturando campos diferentes na
 * mesma frase.
 *
 * A excecao e o numero com mascara, que nao se quebra: ver `ehNumeroSozinho`.
 *
 * Seis palavras e o teto. Nao e defesa contra ataque (o valor viaja como
 * parametro): e que cada palavra a mais multiplica a condicao pelo numero de
 * colunas, e ninguem procura um compromisso com uma frase de vinte palavras.
 */
export function condicaoDoTermo(bruto: string, campos: CamposDaBusca): Prisma.Sql | null {
  const termo = normalizarTermo(bruto)
  if (termo.length < 2) return null
  const palavras = ehNumeroSozinho(termo)
    ? [termo]
    : termo.split(/\s+/).filter(Boolean).slice(0, 6)
  if (!palavras.length) return null
  const op = contemNoBanco()

  const porPalavra: Prisma.Sql[] = []
  for (const palavra of palavras) {
    const alvo = curinga(palavra)
    const partes: Prisma.Sql[] = campos.texto.map(
      (c) => sql`${semAcento(c)} ${op} ${alvo} ESCAPE '!'`
    )
    /*
     * A comparacao por DIGITOS so vale para palavra que E um numero.
     *
     * ─── O defeito, medido na tela em 08/10/2026 ──────────────────────
     *
     * Procurar a PLACA `RTS4F21` em Clientes devolveu ELAINE CARVALHO
     * VASCONCELOS, que nao tem veiculo nenhum com essa placa — o dono e ROTA
     * DO SOL TRANSPORTES. A placa tem digitos no meio das letras, e eles eram
     * extraidos ("421") e comparados contra telefone, documento e CEP de todo
     * mundo. O CEP dela e 80442-134, que contem "421".
     *
     * Resultado errado e pior que resultado nenhum: a busca de Clientes existe
     * para responder "de quem e esta placa", e ela respondeu com a pessoa
     * errada, com cara de acerto — ninguem confere o que a busca afirma.
     *
     * Entao: palavra com LETRA nao e numero. Placa, numero de OS e nome nunca
     * passam pela comparacao de digitos; telefone, CPF, CNPJ e CEP continuam
     * passando, com ou sem mascara.
     *
     * O piso de tres digitos continua: com um ou dois, todo telefone da
     * empresa casaria e o resultado seria a lista inteira travestida de busca.
     */
    const digitos = /\p{L}/u.test(palavra) ? '' : digitosDoTermo(palavra)
    if (digitos.length >= 3) {
      for (const c of campos.digitos ?? []) {
        partes.push(sql`${soDigitos(c)} LIKE ${`%${digitos}%`}`)
      }
    }
    porPalavra.push(sql`(${join(partes, ' OR ')})`)
  }

  return sql`(${join(porPalavra, ' AND ')})`
}
