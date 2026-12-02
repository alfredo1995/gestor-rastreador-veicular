// Drawer principal do app. As secoes espelham a sidebar do painel web,
// mas em formato vertical com cores por categoria. Ao tocar em um item,
// abre a tela correspondente substituindo o conteudo a direita.

import React from 'react';
import { API_BASE_URL } from '../config';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import {
  createDrawerNavigator,
  DrawerContentComponentProps,
} from '@react-navigation/drawer';
import { useAuth } from '../contexts/AuthContext';
import { colors, radius, spacing } from '../theme';

// Logo do tenant pode vir como path relativo ('/uploads/logos/x.png')
// ou URL absoluta. Se for path, prefixa com a base do API host atual.
function resolveLogoUrl(logo: string): string {
  if (/^https?:\/\//i.test(logo)) return logo;
  const base = API_BASE_URL;
  const origin = base.replace(/\/api\/?$/, '');
  return origin + (logo.startsWith('/') ? logo : '/' + logo);
}

import { DashboardScreen } from '../screens/DashboardScreen';
import {
  ClientsScreen, VehiclesScreen,
  DevicesScreen, ChipsScreen, VehicleAssemblyScreen,
  DeviceModelsScreen, FornecedoresScreen, ApnsScreen,
  OperadorasScreen, PacotesMbScreen, TecnologiasScreen,
  ServiceOrdersScreen, InstallationPointsScreen,
  InvoicesScreen, ExpensesScreen,
  SmsScreen,
  SupportTicketsScreen, NotificationsScreen,
  SellersScreen, InstallersScreen, UsersScreen,
  PlansScreen, ContractsScreen,
  TenantsScreen, PlatformPlansScreen,
} from '../screens/listings';
import { TrackingScreen } from '../screens/TrackingScreen';
import {
  SyncScreen, WhatsAppScreen,
  CashflowScreen, ReportsScreen, AutomationsScreen,
  SettingsScreen, IntegrationsScreen, ApiDocsScreen,
  BulkImportScreen, MigrationApiScreen,
} from '../screens/placeholders';
import {
  FechamentosVendedoresScreen, FechamentosTecnicosScreen,
} from '../screens/FechamentosScreen';

type Item = { route: string; label: string; letter: string; color: string; component: React.ComponentType };

type Section = { title: string; color: string; items: Item[] };

const tenantSections: Section[] = [
  {
    title: 'Inicio', color: colors.blue, items: [
      { route: 'Dashboard', label: 'Dashboard', letter: 'D', color: colors.blue, component: DashboardScreen },
    ],
  },
  {
    title: 'CRM', color: colors.green, items: [
      { route: 'Clients', label: 'Clientes', letter: 'C', color: colors.green, component: ClientsScreen },
      { route: 'Vehicles', label: 'Veiculos', letter: 'V', color: colors.orange, component: VehiclesScreen },
    ],
  },
  {
    title: 'Dispositivos', color: colors.purple, items: [
      { route: 'Devices', label: 'Rastreadores', letter: 'R', color: colors.purple, component: DevicesScreen },
      { route: 'Chips', label: 'Chips', letter: 'CH', color: colors.pink, component: ChipsScreen },
      { route: 'VehicleAssembly', label: 'Montar Veiculo', letter: 'M', color: colors.green, component: VehicleAssemblyScreen },
    ],
  },
  {
    title: 'Cadastros', color: colors.indigo, items: [
      { route: 'DeviceModels', label: 'Modelos', letter: 'MO', color: colors.indigo, component: DeviceModelsScreen },
      { route: 'Fornecedores', label: 'Fornecedores', letter: 'FN', color: colors.orange, component: FornecedoresScreen },
      { route: 'Apns', label: 'APN', letter: 'AN', color: colors.cyan, component: ApnsScreen },
      { route: 'Operadoras', label: 'Operadoras', letter: 'OP', color: colors.pink, component: OperadorasScreen },
      { route: 'PacotesMb', label: 'Pacotes MB', letter: 'PM', color: colors.green, component: PacotesMbScreen },
      { route: 'Tecnologias', label: 'Tecnologias', letter: 'TC', color: colors.red, component: TecnologiasScreen },
    ],
  },
  {
    title: 'Rastreamento', color: colors.blue, items: [
      { route: 'Tracking', label: 'Mapa / Posicoes', letter: 'MP', color: colors.blue, component: TrackingScreen },
      { route: 'Sync', label: 'Sincronizacao', letter: 'SY', color: colors.cyan, component: SyncScreen },
    ],
  },
  {
    title: 'Operacional', color: colors.orange, items: [
      { route: 'ServiceOrders', label: 'Ordens de Servico', letter: 'OS', color: colors.indigo, component: ServiceOrdersScreen },
      { route: 'InstallationPoints', label: 'Pontos Instalacao', letter: 'PI', color: colors.teal, component: InstallationPointsScreen },
    ],
  },
  {
    title: 'Financeiro', color: colors.red, items: [
      { route: 'Invoices', label: 'Faturas', letter: 'FA', color: colors.red, component: InvoicesScreen },
      { route: 'Expenses', label: 'Despesas', letter: 'DE', color: colors.orange, component: ExpensesScreen },
      { route: 'Cashflow', label: 'Fluxo de Caixa', letter: 'FC', color: colors.green, component: CashflowScreen },
    ],
  },
  {
    title: 'Comunicacao', color: colors.teal, items: [
      { route: 'WhatsApp', label: 'WhatsApp', letter: 'WA', color: colors.green, component: WhatsAppScreen },
      { route: 'Sms', label: 'SMS', letter: 'SM', color: colors.orange, component: SmsScreen },
      { route: 'SupportTickets', label: 'Suporte', letter: 'SU', color: colors.purple, component: SupportTicketsScreen },
      { route: 'Notifications', label: 'Notificacoes', letter: 'NO', color: colors.red, component: NotificationsScreen },
    ],
  },
  {
    title: 'Equipe', color: colors.pink, items: [
      { route: 'Sellers', label: 'Vendedores', letter: 'VE', color: colors.pink, component: SellersScreen },
      { route: 'Installers', label: 'Instaladores', letter: 'IN', color: colors.orange, component: InstallersScreen },
      { route: 'Users', label: 'Usuarios', letter: 'US', color: colors.blue, component: UsersScreen },
    ],
  },
  {
    title: 'Fechamentos', color: colors.pink, items: [
      { route: 'FechamentosVendedores', label: 'Vendedores', letter: 'FV', color: colors.pink, component: FechamentosVendedoresScreen },
      { route: 'FechamentosTecnicos',   label: 'Tecnicos',   letter: 'FT', color: colors.orange, component: FechamentosTecnicosScreen },
    ],
  },
  {
    title: 'Gestao', color: colors.cyan, items: [
      { route: 'Plans', label: 'Planos', letter: 'PL', color: colors.teal, component: PlansScreen },
      { route: 'Contracts', label: 'Contratos', letter: 'CT', color: colors.cyan, component: ContractsScreen },
      { route: 'Reports', label: 'Relatorios', letter: 'RE', color: colors.indigo, component: ReportsScreen },
      { route: 'Automations', label: 'Automacoes', letter: 'AU', color: colors.purple, component: AutomationsScreen },
      { route: 'Settings', label: 'Configuracoes', letter: 'CF', color: colors.teal, component: SettingsScreen },
      { route: 'Integrations', label: 'Integracoes', letter: 'IT', color: colors.blue, component: IntegrationsScreen },
      // 'API Portal Cliente' saiu do menu da empresa em 21/08/2026, junto com
      // a versao web. O item some E a rota deixa de ser registrada: este
      // array e a fonte das duas coisas no drawer, entao nao sobra tela
      // alcancavel por navegacao direta. Segue em 'AdminApiDocs' abaixo.
    ],
  },
];

const adminSections: Section[] = [
  {
    title: 'Painel Master', color: colors.indigo, items: [
      { route: 'AdminDashboard', label: 'Painel Master', letter: 'M', color: colors.indigo, component: DashboardScreen },
    ],
  },
  {
    title: 'Gestao Plataforma', color: colors.teal, items: [
      { route: 'Tenants', label: 'Empresas', letter: 'E', color: colors.teal, component: TenantsScreen },
      { route: 'PlatformPlans', label: 'Planos', letter: 'PP', color: colors.cyan, component: PlatformPlansScreen },
      { route: 'BulkImport', label: 'Migracoes / Sincronismo', letter: 'IM', color: colors.indigo, component: BulkImportScreen },
      { route: 'MigrationApi', label: 'Migrar API', letter: 'MG', color: colors.orange, component: MigrationApiScreen },
      { route: 'AdminApiDocs', label: 'API Portal Cliente', letter: 'AP', color: colors.cyan, component: ApiDocsScreen },
    ],
  },
];

const Drawer = createDrawerNavigator();

function CustomDrawerContent(props: DrawerContentComponentProps) {
  const { user, logout } = useAuth();
  const isSuperAdmin = user?.perfil === 'super_admin';
  const sections = isSuperAdmin ? adminSections : tenantSections;
  const activeRoute = props.state.routeNames[props.state.index];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={styles.brand}>
        <Image
          source={
            (user as any)?.tenant_logo_url
              ? { uri: resolveLogoUrl((user as any).tenant_logo_url) }
              : require('../../assets/icon.png')
          }
          style={styles.logoImg}
          resizeMode="contain"
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.brandTitle} numberOfLines={1}>
            {(user as any)?.tenant_nome || 'RASTOR'}
          </Text>
          <Text style={styles.brandSub} numberOfLines={1}>{user?.nome ?? '-'}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {sections.map((sec) => (
          <View key={sec.title} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: sec.color }]}>{sec.title.toUpperCase()}</Text>
            {sec.items.map((item) => {
              const isActive = activeRoute === item.route;
              return (
                <TouchableOpacity
                  key={item.route}
                  style={[styles.row, isActive && { backgroundColor: colors.blue }]}
                  onPress={() => props.navigation.navigate(item.route)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.icon, { backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : item.color }]}>
                    <Text style={[styles.iconText, isActive && { color: '#FFF' }]}>{item.letter}</Text>
                  </View>
                  <Text style={[styles.rowLabel, isActive && { color: '#FFF', fontWeight: '600' }]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </ScrollView>

      <TouchableOpacity onPress={() => void logout()} style={styles.logoutBtn} activeOpacity={0.7}>
        <Text style={styles.logoutText}>Sair</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
}

export function DrawerNavigator() {
  const { user } = useAuth();
  const isSuperAdmin = user?.perfil === 'super_admin';
  const sections = isSuperAdmin ? adminSections : tenantSections;
  const initial = sections[0]?.items[0]?.route ?? 'Dashboard';

  return (
    <Drawer.Navigator
      drawerContent={(props) => <CustomDrawerContent {...props} />}
      initialRouteName={initial}
      screenOptions={{
        headerShown: false,
        drawerType: 'front',
        drawerStyle: { width: '85%', maxWidth: 340 },
        overlayColor: 'rgba(0,0,0,0.4)',
      }}
    >
      {sections.flatMap((sec) =>
        sec.items.map((item) => (
          <Drawer.Screen
            key={item.route}
            name={item.route}
            component={item.component}
            options={{ title: item.label }}
          />
        ))
      )}
    </Drawer.Navigator>
  );
}

const styles = StyleSheet.create({
  brand: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
  },
  logoImg: { width: 44, height: 44 },
  brandTitle: { color: colors.text, fontSize: 20, fontWeight: '700', letterSpacing: -0.4 },
  brandSub: { color: colors.textTertiary, fontSize: 13, maxWidth: 180 },

  scroll: { paddingVertical: spacing.md },
  section: { paddingHorizontal: spacing.md, marginBottom: spacing.md },
  sectionTitle: {
    fontSize: 11, fontWeight: '700', letterSpacing: 0.7,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
  },
  row: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: spacing.md, paddingVertical: 9,
    borderRadius: radius.pill, gap: 10,
    marginBottom: 2, minHeight: 44,
  },
  icon: {
    width: 26, height: 26, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
  },
  iconText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  rowLabel: { color: colors.text, fontSize: 14, fontWeight: '500', flex: 1 },

  logoutBtn: {
    margin: spacing.lg, minHeight: 44, borderRadius: radius.pill,
    backgroundColor: colors.red + '18',
    alignItems: 'center', justifyContent: 'center',
  },
  logoutText: { color: colors.red, fontSize: 15, fontWeight: '600' },
});
