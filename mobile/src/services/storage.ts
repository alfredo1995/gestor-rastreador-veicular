import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY_TOKEN = 'rastor.token';
const KEY_USER = 'rastor.user';

export async function saveAuth(token: string, user: unknown): Promise<void> {
  await AsyncStorage.multiSet([
    [KEY_TOKEN, token],
    [KEY_USER, JSON.stringify(user)],
  ]);
}

export async function loadAuth(): Promise<{ token: string | null; user: unknown }> {
  const [[, token], [, userRaw]] = await AsyncStorage.multiGet([KEY_TOKEN, KEY_USER]);
  let user: unknown = null;
  try { if (userRaw) user = JSON.parse(userRaw); } catch { user = null; }
  return { token, user };
}

export async function clearAuth(): Promise<void> {
  await AsyncStorage.multiRemove([KEY_TOKEN, KEY_USER]);
}
