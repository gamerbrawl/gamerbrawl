import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Storage cross-platform per token: SecureStore su mobile, localStorage su web.
 */
export const tokenStorage = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      try { return window.localStorage.getItem(key); } catch { return null; }
    }
    try { return await SecureStore.getItemAsync(key); } catch { return null; }
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      try { window.localStorage.setItem(key, value); } catch { /* noop */ }
      return;
    }
    try { await SecureStore.setItemAsync(key, value); } catch { /* noop */ }
  },
  async remove(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      try { window.localStorage.removeItem(key); } catch { /* noop */ }
      return;
    }
    try { await SecureStore.deleteItemAsync(key); } catch { /* noop */ }
  },
};

export const AUTH_TOKEN_KEY = 'auth_token';
