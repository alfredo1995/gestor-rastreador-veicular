// API client compartilhado por todas as telas. Cada modulo do RASTOR
// expoe um listXxx(params) que retorna T[] desempacotando o envelope
// padrao { success, data: { items } | data | items }.

import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Reexportado porque o download de anexo (services/anexos.ts) nao passa pelo
// axios: baixa direto para um arquivo, e precisa montar a URL na mao. Quem
// RESOLVE a URL e src/config.ts — um lugar so, ver o comentario de la.
export { API_BASE_URL } from '../config';
import { API_BASE_URL } from '../config';

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 25000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await AsyncStorage.getItem('rastor.token');
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

type Unauthorized = () => void;
let onUnauthorized: Unauthorized | null = null;
export function setOnUnauthorized(handler: Unauthorized | null): void {
  onUnauthorized = handler;
}

/**
 * 401 TENTA RENOVAR ANTES DE DESLOGAR (17/09/2026).
 *
 * `refreshToken()` existia neste arquivo e NINGUEM a chamava: qualquer 401
 * derrubava a sessao. Como o token dura 60 minutos, o tecnico era deslogado no
 * meio do dia, em campo, muitas vezes sem sinal para digitar a senha de novo —
 * e a OS ficava sem checklist e sem assinatura. O painel web renova desde
 * sempre; o app nao.
 *
 * Uma renovacao por vez (`renovando`): com quatro chamadas simultaneas caindo
 * juntas no 401, quatro refreshes disputariam, tres tokens seriam descartados e
 * o ultimo poderia ser o mais antigo.
 *
 * Nao renova o que veio de `/auth/`: 401 no proprio login ou num refresh que
 * falhou e resposta final. Desde 17/09/2026 o refresh tambem recusa sessao
 * revogada (logout ou troca de senha), e ai o certo e deslogar mesmo.
 */
let renovando: Promise<string | null> | null = null;

async function renovarUmaVezSo(): Promise<string | null> {
  renovando ??= (async () => {
    try {
      const atualizado = await refreshToken();
      const novo = atualizado?.access_token ?? null;
      if (novo) await AsyncStorage.setItem('rastor.token', novo);
      return novo;
    } catch {
      return null;
    } finally {
      // Libera a proxima tentativa so depois desta terminar.
      setTimeout(() => { renovando = null; }, 0);
    }
  })();
  return renovando;
}

api.interceptors.response.use(
  (res) => res,
  async (err: AxiosError) => {
    const pedido = err.config as (InternalAxiosRequestConfig & { _jaRenovou?: boolean }) | undefined;
    const ehAuth = (pedido?.url ?? '').includes('/auth/');

    if (err.response?.status === 401 && pedido && !pedido._jaRenovou && !ehAuth) {
      const novo = await renovarUmaVezSo();
      if (novo) {
        pedido._jaRenovou = true;
        pedido.headers = pedido.headers ?? {};
        pedido.headers.Authorization = `Bearer ${novo}`;
        return api.request(pedido);
      }
    }

    if (err.response?.status === 401 && onUnauthorized) onUnauthorized();
    return Promise.reject(err);
  }
);

// ============================================================
// Helpers
// ============================================================

function unwrap<T>(payload: any): T[] {
  // Aceita: data.items[], data[], items[], ou array direto.
  if (Array.isArray(payload?.data?.items)) return payload.data.items;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload)) return payload;
  return [];
}

function unwrapOne<T>(payload: any): T | null {
  if (payload?.data) return payload.data as T;
  if (payload?.item) return payload.item as T;
  return (payload as T) ?? null;
}

function createListResource<T>(path: string) {
  return async (params?: Record<string, unknown>): Promise<T[]> => {
    const { data } = await api.get(path, { params });
    return unwrap<T>(data);
  };
}

// ============================================================
// Auth
// ============================================================

