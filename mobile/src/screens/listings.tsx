// Todas as telas de listagem do RASTOR num so arquivo. Cada uma e
// uma chamada thin ao <ListScreen> generico, parametrizando fetcher
// e mapItem. Quando uma tela ganhar logica especial (filtros custom,
// criar/editar inline, mapa, etc), extrai dela para arquivo proprio.

import React from 'react';
import { ListScreen } from '../components/ListScreen';
import {
  listClients, Client,
  listVehicles, Vehicle,
  listDevices, Device,
  listChips, Chip,
  listDeviceModels, DeviceModel,
  listFornecedores, Fornecedor,
  listApns, Apn,
  listOperadoras, Operadora,
  listPacotesMb, PacoteMb,
  listTecnologias, Tecnologia,
  listServiceOrders, ServiceOrder,
  listInstallationPoints, InstallationPoint,
  listInstallers, Installer,
  listSellers, Seller,
  listInvoices, Invoice,
  listExpenses, Expense,
  listPlans, Plan,
  listContracts, Contract,
  listSupportTickets, SupportTicket,
  listNotifications, Notification,
  listSms, SmsMessage,
  listUsers, AppUser,
  listTenants, Tenant,
  listPlatformPlans, PlatformPlan,
} from '../services/api';
import { colors } from '../theme';

const moneyFmt = (v?: number) => v != null ? `R$ ${Number(v).toFixed(2).replace('.', ',')}` : '';

const FILTERS_STATUS_ATIVOS = [
  { key: '__all__', label: 'Todos' },
  { key: 'ativo', label: 'Ativos' },
  { key: 'inativo', label: 'Inativos' },
];
const FILTERS_CLIENTS = [
  { key: '__all__', label: 'Todos' },
  { key: 'ativo', label: 'Ativos' },
  { key: 'inativo', label: 'Inativos' },
  { key: 'suspenso', label: 'Suspensos' },
  { key: 'cancelado', label: 'Cancelados' },
  { key: 'inadimplente', label: 'Inadimplentes' },
];
const FILTERS_INVOICES = [
  { key: '__all__', label: 'Todas' },
  { key: 'pendente', label: 'Pendentes' },
  { key: 'pago', label: 'Pagas' },
  { key: 'cancelado', label: 'Canceladas' },
];
const FILTERS_MODEL_TECH = [
  { key: '__all__', label: 'Todos' },
  { key: '4g', label: '4G' },
  { key: '2g', label: '2G' },
  { key: 'satelital', label: 'Satelital' },
];

// ============================================================
// CRM
// ============================================================

export function ClientsScreen() {
  return (
    <ListScreen<Client>
      title="Clientes"
      emptyIcon="🤝"
      emptyText="Os clientes da empresa aparecem aqui. Quem cadastra é a gestão, pelo painel."
      fetcher={listClients}
      filterChips={FILTERS_CLIENTS}
      mapItem={(c) => ({
        id: c.id,
        title: c.nome ?? '-',
        subtitle: [c.cpf_cnpj, c.cidade, c.estado].filter(Boolean).join(' · ') || c.email || '-',
        avatarLetter: 'C',
        avatarColor: colors.green,
        status: c.status,
      })}
    />
  );
}

export function VehiclesScreen() {
  return (
    <ListScreen<Vehicle>
      title="Veiculos"
      emptyIcon="🚗"
      emptyText="As placas cadastradas aparecem aqui, com o rastreador montado em cada uma."
      fetcher={listVehicles}
      filterChips={FILTERS_CLIENTS}
      mapItem={(v) => ({
        id: v.id,
        // Maquina agricola nao tem placa — sao 91 nesta frota. O nome que ela
        // tem na plataforma ("ID 019808301380", "JD 6125J") e o unico jeito de
        // distinguir uma da outra na lista.
        title: v.placa ?? v.nome_plataforma ?? '-',
        subtitle:
          ([v.marca, v.modelo, v.ano].filter(Boolean).join(' · ') || v.descricao_plataforma || '') +
          (v.client_nome ? ` · ${v.client_nome}` : ''),
        avatarLetter: 'V',
        avatarColor: colors.orange,
        status: v.status,
      })}
    />
  );
}

// ============================================================
// Dispositivos / Rastreadores
// ============================================================

