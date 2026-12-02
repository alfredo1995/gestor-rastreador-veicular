/**
 * Como o APLICATIVO pinta e escreve o resultado de "o rastreador esta
 * transmitindo?".
 *
 * ─── Por que isto e um arquivo separado, e em `lib/` ──────────────────
 *
 * Nada aqui importa React Native, de proposito: `mobile/src/lib/` e a pasta
 * que a suite do BACKEND consegue testar (ver o `tsconfig.json` ao lado, e
 * `png.ts`/`assinatura.ts`, que ja seguem esse caminho). O aplicativo nao tem
 * suite propria — o unico guarda dele e o `tsc`, que confere tipo e nao
 * confere julgamento.
 *
 * E aqui ha julgamento de sobra: decidir QUE COR um resultado recebe e decidir
 * se o tecnico vai desmontar o painel do carro ou ir embora. Deixar essa regra
 * dentro do componente a colocaria no unico lugar do repositorio onde nao ha
 * como prova-la. O teste vive em
 * `backend-node/src/modules/service-orders/transmissao-no-app.test.ts`.
 *
 * ─── Tres cores, e nao duas ───────────────────────────────────────────
 *
 * Vermelho e reprovacao MEDIDA: o aparelho esta na plataforma e esta calado.
 * Ambar e "nao deu para medir" — a empresa e manual, a placa nao tem par la, a
 * plataforma nao respondeu. Pintar isso de vermelho manda o tecnico procurar
 * defeito num aparelho que talvez esteja perfeito, por causa de um servidor
 * fora do ar; pintar de verde encerra a instalacao de um aparelho mudo. As
 * duas cores erradas custam caro, em direcoes opostas.
 *
 * E a mesma separacao que o servidor faz em `transmissao.ts`, onde
 * `transmitindo` e `true | false | null` — aqui ela so ganha cor.
 */

/** As cores do sistema iOS, iguais as de `mobile/src/theme.ts`. */
const VERDE = '#34C759'
const VERMELHO = '#FF3B30'
const AMBAR = '#FF9500'
const CINZA = '#8E8E93'

export interface VisualDoVeredito {
  cor: string
  rotulo: string
}

/**
 * Um visual para CADA status que o servidor sabe devolver.
 *
 * A guarda no backend confere esta lista contra a constante `TRANSMISSAO` de
 * `transmissao.ts`: status novo la sem entrada aqui faria o aplicativo medir a
 * transmissao e nao mostrar nada — a tela ficaria igual a de quem nunca
 * apertou o botao, que e o pior resultado possivel para uma conferencia.
 */
export const VISUAL_DA_TRANSMISSAO: Record<string, VisualDoVeredito> = {
  transmitindo: { cor: VERDE, rotulo: 'Transmitindo' },
  sem_posicao: { cor: VERMELHO, rotulo: 'Sem posição' },
  posicao_antiga: { cor: VERMELHO, rotulo: 'Posição antiga' },
  sem_montagem: { cor: AMBAR, rotulo: 'Falta montar' },
  sem_veiculo: { cor: AMBAR, rotulo: 'Sem placa' },
  sem_vinculo: { cor: AMBAR, rotulo: 'Sem par na plataforma' },
  sem_plataforma: { cor: CINZA, rotulo: 'Modo manual' },
  plataforma_indisponivel: { cor: AMBAR, rotulo: 'Plataforma fora do ar' },
}

/**
 * A SEGUNDA pergunta: transmitindo, sim — mas DE ONDE?
 *
 * IMEI trocado na montagem (um digito, ou o aparelho de cima da caixa) faz a
 * montagem apontar para um rastreador que esta em outro carro, ou na
 * prateleira do escritorio. Esse aparelho esta ligado, entao reporta posicao,
 * entao "Transmitindo" aparece em verde e a instalacao e encerrada. O cliente
 * descobre semanas depois, abrindo o mapa e vendo o carro de outra pessoa.
 *
 * Por isso a divergencia e VERMELHA mesmo com a transmissao verde: e o unico
 * aviso que existe antes de a fatura sair.
 */
export const VISUAL_DO_LOCAL: Record<string, VisualDoVeredito> = {
  confere: { cor: VERDE, rotulo: 'Local confere' },
  divergente: { cor: VERMELHO, rotulo: 'Local divergente' },
  sem_referencia: { cor: AMBAR, rotulo: 'Sem referência para comparar' },
  sem_coordenada: { cor: CINZA, rotulo: 'Posição sem GPS' },
}

/**
 * O status do local que NAO vira quadro, de proposito.
 *
 * `nao_medido` significa "nao houve posicao para comparar" — e a linha de cima
 * ja disse por que. Repetir aqui encheria a tela de um aviso que nao pede acao
 * nenhuma, e aviso que nao pede acao ensina a ignorar os que pedem.
 *
 * Fica declarado em vez de simplesmente faltar no mapa para que a guarda
 * consiga distinguir DECISAO de esquecimento: sem esta lista, qualquer status
 * novo que alguem esquecesse de pintar passaria como se tambem fosse
 * intencional.
 */
export const LOCAL_SEM_QUADRO = ['nao_medido']

/** "180 m" / "2,4 km" — a mesma regra de `core/distancia.ts`, no celular. */
export function distanciaEmTexto(metros: number | null | undefined): string | null {
  if (metros === null || metros === undefined || !Number.isFinite(metros)) return null
  if (metros < 1000) return `${Math.round(metros)} m`
  return `${(metros / 1000).toFixed(1).replace('.', ',')} km`
}

/**
 * A frase do veredito do local.
 *
 * Escrita aqui, e nao recebida pronta, porque este quadro tambem aparece na
 * RELEITURA da ordem — quando so existem o status e a distancia gravados, e
 * nao a mensagem que o servidor montou. Se dependesse da frase do backend,
 * reabrir a OS mostraria o quadro do local em branco justamente na consulta
 * que nao gasta chamada a plataforma.
 */