export type LoginResponse = {
  success: boolean;
  message?: string;
  data?: {
    access_token: string;
    user: { id: number; nome: string; email: string; perfil: string; tenant_id: number | null; modo_operacao?: string };
    /**
     * Com segundo fator ligado, a API responde ISTO no lugar do token.
     *
     * Opcional porque a MESMA rota devolve os dois formatos. Sem o campo
     * declarado, o app cairia no ramo de "credenciais invalidas" e mostraria
     * uma mensagem errada para quem digitou a senha certa.
     */
    requer_segundo_fator?: true;
    desafio?: string;
    resgates_restantes?: number | null;
  };
};

export async function login(email: string, senha: string): Promise<LoginResponse> {
  const { data } = await api.post<LoginResponse>('/auth/login', { email, senha });
  return data;
}

/**
 * O segundo passo do login: o codigo do aplicativo, ou um de resgate.
 *
 * O que autoriza aqui e o DESAFIO, e nao um token — o app ainda nao tem
 * nenhum neste ponto.
 */
export async function loginSegundoFator(desafio: string, codigo: string): Promise<LoginResponse> {
  const { data } = await api.post<LoginResponse>('/auth/login/2fa', { desafio, codigo });
  return data;
}

export async function getMe(): Promise<unknown> {
  const { data } = await api.get('/auth/me');
  return unwrapOne(data);
}

export async function refreshToken(): Promise<{ access_token: string } | null> {
  const { data } = await api.post('/auth/refresh');
  return unwrapOne(data);
}

// ============================================================
// Tipos genericos das principais entidades
// ============================================================

export type WithId = { id: number | string };

export type Client = WithId & {
  nome?: string; cpf_cnpj?: string; email?: string; whatsapp?: string;
  cidade?: string; estado?: string; status?: string; valor_mensal?: number;
};
export type Vehicle = WithId & {
  placa?: string; marca?: string; modelo?: string; ano?: number;
  client_id?: number; client_nome?: string; status?: string;
  // Espelho do dispositivo na plataforma. `nome_plataforma` nao e enfeite:
  // 91 dos 401 veiculos desta frota sao maquinas sem placa, e sem ele a lista
  // mostra 91 linhas identicas escritas "-".
  nome_plataforma?: string; descricao_plataforma?: string; categoria?: string;
};
export type Device = WithId & {
  imei?: string; modelo?: string; status?: string;
  identificador?: string; fabricante?: string; tecnologia?: string; tecnico?: string;
  // `status_plataforma` e o online/offline do rastreador; `status` acima e o
  // ponto do processo interno (estoque, instalado).
  status_plataforma?: string; ultima_comunicacao?: string;
};
export type Chip = WithId & { iccid?: string; operadora?: string; status?: string };
export type DeviceModel = WithId & { nome?: string; fabricante?: string; modelo?: string; protocolo?: string; tipo?: string; status?: string };
export type Fornecedor = WithId & { nome?: string; cnpj?: string; contato?: string; telefone?: string; email?: string; status?: string };
export type Apn = WithId & { nome?: string; apn?: string; operadora?: string; status?: string };
export type Operadora = WithId & { nome?: string; tipo?: string; fornecedor_id?: number; fornecedor_nome?: string; tecnologias?: string; status?: string };
export type PacoteMb = WithId & { nome?: string; operadora?: string; franquia_mb?: number; valor?: number; status?: string };
export type Tecnologia = WithId & { nome?: string; descricao?: string; status?: string };

export type Payout = WithId & {
  tipo: 'vendedor' | 'tecnico';
  pessoa_id: number;
  pessoa_origem?: string;
  pessoa_nome: string;
  periodo: string;
  valor_total: number | string;
  valor_pago: number | string;
  status: 'pendente' | 'parcial' | 'pago' | 'cancelado';
  forma_pagamento?: string | null;
  ciclo?: string;
  comprovante_url?: string | null;
  nf_url?: string | null;
  observacao?: string | null;
  data_pagamento?: string | null;
};
export type PayoutPreviewItem = {
  pessoa_id: number;
  pessoa_origem: string;
  pessoa_nome: string;
  valor_total: number;
};
export type PayoutListMeta = {
  counts: { todos: number; pendente: number; parcial: number; pago: number; cancelado: number };
  total: number;
  pago: number;
  pendente: number;
};

