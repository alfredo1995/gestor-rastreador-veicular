/**
 * OS COMPROMISSOS MARCADOS NO FUNIL — a outra metade da agenda.
 *
 * ─── Por que o funil entra na busca da agenda ─────────────────────────
 *
 * A tela de Agenda mostra ORDENS DE SERVICO: visita de instalacao, manutencao,
 * vistoria. Mas nem todo compromisso da empresa ja virou ordem. Quando a
 * vendedora combina "passo ai na quinta as 14h" com quem ainda e LEAD, isso e
 * gravado em `client_leads.proxima_acao` e aparece so no funil.
 *
 * Quem abre a agenda e procura um nome nao sabe — nem tem como saber — se o
 * compromisso daquela pessoa ja virou ordem ou se ainda esta no funil. Buscar
 * so em `service_orders` devolveria "nada encontrado" para um compromisso que
 * EXISTE e esta marcado, e a conclusao natural de quem le isso e que a visita
 * se perdeu. Por isso a busca varre os dois lados e diz de qual deles veio
 * cada resultado.
 *
 * ─── Quem ve ──────────────────────────────────────────────────────────
 *
 * A agenda e aberta por admin, supervisor e instalador. Lead e dado comercial:
 * o INSTALADOR nao ve nenhum (ele nao abre o funil, e a rota de leads recusa o
 * perfil dele). Quem chama resolve isso — esta consulta nao e chamada para
 * tecnico. Ver `agenda.routes.ts`.
 */
import type { Prisma } from '@prisma/client'
import { prisma, sql, join } from '../../config/database.js'
import { condicaoDoTermo } from '../../core/termo-de-busca.js'

export interface CompromissoDoFunil {
  id: bigint
  nome: string
  telefone: string | null
  whatsapp: string | null
  cidade: string | null
  endereco: string | null
  veiculo_placa: string | null
  veiculo_tipo: string | null
  veiculo_cor: string | null
  veiculo_marca: string | null
  veiculo_modelo: string | null
  plano: string | null
  estagio: string
  status: string
  proxima_acao: Date | null
  observacao: string | null
  vendedor_nome: string | null
}

export interface BuscaNoFunil {
  tenantId: bigint
  termo: string
  /** O vendedor so alcanca os leads dele. `null` = sem recorte. */
  vendedorId?: bigint | null
  limite?: number
}

export function compromissosDoFunil(p: BuscaNoFunil): Promise<CompromissoDoFunil[]> {
  const texto = condicaoDoTermo(p.termo, {
    texto: [
      'l.nome', 'l.veiculo_placa', 'l.veiculo_marca', 'l.veiculo_modelo',
      'l.cidade', 'l.endereco', 'l.plano', 'l.observacao', 'u.nome',
    ],
    digitos: ['l.telefone', 'l.whatsapp', 'l.cpf_cnpj'],
  })
  if (!texto) return Promise.resolve([])

  const conds: Prisma.Sql[] = [
    sql`l.tenant_id = ${p.tenantId}`,
    // SEM `proxima_acao` NAO E COMPROMISSO. Lead sem data combinada e um
    // contato na fila do funil, nao um horario na agenda — trazer todos aqui
    // transformaria a busca da agenda numa segunda lista de leads.
    sql`l.proxima_acao IS NOT NULL`,
    texto,
  ]
  if (p.vendedorId != null) conds.push(sql`l.vendedor_id = ${p.vendedorId}`)

  // A mesma ordem da busca de ordens: o que ainda vai acontecer na frente, em
  // ordem de chegada; o que ja passou atras, do mais recente para o mais
  // antigo. Compromisso vencido continua aparecendo de proposito — "ficou para
  // tras" e exatamente o que se quer descobrir ao procurar um nome.
  const agora = new Date()

  return prisma.$queryRaw<CompromissoDoFunil[]>(sql`
    SELECT l.id, l.nome, l.telefone, l.whatsapp, l.cidade, l.endereco,
           l.veiculo_placa, l.veiculo_tipo, l.veiculo_cor,
           l.veiculo_marca, l.veiculo_modelo, l.plano,
           l.estagio, l.status, l.proxima_acao, l.observacao,
           u.nome AS vendedor_nome
    FROM client_leads l
    LEFT JOIN users u ON u.id = l.vendedor_id AND u.tenant_id = l.tenant_id
    WHERE ${join(conds, ' AND ')}
    ORDER BY (l.proxima_acao >= ${agora}) DESC,
             CASE WHEN l.proxima_acao >= ${agora} THEN l.proxima_acao END ASC,
             l.proxima_acao DESC, l.id DESC
    LIMIT ${p.limite ?? 30}
  `)
}
