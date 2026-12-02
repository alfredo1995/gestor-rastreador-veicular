/**
 * O que o arquivo E, e nao o que ele DIZ ser.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 * `file.mimetype` do multer e o que o CLIENTE declarou no form-data: qualquer
 * conteudo pode chegar dizendo `image/png`. A extensao gravada em disco sai
 * dessa declaracao, e e ela que decide o `Content-Type` com que o arquivo sera
 * devolvido depois — entao acreditar no cabecalho e deixar quem envia escolher
 * como o proprio conteudo sera servido.
 *
 * A conferencia ja existia no upload de LOGO, escrita ali dentro, e nao nos
 * anexos da ordem de servico — que sao o dado mais sensivel do sistema (a foto
 * mostra ONDE o rastreador foi escondido no veiculo) e o unico com valor de
 * prova (a assinatura do cliente). A funcao mora aqui para os dois lados
 * usarem a MESMA regra: duas copias divergem no primeiro formato novo, e a que
 * ficar para tras e a que passa a aceitar o que a outra recusa.
 *
 * Os quatro primeiros bytes bastam para PNG e JPEG; o WebP precisa de doze,
 * porque a marca dele vem depois do tamanho do arquivo dentro do contedor
 * RIFF.
 */
export type FormatoDeImagem = '.png' | '.jpg' | '.webp'

export function formatoRealDaImagem(buf: Buffer): FormatoDeImagem | null {
  if (buf.length < 12) return null
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg'
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return '.webp'
  }
  return null
}
