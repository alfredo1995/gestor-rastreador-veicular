/**
 * Script de simulacao nao escreve em empresa de verdade.
 *
 * ─── O defeito que criou este arquivo ─────────────────────────────────
 *
 * Em 28/08/2026 `simular-empresa.mjs` rodou contra a empresa 2 — COMERCIAL J
 * PERES / APOLLOSAT, real, 110 clientes e 403 placas. Ele arbitrou preco por
 * faixa de porte de frota e gravou em 393 placas. O faturamento gerou 96
 * faturas em cima disso e a emissao mandou 32 ao Asaas, com e-mail automatico
 * a cada uma. Trinta e dois clientes reais — inclusive uma prefeitura —
 * receberam boleto de um valor que ninguem negociou, e a empresa avisou a base
 * inteira que a propria cobranca dela era golpe.
 *
 * O script tinha `?? 2` como padrao: rodar sem variavel apontava para a real.
 *
 * ─── Por que a trava antiga nao pegou ─────────────────────────────────
 *
 * Ela existia, em DOIS dos cinco scripts, escrita como `if (TENANT === 2)`.
 * Errada no mecanismo: lista de id envelhece. A segunda empresa real a ser
 * cadastrada nasce fora da lista e nenhum script a recusa — e as tres empresas
 * de teste criadas em 28/08 ja tinham provado que a base cresce.
 *
 * Aqui a pergunta e feita a EMPRESA (`tenants.ambiente`), e sandbox e opt-in:
 * o padrao e `producao`, entao empresa nova nasce protegida sem ninguem
 * precisar lembrar de nada.
 *
 * ─── Por que nao da para deduzir do dado ──────────────────────────────
 *
 * Em 28/08 a empresa 2 tinha ZERO faturas, ZERO pagamentos e ZERO contratos,
 * igual as de teste. "Empresa vazia pode receber simulacao" teria aprovado
 * exatamente o caso que causou o estrago. E "tem cliente cadastrado" reprovaria
 * as de teste, que tem 3, 8 e 12 clientes e existem para isso. Nenhuma linha do
 * banco separa as duas: quem separa e uma decisao humana, e por isso ela e
 * declarada em vez de inferida.
 *
 * ─── Falha FECHADA ────────────────────────────────────────────────────
 *
 * Coluna ausente (delta nao aplicado), empresa inexistente, banco fora — tudo
 * recusa. Uma trava que, em duvida, deixa passar, e uma trava que nao existe
 * justamente no ambiente meio configurado, que e onde o acidente acontece.
 */

/**
 * Recusa e ENCERRA o processo se a empresa nao for sandbox.
 *
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {number} tenantId
 * @param {string} oQueVaiFazer  aparece na recusa, para quem le saber o que foi evitado
 */
export async function exigirSandbox(prisma, tenantId, oQueVaiFazer = 'gravar dados simulados') {
  let empresa
  try {
    // `$queryRaw` com template, e nao `prisma.tenants.findUnique`.
    //
    // A API tipada exigiria o client REGERADO para conhecer a coluna
    // `ambiente` — ou seja, a trava so passaria a valer depois de um build. Um
    // container antigo, ou uma maquina onde ninguem rodou `prisma generate`,
    // ficaria com a trava inerte exatamente no ambiente meio configurado, que
    // e onde o acidente acontece.
    //
    // O template resolve o marcador de parametro por dialeto ($1 no PostgreSQL,
    // ? no MariaDB), entao isto continua valendo nos dois bancos.
    const linhas = await prisma.$queryRaw`
      SELECT id, empresa_nome, ambiente FROM tenants WHERE id = ${BigInt(tenantId)}`
    empresa = linhas?.[0]
  } catch (e) {
    // Inclui o caso "coluna ambiente nao existe": o delta
    // 2026-09-01-empresa-sandbox-ou-producao.sql nao rodou neste banco.
    recusar(tenantId, oQueVaiFazer, [
      `Nao consegui ler tenants.ambiente: ${e.message.split('\n')[0]}`,
      'Se a coluna nao existe, aplique os deltas: npm run db:migrar',
    ])
  }

  if (!empresa) {
    recusar(tenantId, oQueVaiFazer, [`A empresa ${tenantId} nao existe neste banco.`])
  }

  if (String(empresa.ambiente).trim().toLowerCase() !== 'sandbox') {
    recusar(tenantId, oQueVaiFazer, [
      `A empresa ${empresa.id} (${empresa.empresa_nome}) esta marcada como`,
      `'${empresa.ambiente}', e nao 'sandbox'.`,
      '',
      'Dado inventado por script vira preco, fatura e boleto de verdade: em',
      '28/08/2026 isso cobrou 32 clientes reais de uma empresa em producao.',
      '',
      'Use uma empresa de teste (BASE_TENANT=3, 4 ou 5), ou, se esta empresa',
      'realmente for descartavel, declare isso no banco:',
      '',
      `  UPDATE tenants SET ambiente = 'sandbox' WHERE id = ${empresa.id};`,
    ])
  }

  console.log(`sandbox confirmado: empresa ${empresa.id} — ${empresa.empresa_nome}`)
  return empresa
}

function recusar(tenantId, oQueVaiFazer, motivos) {
  console.error('')
  console.error('  RECUSADO — nao vou ' + oQueVaiFazer + ' na empresa ' + tenantId + '.')
  console.error('')
  for (const l of motivos) console.error('  ' + l)
  console.error('')
  process.exit(1)
}
