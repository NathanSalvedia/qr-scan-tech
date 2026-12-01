import { authState } from './auth-state';
import { API_BASE_URL as API_URL, apiFetch } from './api-config';

export interface EquipmentItem {
  id: string;
  name: string;
  type: string;
  status: 'OPERATIONAL' | 'FAULTY' | 'SPARE';
}

export interface ClientConnection {
  port: string;
  accountNumber: string;
  name: string;
  clientType?: 'Commercial' | 'Residential' | string;
  plan?: string;
  signalDbm?: string | null;
  status: 'CONNECTED' | 'DISCONNECTED';
}

export interface DistributionBox {
  id: string;
  code: string;
  category: 'MAIN_BOX' | 'SUB_BOX';
  parentCode?: string;
  siteName: string;
  address: string;
  mountingType?: 'Utility Pole' | 'Wall Mount' | 'Cabinet';
  latitude: number;
  longitude: number;
  status: 'ACTIVE' | 'NEEDS_TAG' | 'ISSUE';
  totalPorts: number;
  activePorts: number;
  portsUsed?: number;
  zone?: string;
  tier?: string;
  subscriberType?: 'Commercial' | 'Residential' | string;
  clientType?: 'Commercial' | 'Residential' | string;
  opticalLoss?: string;
  temperature?: string;
  circuitBreaker?: string;
  voltage?: string;
  equipment: EquipmentItem[];
  clients: ClientConnection[];
  qrToken: string;
  lastScanned?: string;
  lastScannedBy?: string;
  lastScannedAt?: string;
  notes?: string;
  latestIssue?: {
    notes: string;
    reportedBy?: string;
    reportedAt?: string;
    padlockVerified?: boolean;
    issueType?: string;
  } | null;
}

export interface BoxesApiResponse {
  success: boolean;
  boxes?: any[];
  box?: any;
  client?: any;
  message?: string;
  status?: number;
  isNetworkError?: boolean;
}

const isTransientStatus = (status: number) =>
  status === 502 || status === 503 || status === 504;

const parseJsonResponse = async (
  res: Response,
  fallbackMessage: string
): Promise<BoxesApiResponse> => {
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    return {
      ...(data && typeof data === 'object' ? data : {}),
      success: false,
      status: res.status,
      isNetworkError: isTransientStatus(res.status),
      message: data?.message || fallbackMessage,
    };
  }

  return data && typeof data === 'object'
    ? { ...data, status: res.status, isNetworkError: false }
    : { success: true, status: res.status, isNetworkError: false };
};

const getAuthHeaders = async () => {
  await authState.ensureHydrated();
  const token = authState.getToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

export const boxService = {
  // 1. Get All Boxes
  getAll: async (): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes`, { headers });
      return await parseJsonResponse(res, 'Failed to fetch boxes.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to fetch boxes.',
      };
    }
  },

  // 2. Get Single Box
  getById: async (id: string): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes/${id}`, { headers });
      return await parseJsonResponse(res, 'Failed to fetch box.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to fetch box.',
      };
    }
  },

  // 3. Create Box
  create: async (payload: any): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      return await parseJsonResponse(res, 'Failed to create box.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to create box.',
      };
    }
  },

  // 4. Update Box
  update: async (id: string, payload: any): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes/${id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload),
      });
      return await parseJsonResponse(res, 'Failed to update box.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to update box.',
      };
    }
  },

  // 5. Assign Client to Port
  assignClient: async (
    boxId: string,
    client: {
      port: string;
      accountNumber: string;
      name: string;
      plan?: string;
      clientType?: string;
      signalDbm?: string;
      preventOverwrite?: boolean;
    }
  ): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes/${boxId}/clients`, {
        method: 'POST',
        headers,
        body: JSON.stringify(client),
      });
      return await parseJsonResponse(res, 'Failed to assign client.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to assign client.',
      };
    }
  },

  // 5b. Update Optical Signal (dBm) Level
  updateClientSignal: async (
    boxId: string,
    port: string,
    signalDbm: string
  ): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes/${boxId}/clients/${port}/signal`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ signalDbm }),
      });
      return await parseJsonResponse(res, 'Failed to update optical signal level.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to update optical signal level.',
      };
    }
  },

  // 6. Toggle Client Status
  toggleClientStatus: async (boxId: string, port: string): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes/${boxId}/clients/${port}`, {
        method: 'PATCH',
        headers,
      });
      return await parseJsonResponse(res, 'Failed to toggle client status.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to toggle client status.',
      };
    }
  },

  // 7. Remove Client from Port
  removeClient: async (boxId: string, port: string): Promise<BoxesApiResponse> => {
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`${API_URL}/boxes/${boxId}/clients/${port}`, {
        method: 'DELETE',
        headers,
      });
      return await parseJsonResponse(res, 'Failed to remove client.');
    } catch (err: any) {
      return {
        success: false,
        isNetworkError: true,
        message: err.message || 'Failed to remove client.',
      };
    }
  },

  // 8. Delete Box
  delete: async (id: string): Promise<BoxesApiResponse> => {
    try {
      const token = authState.getToken();
      const res = await apiFetch(`${API_URL}/boxes/${id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, message: err.message || 'Failed to delete box.' };
    }
  },

  // 9. Record Single QR Sticker Dispatch (When printing sticker)
  recordDispatch: async (boxId: string, stickerSize?: string): Promise<BoxesApiResponse> => {
    try {
      const token = authState.getToken();
      const res = await apiFetch(`${API_URL}/boxes/${boxId}/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ stickerSize }),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, message: err.message || 'Failed to record QR dispatch.' };
    }
  },

  // 10. Record Batch QR Sticker Dispatch (When printing A4 sheet queue)
  recordBatchDispatch: async (boxIds: string[], batchNumber?: string): Promise<BoxesApiResponse> => {
    try {
      const token = authState.getToken();
      const res = await apiFetch(`${API_URL}/boxes/dispatch-batch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ boxIds, batchNumber }),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, message: err.message || 'Failed to record batch dispatch.' };
    }
  },
};
