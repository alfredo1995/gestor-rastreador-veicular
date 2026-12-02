import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_PUBLIC = path.resolve(AQUI, '../public')

const TIPO_POR_EXTENSAO = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
}

/**
 * Serve os estaticos de `public/` (a pasta da RAIZ do repo) durante o
 * desenvolvimento.
 *
 * Logo, icones e manifest moram la porque `public/` e o que o nginx publica em
 * producao — e é tambem o `build.outDir`, o que impede usa-la como `publicDir`
 * do Vite (ele recusa publicDir igual a outDir). Sem este plugin,
 * `/logo-horizontal.svg` nao existe para o servidor de desenvolvimento, cai no
 * fallback do SPA e o <img> recebe HTML: o painel roda sem logo e parece
 * quebrado, embora em producao esteja inteiro.
 *
 * `index.html` e `/assets/` ficam DE FORA de proposito: sao o resultado do
 * ultimo build, e servi-los aqui mostraria a versao compilada no lugar do
 * codigo que se esta editando.
 */
function estaticosDaRaizEmDev() {
  return {
    name: 'rastor-estaticos-da-raiz',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const caminho = (req.url || '').split('?')[0]
        if (!caminho || caminho === '/' || caminho.startsWith('/assets/') || caminho.endsWith('.html')) {
          return next()
        }

        let arquivo
        try {
          arquivo = path.join(RAIZ_PUBLIC, decodeURIComponent(caminho))
        } catch {
          return next()
        }
        // Nao deixa `..` no caminho escapar da pasta publicada.
        if (!arquivo.startsWith(RAIZ_PUBLIC)) return next()
        if (!fs.existsSync(arquivo) || !fs.statSync(arquivo).isFile()) return next()

        const tipo = TIPO_POR_EXTENSAO[path.extname(arquivo).toLowerCase()]
        if (!tipo) return next()

        res.setHeader('Content-Type', tipo)
        fs.createReadStream(arquivo).pipe(res)
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), estaticosDaRaizEmDev()],
  // Raiz do dominio. O nginx serve os assets em `location ~* ^/assets/`;
  // qualquer prefixo aqui gera src="/prefixo/assets/..." que nao casa com essa
  // regra, cai no fallback do SPA e o navegador recebe HTML no lugar do JS.
  base: '/',
  build: {
    outDir: '../public',
    emptyOutDir: false,
  },
  server: {
    proxy: {
      // Dev local: API Node em backend-node (npm run dev, porta 3000)
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/sistemas/rastor/rastor_v1/api': {
        target: 'https://trackmax.com.br',
        changeOrigin: true,
      }
    }
  }
})
