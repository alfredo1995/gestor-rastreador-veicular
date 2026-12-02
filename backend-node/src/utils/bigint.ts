/**
 * Patch global para BigInt ser serializavel em JSON.stringify.
 * Prisma usa BigInt para colunas UnsignedBigInt; sem patch, JSON throw.
 *
 * IDs do RASTOR cabem em Number (2^53) com folga.
 * Importar UMA VEZ no bootstrap (server.ts).
 */

declare global {
  interface BigInt {
    toJSON(): number
  }
}

;(BigInt.prototype as { toJSON?: () => number }).toJSON = function (this: bigint) {
  return Number(this)
}

export {}
