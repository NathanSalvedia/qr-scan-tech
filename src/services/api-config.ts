import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authState } from './auth-state';

const STORAGE_KEY_CUSTOM_API_URL = 'qr_custom_backend_api_url';

let memoryCustomApiUrl: string | null = null;
let isStorageLoaded = false;

export const normalizeApiUrl = (rawUrl: string): string => {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  return cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
};

export const loadCustomApiUrl = async (): Promise<string | null> => {
  // Never allow custom API URL overrides in production builds
  if (!__DEV__) {
    memoryCustomApiUrl = null;
    isStorageLoaded = true;
    return null;
  }
  if (isStorageLoaded) return memoryCustomApiUrl;
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY_CUSTOM_API_URL);
    if (saved && saved.trim()) {
      // Automatically purge legacy temporary tunnels (Cloudflare / Localtunnel)
      if (saved.includes('trycloudflare.com') || saved.includes('loca.lt')) {
        await AsyncStorage.removeItem(STORAGE_KEY_CUSTOM_API_URL);
        memoryCustomApiUrl = null;
      } else {
        const normalized = normalizeApiUrl(saved);
        memoryCustomApiUrl = normalized;
        if (normalized !== saved) {
          await AsyncStorage.setItem(STORAGE_KEY_CUSTOM_API_URL, normalized);
        }
      }
    }
  } catch {
    // ignore
  } finally {
    isStorageLoaded = true;
  }
  return memoryCustomApiUrl;
};

// Eager initialization on app launch (dev builds only)
if (__DEV__) {
  loadCustomApiUrl();
}

export const setCustomApiUrl = async (url: string | null): Promise<void> => {
  if (!__DEV__) return;
  try {
    if (url && url.trim()) {
      const cleanUrl = normalizeApiUrl(url);
      memoryCustomApiUrl = cleanUrl;
      await AsyncStorage.setItem(STORAGE_KEY_CUSTOM_API_URL, cleanUrl);
    } else {
      memoryCustomApiUrl = null;
      await AsyncStorage.removeItem(STORAGE_KEY_CUSTOM_API_URL);
    }
  } catch (err) {
    console.error('Error saving custom API URL:', err);
  }
};

export const getCustomApiUrl = (): string | null => {
  if (!__DEV__) return null;
  return memoryCustomApiUrl;
};

/**
 * Universal Backend API Base URL Resolver
 * Resolves the correct backend URL whether running on:
 * - Physical Phone via Expo Go (LAN or Tunnel)
 * - Android Emulator (10.0.2.2)
 * - iOS Simulator / Web (localhost)
 */
export const getApiBaseUrl = (): string => {
  // 0. Development Mode (__DEV__): prioritize local backend for Expo Go & LAN dev
  if (__DEV__) {
    // 0a. For Web browser:
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const hostname = window.location.hostname;
      if (hostname === 'localhost' || hostname === '127.0.0.1') {
        return 'http://localhost:5000/api';
      }
      const isLanIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
      if (isLanIp) {
        return `http://${hostname}:5000/api`;
      }
    }

    // 0b. For Physical Mobile Device via Expo Go bundler hostUri:
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      const isTunnel =
        hostUri.includes('exp.direct') ||
        hostUri.includes('ngrok') ||
        hostUri.includes('.tunnel.');

      if (!isTunnel) {
        const hostIp = hostUri.split(':')[0];
        return `http://${hostIp}:5000/api`;
      }
    }
  }

  // 1. Explicit EXPO_PUBLIC_API_URL takes highest priority (used by Vercel Web & Mobile)
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (
    envUrl &&
    !envUrl.includes('localhost') &&
    !envUrl.includes('127.0.0.1') &&
    !envUrl.includes('trycloudflare.com') &&
    !envUrl.includes('loca.lt')
  ) {
    return normalizeApiUrl(envUrl);
  }

  // 1b. For Web in browser (LAN development or Vercel production)
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    const isLanIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
    // If running on a remote production domain (such as Vercel) or HTTPS
    if (window.location.protocol === 'https:' || (!isLanIp && hostname !== 'localhost')) {
      return `${window.location.origin}/api`;
    }
    return `http://${hostname}:5000/api`;
  }

  // Default fallback URL for standalone mobile builds (Vercel Production API)
  const DEFAULT_REMOTE_URL = 'https://qr-scan-tech.vercel.app/api';

  // 2. Automatically resolve host machine IP from Expo bundler
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const isTunnel =
      hostUri.includes('exp.direct') ||
      hostUri.includes('ngrok') ||
      hostUri.includes('.tunnel.');

    // If NOT tunnel (i.e. normal LAN mode), hostUri has the exact PC IP
    if (!isTunnel) {
      const hostIp = hostUri.split(':')[0];
      return `http://${hostIp}:5000/api`;
    }

    // In TUNNEL mode: hostUri is an ngrok tunnel forwarding ONLY Metro (8081).
    return DEFAULT_REMOTE_URL;
  }

  // 3. Standalone mobile builds fallback (Android APK & iOS IPA)
  if (Platform.OS === 'android' || Platform.OS === 'ios') {
    return DEFAULT_REMOTE_URL;
  }

  // 4. Default for Web / Localhost
  return 'http://localhost:5000/api';
};

