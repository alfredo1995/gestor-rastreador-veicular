/**
 * Gravacao das posicoes vindas da plataforma.
 *
 * ─── Por que saiu da rota ─────────────────────────────────────────────
 * Estava dentro de `POST /sync/execute`, junto com clientes, geocercas,
 * modelos e rastreadores. Fazia sentido enquanto a sincronizacao inteira era
 * um clique de admin, de vez em quando.
 *
 * So que posicao nao e como o resto. Cliente e geocerca mudam quando alguem
 * cadastra; posicao muda o tempo todo, e mapa com dado velho nao e um mapa
 * incompleto — e um mapa errado, que mostra o veiculo onde ele nao esta.
 * Por isso ela vira um job proprio, de intervalo curto, e as outras
 * continuam no clique.
 *
 * ─── Por que a gravacao foi reescrita ─────────────────────────────────
 * A versao antiga, para CADA posicao, fazia uma busca do veiculo e uma busca
 * da posicao anterior, e so entao gravava. Com 400 veiculos sao cerca de 1200
 * idas ao banco, tudo dentro de uma transacao com timeout de dois minutos.
 * Uma vez por dia isso passa. A cada dois minutos, seria o banco carregando
 * posicao em vez de atender o painel.
 *
 * Aqui sao duas consultas fixas — o mapa de veiculos e nada mais — seguidas
 * de um INSERT com "inserir ou atualizar" em blocos. O numero de idas ao
 * banco deixa de crescer com a frota.
 *
 * A gravacao em bloco depende do indice unico em (tenant_id, vehicle_id),
 * que a migracao 2026-08-19 criou. Ele e tambem o que impede duas rodadas
 * simultaneas de duplicarem o veiculo no mapa.
 *
 * ─── A ignicao, que a coluna esperava desde sempre ────────────────────
 * `last_positions.ignicao` existe no schema, a API a devolve e o mapa pinta o
 * pino de verde ou cinza por ela — e esta funcao NUNCA a escrevia. Medido em
 * producao em 27/08/2026: 400 posicoes, ZERO com ignicao. Como nulo e falso
 * em JavaScript, a frota inteira aparecia DESLIGADA, com cara de informacao
 * apurada. O dado estava do outro lado o tempo todo: na mesma leva, a
 * plataforma mandou 123 ligadas e 268 desligadas.
 *
 * Ela vem em `attributes.ignition`, e nao numa coluna de primeiro nivel — foi
 * por isso que passou despercebida: a traducao so olhava a raiz da posicao.
 */

import { prisma } from '../../config/database.js'
import { ignicaoDaPosicao, bloqueioDaPosicao } from '../../services/tracking/estado-do-aparelho.js'
import { utcIso8601 } from '../../services/http-client.js'
import { ident, placeholder, placeholderDeTempo, inserirOuAtualizar, paraTimestamp, inserirIgnorandoRepetido
} from '../../config/dialeto.js'

/** Quantas posicoes por INSERT. */
const BLOCO = 200

export interface ResultadoDasPosicoes {
  /** Quantas a plataforma mandou. */
  recebidas: number
  /** Quantas foram gravadas. */
  gravadas: number
  /** Vieram da plataforma mas nao existe veiculo nosso apontando para elas. */
  sem_veiculo: number
}

interface LinhaPronta {
  vehicleId: bigint
  lat: number
  lng: number
  velocidade: number
  /** 1 ligada, 0 desligada, null quando a plataforma nao informou. */
  ignicao: number | null
  /** 1 bloqueado, 0 livre, null quando o aparelho nao sabe responder. */
  bloqueio: number | null
  curso: number | null
  endereco: string | null
  dataHora: Date
}

/**
 * A ignicao que a plataforma informou, em 1 / 0 / null.
 *
 * ─── Por que "nao informou" NAO vira zero ─────────────────────────────
 * Sao tres respostas, e nao duas: ligada, desligada e NAO SEI. Na leva de
 * 27/08/2026, 9 dos 400 aparelhos nao mandaram o atributo — rastreador que
 * so reporta posicao, ou que ainda nao teve a entrada de ignicao ligada na
 * instalacao. Escrever 0 para eles seria afirmar "o veiculo esta desligado"
 * a partir de silencio, que e exatamente o defeito que esta funcao corrige,
 * so que gravado no banco em vez de deduzido na tela.
 *
 * ─── Por que a traducao MUDOU DE CASA em 29/09/2026 ───────────────────
 * Ela mora agora em `services/tracking/estado-do-aparelho.ts`, junto das
 * leituras de bloqueio e de localizacao, porque deixou de ser assunto do job
 * de sincronizacao: a conferencia da OS e a tela do veiculo fazem a MESMA
 * pergunta ao vivo. Duas traducoes da mesma resposta divergem — e a
 * divergencia aparece como "o painel diz uma coisa e o app diz outra".
 *
 * O nome continua exportado daqui de proposito: e por ele que
 * `sync.posicao.test.ts` entra, e o teste que prova a regra nao precisa saber
 * que o arquivo mudou de lugar.
 */