export type ServiceOrder = WithId & {
  numero?: string; tipo_servico?: string; status?: string;
  client_nome?: string; valor?: number; data_servico?: string;
};
export type InstallationPoint = WithId & { nome?: string; cidade?: string; uf?: string; status?: string };
export type Installer = WithId & { nome?: string; telefone?: string; cidade?: string; status?: string };
export type Seller = WithId & { nome?: string; comissao?: number; meta_mensal?: number; status?: string };

export type Invoice = WithId & {
  numero?: string; valor?: number; vencimento?: string; status?: string;
  client_nome?: string;
};
export type Expense = WithId & {
  descricao?: string; categoria?: string; valor?: number;
  vencimento?: string; data?: string; status?: string;
};
export type Plan = WithId & {
  nome?: string; descricao?: string; valor?: number; status?: string;
  periodicidade?: string; tempo_contrato?: number;
};

export type Contract = WithId & { titulo?: string; tipo?: string; status?: string };
export type SupportTicket = WithId & { assunto?: string; prioridade?: string; status?: string; client_nome?: string };
export type Notification = WithId & { titulo?: string; mensagem?: string; canal?: string; lida?: boolean; created_at?: string };
export type AppUser = WithId & { nome?: string; email?: string; perfil?: string; status?: string };

// Historico local do gateway de SMS (tabela sms_queue).
export type SmsMessage = WithId & {
  numero?: string; texto?: string; status?: string;
  entrega_status?: string; operadora?: string; erro?: string;
  enviado_em?: string; created_at?: string;
};

export type Tenant = WithId & { empresa_nome?: string; cnpj?: string; status?: string; modo_operacao?: string };
export type PlatformPlan = WithId & { plataforma?: string; nome?: string; max_veiculos?: number; valor?: number; status?: string };

// ============================================================
// Listagens (uma fabrica per resource)
// ============================================================

export const listClients = createListResource<Client>('/clients');
export const listVehicles = createListResource<Vehicle>('/vehicles');
export const listDevices = createListResource<Device>('/devices');
export const listChips = createListResource<Chip>('/chips');
export const listDeviceModels = createListResource<DeviceModel>('/device-models');
export const listFornecedores = createListResource<Fornecedor>('/fornecedores');
export const listApns = createListResource<Apn>('/apns');
export const listOperadoras = createListResource<Operadora>('/operadoras');
export const listPacotesMb = createListResource<PacoteMb>('/pacotes-mb');
export const listTecnologias = createListResource<Tecnologia>('/tecnologias');

export const listServiceOrders = createListResource<ServiceOrder>('/service-orders');
export const listInstallationPoints = createListResource<InstallationPoint>('/installation-points');
export const listInstallers = createListResource<Installer>('/installers');
export const listSellers = createListResource<Seller>('/sellers');

export const listInvoices = createListResource<Invoice>('/invoices');
export const listExpenses = createListResource<Expense>('/expenses');
export const listPlans = createListResource<Plan>('/plans');

export const listContracts = createListResource<Contract>('/contracts');
export const listSupportTickets = createListResource<SupportTicket>('/support-tickets');
export const listNotifications = createListResource<Notification>('/notifications');
export const listUsers = createListResource<AppUser>('/users');
export const listSms = createListResource<SmsMessage>('/sms/history');

export const listTenants = createListResource<Tenant>('/admin/tenants');
export const listPlatformPlans = createListResource<PlatformPlan>('/admin/platform-plans');

// ============================================================
// Singletons / dashboard / cashflow / sync / tracking / etc
// ============================================================

export async function getDashboard(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/dashboard');
  return (data?.data ?? data) as Record<string, unknown>;
}

export async function getCashflow(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/cashflow');
  return (data?.data ?? data) as Record<string, unknown>;
}

export async function getSettings(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/settings');
  return (data?.data ?? data) as Record<string, unknown>;
}

export async function getIntegrations(): Promise<unknown[]> {
  const { data } = await api.get('/integrations');
  return unwrap(data);
}

