import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { colors, spacing } from '../theme';

type HeaderProps = {
  title: string;
  /** Mostra back (default) ou hamburger pra abrir drawer. */
  leadingType?: 'back' | 'menu';
  /** Botao acao a direita (texto + onPress) */
  action?: { label: string; onPress: () => void; color?: string };
};

export function Header({ title, leadingType = 'back', action }: HeaderProps) {
  const nav = useNavigation<any>();
  const onLeading = () => {
    if (leadingType === 'menu') nav.dispatch(DrawerActions.openDrawer());
    else if (nav.canGoBack()) nav.goBack();
  };
  return (
    <View style={styles.row}>
      <TouchableOpacity
        onPress={onLeading}
        style={styles.leading}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityLabel={leadingType === 'menu' ? 'Abrir menu' : 'Voltar'}
      >
        {leadingType === 'menu' ? (
          <View>
            <View style={styles.bar} />
            <View style={[styles.bar, { marginTop: 4 }]} />
            <View style={[styles.bar, { marginTop: 4 }]} />
          </View>
        ) : (
          <Text style={styles.back}>‹ Voltar</Text>
        )}
      </TouchableOpacity>
      <Text style={styles.title} numberOfLines={1}>{title}</Text>
      <TouchableOpacity
        onPress={action?.onPress}
        disabled={!action}
        style={styles.trailing}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        {action ? (
          <Text style={[styles.action, action.color ? { color: action.color } : null]}>
            {action.label}
          </Text>
        ) : null}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    minHeight: 52,
  },
  leading: { width: 80 },
  trailing: { width: 80, alignItems: 'flex-end' },
  back: { color: colors.blue, fontSize: 16, fontWeight: '500' },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', flex: 1, textAlign: 'center' },
  action: { color: colors.blue, fontSize: 15, fontWeight: '600' },
  bar: { width: 22, height: 2.5, backgroundColor: colors.text, borderRadius: 2 },
});
