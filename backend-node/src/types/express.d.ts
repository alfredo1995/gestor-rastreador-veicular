import type { AuthState } from '../core/auth-context.js'

declare global {
  namespace Express {
    interface Request {
      auth?: AuthState
    }
  }
}

export {}
