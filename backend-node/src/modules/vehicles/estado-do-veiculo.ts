/**
 * "Onde esta este carro, a ignicao esta ligada, e ele esta bloqueado?" — a
 * pergunta da OPERACAO, no escritorio.
 *
 * ─── Por que existe, se o mapa ja mostra a frota ──────────────────────
 *
 * O mapa le `last_positions`, que e alimentada pelo job `sync-posicoes`. Para
 * ver a frota inteira de relance isso e o certo — ninguem consulta 400
 * aparelhos ao vivo para desenhar um mapa. Mas quando alguem abre UM veiculo
 * para responder a uma pergunta ("o cliente ligou dizendo que o carro nao
 * aparece"), a tabela e a fonte errada por dois motivos:
 *
 *   1. ela responde a verdade da ULTIMA RODADA do job, e a empresa pode ter o
 *      job desligado — nesse caso responde a verdade de ontem com cara de
 *      agora ([[vigia-que-mede-o-proprio-carimbo]]);
 *   2. ela nao guarda bloqueio nenhum. O corte de motor nunca foi gravado, e a
 *      suspensao da regua mora no cadastro do dispositivo NA PLATAFORMA.
 *
 * Aqui se pergunta a plataforma, que e a fonte da verdade do dispositivo — o
 * mesmo caminho e as mesmas traducoes que o tecnico usa na conferencia da OS
 * (`service-orders/transmissao.ts`). Duas telas que respondem a mesma pergunta
 * precisam responder a mesma coisa.
 *
 * ─── Os DOIS bloqueios, separados de proposito ────────────────────────
 *
 * O sistema tem tres coisas chamadas "bloqueio" e duas delas aparecem aqui:
 *
 *   `bloqueio_motor`          corta a alimentacao do motor. Para o carro.
 *   `suspensao_rastreamento`  a acao `bloquear` da regua de cobranca.
 *                             Corta o SERVICO de quem nao pagou, e nao
 *                             para carro nenhum.
 *
 * Junta-las num campo so seria o tipo de economia que custa caro: quem le
 * "bloqueado" e acha que o carro esta parado toma decisao errada nas duas
 * direcoes — manda guincho para um veiculo que esta rodando, ou garante ao
 * cliente que o carro esta livre quando o motor esta cortado.
 */

import { prisma } from '../../config/database.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import { utcIso8601 } from '../../services/http-client.js'
import { errors } from '../../core/response.js'
import {
  posicaoMaisRecente, minutosDesde, idadeEmTexto, JANELA_DE_VIDA_MIN,
  ignicaoDaPosicao, bloqueioDaPosicao, localizacaoDaPosicao, lerSuspensao,
  type LocalizacaoDoAparelho, type SuspensaoDoRastreamento,
} from '../../services/tracking/estado-do-aparelho.js'

/** Ate quando atras procurar posicao — a mesma janela da conferencia da OS. */
const BUSCA_HORAS = 24

export const ESTADO = {
  /** Reportou dentro da janela de frescor. */
  ATUAL: 'atual',
  /** Reportou, mas faz tempo demais. */
  ANTIGA: 'posicao_antiga',
  /** Esta na plataforma e nao reportou nada na janela de busca. */
  SEM_POSICAO: 'sem_posicao',
  /** A empresa e modo manual: nao existe plataforma a consultar. */
  SEM_PLATAFORMA: 'sem_plataforma',
  /** A placa existe aqui e nao tem par na plataforma. */
  SEM_VINCULO: 'sem_vinculo',
  /** A plataforma nao respondeu. */
  INDISPONIVEL: 'plataforma_indisponivel',
} as const

export type StatusDoEstado = (typeof ESTADO)[keyof typeof ESTADO]

export interface EstadoDoVeiculo {
  status: StatusDoEstado
  mensagem: string
  placa: string | null
  id_na_plataforma: string | null
  medido_em: Date
  ultima_posicao_em: Date | null
  minutos_desde_a_posicao: number | null
  /** "ha 3 min" / "ha 2 h 10 min", ja pronto para a tela. */
  idade: string | null
  localizacao: LocalizacaoDoAparelho | null
  /** 1 ligada · 0 desligada · `null` o aparelho nao informou. */
  ignicao: number | null
  /** Corte de motor: `true` bloqueado, `false` liberado, `null` nao informado. */
  bloqueio_motor: boolean | null
  suspensao_rastreamento: SuspensaoDoRastreamento
}

function base(
  status: StatusDoEstado,
  mensagem: string,
  extra: Partial<EstadoDoVeiculo> = {}
): EstadoDoVeiculo {
  return {
    status,
    mensagem,
    placa: null,
    id_na_plataforma: null,
    medido_em: new Date(),
    ultima_posicao_em: null,
    minutos_desde_a_posicao: null,
    idade: null,
    localizacao: null,
    // Nunca `0` / `false` por omissao: quem parou antes de perguntar a
    // plataforma nao mediu ignicao nem bloqueio, e o valor negativo faria a
    // tela afirmar "desligado" e "liberado" sobre aparelho nao consultado.
    ignicao: null,
    bloqueio_motor: null,
    suspensao_rastreamento: { suspenso: null, origem: null },
    ...extra,
  }
}

