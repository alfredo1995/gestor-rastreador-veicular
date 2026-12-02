/* global process, console */
/**
 * Uma plataforma de rastreamento de MENTIRA, para ensaiar o teste de
 * transmissao sem depender do Traccar de producao.
 *
 * ─── Por que isto existe ──────────────────────────────────────────────
 *
 * O botao "Conferir agora" da ordem de servico faz UMA pergunta a plataforma:
 * `GET /api/positions?deviceId=...&from=...&to=...`. Para ver o botao
 * funcionando de ponta a ponta — tela -> API -> plataforma -> comparacao de
 * local -> gravacao na OS — nao e preciso um Traccar: e preciso alguem que
 * responda essa pergunta.
 *
 * A alternativa seria apontar o ensaio para o Traccar de uma empresa real, e
 * ai o ensaio depende de um aparelho real estar ligado naquele minuto — sem
 * contar que um dos cenarios que se quer exercitar e "aparelho reportando do
 * lugar errado", que ninguem provoca de proposito num carro de cliente.
 *
 *   node scripts/plataforma-de-mentira.mjs                  # reporta na oficina
 *   node scripts/plataforma-de-mentira.mjs --longe          # reporta em Sao Paulo
 *   node scripts/plataforma-de-mentira.mjs --calado         # nao reporta nada
 *   node scripts/plataforma-de-mentira.mjs --idade 180      # posicao de 3 h atras
 *   node scripts/plataforma-de-mentira.mjs --porta 8099
 *
 * ─── Por que ela SO escuta em 127.0.0.1 ───────────────────────────────
 *
 * Porque e um servidor sem autenticacao nenhuma que responde o que pedirem.
 * Escutando em `0.0.0.0` numa maquina em rede, ele seria uma plataforma de
 * rastreamento falsa disponivel para qualquer um — e o sistema tem uma trava
 * (`services/destino-permitido.ts`) justamente para nao falar com endereco
 * interno sem que alguem declare `HTTP_PERMITIR_REDE_INTERNA=true`.
 */
import { createServer } from 'node:http'

const argv = process.argv.slice(2)
const opcao = (nome, padrao) => {
  const i = argv.indexOf(`--${nome}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : padrao
}

const PORTA = Number(opcao('porta', 8099))
const CALADO = argv.includes('--calado')
const IDADE_MIN = Number(opcao('idade', 2))

/**
 * Os dois lugares do ensaio.
 *
 * PERTO e a oficina onde a OS foi atendida — o mesmo ponto que o script
 * `ensaio-do-teste-de-transmissao.mjs` grava como coordenada da assinatura.
 * LONGE e Sao Paulo, a ~800 km: e o aparelho de outra filial, ou o que ficou
 * na prateleira do escritorio. Nao ha meio-termo de proposito; o que se quer
 * ver na tela e a diferenca entre "confere" e "divergente".
 */
const PERTO = { latitude: -16.6801, longitude: -49.2548 }
const LONGE = { latitude: -23.5505, longitude: -46.6333 }
const ONDE = argv.includes('--longe') ? LONGE : PERTO

let atendidas = 0

const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORTA}`)

  // Qualquer outra rota responde lista vazia em vez de 404: o sistema tambem
  // chama `/api/devices` e `/api/session` em outros fluxos, e um 404 ali
  // apareceria como "plataforma indisponivel" sem relacao com o que se ensaia.
  if (!url.pathname.startsWith('/api/positions')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('[]')
    return
  }

  atendidas += 1
  const posicoes = CALADO ? [] : [{
    id: 1,
    deviceId: Number(url.searchParams.get('deviceId') ?? 0),
    // `deviceTime` e o carimbo que responde "quando o aparelho falou" — e o
    // que `posicaoMaisRecente` prefere.
    deviceTime: new Date(Date.now() - IDADE_MIN * 60_000).toISOString(),
    fixTime: new Date(Date.now() - IDADE_MIN * 60_000).toISOString(),
    serverTime: new Date().toISOString(),
    valid: true,
    ...ONDE,
    altitude: 749,
    speed: 0,
    course: 0,
    // A precisao declarada do GPS entra na tolerancia da conferencia de local.
    accuracy: 15,
    attributes: { ignition: false, batteryLevel: 92, distance: 0, totalDistance: 12_345 },
  }]

  console.log(
    `[${new Date().toLocaleTimeString('pt-BR')}] pedido ${atendidas}: `
    + `deviceId=${url.searchParams.get('deviceId')} -> `
    + (CALADO ? 'nenhuma posicao' : `${ONDE.latitude},${ONDE.longitude} de ${IDADE_MIN} min atras`)
  )

  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(posicoes))
})

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`plataforma de mentira em http://127.0.0.1:${PORTA}`)
  console.log(`  respondendo: ${CALADO ? 'SEM posicao' : `posicao ${argv.includes('--longe') ? 'LONGE (Sao Paulo)' : 'PERTO (oficina)'}, ${IDADE_MIN} min atras`}`)
  console.log('  Ctrl+C para encerrar.')
})
