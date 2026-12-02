import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Uploads apontam por padrao para /app/storage/uploads — o caminho dentro do
// container. Numa maquina de desenvolvimento isso vira uma pasta na raiz do
// disco, fora do projeto. Aqui redireciona para dentro de backend-node, que
// esta no .gitignore.
//
// fileURLToPath, e nao url.pathname: o pathname mantem o espaco codificado
// como %20, e a pasta seria criada com o %20 literal no nome.
process.env.UPLOADS_DIR ??= fileURLToPath(new URL('./storage/uploads', import.meta.url))

// A trava de SSRF (services/destino-permitido.ts) recusa saida para a rede
// interna — inclusive 127.0.0.1. Varias suites sobem um servidor HTTP local e
// apontam o cliente da plataforma para ele, que e a unica forma de testar o
// contrato com a plataforma sem depender da internet.
//
// Desligar aqui nao deixa a trava sem cobertura: a classificacao de endereco e
// as recusas tem 9 testes proprios em services/destino-permitido.test.ts, que
// chamam a funcao direto e nao dependem deste ajuste.
process.env.HTTP_PERMITIR_REDE_INTERNA ??= 'true'

export default defineConfig({
  test: {
    // Antes de qualquer suite: o banco precisa estar MARCADO como descartavel.
    // Em 17/09/2026 a porta do `.env` de uma maquina era um tunel SSH para o
    // PostgreSQL de producao, e a suite apaga linhas reais. Ver o arquivo.
    globalSetup: ['./scripts/trava-do-banco-de-teste.mjs'],

    // Varias suites sao de integracao e compartilham o MESMO banco: elas criam
    // e limpam linhas em tabelas reais (rate_limits, por exemplo). Rodando os
    // arquivos em paralelo, a limpeza de uma suite apaga o estado que outra
    // esta montando, e os testes falham de forma intermitente conforme a ordem.
    //
    // Serializar por arquivo torna a suite deterministica. O custo e alguns
    // segundos a mais; a alternativa seria um banco por worker, que so vale a
    // pena quando a suite crescer o suficiente para o tempo incomodar.
    fileParallelism: false,

    // Login real usa bcrypt cost 12 (~335ms por hash); a suite de rate limit
    // encadeia varias tentativas e precisa de folga alem do padrao de 5s.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