export const API_BASE_URL = getApiBaseUrl();

export const getActiveApiBaseUrl = (): string => {
  if (
    memoryCustomApiUrl &&
    !memoryCustomApiUrl.includes('trycloudflare.com') &&
    !memoryCustomApiUrl.includes('loca.lt')
  ) {
    return normalizeApiUrl(memoryCustomApiUrl);
  }
  return API_BASE_URL;
};

/**
 * Universal Fetch wrapper with automatic tunnel bypass headers and persistent auth token injection
 */
export type ApiFetchOptions = RequestInit & {
  /** Override the default 12-second request timeout (e.g., for large photo uploads). */
  timeoutMs?: number;
};

export const apiFetch = async (url: string, options: ApiFetchOptions = {}): Promise<Response> => {
  await authState.ensureHydrated();
  await loadCustomApiUrl();
  const token = authState.getToken();

  const { timeoutMs, ...fetchOptions } = options;

  const activeBase = getActiveApiBaseUrl();
  let targetUrl = url;
  if (targetUrl.includes('trycloudflare.com') || targetUrl.includes('loca.lt')) {
    targetUrl = targetUrl.replace(/https?:\/\/[^/]+(\.trycloudflare\.com|\.loca\.lt)\/api/, activeBase);
  } else if (activeBase && activeBase !== API_BASE_URL && url.startsWith(API_BASE_URL)) {
    targetUrl = url.replace(API_BASE_URL, activeBase);
  }

  const customHeaders: Record<string, string> = {
    'Bypass-Tunnel-Reminder': 'true',
    'X-Client-Platform': Platform.OS,
  };

  const optionHeaders = (fetchOptions.headers || {}) as Record<string, string>;
  const hasAuth = Object.keys(optionHeaders).some((k) => k.toLowerCase() === 'authorization');

  if (token && !hasAuth) {
    customHeaders['Authorization'] = `Bearer ${token}`;
  }

  const mergedHeaders = {
    ...customHeaders,
    ...optionHeaders,
  };

  const DEFAULT_TIMEOUT_MS = 12000;
  const effectiveTimeoutMs =
    typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  if (controller && !fetchOptions.signal) {
    timer = setTimeout(() => {
      controller.abort();
    }, effectiveTimeoutMs);
  }

  try {
    const response = await fetch(targetUrl, {
      ...fetchOptions,
      headers: mergedHeaders,
      ...(controller && !fetchOptions.signal ? { signal: controller.signal } : {}),
    });

    // Global 401 session-expiry handler: if an authenticated API call returns 401
    // (revoked tokenVersion, deactivated user, or expired JWT), clear stale session
    // while preserving any unsynced offline outbox records.
    if (response.status === 401 && token) {
      const normalizedPath = targetUrl.toLowerCase();
      const isCredentialCheckEndpoint =
        normalizedPath.includes('/auth/login') ||
        normalizedPath.includes('/auth/register') ||
        normalizedPath.includes('/auth/verify-otp') ||
        normalizedPath.includes('/auth/forgot-password') ||
        normalizedPath.includes('/auth/reset-password') ||
        normalizedPath.includes('/auth/change-password') ||
        normalizedPath.includes('/auth/profile') ||
        normalizedPath.includes('/auth/logout');

      if (!isCredentialCheckEndpoint) {
        authState.logout();
      }
    }

    return response;
  } catch (err: any) {
    if (err?.name === 'AbortError' && !fetchOptions.signal) {
      throw new Error('Request timed out. Please check your connection.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
};
