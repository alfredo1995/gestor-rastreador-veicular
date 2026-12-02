// Stack navigator simplificado pro perfil instalador.
// Renderiza apenas Home (lista do dia) + Detail (OS individual).
// Sem drawer, sem ERP completo.

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { InstallerHomeScreen } from '../screens/InstallerHomeScreen';
import { InstallerOSDetailScreen } from '../screens/InstallerOSDetailScreen';

const Stack = createNativeStackNavigator();

export function InstallerStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="InstallerHome" component={InstallerHomeScreen} />
      <Stack.Screen name="InstallerOSDetail" component={InstallerOSDetailScreen} />
    </Stack.Navigator>
  );
}
