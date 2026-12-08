import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { boxService, DistributionBox } from './boxes';
import { generateClientEventId, logsService } from './logs';
import { SubscriberRecord } from './subscribers';
import { authState, AuthUser } from './auth-state';
import { API_BASE_URL as API_URL, apiFetch } from './api-config';

export type BeepSoundStyle = 'tech-chirp' | 'laser-beep' | 'fiber-bell' | 'dual-chime';

export interface ScannerPreferences {
  vibrateOnScan: boolean;
  autoFlashlight: boolean;
  beepOnScan: boolean;
  beepSoundStyle: BeepSoundStyle;
}

export interface SystemSettings {
  id?: string;
  companyName: string;
  branchName: string;
  officeAddress: string;
  hotline: string;
  mobileDispatch: string;
  placardHeader: string;
  paperFormat: string;
  autoFillDuplicate: boolean;
  tokenPrefix: string;
  updatedAt?: string;
}

export interface AdminProfilePayload {
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  currentPassword?: string;
  newPassword?: string;
}

export interface SystemSettingsResponse {
  success: boolean;
  settings?: SystemSettings;
  savedLocallyOnly?: boolean;
  message?: string;
  error?: string;
}

export interface ProfileUpdateResponse {
  success: boolean;
  message?: string;
  user?: AuthUser;
  token?: string;
  error?: string;
}

export type OutboxItemType =
  | 'SCAN'
  | 'AUDIT'
  | 'PORT_PROVISION'
  | 'SIGNAL_UPDATE'
  | 'PORT_STATUS_TOGGLE'
  | 'PORT_RELEASE';

export type OutboxItemStatus = 'PENDING' | 'FAILED_CONFLICT';

export interface OutboxItem {
  id: string;
  type: OutboxItemType;
  title: string;
  timestamp: string;
  payload: any;
  userId?: string;
  status?: OutboxItemStatus;
  retryCount?: number;
  lastError?: string;
  lastStatus?: number;
}

export interface SyncOutboxResult {
  success: boolean;
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  authExpired?: boolean;
  errors: string[];
}

const STORAGE_KEYS = {
  SCANNER_PREFERENCES: '@qr_scanner_preferences',
  OFFLINE_BOXES: '@offline_boxes_cache',
  OFFLINE_RECENT_SCANS: '@offline_recent_scans_cache',
  OFFLINE_WORK_ORDERS: '@offline_work_orders_cache',
  OFFLINE_LAST_SYNC: '@offline_last_sync_timestamp',
  SYSTEM_SETTINGS: '@qr_system_settings_cache',
  OFFLINE_OUTBOX: '@offline_outbox_queue',
  OFFLINE_OUTBOX_PHOTO_PREFIX: '@offline_outbox_photo_',
};

// Serialize scanner preference read-modify-writes so rapid switch toggles never race
let scannerPrefsWriteChain: Promise<ScannerPreferences> = Promise.resolve({
  vibrateOnScan: true,
  autoFlashlight: false,
  beepOnScan: true,
  beepSoundStyle: 'tech-chirp',
});

// Single in-flight mutex for outbox draining to prevent duplicate server POSTs
let inFlightOutboxSync: Promise<SyncOutboxResult> | null = null;

// Outbox change listeners so UI badges update after background NetInfo syncs
const outboxListeners = new Set<() => void>();
const notifyOutboxListeners = () => {
  outboxListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
};

const getOutboxPhotoDir = (): Directory | null => {
  if (Platform.OS === 'web') return null;
  try {
    const dir = new Directory(Paths.document, 'outbox-photos');
    if (!dir.exists) {
      dir.create({ idempotent: true, intermediates: true });
    }
    return dir;
  } catch {
    return null;
  }
};