/**
 * Uma linha de `last_positions`, com o que o cartao do veiculo desenha.
 *
 * `ignicao` e `bloqueio` sao TRES valores, e nao dois: 1, 0 e null. Null quer
 * dizer "o aparelho nao informa" — tratar como falso faria o app afirmar
 * "desligado" e "motor livre" a partir de silencio, que foi exatamente o
 * defeito da ignicao na web em 27/08/2026 (a frota inteira aparecia desligada
 * com cara de informacao apurada).
 */
export type TrackingPosition = {
  vehicle_id?: number | string;
  placa?: string | null;
  veiculo_modelo?: string | null;
  client_nome?: string | null;
  endereco?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  velocidade?: number | null;
  ignicao?: number | null;
  bloqueio?: number | null;
  data_hora?: string | null;
};

export async function getTrackingPositions(): Promise<TrackingPosition[]> {
  const { data } = await api.get('/tracking/positions');
  return unwrap(data) as TrackingPosition[];
}

export async function getSyncStatus(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/sync/status');
  return (data?.data ?? data) as Record<string, unknown>;
}

export async function getReportsSummary(mes?: string): Promise<Record<string, unknown>> {
  const params = mes ? { mes } : undefined;
  const { data } = await api.get('/reports/financial', { params });
  return (data?.data ?? data) as Record<string, unknown>;
}

export async function getAdminStats(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/admin/stats');
  return (data?.data ?? data) as Record<string, unknown>;
}

export async function getSmsStatus(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/sms/status');
  return (data?.data ?? data) as Record<string, unknown>;
}

export async function getWhatsappStatus(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/whatsapp/status');
  return (data?.data ?? data) as Record<string, unknown>;
}

// ============================================================
// Reports (4 tipos): financial / sellers / installations / clients
// ============================================================

export async function getReport(
  type: 'financial' | 'sellers' | 'installations' | 'clients',
  mes?: string
): Promise<Record<string, unknown>> {
  const params = mes ? { mes } : undefined;
  const { data } = await api.get(`/reports/${type}`, { params });
  return (data?.data ?? data) as Record<string, unknown>;
}

// ============================================================
// Payouts (Fechamentos)
// ============================================================

export async function getPayoutsPreview(tipo: 'vendedor' | 'tecnico', periodo: string): Promise<{ tipo: string; periodo: string; items: PayoutPreviewItem[] }> {
  const { data } = await api.get('/payouts/preview', { params: { tipo, periodo } });
  return (data?.data ?? data) as { tipo: string; periodo: string; items: PayoutPreviewItem[] };
}

export async function listPayouts(tipo: 'vendedor' | 'tecnico', periodo: string): Promise<{ items: Payout[]; meta: PayoutListMeta }> {
  const { data } = await api.get('/payouts', { params: { tipo, periodo } });
  return {
    items: (data?.data ?? []) as Payout[],
    meta: (data?.meta ?? { counts: { todos: 0, pendente: 0, parcial: 0, pago: 0, cancelado: 0 }, total: 0, pago: 0, pendente: 0 }) as PayoutListMeta,
  };
}

export async function generatePayouts(tipo: 'vendedor' | 'tecnico', periodo: string): Promise<{ tipo: string; periodo: string; created: number; updated: number; total_pessoas: number }> {
  const { data } = await api.post('/payouts/generate', { tipo, periodo });
  return (data?.data ?? data) as { tipo: string; periodo: string; created: number; updated: number; total_pessoas: number };
}

export async function updatePayout(id: number | string, payload: Partial<Payout>): Promise<Payout | null> {
  const { data } = await api.put(`/payouts/${id}`, payload);
  return unwrapOne<Payout>(data);
}

export async function deletePayout(id: number | string): Promise<boolean> {
  const { data } = await api.delete(`/payouts/${id}`);
  return Boolean(data?.success);
}

export async function uploadPayoutFile(
  id: number | string,
  kind: 'comprovante' | 'nf',
  file: { uri: string; name: string; type: string }
): Promise<{ url: string }> {
  const fd = new FormData();
  // RN FormData aceita esse shape; o axios serializa correto
  fd.append('file', file as unknown as Blob);
  const { data } = await api.post(`/payouts/${id}/upload-${kind}`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    transformRequest: (d) => d,
  });
  const payload = (data?.data ?? {}) as Record<string, string>;
  return { url: payload[`${kind}_url`] ?? '' };
}

