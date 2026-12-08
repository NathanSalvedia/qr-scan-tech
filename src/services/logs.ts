import { authState } from './auth-state';
import { API_BASE_URL as API_URL, apiFetch } from './api-config';

export type EventCategory =
  | 'SCAN'
  | 'ALARM'
  | 'BOX_UPDATE'
  | 'PRINT'
  | 'PORT_CHANGE'
  | 'USER_REGISTER';

export interface AuditLogItem {
  id: string;
  timestamp: string;
  timestampMs?: number;
  createdAtIso?: string;
  relativeTime: string;
  category: EventCategory;
  actorType: 'TECHNICIAN' | 'USER' | 'ADMIN' | 'SYSTEM';
  actorName: string;
  actorId?: string;
  targetBoxCode: string;
  targetBoxName: string;
  title: string;
  description: string;
  deviceOrIp: string;
  gpsCoordinates?: string;
  distanceMeters?: number | null;
  locationVerified?: boolean;
  scanLatitude?: number | string;
  scanLongitude?: number | string;
  scanRecordId?: string;
  hasEvidencePhoto?: boolean;
  evidencePhoto?: string | null;
  metadata?: Record<string, string>;
}

export interface LogsApiResponse {
  success: boolean;
  logs?: AuditLogItem[];
  totalCount?: number;
  latestTimestamp?: number | null;
  message?: string;
  status?: number;
  isNetworkError?: boolean;
}

export interface LogPhotoApiResponse {
  success: boolean;
  evidencePhoto?: string | null;
  message?: string;
  status?: number;
  isNetworkError?: boolean;
}

export interface RecordScanPayload {
  boxId?: string;
  boxCode?: string;
  scanType?: string;
  padlockVerified?: boolean;
  auditNotes?: string;
  evidencePhoto?: string | null;
  boxStatusAtScan?: string;
  scanLatitude?: number | string;
  scanLongitude?: number | string;
  distanceMeters?: number | null;
  locationVerified?: boolean;
  gpsAccuracyMeters?: number | null;
  clientEventId?: string;
}

/**
 * Generates an RFC-4122 UUID v4 used as an idempotency key for scan/audit submissions
 * so offline outbox retries never create duplicate records on flaky networks.
 */
export function generateClientEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface RecentScanItem {
  id: string;
  boxId: string;
  boxCode: string;
  siteName: string;
  tier?: string;
  category: 'MAIN_BOX' | 'SUB_BOX' | string;
  status?: 'ACTIVE' | 'NEEDS_TAG' | 'ISSUE' | string;
  boxStatus: 'ACTIVE' | 'NEEDS_TAG' | 'ISSUE' | string;
  isAlarm: boolean;
  portsUsed?: number;
  totalPorts?: number;
  timeLabel?: string;
  dateGroup?: 'TODAY' | 'YESTERDAY' | 'EARLIER';
  auditNote?: string;
  padlockVerified?: boolean;
  distanceMeters?: number | null;
  locationVerified?: boolean;
  createdAt?: string;
  timestamp: string;
  relativeTime: string;
}

export interface RecentScansResponse {
  success: boolean;
  scans?: RecentScanItem[];
  message?: string;
  status?: number;
  isNetworkError?: boolean;
}

export interface RecordScanResponse {
  success: boolean;
  deduplicated?: boolean;
  message?: string;
  auditLog?: any;
  status?: number;
  isNetworkError?: boolean;
}

const isTransientStatus = (status: number) =>
  status === 502 || status === 503 || status === 504;

export const logsService = {
  getMyRecentScans: async (limit = 5): Promise<RecentScansResponse> => {
    try {
      const token = authState.getToken();
      const response = await apiFetch(`${API_URL}/logs/my-recent-scans?limit=${limit}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        return {
          success: false,
          status: response.status,
          isNetworkError: isTransientStatus(response.status),
          message: data?.message || 'Failed to fetch recent scans',
        };
      }

      return { ...data, status: response.status, isNetworkError: false };
    } catch (error: any) {
      console.warn('logsService.getMyRecentScans error:', error?.message || error);
      return {
        success: false,
        isNetworkError: true,
        message: error.message || 'Network error fetching recent scans',
      };
    }
  },

  getAll: async (options?: {
    limit?: number;
    since?: number;
  }): Promise<LogsApiResponse> => {
    try {
      const token = authState.getToken();
      const params = new URLSearchParams();
      if (options?.limit && options.limit > 0) {
        params.set('limit', String(Math.floor(options.limit)));
      }
      if (options?.since && options.since > 0) {
        params.set('since', String(Math.floor(options.since)));
      }
      const query = params.toString();
      const url = query ? `${API_URL}/logs?${query}` : `${API_URL}/logs`;

      const response = await apiFetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        return {
          success: false,
          status: response.status,
          isNetworkError: isTransientStatus(response.status),
          message: data?.message || 'Failed to fetch activity logs',
        };
      }

      return { ...data, status: response.status, isNetworkError: false };
    } catch (error: any) {
      console.warn('logsService.getAll error:', error?.message || error);
      return {
        success: false,
        isNetworkError: true,
        message: error.message || 'Network error fetching activity logs',
      };
    }
  },

  getScanPhoto: async (scanRecordId: string): Promise<LogPhotoApiResponse> => {
    try {
      const token = authState.getToken();
      const response = await apiFetch(
        `${API_URL}/logs/scan/${encodeURIComponent(scanRecordId)}/photo`,
        {
          method: 'GET',
          timeoutMs: 30000,
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }
      );

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        return {
          success: false,
          status: response.status,
          isNetworkError: isTransientStatus(response.status),
          message: data?.message || 'Failed to load photo evidence',
        };
      }

      return { ...data, status: response.status, isNetworkError: false };
    } catch (error: any) {
      console.warn('logsService.getScanPhoto error:', error?.message || error);
      return {
        success: false,
        isNetworkError: true,
        message: error.message || 'Network error loading photo evidence',
      };
    }
  },

  recordScan: async (payload: RecordScanPayload): Promise<RecordScanResponse> => {
    try {
      const token = authState.getToken();
      const payloadWithId: RecordScanPayload = payload.clientEventId
        ? payload
        : { ...payload, clientEventId: generateClientEventId() };
      const hasPhotoPayload = Boolean(payloadWithId.evidencePhoto);
      const response = await apiFetch(`${API_URL}/logs/scan`, {
        method: 'POST',
        timeoutMs: hasPhotoPayload ? 45000 : 12000,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payloadWithId),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        return {
          success: false,
          status: response.status,
          isNetworkError: isTransientStatus(response.status),
          message: data?.message || 'Failed to record scan audit log',
        };
      }

      return { ...data, status: response.status, isNetworkError: false };
    } catch (error: any) {
      console.warn('logsService.recordScan error:', error?.message || error);
      return {
        success: false,
        isNetworkError: true,
        message: error.message || 'Network error recording scan audit',
      };
    }
  },
};