const persistOfflinePhoto = async (
  id: string,
  dataUri: string
): Promise<{ evidencePhotoFileUri?: string; evidencePhotoStorageKey?: string }> => {
  // Prefer disk storage on native so large queued photos never hit Android's ~6MB AsyncStorage cap
  const dir = getOutboxPhotoDir();
  if (dir) {
    try {
      const file = new File(dir, `${id}.txt`);
      file.write(dataUri);
      return { evidencePhotoFileUri: file.uri };
    } catch (e) {
      console.warn('Disk photo offload failed, falling back to AsyncStorage:', e);
    }
  }
  const photoKey = `${STORAGE_KEYS.OFFLINE_OUTBOX_PHOTO_PREFIX}${id}`;
  await AsyncStorage.setItem(photoKey, dataUri);
  return { evidencePhotoStorageKey: photoKey };
};

const loadOfflinePhoto = async (payload: any): Promise<string | null> => {
  if (!payload) return null;
  if (Platform.OS !== 'web' && typeof payload.evidencePhotoFileUri === 'string') {
    try {
      const file = new File(payload.evidencePhotoFileUri);
      if (file.exists) {
        return await file.text();
      }
    } catch (e) {
      console.warn('Failed to read offloaded outbox photo from disk:', e);
    }
  }
  if (typeof payload.evidencePhotoStorageKey === 'string') {
    return await AsyncStorage.getItem(payload.evidencePhotoStorageKey).catch(() => null);
  }
  return null;
};

const deleteOfflinePhoto = async (item?: OutboxItem): Promise<void> => {
  if (!item) return;
  if (Platform.OS !== 'web' && typeof item.payload?.evidencePhotoFileUri === 'string') {
    try {
      const file = new File(item.payload.evidencePhotoFileUri);
      if (file.exists) {
        file.delete();
      }
    } catch {
      // ignore missing file
    }
  }
  const photoKey =
    item.payload?.evidencePhotoStorageKey ||
    `${STORAGE_KEYS.OFFLINE_OUTBOX_PHOTO_PREFIX}${item.id}`;
  await AsyncStorage.removeItem(photoKey).catch(() => {});
};

const getItemBoxKey = (item: OutboxItem): string => {
  const key = item.payload?.boxId || item.payload?.boxCode;
  return key ? String(key) : item.id;
};

const getCurrentUserId = (): string | undefined => {
  const id = authState.getUser()?.id;
  return id !== undefined && id !== null ? String(id) : undefined;
};

const belongsToUser = (item: OutboxItem, userId?: string | null): boolean => {
  if (!userId || !item.userId) return true;
  return String(item.userId) === String(userId);
};

const readRawOutboxItems = async (): Promise<OutboxItem[]> => {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEYS.OFFLINE_OUTBOX);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('Failed to load outbox items:', e);
  }
  return [];
};

const writeRawOutboxItems = async (items: OutboxItem[]): Promise<void> => {
  await AsyncStorage.setItem(STORAGE_KEYS.OFFLINE_OUTBOX, JSON.stringify(items));
  notifyOutboxListeners();
};

const DEFAULT_PREFERENCES: ScannerPreferences = {
  vibrateOnScan: true,
  autoFlashlight: false,
  beepOnScan: true,
  beepSoundStyle: 'tech-chirp',
};

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  companyName: 'MultiFactors Network Infrastructure',
  branchName: 'Iligan City Operations',
  officeAddress: 'Aguinaldo St, Poblacion, Iligan City, 9200',
  hotline: '(063) 221-4400',
  mobileDispatch: '+63 917 800 9000',
  placardHeader: 'MULTIFACTORS · ILIGAN',
  paperFormat: 'A4 Bondpaper (2 Placards / Sheet)',
  autoFillDuplicate: true,
  tokenPrefix: 'ScanOps-Box-',
};

