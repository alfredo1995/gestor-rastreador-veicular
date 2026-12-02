// Reports nativo: 4 tipos (financeiro, vendedores, instalacoes, clientes)
// com KPIs e listas. Substituiu o placeholder anterior.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, View, Text, StyleSheet, RefreshControl, TouchableOpacity, TextInput } from 'react-native';
import { Header } from '../components/Header';
import { Screen } from '../components/Screen';
import { LoadingState, ErrorState } from '../components/States';
import { getReport } from '../services/api';
import { colors, radius, spacing } from '../theme';

type ReportType = 'financial' | 'sellers' | 'installations' | 'clients';

const TYPES: Array<{ key: ReportType; label: string; color: string; icon: string }> = [
  { key: 'financial',     label: 'Financeiro',  color: colors.green,  icon: 'FN' },
  { key: 'sellers',       label: 'Vendedores',  color: colors.indigo, icon: 'VD' },
  { key: 'installations', label: 'Instalacoes', color: colors.orange, icon: 'IN' },
  { key: 'clients',       label: 'Clientes',    color: colors.blue,   icon: 'CL' },
];

const fmtBRL = (v: unknown) => {
  const n = Number(v ?? 0);
  return `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const fmtNum = (v: unknown) => Number(v ?? 0).toLocaleString('pt-BR');

const todayMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export function ReportsScreen() {
  const [type, setType] = useState<ReportType | null>(null);
  const [periodo, setPeriodo] = useState<string>(todayMonth);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (t: ReportType) => {
    setError(null);
    setLoading(true);
    try {
      const d = await getReport(t, periodo);
      setData(d);
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      setError(err.response?.data?.message ?? err.message ?? 'Erro ao carregar.');
      setData(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [periodo]);

  useEffect(() => {
    if (type) void load(type);
  }, [type, load]);

  const onRefresh = useCallback(() => {
    if (!type) return;
    setRefreshing(true);
    void load(type);
  }, [type, load]);

  const meta = useMemo(() => TYPES.find((t) => t.key === type), [type]);

  return (
    <Screen>
      <Header title="Relatorios" leadingType="menu" />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.blue} />}
      >
        {/* Periodo */}
        <View style={styles.periodoRow}>
          <Text style={styles.label}>Periodo (YYYY-MM)</Text>
          <TextInput
            style={styles.periodoInput}
            value={periodo}
            onChangeText={setPeriodo}
            placeholder="2026-05"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            keyboardType="numbers-and-punctuation"
          />
        </View>

        {/* Tipos como cards */}
        <View style={styles.types}>
          {TYPES.map((t) => {
            const active = type === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                onPress={() => setType(t.key)}
                activeOpacity={0.7}
                style={[styles.typeCard, active && { borderColor: t.color, backgroundColor: `${t.color}10` }]}
              >
                <View style={[styles.typeIcon, { backgroundColor: t.color }]}>
                  <Text style={styles.typeIconText}>{t.icon}</Text>
                </View>
                <Text style={styles.typeLabel}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Conteudo */}
        {loading && <LoadingState />}
        {error && !loading && <ErrorState message={error} onRetry={() => type && load(type)} />}
        {!loading && !error && !type && (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>Selecione um relatorio acima</Text>
          </View>
        )}

        {!loading && !error && type && data && meta && (
          <>
            <View style={styles.headerSelected}>
              <View style={[styles.typeIconSmall, { backgroundColor: meta.color }]}>
                <Text style={styles.typeIconText}>{meta.icon}</Text>
              </View>
              <Text style={styles.headerSelectedText}>{meta.label} · {String(data.periodo ?? periodo)}</Text>
            </View>
            {type === 'financial'     && <FinancialView     d={data} />}
            {type === 'sellers'       && <SellersView       d={data} />}
            {type === 'installations' && <InstallationsView d={data} />}
            {type === 'clients'       && <ClientsView       d={data} />}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function Kpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.kpiBox}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={[styles.kpiValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

function Pill({ status }: { status: string }) {
  const map: Record<string, string> = {
    pago: colors.green, ativo: colors.green, concluida: colors.green,
    pendente: colors.orange, em_andamento: colors.orange,
    atrasado: colors.red, cancelado: colors.textTertiary, cancelada: colors.textTertiary,
    inadimplente: colors.red, suspenso: colors.orange,
  };
  const c = map[status] ?? colors.cyan;
  return <Text style={{ color: c, fontWeight: '700', fontSize: 11, textTransform: 'uppercase' }}>{status}</Text>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

function FinancialView({ d }: { d: Record<string, unknown> }) {
  const ina = (d.inadimplencia ?? {}) as { qtd?: number; total?: number };
  const fbs = ((d.faturas_por_status as Array<Record<string, unknown>>) ?? []);
  const dpc = ((d.despesas_por_categoria as Array<Record<string, unknown>>) ?? []);
  const com = ((d.comissoes as Array<Record<string, unknown>>) ?? []);
  return (
    <>
      <View style={styles.kpiGrid}>
        <Kpi label="Receita"        value={fmtBRL(d.receita_total)} color={colors.green} />
        <Kpi label="Despesa"        value={fmtBRL(d.despesa_total)} color={colors.red} />
        <Kpi label="Lucro Liquido"  value={fmtBRL(d.lucro_liquido)} color={Number(d.lucro_liquido) >= 0 ? colors.blue : colors.red} />
        <Kpi label="Inadimplencia"  value={`${fmtNum(ina.qtd)} · ${fmtBRL(ina.total)}`} color={colors.orange} />
      </View>
      {fbs.length > 0 && (
        <Section title="Faturas por Status">
          {fbs.map((r, i) => (
            <View key={i} style={styles.row}>
              <Pill status={String(r.status ?? '-')} />
              <Text style={styles.rowMeta}>{fmtNum(r.qtd)} · {fmtBRL(r.total)}</Text>
            </View>
          ))}
        </Section>
      )}
      {dpc.length > 0 && (
        <Section title="Despesas por Categoria">
          {dpc.map((r, i) => (
            <View key={i} style={styles.row}>
              <Text style={styles.rowText}>{String(r.categoria ?? '-').toUpperCase()}</Text>
              <Text style={styles.rowMeta}>{fmtNum(r.qtd)} · {fmtBRL(r.total)}</Text>
            </View>
          ))}
        </Section>
      )}
      {com.length > 0 && (
        <Section title="Comissoes">
          {com.map((c, i) => (
            <View key={i} style={styles.row}>
              <Text style={styles.rowText}>{String(c.nome ?? '-')}</Text>
              <View style={{ alignItems: 'flex-end' }}>
                <Pill status={String(c.status ?? '-')} />
                <Text style={styles.rowMeta}>{fmtBRL(c.total_comissao)}</Text>
              </View>
            </View>
          ))}
        </Section>
      )}
    </>
  );
}

function SellersView({ d }: { d: Record<string, unknown> }) {
  const rows = Array.isArray(d) ? (d as Array<Record<string, unknown>>) : [];
  if (rows.length === 0) return <View style={styles.empty}><Text style={styles.emptyText}>Sem vendedores no periodo</Text></View>;
  return (
    <Section title="Performance">
      {rows.map((v, i) => {
        const meta = Number(v.meta_atingida ?? 0);
        const metaColor = meta >= 100 ? colors.green : meta >= 70 ? colors.orange : colors.red;
        return (
          <View key={i} style={styles.rowCol}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.rowText}>{String(v.nome ?? '-')}</Text>
              <Text style={{ color: metaColor, fontWeight: '700', fontSize: 13 }}>{v.meta_atingida == null ? '-' : `${v.meta_atingida}%`}</Text>
            </View>
            <Text style={styles.rowMeta}>
              {fmtNum(v.vendas)} vendas · {fmtBRL(v.valor_vendas)}
            </Text>
            <Text style={styles.rowMeta}>
              Comiss: {fmtBRL(v.comissao_gerada)} · Pago {fmtBRL(v.comissao_paga)} · Pend {fmtBRL(v.comissao_pendente)}
            </Text>
          </View>
        );
      })}
    </Section>
  );
}

function InstallationsView({ d }: { d: Record<string, unknown> }) {
  const pi = (d.por_instalador as Array<Record<string, unknown>>) ?? [];
  const pt = (d.por_tipo as Array<Record<string, unknown>>) ?? [];
  return (
    <>
      {pi.length > 0 && (
        <Section title="Por Instalador">
          {pi.map((r, i) => (
            <View key={i} style={styles.rowCol}>
              <Text style={styles.rowText}>{String(r.nome ?? '-')}</Text>
              <Text style={styles.rowMeta}>
                Total {fmtNum(r.total_os)} · OK {fmtNum(r.concluidas)} · Pend {fmtNum(r.pendentes)} · {fmtBRL(r.valor_total)}
              </Text>
            </View>
          ))}
        </Section>
      )}
      {pt.length > 0 && (
        <Section title="Por Tipo de Servico">
          {pt.map((r, i) => (
            <View key={i} style={styles.row}>
              <Text style={styles.rowText}>{String(r.tipo_servico ?? '-').replace(/_/g, ' ').toUpperCase()}</Text>
              <Text style={styles.rowMeta}>{fmtNum(r.total)} · {fmtBRL(r.valor_total)}</Text>
            </View>
          ))}
        </Section>
      )}
    </>
  );
}

function ClientsView({ d }: { d: Record<string, unknown> }) {
  const ps = (d.por_status as Array<Record<string, unknown>>) ?? [];
  const ti = (d.top_inadimplentes as Array<Record<string, unknown>>) ?? [];
  const total = ps.reduce((s, r) => s + Number(r.total ?? 0), 0);
  return (
    <>
      <View style={styles.kpiGrid}>
        <Kpi label="Total Clientes" value={fmtNum(total)} color={colors.blue} />
        <Kpi label="Novos no Periodo" value={fmtNum(d.novos_mes)} color={colors.green} />
        <Kpi label="Cancelados" value={fmtNum(d.cancelados_mes)} color={colors.red} />
      </View>
      {ps.length > 0 && (
        <Section title="Distribuicao por Status">
          {ps.map((r, i) => (
            <View key={i} style={styles.row}>
              <Pill status={String(r.status ?? '-')} />
              <Text style={styles.rowMeta}>{fmtNum(r.total)} ({total > 0 ? Math.round((Number(r.total ?? 0) / total) * 100) : 0}%)</Text>
            </View>
          ))}
        </Section>
      )}
      {ti.length > 0 && (
        <Section title="Top 20 Inadimplentes">
          {ti.map((r, i) => (
            <View key={i} style={styles.rowCol}>
              <Text style={styles.rowText}>{String(r.nome ?? '-')}</Text>
              <Text style={styles.rowMeta}>{fmtNum(r.faturas_atrasadas)} faturas · {fmtBRL(r.valor_total_atraso)}</Text>
            </View>
          ))}
        </Section>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  periodoRow: { marginBottom: spacing.md },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.xs },
  periodoInput: {
    backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md,
    fontSize: 16, color: colors.text, borderWidth: 1, borderColor: colors.separator,
  },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  typeCard: {
    flexBasis: '48%', flexGrow: 1,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.separator,
    borderRadius: radius.lg, padding: spacing.md,
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
  },
  typeIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  typeIconSmall: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  typeIconText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  typeLabel: { color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
  headerSelected: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  headerSelectedText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  kpiBox: {
    flexBasis: '48%', flexGrow: 1, backgroundColor: colors.surface,
    borderRadius: radius.lg, padding: spacing.md, alignItems: 'center',
  },
  kpiLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  kpiValue: { color: colors.text, fontSize: 18, fontWeight: '700', marginTop: spacing.xs, textAlign: 'center' },
  section: { marginBottom: spacing.md },
  sectionTitle: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.sm },
  sectionCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md },
  row: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  rowCol: {
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  rowText: { color: colors.text, fontSize: 14, fontWeight: '500' },
  rowMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  empty: { padding: spacing.xxl, alignItems: 'center' },
  emptyText: { color: colors.textTertiary, fontSize: 14 },
});
