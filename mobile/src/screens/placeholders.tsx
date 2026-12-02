// Telas que precisam de UI custom alem de uma listagem (mapa, dashboards
// com graficos, forms longos, etc). Vivem aqui como placeholder com info
// do estado atual + link "abra no painel web" enquanto nao portamos
// completas. Cada uma vai virar arquivo proprio quando portada.

import React, { useEffect, useState, useCallback } from 'react';
import { ScrollView, View, Text, StyleSheet, RefreshControl, Linking, TouchableOpacity } from 'react-native';
import { Header } from '../components/Header';
import { Screen } from '../components/Screen';
import { LoadingState, ErrorState } from '../components/States';
import {
  getSyncStatus, getWhatsappStatus,
  getCashflow, getSettings, getIntegrations,
} from '../services/api';
import { colors, radius, spacing } from '../theme';

// Vem de src/config.ts: o dominio nao pode viver espalhado num app COMPILADO.
export { WEB_URL } from '../config';
import { WEB_URL } from '../config';

function OpenInWebButton({ path }: { path: string }) {
  return (
    <TouchableOpacity
      onPress={() => Linking.openURL(`${WEB_URL}${path}`)}
      activeOpacity={0.7}
      style={styles.webBtn}
    >
      <Text style={styles.webBtnText}>Abrir no painel web</Text>
    </TouchableOpacity>
  );
}

function InfoSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function KV({ k, v }: { k: string; v: string | number | null | undefined }) {
  return (
    <View style={styles.kv}>
      <Text style={styles.k}>{k}</Text>
      <Text style={styles.v}>{v ?? '-'}</Text>
    </View>
  );
}

function useFetch<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try { setData(await fn()); setError(null); }
    catch (e: any) { setError(e?.response?.data?.message ?? e?.message ?? 'Erro.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [fn]);
  useEffect(() => { void load(); }, [load]);
  const refresh = () => { setRefreshing(true); void load(); };
  return { data, loading, error, refreshing, refresh };
}

// Tracking virou tela propria em 01/10/2026: `screens/TrackingScreen.tsx`.
// O placeholder dizia "Total dispositivos: 12" e mandava abrir o painel —
// numa tela de rastreamento isso nao responde nenhuma das perguntas de quem
// abre o app. O mapa continua la (depende de `react-native-maps`), a LISTA
// nao precisava esperar por ele.

// ============================================================
// Sync
// ============================================================

export function SyncScreen() {
  const { data, loading, error, refreshing, refresh } = useFetch(getSyncStatus);
  return (
    <Screen>
      <Header title="Sincronizacao" leadingType="menu" />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.blue} />}>
        {loading ? <LoadingState /> : error ? <ErrorState message={error} /> : (
          <InfoSection title="Status da plataforma">
            {data && Object.entries(data).slice(0, 10).map(([k, v]) => (
              <KV key={k} k={k} v={String(v ?? '-')} />
            ))}
          </InfoSection>
        )}
        <OpenInWebButton path="/sync" />
      </ScrollView>
    </Screen>
  );
}

// ============================================================
// WhatsApp
// ============================================================

export function WhatsAppScreen() {
  const { data, loading, error, refreshing, refresh } = useFetch(getWhatsappStatus);
  return (
    <Screen>
      <Header title="WhatsApp" leadingType="menu" />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.blue} />}>
        {loading ? <LoadingState /> : error ? <ErrorState message={error} /> : (
          <InfoSection title="Conexao">
            {data && Object.entries(data).slice(0, 10).map(([k, v]) => (
              <KV key={k} k={k} v={String(v ?? '-')} />
            ))}
          </InfoSection>
        )}
        <OpenInWebButton path="/whatsapp" />
      </ScrollView>
    </Screen>
  );
}

// ============================================================
// Cashflow
// ============================================================

export function CashflowScreen() {
  const { data, loading, error, refreshing, refresh } = useFetch(getCashflow);
  return (
    <Screen>
      <Header title="Fluxo de Caixa" leadingType="menu" />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.blue} />}>
        {loading ? <LoadingState /> : error ? <ErrorState message={error} /> : (
          <InfoSection title="Resumo">
            {data && Object.entries(data).slice(0, 10).map(([k, v]) => (
              <KV key={k} k={k.replace(/_/g, ' ')} v={String(v ?? '-')} />
            ))}
          </InfoSection>
        )}
        <OpenInWebButton path="/cashflow" />
      </ScrollView>
    </Screen>
  );
}

