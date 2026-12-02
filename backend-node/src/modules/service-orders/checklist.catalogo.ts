/**
 * Modelos de check-list de instalacao, por forma do veiculo.
 *
 * POR QUE NO CODIGO, E NAO NO BANCO
 * Os itens nao sao decisao comercial da empresa: sao o que existe para testar
 * num carro e numa moto. Trocar um deles nao e configurar o sistema, e mudar o
 * que se considera uma vistoria — e isso exige tela nova, texto novo e, na
 * pratica, codigo. Mesmo raciocinio de `precos.catalogo.ts`: o QUE existe fica
 * no codigo, o QUANTO custa fica no banco.
 *
 * DE ONDE VIERAM OS ITENS
 * Do sistema que roda hoje na operacao (`check_list.php` e
 * `check_list_moto.php`), item por item, na mesma ordem e nos mesmos grupos.
 * A ordem importa: o tecnico confere andando ao redor do veiculo, e a lista
 * segue esse caminho. Reordenar por "ficar mais bonito" faz ele pular item.
 *
 * OS GRUPOS NAO SAO ENFEITE
 * Na moto, "Seta Lado Direito" aparece DUAS vezes — uma em Frontal, outra em
 * Traseira. Sem o grupo, as duas linhas ficam identicas na tela e no
 * comprovante, e nao da para saber qual das duas o tecnico reprovou. O grupo e
 * o que distingue.
 */

export type FormaDoVeiculo = 'carro' | 'moto'

export interface ItemDeChecklist {
  /** Identificador estavel. Nunca muda, mesmo que o rotulo mude. */
  chave: string
  grupo: string
  rotulo: string
}

/**
 * Estados possiveis de um item.
 *
 * O sistema de origem tinha DOIS ("Funcionando" / "Nao Funcionando OU
 * Inexistente") e isso junta duas coisas diferentes: um carro sem farol de
 * neblina nao tem defeito nenhum, e um carro COM farol de neblina queimado
 * tem. Numa disputa sobre avaria preexistente, e exatamente essa a diferenca
 * que se discute.
 *
 * Os numeros cabem no `SMALLINT` que a coluna `status` ja e — separar os dois
 * casos nao custou migracao.
 */
export const ESTADO_ITEM = {
  /** Testado e nao funciona. E o estado que vira avaria preexistente. */
  NAO_FUNCIONA: 0,
  /** Testado e funciona. */
  FUNCIONA: 1,
  /** O veiculo nao tem esse item. Nao e defeito. */
  NAO_SE_APLICA: 2,
} as const

export type EstadoItem = (typeof ESTADO_ITEM)[keyof typeof ESTADO_ITEM]

export const ESTADOS_VALIDOS: readonly number[] = Object.values(ESTADO_ITEM)

/** Rotulo de cada estado, para tela e comprovante. */
export const ROTULO_DO_ESTADO: Record<number, string> = {
  [ESTADO_ITEM.NAO_FUNCIONA]: 'Não funciona',
  [ESTADO_ITEM.FUNCIONA]: 'Funciona',
  [ESTADO_ITEM.NAO_SE_APLICA]: 'Não se aplica',
}

const CARRO: ItemDeChecklist[] = [
  { chave: 'farois', grupo: 'Elétrica externa', rotulo: 'Faróis' },
  { chave: 'farois_auxiliares', grupo: 'Elétrica externa', rotulo: 'Faróis auxiliares' },
  { chave: 'retrovisor_eletrico', grupo: 'Elétrica externa', rotulo: 'Retrovisor elétrico' },
  { chave: 'limpador_parabrisa', grupo: 'Elétrica externa', rotulo: 'Limpadores de para-brisa' },
  { chave: 'limpador_vigia', grupo: 'Elétrica externa', rotulo: 'Limpador do vigia' },
  { chave: 'pisca_ld', grupo: 'Elétrica externa', rotulo: 'Pisca lado direito' },
  { chave: 'pisca_le', grupo: 'Elétrica externa', rotulo: 'Pisca lado esquerdo' },
  { chave: 'lanternas_freio', grupo: 'Elétrica externa', rotulo: 'Lanternas de freio' },
  { chave: 'luz_marcha_re', grupo: 'Elétrica externa', rotulo: 'Luz de marcha ré' },
  { chave: 'farol_alto', grupo: 'Elétrica externa', rotulo: 'Farol alto' },
  { chave: 'travas_eletricas', grupo: 'Elétrica externa', rotulo: 'Travas elétricas' },
  { chave: 'alarme', grupo: 'Elétrica externa', rotulo: 'Alarme' },

  { chave: 'sinal_farois_principais', grupo: 'Elétrica interna', rotulo: 'Sinal dos faróis principais' },
  { chave: 'sinal_farois_auxiliares', grupo: 'Elétrica interna', rotulo: 'Sinal dos faróis auxiliares' },
  { chave: 'sinal_luz_painel', grupo: 'Elétrica interna', rotulo: 'Sinal de luz acesa no painel' },
  { chave: 'sinal_pisca_ld', grupo: 'Elétrica interna', rotulo: 'Sinal do pisca lado direito' },
  { chave: 'sinal_pisca_le', grupo: 'Elétrica interna', rotulo: 'Sinal do pisca lado esquerdo' },
  { chave: 'sinal_ar_condicionado', grupo: 'Elétrica interna', rotulo: 'Sinal de ar-condicionado ativo' },
  { chave: 'carga_bateria', grupo: 'Elétrica interna', rotulo: 'Carga da bateria' },
  { chave: 'vidros_eletricos', grupo: 'Elétrica interna', rotulo: 'Vidros elétricos' },
  { chave: 'buzina', grupo: 'Elétrica interna', rotulo: 'Buzina' },
]

