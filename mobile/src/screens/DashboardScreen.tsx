import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Header } from '../components/Header';
import { Screen } from '../components/Screen';
import { LoadingState, ErrorState } from '../components/States';
import { useAuth } from '../contexts/AuthContext';
import { getDashboard, getAdminStats } from '../services/api';
import { colors, radius, spacing } from '../theme';

type Stats = Record<string, number | string | null | undefined>;

export function DashboardScreen() {
  const { user } = useAuth();
  const isSuperAdmin = user?.perfil === 'super_admin';
  const nav = useNavigation<any>();
  const [stats, setStats] = useState<Stats>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = isSuperAdmin ? await getAdminStats() : await getDashboard();
      setStats((data ?? {}) as Stats);
      setError(null);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? 'Erro ao carregar dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => { void load(); }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  return (
    <Screen>
      <Header title={isSuperAdmin ? 'Painel Master' : 'Dashboard'} leadingType="menu" />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.blue} />}
      >
        <View style={styles.greetWrap}>
          <Text style={styles.greeting}>Ola,</Text>
          <Text style={styles.name}>{user?.nome ?? 'Usuario'}</Text>
        </View>

        {loading && !refreshing ? (
          <LoadingState />
        ) : error ? (
          <ErrorState message={error} onRetry={() => { setLoading(true); void load(); }} />
        ) : isSuperAdmin ? (
          <View style={styles.grid}>
            <KpiCard icone="🏢" title="Empresas" value={stats.total_tenants} color={colors.teal} />
            <KpiCard icone="🚗" title="Veículos totais" value={stats.total_veiculos} color={colors.orange} />
            <KpiCard icone="👥" title="Usuários" value={stats.total_users} color={colors.blue} />
            <KpiCard icone="💰" title="Receita do mês" value={stats.receita_mes} color={colors.green} />
          </View>
        ) : (
          <>
            <View style={styles.grid}>
              <KpiCard icone="🤝" title="Clientes" value={stats.total_clientes} color={colors.green} onPress={() => nav.navigate('Clients')} />
              <KpiCard icone="🚗" title="Veículos" value={stats.total_veiculos} color={colors.orange} onPress={() => nav.navigate('Vehicles')} />
              <KpiCard icone="📋" title="OS abertas" value={stats.os_abertas} color={colors.purple} onPress={() => nav.navigate('ServiceOrders')} />
              <KpiCard icone="🧾" title="Faturas pendentes" value={stats.faturas_pendentes} color={colors.red} onPress={() => nav.navigate('Invoices')} />
            </View>

            <Text style={styles.sectionTitle}>Atalhos</Text>
            {/* Eram as LETRAS `C`, `V`, `R` e `FA` dentro de quadrados
                coloridos — o mesmo defeito que o dono apontou tres vezes no
                painel web, vivo aqui porque a vistoria so olha o frontend. */}
            <ActionRow color={colors.green} icone="🤝" label="Clientes" onPress={() => nav.navigate('Clients')} />
            <ActionRow color={colors.orange} icone="🚗" label="Veículos" onPress={() => nav.navigate('Vehicles')} />
            <ActionRow color={colors.purple} icone="📡" label="Rastreadores" onPress={() => nav.navigate('Devices')} />
            <ActionRow color={colors.red} icone="🧾" label="Faturas" onPress={() => nav.navigate('Invoices')} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function KpiCard({ icone, title, value, color, onPress }: {
  icone?: string; title: string; value: any; color: string; onPress?: () => void;
}) {
  const Wrapper: any = onPress ? TouchableOpacity : View;
  return (
    <Wrapper
      style={[styles.kpiCard, { borderLeftColor: color }]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      {icone ? <Text style={styles.kpiIcone} accessibilityElementsHidden>{icone}</Text> : null}
      <Text style={styles.kpiTitle}>{title}</Text>
      {/* O numero na cor do cartao: antes era sempre preto, e a cor so existia
          na borda esquerda de 4px — facil de nao notar num celular. */}
      <Text style={[styles.kpiValue, { color }]}>{value ?? '—'}</Text>
    </Wrapper>
  );
}

function ActionRow({ color, icone, label, onPress }: {
  color: string; icone: string; label: string; onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.actionRow} onPress={onPress} activeOpacity={0.7}>
      <View style={[styles.actionIcon, { backgroundColor: color + '22' }]}>
        <Text style={styles.actionIconText} accessibilityElementsHidden>{icone}</Text>
      </View>
      <Text style={styles.actionLabel}>{label}</Text>
      <Text style={styles.chevron}>›</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  greetWrap: { marginBottom: spacing.lg },
  greeting: { color: colors.textTertiary, fontSize: 14 },
  name: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  kpiCard: {
    flexBasis: '48%', flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderLeftWidth: 4,
  },
  kpiTitle: { color: colors.textTertiary, fontSize: 13, fontWeight: '500', textTransform: 'uppercase', letterSpacing: 0.4 },
  kpiIcone: { fontSize: 22, lineHeight: 26, marginBottom: 2 },
  kpiValue: { color: colors.text, fontSize: 28, fontWeight: '700', marginTop: 4 },

  sectionTitle: {
    color: colors.text, fontSize: 18, fontWeight: '700',
    marginTop: spacing.xl, marginBottom: spacing.md,
  },
  actionRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg, padding: spacing.md,
    marginBottom: spacing.sm, minHeight: 56,
  },
  actionIcon: {
    width: 36, height: 36, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  actionIconText: { fontSize: 19, lineHeight: 23 },
  actionLabel: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '500', marginLeft: spacing.md },
  chevron: { color: colors.textTertiary, fontSize: 24, lineHeight: 24 },
});