/**
 * Le o estado de UM veiculo, ao vivo, na plataforma.
 *
 * Nao lanca por falha da plataforma: plataforma fora do ar e um RESULTADO
 * (`plataforma_indisponivel`), e nao erro deste sistema. Lancar faria a tela
 * mostrar "erro 500" a quem so queria saber onde o carro esta — e, pior,
 * esconderia a diferenca entre "nao consegui perguntar" e "perguntei e o
 * aparelho esta calado", que pedem acoes opostas.
 */
export async function estadoDoVeiculo(
  vehicleId: number,
  tenantId: number
): Promise<EstadoDoVeiculo> {
  const veiculo = await prisma.vehicles.findFirst({
    // `tenant_id` no WHERE, e nao so o id: chave estrangeira diz que a linha
    // existe, nao de quem ela e ([[fk-nao-protege-multi-empresa]]).
    where: { id: BigInt(vehicleId), tenant_id: BigInt(tenantId) },
    select: { placa: true, id_traccar: true },
  })
  if (!veiculo) throw errors.notFound('Veículo não encontrado.')
  const placa = veiculo.placa ?? null

  const svc = await TraccarClientFactory.forTenant(tenantId)
  if (!svc) {
    return base(
      ESTADO.SEM_PLATAFORMA,
      'Esta empresa opera em modo manual: nao ha plataforma de rastreamento para consultar.',
      { placa }
    )
  }

  if (veiculo.id_traccar === null) {
    return base(
      ESTADO.SEM_VINCULO,
      'A placa ainda nao tem par na plataforma de rastreamento. '
      + 'Cadastre o aparelho la, ou rode a sincronizacao de cadastros.',
      { placa }
    )
  }
  const idNaPlataforma = String(veiculo.id_traccar)

  const desde = utcIso8601(new Date(Date.now() - BUSCA_HORAS * 60 * 60 * 1000))
  // Em paralelo: sao duas chamadas independentes, e alguem esta olhando a tela.
  const [resposta, suspensao] = await Promise.all([
    svc.getPosition(idNaPlataforma, desde),
    lerSuspensao(svc, idNaPlataforma),
  ])

  if (!resposta.success || !Array.isArray(resposta.data)) {
    return base(
      ESTADO.INDISPONIVEL,
      `A plataforma nao respondeu (${resposta.error ?? `HTTP ${resposta.http_code}`}). `
      + 'Isto NAO diz nada sobre o rastreador — tente de novo em alguns minutos.',
      { placa, id_na_plataforma: idNaPlataforma, suspensao_rastreamento: suspensao }
    )
  }

  const ultima = posicaoMaisRecente(resposta.data as Array<Record<string, unknown>>)
  if (!ultima) {
    return base(
      ESTADO.SEM_POSICAO,
      `O aparelho esta cadastrado na plataforma e nao reportou nas ultimas ${BUSCA_HORAS} h. `
      + (suspensao.suspenso === true
        // A causa antes do sintoma, igual a conferencia da OS: aparelho que a
        // propria empresa suspendeu por falta de pagamento nao e defeito.
        ? 'ATENCAO: o rastreamento deste aparelho esta SUSPENSO (regua de cobranca) — '
          + 'e essa a causa mais provavel do silencio.'
        : 'Confira alimentacao, antena e o chip.'),
      { placa, id_na_plataforma: idNaPlataforma, suspensao_rastreamento: suspensao }
    )
  }

  const minutos = minutosDesde(ultima.quando, new Date())
  const atual = minutos <= JANELA_DE_VIDA_MIN

  return base(
    atual ? ESTADO.ATUAL : ESTADO.ANTIGA,
    atual
      ? `Posicao de ${idadeEmTexto(minutos)}.`
      : `Ultima posicao ${idadeEmTexto(minutos)} — acima dos ${JANELA_DE_VIDA_MIN} min esperados. `
        + 'Pode ser veiculo em repouso; confira se ha sinal e alimentacao.',
    {
      placa,
      id_na_plataforma: idNaPlataforma,
      ultima_posicao_em: ultima.quando,
      minutos_desde_a_posicao: minutos,
      idade: idadeEmTexto(minutos),
      // Os tres saem da MESMA posicao: mesma idade para todos, que e o que
      // `minutos_desde_a_posicao` declara. Misturar consultas produziria uma
      // tela internamente contraditoria sem nada ter falhado.
      localizacao: localizacaoDaPosicao(ultima.bruta),
      ignicao: ignicaoDaPosicao(ultima.bruta),
      bloqueio_motor: bloqueioDaPosicao(ultima.bruta),
      suspensao_rastreamento: suspensao,
    }
  )
}
