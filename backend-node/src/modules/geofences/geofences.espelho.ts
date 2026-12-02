/**
 * O QUE A PLATAFORMA ACHA QUE ESTA DENTRO DE CADA CERCA.
 *
 * ─── O defeito que isto corrige, medido em 31/08/2026 ────────────────
 *
 * A tela de Geocercas mostrava "21 cercas, 0 veiculos vinculados", e isso se
 * lia como lacuna: cerca sem veiculo pareceria cerca que nao vigia ninguem.
 *
 * Medido, nao era nada disso. Quem dispara o alerta e a PLATAFORMA, que
 * mantem os proprios vinculos aparelho -> cerca; os eventos chegam prontos em
 * `tracking_events` (7 entradas e 7 saidas ja registradas). `geofence_vehicles`
 * e lido e escrito por UM arquivo so — a tela de CRUD dele proprio — e nenhuma
 * automacao, notificacao ou regra o consulta. O zero nao custava alerta nenhum.
 *
 * ─── O que estava pela metade ────────────────────────────────────────
 *
 * A sincronizacao JA traz os vinculos da plataforma: `idsDeCerca` grava a lista
 * em `devices.geofence_ids`, e o comentario que justifica esse campo diz, com
 * todas as letras, que ele existe "para o operador conferir se os dois lados
 * combinam". Em producao havia 10 aparelhos com o espelho preenchido.
 *
 * **E nenhuma tela mostrava a coluna** — varredura em `frontend/src` e
 * `mobile/src` nao achava uma citacao. O espelho era gravado, guardado, e a
 * comparacao que ele existe para permitir era impossivel de fazer.
 *
 * Este modulo e a outra ponta: "0 registrados aqui, 10 la" e uma decisao que o
 * operador pode tomar; "0" sozinho parece defeito.
 *
 * ─── Por que a comparacao acontece em TypeScript ─────────────────────
 *
 * `geofence_ids` e uma lista em texto ("15577,13416"). Casar isso em SQL exige
 * sintaxe de dialeto — `string_to_array` no PostgreSQL, `FIND_IN_SET` no
 * MariaDB —, e o sistema roda nos dois (ver config/dialeto.ts). Pior: a
 * tentacao de resolver com LIKE '%15%' casaria `15` dentro de `15577`, e o
 * relatorio de qual veiculo esta em qual cerca sairia errado sem nada quebrar.
 * E o mesmo defeito de semelhanca de texto que a v6.8.25 tirou do relatorio de
 * instalacoes.
 *
 * Comparando elemento a elemento em memoria, o casamento e EXATO e vale nos
 * dois bancos. O custo e ler as linhas com espelho preenchido — 10 em
 * producao, e no pior caso uma por rastreador da frota.
 */

import { prisma } from '../../config/database.js'

export interface VinculoDaPlataforma {
  device_id: number
  imei: string
  /** A placa, quando o rastreador esta montado num veiculo. */
  placa: string | null
  client_nome: string | null
}

/**
 * Separa a lista que a plataforma informou.
 *
 * Devolve os ids como TEXTO, e a comparacao tambem e feita em texto: o id da
 * cerca vem de `geofences.id_externo` (inteiro) e da lista (string), e
 * converter os dois para numero abriria a porta para `NaN` virar chave de mapa
 * quando a plataforma mandar algo inesperado. Texto normalizado nao tem esse
 * buraco.
 */
export function idsDeCercaDoAparelho(lista: string | null | undefined): string[] {
  return String(lista ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
}

/**
 * Mapa `id_externo da cerca -> aparelhos que a plataforma poe dentro dela`.
 *
 * Uma consulta so para a empresa inteira, e nao uma por cerca: a tela lista 21
 * cercas de uma vez, e perguntar por cerca seriam 21 idas ao banco para
 * responder o que uma responde.
 */
export async function vinculosDaPlataforma(
  tenantId: number
): Promise<Map<string, VinculoDaPlataforma[]>> {
  const linhas = await prisma.$queryRaw<Array<{
    device_id: bigint
    imei: string | null
    geofence_ids: string | null
    placa: string | null
    client_nome: string | null
  }>>`
    SELECT d.id AS device_id, d.imei, d.geofence_ids,
           v.placa, c.nome AS client_nome
    FROM devices d
    -- So a montagem ATIVA: o rastreador que foi devolvido ao estoque nao esta
    -- em veiculo nenhum, e mostrar a placa antiga dele diria que um carro esta
    -- na cerca quando o aparelho saiu dele.
    LEFT JOIN device_assignments a
      ON a.device_id = d.id AND a.status = 'ativo' AND a.tenant_id = d.tenant_id
    LEFT JOIN vehicles v ON v.id = a.vehicle_id AND v.tenant_id = a.tenant_id
    LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
    WHERE d.tenant_id = ${BigInt(tenantId)}
      AND d.geofence_ids IS NOT NULL
  `

  const mapa = new Map<string, VinculoDaPlataforma[]>()
  for (const l of linhas) {
    const vinculo: VinculoDaPlataforma = {
      device_id: Number(l.device_id),
      imei: l.imei ?? '',
      placa: l.placa?.trim() ? l.placa : null,
      client_nome: l.client_nome,
    }
    for (const id of idsDeCercaDoAparelho(l.geofence_ids)) {
      const atual = mapa.get(id)
      if (atual) atual.push(vinculo)
      else mapa.set(id, [vinculo])
    }
  }
  return mapa
}

/**
 * Quantos aparelhos a plataforma poe nesta cerca.
 *
 * Cerca sem `id_externo` foi criada AQUI e a plataforma nao a conhece — nao
 * existe espelho para ela, e devolver 0 e a resposta certa, nao um "nao sei".
 */
export function contarNaPlataforma(
  mapa: Map<string, VinculoDaPlataforma[]>,
  idExterno: number | null | undefined
): number {
  if (idExterno == null) return 0
  return mapa.get(String(idExterno))?.length ?? 0
}
