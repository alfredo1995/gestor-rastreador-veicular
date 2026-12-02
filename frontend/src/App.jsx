import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import Layout from './components/Layout'
import PromptInstalar from './components/PromptInstalar'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Clients from './pages/Clients'
import Vehicles from './pages/Vehicles'
import Devices from './pages/Devices'
import Plans from './pages/Plans'
import ServiceOrders from './pages/ServiceOrders'
import Invoices from './pages/Invoices'
import Cobrancas from './pages/Cobrancas'
import Reajustes from './pages/Reajustes'
import Expenses from './pages/Expenses'
import Cashflow from './pages/Cashflow'
import Sellers from './pages/Sellers'
import Comissoes from './pages/Comissoes'
import Installers from './pages/Installers'
import Users from './pages/Users'
import SupportTickets from './pages/SupportTickets'
import Contracts from './pages/Contracts'
import WhatsApp from './pages/WhatsApp'
import WhatsAppMassa from './pages/WhatsAppMassa'
import Sms from './pages/Sms'
import Asaas from './pages/Asaas'
import Fiscal from './pages/Fiscal'
import Tracking from './pages/Tracking'
import Notifications from './pages/Notifications'
import Reports from './pages/Reports'
import Automations from './pages/Automations'
import Chips from './pages/Chips'
import DeviceModels from './pages/DeviceModels'
import InstallationPoints from './pages/InstallationPoints'
import Settings from './pages/Settings'
import Auditoria from './pages/Auditoria'
import FaturaPublica from './pages/FaturaPublica'
import ConferirContrato from './pages/ConferirContrato'
import Integrations from './pages/Integrations'
import Migration from './pages/Migration'
import Sync from './pages/Sync'
import VehicleAssembly from './pages/VehicleAssembly'
import AdminDashboard from './pages/AdminDashboard'
import Tenants from './pages/Tenants'
import PlatformPlans from './pages/PlatformPlans'
import Precos from './pages/Precos'
import Observabilidade from './pages/Observabilidade'
import MinhaConta from './pages/MinhaConta'
import Indicadores from './pages/Indicadores'
import BulkImport from './pages/BulkImport'
import ApiDocs from './pages/ApiDocs'
import Fornecedores from './pages/Fornecedores'
import Apns from './pages/Apns'
import Operadoras from './pages/Operadoras'
import PacotesMb from './pages/PacotesMb'
import Tecnologias from './pages/Tecnologias'
import Fechamentos from './pages/Fechamentos'
import Strategic from './pages/Strategic'
import Leads from './pages/Leads'
import Dunning from './pages/Dunning'
import Agenda from './pages/Agenda'
import Nps from './pages/Nps'
import NpsRespond from './pages/NpsRespond'
import Referrals from './pages/Referrals'
import ReferralLanding from './pages/ReferralLanding'
import AssinarContrato from './pages/AssinarContrato'
import InfoUpdates from './pages/InfoUpdates'

function PrivateRoute({ children }) {
  const { isAuthenticated, loading } = useAuth()

  if (loading) {
    return <div className="ios-loading"><div className="ios-spinner" /></div>
  }

  return isAuthenticated ? children : <Navigate to="/login" />
}

function SmartDashboard() {
  const { user } = useAuth()
  if (user?.perfil === 'super_admin') {
    return <Navigate to="/admin" replace />
  }
  // O tecnico caia no painel gerencial (MRR, churn, funil), com tudo em zero
  // porque essas consultas sao fechadas a ele. O que ele abre no celular e a
  // lista das ordens dele.
  if (user?.perfil === 'instalador') {
    return <Navigate to="/service-orders" replace />
  }
  // Mesmo caso com o vendedor: o painel gerencial e quase todo fechado a ele.
  // O que ele abre no celular e o proprio funil.
  if (user?.perfil === 'vendedor') {
    return <Navigate to="/leads" replace />
  }
  return <Dashboard />
}