export function DevicesScreen() {
  return (
    <ListScreen<Device>
      title="Rastreadores"
      emptyIcon="📡"
      emptyText="O estoque de rastreadores, com IMEI, modelo e em qual veículo cada um está."
      fetcher={listDevices}
      mapItem={(d) => ({
        id: d.id,
        title: d.imei ?? '-',
        subtitle: [d.modelo, d.tecnologia, d.tecnico].filter(Boolean).join(' · '),
        avatarLetter: 'R',
        avatarColor: colors.purple,
        status: d.status,
        // Quem abre esta tela no campo quer saber se o rastreador esta
        // comunicando agora — e a pergunta que o tecnico faz antes de sair.
        rightLabel: d.status_plataforma ?? undefined,
      })}
    />
  );
}

export function ChipsScreen() {
  return (
    <ListScreen<Chip>
      title="Chips"
      emptyIcon="📶"
      emptyText="Os chips de dados, por ICCID e operadora."
      fetcher={listChips}
      mapItem={(c) => ({
        id: c.id,
        title: c.iccid ?? '-',
        subtitle: c.operadora ?? '',
        avatarLetter: 'CH',
        avatarColor: colors.pink,
        status: c.status,
      })}
    />
  );
}

export function VehicleAssemblyScreen() {
  return (
    <ListScreen<Vehicle>
      title="Montar Veiculo"
      emptyIcon="🔧"
      emptyText="Aqui aparecem as placas esperando o conjunto rastreador + chip."
      fetcher={listVehicles}
      mapItem={(v) => ({
        id: v.id,
        // Aqui a distincao importa mais do que na listagem: escolhe-se um item
        // desta lista para vincular equipamento. Noventa e uma linhas escritas
        // "-" fazem vincular o rastreador na maquina errada.
        title: v.placa ?? v.nome_plataforma ?? '-',
        subtitle: 'Toque para vincular dispositivo + chip',
        avatarLetter: 'M',
        avatarColor: colors.green,
        status: v.status,
      })}
    />
  );
}

// ============================================================
// Cadastros
// ============================================================

export function DeviceModelsScreen() {
  return (
    <ListScreen<DeviceModel>
      title="Modelos"
      emptyIcon="📦"
      emptyText="Os modelos de rastreador que a empresa usa, com fabricante e protocolo."
      fetcher={listDeviceModels}
      filterChips={FILTERS_MODEL_TECH}
      filterParam="tech"
      mapItem={(m) => ({
        id: m.id,
        title: m.nome ?? '-',
        subtitle: [m.fabricante, m.protocolo, m.tipo].filter(Boolean).join(' · '),
        avatarLetter: 'MO', avatarColor: colors.indigo, status: m.status,
      })}
    />
  );
}
export function FornecedoresScreen() {
  return (
    <ListScreen<Fornecedor>
      title="Fornecedores"
      emptyIcon="🏭"
      emptyText="De quem a empresa compra rastreador e chip."
      fetcher={listFornecedores}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(f) => ({
        id: f.id, title: f.nome ?? '-', subtitle: f.cnpj ?? '',
        avatarLetter: 'FN', avatarColor: colors.orange, status: f.status,
      })}
    />
  );
}
export function ApnsScreen() {
  return (
    <ListScreen<Apn>
      title="APN"
      emptyIcon="🌐"
      emptyText="As APNs de cada operadora — é por elas que o chip acha a internet."
      fetcher={listApns}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(a) => ({
        id: a.id, title: a.nome ?? '-', subtitle: [a.apn, a.operadora].filter(Boolean).join(' · '),
        avatarLetter: 'AN', avatarColor: colors.cyan, status: a.status,
      })}
    />
  );
}
export function OperadorasScreen() {
  return (
    <ListScreen<Operadora>
      title="Operadoras"
      emptyIcon="📞"
      emptyText="As operadoras de telefonia dos chips."
      fetcher={listOperadoras}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(o) => ({
        id: o.id,
        title: o.nome ?? '-',
        subtitle: [
          o.tipo ? o.tipo.toUpperCase() : null,
          o.fornecedor_nome ? `Forn: ${o.fornecedor_nome}` : null,
          o.tecnologias || null,
        ].filter(Boolean).join(' · ') || '-',
        avatarLetter: 'OP', avatarColor: colors.pink, status: o.status,
      })}
    />
  );
}
export function PacotesMbScreen() {
  return (
    <ListScreen<PacoteMb>
      title="Pacotes MB"
      emptyIcon="📊"
      emptyText="Os pacotes de dados contratados, com a franquia de cada um."
      fetcher={listPacotesMb}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(p) => ({
        id: p.id, title: p.nome ?? '-',
        subtitle: [p.operadora, p.franquia_mb ? `${p.franquia_mb} MB` : null].filter(Boolean).join(' · '),
        avatarLetter: 'PM', avatarColor: colors.green,
        rightLabel: moneyFmt(p.valor), status: p.status,
      })}
    />
  );
}
export function TecnologiasScreen() {
  return (
    <ListScreen<Tecnologia>
      title="Tecnologias"
      emptyIcon="⚙️"
      emptyText="As tecnologias de rede (2G, 4G, NB-IoT) que os rastreadores usam."
      fetcher={listTecnologias}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(t) => ({
        id: t.id,
        title: t.nome ?? '-',
        subtitle: t.descricao ? `Conexão/Dados: ${t.descricao}` : '',
        avatarLetter: 'TC', avatarColor: colors.red, status: t.status,
      })}
    />
  );
}

