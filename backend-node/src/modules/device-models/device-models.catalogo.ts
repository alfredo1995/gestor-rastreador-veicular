import { chaveDoGrupo } from '../../core/facetas.js'
import { tecnologiaDoHardware } from '../sync/sync.mapeamento.js'

/**
 * O catalogo de modelos que a plataforma conhece.
 *
 * A plataforma (fork do Traccar) NAO tem uma entidade "modelo de rastreador":
 * nao existe `/api/models` para ler. O que ela tem e, em cada dispositivo, o
 * modelo escrito na coluna `hardware` e o fabricante em `vendor` (docs/13,
 * secao 4.1). O catalogo, entao, e o conjunto distinto do que esta em uso —
 * que e justamente a lista que interessa: modelo que ninguem instalou nao
 * precisa de cadastro.
 *
 * Isto aqui e leitura pura: recebe o JSON dos dispositivos e devolve o
 * catalogo. Nao toca banco nem rede, que e o que permite testar contra as
 * respostas reais da plataforma sem subir nada.
 */

export interface ModeloDaPlataforma {
  /** Identificador estavel do modelo: fabricante e nome normalizados. */
  chave: string
  /** O modelo como a plataforma escreve, na grafia mais usada. */
  nome: string
  /** `vendor`, na grafia mais usada. Nulo quando nenhum dispositivo informou. */
  fabricante: string | null
  /** `protocol`, quando a plataforma devolve o campo. */
  protocolo: string | null
  /** 2G/4G/satelite, quando o proprio nome do modelo diz. */
  tecnologia: string | null
  /** Quantos dispositivos usam este modelo la. */
  total: number
  /** Toda grafia crua de `hardware` que caiu neste modelo. */
  variantes: string[]
}

export interface LeituraDoCatalogo {
  modelos: ModeloDaPlataforma[]
  /** Dispositivos lidos. */
  total: number
  /**
   * Dispositivos sem `hardware`. Nao viram modelo — inventar um a partir do
   * nome do veiculo cadastraria "Fiat PALIO FIRE" como modelo de rastreador,
   * que foi o erro que o mapeamento do sync ja teve de desfazer uma vez.
   */
  sem_modelo: number
}

function texto(v: unknown, max: number): string | null {
  const s = String(v ?? '').trim()
  if (!s) return null
  return s.slice(0, max)
}

/** A grafia mais frequente entre as vistas, para o rotulo nao sair do 1 caso raro. */
type Contagem = Map<string, number>

function mais(contagem: Contagem): string | null {
  let melhor: string | null = null
  let maior = 0
  for (const [valor, qtd] of contagem) {
    if (qtd > maior) {
      maior = qtd
      melhor = valor
    }
  }
  return melhor
}

function conta(contagem: Contagem, valor: string | null): void {
  if (!valor) return
  contagem.set(valor, (contagem.get(valor) ?? 0) + 1)
}

/**
 * O catalogo distinto a partir dos dispositivos.
 *
 * Modelo e fabricante sao texto livre digitado por quem cadastra la, entao a
 * mesma coisa chega escrita de varios jeitos (GT06N, gt06n, GT-06N). Agrupar
 * pelo texto cru cadastraria o mesmo modelo tres vezes, e o filtro da tela
 * mostraria tres opcoes que sao uma so. A regra de agrupamento e a mesma dos
 * filtros (core/facetas): ignora caixa, acento, espaco e pontuacao, e nao
 * adivinha erro de letra.
 */
export function catalogoDosDispositivos(brutos: Array<Record<string, unknown>>): LeituraDoCatalogo {
  interface EmMontagem {
    chave: string
    nomes: Contagem
    fabricantes: Contagem
    protocolos: Contagem
    total: number
    variantes: Set<string>
  }
  const porChave = new Map<string, EmMontagem>()
  let semModelo = 0

  for (const d of brutos) {
    const nome = texto(d.hardware, 100)
    if (!nome) {
      semModelo++
      continue
    }
    const fabricante = texto(d.vendor, 100)
    // `protocol` nao esta no contrato do Device do fork (docs/13, 4.1). Se a
    // instalacao devolver, aproveita; se nao, o campo fica vazio e quem
    // cadastra preenche — melhor do que chutar o protocolo pelo nome.
    const protocolo = texto(d.protocol, 50)

    const chave = `${chaveDoGrupo(fabricante)}|${chaveDoGrupo(nome)}`
    let m = porChave.get(chave)
    if (!m) {
      m = {
        chave,
        nomes: new Map(),
        fabricantes: new Map(),
        protocolos: new Map(),
        total: 0,
        variantes: new Set(),
      }
      porChave.set(chave, m)
    }
    m.total++
    m.variantes.add(nome)
    conta(m.nomes, nome)
    conta(m.fabricantes, fabricante)
    conta(m.protocolos, protocolo)
  }

  const modelos = [...porChave.values()]
    .map((m) => {
      const nome = mais(m.nomes)!
      return {
        chave: m.chave,
        nome,
        fabricante: mais(m.fabricantes),
        protocolo: mais(m.protocolos),
        tecnologia: tecnologiaDoHardware(nome),
        total: m.total,
        variantes: [...m.variantes],
      }
    })
    // Maior primeiro: o modelo que domina a frota abre a lista, e a cauda de
    // erro de digitacao fica no fim, onde denuncia o cadastro a arrumar.
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'))

  return { modelos, total: brutos.length, sem_modelo: semModelo }
}

/** A chave de um modelo ja gravado no RASTOR, para casar com o da plataforma. */
export function chaveDoModeloLocal(fabricante: unknown, nome: unknown): string {
  return `${chaveDoGrupo(fabricante)}|${chaveDoGrupo(nome)}`
}
