import { ehPostgres } from '../config/dialeto.js'

/**
 * Filtro de "contem este texto", insensivel a maiusculas nos DOIS bancos.
 *
 * ─── Por que nao basta `{ contains: termo }` ──────────────────────────
 * O `contains` do Prisma vira `LIKE '%termo%'`, e ai os bancos discordam:
 *
 *   MariaDB     collation `_ci` (case-insensitive) — "adilson" acha ADILSON
 *   PostgreSQL  comparacao literal              — "adilson" acha NADA
 *
 * Enquanto a producao era MariaDB isso nunca apareceu. No corte de 19/08/2026
 * a busca de TODAS as listagens passou a exigir a grafia exata, em silencio:
 * a tela nao da erro, so devolve "nenhum resultado" para um nome que existe.
 * E o dado quase todo esta gravado em MAIUSCULAS (o cadastro forca), enquanto
 * gente digita em minusculas — entao o normal passou a ser nao achar.
 *
 * ─── Por que um helper e nao `mode: 'insensitive'` direto ─────────────
 * `mode` so existe no Prisma do PostgreSQL. Os tipos deste projeto vem do
 * cliente do MySQL (ver config/database.ts), entao escrever `mode` direto nao
 * compila — e, se compilasse, quebraria ao voltar para o MariaDB, que nao
 * conhece a opcao. Aqui a escolha e feita uma vez, pelo banco ativo.
 *
 * Uso:  { nome: contem(p.search) }
 */
export function contem(termo: string): { contains: string } {
  return (
    ehPostgres ? { contains: termo, mode: 'insensitive' } : { contains: termo }
  ) as { contains: string }
}

/**
 * Comparacao EXATA de texto, tambem insensivel a maiusculas nos dois bancos.
 *
 * Irma de `contem`, e pelo mesmo motivo — so que aqui o estrago e maior, porque
 * atinge identidade e nao busca:
 *
 *   e-mail gravado          super@rastor.com.br
 *   = 'SUPER@RASTOR.COM.BR'   MariaDB 1 resultado | PostgreSQL 0
 *
 * Duas consequencias reais depois do corte de 19/08/2026:
 *
 *   1. LOGIN — quem digitasse o proprio e-mail com uma maiuscula diferente
 *      (o teclado do celular capitaliza a primeira letra sozinho) recebia
 *      "Credenciais invalidas", como se a senha estivesse errada.
 *
 *   2. DUPLICIDADE — "Joao@x.com" e "joao@x.com" passaram a ser dois cadastros
 *      diferentes. A checagem de duplicado deixou de barrar, e o indice unico
 *      do banco tambem: no PostgreSQL ele diferencia maiusculas.
 *
 * Vale para campo de IDENTIDADE em texto: e-mail, codigo, placa. Nao serve
 * para CPF/CNPJ, IMEI ou ICCID, que sao digitos e nao tem maiuscula.
 *
 * Uso:  where: { email: igual(entrada.email) }
 */
export function igual(valor: string): { equals: string } {
  return (
    ehPostgres ? { equals: valor, mode: 'insensitive' } : { equals: valor }
  ) as { equals: string }
}

/**
 * "Comeca com este texto", tambem sem diferenciar maiusculas.
 *
 * Mesma familia de `contem` e `igual`. Usado onde o valor e um rotulo escolhido
 * por gente — e gente digita "Traccar", "traccar" e "TRACCAR" para a mesma
 * coisa.
 */
export function comecaCom(prefixo: string): { startsWith: string } {
  return (
    ehPostgres ? { startsWith: prefixo, mode: 'insensitive' } : { startsWith: prefixo }
  ) as { startsWith: string }
}