export const settingsService = {
  // 1. Scanner Preferences
  getScannerPreferences: async (): Promise<ScannerPreferences> => {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEYS.SCANNER_PREFERENCES);
      if (stored) {
        return { ...DEFAULT_PREFERENCES, ...JSON.parse(stored) };
      }
    } catch (e) {
      console.warn('Failed to load scanner preferences:', e);
    }
    return DEFAULT_PREFERENCES;
  },

  setScannerPreferences: async (prefs: Partial<ScannerPreferences>): Promise<ScannerPreferences> => {
    const run = async (): Promise<ScannerPreferences> => {
      try {
        const current = await settingsService.getScannerPreferences();
        const updated = { ...current, ...prefs };
        await AsyncStorage.setItem(STORAGE_KEYS.SCANNER_PREFERENCES, JSON.stringify(updated));
        return updated;
      } catch (e) {
        console.warn('Failed to save scanner preferences:', e);
        return DEFAULT_PREFERENCES;
      }
    };
    const nextPromise = scannerPrefsWriteChain.then(run, run);
    scannerPrefsWriteChain = nextPromise;
    return nextPromise;
  },

  // 2. Offline Box & Recent Scans Cache & Sync
  getOfflineRecentScans: async (): Promise<any[]> => {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEYS.OFFLINE_RECENT_SCANS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Failed to load offline recent scans:', e);
    }
    return [];
  },

  saveOfflineRecentScans: async (scans: any[]): Promise<void> => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.OFFLINE_RECENT_SCANS, JSON.stringify(scans));
    } catch (e) {
      console.warn('Failed to save offline recent scans cache:', e);
    }
  },

  getOfflineWorkOrders: async (): Promise<SubscriberRecord[]> => {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEYS.OFFLINE_WORK_ORDERS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Failed to load offline work orders cache:', e);
    }
    return [];
  },

  saveOfflineWorkOrders: async (orders: SubscriberRecord[]): Promise<void> => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.OFFLINE_WORK_ORDERS, JSON.stringify(orders));
    } catch (e) {
      console.warn('Failed to save offline work orders cache:', e);
    }
  },

  removeOfflineWorkOrder: async (accountNumber: string): Promise<void> => {
    try {
      const target = accountNumber.trim().toLowerCase();
      if (!target) return;
      const current = await settingsService.getOfflineWorkOrders();
      if (current.length === 0) return;
      const filtered = current.filter(
        (o) => String(o.accountNumber || '').trim().toLowerCase() !== target
      );
      if (filtered.length !== current.length) {
        await AsyncStorage.setItem(STORAGE_KEYS.OFFLINE_WORK_ORDERS, JSON.stringify(filtered));
      }
    } catch (e) {
      console.warn('Failed to remove offline work order:', e);
    }
  },

  clearOfflineUserData: async (options?: { preserveOutbox?: boolean }): Promise<void> => {
    try {
      if (!options?.preserveOutbox) {
        await settingsService.clearOutbox();
      }
      await AsyncStorage.multiRemove([
        STORAGE_KEYS.OFFLINE_BOXES,
        STORAGE_KEYS.OFFLINE_RECENT_SCANS,
        STORAGE_KEYS.OFFLINE_WORK_ORDERS,
        STORAGE_KEYS.OFFLINE_LAST_SYNC,
      ]).catch(() => {});
    } catch (e) {
      console.warn('Failed to clear offline user data:', e);
    }
  },
  getOfflineBoxes: async (): Promise<DistributionBox[]> => {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEYS.OFFLINE_BOXES);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Failed to load offline boxes:', e);
    }
    return [];
  },

  saveOfflineBoxes: async (boxes: DistributionBox[]): Promise<void> => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.OFFLINE_BOXES, JSON.stringify(boxes));
      await AsyncStorage.setItem(STORAGE_KEYS.OFFLINE_LAST_SYNC, new Date().toISOString());
    } catch (e) {
      console.warn('Failed to save offline boxes cache:', e);
    }
  },

  updateOfflineBoxCache: async (
    boxId: string,
    updater: (box: DistributionBox) => DistributionBox
  ): Promise<void> => {
    try {
      const current = await settingsService.getOfflineBoxes();
      if (current.length === 0) return;
      let matched = false;
      const next = current.map((b) => {
        if (b.id === boxId) {
          matched = true;
          return updater(b);
        }
        return b;
      });
      if (matched) {
        await AsyncStorage.setItem(STORAGE_KEYS.OFFLINE_BOXES, JSON.stringify(next));
      }
    } catch (e) {
      console.warn('Failed to update offline box cache:', e);
    }
  },

  getLastSyncTimestamp: async (): Promise<string | null> => {
    try {
      return await AsyncStorage.getItem(STORAGE_KEYS.OFFLINE_LAST_SYNC);
    } catch (e) {
      console.warn('Failed to get last sync timestamp:', e);
      return null;
    }
  },

  formatLastSyncTime: (isoString: string | null): string => {
    if (!isoString) return 'Never synced';
    try {
      const date = new Date(isoString);
      if (isNaN(date.getTime())) return 'Never synced';

      const now = new Date();
      const todayManila = now.toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });
      const yesterdayDate = new Date(now);
      yesterdayDate.setDate(now.getDate() - 1);
      const yesterdayManila = yesterdayDate.toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });
      const syncManila = date.toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });

      const timeStr = date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Manila',
      });

      if (syncManila === todayManila) {
        return `Today, ${timeStr}`;
      } else if (syncManila === yesterdayManila) {
        return `Yesterday, ${timeStr}`;
      } else {
        const monthDay = date.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          timeZone: 'Asia/Manila',
        });
        return `${monthDay}, ${timeStr}`;
      }
    } catch {
      return 'Never synced';
    }
  },

  // 3. Outbox Queue for Low-Connectivity / Offline Sync
  subscribeOutboxChanges: (listener: () => void): (() => void) => {
    outboxListeners.add(listener);
    return () => {
      outboxListeners.delete(listener);
    };
  },

  getOutboxItems: async (): Promise<OutboxItem[]> => {
    const all = await readRawOutboxItems();
    const currentUserId = getCurrentUserId();
    return all.filter((item) => belongsToUser(item, currentUserId));
  },

  getOutboxCount: async (): Promise<number> => {
    try {
      const items = await settingsService.getOutboxItems();
      return items.length;
    } catch {
      return 0;
    }
  },

  addOutboxItem: async (item: Omit<OutboxItem, 'id' | 'timestamp'>): Promise<OutboxItem> => {
    const id = `outbox_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const timestamp = new Date().toISOString();
    const userId = getCurrentUserId();

    try {
      const current = await readRawOutboxItems();
      let storedPayload = item.payload ? { ...item.payload } : item.payload;

      // Guarantee idempotency key for queued SCAN / AUDIT records
      if ((item.type === 'SCAN' || item.type === 'AUDIT') && storedPayload && !storedPayload.clientEventId) {
        storedPayload.clientEventId = generateClientEventId();
      }

      // Offload large base64 evidence photos to disk (native) or dedicated AsyncStorage key (web)
      if (storedPayload && typeof storedPayload.evidencePhoto === 'string' && storedPayload.evidencePhoto.length > 0) {
        const photoRef = await persistOfflinePhoto(id, storedPayload.evidencePhoto);
        const { evidencePhoto: _omit, ...restPayload } = storedPayload;
        storedPayload = {
          ...restPayload,
          ...photoRef,
        };
      }

      const newItem: OutboxItem = {
        ...item,
        id,
        timestamp,
        userId,
        status: 'PENDING',
        retryCount: 0,
        payload: storedPayload,
      };
      const updated = [newItem, ...current];
      await writeRawOutboxItems(updated);
      return newItem;
    } catch (e) {
      console.warn('Failed to add outbox item:', e);
      return {
        ...item,
        id,
        timestamp,
        userId,
      };
    }
  },

  updateOutboxItemMeta: async (
    id: string,
    patch: Partial<Pick<OutboxItem, 'status' | 'retryCount' | 'lastError' | 'lastStatus'>>
  ): Promise<void> => {
    try {
      const current = await readRawOutboxItems();
      let changed = false;
      const updated = current.map((item) => {
        if (item.id !== id) return item;
        changed = true;
        return { ...item, ...patch };
      });
      if (changed) {
        await writeRawOutboxItems(updated);
      }
    } catch (e) {
      console.warn('Failed to update outbox item metadata:', e);
    }
  },

  removeOutboxItem: async (id: string): Promise<void> => {
    try {
      const current = await readRawOutboxItems();
      const target = current.find((i) => i.id === id);
      const filtered = current.filter((i) => i.id !== id);
      await writeRawOutboxItems(filtered);
      await deleteOfflinePhoto(target);
    } catch (e) {
      console.warn('Failed to remove outbox item:', e);
    }
  },

  clearOutbox: async (): Promise<void> => {
    try {
      const current = await readRawOutboxItems();
      const currentUserId = getCurrentUserId();
      const toRemove = current.filter((i) => belongsToUser(i, currentUserId));
      const toKeep = current.filter((i) => !belongsToUser(i, currentUserId));

      await Promise.all(toRemove.map((item) => deleteOfflinePhoto(item)));
      if (toKeep.length > 0) {
        await writeRawOutboxItems(toKeep);
      } else {
        await AsyncStorage.removeItem(STORAGE_KEYS.OFFLINE_OUTBOX);
        notifyOutboxListeners();
      }
    } catch (e) {
      console.warn('Failed to clear outbox queue:', e);
    }
  },

  /**
   * Executes a single outbox item against the backend.
   */
  executeOutboxItem: async (
    item: OutboxItem
  ): Promise<{ success: boolean; message?: string; status?: number; isNetworkError?: boolean }> => {
    if (item.type === 'AUDIT' || item.type === 'SCAN') {
      const payloadToSend = { ...item.payload };
      if (payloadToSend.evidencePhotoFileUri || payloadToSend.evidencePhotoStorageKey) {
        const storedPhoto = await loadOfflinePhoto(payloadToSend);
        delete payloadToSend.evidencePhotoFileUri;
        delete payloadToSend.evidencePhotoStorageKey;
        if (storedPhoto) {
          payloadToSend.evidencePhoto = storedPhoto;
        }
      }
      return await logsService.recordScan(payloadToSend);
    }
    if (item.type === 'PORT_PROVISION') {
      return await boxService.assignClient(item.payload.boxId, item.payload.clientData);
    }
    if (item.type === 'SIGNAL_UPDATE') {
      return await boxService.updateClientSignal(
        item.payload.boxId,
        item.payload.portNumber,
        item.payload.signalDbm
      );
    }
    if (item.type === 'PORT_STATUS_TOGGLE') {
      return await boxService.toggleClientStatus(
        item.payload.boxId,
        String(item.payload.portNumber)
      );
    }
    if (item.type === 'PORT_RELEASE') {
      return await boxService.removeClient(
        item.payload.boxId,
        String(item.payload.portNumber)
      );
    }
    return { success: false, message: 'Unsupported outbox item type' };
  },

  /**
   * Retries a single queued outbox item on demand.
   */
  retryOutboxItem: async (
    id: string
  ): Promise<{ success: boolean; authExpired?: boolean; message?: string }> => {
    const items = await settingsService.getOutboxItems();
    const target = items.find((i) => i.id === id);
    if (!target) {
      return { success: false, message: 'Item already synced or removed.' };
    }

    try {
      const res = await settingsService.executeOutboxItem(target);
      if (res.success) {
        await settingsService.removeOutboxItem(target.id);
        return { success: true };
      }

      if (res.status === 401) {
        await settingsService.updateOutboxItemMeta(target.id, {
          retryCount: (target.retryCount || 0) + 1,
          lastStatus: 401,
          lastError: 'Session expired — sign in again to upload',
        });
        return {
          success: false,
          authExpired: true,
          message: 'Session expired. Sign out (keeping queue) and sign back in to upload.',
        };
      }

      const errMsg = res.message || 'Sync rejected';
      await settingsService.updateOutboxItemMeta(target.id, {
        retryCount: (target.retryCount || 0) + 1,
        lastStatus: res.status,
        lastError: errMsg,
      });
      return { success: false, message: errMsg };
    } catch (err: any) {
      const errMsg = err?.message || 'Network error';
      await settingsService.updateOutboxItemMeta(target.id, {
        retryCount: (target.retryCount || 0) + 1,
        lastError: errMsg,
      });
      return { success: false, message: errMsg };
    }
  },

  /**
   * Drains the offline outbox queue in FIFO order (oldest first).
   * - Uses an in-flight mutex so overlapping callers never double-submit records.
   * - Prevents head-of-line blocking across independent boxes when one item fails with 413/5xx.
   * - Stops immediately on network outage or 401 expired session while keeping records safe.
   */
  syncOutboxQueue: async (): Promise<SyncOutboxResult> => {
    if (inFlightOutboxSync) {
      return inFlightOutboxSync;
    }

    const runSync = async (): Promise<SyncOutboxResult> => {
      const items = await settingsService.getOutboxItems();
      if (items.length === 0) {
        return {
          success: true,
          syncedCount: 0,
          failedCount: 0,
          remainingCount: 0,
          authExpired: false,
          errors: [],
        };
      }

      // Process in FIFO order (oldest first)
      const queue = [...items].reverse();
      const blockedBoxKeys = new Set<string>();
      let syncedCount = 0;
      let failedCount = 0;
      let authExpired = false;
      const errors: string[] = [];

      for (const item of queue) {
        // Skip items already marked FAILED_CONFLICT so they remain visible for manual
        // technician review/resolution without wedging independent queued records.
        if (item.status === 'FAILED_CONFLICT') {
          continue;
        }

        const boxKey = getItemBoxKey(item);
        // Preserve strict per-box FIFO ordering if an earlier item for the same box failed
        if (blockedBoxKeys.has(boxKey)) {
          continue;
        }

        try {
          const res = await settingsService.executeOutboxItem(item);

          if (res.success) {
            await settingsService.removeOutboxItem(item.id);
            syncedCount++;
            continue;
          }

          if (res.status === 401) {
            authExpired = true;
            failedCount++;
            const msg = 'Session expired — sign in again to upload pending records';
            errors.push(`${item.title}: ${msg}`);
            await settingsService.updateOutboxItemMeta(item.id, {
              retryCount: (item.retryCount || 0) + 1,
              lastStatus: 401,
              lastError: msg,
            });
            break;
          }

          // Permanent 4xx rejection (e.g. 409 port occupied, 400 invalid, 404 deleted) ->
          // mark FAILED_CONFLICT instead of silently deleting so the technician can review/resolve it.
          // Never mark 401/408/413/429 (auth expired, timeout, payload limit, rate limit) as conflict.
          const isPermanentClientError =
            !res.isNetworkError &&
            typeof res.status === 'number' &&
            res.status >= 400 &&
            res.status < 500 &&
            res.status !== 401 &&
            res.status !== 408 &&
            res.status !== 413 &&
            res.status !== 429;

          failedCount++;
          const errMessage = res.message || 'Sync rejected';
          errors.push(`${item.title}: ${errMessage}`);

          if (isPermanentClientError) {
            await settingsService.updateOutboxItemMeta(item.id, {
              status: 'FAILED_CONFLICT',
              retryCount: (item.retryCount || 0) + 1,
              lastStatus: res.status,
              lastError: errMessage,
            });
            continue;
          }

          await settingsService.updateOutboxItemMeta(item.id, {
            retryCount: (item.retryCount || 0) + 1,
            lastStatus: res.status,
            lastError: errMessage,
          });

          // If this is a per-item payload/server rejection (413 or 5xx without network drop),
          // block only this box's subsequent items and continue syncing independent boxes!
          if (res.status === 413 || (!res.isNetworkError && typeof res.status === 'number' && res.status >= 500)) {
            blockedBoxKeys.add(boxKey);
            continue;
          }

          // Network offline, timeout (408), or rate limit (429): stop draining for now
          break;
        } catch (err: any) {
          failedCount++;
          const errMessage = err?.message || 'Network error';
          errors.push(`${item.title}: ${errMessage}`);
          await settingsService.updateOutboxItemMeta(item.id, {
            retryCount: (item.retryCount || 0) + 1,
            lastError: errMessage,
          });
          break;
        }
      }

      const remaining = await settingsService.getOutboxCount();
      return {
        success: failedCount === 0,
        syncedCount,
        failedCount,
        remainingCount: remaining,
        authExpired,
        errors,
      };
    };

    inFlightOutboxSync = runSync().finally(() => {
      inFlightOutboxSync = null;
    });
    return inFlightOutboxSync;
  },

  // 4. System Settings (Backend + AsyncStorage Cache)
  getSystemSettings: async (): Promise<SystemSettings> => {
    try {
      const token = authState.getToken();
      const res = await apiFetch(`${API_URL}/settings`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      if (res.ok) {
        const data: SystemSettingsResponse = await res.json();
        if (data.success && data.settings) {
          await AsyncStorage.setItem(STORAGE_KEYS.SYSTEM_SETTINGS, JSON.stringify(data.settings));
          return data.settings;
        }
      }
    } catch (e) {
      console.warn('Failed to fetch system settings from server, falling back to cache:', e);
    }

    // Fallback to AsyncStorage cache
    try {
      const cached = await AsyncStorage.getItem(STORAGE_KEYS.SYSTEM_SETTINGS);
      if (cached) {
        return { ...DEFAULT_SYSTEM_SETTINGS, ...JSON.parse(cached) };
      }
    } catch (e) {
      console.warn('Failed to load system settings from cache:', e);
    }

    return DEFAULT_SYSTEM_SETTINGS;
  },

  updateSystemSettings: async (settings: Partial<SystemSettings>): Promise<SystemSettingsResponse> => {
    try {
      const token = authState.getToken();
      const res = await apiFetch(`${API_URL}/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(settings),
      });

      const data: SystemSettingsResponse = await res.json().catch(() => ({
        success: false,
        message: `Server returned HTTP ${res.status}`,
      }));

      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.message || `Failed to save settings (HTTP ${res.status}).`,
        };
      }

      if (data.settings) {
        await AsyncStorage.setItem(STORAGE_KEYS.SYSTEM_SETTINGS, JSON.stringify(data.settings));
      }
      return data;
    } catch (err: any) {
      console.warn('Failed to update system settings on server:', err);
      // Cache locally for offline resilience, but explicitly report failure so admins
      // are never misled into thinking global settings synced to the database.
      try {
        const current = await settingsService.getSystemSettings();
        const updated = { ...current, ...settings, updatedAt: new Date().toISOString() };
        await AsyncStorage.setItem(STORAGE_KEYS.SYSTEM_SETTINGS, JSON.stringify(updated));
        return {
          success: false,
          savedLocallyOnly: true,
          settings: updated,
          message:
            'Could not reach server — changes were cached locally on this device only and NOT saved globally.',
        };
      } catch (localErr: any) {
        return { success: false, message: localErr.message || 'Failed to save settings.' };
      }
    }
  },

  resetSystemSettings: async (): Promise<SystemSettingsResponse> => {
    try {
      const token = authState.getToken();
      const res = await apiFetch(`${API_URL}/settings/reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      const data: SystemSettingsResponse = await res.json().catch(() => ({
        success: false,
        message: `Server returned HTTP ${res.status}`,
      }));

      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.message || `Failed to reset settings on server (HTTP ${res.status}).`,
        };
      }

      if (data.settings) {
        await AsyncStorage.setItem(STORAGE_KEYS.SYSTEM_SETTINGS, JSON.stringify(data.settings));
      }
      return data;
    } catch (e: any) {
      console.warn('Failed to reset system settings on server:', e);
      return {
        success: false,
        message: e?.message || 'Could not reach server to reset system settings.',
      };
    }
  },

  // 5. Update Admin Profile & Credentials
  updateAdminProfile: async (payload: AdminProfilePayload): Promise<ProfileUpdateResponse> => {
    try {
      const token = authState.getToken();
      const res = await apiFetch(`${API_URL}/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      const data: ProfileUpdateResponse = await res.json();
      if (data.success && data.user) {
        authState.setUser(data.user, data.token || token);
      }
      return data;
    } catch (err: any) {
      console.warn('Failed to update admin profile:', err);
      return { success: false, message: err.message || 'Failed to update admin profile' };
    }
  },
};
