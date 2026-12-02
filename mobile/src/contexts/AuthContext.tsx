import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { saveAuth, loadAuth, clearAuth } from '../services/storage';
import { login as apiLogin, loginSegundoFator as apiLoginSegundoFator, setOnUnauthorized } from '../services/api';

export type User = {
  id: number;
  nome: string;
  email: string;
  perfil: string;
  tenant_id: number | null;
};

type AuthContextValue = {
  user: User | null;
  token: string | null;
  loading: boolean;
  /**
   * `desafio` volta quando a senha estava certa e a conta tem segundo fator.
   * Nesse caso `ok` e false e `error` NAO vem: nao houve erro nenhum, o login
   * so nao terminou.
   */
  login: (
    email: string,
    senha: string,
  ) => Promise<{ ok: boolean; error?: string; desafio?: string }>;
  entrarComSegundoFator: (
    desafio: string,
    codigo: string,
  ) => Promise<{ ok: boolean; error?: string; resgatesRestantes?: number | null }>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Carrega auth persistido ao subir
  useEffect(() => {
    (async () => {
      try {
        const { token: t, user: u } = await loadAuth();
        if (t && u) {
          setToken(t);
          setUser(u as User);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const logout = useCallback(async () => {
    await clearAuth();
    setUser(null);
    setToken(null);
  }, []);

  // Quando API responde 401 (token expirado), forca logout
  useEffect(() => {
    setOnUnauthorized(() => { void logout(); });
    return () => setOnUnauthorized(null);
  }, [logout]);

  /**
   * Guarda a sessao — os DOIS caminhos passam por aqui.
   *
   * Duplicar isto faria a senha sozinha e a senha-mais-codigo divergirem no
   * primeiro campo novo, e o segundo login se comportaria como outro usuario.
   */
  const guardar = useCallback(async (t: string, u: User) => {
    await saveAuth(t, u);
    setUser(u);
    setToken(t);
  }, []);

  /** O segundo passo: codigo do aplicativo, ou codigo de resgate. */
  const entrarComSegundoFator = useCallback(
    async (desafio: string, codigo: string) => {
      try {
        const res = await apiLoginSegundoFator(desafio, codigo);
        if (!res.success || !res.data?.access_token) {
          return { ok: false, error: res.message ?? 'Codigo incorreto.' };
        }
        await guardar(res.data.access_token, res.data.user);
        return { ok: true, resgatesRestantes: res.data.resgates_restantes ?? null };
      } catch (err: any) {
        return { ok: false, error: err?.response?.data?.message ?? err?.message ?? 'Erro de rede.' };
      }
    },
    [guardar],
  );

  const login = useCallback(async (email: string, senha: string) => {
    try {
      const res = await apiLogin(email, senha);

      // A senha estava certa e isso ainda nao e entrar: com segundo fator
      // ligado vem um DESAFIO no lugar do token. Sem este ramo, o app cairia
      // em "credenciais invalidas" e mandaria a pessoa conferir a senha que
      // ela acabou de acertar.
      if (res.success && res.data?.requer_segundo_fator && res.data.desafio) {
        return { ok: false, desafio: res.data.desafio };
      }

      if (!res.success || !res.data?.access_token) {
        return { ok: false, error: res.message ?? 'Credenciais invalidas.' };
      }
      await guardar(res.data.access_token, res.data.user);
      return { ok: true };
    } catch (err: any) {
      const msg = err?.response?.data?.message ?? err?.message ?? 'Erro de rede.';
      return { ok: false, error: msg };
    }
  }, [guardar]);

  const value = useMemo<AuthContextValue>(() => ({
    user, token, loading, login, entrarComSegundoFator, logout,
  }), [user, token, loading, login, entrarComSegundoFator, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve estar dentro de <AuthProvider>');
  return ctx;
}
