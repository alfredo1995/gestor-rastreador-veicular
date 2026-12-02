/**
 * A PLACA QUE NASCE COM O CLIENTE.
 *
 * ─── O que estava faltando (08/10/2026) ──────────────────────────────
 *
 * Cadastrar o cliente e cadastrar o veiculo dele eram duas telas, duas idas e
 * duas digitacoes. E a placa e a unidade que vira dinheiro: e nela que o
 * rastreador e montado e por ela que a mensalidade e cobrada (ver
 * `vehicles/plano-da-placa.ts`). Enquanto ela nao existe nao ha o que
 * instalar, o que faturar nem o que comissionar — o cliente fica cadastrado e
 * parado.
 *
 * Pior: o FUNIL ja perguntava a placa. `client_leads` tem `veiculo_placa`,
 * `veiculo_marca`, `veiculo_modelo`, `veiculo_ano`, `veiculo_tipo` e
 * `veiculo_cor`, e "Converter em Cliente" copiava nome, documento, telefone,
 * endereco e valor — e DESCARTAVA os seis campos do veiculo, sem avisar. O
 * vendedor digitava a placa na proposta e alguem a digitava de novo depois,
 * noutra tela, olhando o mesmo papel.
 *
 * ─── Por que dentro da transacao de quem chama ───────────────────────
 *
 * Cliente gravado e veiculo perdido e o pior desfecho possivel: a frota fica
 * faltando uma placa sem nada acusando, e quem tentasse de novo criaria o
 * SEGUNDO cadastro da mesma pessoa. Nascem no mesmo commit ou nenhum dos dois
 * nasce — e ai a tela continua no formulario, com o que foi digitado.
 *
 * ─── Por que RECUSA em vez de ignorar ────────────────────────────────
 *
 * Os dois motivos pelos quais a placa nao pode ser gravada — cota de veiculos
 * estourada e placa ja cadastrada — sao fatos que alguem precisa resolver.
 * Criar o cliente "quase certo", sem a placa e sem dizer, seria exatamente o
 * silencio que este arquivo existe para acabar: o cadastro diria sucesso e a
 * placa que a operacao espera nao estaria em lugar nenhum.
 */

import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { errors } from '../../core/response.js'
import {
  exigirVagaNoPlano,
  criarNaTransacao as criarVeiculoNaTransacao,
} from '../vehicles/vehicles.service.js'

/**
 * O veiculo como o cadastro do cliente o aceita.
 *
 * E um SUBCONJUNTO do corpo de `POST /vehicles`: `client_id` nao vem (o dono e
 * o cliente que esta nascendo — aceitar outro seria convite a gravar a placa
 * no nome errado) e `plan_id` tambem nao, porque atribuir plano le o veiculo
 * ja comitado (`definirPlanoDaPlaca`) e aqui ele ainda nao existe. O preco da
 * placa continua saindo da tela de Veiculos, uma a uma ou em lote.
 *
 * Os anos sao texto livre como no cadastro de veiculo, e nao `.max(4)`: a
 * consulta de placa devolve "2021/2022" em alguns retornos e a gravacao
 * recorta para quatro (`truncateYears`). Recusar aqui trocaria um dado
 * aproveitavel por um 422 no meio do cadastro do cliente.
 */
export const veiculoDoCadastroSchema = z.object({
  placa: z.string().min(1).max(10),
  marca: z.string().max(100).optional().nullable(),
  modelo: z.string().max(100).optional().nullable(),
  ano: z.string().optional().nullable(),
  ano_fabricacao: z.string().optional().nullable(),
  ano_modelo: z.string().optional().nullable(),
  cor: z.string().max(30).optional().nullable(),
  tipo: z.string().max(50).optional().nullable(),
  tipo_veiculo: z.string().max(50).optional().nullable(),
  combustivel: z.string().max(50).optional().nullable(),
  chassi: z.string().max(50).optional().nullable(),
  renavam: z.string().max(20).optional().nullable(),
  municipio: z.string().max(100).optional().nullable(),
  uf: z.string().max(2).optional().nullable(),
})

export type VeiculoDoCadastro = z.infer<typeof veiculoDoCadastroSchema>

