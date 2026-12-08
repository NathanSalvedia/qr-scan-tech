import { useState, useEffect, useCallback } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

export interface AuthUser {
  id: string | number;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  role: 'user' | 'admin' | string;
  isActive?: boolean;
}

type Listener = () => void;

const STORAGE_KEYS = {
  USER: 'qr_auth_user',
  TOKEN: 'qr_auth_token',
};

const isNativePlatform = Platform.OS !== 'web';

async function readStoredToken(): Promise<string | null> {
  if (!isNativePlatform) {
    return AsyncStorage.getItem(STORAGE_KEYS.TOKEN);
  }
  try {
    const secureToken = await SecureStore.getItemAsync(STORAGE_KEYS.TOKEN);
    if (secureToken) return secureToken;

    // Seamless one-time migration from legacy plaintext AsyncStorage -> hardware-backed SecureStore
    const legacyToken = await AsyncStorage.getItem(STORAGE_KEYS.TOKEN);
    if (legacyToken) {
      await SecureStore.setItemAsync(STORAGE_KEYS.TOKEN, legacyToken);
      await AsyncStorage.removeItem(STORAGE_KEYS.TOKEN).catch(() => {});
      return legacyToken;
    }
    return null;
  } catch {
    return AsyncStorage.getItem(STORAGE_KEYS.TOKEN);
  }
}

async function writeStoredToken(token: string): Promise<void> {
  if (!isNativePlatform) {
    await AsyncStorage.setItem(STORAGE_KEYS.TOKEN, token);
    return;
  }
  try {
    await SecureStore.setItemAsync(STORAGE_KEYS.TOKEN, token);
    // Ensure no legacy plaintext copy remains in AsyncStorage
    await AsyncStorage.removeItem(STORAGE_KEYS.TOKEN).catch(() => {});
  } catch {
    await AsyncStorage.setItem(STORAGE_KEYS.TOKEN, token);
  }
}

async function deleteStoredToken(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEYS.TOKEN).catch(() => {});
  if (isNativePlatform) {
    await SecureStore.deleteItemAsync(STORAGE_KEYS.TOKEN).catch(() => {});
  }
}

class AuthStateManager {
  private email: string = '';
  private phone: string = '';
  private mode: 'verification' | 'reset' = 'verification';
  private resetToken: string | null = null;
  private user: AuthUser | null = null;
  private token: string | null = null;
  private isHydrated: boolean = false;
  private hydrationPromise: Promise<void>;
  private listeners: Set<Listener> = new Set();

  constructor() {
    // 1. Synchronous web initialization for instant render without flash
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        const storedToken = window.localStorage.getItem(STORAGE_KEYS.TOKEN);
        const storedUser = window.localStorage.getItem(STORAGE_KEYS.USER);
        if (storedToken) this.token = storedToken;
        if (storedUser) this.user = JSON.parse(storedUser);
        if (storedToken && storedUser) {
          this.isHydrated = true;
        }
      } catch {
        // ignore
      }
    }

    // 2. Cross-platform AsyncStorage hydration
    this.hydrationPromise = this.initStorage();
  }

  private async initStorage(): Promise<void> {
    try {
      const [userVal, tokenVal] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.USER),
        readStoredToken(),
      ]);

      if (tokenVal && tokenVal !== this.token) {
        this.token = tokenVal;
      }
      if (userVal) {
        try {
          const parsed = JSON.parse(userVal);
          if (JSON.stringify(parsed) !== JSON.stringify(this.user)) {
            this.user = parsed;
          }
        } catch {
          // ignore corrupted json
        }
      }
      this.isHydrated = true;
      this.notify();
    } catch {
      this.isHydrated = true;
      this.notify();
    }
  }

  ensureHydrated(): Promise<void> {
    return this.hydrationPromise;
  }

  getIsHydrated(): boolean {
    return this.isHydrated;
  }

  // OTP flow helpers
  setAuthTarget(email: string, mode: 'verification' | 'reset' = 'verification', phone = '') {
    this.email = email.trim().toLowerCase();
    this.phone = phone.trim();
    this.mode = mode;
    this.resetToken = null;
  }

  setResetToken(token: string | null) {
    this.resetToken = token;
  }

  getResetToken(): string | null {
    return this.resetToken;
  }

  clearResetToken() {
    this.resetToken = null;
  }

  getPhone(): string {
    return this.phone;
  }

  getEmail(): string {
    return this.email;
  }

  getMode(): 'verification' | 'reset' {
    return this.mode;
  }

  // Session & User management
  setUser(user: AuthUser | null, token?: string | null) {
    this.user = user;
    if (token !== undefined) {
      this.token = token;
    }

    // Persist session (JWT encrypted in SecureStore on native, localStorage on web)
    if (user && this.token) {
      AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user)).catch(() => {});
      writeStoredToken(this.token).catch(() => {});

      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
          window.localStorage.setItem(STORAGE_KEYS.TOKEN, this.token);
        } catch {}
      }
    } else if (!user) {
      this.clearPersisted();
    }

    this.notify();
  }

  getUser(): AuthUser | null {
    return this.user;
  }

  getToken(): string | null {
    return this.token;
  }

  getRole(): string | null {
    return this.user?.role?.toLowerCase() || null;
  }

  isAdmin(): boolean {
    return this.getRole() === 'admin';
  }

  isAuthenticated(): boolean {
    return this.user !== null;
  }

  logout() {
    this.user = null;
    this.token = null;
    this.email = '';
    this.resetToken = null;
    this.clearPersisted();
    this.notify();
  }

  private clearPersisted() {
    AsyncStorage.removeItem(STORAGE_KEYS.USER).catch(() => {});
    deleteStoredToken().catch(() => {});
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(STORAGE_KEYS.USER);
        window.localStorage.removeItem(STORAGE_KEYS.TOKEN);
      } catch {}
    }
  }

  // Subscriptions for React components
  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }
}

export const authState = new AuthStateManager();

/**
 * React Hook to access reactive Auth State anywhere in the app
 */
export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(authState.getUser());
  const [token, setToken] = useState<string | null>(authState.getToken());
  const [isHydrated, setIsHydrated] = useState<boolean>(authState.getIsHydrated());

  useEffect(() => {
    const unsubscribe = authState.subscribe(() => {
      setUser(authState.getUser());
      setToken(authState.getToken());
      setIsHydrated(authState.getIsHydrated());
    });
    return unsubscribe;
  }, []);

  const stableLogout = useCallback(() => authState.logout(), []);

  return {
    user,
    token,
    isHydrated,
    role: user?.role?.toLowerCase() || null,
    isAdmin: user?.role?.toLowerCase() === 'admin',
    isAuthenticated: user !== null,
    logout: stableLogout,
  };
}