export default function App() {
  return (
    <>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/portal/nps/:token" element={<NpsRespond />} />
      <Route path="/portal/indique/:code" element={<ReferralLanding />} />
      {/* Assinatura de contrato: publica, sem login. O cliente chega aqui pelo
          link que a empresa manda por WhatsApp. Ate 25/08/2026 essa rota nao
          existia e o link apontava para a API, que responde JSON. */}
      <Route path="/portal/contrato/:token" element={<AssinarContrato />} />
      <Route path="/portal/fatura/:token" element={<FaturaPublica />} />
      {/* Conferencia de contrato: publica, e com o codigo opcional no caminho.
          O endereco SEM o codigo vai impresso no PDF (quem tem papel digita);
          o COM codigo serve para quem recebeu o PDF e pode clicar. */}
      <Route path="/portal/conferir" element={<ConferirContrato />} />
      <Route path="/portal/conferir/:impressao" element={<ConferirContrato />} />

      <Route path="/" element={
        <PrivateRoute><Layout /></PrivateRoute>
      }>
        <Route index element={<SmartDashboard />} />

        {/* Qualquer perfil. A contratacao da empresa so aparece para admin
            e financeiro — ver o topo de MinhaConta.jsx. */}
        <Route path="minha-conta" element={<MinhaConta />} />

        {/* Super Admin */}
        <Route path="admin" element={<AdminDashboard />} />
        <Route path="admin/tenants" element={<Tenants />} />
        <Route path="admin/platform-plans" element={<PlatformPlans />} />
        <Route path="admin/precos" element={<Precos />} />
        <Route path="admin/observabilidade" element={<Observabilidade />} />
        <Route path="admin/bulk-import" element={<BulkImport />} />
        <Route path="admin/migration-api" element={<Migration />} />
        <Route path="admin/api-docs" element={<ApiDocs />} />

        {/* CRM */}
        <Route path="leads" element={<Leads />} />
        <Route path="referrals" element={<Referrals />} />
        <Route path="clients" element={<Clients />} />
        <Route path="vehicles" element={<Vehicles />} />
        <Route path="devices" element={<Devices />} />
        <Route path="chips" element={<Chips />} />
        <Route path="device-models" element={<DeviceModels />} />
        <Route path="fornecedores" element={<Fornecedores />} />
        <Route path="apns" element={<Apns />} />
        <Route path="operadoras" element={<Operadoras />} />
        <Route path="pacotes-mb" element={<PacotesMb />} />
        <Route path="tecnologias" element={<Tecnologias />} />
        <Route path="plans" element={<Plans />} />

        {/* Operacional */}
        <Route path="agenda" element={<Agenda />} />
        <Route path="service-orders" element={<ServiceOrders />} />
        <Route path="installation-points" element={<InstallationPoints />} />
        <Route path="contracts" element={<Contracts />} />

        {/* Financeiro */}
        <Route path="dunning" element={<Dunning />} />
        <Route path="invoices" element={<Invoices />} />
        <Route path="cobrancas" element={<Cobrancas />} />
        <Route path="reajustes" element={<Reajustes />} />
        <Route path="expenses" element={<Expenses />} />
        <Route path="cashflow" element={<Cashflow />} />
        <Route path="billing/asaas" element={<Asaas />} />
        <Route path="fiscal" element={<Fiscal />} />

        {/* Rastreamento */}
        <Route path="tracking" element={<Tracking />} />

        {/* Comunicacao */}
        <Route path="whatsapp" element={<WhatsApp />} />
        <Route path="whatsapp/massa" element={<WhatsAppMassa />} />
        <Route path="sms" element={<Sms />} />
        <Route path="support-tickets" element={<SupportTickets />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="nps" element={<Nps />} />

        {/* Equipe */}
        <Route path="sellers" element={<Sellers />} />
        <Route path="comissoes" element={<Comissoes />} />
        <Route path="installers" element={<Installers />} />
        <Route path="indicadores" element={<Indicadores />} />
        <Route path="users" element={<Users />} />

        {/* Gestao */}
        <Route path="strategic" element={<Strategic />} />
        <Route path="reports" element={<Reports />} />
        <Route path="fechamentos/vendedores" element={<Fechamentos tipo="vendedor" title="Fechamento de Vendedores" pageColor="pink" />} />
        <Route path="fechamentos/tecnicos" element={<Fechamentos tipo="tecnico" title="Fechamento de Técnicos" pageColor="orange" />} />
        <Route path="fechamentos/indicadores" element={<Fechamentos tipo="indicador" title="Fechamento de Indicadores" pageColor="green" />} />
        <Route path="fechamentos/pontos" element={<Fechamentos tipo="ponto" title="Fechamento de Pontos de Instalação" pageColor="teal" />} />
        <Route path="automations" element={<Automations />} />
        <Route path="settings" element={<Settings />} />
        <Route path="auditoria" element={<Auditoria />} />
        <Route path="info-updates" element={<InfoUpdates />} />
        <Route path="integrations" element={<Integrations />} />
        {/* `api-docs` NAO tem rota de empresa desde 21/08/2026. Tirar so do
            menu esconderia o link e deixaria a URL funcionando — quem ja
            tivesse o endereco continuaria entrando. Sem a rota, /api-docs cai
            no `path="*"` abaixo e volta para o Dashboard. A versao do
            super_admin fica em /admin/api-docs. */}
        <Route path="vehicle-assembly" element={<VehicleAssembly />} />
        <Route path="sync" element={<Sync />} />
      </Route>

      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
    {/* Convite de instalar o app (PWA) — aparece no Android quando o navegador
        avisa que da para instalar, e no iOS com as instrucoes manuais. */}
    <PromptInstalar />
    </>
  )
}