// ============================================================
// Rastreamento
// ============================================================

// GEOCERCAS saiu em 18/09/2026, junto com a tela do web.
//
// Quem dispara o alerta e a plataforma (TrackMax/Traccar), que mantem os
// proprios vinculos aparelho -> cerca; o cadastro do RASTOR nunca chegava ate
// la. Listar cercas aqui mostraria um cadastro que nao vigia nada.

// ============================================================
// Operacional
// ============================================================

export function ServiceOrdersScreen() {
  return (
    <ListScreen<ServiceOrder>
      title="Ordens de Servico"
      emptyIcon="📋"
      emptyText="As ordens de instalação, manutenção e retirada. Elas nascem da venda."
      fetcher={listServiceOrders}
      mapItem={(os) => ({
        id: os.id,
        title: `OS #${os.numero ?? os.id}`,
        subtitle: [os.tipo_servico, os.client_nome, os.data_servico].filter(Boolean).join(' · '),
        avatarLetter: 'OS', avatarColor: colors.indigo,
        rightLabel: moneyFmt(os.valor), status: os.status,
      })}
    />
  );
}
export function InstallationPointsScreen() {
  return (
    <ListScreen<InstallationPoint>
      title="Pontos de Instalacao"
      emptyIcon="📍"
      emptyText="Onde a instalação acontece: oficina própria, parceira ou atendimento em campo."
      fetcher={listInstallationPoints}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(p) => ({
        id: p.id, title: p.nome ?? '-', subtitle: [p.cidade, p.uf].filter(Boolean).join(' / '),
        avatarLetter: 'PI', avatarColor: colors.teal, status: p.status,
      })}
    />
  );
}

// ============================================================
// Financeiro
// ============================================================

export function InvoicesScreen() {
  return (
    <ListScreen<Invoice>
      title="Faturas"
      emptyIcon="🧾"
      emptyText="As cobranças emitidas aos clientes."
      fetcher={listInvoices}
      filterChips={FILTERS_INVOICES}
      mapItem={(inv) => ({
        id: inv.id,
        title: `Fat #${inv.numero ?? inv.id}`,
        subtitle: [inv.client_nome, inv.vencimento].filter(Boolean).join(' · '),
        avatarLetter: 'FA', avatarColor: colors.red,
        rightLabel: moneyFmt(inv.valor), status: inv.status,
      })}
    />
  );
}
export function ExpensesScreen() {
  return (
    <ListScreen<Expense>
      title="Despesas"
      emptyIcon="💸"
      emptyText="O que a empresa paga: aluguel, chip, comissão, imposto."
      fetcher={listExpenses}
      mapItem={(e) => ({
        id: e.id,
        title: e.descricao ?? '-',
        subtitle: [e.categoria, e.vencimento ?? e.data].filter(Boolean).join(' · '),
        avatarLetter: 'DE', avatarColor: colors.orange,
        rightLabel: moneyFmt(e.valor), status: e.status,
      })}
    />
  );
}

// ============================================================
// Comunicacao
// ============================================================

export function SupportTicketsScreen() {
  return (
    <ListScreen<SupportTicket>
      title="Suporte"
      emptyIcon="🎧"
      emptyText="Os chamados abertos pelos clientes."
      fetcher={listSupportTickets}
      mapItem={(t) => ({
        id: t.id, title: t.assunto ?? '-',
        subtitle: [t.client_nome, t.prioridade].filter(Boolean).join(' · '),
        avatarLetter: 'SU', avatarColor: colors.purple, status: t.status,
      })}
    />
  );
}
// SMS: historico do gateway. Envio fica no painel web — a tela mobile e
// de acompanhamento, como as demais listagens.
export function SmsScreen() {
  return (
    <ListScreen<SmsMessage>
      title="SMS"
      emptyIcon="📱"
      emptyText="As mensagens de texto enviadas pelo sistema."
      fetcher={listSms}
      mapItem={(m) => ({
        id: m.id, title: m.numero ?? '-',
        subtitle: [m.texto, m.operadora, m.erro].filter(Boolean).join(' · '),
        avatarLetter: 'SM', avatarColor: colors.orange, status: m.status,
      })}
    />
  );
}
export function NotificationsScreen() {
  return (
    <ListScreen<Notification>
      title="Notificacoes"
      emptyIcon="🔔"
      emptyText="Os avisos do sistema: contrato enviado, cobrança disparada, rastreador mudo."
      fetcher={listNotifications}
      mapItem={(n) => ({
        id: n.id, title: n.titulo ?? '-',
        subtitle: [n.mensagem, n.canal].filter(Boolean).join(' · '),
        avatarLetter: 'NO', avatarColor: colors.red,
        status: n.lida ? 'lida' : 'pendente',
      })}
    />
  );
}

