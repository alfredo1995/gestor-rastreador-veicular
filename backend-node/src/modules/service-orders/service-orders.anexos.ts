/**
 * Arquivos da ordem de servico: fotos da instalacao e assinatura do cliente.
 *
 * POR QUE NAO SAO SERVIDOS PELO NGINX
 * A foto de uma instalacao mostra ONDE o rastreador foi escondido no veiculo.
 * E o dado mais sensivel que o sistema guarda: quem tem a foto sabe onde
 * arrancar o aparelho. A assinatura do cliente e um documento com valor de
 * prova. Nenhum dos dois pode ficar atras de uma URL que nunca expira e nao
 * confere empresa nenhuma.
 *
 * Vale a mesma decisao ja tomada em `payouts`: o nginx NEGA `/uploads/ordens/`
 * e o download passa pela API, que confere a que empresa a OS pertence. O nome
 * de arquivo tem bytes aleatorios, mas isso e obscuridade, nao controle de
 * acesso — URL vaza por historico de navegador, log de proxy e encaminhamento.
 *
 * O bloco do nginx precisa vir ANTES de `location /uploads/`, senao o mais
 * generico atende primeiro. Ver docker/nginx/conf.d/rastor.conf.
 */

import multer from 'multer'
import crypto from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import { env } from '../../config/env.js'
import { errors } from '../../core/response.js'
import { formatoRealDaImagem } from '../../core/imagem.js'

export const ORDENS_DIR = path.join(env.UPLOADS_DIR, 'ordens')
fs.mkdirSync(ORDENS_DIR, { recursive: true })

/**
 * So imagem. PDF esta de fora de proposito: o que se pede aqui e a foto do que
 * o tecnico esta vendo, e aceitar documento abriria a porta para anexar
 * qualquer coisa no lugar da prova.
 */
const MIME_PERMITIDO: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
}

/**
 * 8 MB por foto. Camera de celular moderno passa de 4 MB com facilidade, e o
 * limite de 5 MB copiado de `payouts` (que recebe PDF de comprovante) faria o
 * tecnico apanhar em campo, onde nao ha como redimensionar.
 *
 * `files: 1` nao e cosmetico: a rota le `req.file`, no singular. Sem o teto,
 * mandar cem arquivos faz o servidor ler todos na memoria para usar um.
 */
export const uploadDeImagem = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1,
    fields: 20,
    fieldNameSize: 100,
    parts: 25,
  },
  fileFilter: (_req, file, cb) => {
    if (MIME_PERMITIDO[file.mimetype]) cb(null, true)
    else cb(new Error('Formato nao permitido. Envie png, jpg ou webp.'))
  },
})

export interface ArquivoRecebido {
  mimetype: string
  buffer: Buffer
}

/**
 * Grava o arquivo e devolve o caminho publico. `tipo` entra no nome para que
 * uma listagem do diretorio ja diga o que e cada arquivo — util quando alguem
 * precisa auditar o disco sem o banco na mao.
 */
export function gravarArquivo(
  tenantId: number | bigint,
  orderId: number | bigint,
  tipo: 'foto' | 'assinatura',
  file: ArquivoRecebido
): string {
  /**
   * A EXTENSAO SAI DO CONTEUDO, e nao do que o cliente declarou.
   *
   * `MIME_PERMITIDO[file.mimetype]` e a declaracao de quem envia: o
   * `fileFilter` do multer confere o cabecalho do form-data, que qualquer
   * cliente escreve a mao. Como a extensao gravada aqui e o que decide o
   * `Content-Type` com que o arquivo volta em
   * `GET /service-orders/:id/photos/:photoId`, acreditar nela deixava quem
   * envia escolher como o proprio conteudo seria servido depois.
   *
   * A conferencia por magic bytes ja existia no upload de LOGO desde que o SVG
   * saiu da lista, e nao aqui — onde estao a foto que mostra ONDE o rastreador
   * foi escondido e a assinatura que tem valor de prova. Agora e a mesma regra
   * nos dois lados (core/imagem.ts).
   *
   * O `.bin` que existia como ultimo galho tambem morreu: gravar conteudo
   * desconhecido com nome de anexo e pior que recusar, porque a linha do banco
   * passa a prometer uma prova que ninguem consegue abrir.
   */
  const ext = formatoRealDaImagem(file.buffer)
  if (!ext) {
    throw errors.unprocessable('O arquivo enviado não e uma imagem PNG, JPG ou WebP.')
  }
  const nome = `${tenantId}-${orderId}-${tipo}-${crypto.randomBytes(6).toString('hex')}${ext}`
  fs.writeFileSync(path.join(ORDENS_DIR, nome), file.buffer)
  return `/uploads/ordens/${nome}`
}

/** Impede que `..` ou barra no valor gravado escapem do diretorio de anexos. */
export function nomeDeArquivoSeguro(url: string | null | undefined): string | null {
  if (!url) return null
  const nome = path.basename(url)
  return nome && !nome.includes('..') && nome !== '.' ? nome : null
}

/**
 * Caminho em disco, ja conferido. Lanca 404 quando o registro aponta para
 * arquivo que nao existe — o que acontece se alguem apagar o volume sem apagar
 * as linhas, e responder 500 nesse caso esconderia a causa.
 */
export function caminhoDoAnexo(url: string | null | undefined): string {
  const nome = nomeDeArquivoSeguro(url)
  if (!nome) throw errors.notFound('Anexo não encontrado.')
  const caminho = path.join(ORDENS_DIR, nome)
  if (!caminho.startsWith(ORDENS_DIR) || !fs.existsSync(caminho)) {
    throw errors.notFound('Anexo não encontrado.')
  }
  return caminho
}

/**
 * Apaga o arquivo do disco. Nunca lanca: remover a linha do banco e o que o
 * usuario pediu, e falhar por causa de um arquivo que ja nao existia deixaria
 * o registro orfao — o pior dos dois mundos.
 */
export function apagarArquivo(url: string | null | undefined): void {
  const nome = nomeDeArquivoSeguro(url)
  if (!nome) return
  const caminho = path.join(ORDENS_DIR, nome)
  if (!caminho.startsWith(ORDENS_DIR)) return
  try { fs.unlinkSync(caminho) } catch { /* ja nao estava la */ }
}

/**
 * Aceita a assinatura como data URL do canvas (`data:image/png;base64,...`).
 *
 * O `<canvas>` do painel e o do app produzem exatamente isso, e obriga-los a
 * montar um multipart so para mandar um PNG de 20 KB acrescentaria codigo nos
 * dois lados para nao ganhar nada. O upload multipart continua aceito na mesma
 * rota, para quem tiver o arquivo em maos.
 */
export function decodificarDataUrl(valor: string): ArquivoRecebido {
  const m = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(valor.trim())
  if (!m) throw errors.unprocessable('Assinatura inválida. Envie um PNG do canvas.')
  const mimetype = m[1] as string
  const buffer = Buffer.from((m[2] as string).replace(/\s/g, ''), 'base64')
  // Um canvas em branco tambem gera PNG valido, e pequeno. O piso pega o caso
  // de o app mandar string vazia codificada, que passaria como "assinado".
  if (buffer.length < 256) throw errors.unprocessable('Assinatura vazia.')
  if (buffer.length > 8 * 1024 * 1024) throw errors.unprocessable('Assinatura grande demais.')
  return { mimetype, buffer }
}