// ============================================================
// Agenda do Instalador (perfil instalador)
// ============================================================

export type AgendaItem = WithId & {
  numero_os?: string | null;
  tipo_servico?: string | null;
  client_nome?: string | null;
  client_telefone?: string | null;
  vehicle_placa?: string | null;
  endereco?: string | null;
  data_agendada?: string | null;
  hora_agendada?: string | null;
  status: 'aberta' | 'agendada' | 'em_andamento' | 'aguardando_peca' | 'concluida' | 'cancelada';
  valor?: number | string;
  observacoes?: string | null;
  descricao_problema?: string | null;
};

export async function getMyAgenda(date: string): Promise<{ installer: { id: number; nome: string } | null; date: string; items: AgendaItem[] }> {
  const { data } = await api.get('/agenda/me', { params: { date } });
  return (data?.data ?? data) as { installer: { id: number; nome: string } | null; date: string; items: AgendaItem[] };
}

export async function startServiceOrder(id: number | string): Promise<AgendaItem | null> {
  const { data } = await api.post(`/agenda/os/${id}/start`);
  return unwrapOne<AgendaItem>(data);
}

export async function finishServiceOrder(
  id: number | string,
  payload: { observacoes?: string; assinatura_nome?: string },
): Promise<AgendaItem | null> {
  const { data } = await api.post(`/agenda/os/${id}/finish`, payload);
  return unwrapOne<AgendaItem>(data);
}

// ============================================================
// Check-list da instalacao
//
// A lista de itens vem do SERVIDOR, e nao do aplicativo. Antes eram 11 frases
// escritas dentro da tela ("Testar bloqueio remoto", "Fotografar instalacao"),
// e — pior — o que o tecnico marcava NUNCA saia do aparelho: `finish` mandava
// so observacao e assinatura. Numa disputa com o cliente, a prova de que o
// carro chegou com o pisca ja queimado simplesmente nao existia.
// ============================================================

export type ItemDeChecklist = { chave: string; grupo: string; rotulo: string };

/** 0 nao funciona · 1 funciona · 2 nao se aplica. */
export const ESTADO = { NAO_FUNCIONA: 0, FUNCIONA: 1, NAO_SE_APLICA: 2 } as const;

export async function getChecklistModelo(
  id: number | string,
  forma?: 'carro' | 'moto',
): Promise<{ forma: 'carro' | 'moto'; escolhida: boolean; itens: ItemDeChecklist[] }> {
  const { data } = await api.get(`/service-orders/${id}/checklist-modelo`, {
    params: forma ? { forma } : undefined,
  });
  return (data?.data ?? data);
}

/**
 * As duas passagens do check-list.
 *
 * ANTES e a vistoria de chegada — o que ja estava quebrado — e defende o
 * instalador. DEPOIS e a de saida, e e a unica prova de que a instalacao nao
 * quebrou nada. O servidor compara as duas.
 */
export const MOMENTO = { ANTES: 'antes', DEPOIS: 'depois' } as const;
export type MomentoDoChecklist = (typeof MOMENTO)[keyof typeof MOMENTO];

export async function saveChecklist(
  id: number | string,
  forma: 'carro' | 'moto',
  respostas: Array<{ chave: string; status: number; observacao?: string | null }>,
  // Padrao 'antes' para o aplicativo ja instalado continuar gravando na
  // passagem certa: ate 27/08/2026 so existia ela.
  momento: MomentoDoChecklist = MOMENTO.ANTES,
): Promise<void> {
  await api.post(`/service-orders/${id}/checklist`, { forma, momento, respostas });
}

// ============================================================
// Fotos e assinatura da instalacao
//
// As duas rotas existiam no servidor e o aplicativo nao alcancava nenhuma: a
// foto da instalacao era impossivel de ponta a ponta, e a "assinatura" era o
// nome que o cliente DIGITAVA no celular do tecnico.
//
// O download passa pela API, e nao pelo nginx, porque a foto mostra ONDE o
// rastreador foi escondido no veiculo — ver `service-orders.anexos.ts`.
// ============================================================

