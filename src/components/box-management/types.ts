export interface EquipmentItem {
  id: string;
  catalogId?: string;
  name: string;
  type: string;
  status: "OPERATIONAL" | "FAULTY" | "SPARE";
}

export interface ClientConnection {
  port: string;
  accountNumber: string;
  name: string;
  clientType?: "Commercial" | "Residential" | string;
  plan?: string;
  status: "CONNECTED" | "DISCONNECTED";
}

export interface DistributionBox {
  id: string;
  code: string;
  category: "MAIN_BOX" | "SUB_BOX";
  parentCode?: string;
  siteName: string;
  address: string;
  mountingType?: "Utility Pole" | "Wall Mount" | "Cabinet";
  poleNumber?: string;
  latitude: number;
  longitude: number;
  status: "ACTIVE" | "NEEDS_TAG" | "ISSUE";
  totalPorts: number;
  activePorts: number;
  equipment: EquipmentItem[];
  clients: ClientConnection[];
  qrToken: string;
  lastScanned?: string;
  lastScannedBy?: string;
  lastScannedAt?: string;
  latestScanDistanceMeters?: number | null;
  latestScanLocationVerified?: boolean;
  latestIssue?: {
    notes: string;
    reportedBy?: string;
    reportedAt?: string;
    padlockVerified?: boolean;
  } | null;
  notes?: string;
}

export type CategoryFilter =
  | "ALL"
  | "MAIN_BOX"
  | "SUB_BOX"
  | "ACTIVE"
  | "NEEDS_TAG"
  | "ISSUE";

export type SortField = "code" | "siteName" | "status" | "portUsage";

export type DetailsTab = "CLIENTS" | "EQUIPMENT" | "LOCATION" | "SCAN_LOGS";

export type RegisterFormErrors = {
  code?: string;
  parentCode?: string;
  siteName?: string;
  address?: string;
  coordinates?: string;
  equipment?: string;
  ports?: string;
};

export type ClientFormErrors = {
  port?: string;
  account?: string;
  name?: string;
  type?: string;
  plan?: string;
};

export interface BoxKpiStats {
  totalBoxes: number;
  mainBoxesCount: number;
  subBoxesCount: number;
  taggedBoxesCount: number;
  taggedPercentage: string;
  pendingTagCount: number;
  issuesCount: number;
}

export const AVAILABLE_SUBSCRIBER_PLANS = [
  {
    name: "50 Mbps Fiber Plan",
    category: "Residential" as const,
    speed: "50 Mbps",
    description: "Standard 50 Mbps residential fiber connection",
  },
  {
    name: "70 Mbps Fiber Plan",
    category: "Residential" as const,
    speed: "70 Mbps",
    description: "High-speed 70 Mbps home streaming & browsing",
  },
  {
    name: "100 Mbps Fiber Plan",
    category: "Residential" as const,
    speed: "100 Mbps",
    description: "Fast 100 Mbps family fiber connection",
  },
  {
    name: "200 Mbps Fiber Plan",
    category: "Residential" as const,
    speed: "200 Mbps",
    description: "High-speed 200 Mbps streaming & gaming tier",
  },
  {
    name: "300 Mbps Fiber Plan",
    category: "Residential" as const,
    speed: "300 Mbps",
    description: "Ultra-fast 300 Mbps low-latency fiber tier",
  },
  {
    name: "50 Mbps Fiber Plan",
    category: "Commercial" as const,
    speed: "50 Mbps",
    description: "50 Mbps commercial fiber plan",
  },
  {
    name: "70 Mbps Fiber Plan",
    category: "Commercial" as const,
    speed: "70 Mbps",
    description: "70 Mbps commercial fiber plan",
  },
  {
    name: "100 Mbps Fiber Plan",
    category: "Commercial" as const,
    speed: "100 Mbps",
    description: "100 Mbps commercial fiber plan",
  },
  {
    name: "200 Mbps Fiber Plan",
    category: "Commercial" as const,
    speed: "200 Mbps",
    description: "200 Mbps commercial fiber plan",
  },
  {
    name: "300 Mbps Fiber Plan",
    category: "Commercial" as const,
    speed: "300 Mbps",
    description: "300 Mbps commercial fiber plan",
  },
];

export const STANDARD_BOX_KITS: Record<
  "MAIN_BOX" | "SUB_BOX",
  { equipment: string[]; defaultPorts: string }
> = {
  MAIN_BOX: {
    equipment: [
      "PLC Optical Splitter",
      "Fiber Optic Adapters / Couplers",
      "Splice Tray",
      "Mid-span Access Ports / Main Cable Entry",
      "IP65/IP66 Weatherproof Enclosure",
    ],
    defaultPorts: "32",
  },
  SUB_BOX: {
    equipment: [
      "PLC Optical Splitter",
      "Splice Holder / Fusion Sleeves",
      "Cable Glands / Waterproof Seals",
      "Key Lock System / Padlock Hasp",
      "Pole Mounting Kit / Wall Mount Bracket",
    ],
    defaultPorts: "16",
  },
};