// Reports virou tela nativa em ./ReportsScreen.tsx (substituiu o
// placeholder antigo). Re-exportamos pra preservar o caminho de import
// existente nas navegacoes.
export { ReportsScreen } from './ReportsScreen';

// ============================================================
// Automations / Settings / Integrations / Apidocs
// ============================================================

export function AutomationsScreen() {
  return (
    <Screen>
      <Header title="Automacoes" leadingType="menu" />
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Em breve</Text>
        <Text style={styles.emptyDesc}>
          Toggles de bloqueio automatico, faturas recorrentes e disparos
          WhatsApp serao portados nas proximas iteracoes.
        </Text>
        <OpenInWebButton path="/automations" />
      </View>
    </Screen>
  );
}

export function SettingsScreen() {
  const { data, loading, error, refreshing, refresh } = useFetch(getSettings);
  return (
    <Screen>
      <Header title="Configuracoes" leadingType="menu" />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.blue} />}>
        {loading ? <LoadingState /> : error ? <ErrorState message={error} /> : (
          <InfoSection title="Empresa">
            {data && Object.entries(data)
              .filter(([k]) => typeof k === 'string' && (k.startsWith('empresa_') || ['timezone','moeda'].includes(k)))
              .slice(0, 10)
              .map(([k, v]) => (
                <KV key={k} k={k.replace(/_/g, ' ')} v={String(v ?? '-')} />
              ))}
          </InfoSection>
        )}
        <OpenInWebButton path="/settings" />
      </ScrollView>
    </Screen>
  );
}

export function IntegrationsScreen() {
  const { data, loading, error, refreshing, refresh } = useFetch(getIntegrations);
  return (
    <Screen>
      <Header title="Integracoes" leadingType="menu" />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.blue} />}>
        {loading ? <LoadingState /> : error ? <ErrorState message={error} /> : (
          <InfoSection title="Configuradas">
            {Array.isArray(data) && data.length === 0 && (
              <Text style={styles.note}>Nenhuma integracao configurada.</Text>
            )}
            {Array.isArray(data) && data.map((it: any, i) => (
              <KV key={i} k={String(it.tipo ?? '-')} v={String(it.status ?? '-')} />
            ))}
          </InfoSection>
        )}
        <OpenInWebButton path="/integrations" />
      </ScrollView>
    </Screen>
  );
}

export function ApiDocsScreen() {
  return (
    <Screen>
      <Header title="API Portal Cliente" leadingType="menu" />
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Documentacao da API</Text>
        <Text style={styles.emptyDesc}>
          Endpoints, exemplos de uso e geracao de tokens.
          Disponivel completo no painel web.
        </Text>
        <OpenInWebButton path="/api-docs" />
      </View>
    </Screen>
  );
}

export function BulkImportScreen() {
  return (
    <Screen>
      <Header title="Migracoes / Sincronismo" leadingType="menu" />
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Importacao em lote</Text>
        <Text style={styles.emptyDesc}>
          Upload de planilha CSV/TSV para migrar veiculos, clientes,
          dispositivos. Disponivel completo no painel web (super admin).
        </Text>
        <OpenInWebButton path="/admin/bulk-import" />
      </View>
    </Screen>
  );
}

export function MigrationApiScreen() {
  return (
    <Screen>
      <Header title="Migrar API" leadingType="menu" />
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Migracao via API externa</Text>
        <Text style={styles.emptyDesc}>
          Wizard passo-a-passo para puxar dados de plataforma externa
          (Traccar, TrackMax). Disponivel completo no painel web.
        </Text>
        <OpenInWebButton path="/admin/migration-api" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  sectionTitle: {
    color: colors.text, fontSize: 13, fontWeight: '700',
    textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: spacing.sm,
  },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md },
  kv: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  k: { color: colors.textSecondary, fontSize: 13, textTransform: 'capitalize' },
  v: { color: colors.text, fontSize: 14, fontWeight: '500', maxWidth: '60%', textAlign: 'right' },
  note: { color: colors.textTertiary, fontSize: 13, padding: spacing.sm },
  empty: { padding: spacing.xxl, alignItems: 'center' },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: spacing.sm },
  emptyDesc: { color: colors.textTertiary, fontSize: 14, textAlign: 'center', marginBottom: spacing.lg, lineHeight: 20 },
  webBtn: {
    margin: spacing.lg,
    backgroundColor: colors.blue,
    minHeight: 44, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  webBtnText: { color: '#FFF', fontWeight: '600', fontSize: 15 },
});