// ============================================================
// Equipe
// ============================================================

export function SellersScreen() {
  return (
    <ListScreen<Seller>
      title="Vendedores"
      emptyIcon="💼"
      emptyText="Quem vende, e para quem a comissão é calculada."
      fetcher={listSellers}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(s) => ({
        id: s.id, title: s.nome ?? '-',
        subtitle: s.comissao != null ? `Comissao ${s.comissao}%` : '',
        avatarLetter: 'VE', avatarColor: colors.pink,
        rightLabel: s.meta_mensal != null ? `Meta ${moneyFmt(s.meta_mensal)}` : '',
        status: s.status,
      })}
    />
  );
}
export function InstallersScreen() {
  return (
    <ListScreen<Installer>
      title="Instaladores"
      emptyIcon="🛠️"
      emptyText="Os técnicos que executam as ordens de serviço."
      fetcher={listInstallers}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(i) => ({
        id: i.id, title: i.nome ?? '-',
        subtitle: [i.telefone, i.cidade].filter(Boolean).join(' · '),
        avatarLetter: 'IN', avatarColor: colors.orange, status: i.status,
      })}
    />
  );
}
export function UsersScreen() {
  return (
    <ListScreen<AppUser>
      title="Usuarios"
      emptyIcon="👥"
      emptyText="Quem tem login no sistema, e com qual perfil."
      fetcher={listUsers}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(u) => ({
        id: u.id, title: u.nome ?? '-',
        subtitle: [u.email, u.perfil].filter(Boolean).join(' · '),
        avatarLetter: 'US', avatarColor: colors.blue, status: u.status,
      })}
    />
  );
}

// ============================================================
// Gestao
// ============================================================

export function PlansScreen() {
  return (
    <ListScreen<Plan>
      title="Planos"
      emptyIcon="📑"
      emptyText="Os planos que a empresa oferece aos clientes dela."
      fetcher={listPlans}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(p) => ({
        id: p.id, title: p.nome ?? '-',
        subtitle: [p.descricao, p.periodicidade].filter(Boolean).join(' · '),
        avatarLetter: 'PL', avatarColor: colors.teal,
        rightLabel: moneyFmt(p.valor), status: p.status,
      })}
    />
  );
}
export function ContractsScreen() {
  return (
    <ListScreen<Contract>
      title="Contratos"
      emptyIcon="✍️"
      emptyText="Os contratos gerados e os já assinados."
      fetcher={listContracts}
      mapItem={(c) => ({
        id: c.id, title: c.titulo ?? '-', subtitle: c.tipo ?? '',
        avatarLetter: 'CT', avatarColor: colors.cyan, status: c.status,
      })}
    />
  );
}

// ============================================================
// Admin (super_admin)
// ============================================================

export function TenantsScreen() {
  return (
    <ListScreen<Tenant>
      title="Empresas"
      emptyIcon="🏢"
      emptyText="As empresas clientes da plataforma."
      fetcher={listTenants}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(t) => ({
        id: t.id, title: t.empresa_nome ?? '-',
        subtitle: [t.cnpj, t.modo_operacao].filter(Boolean).join(' · '),
        avatarLetter: 'E', avatarColor: colors.teal, status: t.status,
      })}
    />
  );
}
export function PlatformPlansScreen() {
  return (
    <ListScreen<PlatformPlan>
      title="Planos da Plataforma"
      emptyIcon="📋"
      emptyText="Os planos que a plataforma vende às empresas."
      fetcher={listPlatformPlans}
      filterChips={FILTERS_STATUS_ATIVOS}
      mapItem={(p) => ({
        id: p.id,
        title: p.nome ?? '-',
        subtitle: [p.plataforma, p.max_veiculos != null ? `${p.max_veiculos} veiculos` : null].filter(Boolean).join(' · '),
        avatarLetter: 'PP', avatarColor: colors.cyan,
        rightLabel: moneyFmt(p.valor), status: p.status,
      })}
    />
  );
}
