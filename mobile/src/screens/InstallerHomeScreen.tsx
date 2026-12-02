// Tela inicial do app do instalador - lista as OS do dia atual.
// Substituiu o DrawerNavigator quando user.perfil === 'instalador'.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, RefreshControl, TouchableOpacity,
  TextInput, Linking, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../contexts/AuthContext';
import { getMyAgenda, AgendaItem } from '../services/api';
import { colors, radius, spacing } from '../theme';

const todayISO = () => new Date().toISOString().slice(0, 10);

const STATUS_COLOR: Record<string, string> = {
  aberta: colors.cyan,
  agendada: colors.indigo,
  em_andamento: colors.orange,
  aguardando_peca: colors.yellow,
  concluida: colors.green,
  cancelada: colors.textTertiary,
};

const fmtDateBR = (iso: string) => {
  try {
    const d = new Date(iso + 'T12:00:00');
    return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  } catch { return iso; }
};

export function InstallerHomeScreen() {
  const { user, logout } = useAuth();
  const nav = useNavigation<any>();
  const [date, setDate] = useState<string>(todayISO);
  const [items, setItems] = useState<AgendaItem[]>([]);
  const [installerNome, setInstallerNome] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await getMyAgenda(date);
      setItems(r.items ?? []);
      setInstallerNome(r.installer?.nome ?? '');
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      setError(err.response?.data?.message ?? err.message ?? 'Erro ao carregar.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [date]);

  useEffect(() => { setLoading(true); void load(); }, [load]);
  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const counts = {
    total: items.length,
    pendentes: items.filter((i) => i.status !== 'concluida' && i.status !== 'cancelada').length,
    concluidas: items.filter((i) => i.status === 'concluida').length,
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.greeting}>Olá, {user?.nome ?? 'Técnico'}</Text>
          <Text style={styles.subhead}>{installerNome || 'Sem instalador vinculado'}</Text>
        </View>
        <TouchableOpacity onPress={() => void logout()} style={styles.logoutBtn}>
          <Text style={styles.logoutText}>Sair</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.dateRow}>
        <Text style={styles.dateLabel}>Agenda do dia</Text>
        <TextInput
          value={date}
          onChangeText={setDate}
          placeholder="2026-05-11"
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          style={styles.dateInput}
        />
      </View>

      <View style={styles.kpiRow}>
        <Kpi icone="📋" label="Total" value={counts.total} color={colors.blue} />
        <Kpi icone="⏳" label="Pendentes" value={counts.pendentes} color={colors.orange} />
        <Kpi icone="✅" label="Concluídas" value={counts.concluidas} color={colors.green} />
      </View>

      <Text style={styles.dateText}>{fmtDateBR(date)}</Text>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.blue} />
        </View>
      ) : error ? (
        <View style={[styles.card, { borderLeftWidth: 4, borderLeftColor: colors.red, margin: spacing.lg }]}>
          <Text style={{ color: colors.red, fontWeight: '700' }}>⚠️ {error}</Text>
        </View>
      ) : items.length === 0 ? (
        /* O tecnico abre o aplicativo de manha e, num dia sem ordem, via duas
           linhas de texto cinza. Agenda vazia e informacao boa — mas precisa
           parecer resposta, e nao falha de carregamento. */
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }}>
          <Text style={styles.emptyIcone} accessibilityElementsHidden>🗓️</Text>
          <Text style={styles.emptyTitle}>Nenhuma ordem para este dia</Text>
          <Text style={styles.emptyDesc}>
            Sua agenda está livre em {fmtDateBR(date)}. Troque a data no campo acima para ver
            outro dia — e puxe a lista para baixo para atualizar.
          </Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => String(i.id)}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          renderItem={({ item }) => <OsCard os={item} onPress={() => nav.navigate('InstallerOSDetail', { id: item.id })} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.blue} />}
        />
      )}
    </SafeAreaView>
  );
}

function Kpi({ icone, label, value, color }: { icone?: string; label: string; value: number; color: string }) {
  return (
    <View style={[styles.kpiBox, { borderLeftWidth: 4, borderLeftColor: color }]}>
      {icone ? <Text style={styles.kpiIcone} accessibilityElementsHidden>{icone}</Text> : null}
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={[styles.kpiValue, { color }]}>{value}</Text>
    </View>
  );
}

function OsCard({ os, onPress }: { os: AgendaItem; onPress: () => void }) {
  const c = STATUS_COLOR[os.status] ?? colors.cyan;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={styles.osCard}>
      <View style={styles.timeBadge}>
        <Text style={styles.timeText}>{os.hora_agendada || '--:--'}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: spacing.md, minWidth: 0 }}>
        <Text style={styles.osTitle}>
          {os.numero_os ? `OS ${os.numero_os}` : `OS #${os.id}`} · {String(os.tipo_servico ?? '-').replace(/_/g, ' ').toUpperCase()}
        </Text>
        <Text style={styles.osClient} numberOfLines={1}>{os.client_nome ?? '-'}</Text>
        {os.endereco && <Text style={styles.osMeta} numberOfLines={1}>📍 {os.endereco}</Text>}
        {os.client_telefone && (
          <TouchableOpacity onPress={() => Linking.openURL(`tel:${String(os.client_telefone).replace(/\D/g, '')}`)}>
            <Text style={styles.osPhone}>📞 {os.client_telefone}</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={[styles.statusPill, { backgroundColor: `${c}1A` }]}>
        <Text style={[styles.statusText, { color: c }]}>{os.status?.replace(/_/g, ' ').toUpperCase()}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: spacing.lg, paddingBottom: 0,
  },
  greeting: { color: colors.text, fontSize: 22, fontWeight: '700' },
  subhead: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  logoutBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.red + '18' },
  logoutText: { color: colors.red, fontSize: 13, fontWeight: '600' },

  dateRow: { padding: spacing.lg, paddingBottom: 0 },
  dateLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.xs },
  dateInput: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, fontSize: 16, color: colors.text, borderWidth: 1, borderColor: colors.separator },
  dateText: { color: colors.textSecondary, fontSize: 13, paddingHorizontal: spacing.lg, marginBottom: spacing.sm, marginTop: spacing.sm, textTransform: 'capitalize' },

  kpiRow: { flexDirection: 'row', paddingHorizontal: spacing.lg, gap: spacing.sm, marginTop: spacing.md },
  kpiBox: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center' },
  kpiIcone: { fontSize: 18, lineHeight: 22, marginBottom: 2 },
  kpiLabel: { color: colors.textSecondary, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  kpiValue: { fontSize: 22, fontWeight: '700', marginTop: 2 },

  list: { padding: spacing.lg, paddingTop: spacing.sm },
  osCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderRadius: radius.lg,
    padding: spacing.md, gap: spacing.sm,
  },
  timeBadge: {
    width: 60, height: 60, borderRadius: radius.md,
    backgroundColor: colors.blue + '18',
    alignItems: 'center', justifyContent: 'center',
  },
  timeText: { color: colors.blue, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },

  osTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  osClient: { color: colors.text, fontSize: 14, fontWeight: '500', marginTop: 2 },
  osMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  osPhone: { color: colors.blue, fontSize: 12, marginTop: 2, fontWeight: '600' },

  statusPill: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 9, fontWeight: '700', letterSpacing: 0.4 },

  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, padding: spacing.md },
  emptyIcone: { fontSize: 50, lineHeight: 58, marginBottom: spacing.sm },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: spacing.sm, textAlign: 'center' },
  emptyDesc: { color: colors.textTertiary, fontSize: 14, textAlign: 'center' },
});
