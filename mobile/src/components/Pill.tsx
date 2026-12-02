import React from 'react';
import { Text, TouchableOpacity, View, ViewStyle, TextStyle, StyleSheet } from 'react-native';
import { colors, radius, spacing } from '../theme';

type Variant = 'primary' | 'tinted' | 'plain';

export function Pill({
  label,
  onPress,
  variant = 'tinted',
  color = colors.blue,
  disabled = false,
  loading = false,
  style,
  textStyle,
}: {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  color?: string;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
}) {
  const bg =
    variant === 'primary' ? color :
    variant === 'tinted' ? color + '22' :
    'transparent';
  const fg = variant === 'primary' ? '#FFFFFF' : color;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.7}
      style={[styles.base, { backgroundColor: bg, opacity: disabled ? 0.5 : 1 }, style]}
    >
      <Text style={[styles.text, { color: fg }, textStyle]} numberOfLines={1}>
        {loading ? '...' : label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
});
