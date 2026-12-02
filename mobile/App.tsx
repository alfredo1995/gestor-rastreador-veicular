import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';

import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { LoginScreen } from './src/screens/LoginScreen';
import { DrawerNavigator } from './src/navigation/DrawerNavigator';
import { InstallerStack } from './src/navigation/InstallerStack';
import { colors } from './src/theme';

const Stack = createNativeStackNavigator();

const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.bg,
    primary: colors.blue,
    card: colors.surface,
    text: colors.text,
    border: colors.separator,
  },
};

function Router() {
  const { token, loading, user } = useAuth();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.blue} />
      </View>
    );
  }
  // Perfil instalador entra direto no app simplificado (Minhas OS hoje)
  // Demais perfis veem o drawer ERP completo.
  const isInstaller = user?.perfil === 'instalador';
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {token ? (
        isInstaller
          ? <Stack.Screen name="App" component={InstallerStack} />
          : <Stack.Screen name="App" component={DrawerNavigator} />
      ) : (
        <Stack.Screen name="Login" component={LoginScreen} />
      )}
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <NavigationContainer theme={navTheme}>
          <AuthProvider>
            <StatusBar style="dark" />
            <Router />
          </AuthProvider>
        </NavigationContainer>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
