/**
 * Roteiro OPERACIONAL: o sistema de gestao funciona de ponta a ponta?
 *
 * ─── O que isto e, e o que NAO e ──────────────────────────────────────
 * Nao e a suite de testes. A suite pergunta "o codigo faz o que o autor
 * escreveu?"; este roteiro pergunta **"uma empresa consegue operar?"** — e
 * pergunta contra o painel de PRODUCAO, pelas mesmas rotas e com os mesmos
 * logins que uma pessoa usaria.
 *
 * A diferenca ja pegou defeito que a suite nao pega: rota certa com tela que
 * nao existe, perfil que enxerga menu e leva 403, campo que o servidor aceita
 * e a tela nunca preenche.
 *
 * ─── Onde ele roda, e por que so ali ──────────────────────────────────
 * SO na empresa 66 (TESTE GERAL), e a trava e explicita logo abaixo. Ela
 * existe para isso: seis logins, um por perfil, dado ficticio, modo MANUAL e
 * regua DESLIGADA — entao nada daqui vira mensagem para ninguem.
 *
 * Rodar em cliente real e a regra que o dono cobrou mais de uma vez, e o
 * estrago seria irreversivel: OS concluida ATIVA a placa, e placa ativada
 * entra em fatura.
 *
 * ─── Como as senhas entram aqui ───────────────────────────────────────
 * Lidas de `memory/senhas.md` (fora do git). Nunca escritas na saida: o
 * roteiro imprime e-mail e perfil, jamais a senha.
 *
 *   node scripts/roteiro-operacional.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../..')
const BASE = process.env.ROTEIRO_BASE ?? 'https://painel.rastor.com.br/api'

/** A empresa de teste, e so ela. */
const EMPRESA = '66'
const MARCA = `ROTEIRO ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`

const cofre = () => {
  const arquivo = path.join(RAIZ, 'memory', 'senhas.md')
  if (!fs.existsSync(arquivo)) throw new Error(`cofre nao encontrado: ${arquivo}`)
  const contas = new Map()
  for (const linha of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    const col = linha.split('|').map((c) => c.trim())
    if (col.length < 6) continue
    const [, empresa, email, senha, perfil] = col
    if (!email.includes('@') || !senha || senha === '---') continue
    if (!empresa.startsWith(`${EMPRESA} `)) continue
    contas.set(perfil, { email, senha, perfil })
  }
  return contas
}

const passos = []
function registrar(ato, ok, detalhe) {
  passos.push({ ato, ok, detalhe })
  console.log(`${ok ? 'ok  ' : 'FALHA'} ${ato}${detalhe ? ` — ${detalhe}` : ''}`)
}

async function chamar(metodo, rota, { token, corpo } = {}) {
  const r = await fetch(`${BASE}${rota}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  })
  let json = null
  try { json = await r.json() } catch { /* corpo vazio ou nao-json */ }
  return { status: r.status, json }
}

async function entrar({ email, senha, perfil }) {
  const r = await chamar('POST', '/auth/login', { corpo: { email, senha } })
  const token = r.json?.data?.access_token ?? null
  const tenant = r.json?.data?.user?.tenant_id ?? r.json?.data?.tenant_id ?? null
  registrar(`entrar como ${perfil} (${email})`, r.status === 200 && Boolean(token),
    r.status === 200 ? `tenant ${tenant}` : `HTTP ${r.status} ${r.json?.message ?? ''}`)
  // A TRAVA: qualquer coisa fora da empresa de teste encerra aqui.
  if (token && String(tenant) !== EMPRESA) {
    throw new Error(`RECUSADO: ${email} pertence a empresa ${tenant}, e o roteiro so roda na ${EMPRESA}.`)
  }
  return token
}

export { chamar, entrar, cofre, registrar, passos, MARCA, EMPRESA, BASE }
