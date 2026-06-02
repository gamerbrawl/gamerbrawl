import React, { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';
import { Platform } from 'react-native';
import { tokenStorage, AUTH_TOKEN_KEY } from './storage';

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

export interface AppUser {
  user_id: string;
  email: string;
  name: string;
  picture?: string | null;
  provider: 'email' | 'google' | 'apple';
  avatar_id?: string | null;
  school?: string | null;
  class_year?: string | null;
  age?: number | null;
  city?: string | null;
  favorite_subjects?: string[];
  study_goals?: string | null;
  onboarded?: boolean;
}

interface AuthContextValue {
  user: AppUser | null;
  token: string | null;
  loading: boolean;
  signIn: (token: string, user: AppUser) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  updateUser: (u: AppUser) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadFromToken = useCallback(async (tk: string) => {
    try {
      const resp = await fetch(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${tk}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setUser(data.user);
        setToken(tk);
        return true;
      } else {
        await tokenStorage.remove(AUTH_TOKEN_KEY);
        setUser(null);
        setToken(null);
        return false;
      }
    } catch (e) {
      console.log('Auth check failed:', e);
      return false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // 1) Su web, processa session_id da URL se presente (callback Google)
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          const hash = window.location.hash || '';
          const search = window.location.search || '';
          const match = hash.match(/session_id=([^&]+)/) || search.match(/session_id=([^&]+)/);
          if (match) {
            const sid = decodeURIComponent(match[1]);
            try {
              const resp = await fetch(`${API_URL}/api/auth/google/session`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ session_id: sid }),
              });
              if (resp.ok) {
                const data = await resp.json();
                await tokenStorage.set(AUTH_TOKEN_KEY, data.token);
                if (!cancelled) {
                  setUser(data.user);
                  setToken(data.token);
                }
                // pulisci URL
                try { window.history.replaceState(null, '', window.location.pathname); } catch {}
                setLoading(false);
                return;
              }
            } catch (e) {
              console.log('Google session exchange failed:', e);
            }
          }
        }
        // 2) Token già salvato?
        const saved = await tokenStorage.get(AUTH_TOKEN_KEY);
        if (saved) {
          await loadFromToken(saved);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [loadFromToken]);

  const signIn = useCallback(async (tk: string, u: AppUser) => {
    await tokenStorage.set(AUTH_TOKEN_KEY, tk);
    setToken(tk);
    setUser(u);
  }, []);

  const signOut = useCallback(async () => {
    try {
      if (token) {
        await fetch(`${API_URL}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {}
    await tokenStorage.remove(AUTH_TOKEN_KEY);
    setToken(null);
    setUser(null);
  }, [token]);

  const refresh = useCallback(async () => {
    if (token) await loadFromToken(token);
  }, [token, loadFromToken]);

  const updateUser = useCallback((u: AppUser) => {
    setUser(u);
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, signIn, signOut, refresh, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