export type FotoDaOS = { id: number; arquivo: string; descricao: string | null };

/**
 * Sobe UMA foto. `FormData` com `{ uri, name, type }` e a forma que o React
 * Native entende — passar um Blob nao funciona no Android.
 */
export async function enviarFotoDaOS(
  id: number | string,
  arquivo: { uri: string; nome?: string; tipo?: string },
  descricao?: string,
): Promise<FotoDaOS | null> {
  const corpo = new FormData();
  corpo.append('file', {
    uri: arquivo.uri,
    name: arquivo.nome ?? 'instalacao.jpg',
    type: arquivo.tipo ?? 'image/jpeg',
  } as unknown as Blob);
  if (descricao) corpo.append('descricao', descricao);
  const { data } = await api.post(`/service-orders/${id}/photos`, corpo, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return unwrapOne<FotoDaOS>(data);
}

export async function listarFotosDaOS(id: number | string): Promise<FotoDaOS[]> {
  const { data } = await api.get(`/service-orders/${id}`);
  return (data?.data?.photos ?? []) as FotoDaOS[];
}

export async function removerFotoDaOS(id: number | string, fotoId: number): Promise<void> {
  await api.delete(`/service-orders/${id}/photos/${fotoId}`);
}

/** A imagem vai como data URL do PNG que `lib/assinatura.ts` monta. */
export async function registrarAssinaturaDaOS(
  id: number | string,
  imagem: string,
  nome?: string,
): Promise<void> {
  await api.post(`/service-orders/${id}/assinatura`, { imagem, nome: nome || undefined });
}

// ============================================================
// "O rastreador esta transmitindo?"
//
// O unico item da conferencia que a MAQUINA responde: os outros 21 sao o
// tecnico olhando para o farol e para a seta; este e a plataforma de
// rastreamento dizendo se o aparelho recem-instalado falou.
//
// Chegou ao aplicativo em 29/09/2026. Ate entao existia so no painel: quem
// instalasse pelo celular montava o conjunto, assinava e ia embora sem nunca
// perguntar se o equipamento que acabou de instalar estava vivo.
// ============================================================

/** Os oito vereditos de `transmissao.ts`. Cinco deles sao "nao deu para medir". */
export type StatusDaTransmissao =
  | 'transmitindo' | 'posicao_antiga' | 'sem_posicao' | 'sem_veiculo'
  | 'sem_montagem' | 'sem_plataforma' | 'sem_vinculo' | 'plataforma_indisponivel';

export type StatusDoLocal =
  | 'confere' | 'divergente' | 'sem_referencia' | 'sem_coordenada' | 'nao_medido';

export type LocalDaTransmissao = {
  status: StatusDoLocal;
  /** `null` sempre que nao deu para comparar — nunca `false` por falta de dado. */
  confere: boolean | null;
  distancia_m: number | null;
};

export type LocalizacaoDoAparelho = {
  latitude: number;
  longitude: number;
  endereco: string | null;
  precisao_m: number | null;
  velocidade_kmh: number | null;
  curso: number | null;
};

export type SuspensaoDoRastreamento = {
  /** `null` quando nao deu para ler o dispositivo na plataforma. */
  suspenso: boolean | null;
  /** Onde o estado foi encontrado — ver `estado-do-aparelho.ts` no servidor. */
  origem: 'nativo' | 'atributo' | null;
};

export type ResultadoDaTransmissao = {
  status: StatusDaTransmissao;
  id_na_plataforma?: string | null;
  /** Onde o aparelho disse que estava. */
  localizacao?: LocalizacaoDoAparelho | null;
  /** 1 ligada - 0 desligada - `null` o aparelho nao informou. */
  ignicao?: number | null;
  /** Corte de MOTOR (`engineStop`). Nao confundir com a suspensao abaixo. */
  bloqueio_motor?: boolean | null;
  /** Suspensao do RASTREAMENTO, da regua de cobranca. Nao para carro nenhum. */
  suspensao_rastreamento?: SuspensaoDoRastreamento | null;
  /** `boolean | null`: `null` e "nao medi", e nunca deve virar `false` na tela. */
  transmitindo?: boolean | null;
  mensagem: string;
  medido_em?: string | null;
  placa?: string | null;
  imei?: string | null;
  local?: LocalDaTransmissao | null;
};

/**
 * Pergunta a plataforma, AO VIVO, se o aparelho desta ordem esta falando.
 *
 * POST, e nao GET: a chamada sai para fora e o resultado e gravado na ordem.
 * A rota responde **200 mesmo com o rastreador mudo** — aparelho calado e
 * medicao bem-sucedida, nao erro da chamada. Cair no `catch` de quem chama
 * isto e rede do celular ou sessao, e nao veredito sobre o equipamento.
 */
export async function conferirTransmissao(
  id: number | string,
): Promise<ResultadoDaTransmissao> {
  const { data } = await api.post(`/service-orders/${id}/transmissao`);
  return (data?.data ?? data) as ResultadoDaTransmissao;
}

/**
 * O detalhe da ordem, com as fotos e o ULTIMO resultado ja gravado.
 *
 * As duas coisas na mesma chamada porque sao a mesma resposta: a tela pedia
 * `GET /service-orders/:id` para listar foto e precisaria pedir de novo para
 * saber da transmissao, no celular, muitas vezes em 3G de oficina.
 *
 * O veredito do LOCAL volta REDUZIDO — o banco guarda status e distancia, nao
 * a frase que o servidor montou. Por isso `textoDoLocal` (em
 * `lib/transmissao.ts`) sabe escrever o texto a partir dos dois: se dependesse
 * da mensagem do backend, reabrir a ordem mostraria o quadro do local em
 * branco justamente na consulta que nao gasta chamada a plataforma.
 */
export async function lerDetalheDaOS(
  id: number | string,
): Promise<{ photos: FotoDaOS[]; transmissao: ResultadoDaTransmissao | null }> {
  const { data } = await api.get(`/service-orders/${id}`);
  const o = data?.data ?? {};
  return {
    photos: (o.photos ?? []) as FotoDaOS[],
    transmissao: o.transmissao_status
      ? {
          status: o.transmissao_status as StatusDaTransmissao,
          mensagem: o.transmissao_detalhe ?? '',
          medido_em: o.transmissao_em ?? null,
          local: o.transmissao_local_status
            ? {
                status: o.transmissao_local_status as StatusDoLocal,
                confere: null,
                distancia_m: o.transmissao_distancia_m ?? null,
              }
            : null,
        }
      : null,
  };
}

export type Pendencia = { chave: string; mensagem: string };

/**
 * O que ainda falta, segundo o que a EMPRESA exige — nao segundo o que o
 * aplicativo acha. Os parametros `exigir_checklist`, `minimo_fotos` e
 * `exigir_assinatura_cliente` existem no cadastro desde a v6.3.0 e nenhuma
 * linha de codigo os lia.
 */
export async function getPendencias(
  id: number | string,
): Promise<{ pode_concluir: boolean; pendencias: Pendencia[] }> {
  const { data } = await api.get(`/service-orders/${id}/pendencias`);
  return (data?.data ?? data);
}

// ============================================================
// CRUD helpers (uso futuro - portagem incremental)
// ============================================================

export function getOne<T>(path: string) {
  return async (id: number | string): Promise<T | null> => {
    const { data } = await api.get(`${path}/${id}`);
    return unwrapOne<T>(data);
  };
}

export function createOne<T>(path: string) {
  return async (payload: Partial<T>): Promise<T | null> => {
    const { data } = await api.post(path, payload);
    return unwrapOne<T>(data);
  };
}

export function updateOne<T>(path: string) {
  return async (id: number | string, payload: Partial<T>): Promise<T | null> => {
    const { data } = await api.put(`${path}/${id}`, payload);
    return unwrapOne<T>(data);
  };
}

export function deleteOne(path: string) {
  return async (id: number | string, body?: Record<string, unknown>): Promise<boolean> => {
    const { data } = await api.delete(`${path}/${id}`, body ? { data: body } : undefined);
    return Boolean(data?.success);
  };
}
