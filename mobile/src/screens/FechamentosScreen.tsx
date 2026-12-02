// Fechamentos (payouts) - mesma feature que /fechamentos/* no painel web,
// adaptado pra mobile. 1 componente compartilhado por tipo (vendedor/tecnico).
//
// Anexar comprovante/nota fiscal ainda abre o painel web (upload nativo fica
// para uma proxima iteracao com expo-document-picker). VER o anexo ja e
// nativo: baixa autenticado e abre no visualizador do aparelho — a pasta
// /uploads/payouts/ foi fechada e o arquivo so sai pela API. Ver
// services/anexos.ts.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { WEB_URL } from '../config';
import {
  ScrollView, View, Text, StyleSheet, RefreshControl, TouchableOpacity,
  TextInput, Modal, Linking, Alert,
} from 'react-native';
import { Header } from '../components/Header';
import { Screen } from '../components/Screen';
import { LoadingState } from '../components/States';
import {
  listPayouts, generatePayouts, updatePayout, Payout, PayoutListMeta,
} from '../services/api';
import { abrirAnexo, TipoDeAnexo } from '../services/anexos';
import { colors, radius, spacing } from '../theme';

type Tipo = 'vendedor' | 'tecnico';

const fmtBRL = (v: unknown) => {
  const n = Number(v ?? 0);
  return `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const fmtNum = (v: unknown) => Number(v ?? 0).toLocaleString('pt-BR');

const todayMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const STATUS_COLOR: Record<string, string> = {
  pendente:  colors.orange,
  parcial:   colors.yellow,
  pago:      colors.green,
  cancelado: colors.textTertiary,
};

const FORMAS = [
  { value: '',              label: '-' },
  { value: 'pix',           label: 'PIX' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'dinheiro',      label: 'Dinheiro' },
  { value: 'boleto',        label: 'Boleto' },
  { value: 'outros',        label: 'Outros' },
];

function FechamentosScreenInner({ tipo, title }: { tipo: Tipo; title: string }) {
  const [periodo, setPeriodo] = useState<string>(todayMonth);
  const [items, setItems] = useState<Payout[]>([]);
  const [meta, setMeta] = useState<PayoutListMeta>({
    counts: { todos: 0, pendente: 0, parcial: 0, pago: 0, cancelado: 0 },
    total: 0, pago: 0, pendente: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Payout | null>(null);
  const [editForm, setEditForm] = useState<Partial<Payout> & { _data_pagamento?: string }>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await listPayouts(tipo, periodo);
      setItems(r.items);
      setMeta(r.meta);
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      setError(err.response?.data?.message ?? err.message ?? 'Erro ao carregar.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tipo, periodo]);

  useEffect(() => { setLoading(true); void load(); }, [load]);

  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const handleGenerate = useCallback(async () => {
    setGenerating(true);
    try {
      const r = await generatePayouts(tipo, periodo);
      Alert.alert('OK', `${r.created} novos, ${r.updated} atualizados.`);
      await load();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      Alert.alert('Erro', err.response?.data?.message ?? err.message ?? 'Falha ao gerar.');
    } finally {
      setGenerating(false);
    }
  }, [tipo, periodo, load]);

  const openEdit = useCallback((p: Payout) => {
    setEditing(p);
    setEditForm({
      valor_total: p.valor_total,
      valor_pago: p.valor_pago,
      status: p.status,
      forma_pagamento: p.forma_pagamento ?? '',
      ciclo: p.ciclo ?? 'mensal',
      observacao: p.observacao ?? '',
      _data_pagamento: p.data_pagamento ? String(p.data_pagamento).slice(0, 10) : '',
    });
  }, []);

  const handleSave = useCallback(async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await updatePayout(editing.id, {
        valor_total: editForm.valor_total,
        valor_pago: editForm.valor_pago,
        status: editForm.status,
        forma_pagamento: editForm.forma_pagamento || null,
        ciclo: editForm.ciclo,
        observacao: editForm.observacao,
        data_pagamento: editForm._data_pagamento || null,
      } as Partial<Payout>);
      setEditing(null);
      await load();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      Alert.alert('Erro', err.response?.data?.message ?? err.message ?? 'Falha ao salvar.');
    } finally {
      setSaving(false);
    }
  }, [editing, editForm, load]);

  const handleMarkPaid = useCallback(async (p: Payout) => {
    try {
      await updatePayout(p.id, {
        valor_pago: p.valor_total,
        status: 'pago',
        data_pagamento: new Date().toISOString().slice(0, 10),
      });
      await load();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      Alert.alert('Erro', err.response?.data?.message ?? err.message ?? 'Falha.');
    }
  }, [load]);

  const openWebForUpload = useCallback((kind: 'comprovante' | 'nf') => {
    const path = `/fechamentos/${tipo === 'vendedor' ? 'vendedores' : 'tecnicos'}`;
    Alert.alert(
      'Anexar arquivo',
      `Upload de ${kind === 'comprovante' ? 'comprovante' : 'nota fiscal'} requer abertura do painel web. Apos anexar, faca pull-to-refresh nesta lista.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir painel', onPress: () => Linking.openURL(`${WEB_URL}${path}`) },
      ],
    );
  }, [tipo]);

  // Qual anexo esta baixando, no formato "id:tipo" — o card usa para mostrar
  // "..." so no botao tocado, ja que a lista inteira compartilha este estado.
  const [baixando, setBaixando] = useState<string | null>(null);

  const verAnexo = useCallback(async (p: Payout, kind: TipoDeAnexo) => {
    setBaixando(`${p.id}:${kind}`);
    try {
      await abrirAnexo(p.id, kind, kind === 'comprovante' ? p.comprovante_url : p.nf_url);
    } catch (e: unknown) {
      Alert.alert('Anexo', (e as Error)?.message ?? 'Nao foi possivel abrir o anexo.');
    } finally {
      setBaixando(null);
    }
  }, []);

  return (
    <Screen>
      <Header title={title} leadingType="menu" />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.blue} />}
      >
        {/* Periodo + Gerar */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Periodo (YYYY-MM)</Text>
            <TextInput
              style={styles.periodoInput}
              value={periodo}
              onChangeText={setPeriodo}
              placeholder="2026-05"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
            />
          </View>
          <TouchableOpacity
            onPress={handleGenerate}
            disabled={generating}
            style={[styles.primaryBtn, generating && { opacity: 0.6 }]}
          >
            <Text style={styles.primaryBtnText}>{generating ? '...' : 'Gerar / Atualizar'}</Text>
          </TouchableOpacity>
        </View>

        {/* KPIs */}
        <View style={styles.kpiGrid}>
          <Kpi label="Pessoas"  value={fmtNum(meta.counts?.todos ?? 0)} color={colors.blue} />
          <Kpi label="A Pagar"  value={fmtBRL(meta.total)} color={colors.orange} />
          <Kpi label="Pago"     value={fmtBRL(meta.pago)}  color={colors.green} />
          <Kpi label="Pendente" value={fmtBRL(meta.pendente)} color={colors.red} />
        </View>

        {error && (
          <View style={[styles.card, { borderColor: colors.red, backgroundColor: 'rgba(255,59,48,0.06)' }]}>
            <Text style={{ color: colors.red, fontWeight: '700' }}>{error}</Text>
          </View>
        )}

        {loading && items.length === 0 ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Sem fechamentos para {periodo}</Text>
            <Text style={styles.emptyDesc}>
              Toque em "Gerar / Atualizar" para calcular automaticamente a partir das comissoes/OS do periodo.
            </Text>
          </View>
        ) : (
          items.map((p) => (
            <PayoutCard
              key={String(p.id)}
              p={p}
              onMarkPaid={() => handleMarkPaid(p)}
              onEdit={() => openEdit(p)}
              onAttachComprovante={() => openWebForUpload('comprovante')}
              onAttachNf={() => openWebForUpload('nf')}
              onVerAnexo={(kind) => verAnexo(p, kind)}
              baixando={baixando?.startsWith(`${p.id}:`) ? baixando.split(':')[1] : null}
            />
          ))
        )}
      </ScrollView>

      {editing && (
        <Modal visible animationType="slide" transparent onRequestClose={() => setEditing(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <TouchableOpacity onPress={() => setEditing(null)}>
                  <Text style={styles.modalAction}>Cancelar</Text>
                </TouchableOpacity>
                <Text style={styles.modalTitle}>Editar Fechamento</Text>
                <TouchableOpacity onPress={handleSave} disabled={saving}>
                  <Text style={[styles.modalAction, { fontWeight: '700' }]}>{saving ? '...' : 'Salvar'}</Text>
                </TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
                <Text style={[styles.label, { marginTop: 0 }]}>Pessoa</Text>
                <Text style={styles.modalReadOnly}>{editing.pessoa_nome}</Text>

                <Text style={styles.label}>Valor Total (R$)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={String(editForm.valor_total ?? '')}
                  onChangeText={(v) => setEditForm({ ...editForm, valor_total: v })}
                  keyboardType="decimal-pad"
                />

                <Text style={styles.label}>Valor Pago (R$)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={String(editForm.valor_pago ?? '')}
                  onChangeText={(v) => setEditForm({ ...editForm, valor_pago: v })}
                  keyboardType="decimal-pad"
                />

                <Text style={styles.label}>Status</Text>
                <PickerRow
                  options={[
                    { value: 'pendente', label: 'Pendente' },
                    { value: 'parcial', label: 'Parcial' },
                    { value: 'pago', label: 'Pago' },
                    { value: 'cancelado', label: 'Cancelado' },
                  ]}
                  value={String(editForm.status ?? '')}
                  onChange={(v) => setEditForm({ ...editForm, status: v as Payout['status'] })}
                />

                <Text style={styles.label}>Forma de Pagamento</Text>
                <PickerRow
                  options={FORMAS}
                  value={String(editForm.forma_pagamento ?? '')}
                  onChange={(v) => setEditForm({ ...editForm, forma_pagamento: v })}
                />

                <Text style={styles.label}>Ciclo</Text>
                <PickerRow
                  options={[
                    { value: 'mensal', label: 'Mensal' },
                    { value: 'quinzenal', label: 'Quinzenal' },
                  ]}
                  value={String(editForm.ciclo ?? 'mensal')}
                  onChange={(v) => setEditForm({ ...editForm, ciclo: v })}
                />

                <Text style={styles.label}>Data Pagamento (YYYY-MM-DD)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={editForm._data_pagamento ?? ''}
                  onChangeText={(v) => setEditForm({ ...editForm, _data_pagamento: v })}
                  placeholder="2026-05-30"
                  placeholderTextColor={colors.textTertiary}
                  autoCapitalize="none"
                />

                <Text style={styles.label}>Observacao</Text>
                <TextInput
                  style={[styles.modalInput, { height: 80, textAlignVertical: 'top' }]}
                  multiline
                  value={String(editForm.observacao ?? '')}
                  onChangeText={(v) => setEditForm({ ...editForm, observacao: v })}
                />
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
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

function PayoutCard({
  p, onMarkPaid, onEdit, onAttachComprovante, onAttachNf, onVerAnexo, baixando,
}: {
  p: Payout;
  onMarkPaid: () => void;
  onEdit: () => void;
  onAttachComprovante: () => void;
  onAttachNf: () => void;
  onVerAnexo: (kind: TipoDeAnexo) => void;
  /** Tipo do anexo em download neste card, ou null. */
  baixando: string | null;
}) {
  const c = STATUS_COLOR[p.status] ?? colors.cyan;
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{p.pessoa_nome}</Text>
          <Text style={styles.cardMeta}>
            {p.pessoa_origem ?? '-'} · {p.ciclo ?? 'mensal'}
            {p.forma_pagamento ? ` · ${p.forma_pagamento.toUpperCase()}` : ''}
          </Text>
        </View>
        <View style={[styles.statusPill, { backgroundColor: `${c}1A` }]}>
          <Text style={[styles.statusPillText, { color: c }]}>{p.status?.toUpperCase()}</Text>
        </View>
      </View>

      <View style={styles.valuesRow}>
        <View>
          <Text style={styles.valueLabel}>Total</Text>
          <Text style={styles.valueText}>{fmtBRL(p.valor_total)}</Text>
        </View>
        <View>
          <Text style={styles.valueLabel}>Pago</Text>
          <Text style={[styles.valueText, { color: colors.green }]}>{fmtBRL(p.valor_pago)}</Text>
        </View>
        <View>
          <Text style={styles.valueLabel}>Falta</Text>
          <Text style={[styles.valueText, { color: colors.orange }]}>
            {fmtBRL(Number(p.valor_total ?? 0) - Number(p.valor_pago ?? 0))}
          </Text>
        </View>
      </View>

      <View style={styles.attachRow}>
        <TouchableOpacity
          style={[styles.attachBtn, baixando === 'comprovante' && { opacity: 0.6 }]}
          disabled={baixando !== null}
          onPress={p.comprovante_url ? () => onVerAnexo('comprovante') : onAttachComprovante}
        >
          <Text style={[styles.attachBtnText, p.comprovante_url ? { color: colors.green } : null]}>
            {baixando === 'comprovante' ? 'Abrindo...' : p.comprovante_url ? 'Comprovante OK' : '+ Comprovante'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.attachBtn, baixando === 'nf' && { opacity: 0.6 }]}
          disabled={baixando !== null}
          onPress={p.nf_url ? () => onVerAnexo('nf') : onAttachNf}
        >
          <Text style={[styles.attachBtnText, p.nf_url ? { color: colors.green } : null]}>
            {baixando === 'nf' ? 'Abrindo...' : p.nf_url ? 'NF OK' : '+ Nota Fiscal'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.actionsRow}>
        {p.status !== 'pago' && (
          <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.green }]} onPress={onMarkPaid}>
            <Text style={styles.actionBtnText}>Pagar</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.orange }]} onPress={onEdit}>
          <Text style={styles.actionBtnText}>Editar</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function PickerRow({
  options, value, onChange,
}: {
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <View style={styles.pickerRow}>
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <TouchableOpacity
            key={opt.value}
            onPress={() => onChange(opt.value)}
            style={[styles.pickerChip, active && styles.pickerChipActive]}
          >
            <Text style={[styles.pickerChipText, active && styles.pickerChipTextActive]}>{opt.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function FechamentosVendedoresScreen() {
  return <FechamentosScreenInner tipo="vendedor" title="Fechamento Vendedores" />;
}

export function FechamentosTecnicosScreen() {
  return <FechamentosScreenInner tipo="tecnico" title="Fechamento Tecnicos" />;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  headerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginBottom: spacing.md },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: spacing.md, marginBottom: spacing.xs },
  periodoInput: {
    backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md,
    fontSize: 16, color: colors.text, borderWidth: 1, borderColor: colors.separator,
  },
  primaryBtn: {
    backgroundColor: colors.blue, paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', minHeight: 48,
  },
  primaryBtnText: { color: '#FFF', fontSize: 14, fontWeight: '700' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  kpiBox: { flexBasis: '48%', flexGrow: 1, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center' },
  kpiLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  kpiValue: { color: colors.text, fontSize: 18, fontWeight: '700', marginTop: spacing.xs, textAlign: 'center' },

  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.separator, padding: spacing.md, marginBottom: spacing.sm },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  cardMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  statusPill: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: 999 },
  statusPillText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },

  valuesRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  valueLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  valueText: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 2 },

  attachRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  attachBtn: { flex: 1, borderWidth: 1, borderColor: colors.separator, borderStyle: 'dashed', borderRadius: radius.md, padding: spacing.sm, alignItems: 'center' },
  attachBtnText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },

  actionsRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  actionBtn: { flex: 1, borderRadius: radius.md, padding: spacing.sm, alignItems: 'center' },
  actionBtnText: { color: '#FFF', fontSize: 13, fontWeight: '700' },

  empty: { padding: spacing.xxl, alignItems: 'center' },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: spacing.sm },
  emptyDesc: { color: colors.textTertiary, fontSize: 14, textAlign: 'center', lineHeight: 20 },

  modalOverlay: { flex: 1, backgroundColor: colors.overlayDim, justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
  modalAction: { color: colors.blue, fontSize: 16 },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: '600' },
  modalReadOnly: { color: colors.text, fontSize: 16, marginBottom: spacing.sm },
  modalInput: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.md, fontSize: 16, color: colors.text, marginBottom: spacing.sm },

  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.sm },
  pickerChip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 999, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.separator },
  pickerChipActive: { backgroundColor: `${colors.blue}1A`, borderColor: colors.blue },
  pickerChipText: { color: colors.text, fontSize: 13, fontWeight: '500' },
  pickerChipTextActive: { color: colors.blue, fontWeight: '700' },
});
