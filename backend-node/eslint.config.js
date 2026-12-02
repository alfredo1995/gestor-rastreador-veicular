// Config de qualidade do backend.
//
// O foco aqui NAO e estilo — e manter o codigo compreensivel por um
// desenvolvedor humano. As regras abaixo sao os limites acordados de
// complexidade; ver tools/analyze-code.mjs para o relatorio completo.
//
//   npx eslint src            -> aponta o que passou do limite
//   npm run analyze           -> relatorio de complexidade e acoplamento
//
// Os limites estao como WARN de proposito: o codigo atual ja tem 12 funcoes
// acima do teto e travar o build agora pararia o time. A regra existe para
// impedir que a divida CRESCA — ao mexer num arquivo, o aviso aparece.
// Quando a fila de refatoracao zerar, promover para 'error'.

import js from '@eslint/js'
import tseslint from '@typescript-eslint/eslint-plugin'
import tsparser from '@typescript-eslint/parser'

export default [
  { ignores: ['dist/**', 'node_modules/**', 'prisma/**', 'tools/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
    },
    plugins: { '@typescript-eslint': tseslint },
    rules: {
      // O compilador TypeScript ja resolve identificadores; a regra do ESLint
      // so produziria falso-positivo com os globais de runtime do Node.
      'no-undef': 'off',

      // ── limites de complexidade (o requisito de manutenibilidade humana) ──
      complexity: ['warn', { max: 10 }],          // ciclomatica por funcao
      'max-depth': ['warn', 4],                   // niveis de aninhamento
      'max-lines-per-function': ['warn', { max: 50, skipComments: true, skipBlankLines: true }],
      'max-params': ['warn', 5],
      'max-nested-callbacks': ['warn', 3],
      'max-statements': ['warn', 30],

      // ── armadilhas reais, nao estilo ──
      'no-unused-vars': 'off',
      // `_` no inicio marca "existe de proposito, nao uso": vale para argumento
      // (argsIgnorePattern) E para variavel. Sem `varsIgnorePattern`, o idioma
      // que descarta campos sensiveis por destructuring — `const { senha: _s,
      // ...rest } = user` — era acusado de "variavel nao usada", quando a
      // variavel esta justamente TIRANDO o campo do `rest`. Apagar o `_s`
      // vazaria o campo; o aviso e que estava errado, nao o codigo.
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['warn', 'smart'],
      /* `no-await-in-loop` DESLIGADO, e a conta esta escrita (07/10/2026).
       *
       * Ela entrou com o comentario "costuma indicar N+1". Medidos os 39 casos
       * que havia no `src`, nenhum era N+1: todos caem em quatro familias em
       * que o `await` sequencial e a CORRECAO, nao a divida.
       *
       *   1. Conferir-entao-inserir numa importacao (bulk-import, payouts,
       *      device-models, geofences, chips, migracao — 20 dos 39). Em
       *      paralelo, duas linhas da MESMA planilha com a mesma placa passam
       *      as duas pelo "ja existe?" e as duas entram. Nao e estilo: e o
       *      duplicado que a importacao existe para evitar.
       *   2. Dentro de `prisma.$transaction` interativa (sync, chips.vinculo,
       *      automations). A transacao tem UMA conexao; disparar em paralelo
       *      sobre ela nao e suportado.
       *   3. Tentar ate dar certo (`gerarCodigoIndicacaoUnico`): parar na
       *      primeira livre E o algoritmo.
       *   4. Ordem importa (reposicionar a rota da agenda) ou a chamada e a um
       *      serviço de fora que nao se quer martelar (migracao lendo tabela
       *      por tabela da plataforma de origem).
       *
       * Aviso que esta errado 39 de 39 vezes nao e guarda, e ruido — e ruido
       * faz parar de ler a lista inteira, que e o oposto do que a catraca de
       * avisos serve. Trinta e nove `eslint-disable` com o mesmo motivo seriam
       * a mesma coisa, espalhada.
       *
       * O QUE SE PERDE, escrito para quem revisar: o laco realmente acidental
       * — N chamadas INDEPENDENTES a um serviço externo, uma de cada vez, que
       * poderiam ir num `Promise.all` — deixa de ser apontado. Isso agora e
       * trabalho de revisao: ao ver `await` dentro de `for`, pergunte se as
       * voltas dependem umas das outras. Se nao dependem, paralelize. */
      'no-await-in-loop': 'off',
      'require-atomic-updates': 'error',
      'no-return-await': 'warn',
    },
  },
  {
    // Testes descrevem cenarios; funcoes longas ali sao normais.
    files: ['src/**/*.test.ts'],
    rules: { 'max-lines-per-function': 'off', 'max-statements': 'off', 'no-await-in-loop': 'off' },
  },
]
