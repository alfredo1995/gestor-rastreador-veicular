import React from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { colors, spacing } from '../theme';

export function LoadingState({ label = 'Carregando...' }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.blue} />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

/**
 * Estado vazio, no padrao aprovado em 30/09/2026 para o painel: EMOJI grande,
 * titulo e uma frase que diz o que apareceria ali.
 *
 * Ate 01/10 era so titulo e descricao, e o `ListScreen` passava a palavra
 * "Vazio" como titulo nas VINTE E CINCO listagens do aplicativo. Lista vazia
 * sem explicacao parece defeito de carregamento — foi o mesmo achado do funil
 * de Leads no web, no mesmo dia.
 */
export function EmptyState({
  icone = '\u{1F4ED}',
  title = 'Nada por aqui',
  description,
}: {
  icone?: string;
  title?: string;
  description?: string;
}) {
  return (
    <View style={styles.center}>
      <Text style={styles.icone} accessibilityElementsHidden>{icone}</Text>
      <Text style={styles.title}>{title}</Text>
      {description ? <Text style={styles.label}>{description}</Text> : null}
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.center}>
      <Text style={styles.icone} accessibilityElementsHidden>{'\u26A0\uFE0F'}</Text>
      <Text style={[styles.title, { color: colors.red }]}>Não deu para carregar</Text>
      <Text style={styles.label}>{message}</Text>
      {onRetry ? (
        <Text onPress={onRetry} style={styles.retry}>Tentar novamente</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { padding: spacing.xxl, alignItems: 'center', justifyContent: 'center' },
  icone: { fontSize: 46, lineHeight: 52, marginBottom: spacing.sm },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: spacing.sm },
  label: { color: colors.textTertiary, fontSize: 14, textAlign: 'center', marginTop: spacing.xs },
  retry: { color: colors.blue, fontSize: 15, fontWeight: '600', marginTop: spacing.md },
});
