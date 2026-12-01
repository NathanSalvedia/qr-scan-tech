export interface HardwareEquipmentItem {
  id: string;
  name: string;
  type: string;
  category?: string;
  serial?: string;
  status: string;
}

export interface ClientConnectionItem {
  id?: string;
  port: string;
  portNumber?: number;
  accountNumber: string;
  name: string;
  clientType?: string;
  plan?: string;
  status: string;
}

export interface BoxDetailData {
  id: string;
  code: string;
  category: "MAIN_BOX" | "SUB_BOX" | string;
  parentCode?: string | null;
  parentBoxId?: string | null;
  siteName: string;
  address: string;
  zone?: string;
  latitude: number;
  longitude: number;
  mountingType?: string;
  poleNumber?: string | null;
  totalPorts: number;
  portsUsed?: number;
  activePorts?: number;
  status: "ACTIVE" | "NEEDS_TAG" | "ISSUE" | string;
  qrToken?: string;
  opticalLoss?: string;
  temperature?: string;
  circuitBreaker?: string;
  voltage?: string;
  lastScannedBy?: string;
  lastScannedAt?: string;
  equipment?: HardwareEquipmentItem[];
  equipmentItems?: string[];
  clients?: ClientConnectionItem[];
  clientsCount?: number;
  notes?: string | null;
  tier?: string | null;
  subscriberType?: string | null;
  clientType?: string | null;
  latestScanDistanceMeters?: number | null;
  latestScanLocationVerified?: boolean;
  latestIssue?: {
    notes: string;
    reportedBy?: string;
    reportedAt?: string;
    padlockVerified?: boolean;
    issueType?: string;
  } | null;
}
