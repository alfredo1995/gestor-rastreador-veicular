import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderMessage } from './dunning.worker.js'
import { semComentarios } from '../../test-support/sem-comentarios.js'

/**
 * A REGUA PADRAO (`prisma/seed-regua.mjs`) — o que ela promete tem de existir.
 *
 * ─── O defeito que este arquivo existe para pegar ─────────────────────
 * `renderMessage` troca `{cliente_nome}` pelo nome e **devolve o proprio
 * `{fulano}`** quando a chave nao existe. Nao lanca, nao avisa, nao registra:
 * a mensagem sai com a chave crua e quem le e o CLIENTE.
 *
 * Ja aconteceu neste sistema — `{telefone}` numa mensagem, `{numero}` no
 * codigo, e nada acusou. Uma letra trocada num seed que nao roda em teste
 * nenhum vira "Ola, {cliete_nome}!" no WhatsApp de 110 pessoas.
 *
 * ─── Por que o teste le o SEED, e nao uma copia ───────────────────────
 * Copiar os textos para ca criaria duas verdades: alguem corrige o seed, o
 * teste continua verde sobre o texto velho, e a guarda passa a proteger algo
 * que nao esta mais em producao. Aqui o arquivo de verdade e lido como texto.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SEED = path.resolve(AQUI, '../../../prisma/seed-regua.mjs')

/**
 * As chaves que `montarVariaveis` (dunning.worker.ts) entrega.
 *
 * Escritas a mao de proposito: se alguem REMOVER uma variavel de la, o teste
 * abaixo continua passando — mas o outro, que compara com a fonte, reprova.
 */
const VARIAVEIS = ['cliente_nome', 'valor', 'vencimento', 'numero', 'link']

const fonteDoSeed = () => fs.readFileSync(SEED, 'utf8')

/** Toda `{chave}` que aparece dentro das mensagens e assuntos do seed. */
function chavesUsadas(): string[] {
  const src = fonteDoSeed()
  // So o bloco dos passos: o cabecalho do arquivo cita `{telefone}` e
  // `{numero}` ao CONTAR a historia do defeito, e contar nao e usar.
  const ini = src.indexOf('const PASSOS = [')
  const fim = src.indexOf('\nfunction resumo(')
  expect(ini, 'nao achei o bloco PASSOS no seed').toBeGreaterThan(-1)
  const bloco = src.slice(ini, fim > ini ? fim : undefined)

  // `(?<!\$)` exclui a interpolacao do JavaScript: `${DIAS_ATE_A_SUSPENSAO}` e o
  // seed montando o texto, e nao uma variavel que `montarVariaveis` precise entregar.
  // Sem isso, derivar qualquer numero no texto faz esta guarda acusar falso.
  return [...new Set([...bloco.matchAll(/(?<!\$)\{(\w+)\}/g)].map((m) => m[1] ?? ''))]
}