const MOTO: ItemDeChecklist[] = [
  { chave: 'farol', grupo: 'Frontal', rotulo: 'Farol' },
  { chave: 'farol_alto', grupo: 'Frontal', rotulo: 'Farol alto' },
  { chave: 'lanterna_adicional', grupo: 'Frontal', rotulo: 'Lanterna adicional' },
  { chave: 'seta_frontal_ld', grupo: 'Frontal', rotulo: 'Seta lado direito' },
  { chave: 'seta_frontal_le', grupo: 'Frontal', rotulo: 'Seta lado esquerdo' },
  { chave: 'luz_painel', grupo: 'Frontal', rotulo: 'Luz do painel' },
  { chave: 'buzina', grupo: 'Frontal', rotulo: 'Buzina' },

  { chave: 'seta_traseira_le', grupo: 'Traseira', rotulo: 'Seta lado esquerdo' },
  { chave: 'seta_traseira_ld', grupo: 'Traseira', rotulo: 'Seta lado direito' },
  { chave: 'luz_freio', grupo: 'Traseira', rotulo: 'Luz de freio' },
  { chave: 'luz_placa', grupo: 'Traseira', rotulo: 'Luz da placa' },
  { chave: 'seta_reboque_le', grupo: 'Traseira', rotulo: 'Seta do reboque, lado esquerdo' },
  { chave: 'seta_reboque_ld', grupo: 'Traseira', rotulo: 'Seta do reboque, lado direito' },
  { chave: 'freio_reboque', grupo: 'Traseira', rotulo: 'Freio do reboque' },
  { chave: 'carga_bateria', grupo: 'Traseira', rotulo: 'Carga da bateria' },
]

export const MODELOS: Record<FormaDoVeiculo, ItemDeChecklist[]> = {
  carro: CARRO,
  moto: MOTO,
}

export const FORMAS: readonly FormaDoVeiculo[] = ['carro', 'moto']

/**
 * Chave repetida dentro do mesmo modelo apagaria um item silenciosamente:
 * `saveChecklist` grava por `item`, e a segunda linha viraria a primeira no
 * comprovante. Quebrar na carga do modulo e melhor que descobrir isso na
 * primeira instalacao.
 */
for (const [forma, itens] of Object.entries(MODELOS)) {
  const vistas = new Set<string>()
  for (const it of itens) {
    if (vistas.has(it.chave)) {
      throw new Error(`Checklist de ${forma}: chave "${it.chave}" declarada duas vezes.`)
    }
    vistas.add(it.chave)
  }
}

/**
 * Palavras que identificam duas rodas no texto livre de `vehicles.tipo_veiculo`.
 *
 * Esse campo NAO e uma lista fechada: quem o preenche e a consulta de placa de
 * terceiro (wdapi2), e ela devolve o que quiser — "MOTOCICLETA", "CICLOMOTOR",
 * "Motoneta". Por isso a classificacao e por palavra contida, e nao por
 * igualdade.
 */
const PALAVRAS_DE_DUAS_RODAS = [
  'moto', 'motoneta', 'motociclo', 'ciclomotor', 'triciclo', 'quadriciclo', 'scooter',
]

function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

/**
 * SUGESTAO de modelo a partir do tipo do veiculo. Sugestao, e nao decisao: quem
 * escolhe e o tecnico, que esta olhando para o veiculo.
 *
 * O padrao e `carro` porque e o caso comum da operacao (403 veiculos, quase
 * todos automoveis) e porque o erro nessa direcao e visivel — o tecnico ve
 * "Limpador do vigia" numa moto e troca o modelo. Ao contrario, a lista curta
 * da moto num carro parece simplesmente uma lista curta.
 */
export function formaSugerida(tipoVeiculo?: string | null): FormaDoVeiculo {
  const t = semAcento(String(tipoVeiculo ?? '')).toLowerCase()
  return PALAVRAS_DE_DUAS_RODAS.some((p) => t.includes(p)) ? 'moto' : 'carro'
}

export function ehFormaValida(v: unknown): v is FormaDoVeiculo {
  return v === 'carro' || v === 'moto'
}

export function modeloDeChecklist(forma: FormaDoVeiculo): ItemDeChecklist[] {
  return MODELOS[forma]
}

// ============================================================
// AS DUAS PASSAGENS
// ============================================================

