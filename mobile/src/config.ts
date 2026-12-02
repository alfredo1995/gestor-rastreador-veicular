/**
 * De onde o app fala com o RASTOR.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * O domínio estava escrito em QUATRO arquivos — `services/api.ts`,
 * `navigation/DrawerNavigator.tsx`, `screens/placeholders.tsx` e
 * `screens/FechamentosScreen.tsx`. Cada um com o seu próprio fallback.
 *
 * Numa segunda instalação — outra empresa, outro domínio — quem trocasse
 * `app.json` acertaria só os que leem `expoConfig`; os outros continuariam
 * apontando para o painel da primeira. E o app é COMPILADO: o erro viaja para
 * a loja e só se corrige com uma publicação nova.
 *
 * ─── Como se configura ────────────────────────────────────────────────
 *
 * `app.json`, bloco `extra`. É o único lugar:
 *
 *   "extra": {
 *     "apiBaseUrl": "https://painel.suaempresa.com.br/api",
 *     "webUrl": "https://painel.suaempresa.com.br"
 *   }
 *
 * O fallback abaixo existe porque o app precisa de um valor mesmo se alguém
 * apagar o bloco — e o único jeito de descobrir isso sem ele seria o app
 * abrir e não conectar, sem dizer por quê.
 */
import Constants from 'expo-constants'

const extra = (Constants.expoConfig?.extra ?? {}) as {
  apiBaseUrl?: string
  webUrl?: string
}

/** Base da API. Termina em `/api`. */
export const API_BASE_URL: string = extra.apiBaseUrl ?? 'https://painel.rastor.com.br/api'

/**
 * Base do painel web, para os "Abrir no painel" das telas que ainda não foram
 * portadas. Derivada da API quando não declarada — as duas sempre foram o
 * mesmo host, e deixar quem instala preencher duas vezes é convite a divergir.
 */
export const WEB_URL: string = extra.webUrl ?? API_BASE_URL.replace(/\/api\/?$/, '')
