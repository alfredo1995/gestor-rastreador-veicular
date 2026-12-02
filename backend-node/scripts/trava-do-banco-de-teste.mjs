/**
 * globalSetup do vitest: a suite so roda num banco MARCADO como descartavel.
 *
 * Por que existe: em 17/09/2026 o `.env` de uma maquina de desenvolvimento
 * apontava para `127.0.0.1:55432`, que era um tunel SSH para o PostgreSQL de
 * PRODUCAO. A suite apaga linhas reais (`deleteMany` em `test-support/`), e
 * nada impedia que ela rodasse ali. Detalhes em `banco-de-teste.mjs`.
 *
 * Falha FECHADA: sem conexao, sem marca, ou erro ao ler a marca, a suite nao
 * roda. Nao ha variavel de ambiente que desligue a trava — uma variavel seria
 * exatamente o que alguem copia de um `.env` para outro sem olhar o destino.
 *
 * Usa o mesmo cliente dos seeds (`prisma/cliente.mjs`), que le a URL do banco
 * das mesmas variaveis que `config/database.ts`: a trava confere o banco em
 * que os testes vao escrever, nao outro.
 */
import 'dotenv/config'
import { clientePrisma, bancoEmUso } from '../prisma/cliente.mjs'
import { bancoEstaMarcado, destinoLegivel } from './banco-de-teste.mjs'

export default async function setup() {
  const destino = `${bancoEmUso()} em ${destinoLegivel()}`
  let marcado = false
  let prisma
  try {
    prisma = await clientePrisma()
    marcado = await bancoEstaMarcado(prisma)
  } catch (e) {
    throw new Error(
      `TRAVA DO BANCO DE TESTE: nao consegui conferir ${destino} ` +
      // Ultima linha nao vazia: o erro do Prisma COMECA com quebra de linha e
      // termina com o motivo real ("Can't reach database server...").
      `(${e instanceof Error ? e.message.trim().split('\n').filter(Boolean).pop() : e}). ` +
      'A suite nao roda sem essa conferencia.'
    )
  } finally {
    await prisma?.$disconnect().catch(() => {})
  }

  if (!marcado) {
    throw new Error(
      `TRAVA DO BANCO DE TESTE: ${destino} NAO esta marcado como descartavel.\n` +
      'A suite apaga linhas reais. Confira se essa porta nao e um tunel SSH para a producao ' +
      '(ex.: 55432 -> VPS). Se o banco for local e descartavel, marque-o uma vez:\n' +
      '  npm run test:marcar-banco -- --banco <nome-do-banco>'
    )
  }
}
