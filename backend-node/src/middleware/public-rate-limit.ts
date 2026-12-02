import type { RequestHandler } from 'express'
import { rateLimit } from '../core/security.js'
import { HttpError } from '../core/response.js'
import { ipDoCliente } from '../core/ip-do-cliente.js'

/**
 * Freio para as rotas PUBLICAS (sem autenticacao).
 *
 * Quatro rotas do sistema ficam abertas na internet por necessidade — o
 * cliente final acessa sem login:
 *
 *   /contracts/sign/:token   assinatura digital de contrato
 *   /portal/nps/:token       resposta da pesquisa de satisfacao
 *   /portal/indique/:code    landing do programa de indicacao
 *   /bot/webhook             webhook do WhatsApp
 *
 * Nenhuma tinha limite algum. Duas consequencias:
 *
 * 1. Enumeracao. Os tokens de contrato e NPS sao fortes (randomBytes de 32 e
 *    24 bytes), mas o `referral_code` NAO e gerado por codigo nenhum — vem
 *    preenchido de fora e pode ser curto e sequencial. Sem freio, varrer o
 *    espaco de codigos e barato, e cada acerto revela nome de cliente e nome
 *    da empresa.
 *
 * 2. Carga. Toda chamada vai ao banco. O webhook do bot e o pior caso: para
 *    cada tenant com bot ativo ele roda um LIKE sobre uma expressao que
 *    nenhum indice cobre.
 *
 * O limite e por IP, generoso o bastante para nao atrapalhar uso legitimo —
 * um cliente abre o proprio contrato poucas vezes — e apertado o bastante
 * para inviabilizar varredura. O bloqueio devolve 429 e, pelo tratador de
 * erros, gera registro de acesso negado.
 */

export interface LimitePublico {
  /** Nome da acao no contador. Separe por rota para nao misturar orcamentos. */
  acao: string
  tentativas: number
  janelaSegundos: number
}

export function limitarRotaPublica(limite: LimitePublico): RequestHandler {
  return async (req, _res, next) => {
    try {
      const ip = ipDoCliente(req)
      const permitido = await rateLimit(limite.acao, ip, limite.tentativas, limite.janelaSegundos)
      if (!permitido) {
        next(new HttpError(429, 'Muitas requisicoes. Tente novamente em alguns minutos.'))
        return
      }
      next()
    } catch {
      // rateLimit ja e fail-open internamente; se algo escapar, nao e o
      // limitador que deve derrubar a requisicao. O erro nao e amarrado
      // porque nao ha o que fazer com ele aqui — e o `catch` sem binding
      // torna isso explicito, em vez de deixar uma variavel morta.
      next()
    }
  }
}

/**
 * Limites por rota. Valores pensados no uso real de cada uma:
 * assinar contrato e responder pesquisa sao acoes raras por pessoa; o webhook
 * recebe rajadas legitimas do provedor de WhatsApp e precisa de folga maior.
 */
export const LIMITES = {
  assinaturaContrato: { acao: 'pub_contrato', tentativas: 30, janelaSegundos: 300 },
  pesquisaNps: { acao: 'pub_nps', tentativas: 30, janelaSegundos: 300 },
  indicacao: { acao: 'pub_indicacao', tentativas: 20, janelaSegundos: 300 },
  webhookBot: { acao: 'pub_bot', tentativas: 300, janelaSegundos: 60 },
  // Notificacao de pagamento. Folga suficiente para a reentrega legitima do
  // provedor (que reenvia ate receber 200), e apertado o bastante para nao
  // servir de varredura de `provider_id` a partir da internet.
  webhookPagamento: { acao: 'pub_pagamento', tentativas: 120, janelaSegundos: 60 },
  // Fatura aberta pelo link da regua. O cliente costuma abrir, sair para o
  // aplicativo do banco e voltar — por isso a folga e maior que a do contrato,
  // que se assina uma vez so. Ainda assim apertado: e a unica rota publica que
  // mostra valor, vencimento e nome, e um limite largo a transformaria em
  // ferramenta de varredura de token.
  faturaPublica: { acao: 'pub_fatura', tentativas: 60, janelaSegundos: 300 },
  // Conferencia de contrato pela impressao do rodape. Apertada de proposito:
  // quem confere um documento faz isso uma ou duas vezes, e um limite largo
  // transformaria a rota em varredura de hash. Os 16 caracteres do rodape sao
  // 64 bits — adivinhar e inviavel —, mas o limite tira ate a tentativa.
  conferenciaContrato: { acao: 'pub_conferencia', tentativas: 20, janelaSegundos: 300 },
  // Marca do dominio (aba, icone, manifesto do PWA). Folgado de proposito: e
  // chamado a CADA carga do painel, inclusive antes do login e por quem so
  // deixou a tela aberta e voltou. Um limite apertado aqui nao protege nada —
  // a resposta e a mesma que a tela de login ja mostra — e transformaria
  // recarregar a pagina em "muitas requisicoes".
  marca: { acao: 'pub_marca', tentativas: 240, janelaSegundos: 300 },
} as const