/** Quantos caracteres tem uma placa brasileira — antiga ou Mercosul. */
export const TAMANHO_DA_PLACA = 7

/**
 * A placa como ela e comparada e gravada: so letra e numero, em maiuscula.
 *
 * O mesmo tratamento da tela de Veiculos (`placaLimpa`). Existe no servidor
 * porque a tela nao e o unico caminho: a conversao de lead traz a placa como o
 * vendedor digitou, e o funil aceita "ABC-1D23".
 */
export function placaNormalizada(valor: unknown): string {
  return String(valor ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}

/** Tem placa para valer neste pedido de cadastro? */
export function temPlaca(bruto: unknown): boolean {
  if (!bruto || typeof bruto !== 'object') return false
  return placaNormalizada((bruto as { placa?: unknown }).placa).length > 0
}

/**
 * A placa ja esta nesta empresa? Devolve a linha e o dono dela.
 *
 * Compara SEM mascara dos dois lados: o cadastro antigo guardou "ABC-1D23" e o
 * novo guarda "ABC1D23". Sem isso, a mesma placa entraria duas vezes com
 * grafias diferentes — e duas placas iguais sao duas cobrancas.
 *
 * `vehicles` nao tem indice unico de placa por empresa (conferido em
 * 08/10/2026), entao esta e a UNICA barreira: o banco nao recusa a segunda.
 */
async function placaJaCadastrada(
  tx: Prisma.TransactionClient,
  tenantId: number,
  placa: string,
): Promise<{ dono: string | null } | null> {
  const linhas = await tx.$queryRaw<Array<{ nome: string | null }>>`
    SELECT c.nome
      FROM vehicles v
      LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
     WHERE v.tenant_id = ${BigInt(tenantId)}
       AND UPPER(REPLACE(REPLACE(v.placa, '-', ''), ' ', '')) = ${placa}
     LIMIT 1
  `
  const l = linhas[0]
  return l ? { dono: l.nome } : null
}

/**
 * Grava a placa do cliente que acabou de nascer, na MESMA transacao.
 *
 * Devolve a placa gravada (normalizada) ou `null` quando o pedido nao trouxe
 * veiculo — o retorno e o que a resposta da API usa para DIZER que a placa foi
 * cadastrada, em vez de o operador ter de ir conferir noutra tela.
 */
export async function criarVeiculoDoCadastro(
  tx: Prisma.TransactionClient,
  bruto: unknown,
  tenantId: number,
  clientId: bigint,
): Promise<string | null> {
  if (!temPlaca(bruto)) return null

  const veiculo = veiculoDoCadastroSchema.parse(bruto)
  const placa = placaNormalizada(veiculo.placa)

  // Placa pela metade nao e placa. O campo e OPCIONAL: quem o preencheu quis
  // cadastrar o veiculo, e um "ABC1" gravado viraria uma linha que nenhuma
  // consulta de Detran, montagem ou fatura consegue usar — e que ninguem
  // procuraria, porque o cadastro disse sucesso.
  if (placa.length !== TAMANHO_DA_PLACA) {
    throw errors.unprocessable(
      `Placa incompleta ("${veiculo.placa}"). A placa tem ${TAMANHO_DA_PLACA} caracteres ` +
      '— deixe o campo vazio se ainda não souber qual é.'
    )
  }

  // A cota do plano da PLATAFORMA (quantos veiculos a empresa contratou). A
  // mesma conferencia de `POST /vehicles`, com a transacao em vez do cliente
  // global: abrir uma segunda conexao com a transacao aberta e como se trava
  // pool pequeno.
  await exigirVagaNoPlano(tenantId, tx)

  const existente = await placaJaCadastrada(tx, tenantId, placa)
  if (existente) {
    throw errors.unprocessable(
      `A placa ${placa} já está cadastrada nesta empresa` +
      (existente.dono ? ` (cliente ${existente.dono})` : ' (sem cliente vinculado)') +
      '. O cliente NÃO foi criado. Deixe o campo da placa vazio para cadastrar ' +
      'só o cliente, ou transfira o veículo pela tela de Veículos.'
    )
  }

  await criarVeiculoNaTransacao(tx, { ...veiculo, placa, client_id: clientId }, tenantId)
  return placa
}
