# syntax=docker/dockerfile:1.7
# Multi-stage para imagem final pequena.

# ---------- Builder ----------
FROM node:22-alpine AS builder
WORKDIR /app

# Pacotes para o bcrypt (binding nativo) compilar
RUN apk add --no-cache python3 make g++ openssl

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY prisma ./prisma
COPY src ./src

# Os DOIS clientes. O do PostgreSQL vai para node_modules/.prisma/client-postgres
# e e carregado por import dinamico quando DB_PROVIDER=postgres
# (src/config/database.ts). Sem esta segunda linha, trocar a variavel em
# producao derruba a api no boot: o caminho do import simplesmente nao existe
# na imagem — e o erro aparece so na hora do corte, que e a pior hora.
RUN npx prisma generate --schema prisma/schema.prisma
RUN npx prisma generate --schema prisma/schema.postgres.prisma
RUN npm run build

# ---------- Runtime ----------
FROM node:22-alpine AS runtime
WORKDIR /app

# Tini para PID 1 sano (handle graceful shutdown signal).
# tzdata NAO e opcional: a alpine vem sem base de fusos, entao
# TZ=America/Sao_Paulo nao resolve e o processo continua em UTC — em silencio.
# Sem ele, a variavel TZ do compose e enfeite e o sistema segue virando o dia
# as 21h para o usuario brasileiro, que e o bug que ela existe para corrigir.
RUN apk add --no-cache tini openssl tzdata

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma

# Qual codigo esta nesta imagem.
#
# O arquivo vem do repositorio com `$Format:%h %cI$` dentro, e o `git archive`
# do deploy o substitui pelo hash de verdade (ver `.gitattributes`). Copiado do
# CONTEXTO e nao do builder de proposito: ele nao e produto de build, e assim
# uma imagem construida a mao, sem passar pelo archive, carrega o texto literal
# — que `versao.ts` le como "nao sei" em vez de mentir um hash.
COPY COMMIT ./

# O CLI do Prisma vai junto, DE PROPOSITO.
#
# Ele e devDependency — `npm ci --omit=dev` acima nao o instala. Ainda assim
# ele aparecia em `node_modules/.bin/prisma`, por acidente de hoisting do npm,
# e o deploy passou a depender disso sem que nada declarasse. Dependencia por
# acaso quebra na atualizacao de uma versao de npm, num dia qualquer.
#
# Ele e necessario porque `prisma db push` faz parte do processo oficial de
# instalacao e de atualizacao (ver deploy/vps/RUNBOOK.md): e o comando que leva
# o schema ao banco. O migrador (`prisma/migrar.mjs`) roda so com Node e
# @prisma/client, mas o push nao.
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma/engines ./node_modules/@prisma/engines

# User nao-root
RUN addgroup -g 1001 -S nodejs && adduser -S rastor -u 1001 -G nodejs

# Storage dir para uploads (logos do tenant). Volume Docker monta aqui.
# Pre-criar com owner rastor para evitar EACCES quando o volume e criado vazio.
RUN mkdir -p /app/storage/uploads/logos && chown -R rastor:nodejs /app/storage

USER rastor

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O- http://localhost:3000/api/health || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/server.js"]
