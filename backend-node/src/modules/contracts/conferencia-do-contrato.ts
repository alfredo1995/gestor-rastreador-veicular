/**
 * Conferir um contrato pela impressao do rodape.
 *
 * ─── O que estava pela metade ─────────────────────────────────────────
 *
 * A v6.8.16 decidiu NAO guardar o PDF: `contracts.conteudo` ja e o retrato
 * congelado, e um arquivo ao lado seria uma segunda copia da mesma verdade —
 * com backup proprio, retencao de LGPD propria, e a chance de divergir do
 * texto. A decisao esta certa e continua de pe.
 *
 * O que ela prometeu em troca foi isto, escrito la:
 *
 *   "o rodape carrega a impressao SHA-256 do conteudo: qualquer copia do
 *    documento se prova vinda do mesmo texto (...) E o que se cita numa
 *    disputa."
 *
 * **E nao havia como conferir.** Nenhuma rota aceitava um hash. Quem tinha o
 * documento via um hexadecimal em toda pagina e nao tinha onde checa-lo: o
 * preco da decisao estava sendo pago sem que o beneficio existisse.
 *
 * ─── A regra que torna isto uma prova, e nao uma consulta ─────────────
 *
 * A coluna `contracts.impressao` e um INDICE, e nao a resposta. A conferencia:
 *
 *   1. acha o candidato pela coluna (busca por prefixo);
 *   2. **RECALCULA** o SHA-256 de `conteudo`;
 *   3. so confirma se o recalculo bater com o que foi perguntado.
 *
 * Sem o passo 2, adulterar a coluna faria o sistema confirmar um documento que
 * nao corresponde ao texto guardado — e a conferencia viraria o oposto do que
 * existe para ser. Ha teste plantando exatamente isso.
 *
 * ─── Por que aceita o codigo CURTO ────────────────────────────────────
 *
 * O rodape imprime 16 caracteres em TODA pagina, e os 64 completos so no bloco
 * de assinatura — decisao da v6.8.16, pelo motivo certo: "pagina solta de
 * contrato circula". Quem tem uma folha tem 16 caracteres. Recusar o codigo
 * curto faria o rodape continuar servindo para nada.
 *
 * ─── O que a resposta NAO diz ─────────────────────────────────────────
 *
 * Nome e CPF saem MASCARADOS, e o conteudo do contrato nao sai.
 *
 * Quem tem o documento ja leu tudo isso — para ele o mascarado basta para
 * reconhecer ("sim, e o mesmo Joao S."). Mas a impressao pode ser encaminhada
 * SEM o documento, e ai a rota estaria entregando o nome e o CPF de um
 * signatario a quem so tem um hash. Conferir e diferente de divulgar: a
 * pergunta que esta sendo respondida e "este documento veio daqui?", e nao
 * "quem assinou?".
 */

import { createHash } from 'node:crypto'

/** Minimo de caracteres aceito: o que o rodape imprime em toda pagina. */
export const MINIMO_DA_IMPRESSAO = 16

/** Uma impressao valida e hexadecimal, de 16 a 64 caracteres. */
export function impressaoValida(v: string): boolean {
  return new RegExp(`^[0-9a-f]{${MINIMO_DA_IMPRESSAO},64}$`).test(v.trim().toLowerCase())
}

/** O SHA-256 do texto. A MESMA funcao que o rodape do PDF usa. */
export function impressaoDoTexto(conteudo: string): string {
  return createHash('sha256').update(conteudo, 'utf8').digest('hex')
}

/**
 * Esconde o miolo, preservando o que permite reconhecer.
 *
 * "JOAO DA SILVA" -> "J*** D* S****". Quem tem o documento confirma que e a
 * mesma pessoa; quem so tem o hash nao fica sabendo quem e.
 */
export function nomeMascarado(nome: string | null | undefined): string | null {
  const limpo = String(nome ?? '').trim()
  if (!limpo) return null
  return limpo
    .split(/\s+/)
    .map((p) => (p.length <= 1 ? p : p[0] + '*'.repeat(p.length - 1)))
    .join(' ')
}

/**
 * Mostra so os tres digitos do meio, que e a convencao dos tribunais para
 * citar CPF em peca publica: identifica sem permitir reuso.
 */
export function documentoMascarado(doc: string | null | undefined): string | null {
  const digitos = String(doc ?? '').replace(/\D/g, '')
  if (!digitos) return null
  if (digitos.length !== 11) return '*'.repeat(Math.max(0, digitos.length - 4)) + digitos.slice(-4)
  return `***.${digitos.slice(3, 6)}.***-**`
}

/** O contrato como a conferencia precisa dele. */
export interface ContratoParaConferir {
  id: bigint | number
  conteudo: string | null
  status: string | null
  assinado_em: Date | null
  assinatura_nome: string | null
  assinatura_cpf: string | null
  empresa_nome?: string | null
}

export interface ResultadoDaConferencia {
  confere: boolean
  /** Por que nao confere, quando nao confere. */
  motivo?: 'formato' | 'nao_encontrado' | 'conteudo_nao_bate'
  documento?: {
    referencia: string
    empresa: string | null
    status: string
    assinado_em: Date | null
    assinado_por: string | null
    documento_do_signatario: string | null
    /** A impressao COMPLETA, recalculada agora a partir do texto guardado. */
    impressao: string
  }
}

/** A referencia que aparece no cabecalho do PDF. */
export function referenciaDoContrato(id: bigint | number): string {
  return `CT-${String(id).padStart(6, '0')}`
}

/**
 * Confere o candidato contra a impressao perguntada.
 *
 * Recebe o contrato ja buscado — a consulta ao banco fica na rota, e assim
 * esta regra e testavel sem banco. O recalculo acontece AQUI, e e o unico
 * lugar que decide se confere.
 */
export function conferir(
  perguntada: string,
  contrato: ContratoParaConferir | null
): ResultadoDaConferencia {
  const pedido = perguntada.trim().toLowerCase()
  if (!impressaoValida(pedido)) return { confere: false, motivo: 'formato' }
  if (!contrato) return { confere: false, motivo: 'nao_encontrado' }

  // O passo que faz disto uma prova: a coluna so apontou o candidato; quem
  // decide e o texto.
  const real = impressaoDoTexto(String(contrato.conteudo ?? ''))
  if (!real.startsWith(pedido)) return { confere: false, motivo: 'conteudo_nao_bate' }

  return {
    confere: true,
    documento: {
      referencia: referenciaDoContrato(contrato.id),
      empresa: contrato.empresa_nome ?? null,
      status: String(contrato.status ?? 'pendente'),
      assinado_em: contrato.assinado_em ?? null,
      assinado_por: nomeMascarado(contrato.assinatura_nome),
      documento_do_signatario: documentoMascarado(contrato.assinatura_cpf),
      impressao: real,
    },
  }
}
