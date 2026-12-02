// Presets de filtros por status para os <StatusFilterCards> que aparecem
// no topo de cada listagem CRUD. Cores casam com a paleta Cupertino do
// dashboard. As keys (exceto 'todos') correspondem aos enums do banco.

export const STATUS_FILTERS_ATIVO_INATIVO = [
  { key: 'todos',   label: 'Todos',    color: '#007AFF' },
  { key: 'ativo',   label: 'Ativos',   color: '#34C759' },
  { key: 'inativo', label: 'Inativos', color: '#8E8E93' },
]

// `labelForm` e o mesmo estado no singular: o cartao conta um grupo
// ("Instalados"), o formulario define UM registro ("Instalado").
export const STATUS_FILTERS_DEVICES = [
  { key: 'todos',      label: 'Todos',      color: '#007AFF' },
  { key: 'estoque',    label: 'Em Estoque', color: '#5856D6', labelForm: 'Em estoque' },
  { key: 'instalado',  label: 'Instalados', color: '#34C759', labelForm: 'Instalado' },
  { key: 'manutencao', label: 'Manutenção', color: '#FF9500', labelForm: 'Manutenção' },
  { key: 'cancelado',  label: 'Cancelados', color: '#FF3B30', labelForm: 'Cancelado' },
]

export const STATUS_FILTERS_CHIPS = [
  { key: 'todos',      label: 'Todos',       color: '#007AFF' },
  { key: 'disponivel', label: 'Disponíveis', color: '#34C759' },
  { key: 'em_uso',     label: 'Em uso',      color: '#5AC8FA' },
  { key: 'cancelado',  label: 'Cancelados',  color: '#FF3B30' },
  { key: 'defeito',    label: 'Defeito',     color: '#FF9500' },
]

export const STATUS_FILTERS_VEHICLES = [
  { key: 'todos',     label: 'Todos',      color: '#007AFF' },
  { key: 'ativo',     label: 'Ativos',     color: '#34C759' },
  { key: 'inativo',   label: 'Inativos',   color: '#8E8E93' },
  { key: 'cancelado', label: 'Cancelados', color: '#FF3B30' },
]

export const STATUS_FILTERS_INVOICES = [
  { key: 'todos',     label: 'Todas',      color: '#007AFF' },
  { key: 'pago',      label: 'Pagas',      color: '#34C759' },
  { key: 'pendente',  label: 'Pendentes',  color: '#FF9500' },
  { key: 'atrasado',  label: 'Atrasadas',  color: '#FF3B30' },
  { key: 'cancelado', label: 'Canceladas', color: '#8E8E93' },
]

export const STATUS_FILTERS_EXPENSES = [
  { key: 'todos',     label: 'Todas',      color: '#007AFF' },
  { key: 'pago',      label: 'Pagas',      color: '#34C759' },
  { key: 'pendente',  label: 'Pendentes',  color: '#FF9500' },
  { key: 'cancelado', label: 'Canceladas', color: '#8E8E93' },
]

export const STATUS_FILTERS_OS = [
  { key: 'todos',           label: 'Todas',          color: '#007AFF' },
  { key: 'aberta',          label: 'Abertas',        color: '#5AC8FA' },
  { key: 'agendada',        label: 'Agendadas',      color: '#5856D6' },
  { key: 'em_andamento',    label: 'Em andamento',   color: '#FF9500' },
  { key: 'aguardando_peca', label: 'Aguard. peca',   color: '#B8860B' },
  { key: 'concluida',       label: 'Concluidas',     color: '#34C759' },
  { key: 'cancelada',       label: 'Canceladas',     color: '#FF3B30' },
]

export const STATUS_FILTERS_MODEL_TYPE = [
  { key: 'todos',   label: 'Todos',   color: '#007AFF' },
  { key: 'veiculo', label: 'Veículo', color: '#5AC8FA' },
  { key: 'pessoal', label: 'Pessoal', color: '#AF52DE' },
  { key: 'carga',   label: 'Carga',   color: '#FF9500' },
]

export const STATUS_FILTERS_MODEL_TECH = [
  { key: 'todos',     label: 'Todos',     color: '#007AFF' },
  { key: '4g',        label: '4G',        color: '#34C759' },
  { key: '2g',        label: '2G',        color: '#FF9500' },
  { key: 'satelital', label: 'Satelital', color: '#5856D6' },
  { key: 'tag',       label: 'TAG BLE',   color: '#AF52DE' },
]

export const STATUS_FILTERS_TICKETS = [
  { key: 'todos',        label: 'Todos',       color: '#007AFF' },
  { key: 'aberto',       label: 'Abertos',     color: '#5AC8FA' },
  { key: 'em_andamento', label: 'Andamento',   color: '#FF9500' },
  { key: 'aguardando',   label: 'Aguardando',  color: '#B8860B' },
  { key: 'resolvido',    label: 'Resolvidos',  color: '#34C759' },
  { key: 'fechado',      label: 'Fechados',    color: '#8E8E93' },
]

/**
 * Opcoes de status para FORMULARIO, tiradas da mesma lista dos cartoes.
 *
 * Existe porque as duas listas divergiram e ninguem viu. Em 20/08/2026 o
 * formulario de Rastreadores oferecia `livre`, `vinculado`, `bancada`,
 * `com_tecnico` e `enviado_instalacao` — cinco estados que NADA no sistema
 * grava ou filtra — enquanto os 403 rastreadores do parque estavam em
 * `instalado`, que o formulario nao oferecia. So `estoque` existia nos dois
 * lados. Na pratica: abrir um rastreador para editar mostrava o status em
 * branco, e salvar gravava vazio por cima.
 *
 * Derivar de uma lista so faz a divergencia deixar de ser possivel. Escolher
 * a lista dos CARTOES como fonte, e nao a do formulario, porque e ela que
 * casa com o que o backend grava (`instalado` na sincronizacao, `estoque` ao
 * desmontar um veiculo).
 *
 * `todos` fica de fora: e um filtro, nao um estado que um registro pode ter.
 */
export function opcoesDeStatus(filtros) {
  return filtros
    .filter(f => f.key !== 'todos')
    .map(f => ({ value: f.key, label: f.labelForm || f.label }))
}