export { ignicaoDaPosicao } from '../../services/tracking/estado-do-aparelho.js'

/**
 * Traduz uma posicao da plataforma, ou devolve null quando ela nao aponta
 * para veiculo nenhum nosso — o caso normal de um aparelho que existe la e
 * ainda nao foi sincronizado aqui.
 */
function prepararLinha(p: Record<string, unknown>, veiculos: Map<string, bigint>): LinhaPronta | null {
  const idExterno = p.deviceId
  if (idExterno === null || idExterno === undefined) return null
  const vehicleId = veiculos.get(String(idExterno))
  if (!vehicleId) return null

  return {
    vehicleId,
    lat: Number(p.latitude ?? 0),
    lng: Number(p.longitude ?? 0),
    // A plataforma manda no, o painel mostra km/h.
    velocidade: p.speed != null ? Math.round(Number(p.speed) * 1.852) : 0,
    ignicao: ignicaoDaPosicao(p),
    // O mesmo tres-valores da ignicao. `bloqueioDaPosicao` devolve
    // true/false/null e aqui vira 1/0/null, que e o que a coluna guarda —
    // converter com `Number(x)` transformaria o null em 0 e afirmaria "livre"
    // sobre aparelho que nao respondeu.
    bloqueio: (() => { const b = bloqueioDaPosicao(p); return b === null ? null : (b ? 1 : 0) })(),
    curso: p.course != null ? Number(p.course) : null,
    endereco: p.address ? String(p.address).slice(0, 255) : null,
    // `deviceTime` e a hora do APARELHO, nao a da chegada. E a que responde
    // "quando o veiculo estava ali".
    dataHora: p.deviceTime ? new Date(utcIso8601(String(p.deviceTime))) : new Date(),
  }
}

/**
 * Mapa id_traccar -> vehicle_id, numa consulta so.
 *
 * Exportado porque a ingestao de eventos (`sync.evento.ts`) precisa da MESMA
 * traducao: os dois recebem `deviceId` da plataforma e tem de chegar no
 * veiculo daqui. Duas copias divergiriam no dia em que o vinculo mudar de
 * coluna, e a que ficasse para tras passaria a descartar tudo em silencio —
 * porque "nao achei o veiculo" e um caminho normal, nao um erro.
 */
export async function mapaDeVeiculos(tenantId: bigint): Promise<Map<string, bigint>> {
  const linhas = await prisma.vehicles.findMany({
    where: { tenant_id: tenantId, id_traccar: { not: null } },
    select: { id: true, id_traccar: true },
  })
  const mapa = new Map<string, bigint>()
  for (const v of linhas) if (v.id_traccar !== null) mapa.set(String(v.id_traccar), v.id)
  return mapa
}

/**
 * Grava um bloco. "Inserir ou atualizar" deixa o banco decidir entre
 * inserir e atualizar — sem o "procura antes" que nao resiste a duas rodadas
 * ao mesmo tempo.
 *
 * `created_at` nao aparece na parte do UPDATE de proposito: e quando o
 * veiculo apareceu no mapa pela primeira vez, e nao deve mudar a cada
 * atualizacao de posicao.
 */
async function gravarBloco(tenantId: bigint, linhas: LinhaPronta[]): Promise<void> {
  if (linhas.length === 0) return
  const agora = new Date()

  const COLUNAS = [
    'tenant_id', 'vehicle_id', 'latitude', 'longitude', 'velocidade',
    'ignicao', 'bloqueio', 'curso', 'endereco', 'data_hora', 'created_at', 'updated_at',
  ]
  // `created_at` fica de fora da atualizacao: e quando o veiculo apareceu no
  // mapa pela primeira vez, e nao muda a cada posicao nova.
  const ATUALIZAVEIS = COLUNAS.filter((c) => c !== 'tenant_id' && c !== 'vehicle_id' && c !== 'created_at')

  const parametros: unknown[] = []
  const tuplas: string[] = []
  for (const l of linhas) {
    // No PostgreSQL a numeracao dos parametros e continua na consulta inteira,
    // entao cada tupla comeca de onde a anterior parou. As tres ultimas
    // colunas sao de tempo e precisam do cast — ver placeholderDeTempo.
    const base = parametros.length + 1
    tuplas.push('(' + COLUNAS.map((c, i) =>
      c.endsWith('_at') || c === 'data_hora' ? placeholderDeTempo(base + i) : placeholder(base + i)
    ).join(', ') + ')')
    parametros.push(tenantId, l.vehicleId, l.lat, l.lng, l.velocidade, l.ignicao, l.bloqueio, l.curso, l.endereco,
      paraTimestamp(l.dataHora), paraTimestamp(agora), paraTimestamp(agora))
  }

  await prisma.$executeRawUnsafe(
    `INSERT INTO ${ident('last_positions')}
       (${COLUNAS.map(ident).join(', ')})
     VALUES ${tuplas.join(', ')}
     ${inserirOuAtualizar(ATUALIZAVEIS, ['tenant_id', 'vehicle_id'])}`,
    ...(parametros as never[])
  )
}

