import React from 'react';
import { View, ViewStyle, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { colors } from '../theme';

export function Screen({
  children,
  scroll = false,
  background = colors.bg,
  contentStyle,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  background?: string;
  contentStyle?: ViewStyle;
}) {
  const Container = scroll ? ScrollView : View;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: background }} edges={['top']}>
      <StatusBar style="dark" />
      <Container style={{ flex: 1 }} contentContainerStyle={scroll ? contentStyle : undefined}>
        {scroll ? children : <View style={[{ flex: 1 }, contentStyle]}>{children}</View>}
      </Container>
    </SafeAreaView>
  );
}
