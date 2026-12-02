/**
 * RESOLVE O ENDERECO DAS ORDENS QUE JA EXISTEM — a carga unica do mapa.
 *
 * As colunas `service_orders.latitude/longitude` nascem vazias em 07/10/2026:
 * elas sao preenchidas quando a ordem e GRAVADA, e ordem antiga ninguem vai
 * reabrir e salvar so para ganhar mapa. Sem esta carga, o pedido do dono — "o
 * mapa tem que aparecer em todas" — valeria so para ordem nova, e o print que
 * ele mandou continuaria sem mapa.
 *
 * ─── O que ele respeita, e por que ────────────────────────────────────
 *
 * · O Nominatim e servico de CORTESIA: uma consulta por segundo. A fila de
 *   `services/geocodificacao.ts` ja serializa, e este script nao a contorna.
 * · Endereco REPETIDO custa uma consulta so. Dez ordens do mesmo cliente tem o
 *   mesmo endereco escrito igual; o script agrupa por (empresa, endereco)
 *   antes de sair na rede. Na empresa 66, isso e a diferenca entre minutos e
 *   uma hora.
 * · `geocodificado_em` e gravado MESMO quando nao se acha nada — e o que
 *   impede a proxima rodada de reconsultar para sempre o endereco que o
 *   geocodificador nao conhece ("EM FRENTE AO POSTO" nao vira coordenada).
 * · So mexe em ordem com `latitude IS NULL AND geocodificado_em IS NULL`:
 *   rodar duas vezes nao refaz trabalho nem apaga o que ja existe.
 *
 * Uso, DE DENTRO do container da api (`scripts/` nao viaja na imagem —
 * ver [[scripts-entram-no-container-por-docker-cp]]):
 *   docker exec rastor-api node /app/geocodificar-ordens.mjs --resumo
 *   docker exec rastor-api node /app/geocodificar-ordens.mjs --empresa 66
 *   docker exec rastor-api node /app/geocodificar-ordens.mjs            (todas)
 */
import { prisma } from '../dist/config/database.js'
import { geocodificarEnderecoLivre } from '../dist/services/geocodificacao.js'

const args = process.argv.slice(2)
const soResumo = args.includes('--resumo')
const iEmpresa = args.indexOf('--empresa')
const empresa = iEmpresa >= 0 ? Number(args[iEmpresa + 1]) : null
const limite = args.includes('--limite') ? Number(args[args.indexOf('--limite') + 1]) : Infinity

const onde = {
  latitude: null,
  geocodificado_em: null,
  NOT: { endereco: null },
  ...(empresa ? { tenant_id: BigInt(empresa) } : {}),
}

const pendentes = await prisma.service_orders.findMany({
  where: onde,
  select: { id: true, tenant_id: true, endereco: true, client_id: true },
  orderBy: { id: 'asc' },
})

// Agrupa por (empresa, endereco): a consulta e por endereco, nao por ordem.
const grupos = new Map()
for (const o of pendentes) {
  const chave = `${o.tenant_id}|${String(o.endereco).trim()}`
  if (!grupos.has(chave)) grupos.set(chave, { tenant_id: o.tenant_id, endereco: String(o.endereco).trim(), ordens: [] })
  grupos.get(chave).ordens.push(o)
}

console.log(`ordens sem mapa: ${pendentes.length}`)
console.log(`enderecos distintos a consultar: ${grupos.size}  (~${Math.ceil(grupos.size * 1.1)}s)`)
if (soResumo) {
  for (const g of [...grupos.values()].slice(0, 15)) {
    console.log(`  empresa ${g.tenant_id} · ${g.ordens.length}x · ${g.endereco}`)
  }
  await prisma.$disconnect()
  process.exit(0)
}

let achados = 0
let vazios = 0
let adiados = 0
let feitos = 0
let recusasSeguidas = 0

for (const g of grupos.values()) {
  if (feitos >= limite) break
  feitos++

  // A cidade e a UF do CLIENTE entram como COMPLEMENTO: endereco de ordem
  // quase nunca as traz, e sem elas a mesma rua existe em meia duzia de
  // municipios. Quando o endereco da ordem ESCREVE a cidade ("... -
  // TAUBATE/SP"), e ela que vale — `ondeFicaOAtendimento` decide, dentro de
  // `geocodificarEnderecoLivre`. O cliente mora onde cobra, e o servico
  // acontece onde a ordem diz.
  const cliente = g.ordens[0].client_id
    ? await prisma.clients.findFirst({
        where: { id: g.ordens[0].client_id, tenant_id: g.tenant_id },
        select: { cidade: true, estado: true },
      })
    : null

  const r = await geocodificarEnderecoLivre(g.endereco, cliente?.cidade ?? null, cliente?.estado ?? null)

  // SERVICO FORA DO AR nao e "endereco desconhecido", e a diferenca ja custou
  // caro: na primeira carga, em 07/10/2026, o Nominatim passou a responder 429
  // depois de 37 enderecos e o script marcou os 42 seguintes como resolvidos
  // sem coordenada. `geocodificado_em` e a marca de "ja tentamos" — enderecos
  // bons como "AV. BRASIL, 3455" ficariam sem mapa para sempre por causa de um
  // minuto de recusa. Aqui a linha NAO e tocada, e a proxima rodada a pega.
  // CONSULTA QUE NAO ACONTECEU nao e resposta — medido em 08/10/2026. Quando o
  // CLIENTE esta sem cidade, `enderecoParaBusca` recusa antes da rede; a
  // rodada de 07/10 marcou 42 ordens da empresa 66 como irresoluveis sem ter
  // perguntado nada, e "Av. Morangueira, 1500" e endereco que o Nominatim
  // conhece. Aqui a linha NAO e tocada: preencher a cidade do cliente e rodar
  // de novo resolve. (Nao conta como recusa do servico: nao houve chamada, e
  // parar depois de tres enderecos incompletos abortaria a carga inteira.)
  if (r.motivo === 'endereco_incompleto') {
    adiados += g.ordens.length
    console.log(`  ??   ${g.ordens.length}x  ${g.endereco}  ->  cliente sem cidade, nada foi consultado`)
    continue
  }

  if (r.motivo === 'servico_indisponivel') {
    adiados += g.ordens.length
    recusasSeguidas++
    console.log(`  ..   ${g.ordens.length}x  ${g.endereco}  ->  servico recusou, fica para a proxima`)
    // Tres recusas seguidas = o IP esta bloqueado agora. Continuar nao
    // resolveria nada e ainda aprofunda o bloqueio, que e por VOLUME.
    if (recusasSeguidas >= 3) {
      console.log('\nPARANDO: tres recusas seguidas do geocodificador (429/5xx).')
      console.log('Nada foi marcado como irresoluvel. Rode de novo daqui a algumas horas.')
      break
    }
    continue
  }
  recusasSeguidas = 0

  await prisma.service_orders.updateMany({
    where: { id: { in: g.ordens.map((o) => o.id) } },
    data: {
      latitude: r.coordenada?.latitude ?? null,
      longitude: r.coordenada?.longitude ?? null,
      geocodificado_em: new Date(),
    },
  })

  if (r.coordenada) {
    achados++
    console.log(`  ok   ${g.ordens.length}x  ${g.endereco}  ->  ${r.coordenada.latitude}, ${r.coordenada.longitude}`)
  } else {
    vazios++
    console.log(`  --   ${g.ordens.length}x  ${g.endereco}  ->  o servico nao conhece este endereco`)
  }
}

console.log(`\nenderecos resolvidos: ${achados} · sem coordenada: ${vazios} · ordens adiadas: ${adiados}`)
await prisma.$disconnect()
