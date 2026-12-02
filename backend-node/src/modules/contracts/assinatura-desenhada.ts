/**
 * A ASSINATURA DESENHADA — o que a rota publica aceita como traco.
 *
 * ─── Por que um arquivo so para isto ──────────────────────────────────
 *
 * Porque e a barreira de uma rota PUBLICA que grava num contrato, e o dado que
 * ela deixa passar tem dois destinos perigosos: o `src` de uma `<img>` na via
 * do cliente, e o `doc.image()` do pdfkit. Um valor mal conferido aqui vira
 * XSS numa pagina ou excecao no meio da geracao de um documento assinado.
 *
 * Deixar isso como um `z.string()` no schema da rota seria esconder cinco
 * decisoes de seguranca dentro de uma linha que parece validacao de formulario.
 *
 * ─── O que e recusado, e por que ──────────────────────────────────────
 *
 * 1. Qualquer coisa que nao seja `data:image/png;base64,`. Nao e preciosismo
 *    com formato: `data:text/html;base64,...` numa `<img src>` e inerte, mas a
 *    MESMA coluna e lida por outras telas, e um dia alguem a poe num `<a href>`
 *    ou num `window.open`. SVG e o caso classico — ele carrega `<script>`, e um
 *    SVG de assinatura seria script rodando na origem do painel toda vez que
 *    alguem abrisse o contrato. Um tipo so, e o mais bobo dos tres.
 *
 * 2. Base64 malformado. Um `atob` que falha no navegador e feio; um
 *    `Buffer.from(..., 'base64')` que descarta bytes invalidos EM SILENCIO
 *    (e o que o Node faz) e pior: grava uma imagem corrompida sem erro nenhum.
 *
 * 3. Bytes que nao comecam com a assinatura magica de PNG. O rotulo
 *    `image/png` e texto que o cliente escreveu — nao prova nada sobre o
 *    conteudo. Sem esta checagem, um base64 de qualquer coisa entra na coluna
 *    e so explode depois, dentro do pdfkit, ao gerar o PDF de um contrato que
 *    ja foi assinado e ja foi para o cliente.
 *
 * 4. Acima de 400.000 caracteres. A rota e publica: quem tem o token do link
 *    escolhe o tamanho do que empurra para a tabela. O canvas da pagina exporta
 *    1200x400 e produz algumas dezenas de KB — o teto tem uma ordem de grandeza
 *    de folga e ainda assim fecha a porta.
 *
 * ─── O que esta funcao NAO consegue conferir ──────────────────────────
 *
 * Se ha traco. Um canvas em branco exporta um PNG perfeitamente valido, e
 * nenhuma regra de tamanho separa "vazio" de "assinado" sem decodificar a
 * imagem — um retangulo todo transparente comprime a quase nada, e uma
 * assinatura curta feita com uma risquinho tambem. Tentar adivinhar por bytes
 * daria uma guarda que RECUSA assinatura legitima e ACEITA quadro vazio, que e
 * o pior dos dois mundos.
 *
 * Quem garante o traco e a PAGINA, que so acorda o botao depois do primeiro
 * toque no quadro. Aqui a decisao e explicita: o servidor confere que e uma
 * imagem PNG de tamanho sao, e nao finge saber o que ela desenha.
 */

import { errors } from '../../core/response.js'

/** O unico prefixo aceito. Comparado literalmente, sem regex de tipo. */
const PREFIXO = 'data:image/png;base64,'

/** ~300 KB de imagem. Ver o item 4 do cabecalho. */
export const LIMITE_DE_CARACTERES = 400_000

/** Os 8 bytes que abrem todo arquivo PNG (RFC 2083, secao 3.1). */
const MAGICA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/**
 * Confere o traco e devolve a data URL normalizada, ou `null` se nao veio.
 *
 * Nao veio NAO e erro, de proposito: a rota aceita assinatura sem desenho (ver
 * o delta 2026-09-24-assinatura-desenhada-postgres.sql). Quem exige o traco e a
 * pagina, onde ha como desenha-lo — exigir no servidor deixaria sem assinar
 * quem usa leitor de tela ou um navegador em que o canvas nao responde.
 */
export function assinaturaDesenhada(valor: unknown): string | null {
  if (valor == null || valor === '') return null

  if (typeof valor !== 'string') {
    throw errors.unprocessable('A assinatura desenhada precisa vir como texto.')
  }

  const dataUrl = valor.trim()

  if (dataUrl.length > LIMITE_DE_CARACTERES) {
    throw errors.unprocessable(
      'A assinatura desenhada e grande demais. Refaca o traco e tente de novo.'
    )
  }
  if (!dataUrl.startsWith(PREFIXO)) {
    throw errors.unprocessable('A assinatura desenhada precisa ser uma imagem PNG.')
  }

  const base64 = dataUrl.slice(PREFIXO.length)
  // O alfabeto inteiro, com o enchimento no fim. `Buffer.from` sozinho nao
  // serve de guarda: ele IGNORA caractere invalido e devolve um buffer menor,
  // sem avisar. Ver o item 2 do cabecalho.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw errors.unprocessable('A assinatura desenhada chegou corrompida.')
  }

  const bytes = Buffer.from(base64, 'base64')
  if (!bytes.subarray(0, MAGICA_PNG.length).equals(MAGICA_PNG)) {
    throw errors.unprocessable('A assinatura desenhada não e um PNG válido.')
  }

  return dataUrl
}

/**
 * Os bytes do PNG, para o pdfkit desenhar.
 *
 * Devolve `null` — e nao lanca — quando a coluna traz algo que nao passa na
 * conferencia. O PDF de um contrato ASSINADO nao pode deixar de sair por causa
 * da imagem: a prova e nome, CPF, data e IP, e ela continua inteira no bloco de
 * aceite. Recusar o documento por um enfeite quebrado seria trocar um defeito
 * visual por um documento indisponivel.
 */
export function pngDaAssinatura(valor: string | null | undefined): Buffer | null {
  if (!valor || !valor.startsWith(PREFIXO)) return null
  const bytes = Buffer.from(valor.slice(PREFIXO.length), 'base64')
  if (!bytes.subarray(0, MAGICA_PNG.length).equals(MAGICA_PNG)) return null
  return bytes
}