describe('regua de cobranca padrao', () => {
  it('toda variavel usada nas mensagens existe de verdade', () => {
    const desconhecidas = chavesUsadas().filter((k) => !VARIAVEIS.includes(k))

    expect(
      desconhecidas,
      'Variavel que `montarVariaveis` nao entrega. `renderMessage` devolve a ' +
        'chave crua, e quem le a mensagem e o cliente:\n  ' + desconhecidas.join('\n  ')
    ).toEqual([])
  })

  /**
   * O espelho: a lista acima tem de continuar batendo com a funcao.
   *
   * Sem isto, remover `{link}` de `montarVariaveis` deixaria o primeiro teste
   * verde — ele so olha o seed contra uma lista que tambem ficaria velha.
   */
  it('a lista de variaveis bate com montarVariaveis', () => {
    const worker = fs.readFileSync(path.join(AQUI, 'dunning.worker.ts'), 'utf8')
    const ini = worker.indexOf('export async function montarVariaveis(')
    expect(ini, 'nao achei montarVariaveis').toBeGreaterThan(-1)
    const corpo = worker.slice(ini, worker.indexOf('\n}', ini))

    for (const v of VARIAVEIS) {
      expect(corpo, `montarVariaveis nao entrega mais \`${v}\``).toContain(`${v}:`)
    }
  })

  /** Prova que o substituidor faz o que o teste acima assume. */
  it('chave desconhecida sai CRUA na mensagem — e por isso a guarda existe', () => {
    const vars = {
      cliente_nome: 'JOAO', valor: 'R$ 10,00', vencimento: '01/01/2026',
      numero: '7', link: 'https://x/y',
    }
    expect(renderMessage('Ola, {cliente_nome}!', vars)).toBe('Ola, JOAO!')
    expect(renderMessage('Ola, {cliete_nome}!', vars)).toBe('Ola, {cliete_nome}!')
  })

  /**
   * A regua nao pode nascer ligada.
   *
   * O agendador roda `runWorker(..., dryRun = false, ...)` para toda empresa
   * com `ativo = 1`: regua ligada MANDA MENSAGEM DE VERDADE para cliente real.
   * A decisao de 25/08/2026 foi nascer desligada, e quem liga e uma pessoa na
   * tela. Um `ativo: 1` no seed transformaria uma decisao em acidente.
   */
  it('o seed cria a regua DESLIGADA', () => {
    const src = fonteDoSeed()
    const criacao = src.slice(src.indexOf('dunning_rules.create('), src.indexOf('regraId = criada.id'))
    expect(criacao, 'a regua do seed nao pode nascer ativa').toContain('ativo: 0')
    expect(criacao).not.toContain('ativo: 1')
  })

  /**
   * E o passo de SUSPENSAO tambem nao.
   *
   * Ele poe `disabled: true` no dispositivo — o cliente para de ver o veiculo
   * no mapa. Alem disso, `TRACKING_SOMENTE_LEITURA=true` em producao faz a
   * acao falhar sempre, e passo que so sabe falhar ensina a ignorar o
   * historico.
   */
  it('o passo de bloqueio nasce desligado', () => {
    const src = fonteDoSeed()
    const i = src.indexOf("acao: 'bloquear'")
    expect(i, 'nao achei o passo de bloqueio').toBeGreaterThan(-1)

    // O `ativo` do passo fica ANTES da acao no objeto; pego a vizinhanca.
    const vizinhanca = src.slice(Math.max(0, i - 400), i + 200)
    expect(vizinhanca, 'o passo de bloqueio nao pode nascer ativo').toContain('ativo: 0')
  })

  /**
   * E O CANCELAMENTO MENOS AINDA.
   *
   * O passo entrou em 01/10/2026 porque `rastor.com.br` vendia "cancelamento
   * automatico D+30" e a regua padrao parava no bloqueio de D+25: a acao
   * existia no worker e o passo, nao. Promessa de site que dependia de alguem
   * criar o passo a mao.
   *
   * Nascer ligado seria pior do que a promessa vazia. `acao: 'cancelar'` poe
   * `clients.status = 'cancelado'`, e nao ha caminho de volta na regua — o
   * `desbloquear` devolve o rastreamento de quem foi suspenso, nunca o
   * contrato de quem foi cancelado. Um seed nao liga sozinho a unica acao do
   * sistema que encerra relacao comercial.
   */
  it('o passo de cancelamento nasce desligado, e depois do bloqueio', () => {
    const src = fonteDoSeed()
    const i = src.indexOf("acao: 'cancelar'")
    expect(i, 'o passo de cancelamento sumiu do seed').toBeGreaterThan(-1)

    const vizinhanca = src.slice(Math.max(0, i - 400), i + 200)
    expect(vizinhanca, 'o passo de cancelamento nao pode nascer ativo').toContain('ativo: 0')

    // A janela entre suspender e cancelar e o tempo que o cliente ainda tem
    // contrato depois de perder o rastreamento. Cancelar ANTES de suspender
    // encerraria o contrato de quem nunca foi avisado pela suspensao.
    const diaDoCancelamento = Number(
      vizinhanca.match(/dias_offset: (\d+),\s*\n\s*canal: 'sistema',\s*\n\s*acao: 'cancelar'/)?.[1]
    )
    const diaDoBloqueio = Number(src.match(/const DIA_DO_BLOQUEIO = (\d+)/)?.[1])
    expect(diaDoCancelamento, 'nao achei o dia do cancelamento').toBeGreaterThan(0)
    expect(diaDoCancelamento, 'cancelar nao pode vir antes de suspender')
      .toBeGreaterThan(diaDoBloqueio)
  })

  /**
   * Canal sem integracao falha toda vez.
   *
   * A APOLLOSAT nao tem SMS configurado, e o seed vale para todas as empresas.
   * Se um dia SMS entrar aqui, que seja com alguem sabendo — e nao por copia
   * de um passo de WhatsApp.
   */
  it('nao usa canal que a empresa nao tem', () => {
    const usados = [...new Set(
      [...fonteDoSeed().matchAll(/canal: '(\w+)'/g)].map((m) => m[1] ?? '')
    )]
    expect(usados.sort()).toEqual(['email', 'sistema', 'whatsapp'])
  })

  /**
   * O PRAZO PROMETIDO E O DIA DA SUSPENSAO SAO O MESMO NUMERO.
   *
   * O aviso de D+15 dizia "sera suspenso em 5 dias" com o numero escrito a
   * mao, e a suspensao esta em D+25 — sao DEZ. O comentario daquele passo diz
   * "o aviso diz o que vai acontecer E quando": a intencao estava certa e o
   * numero, errado, provavelmente porque o bloqueio mudou de dia depois de o
   * texto ser escrito.
   *
   * O estrago e de CONFIANCA: o cliente que conta os dias descobre que o aviso
   * nao valia, e passa a tratar os proximos igual — inclusive o ultimo, que e
   * o que ainda da tempo de evitar a suspensao.
   *
   * Este teste afirma sobre as CONSTANTES, que e o que o texto interpola. Se
   * alguem voltar a escrever o numero a mao, o segundo `expect` pega.
   */
  it('o prazo avisado bate com o dia da suspensao', () => {
    const src = fonteDoSeed()
    const num = (nome: string): number => {
      const m = src.match(new RegExp('const ' + nome + ' = (\\d+)'))
      expect(m, nome + ' sumiu do seed').toBeTruthy()
      return Number(m?.[1])
    }
    const distancia = num('DIA_DO_BLOQUEIO') - num('DIA_DO_AVISO_FINAL')
    expect(distancia, 'o aviso final teria de vir ANTES do bloqueio').toBeGreaterThan(0)
    expect(src, 'o prazo voltou a ser escrito a mao')
      .toContain('${DIAS_ATE_A_SUSPENSAO} dias')
  })

  /**
   * O TEXTO NAO NOMEIA O MEIO DE PAGAMENTO.
   *
   * Duas mensagens diziam "o PIX esta aqui" e "pague pelo PIX em segundos".
   * Medido em 28/08/2026 na conta recem-configurada: o Asaas RECUSA PIX ate a
   * conta ser aprovada. O cliente receberia a promessa e nao acharia PIX no
   * link.
   *
   * E o problema e maior que o momento: o meio depende do gateway daquela
   * empresa, e o RASTOR fala com cinco. Texto que nomeia o meio so esta certo
   * por coincidencia — `{link}` leva a fatura, que mostra o que existe.
   *
   * Varre a fonte inteira e desconta os comentarios, senao esta propria
   * explicacao faria o teste reprovar.
   */
  it('nenhuma mensagem promete um meio de pagamento especifico', () => {
    const codigo = semComentarios(fonteDoSeed())
    for (const meio of ['PIX', 'Pix', 'boleto', 'Boleto', 'cartao']) {
      expect(codigo, 'o seed promete "' + meio + '", que pode nao existir')
        .not.toContain(meio)
    }
  })
})