export function textoDoLocal(
  local: { status?: string | null; distancia_m?: number | null } | null | undefined
): string {
  const quanto = distanciaEmTexto(local?.distancia_m)

  if (local?.status === 'confere') {
    return quanto
      ? `A posição reportada fica a ${quanto} do local do atendimento.`
      : 'A posição reportada fica no local do atendimento.'
  }
  if (local?.status === 'divergente') {
    return `A posição reportada fica a ${quanto ?? 'muita distância'} do local do atendimento. `
      + 'Confira se o IMEI montado é o do aparelho que está neste veículo — '
      + 'rastreador de outro carro também responde "transmitindo".'
  }
  if (local?.status === 'sem_referencia') {
    return 'Falta uma coordenada do atendimento para comparar. Tire a foto da instalação '
      + '(ou colha a assinatura) com o GPS do celular ligado e confira de novo.'
  }
  return 'A posição veio sem coordenada utilizável, então não há como conferir o local.'
}

export interface LinhaDeEstado {
  rotulo: string
  valor: string
  cor: string
  /** `true` quando o estado pede que alguem olhe — e so nesses a cor destaca. */
  atencao: boolean
}

/**
 * As tres linhas de estado do aparelho: ignicao, corte de motor e suspensao.
 *
 * ─── Por que "nao informado" e uma resposta, e nao um campo escondido ──
 *
 * A tentacao e omitir a linha quando o valor e `null`. Seria errado: quem
 * confere uma instalacao precisa saber a DIFERENCA entre "o aparelho disse que
 * o motor esta liberado" e "este aparelho nao sabe responder isso". A primeira
 * e uma medicao; a segunda e uma limitacao do equipamento que o vendedor
 * precisa conhecer antes de prometer bloqueio ao cliente. Escondendo a linha,
 * as duas viram a mesma coisa: silencio.
 *
 * ─── Por que os DOIS bloqueios aparecem separados ─────────────────────
 *
 * `bloqueio_motor` para o carro; `suspensao_rastreamento` corta o servico de
 * quem nao pagou e nao para nada. Um rotulo unico "Bloqueado" faria alguem
 * mandar guincho para um veiculo que esta rodando — ou garantir ao cliente que
 * o carro esta livre com o motor cortado.
 *
 * ─── Sobre a cor ──────────────────────────────────────────────────────
 *
 * Verde so para a ignicao ligada, que e o estado que o tecnico esta tentando
 * produzir. Motor bloqueado e rastreamento suspenso sao AMBAR e nao vermelho:
 * sao estados excepcionais mas legitimos — o carro de um inadimplente esta
 * corretamente suspenso —, e vermelho aqui competiria com o veredito da
 * transmissao, que e o que de fato reprova a instalacao.
 */
export function estadoEmLinhas(r: {
  ignicao?: number | null
  bloqueio_motor?: boolean | null
  suspensao_rastreamento?: { suspenso?: boolean | null } | null
} | null | undefined): LinhaDeEstado[] {
  const NAO_INFORMADO = { valor: 'Não informado', cor: '#8E8E93', atencao: false }

  const ignicao: LinhaDeEstado = r?.ignicao === 1
    ? { rotulo: 'Ignição', valor: 'Ligada', cor: '#34C759', atencao: false }
    : r?.ignicao === 0
      ? { rotulo: 'Ignição', valor: 'Desligada', cor: '#8E8E93', atencao: false }
      : { rotulo: 'Ignição', ...NAO_INFORMADO }

  const motor: LinhaDeEstado = r?.bloqueio_motor === true
    ? { rotulo: 'Motor', valor: 'BLOQUEADO', cor: '#FF9500', atencao: true }
    : r?.bloqueio_motor === false
      ? { rotulo: 'Motor', valor: 'Liberado', cor: '#8E8E93', atencao: false }
      : { rotulo: 'Motor', ...NAO_INFORMADO }

  const suspenso = r?.suspensao_rastreamento?.suspenso
  const rastreamento: LinhaDeEstado = suspenso === true
    ? { rotulo: 'Rastreamento', valor: 'SUSPENSO', cor: '#FF9500', atencao: true }
    : suspenso === false
      ? { rotulo: 'Rastreamento', valor: 'Ativo', cor: '#8E8E93', atencao: false }
      : { rotulo: 'Rastreamento', ...NAO_INFORMADO }

  return [ignicao, motor, rastreamento]
}

/** "-23,55052, -46,63331" — o que se le e se copia, com virgula decimal. */
export function coordenadaEmTexto(
  loc: { latitude?: number | null; longitude?: number | null } | null | undefined
): string | null {
  if (typeof loc?.latitude !== 'number' || typeof loc?.longitude !== 'number') return null
  const f = (n: number) => n.toFixed(5).replace('.', ',')
  return `${f(loc.latitude)}, ${f(loc.longitude)}`
}

/**
 * A cor da MOLDURA do quadro — o pior dos dois vereditos, nao o da transmissao.
 *
 * Aparelho falando em verde com o local divergente e o caso perigoso: quase
 * sempre e o rastreador de outro carro. Um quadro verde com um aviso vermelho
 * pequeno dentro e lido como "aprovado" por quem esta com pressa, no sol, ao
 * lado do veiculo — que e exatamente a situacao em que esta tela e usada.
 */
export function corDaMoldura(
  statusDaTransmissao: string | null | undefined,
  statusDoLocal: string | null | undefined
): string | null {
  if (statusDoLocal === 'divergente') return VERMELHO
  return VISUAL_DA_TRANSMISSAO[statusDaTransmissao ?? '']?.cor ?? null
}
