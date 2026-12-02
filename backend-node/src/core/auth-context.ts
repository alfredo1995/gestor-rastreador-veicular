import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Equivalente do Core\Auth (PHP) - estado por request usando
 * AsyncLocalStorage. Disponivel em qualquer ponto da chamada
 * sem precisar passar req como argumento.
 */

export interface AuthState {
  userId: number
  tenantId: number | null
  perfil: string
  /** Permissoes por tela salvas na conta; nulo = padrao do perfil. */
  permissoes?: Partial<Record<string, 'nenhum' | 'ver' | 'alterar'>> | null
  user: {
    id: number
    nome: string
    email: string
    perfil: string
    tenant_id: number | null
    [k: string]: unknown
  }
}

const storage = new AsyncLocalStorage<AuthState>()

export function runWithAuth<T>(state: AuthState, fn: () => T): T {
  return storage.run(state, fn)
}

export function tryGet(): AuthState | null {
  return storage.getStore() ?? null
}

export function get(): AuthState {
  const state = storage.getStore()
  if (!state) throw new Error('Auth context nao disponivel (rota nao autenticada?)')
  return state
}

export const Auth = {
  user: () => storage.getStore()?.user ?? null,
  id: () => storage.getStore()?.userId ?? null,
  tenantId: () => storage.getStore()?.tenantId ?? null,
  perfil: () => storage.getStore()?.perfil ?? null,
  check: () => storage.getStore() !== undefined,
}
