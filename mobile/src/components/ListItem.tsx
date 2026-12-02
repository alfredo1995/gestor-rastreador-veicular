import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { colors, radius, spacing } from '../theme';

export type StatusVariant = 'ativo' | 'inativo' | 'suspenso' | 'cancelado' | 'inadimplente' | 'pendente' | 'pago' | 'concluida' | 'aberta' | string | undefined;

export function ListItem({
  title,
  subtitle,
  avatarLetter,
  avatarColor = colors.blue,
  status,
  rightLabel,
  onPress,
  style,
}: {
  title: string;
  subtitle?: string;
  avatarLetter?: string;
  avatarColor?: string;
  status?: StatusVariant;
  rightLabel?: string;
  onPress?: () => void;
  style?: ViewStyle;
}) {
  const initials = avatarLetter ?? title.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
  const Wrapper: any = onPress ? TouchableOpacity : View;
  /**
   * A BORDA na cor do status, como em toda lista do painel desde 30/09/2026.
   * Antes o estado so aparecia no selo pequeno do canto DIREITO — que e o
   * primeiro a sair da tela num celular estreito, e some atras do nome longo.
   * A borda fica na borda: nao disputa espaco com nada.
   */
  const corDoStatus = status ? corDeStatus(status) : null;
  return (
    <Wrapper
      style={[styles.row, corDoStatus ? { borderLeftWidth: 4, borderLeftColor: corDoStatus } : null, style]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={[styles.avatar, { backgroundColor: avatarColor }]}>
        <Text style={styles.avatarText}>{initials}</Text>
      </View>
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      <View style={styles.right}>
        {status ? <StatusBadge status={status} /> : null}
        {rightLabel ? <Text style={styles.rightLabel}>{rightLabel}</Text> : null}
        {onPress ? <Text style={styles.chevron}>›</Text> : null}
      </View>
    </Wrapper>
  );
}

/** A cor de cada estado — a MESMA escala do painel web. */
const COR_DO_STATUS: Record<string, string> = {
  ativo: colors.green,
  pago: colors.green,
  concluida: colors.green,
  inativo: colors.textTertiary,
  removido: colors.textTertiary,
  suspenso: colors.orange,
  pendente: colors.orange,
  agendada: colors.purple,
  aberta: colors.blue,
  em_andamento: colors.blue,
  cancelado: colors.red,
  cancelada: colors.red,
  inadimplente: colors.red,
  vencida: colors.red,
};

export function corDeStatus(status: StatusVariant): string {
  return COR_DO_STATUS[String(status).toLowerCase()] ?? colors.blue;
}

function StatusBadge({ status }: { status: StatusVariant }) {
  if (!status) return null;
  const c = corDeStatus(status);
  return (
    <View style={[styles.badge, { backgroundColor: c + '22' }]}>
      <Text style={[styles.badgeText, { color: c }]}>{String(status).toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderRadius: radius.lg,
    padding: spacing.md,
  },
  avatar: {
    width: 40, height: 40, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  body: { flex: 1, marginLeft: spacing.md },
  title: { color: colors.text, fontSize: 16, fontWeight: '600' },
  subtitle: { color: colors.textTertiary, fontSize: 13, marginTop: 2 },
  right: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rightLabel: { color: colors.textSecondary, fontSize: 13 },
  chevron: { color: colors.textTertiary, fontSize: 22, lineHeight: 22, marginLeft: 4 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  badgeText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
});