/** Grava as posicoes de uma empresa. */
/**
 * O HISTORICO DE ROTA — a tela que sempre voltou vazia.
 *
 * `position_history` existia no schema desde o inicio, a tela de Historico
 * consultava, a retencao ja sabia apagar dela e a LGPD ja a listava como dado
 * pessoal. **Nada nunca escreveu nela.** Ate 18/09/2026 a sincronizacao so
 * mantinha `last_positions`, que e a ULTIMA posicao conhecida e por definicao
 * nao guarda por onde o veiculo passou.
 *
 * ─── Por que TODAS as posicoes, e nao a ultima de cada veiculo ───────
 *
 * `last_positions` recebe `unicas` (uma por veiculo) porque e um retrato. O
 * historico e o oposto: se a plataforma devolveu tres posicoes do mesmo carro
 * nesta leva, as tres sao o trajeto. Guardar so a ultima transformaria a rota
 * numa reta entre dois pontos distantes.
 *
 * ─── Por que ignorar repetido, e nao atualizar ───────────────────────
 *
 * A sincronizacao roda a cada 120s e a plataforma devolve a MESMA posicao
 * enquanto o carro esta parado. Com `ON CONFLICT DO UPDATE`, um veiculo parado
 * reescreveria a mesma linha o dia inteiro; com `DO NOTHING`, a primeira fica
 * e as repetidas custam nada. A chave e (empresa, veiculo, momento), que e o
 * que define uma posicao — e ela e UNICA no schema desde 18/09/2026.
 *
 * Dentro da MESMA leva a deduplicacao tambem e necessaria: no PostgreSQL um
 * `ON CONFLICT` nao pode atingir a mesma linha duas vezes no mesmo comando, e
 * o INSERT inteiro falharia — o mesmo defeito que o comentario de
 * `gravarPosicoes` descreve para `last_positions`.
 */
async function gravarHistorico(tenantId: bigint, linhas: LinhaPronta[]): Promise<void> {
  const porMomento = new Map<string, LinhaPronta>()
  for (const l of linhas) porMomento.set(`${l.vehicleId}|${l.dataHora.getTime()}`, l)
  const unicas = [...porMomento.values()]

  const COLUNAS = [
    'tenant_id', 'vehicle_id', 'latitude', 'longitude', 'velocidade',
    'ignicao', 'curso', 'endereco', 'data_hora',
  ]

  for (let i = 0; i < unicas.length; i += BLOCO) {
    const bloco = unicas.slice(i, i + BLOCO)
    const parametros: unknown[] = []
    const tuplas: string[] = []
    for (const l of bloco) {
      const base = parametros.length + 1
      tuplas.push('(' + COLUNAS.map((c, j) =>
        c === 'data_hora' ? placeholderDeTempo(base + j) : placeholder(base + j)
      ).join(', ') + ')')
      parametros.push(tenantId, l.vehicleId, l.lat, l.lng, l.velocidade, l.ignicao, l.curso,
        l.endereco, paraTimestamp(l.dataHora))
    }

    await prisma.$executeRawUnsafe(
      `INSERT INTO ${ident('position_history')}
         (${COLUNAS.map(ident).join(', ')})
       VALUES ${tuplas.join(', ')}
       ${inserirIgnorandoRepetido(['tenant_id', 'vehicle_id', 'data_hora'])}`,
      ...(parametros as never[])
    )
  }
}

export async function gravarPosicoes(
  brutas: Array<Record<string, unknown>>,
  tenantId: bigint
): Promise<ResultadoDasPosicoes> {
  const veiculos = await mapaDeVeiculos(tenantId)

  const prontas: LinhaPronta[] = []
  let semVeiculo = 0
  for (const p of brutas) {
    const linha = prepararLinha(p, veiculos)
    if (linha) prontas.push(linha)
    else semVeiculo++
  }

  // Uma posicao por veiculo antes de gravar.
  //
  // No PostgreSQL, `ON CONFLICT DO UPDATE` NAO aceita atingir a mesma linha
  // duas vezes no mesmo comando: o INSERT inteiro falha. O MariaDB tolera e
  // aplica a ultima. Como a plataforma pode devolver mais de uma posicao do
  // mesmo aparelho numa leva, a leva inteira seria perdida — e so no
  // PostgreSQL, o que faria o defeito aparecer depois do corte de banco.
  //
  // Ficar com a ULTIMA de cada veiculo tambem e o que a tabela quer dizer:
  // ela guarda a ultima posicao conhecida, nao um historico.
  const porVeiculo = new Map<bigint, LinhaPronta>()
  for (const l of prontas) porVeiculo.set(l.vehicleId, l)
  const unicas = [...porVeiculo.values()]

  for (let i = 0; i < unicas.length; i += BLOCO) {
    // Sequencial: blocos concorrentes disputariam as mesmas linhas e o ganho
    // nao existe — sao duas ou tres idas ao banco no total.
    await gravarBloco(tenantId, unicas.slice(i, i + BLOCO))
  }

  await gravarHistorico(tenantId, prontas)

  return { recebidas: brutas.length, gravadas: prontas.length, sem_veiculo: semVeiculo }
}