/**
 * Quando a resposta foi dada.
 *
 * ─── Por que duas, e o que cada uma prova ─────────────────────────────
 * O catalogo acima nasceu como vistoria de AVARIA PREEXISTENTE: o tecnico
 * chega, testa o que ja esta quebrado, e isso o defende da acusacao de ter
 * quebrado. Essa e a passagem ANTES, e ate 27/08/2026 era a unica que existia.
 *
 * Faltava a metade que protege o CLIENTE. Sem a segunda passagem, ninguem
 * consegue responder "o limpador funcionava quando o tecnico saiu?" — e essa e
 * a pergunta de toda reclamacao pos-instalacao.
 *
 * ─── A mesma lista nas duas, de proposito ─────────────────────────────
 * Nao ha catalogo separado para o DEPOIS. Se as duas listas fossem
 * diferentes, a comparacao so cobriria a intersecao — e o item que ficasse so
 * numa delas nunca poderia ser comparado, que e justamente onde a divergencia
 * costuma estar.
 */
export const MOMENTO = {
  /** Na chegada: o que ja estava quebrado. Protege o instalador. */
  ANTES: 'antes',
  /** Na saida: o que continua funcionando. Protege o cliente. */
  DEPOIS: 'depois',
} as const

export type MomentoDoChecklist = (typeof MOMENTO)[keyof typeof MOMENTO]

export const MOMENTOS_VALIDOS: readonly string[] = Object.values(MOMENTO)

export function ehMomentoValido(v: unknown): v is MomentoDoChecklist {
  return typeof v === 'string' && MOMENTOS_VALIDOS.includes(v)
}

/** Uma linha ja gravada, no minimo que a comparacao precisa. */
export interface RespostaGravada {
  chave: string | null
  item: string
  status: number
  momento: string
  observacao?: string | null
}

/**
 * O que aconteceu com UM item entre as duas passagens.
 *
 * `piorou` e o unico campo que alguem realmente procura: e a lista curta que
 * um gerente le antes de responder a uma reclamacao.
 */
export interface MudancaDeItem {
  chave: string
  item: string
  antes: number | null
  depois: number | null
  /** Funcionava antes e nao funciona depois. */
  piorou: boolean
  /** Nao funcionava antes e passou a funcionar. */
  melhorou: boolean
}

/**
 * Compara as duas passagens.
 *
 * ─── Por que a comparacao vale mais que as duas listas ────────────────
 * Ter antes e depois lado a lado num comprovante de 21 itens obriga quem le a
 * conferir 21 pares para achar o unico que mudou. Numa reclamacao, o que se
 * quer saber e "a instalacao quebrou alguma coisa?" — e essa e uma pergunta de
 * uma linha, nao de vinte e uma.
 *
 * ─── Por que `NAO_SE_APLICA` nao conta como piora ─────────────────────
 * Ir de "funciona" para "nao se aplica" nao e o item ter quebrado: e o tecnico
 * ter corrigido a propria classificacao ao olhar melhor (o carro nao tinha
 * farol de neblina, ele marcou errado na chegada). Tratar isso como avaria
 * encheria a lista de falso alarme e faria ninguem olhar a lista.
 *
 * Piora e SO `FUNCIONA` -> `NAO_FUNCIONA`, que e a unica transicao que
 * significa "estava bom e agora nao esta".
 *
 * ─── Item respondido em uma so passagem ───────────────────────────────
 * Entra na lista com `null` do lado que falta, e NAO conta como piora. Ele diz
 * "esta incompleto", nao "quebrou" — e a diferenca importa porque a segunda
 * passagem pode simplesmente nao ter sido feita ainda.
 */
export function compararPassagens(linhas: RespostaGravada[]): {
  itens: MudancaDeItem[]
  piorou: MudancaDeItem[]
  total_antes: number
  total_depois: number
} {
  const porChave = new Map<string, { item: string; antes: number | null; depois: number | null }>()

  for (const l of linhas) {
    // Item sem chave (digitado a mao, fora do catalogo) nao tem como ser
    // pareado: nao ha identificador estavel dos dois lados.
    if (!l.chave) continue
    const atual = porChave.get(l.chave) ?? { item: l.item, antes: null, depois: null }
    if (l.momento === MOMENTO.DEPOIS) atual.depois = l.status
    else atual.antes = l.status
    porChave.set(l.chave, atual)
  }

  const itens: MudancaDeItem[] = [...porChave.entries()].map(([chave, v]) => ({
    chave,
    item: v.item,
    antes: v.antes,
    depois: v.depois,
    piorou: v.antes === ESTADO_ITEM.FUNCIONA && v.depois === ESTADO_ITEM.NAO_FUNCIONA,
    melhorou: v.antes === ESTADO_ITEM.NAO_FUNCIONA && v.depois === ESTADO_ITEM.FUNCIONA,
  }))

  return {
    itens,
    piorou: itens.filter((i) => i.piorou),
    total_antes: linhas.filter((l) => l.momento !== MOMENTO.DEPOIS).length,
    total_depois: linhas.filter((l) => l.momento === MOMENTO.DEPOIS).length,
  }
}
