import {
  SidebarNavigation,
  useSidebarCollapse,
} from "@/components/sidebar-navigation";
import { STANDARD_HARDWARE_CATALOG } from "@/constants/distribution-boxes";
import { useAdminToast } from "@/context/admin-toast-context";
import { boxService } from "@/services/boxes";
import { AuditLogItem, logsService } from "@/services/logs";
import { SubscriberRecord, subscriberService } from "@/services/subscribers";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export interface EquipmentItem {
  id: string;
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

type CategoryFilter =
  | "ALL"
  | "MAIN_BOX"
  | "SUB_BOX"
  | "ACTIVE"
  | "NEEDS_TAG"
  | "ISSUE";

const mapApiBox = (b: any): DistributionBox => ({
  id: b.id,
  code: b.code,
  category: b.category,
  parentCode: b.parentCode || b.parent_code,
  siteName: b.siteName || b.site_name,
  address: b.address,
  mountingType: b.mountingType || b.mounting_type || "Utility Pole",
  poleNumber: b.poleNumber || b.pole_number || "",
  latitude: Number(b.latitude) || 8.232,
  longitude:
    Number(b.longitude) >= 20 && Number(b.longitude) <= 35
      ? Number(b.longitude) + 100
      : Number(b.longitude) || 124.248,
  status: b.status || "NEEDS_TAG",
  totalPorts: Number(b.totalPorts || b.total_ports) || 24,
  activePorts: Array.isArray(b.clients)
    ? b.clients.filter((c: any) => c.status === "CONNECTED").length
    : b.portsUsed || 0,
  equipment: Array.isArray(b.equipment)
    ? b.equipment
    : (b.equipmentItems || []).map((name: string, i: number) => ({
        id: `eq-${i}`,
        name,
        type: "Equipment",
        status: "OPERATIONAL",
      })),
  clients: Array.isArray(b.clients) ? b.clients : [],
  qrToken: b.qrToken || b.qr_token || `ScanOps-Box-${b.code}`,
  lastScanned: b.lastScanned || b.last_scanned_at || b.lastScannedAt || "Never",
  lastScannedBy: b.lastScannedBy || b.last_scanned_by,
  lastScannedAt: b.lastScannedAt || b.last_scanned_at,
  latestScanDistanceMeters:
    b.latestScanDistanceMeters !== undefined &&
    b.latestScanDistanceMeters !== null
      ? Number(b.latestScanDistanceMeters)
      : null,
  latestScanLocationVerified:
    b.latestScanLocationVerified !== undefined &&
    b.latestScanLocationVerified !== null
      ? Boolean(b.latestScanLocationVerified)
      : undefined,
  latestIssue: b.latestIssue || null,
  notes: b.notes || "",
});

export default function BoxManagementScreen() {
  const [boxes, setBoxes] = useState<DistributionBox[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<CategoryFilter>("ALL");
  const {
    isCollapsed: isSidebarCollapsed,
    toggleSidebar: toggleSidebarCollapse,
  } = useSidebarCollapse();
  const { showToast } = useAdminToast();

  const { boxCode: initialBoxCode } = useLocalSearchParams<{ boxCode?: string }>();

  // Modals state
  const [selectedBoxForDetails, setSelectedBoxForDetails] =
    useState<DistributionBox | null>(null);
  const [selectedBoxForQR, setSelectedBoxForQR] =
    useState<DistributionBox | null>(null);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [editingBox, setEditingBox] = useState<DistributionBox | null>(null);
  const [activeDetailsTab, setActiveDetailsTab] = useState<
    "CLIENTS" | "EQUIPMENT" | "LOCATION" | "SCAN_LOGS"
  >("CLIENTS");
  const [modalClientSearch, setModalClientSearch] = useState("");
  const [boxAuditLogs, setBoxAuditLogs] = useState<AuditLogItem[]>([]);
  const [loadingBoxLogs, setLoadingBoxLogs] = useState(false);
  const [copiedInspectorField, setCopiedInspectorField] = useState<
    "token" | "coords" | null
  >(null);

  // Delete Box confirmation modal state
  const [boxPendingDelete, setBoxPendingDelete] =
    useState<DistributionBox | null>(null);
  const [deleteCodeConfirmInput, setDeleteCodeConfirmInput] = useState("");
  const [isDeletingBox, setIsDeletingBox] = useState(false);
  const [deleteBoxError, setDeleteBoxError] = useState<string | null>(null);

  // Client mutation safety state (confirm removal & rollback error feedback)
  const [pendingRemoveClientPort, setPendingRemoveClientPort] = useState<
    string | null
  >(null);
  const [clientMutationError, setClientMutationError] = useState<string | null>(
    null,
  );
  const [busyClientPorts, setBusyClientPorts] = useState<
    Record<string, boolean>
  >({});

  const fetchBoxes = useCallback(
    async (options?: { focusBoxCode?: string; isInitialLoad?: boolean }) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await boxService.getAll();
        if (res.success && Array.isArray(res.boxes)) {
          const mapped = res.boxes.map(mapApiBox);
          setBoxes(mapped);

          if (options?.focusBoxCode) {
            const target = String(options.focusBoxCode).trim().toUpperCase();
            const matched = mapped.find(
              (b) => String(b.code).trim().toUpperCase() === target,
            );
            if (matched) {
              setSearchQuery(matched.code);
              setActiveDetailsTab("CLIENTS");
              setSelectedBoxForDetails(matched);
            }
          }
        } else {
          const errMsg =
            res.message ||
            "Could not reach the server to load distribution boxes.";
          console.warn("[box-management] Failed to fetch boxes:", errMsg);
          setLoadError(errMsg);
          if (options?.isInitialLoad) {
            setBoxes([]);
          }
        }
      } catch (err: any) {
        const errMsg =
          err?.message ||
          "Network error while loading distribution boxes. Please retry.";
        console.error("Failed to load boxes:", err);
        setLoadError(errMsg);
        if (options?.isInitialLoad) {
          setBoxes([]);
        }
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    boxService
      .getAll()
      .then((res) => {
        if (!active) return;
        if (res.success && Array.isArray(res.boxes)) {
          const mapped = res.boxes.map(mapApiBox);
          setBoxes(mapped);
          setLoadError(null);

          // Automatically open Box Inspector modal when deep-linked from Dashboard Map (?boxCode=...)
          if (initialBoxCode) {
            const target = String(initialBoxCode).trim().toUpperCase();
            const matched = mapped.find(
              (b) => String(b.code).trim().toUpperCase() === target,
            );
            if (matched) {
              setSearchQuery(matched.code);
              setActiveDetailsTab("CLIENTS");
              setSelectedBoxForDetails(matched);
            }
          }
        } else {
          const errMsg =
            res.message ||
            "Could not reach the server to load distribution boxes.";
          console.warn("[box-management] Failed to fetch boxes:", errMsg);
          setLoadError(errMsg);
          setBoxes([]);
        }
        setLoading(false);
      })
      .catch((err: any) => {
        if (!active) return;
        const errMsg =
          err?.message ||
          "Network error while loading distribution boxes. Please retry.";
        console.error("Failed to load boxes:", err);
        setLoadError(errMsg);
        setBoxes([]);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialBoxCode]);

  useEffect(() => {
    const targetCode = selectedBoxForDetails?.code?.trim().toUpperCase();
    if (!targetCode || activeDetailsTab !== "SCAN_LOGS") return;

    let active = true;
    logsService
      .getAll({ limit: 50 })
      .then((res) => {
        if (!active) return;
        if (res.success && Array.isArray(res.logs)) {
          const matching = res.logs
            .filter(
              (log) =>
                String(log.targetBoxCode || "").trim().toUpperCase() ===
                targetCode,
            )
            .slice(0, 8);
          setBoxAuditLogs(matching);
        } else {
          setBoxAuditLogs([]);
        }
        setLoadingBoxLogs(false);
      })
      .catch(() => {
        if (!active) return;
        setBoxAuditLogs([]);
        setLoadingBoxLogs(false);
      });

    return () => {
      active = false;
    };
  }, [selectedBoxForDetails?.code, activeDetailsTab]);

  const handleCopyInspectorText = async (
    value: string,
    field: "token" | "coords",
  ) => {
    try {
      if (
        Platform.OS === "web" &&
        typeof navigator !== "undefined" &&
        navigator.clipboard?.writeText
      ) {
        await navigator.clipboard.writeText(value);
      }
      setCopiedInspectorField(field);
      setTimeout(() => {
        setCopiedInspectorField((cur) => (cur === field ? null : cur));
      }, 2000);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  };

  // Form State for Registering New Box
  const { width: windowWidth } = useWindowDimensions();
  const isWideModal = windowWidth >= 820;

  type RegisterFormErrors = {
    code?: string;
    parentCode?: string;
    siteName?: string;
    address?: string;
    coordinates?: string;
    equipment?: string;
    ports?: string;
  };

  const [newCode, setNewCode] = useState("");
  const [newCategory, setNewCategory] = useState<"MAIN_BOX" | "SUB_BOX">(
    "SUB_BOX",
  );
  const [newParentCode, setNewParentCode] = useState("");
  const [isParentDropdownOpen, setIsParentDropdownOpen] = useState(false);
  const [hasManuallyPickedParent, setHasManuallyPickedParent] = useState(false);
  const [parentAutoMatchedInfo, setParentAutoMatchedInfo] = useState<
    string | null
  >(null);
  const [newSiteName, setNewSiteName] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newMountingType, setNewMountingType] = useState<
    "Utility Pole" | "Wall Mount" | "Cabinet"
  >("Utility Pole");
  const [newLatitude, setNewLatitude] = useState("");
  const [newLongitude, setNewLongitude] = useState("");
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geocodingStatus, setGeocodingStatus] = useState<string | null>(null);
  const [newNotes, setNewNotes] = useState("");
  const [newPorts, setNewPorts] = useState("");
  const [newSelectedEquipment, setNewSelectedEquipment] = useState<string[]>(
    [],
  );
  const [isEquipmentDropdownOpen, setIsEquipmentDropdownOpen] = useState(false);
  const [customEquipmentInput, setCustomEquipmentInput] = useState("");
  const [equipmentCatalogFilter, setEquipmentCatalogFilter] =
    useState<string>("ALL");
  const [formErrors, setFormErrors] = useState<RegisterFormErrors>({});
  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);
  const [isSubmittingBox, setIsSubmittingBox] = useState(false);
  const [confirmDiscardRegister, setConfirmDiscardRegister] = useState(false);

  // Connect New Client Modal State
  type ClientFormErrors = {
    port?: string;
    account?: string;
    name?: string;
    type?: string;
    plan?: string;
  };
  const [isAddClientModalOpen, setIsAddClientModalOpen] = useState(false);
  const [newClientPort, setNewClientPort] = useState("");
  const [newClientAccount, setNewClientAccount] = useState("");
  const [newClientName, setNewClientName] = useState("");
  const [newClientType, setNewClientType] = useState<
    "Residential" | "Commercial" | ""
  >("");
  const [isClientTypeDropdownOpen, setIsClientTypeDropdownOpen] =
    useState(false);
  const [newClientPlan, setNewClientPlan] = useState("");
  const [isClientPlanDropdownOpen, setIsClientPlanDropdownOpen] =
    useState(false);
  const [customPlanSpeed, setCustomPlanSpeed] = useState("");
  const [subscriberPlanFilter, setSubscriberPlanFilter] =
    useState<string>("ALL");
  const [clientFormErrors, setClientFormErrors] = useState<ClientFormErrors>(
    {},
  );

  const clearClientFormError = (field: keyof ClientFormErrors) => {
    setClientFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleCustomPlanSpeedChange = (val: string) => {
    const clean = val.replace(/\D/g, "");
    setCustomPlanSpeed(clean);
    if (clean) {
      setNewClientPlan(`${clean} Mbps Fiber Plan`);
      clearClientFormError("plan");
    } else {
      setNewClientPlan("");
    }
  };
  const [isClientPortDropdownOpen, setIsClientPortDropdownOpen] =
    useState(false);
  const [matchedSubscriber, setMatchedSubscriber] = useState<any | null>(null);
  const [liveDirectory, setLiveDirectory] = useState<SubscriberRecord[]>([]);
  const [isSubscriberDirectoryOpen, setIsSubscriberDirectoryOpen] =
    useState(false);
  const [directorySearchQuery, setDirectorySearchQuery] = useState("");

  const extractPortNumber = (portVal: string | number): number => {
    if (typeof portVal === "number") return portVal;
    return parseInt(String(portVal).replace(/\D/g, ""), 10) || 0;
  };

  const formatPortLabel = (portNum: number): string =>
    `Port ${portNum < 10 ? "0" + portNum : portNum}`;

  const getAvailablePorts = (box: DistributionBox | null) => {
    if (!box) return [];
    const occupiedNums = new Set(
      box.clients.map((c) => extractPortNumber(c.port)).filter((n) => n > 0),
    );
    const available: string[] = [];
    for (let i = 1; i <= box.totalPorts; i++) {
      if (!occupiedNums.has(i)) {
        available.push(formatPortLabel(i));
      }
    }
    return available;
  };

  const getExistingSubscriberConnection = (accountNumber: string) => {
    const clean = String(accountNumber || "")
      .replace(/\D/g, "")
      .trim();
    if (!clean) return null;

    for (const b of boxes) {
      const found = b.clients.find(
        (c) =>
          String(c.accountNumber).replace(/\D/g, "") === clean ||
          String(c.accountNumber).trim().toUpperCase() ===
            String(accountNumber).trim().toUpperCase(),
      );
      if (found) {
        return {
          boxCode: b.code,
          port: formatPortLabel(extractPortNumber(found.port)),
          clientName: found.name,
        };
      }
    }

    const dirMatch = liveDirectory.find(
      (s: any) =>
        (String(s.accountNumber).replace(/\D/g, "") === clean ||
          s.accountNumber === accountNumber) &&
        s.status === "ACTIVE" &&
        (s.assignedPort || s.assignedBoxId),
    );
    if (dirMatch) {
      const matchedBox = boxes.find((b) => b.id === dirMatch.assignedBoxId);
      return {
        boxCode: matchedBox?.code || "Assigned Box",
        port: dirMatch.assignedPort
          ? formatPortLabel(extractPortNumber(dirMatch.assignedPort))
          : "Assigned Port",
        clientName: dirMatch.customerName || dirMatch.name,
      };
    }

    return null;
  };

  const handleAccountChange = async (acc: string) => {
    // Only accept numeric digits, up to 10 digits
    const clean = acc.replace(/\D/g, "").slice(0, 10);
    setNewClientAccount(clean);
    if (!clean) {
      setMatchedSubscriber(null);
      return;
    }

    // 1. Search in live directory from database
    const dirSource = liveDirectory;
    const matched = dirSource.find(
      (s: any) =>
        s.accountNumber === clean ||
        String(s.accountNumber).replace(/\D/g, "") === clean,
    );

    if (matched) {
      const subName = matched.customerName || matched.name;
      setNewClientName(subName);
      setMatchedSubscriber(matched);
      const cat = matched.subscriberType || matched.category;
      if (cat === "Commercial" || cat === "Residential") {
        setNewClientType(cat);
      } else if (
        cat === "Enterprise" ||
        cat === "Government" ||
        cat === "Academic"
      ) {
        setNewClientType("Commercial");
      }
      const planName = matched.servicePlan || matched.plan;
      if (planName) {
        setNewClientPlan(planName);
        const match = planName.match(/(\d+)\s*Mbps/i);
        if (match) {
          setCustomPlanSpeed(match[1]);
        } else {
          setCustomPlanSpeed("");
        }
      }
      return;
    }

    // 2. If 10 digits entered and not matched in local cache, query backend API
    if (clean.length === 10) {
      try {
        const lookup = await subscriberService.lookupSubscriber(clean);
        if (lookup.success && lookup.matched && lookup.subscriber) {
          const sub = lookup.subscriber;
          setNewClientName(sub.customerName || sub.name);
          setMatchedSubscriber(sub);
          const cat = sub.subscriberType || sub.category;
          if (cat === "Commercial" || cat === "Residential") {
            setNewClientType(cat as any);
          } else {
            setNewClientType("Commercial");
          }
          if (sub.servicePlan || sub.plan) {
            const planVal = sub.servicePlan || sub.plan;
            setNewClientPlan(planVal);
            const match = planVal.match(/(\d+)\s*Mbps/i);
            if (match) {
              setCustomPlanSpeed(match[1]);
            } else {
              setCustomPlanSpeed("");
            }
          }
          return;
        }
      } catch (err) {
        console.warn("Subscriber lookup error:", err);
      }
    }

    setMatchedSubscriber(null);
  };

  const handleSelectFromDirectory = (sub: any) => {
    const acc =
      String(sub.accountNumber).replace(/\D/g, "").slice(0, 10) ||
      sub.accountNumber;
    const existingConn = getExistingSubscriberConnection(acc);
    if (existingConn || sub.status === "ACTIVE") {
      return;
    }
    setNewClientAccount(acc);
    setNewClientName(sub.customerName || sub.name);
    setMatchedSubscriber(sub);
    const cat = sub.subscriberType || sub.category;
    if (cat === "Commercial" || cat === "Residential") {
      setNewClientType(cat);
    } else if (
      cat === "Enterprise" ||
      cat === "Government" ||
      cat === "Academic"
    ) {
      setNewClientType("Commercial");
    }
    const planName = sub.servicePlan || sub.plan;
    if (planName) {
      setNewClientPlan(planName);
      const match = planName.match(/(\d+)\s*Mbps/i);
      if (match) {
        setCustomPlanSpeed(match[1]);
      } else {
        setCustomPlanSpeed("");
      }
    }
    setClientFormErrors((prev) => ({
      ...(prev.port ? { port: prev.port } : {}),
    }));
    setIsSubscriberDirectoryOpen(false);
  };

  const handleOpenAddClientModal = async (presetPort?: string) => {
    if (!selectedBoxForDetails) return;
    const available = getAvailablePorts(selectedBoxForDetails);
    if (available.length === 0) {
      setClientMutationError(
        "Capacity Full: All ports on this distribution box are currently occupied.",
      );
      return;
    }
    const defaultPort =
      presetPort && available.includes(presetPort) ? presetPort : available[0];
    setNewClientPort(defaultPort);

    // Fetch live subscribers directory from backend in background for live matching & browsing
    try {
      const dirRes = await subscriberService.getAllSubscribers();
      if (dirRes.success && Array.isArray(dirRes.subscribers)) {
        setLiveDirectory(dirRes.subscribers);
      }
    } catch (e) {
      console.warn("Could not fetch live directory:", e);
    }

    // Input fields start completely empty for Admin input
    setNewClientAccount("");
    setNewClientName("");
    setMatchedSubscriber(null);
    setNewClientType("");
    setNewClientPlan("");
    setCustomPlanSpeed("");
    setClientFormErrors({});

    setIsClientPortDropdownOpen(false);
    setIsClientTypeDropdownOpen(false);
    setIsClientPlanDropdownOpen(false);
    setSubscriberPlanFilter("ALL");
    setIsSubscriberDirectoryOpen(false);
    setDirectorySearchQuery("");
    setIsAddClientModalOpen(true);
  };

  const handleQueueForFieldTech = () => {
    const errors: ClientFormErrors = {};
    if (!newClientAccount.trim()) {
      errors.account = "Enter a 10-digit subscriber account number.";
    } else {
      const existingSubscriberConn =
        getExistingSubscriberConnection(newClientAccount);
      if (existingSubscriberConn) {
        errors.account = `Already connected on ${existingSubscriberConn.boxCode} · ${existingSubscriberConn.port} (${existingSubscriberConn.clientName}).`;
      }
    }
    if (!newClientName.trim()) {
      errors.name = "Enter a customer or business name.";
    }
    if (!newClientType) {
      errors.type = "Select Residential or Commercial.";
    }
    const effectivePlan = customPlanSpeed.trim()
      ? `${customPlanSpeed.trim()} Mbps Fiber Plan`
      : newClientPlan;
    if (!effectivePlan) {
      errors.plan = "Select a subscriber plan or enter a custom speed (Mbps).";
    }

    if (Object.keys(errors).length > 0) {
      setClientFormErrors(errors);
      return;
    }
    setClientFormErrors({});

    const cleanAccount = newClientAccount.trim().toUpperCase();
    const cleanName = newClientName.trim();

    const queuedRecord = {
      accountNumber: cleanAccount,
      customerName: cleanName,
      name: cleanName,
      subscriberType: newClientType,
      category: newClientType,
      servicePlan: effectivePlan,
      plan: effectivePlan,
      status: "PENDING_PROVISIONING",
    };

    setLiveDirectory((prev) => {
      const filtered = prev.filter(
        (s) =>
          String(s.accountNumber).replace(/\D/g, "") !==
          cleanAccount.replace(/\D/g, ""),
      );
      return [queuedRecord, ...filtered];
    });

    handleCloseAddClientModal();

    subscriberService
      .createSubscriber({
        accountNumber: cleanAccount,
        customerName: cleanName,
        subscriberType: newClientType,
        servicePlan: effectivePlan,
        address: selectedBoxForDetails?.address,
      })
      .catch((err) => console.warn("Error queueing subscriber work order:", err));

    showToast({
      title: "Work Order Queued",
      description: `${cleanName} (${cleanAccount}) queued as Pending Installation for field technicians.`,
      category: "BOX_UPDATE",
      targetBoxCode: selectedBoxForDetails?.code,
    });
  };

  const handleSaveNewClient = () => {
    if (!selectedBoxForDetails) return;
    const errors: ClientFormErrors = {};
    const targetPortNum = extractPortNumber(newClientPort);

    if (!targetPortNum) {
      errors.port = "Select an available optical port.";
    } else {
      const alreadyOnTargetPort = selectedBoxForDetails.clients.find(
        (c) => extractPortNumber(c.port) === targetPortNum,
      );
      if (alreadyOnTargetPort) {
        errors.port = `${formatPortLabel(targetPortNum)} is occupied by ${alreadyOnTargetPort.name}. Pick a free port.`;
      }
    }

    if (!newClientAccount.trim()) {
      errors.account = "Enter a subscriber account number.";
    } else {
      const existingSubscriberConn =
        getExistingSubscriberConnection(newClientAccount);
      if (existingSubscriberConn) {
        errors.account = `Already connected on ${existingSubscriberConn.boxCode} · ${existingSubscriberConn.port} (${existingSubscriberConn.clientName}).`;
      }
    }

    if (!newClientName.trim()) {
      errors.name = "Enter a customer or business name.";
    }

    if (!newClientType) {
      errors.type = "Select Residential or Commercial.";
    }

    const effectivePlan = customPlanSpeed.trim()
      ? `${customPlanSpeed.trim()} Mbps Fiber Plan`
      : newClientPlan;

    if (!effectivePlan) {
      errors.plan = "Select a subscriber plan or enter a custom speed (Mbps).";
    }

    if (Object.keys(errors).length > 0) {
      setClientFormErrors(errors);
      return;
    }
    setClientFormErrors({});

    const normalizedPortLabel = formatPortLabel(targetPortNum);
    const cleanAccount = newClientAccount.trim().toUpperCase();
    const cleanName = newClientName.trim();

    const newClient: ClientConnection = {
      port: normalizedPortLabel,
      accountNumber: cleanAccount,
      name: cleanName,
      clientType: newClientType,
      plan: effectivePlan,
      status: "CONNECTED",
    };

    const updatedClients = [...selectedBoxForDetails.clients, newClient].sort(
      (a, b) => extractPortNumber(a.port) - extractPortNumber(b.port),
    );

    const updatedActivePorts = updatedClients.filter(
      (c) => c.status === "CONNECTED",
    ).length;

    const updatedBox: DistributionBox = {
      ...selectedBoxForDetails,
      clients: updatedClients,
      activePorts: updatedActivePorts,
    };

    const previousBox = selectedBoxForDetails;
    const previousDirectory = liveDirectory;

    setClientMutationError(null);
    setSelectedBoxForDetails(updatedBox);
    setBoxes((prev) =>
      prev.map((b) => (b.id === updatedBox.id ? updatedBox : b)),
    );
    setLiveDirectory((prev) =>
      prev.map((s) =>
        String(s.accountNumber).replace(/\D/g, "") ===
          cleanAccount.replace(/\D/g, "") || s.accountNumber === cleanAccount
          ? {
              ...s,
              status: "ACTIVE",
              assignedBoxId: selectedBoxForDetails.id,
              assignedPort: normalizedPortLabel,
            }
          : s,
      ),
    );
    setIsAddClientModalOpen(false);
    setNewClientAccount("");
    setNewClientName("");
    setNewClientType("");
    setNewClientPlan("");
    setCustomPlanSpeed("");
    setMatchedSubscriber(null);

    // Persist to backend with rollback on failure
    boxService
      .assignClient(previousBox.id, {
        port: normalizedPortLabel,
        accountNumber: cleanAccount,
        name: cleanName,
        clientType: newClientType,
        plan: effectivePlan,
      })
      .then((res) => {
        if (!res.success) {
          setSelectedBoxForDetails((cur) =>
            cur?.id === previousBox.id ? previousBox : cur,
          );
          setBoxes((prev) =>
            prev.map((b) => (b.id === previousBox.id ? previousBox : b)),
          );
          setLiveDirectory(previousDirectory);
          setClientMutationError(
            res.message ||
              `Failed to assign ${cleanName} to ${normalizedPortLabel}. Changes were reverted.`,
          );
        } else {
          showToast({
            title: "Subscriber Connected",
            description: `${cleanName} assigned to ${previousBox.code} · ${normalizedPortLabel}.`,
            category: "BOX_UPDATE",
            targetBoxCode: previousBox.code,
          });
        }
      })
      .catch((err) => {
        console.error("Error saving client:", err);
        setSelectedBoxForDetails((cur) =>
          cur?.id === previousBox.id ? previousBox : cur,
        );
        setBoxes((prev) =>
          prev.map((b) => (b.id === previousBox.id ? previousBox : b)),
        );
        setLiveDirectory(previousDirectory);
        setClientMutationError(
          err?.message ||
            `Network error assigning ${cleanName} to ${normalizedPortLabel}. Changes were reverted.`,
        );
      });
  };

  const handleCloseAddClientModal = () => {
    setIsAddClientModalOpen(false);
    setNewClientAccount("");
    setNewClientName("");
    setNewClientType("");
    setNewClientPlan("");
    setCustomPlanSpeed("");
    setMatchedSubscriber(null);
    setClientFormErrors({});
    setIsClientPortDropdownOpen(false);
    setIsClientTypeDropdownOpen(false);
    setIsClientPlanDropdownOpen(false);
    setIsSubscriberDirectoryOpen(false);
  };

  const handleToggleClientStatus = async (port: string) => {
    if (!selectedBoxForDetails) return;
    const portKey = String(extractPortNumber(port));
    if (busyClientPorts[portKey]) return;

    const previousBox = selectedBoxForDetails;
    const targetNum = extractPortNumber(port);
    const updatedClients = previousBox.clients.map((c) => {
      if (extractPortNumber(c.port) === targetNum) {
        return {
          ...c,
          status: (c.status === "CONNECTED" ? "DISCONNECTED" : "CONNECTED") as
            | "CONNECTED"
            | "DISCONNECTED",
        };
      }
      return c;
    });

    const updatedActivePorts = updatedClients.filter(
      (c) => c.status === "CONNECTED",
    ).length;

    const updatedBox: DistributionBox = {
      ...previousBox,
      clients: updatedClients,
      activePorts: updatedActivePorts,
    };

    setClientMutationError(null);
    setBusyClientPorts((prev) => ({ ...prev, [portKey]: true }));
    setSelectedBoxForDetails(updatedBox);
    setBoxes((prev) =>
      prev.map((b) => (b.id === updatedBox.id ? updatedBox : b)),
    );

    try {
      const res = await boxService.toggleClientStatus(previousBox.id, port);
      if (!res.success) {
        setSelectedBoxForDetails((cur) =>
          cur?.id === previousBox.id ? previousBox : cur,
        );
        setBoxes((prev) =>
          prev.map((b) => (b.id === previousBox.id ? previousBox : b)),
        );
        setClientMutationError(
          res.message ||
            `Failed to update status for ${port}. Reverted to previous state.`,
        );
      }
    } catch (err: any) {
      console.error("Error toggling client status:", err);
      setSelectedBoxForDetails((cur) =>
        cur?.id === previousBox.id ? previousBox : cur,
      );
      setBoxes((prev) =>
        prev.map((b) => (b.id === previousBox.id ? previousBox : b)),
      );
      setClientMutationError(
        err?.message ||
          `Network error updating ${port}. Reverted to previous state.`,
      );
    } finally {
      setBusyClientPorts((prev) => {
        const next = { ...prev };
        delete next[portKey];
        return next;
      });
    }
  };

  const handleRemoveClient = async (port: string) => {
    if (!selectedBoxForDetails) return;
    const portKey = String(extractPortNumber(port));
    if (busyClientPorts[portKey]) return;

    const previousBox = selectedBoxForDetails;
    const previousDirectory = liveDirectory;
    const targetNum = extractPortNumber(port);
    const removedClient = previousBox.clients.find(
      (c) => extractPortNumber(c.port) === targetNum,
    );
    const updatedClients = previousBox.clients.filter(
      (c) => extractPortNumber(c.port) !== targetNum,
    );
    const updatedActivePorts = updatedClients.filter(
      (c) => c.status === "CONNECTED",
    ).length;

    const updatedBox: DistributionBox = {
      ...previousBox,
      clients: updatedClients,
      activePorts: updatedActivePorts,
    };

    setPendingRemoveClientPort(null);
    setClientMutationError(null);
    setBusyClientPorts((prev) => ({ ...prev, [portKey]: true }));
    setSelectedBoxForDetails(updatedBox);
    setBoxes((prev) =>
      prev.map((b) => (b.id === updatedBox.id ? updatedBox : b)),
    );
    if (removedClient?.accountNumber) {
      const removedAccClean = String(removedClient.accountNumber).replace(
        /\D/g,
        "",
      );
      setLiveDirectory((prev) =>
        prev.map((s) =>
          String(s.accountNumber).replace(/\D/g, "") === removedAccClean ||
          s.accountNumber === removedClient.accountNumber
            ? {
                ...s,
                status: "PENDING_PROVISIONING",
                assignedBoxId: undefined,
                assignedPort: undefined,
              }
            : s,
        ),
      );
    }

    try {
      const res = await boxService.removeClient(previousBox.id, port);
      if (!res.success) {
        setSelectedBoxForDetails((cur) =>
          cur?.id === previousBox.id ? previousBox : cur,
        );
        setBoxes((prev) =>
          prev.map((b) => (b.id === previousBox.id ? previousBox : b)),
        );
        setLiveDirectory(previousDirectory);
        setClientMutationError(
          res.message ||
            `Failed to remove ${removedClient?.name || port}. Reverted to previous state.`,
        );
      }
    } catch (err: any) {
      console.error("Error removing client:", err);
      setSelectedBoxForDetails((cur) =>
        cur?.id === previousBox.id ? previousBox : cur,
      );
      setBoxes((prev) =>
        prev.map((b) => (b.id === previousBox.id ? previousBox : b)),
      );
      setLiveDirectory(previousDirectory);
      setClientMutationError(
        err?.message ||
          `Network error removing ${removedClient?.name || port}. Reverted to previous state.`,
      );
    } finally {
      setBusyClientPorts((prev) => {
        const next = { ...prev };
        delete next[portKey];
        return next;
      });
    }
  };

  const handleOpenDeleteBoxModal = (box: DistributionBox) => {
    setBoxPendingDelete(box);
    setDeleteCodeConfirmInput("");
    setDeleteBoxError(null);
    setIsDeletingBox(false);
  };

  const handleCloseDeleteBoxModal = () => {
    if (isDeletingBox) return;
    setBoxPendingDelete(null);
    setDeleteCodeConfirmInput("");
    setDeleteBoxError(null);
  };

  const handleConfirmDeleteBox = async () => {
    if (!boxPendingDelete || isDeletingBox) return;
    const targetBox = boxPendingDelete;
    const childSubBoxes = boxes.filter(
      (b) =>
        b.category === "SUB_BOX" &&
        b.parentCode?.trim().toUpperCase() ===
          targetBox.code.trim().toUpperCase(),
    );
    const requiresCodeConfirmation =
      targetBox.clients.length > 0 || childSubBoxes.length > 0;

    if (
      requiresCodeConfirmation &&
      deleteCodeConfirmInput.trim().toUpperCase() !==
        targetBox.code.trim().toUpperCase()
    ) {
      setDeleteBoxError(
        `Type "${targetBox.code}" exactly to confirm deleting this active box.`,
      );
      return;
    }

    setIsDeletingBox(true);
    setDeleteBoxError(null);

    try {
      const res = await boxService.delete(targetBox.id);
      if (res.success) {
        setBoxes((prev) =>
          prev
            .filter((b) => b.id !== targetBox.id)
            .map((b) =>
              b.parentCode?.trim().toUpperCase() ===
              targetBox.code.trim().toUpperCase()
                ? { ...b, parentCode: undefined }
                : b,
            ),
        );
        if (selectedBoxForDetails?.id === targetBox.id) {
          setSelectedBoxForDetails(null);
          setModalClientSearch("");
        }
        if (selectedBoxForQR?.id === targetBox.id) {
          setSelectedBoxForQR(null);
        }
        setBoxPendingDelete(null);
        setDeleteCodeConfirmInput("");
      } else {
        setDeleteBoxError(res.message || "Failed to delete distribution box.");
      }
    } catch (err: any) {
      setDeleteBoxError(err?.message || "Failed to delete distribution box.");
    } finally {
      setIsDeletingBox(false);
    }
  };

  // Auto-generate next sequential Box Code (e.g. DB-MN-03 or DB-SB-07)
  const getNextBoxCode = (
    cat: "MAIN_BOX" | "SUB_BOX",
    currentBoxes: DistributionBox[] = boxes,
  ) => {
    const prefix = cat === "MAIN_BOX" ? "DB-MN-" : "DB-SB-";
    const numbers = currentBoxes
      .filter((b) => b.category === cat && b.code.startsWith(prefix))
      .map((b) => {
        const parsed = parseInt(b.code.replace(prefix, ""), 10);
        return isNaN(parsed) ? 0 : parsed;
      });
    const maxNum = numbers.length > 0 ? Math.max(...numbers) : 0;
    const nextNum = maxNum + 1;
    return `${prefix}${nextNum < 10 ? "0" : ""}${nextNum}`;
  };

  const clearFormError = (field: keyof RegisterFormErrors) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    if (formSubmitError) setFormSubmitError(null);
  };

  const getDuplicateBoxByCode = (codeStr: string) => {
    const normalized = codeStr.trim().toUpperCase();
    if (!normalized) return null;
    return (
      boxes.find(
        (b) =>
          b.code.trim().toUpperCase() === normalized &&
          (!editingBox || b.id !== editingBox.id),
      ) || null
    );
  };

  const maybeAutoMatchParent = (latStr: string, lonStr: string) => {
    if (newCategory !== "SUB_BOX" || hasManuallyPickedParent) return;
    const closest = getClosestMainBox(latStr, lonStr);
    if (closest) {
      setNewParentCode(closest.box.code);
      setParentAutoMatchedInfo(
        `Auto-matched nearest (${closest.distanceKm.toFixed(2)} km)`,
      );
      clearFormError("parentCode");
    }
  };

  const parseCoordinatePairInput = (
    raw: string,
  ): { lat: string; lon: string } | null => {
    // Support Google Maps URLs like .../@8.225210,124.239519,17z
    const mapsMatch = raw.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
    if (mapsMatch) {
      return { lat: mapsMatch[1], lon: mapsMatch[2] };
    }
    if (
      raw.includes(",") ||
      (raw.includes(" ") && raw.trim().split(/\s+/).length === 2)
    ) {
      const parts = raw
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (
        parts.length >= 2 &&
        !isNaN(Number(parts[0])) &&
        !isNaN(Number(parts[1]))
      ) {
        return { lat: parts[0], lon: parts[1] };
      }
    }
    return null;
  };

  const handleAutoDetectCoordinates = async () => {
    const site = newSiteName.trim();
    const addr = newAddress.trim();

    if (!site && !addr) {
      setGeocodingStatus("Please enter a Site Name or Street Address first");
      return;
    }

    setIsGeocoding(true);
    setGeocodingStatus("Looking up address coordinates...");

    const normalizedAddress = addr
      .replace(/\bbro\b\.?/gi, "Brother")
      .replace(/\bst\b\.?/gi, "Street")
      .replace(/\bave\b\.?/gi, "Avenue")
      .replace(/\brd\b\.?/gi, "Road");

    const searchQueries: string[] = [];
    if (site && addr) {
      searchQueries.push(
        `${site}, ${normalizedAddress}, Iligan City, Philippines`,
      );
    }
    if (site) {
      searchQueries.push(`${site}, Iligan City, Philippines`);
    }
    if (addr) {
      searchQueries.push(`${normalizedAddress}, Iligan City, Philippines`);
    }

    try {
      let matchedResult: { lat: string; lon: string; name: string } | null =
        null;

      for (const query of searchQueries) {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          query,
        )}&viewbox=124.15,8.35,124.40,8.12&bounded=0&countrycodes=ph&limit=1`;

        try {
          const response = await fetch(url, {
            headers: { Accept: "application/json" },
          });
          const data = await response.json();
          if (Array.isArray(data) && data.length > 0) {
            const found = data[0];
            matchedResult = {
              lat: Number(found.lat).toFixed(6),
              lon: Number(found.lon).toFixed(6),
              name:
                found.name ||
                (found.display_name
                  ? found.display_name.split(",")[0]
                  : query.split(",")[0]),
            };
            break;
          }
        } catch {
          // Continue to next query
        }
      }

      if (matchedResult) {
        setNewLatitude(matchedResult.lat);
        setNewLongitude(matchedResult.lon);
        setGeocodingStatus(`Found: ${matchedResult.name}`);
        clearFormError("coordinates");
        maybeAutoMatchParent(matchedResult.lat, matchedResult.lon);
      } else {
        setGeocodingStatus(
          "Location not found — enter GPS coordinates manually or paste a lat, lng pair",
        );
      }
    } catch (err) {
      console.warn("Geocoding lookup error:", err);
      setGeocodingStatus(
        "Lookup unavailable — enter GPS coordinates manually",
      );
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleLatitudeChange = (val: string) => {
    clearFormError("coordinates");
    const parsedPair = parseCoordinatePairInput(val);
    if (parsedPair) {
      setNewLatitude(parsedPair.lat);
      setNewLongitude(parsedPair.lon);
      setGeocodingStatus("Coordinates pasted and separated");
      maybeAutoMatchParent(parsedPair.lat, parsedPair.lon);
      return;
    }
    setNewLatitude(val);
  };

  const handleLongitudeChange = (val: string) => {
    clearFormError("coordinates");
    const parsedPair = parseCoordinatePairInput(val);
    if (parsedPair) {
      setNewLatitude(parsedPair.lat);
      setNewLongitude(parsedPair.lon);
      setGeocodingStatus("Coordinates pasted and separated");
      maybeAutoMatchParent(parsedPair.lat, parsedPair.lon);
      return;
    }
    setNewLongitude(val);
  };

  const handleAddressChange = (text: string) => {
    setNewAddress(text);
    clearFormError("address");
  };

  // Find closest Main Box to the given coordinates with Haversine distance (km)
  const getClosestMainBox = (latStr: string, lonStr: string) => {
    const lat = parseFloat(latStr);
    const lon = parseFloat(lonStr);
    if (isNaN(lat) || isNaN(lon)) return null;

    const mainBoxes = boxes.filter(
      (b) =>
        b.category === "MAIN_BOX" &&
        !isNaN(Number(b.latitude)) &&
        !isNaN(Number(b.longitude)),
    );
    if (mainBoxes.length === 0) return null;

    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const haversineKm = (
      lat1: number,
      lon1: number,
      lat2: number,
      lon2: number,
    ) => {
      const R = 6371;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
          Math.cos(toRad(lat2)) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    let closest = mainBoxes[0];
    let minDistanceKm = Infinity;

    mainBoxes.forEach((b) => {
      const distKm = haversineKm(lat, lon, Number(b.latitude), Number(b.longitude));
      if (distKm < minDistanceKm) {
        minDistanceKm = distKm;
        closest = b;
      }
    });

    return { box: closest, distanceKm: minDistanceKm };
  };

  const STANDARD_BOX_KITS: Record<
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

  const handleApplyStandardKit = () => {
    const kit = STANDARD_BOX_KITS[newCategory];
    setNewSelectedEquipment(kit.equipment);
    if (!newPorts || !getDynamicPortOptions(newCategory, kit.equipment).some((o) => o.value === newPorts)) {
      setNewPorts(kit.defaultPorts);
    }
    clearFormError("equipment");
    clearFormError("ports");
  };

  const handleQuickAddPlcSplitter = () => {
    const updated = newSelectedEquipment.includes("PLC Optical Splitter")
      ? newSelectedEquipment
      : ["PLC Optical Splitter", ...newSelectedEquipment];
    setNewSelectedEquipment(updated);
    if (!newPorts) {
      setNewPorts(newCategory === "MAIN_BOX" ? "32" : "16");
    }
    clearFormError("equipment");
    clearFormError("ports");
  };

  const isRegisterFormDirty = (() => {
    if (editingBox) {
      return (
        newCode.trim().toUpperCase() !== editingBox.code.trim().toUpperCase() ||
        newCategory !== editingBox.category ||
        newSiteName.trim() !== (editingBox.siteName || "").trim() ||
        newAddress.trim() !== (editingBox.address || "").trim() ||
        newMountingType !== (editingBox.mountingType || "Utility Pole") ||
        newLatitude.trim() !== String(editingBox.latitude ?? "") ||
        newLongitude.trim() !== String(editingBox.longitude ?? "") ||
        newNotes.trim() !== (editingBox.notes || "").trim() ||
        newPorts !== String(editingBox.totalPorts || 8)
      );
    }
    return Boolean(
      newSiteName.trim() ||
        newAddress.trim() ||
        newLatitude.trim() ||
        newLongitude.trim() ||
        newNotes.trim() ||
        newSelectedEquipment.length > 0 ||
        newPorts.trim(),
    );
  })();

  const closeRegisterModalImmediately = () => {
    setIsRegisterModalOpen(false);
    setEditingBox(null);
    setConfirmDiscardRegister(false);
    setFormErrors({});
    setFormSubmitError(null);
    setIsParentDropdownOpen(false);
    setIsEquipmentDropdownOpen(false);
  };

  const handleRequestCloseRegisterModal = () => {
    if (isSubmittingBox) return;
    if (isRegisterFormDirty && !confirmDiscardRegister) {
      setConfirmDiscardRegister(true);
      return;
    }
    closeRegisterModalImmediately();
  };

  const handleOpenRegisterModal = () => {
    setEditingBox(null);
    const defaultCat: "MAIN_BOX" | "SUB_BOX" = "SUB_BOX";
    setNewCategory(defaultCat);
    setNewCode(getNextBoxCode(defaultCat, boxes));

    // Default to first Main Box if available
    const mainBoxes = boxes.filter((b) => b.category === "MAIN_BOX");
    setNewParentCode(mainBoxes.length > 0 ? mainBoxes[0].code : "");
    setIsParentDropdownOpen(false);
    setHasManuallyPickedParent(false);
    setParentAutoMatchedInfo(null);

    setNewSiteName("");
    setNewAddress("");
    setNewLatitude("");
    setNewLongitude("");
    setNewNotes("");
    setGeocodingStatus(null);
    setIsGeocoding(false);
    setNewMountingType("Utility Pole");
    setNewPorts("");
    setNewSelectedEquipment([]);
    setIsEquipmentDropdownOpen(false);
    setCustomEquipmentInput("");
    setEquipmentCatalogFilter("ALL");
    setFormErrors({});
    setFormSubmitError(null);
    setIsSubmittingBox(false);
    setConfirmDiscardRegister(false);
    setIsRegisterModalOpen(true);
  };

  const handleOpenEditBoxModal = (box: DistributionBox) => {
    setEditingBox(box);
    setNewCategory(box.category);
    setNewCode(box.code);
    const mainBoxes = boxes.filter((b) => b.category === "MAIN_BOX");
    setNewParentCode(
      box.parentCode || (mainBoxes.length > 0 ? mainBoxes[0].code : ""),
    );
    setIsParentDropdownOpen(false);
    setHasManuallyPickedParent(true);
    setParentAutoMatchedInfo(null);

    setNewSiteName(box.siteName || "");
    setNewAddress(box.address || "");
    setNewLatitude(
      box.latitude !== undefined && box.latitude !== null
        ? String(box.latitude)
        : "",
    );
    setNewLongitude(
      box.longitude !== undefined && box.longitude !== null
        ? String(box.longitude)
        : "",
    );
    setNewNotes(
      box.notes &&
        !box.notes.startsWith("Installed Hardware:") &&
        !box.notes.startsWith("Standard distribution enclosure.")
        ? box.notes
        : "",
    );
    setGeocodingStatus(null);
    setIsGeocoding(false);
    setNewMountingType(
      (box.mountingType as "Utility Pole" | "Wall Mount" | "Cabinet") ||
        "Utility Pole",
    );

    const existingEqNames =
      Array.isArray(box.equipment) && box.equipment.length > 0
        ? box.equipment.map((e) => e.name)
        : [];
    const hasOpticalInExisting = existingEqNames.some((eqName) => {
      const catalogItem = STANDARD_HARDWARE_CATALOG.find(
        (c) => c.name === eqName,
      );
      if (catalogItem?.category === "Optical Equipment") return true;
      return /optical|fiber|splitter/i.test(eqName);
    });
    const hydratedEq = hasOpticalInExisting
      ? existingEqNames
      : [
          box.totalPorts <= 8
            ? "FBT Optical Splitter"
            : "PLC Optical Splitter",
          ...existingEqNames,
        ];

    setNewSelectedEquipment(hydratedEq);
    setNewPorts(String(box.totalPorts || 8));
    setIsEquipmentDropdownOpen(false);
    setCustomEquipmentInput("");
    setEquipmentCatalogFilter("ALL");
    setFormErrors({});
    setFormSubmitError(null);
    setIsSubmittingBox(false);
    setConfirmDiscardRegister(false);
    setIsRegisterModalOpen(true);
  };

  const isOpticalEquipmentItem = (eqName: string) => {
    const catalogItem = STANDARD_HARDWARE_CATALOG.find(
      (c) => c.name === eqName,
    );
    if (catalogItem?.category === "Optical Equipment") return true;
    return /optical|fiber|splitter/i.test(eqName);
  };

  const hasOpticalEquipmentSelected = newSelectedEquipment.some(
    isOpticalEquipmentItem,
  );

  const getDynamicPortOptions = (
    category: "MAIN_BOX" | "SUB_BOX",
    selectedEquipment: string[],
  ): { value: string; label: string }[] => {
    const isFbt = selectedEquipment.includes("FBT Optical Splitter");
    const isPlc = selectedEquipment.includes("PLC Optical Splitter");

    if (isFbt && !isPlc) {
      const ports =
        category === "SUB_BOX" ? ["2", "4", "8"] : ["2", "4", "8", "16"];
      return ports.map((p) => ({
        value: p,
        label: `${p} Ports (1:${p} FBT Split)`,
      }));
    }

    if (isPlc && !isFbt) {
      const ports =
        category === "SUB_BOX"
          ? ["8", "16", "24", "32"]
          : ["8", "16", "24", "32", "48", "64"];
      return ports.map((p) => ({
        value: p,
        label: `${p} Ports (1:${p} PLC Split)`,
      }));
    }

    const ports =
      category === "SUB_BOX"
        ? ["8", "16", "24"]
        : ["8", "16", "24", "32", "48"];
    return ports.map((p) => ({
      value: p,
      label: `${p} Ports`,
    }));
  };

  const syncPortSelectionWithEquipment = (
    updatedEquipment: string[],
    category: "MAIN_BOX" | "SUB_BOX" = newCategory,
  ) => {
    const stillHasOptical = updatedEquipment.some(isOpticalEquipmentItem);
    if (!stillHasOptical) {
      setNewPorts("");
      return;
    }
    clearFormError("equipment");
    const validOptions = getDynamicPortOptions(category, updatedEquipment);
    const validValues = validOptions.map((opt) => opt.value);
    if (!newPorts) {
      const preferred = category === "MAIN_BOX" ? "32" : "16";
      setNewPorts(
        validValues.includes(preferred) ? preferred : validValues[0] || "",
      );
      clearFormError("ports");
    } else if (!validValues.includes(newPorts)) {
      setNewPorts(validValues[0] || "");
    }
  };

  const handleCategoryChange = (cat: "MAIN_BOX" | "SUB_BOX") => {
    setNewCategory(cat);
    // Keep existing code when editing so printed QR tags don't silently break
    if (!editingBox) {
      setNewCode(getNextBoxCode(cat, boxes));
      clearFormError("code");
    }
    setParentAutoMatchedInfo(null);
    syncPortSelectionWithEquipment(newSelectedEquipment, cat);
  };

  const handleToggleEquipment = (eqName: string) => {
    const updated = newSelectedEquipment.includes(eqName)
      ? newSelectedEquipment.filter((item) => item !== eqName)
      : [...newSelectedEquipment, eqName];
    setNewSelectedEquipment(updated);
    syncPortSelectionWithEquipment(updated);
  };

  const handleAddCustomEquipment = () => {
    const entries = customEquipmentInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (entries.length === 0) return;
    const additions = entries.filter(
      (item) =>
        !newSelectedEquipment.some(
          (existing) => existing.toLowerCase() === item.toLowerCase(),
        ),
    );
    if (additions.length > 0) {
      const updated = [...newSelectedEquipment, ...additions];
      setNewSelectedEquipment(updated);
      syncPortSelectionWithEquipment(updated);
    }
    setCustomEquipmentInput("");
  };

  const handleRemoveEquipment = (eqName: string) => {
    const updated = newSelectedEquipment.filter((item) => item !== eqName);
    setNewSelectedEquipment(updated);
    syncPortSelectionWithEquipment(updated);
  };

  const isWeb = Platform.OS === "web";

  type SortField = "code" | "siteName" | "status" | "portUsage";
  const [selectedFeederFilter, setSelectedFeederFilter] =
    useState<string>("ALL");
  const [isFeederFilterOpen, setIsFeederFilterOpen] = useState(false);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [copiedRowCoordsId, setCopiedRowCoordsId] = useState<string | null>(
    null,
  );

  const mainFeederBoxes = boxes
    .filter((b) => b.category === "MAIN_BOX")
    .slice()
    .sort((a, b) =>
      a.code.localeCompare(b.code, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );

  const handleKpiCardFilter = (targetFilter: CategoryFilter) => {
    setActiveFilter((prev) =>
      targetFilter !== "ALL" && prev === targetFilter ? "ALL" : targetFilter,
    );
    setCurrentPage(1);
  };

  const handleSortColumn = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      // Port usage defaults to highest utilization first; others default ascending
      setSortDirection(field === "portUsage" ? "desc" : "asc");
    }
    setCurrentPage(1);
  };

  const handleFilterByFeeder = (feederCode: string) => {
    setSelectedFeederFilter((prev) =>
      prev === feederCode ? "ALL" : feederCode,
    );
    setIsFeederFilterOpen(false);
    setCurrentPage(1);
  };

  const handleCopyRowCoords = async (box: DistributionBox) => {
    const coordStr = `${Number(box.latitude).toFixed(6)}, ${Number(box.longitude).toFixed(6)}`;
    try {
      if (
        isWeb &&
        typeof navigator !== "undefined" &&
        navigator.clipboard?.writeText
      ) {
        await navigator.clipboard.writeText(coordStr);
      }
      setCopiedRowCoordsId(box.id);
      setTimeout(() => {
        setCopiedRowCoordsId((cur) => (cur === box.id ? null : cur));
      }, 2000);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  };

  // Filter & Search Logic
  const filteredBoxes = boxes.filter((box) => {
    // Search query match
    const query = searchQuery.toLowerCase().trim();
    const matchesQuery =
      query === "" ||
      box.code.toLowerCase().includes(query) ||
      box.siteName.toLowerCase().includes(query) ||
      box.address.toLowerCase().includes(query) ||
      (box.parentCode && box.parentCode.toLowerCase().includes(query)) ||
      (box.poleNumber && box.poleNumber.toLowerCase().includes(query)) ||
      (box.latitude !== undefined && String(box.latitude).includes(query)) ||
      (box.longitude !== undefined && String(box.longitude).includes(query)) ||
      (box.mountingType && box.mountingType.toLowerCase().includes(query)) ||
      box.equipment.some((eq) => eq.name.toLowerCase().includes(query));

    if (!matchesQuery) return false;

    // Feeder hierarchy filter (includes the Main Box itself + all its child Sub-Boxes)
    if (selectedFeederFilter !== "ALL") {
      const target = selectedFeederFilter.trim().toUpperCase();
      const isMatchingMain =
        box.category === "MAIN_BOX" &&
        box.code.trim().toUpperCase() === target;
      const isMatchingChild =
        box.category === "SUB_BOX" &&
        box.parentCode?.trim().toUpperCase() === target;
      if (!isMatchingMain && !isMatchingChild) return false;
    }

    // Filter match
    if (activeFilter === "MAIN_BOX") return box.category === "MAIN_BOX";
    if (activeFilter === "SUB_BOX") return box.category === "SUB_BOX";
    if (activeFilter === "ACTIVE") return box.status === "ACTIVE";
    if (activeFilter === "NEEDS_TAG") return box.status === "NEEDS_TAG";
    if (activeFilter === "ISSUE") return box.status === "ISSUE";
    return true;
  });

  // Sort across ALL filtered rows before pagination
  const sortedBoxes = sortField
    ? filteredBoxes.slice().sort((a, b) => {
        const dir = sortDirection === "asc" ? 1 : -1;
        const naturalCodeCompare = () =>
          a.code.localeCompare(b.code, undefined, {
            numeric: true,
            sensitivity: "base",
          });

        if (sortField === "code") {
          return naturalCodeCompare() * dir;
        }
        if (sortField === "siteName") {
          const cmp = (a.siteName || "").localeCompare(
            b.siteName || "",
            undefined,
            { sensitivity: "base" },
          );
          return cmp !== 0 ? cmp * dir : naturalCodeCompare();
        }
        if (sortField === "status") {
          const rank: Record<DistributionBox["status"], number> = {
            ISSUE: 0,
            NEEDS_TAG: 1,
            ACTIVE: 2,
          };
          const diff = rank[a.status] - rank[b.status];
          return diff !== 0 ? diff * dir : naturalCodeCompare();
        }
        // portUsage
        const pctA = a.totalPorts > 0 ? a.activePorts / a.totalPorts : 0;
        const pctB = b.totalPorts > 0 ? b.activePorts / b.totalPorts : 0;
        if (pctA !== pctB) return (pctA - pctB) * dir;
        return naturalCodeCompare();
      })
    : filteredBoxes;

  // Pagination Logic
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  const totalPages = Math.max(1, Math.ceil(sortedBoxes.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, sortedBoxes.length);
  const paginatedBoxes = sortedBoxes.slice(startIndex, endIndex);

  const paginationItems: (number | "ellipsis")[] = (() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const items: (number | "ellipsis")[] = [1];
    if (safeCurrentPage > 3) items.push("ellipsis");
    const start = Math.max(2, safeCurrentPage - 1);
    const end = Math.min(totalPages - 1, safeCurrentPage + 1);
    for (let p = start; p <= end; p++) items.push(p);
    if (safeCurrentPage < totalPages - 2) items.push("ellipsis");
    items.push(totalPages);
    return items;
  })();

  // Bulk Selection Helpers (keep IDs synced with existing boxes)
  const validSelectedIds = selectedRowIds.filter((id) =>
    boxes.some((b) => b.id === id),
  );
  const selectedBoxesList = boxes.filter((b) =>
    validSelectedIds.includes(b.id),
  );
  const isAllOnPageSelected =
    paginatedBoxes.length > 0 &&
    paginatedBoxes.every((b) => validSelectedIds.includes(b.id));

  const toggleRowSelection = (boxId: string) => {
    setSelectedRowIds((prev) =>
      prev.includes(boxId)
        ? prev.filter((id) => id !== boxId)
        : [...prev, boxId],
    );
  };

  const toggleSelectAllOnPage = () => {
    const pageIds = paginatedBoxes.map((b) => b.id);
    if (isAllOnPageSelected) {
      setSelectedRowIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedRowIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const selectAllFiltered = () => {
    setSelectedRowIds(sortedBoxes.map((b) => b.id));
  };

  const clearRowSelection = () => {
    setSelectedRowIds([]);
  };

  const handleBatchPrintSelected = () => {
    if (selectedBoxesList.length === 0) return;
    const codesParam = selectedBoxesList.map((b) => b.code).join(",");
    router.push(
      `/admin/qr-print?codes=${encodeURIComponent(codesParam)}` as any,
    );
  };

  const handleExportCsv = (targetBoxes: DistributionBox[]) => {
    if (targetBoxes.length === 0) {
      showToast({
        title: "Nothing to Export",
        description: "No distribution boxes match the current selection or filter.",
        category: "INFO",
      });
      return;
    }

    const escapeCsv = (val: string | number | undefined | null) => {
      const str = String(val ?? "");
      if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      "Box Code",
      "Category",
      "Feeder Parent",
      "Site Name",
      "Street Address",
      "Mounting Type",
      "Status",
      "Active Ports",
      "Total Ports",
      "Port Usage (%)",
      "Latitude",
      "Longitude",
      "QR Token",
      "Notes",
    ];

    const rows = targetBoxes.map((box) => {
      const usagePct =
        box.totalPorts > 0
          ? Math.min(100, Math.round((box.activePorts / box.totalPorts) * 100))
          : 0;
      return [
        box.code,
        box.category === "MAIN_BOX" ? "Main Distribution Box" : "Sub-Distribution Box",
        box.parentCode || "",
        box.siteName,
        box.address,
        box.mountingType || "Utility Pole",
        box.status,
        box.activePorts,
        box.totalPorts,
        `${usagePct}%`,
        Number(box.latitude).toFixed(6),
        Number(box.longitude).toFixed(6),
        box.qrToken,
        box.notes || "",
      ]
        .map(escapeCsv)
        .join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\r\n");
    const today = new Date().toISOString().slice(0, 10);
    const filename = `distribution-boxes-${today}.csv`;

    if (isWeb && typeof document !== "undefined") {
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    showToast({
      title: "Inventory CSV Exported",
      description: `Downloaded ${targetBoxes.length} box record${targetBoxes.length === 1 ? "" : "s"} (${filename}).`,
      category: "INFO",
    });
  };

  const getStatusBadge = (status: DistributionBox["status"]) => {
    switch (status) {
      case "ACTIVE":
        return {
          bg: "bg-[#AEAC78]/30 border border-[#AEAC78]/80",
          dot: "bg-[#AEAC78]",
          text: "text-[#2d3416]",
          label: "Tagged & Active",
        };
      case "NEEDS_TAG":
        return {
          bg: "bg-amber-50 border border-amber-200",
          dot: "bg-amber-500",
          text: "text-amber-800",
          label: "Needs QR Tag",
        };
      case "ISSUE":
        return {
          bg: "bg-rose-50 border border-rose-200",
          dot: "bg-rose-500",
          text: "text-rose-700",
          label: "Hardware Alarm",
        };
    }
  };

  const handleRegisterBox = async () => {
    if (isSubmittingBox) return;
    setConfirmDiscardRegister(false);
    setFormSubmitError(null);

    const errors: RegisterFormErrors = {};
    const cleanCode = newCode.trim().toUpperCase();
    const cleanSite = newSiteName.trim();
    const cleanAddress = newAddress.trim();

    if (!cleanCode) {
      errors.code = "Box Code is required (e.g. DB-SB-01).";
    } else {
      const duplicate = getDuplicateBoxByCode(cleanCode);
      if (duplicate) {
        errors.code = `Code "${cleanCode}" is already used by ${duplicate.siteName || "another box"}.`;
      }
    }

    if (newCategory === "SUB_BOX" && !newParentCode.trim()) {
      errors.parentCode = "Select a Main Feeder Box for this sub-box.";
    }

    if (!cleanSite) {
      errors.siteName = "Site Name is required.";
    }

    if (!cleanAddress) {
      errors.address = "Street Address is required.";
    }

    const parsedLat = parseFloat(newLatitude);
    let parsedLng = parseFloat(newLongitude);
    if (parsedLng >= 20 && parsedLng <= 35) {
      // Auto-correct missing leading 1 for Philippine longitude (e.g. 24.2611 -> 124.2611)
      parsedLng += 100;
    }

    if (
      !newLatitude.trim() ||
      !newLongitude.trim() ||
      isNaN(parsedLat) ||
      isNaN(parsedLng)
    ) {
      errors.coordinates =
        "Valid Latitude and Longitude are required. Use Lookup from Address or enter manually.";
    } else if (
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      errors.coordinates =
        "Coordinates out of WGS84 bounds (Lat: -90 to 90, Lng: -180 to 180).";
    }

    if (!hasOpticalEquipmentSelected) {
      errors.equipment =
        "Select at least one optical fiber item (e.g. PLC/FBT Splitter) to configure ports.";
    }

    const targetTotalPorts = parseInt(newPorts, 10);
    if (!newPorts.trim() || isNaN(targetTotalPorts) || targetTotalPorts <= 0) {
      errors.ports = "Choose a total port capacity.";
    } else if (editingBox && editingBox.clients.length > 0) {
      const highestOccupiedPort = Math.max(
        0,
        ...editingBox.clients.map((c) => extractPortNumber(c.port)),
      );
      if (targetTotalPorts < highestOccupiedPort) {
        errors.ports = `Cannot reduce below ${highestOccupiedPort} ports (Port ${highestOccupiedPort} is occupied).`;
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});

    const constructedEquipment =
      newSelectedEquipment.length > 0
        ? newSelectedEquipment.map((eqName, idx) => {
            const matched = STANDARD_HARDWARE_CATALOG.find(
              (c) => c.name === eqName,
            );
            return {
              id: `eq-${Date.now()}-${idx}`,
              catalogId: matched?.id,
              name: eqName,
              type: matched?.type || "Equipment",
              status: "OPERATIONAL" as const,
            };
          })
        : [];

    const trimmedNotes = newNotes.trim();
    const resolvedNotes = trimmedNotes
      ? trimmedNotes
      : newSelectedEquipment.length > 0
        ? `Installed Hardware: ${newSelectedEquipment.join(", ")}`
        : "Standard distribution enclosure. QR tag pending physical dispatch.";

    const payload = {
      code: cleanCode,
      category: newCategory,
      parentCode: newCategory === "SUB_BOX" ? newParentCode : null,
      siteName: cleanSite,
      address: cleanAddress,
      mountingType: newMountingType,
      poleNumber: null,
      latitude: parsedLat,
      longitude: parsedLng,
      status: editingBox ? editingBox.status : "NEEDS_TAG",
      totalPorts: targetTotalPorts,
      notes: resolvedNotes,
      equipment: constructedEquipment,
      clients: editingBox ? editingBox.clients : [],
    };

    setIsSubmittingBox(true);

    if (editingBox) {
      try {
        const res = await boxService.update(editingBox.id, payload);
        if (res.success) {
          const updatedBox: DistributionBox = {
            ...editingBox,
            code: payload.code,
            category: payload.category,
            parentCode:
              payload.category === "SUB_BOX"
                ? payload.parentCode || undefined
                : undefined,
            siteName: payload.siteName,
            address: payload.address,
            mountingType: payload.mountingType,
            latitude: payload.latitude,
            longitude: payload.longitude,
            totalPorts: payload.totalPorts,
            equipment: constructedEquipment,
            notes: payload.notes,
          };

          setBoxes((prev) =>
            prev.map((b) => (b.id === editingBox.id ? updatedBox : b)),
          );
          if (selectedBoxForDetails?.id === editingBox.id) {
            setSelectedBoxForDetails(updatedBox);
          }
          closeRegisterModalImmediately();
        } else {
          setFormSubmitError(
            res.message || "Failed to update distribution box.",
          );
        }
      } catch (err: any) {
        setFormSubmitError(
          err.message || "Failed to update distribution box.",
        );
      } finally {
        setIsSubmittingBox(false);
      }
      return;
    }

    try {
      const res = await boxService.create(payload);
      if (res.success && res.box) {
        const savedBox: DistributionBox = {
          id: res.box.id,
          code: res.box.code,
          category: res.box.category,
          parentCode: res.box.parentCode || res.box.parent_code,
          siteName: res.box.siteName || res.box.site_name,
          address: res.box.address,
          mountingType:
            res.box.mountingType || res.box.mounting_type || "Utility Pole",
          poleNumber: res.box.poleNumber || res.box.pole_number || "",
          latitude: Number(res.box.latitude) || parsedLat,
          longitude: Number(res.box.longitude) || parsedLng,
          status: res.box.status || "NEEDS_TAG",
          totalPorts: res.box.totalPorts || res.box.total_ports || targetTotalPorts,
          activePorts: 0,
          equipment: constructedEquipment,
          clients: [],
          qrToken:
            res.box.qrToken || res.box.qr_token || `ScanOps-Box-${res.box.code}`,
          lastScanned: "Never (New Registration)",
          notes: res.box.notes || resolvedNotes,
        };

        setBoxes((prev) => [savedBox, ...prev]);
        closeRegisterModalImmediately();

        // Reset Form
        setNewCode("");
        setNewSiteName("");
        setNewAddress("");
        setNewMountingType("Utility Pole");
        setNewNotes("");
        setNewPorts("");
        setNewSelectedEquipment([]);
        setCustomEquipmentInput("");
        setNewLatitude("");
        setNewLongitude("");
        setGeocodingStatus(null);
        setIsGeocoding(false);
        setParentAutoMatchedInfo(null);
        setHasManuallyPickedParent(false);

        // Open QR print preview for the newly added box immediately
        setSelectedBoxForQR(savedBox);
      } else {
        setFormSubmitError(res.message || "Failed to register box.");
      }
    } catch (err: any) {
      setFormSubmitError(err.message || "Failed to register box.");
    } finally {
      setIsSubmittingBox(false);
    }
  };

  const totalBoxes = boxes.length;
  const mainBoxesCount = boxes.filter((b) => b.category === "MAIN_BOX").length;
  const subBoxesCount = boxes.filter((b) => b.category === "SUB_BOX").length;
  const taggedBoxesCount = boxes.filter((b) => b.status === "ACTIVE").length;
  const taggedPercentage =
    totalBoxes > 0 ? ((taggedBoxesCount / totalBoxes) * 100).toFixed(1) : "0";
  const pendingTagCount = boxes.filter((b) => b.status === "NEEDS_TAG").length;
  const issuesCount = boxes.filter((b) => b.status === "ISSUE").length;

  return (
    <SafeAreaView className="flex-1 bg-[#f0f3f6]">
      <StatusBar style="dark" />
      <View className="flex-1 flex-row h-full">
        {/* Responsive Collapsible Sidebar */}
        {isWeb && (
          <SidebarNavigation
            activeRoute="/admin/box-management"
            collapsed={isSidebarCollapsed}
            onToggleCollapse={toggleSidebarCollapse}
            className="hidden md:flex"
            badgeCounts={{
              boxes: boxes.length > 0 ? boxes.length : undefined,
              newQr:
                boxes.filter((b) => b.status === "NEEDS_TAG").length > 0
                  ? `${boxes.filter((b) => b.status === "NEEDS_TAG").length} New`
                  : undefined,
              logs:
                boxes.filter((b) => b.status === "ISSUE").length > 0
                  ? String(boxes.filter((b) => b.status === "ISSUE").length)
                  : undefined,
            }}
          />
        )}

        {/* Main Box Management Canvas */}
        <View className="flex-1 flex-col h-full overflow-hidden">
          <ScrollView
            showsVerticalScrollIndicator={true}
            className="flex-1 p-4 md:p-6"
            contentContainerStyle={{ paddingBottom: 40 }}
          >
            {/* Top Page Header */}
            <View className="flex-col md:flex-row md:items-center justify-between pb-5 border-b border-slate-200/80 gap-4 mb-5">
              <View>
                <View className="flex-row items-center">
                  <View className="w-9 h-9 rounded-2xl bg-[#4d6029]/10 items-center justify-center mr-3">
                    <MaterialCommunityIcons
                      name="server-network"
                      size={20}
                      color="#4d6029"
                    />
                  </View>
                  <Text className="text-2xl font-poppins-bold text-[#0f172a]">
                    Distribution Box Management
                  </Text>
                </View>
                <Text className="text-xs font-poppins text-[#64748b] mt-1 ml-12">
                  Configure hardware enclosures, track port capacities, and
                  generate 50x50mm QR code stickers.
                </Text>
              </View>

              {/* Top Action Buttons */}
              <View className="flex-row items-center flex-wrap gap-2">
                <TouchableOpacity
                  onPress={() => fetchBoxes()}
                  disabled={loading}
                  className="bg-white border border-slate-200/80 px-3.5 py-2.5 rounded-2xl flex-row items-center shadow-sm"
                  activeOpacity={0.8}
                  accessibilityLabel="Refresh Box Data"
                >
                  {loading ? (
                    <ActivityIndicator size="small" color="#475569" />
                  ) : (
                    <Ionicons
                      name="refresh-outline"
                      size={16}
                      color="#475569"
                    />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => handleExportCsv(sortedBoxes)}
                  disabled={sortedBoxes.length === 0}
                  className={`bg-white border border-slate-200/80 px-3.5 py-2.5 rounded-2xl flex-row items-center shadow-sm ${
                    sortedBoxes.length === 0 ? "opacity-50" : ""
                  }`}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="download-outline"
                    size={16}
                    color="#475569"
                  />
                  <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                    Export CSV
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => router.push("/admin/dashboard")}
                  className="bg-white border border-slate-200/80 px-4 py-2.5 rounded-2xl flex-row items-center shadow-sm"
                  activeOpacity={0.8}
                >
                  <Ionicons name="map-outline" size={16} color="#475569" />
                  <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                    View Map
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleOpenRegisterModal}
                  className="bg-[#4d6029] px-5 py-2.5 rounded-2xl flex-row items-center shadow-md shadow-[#4d6029]/25"
                  activeOpacity={0.85}
                >
                  <Ionicons name="add-circle" size={18} color="#ffffff" />
                  <Text className="text-xs font-poppins-bold text-white ml-1.5">
                    + Register New Box
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* 1. TOP ROW OF 4 INTERACTIVE SUMMARY METRIC CARDS */}
            <View className="flex-row flex-wrap -mx-2 mb-5">
              {/* Card 1: Total Enclosures */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  onPress={() => handleKpiCardFilter("ALL")}
                  activeOpacity={0.8}
                  className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
                    activeFilter === "ALL"
                      ? "bg-[#4d6029]/[0.04] border-2 border-[#4d6029]"
                      : "bg-white border border-slate-200/80 hover:border-slate-300"
                  }`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Total Distribution Boxes
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-slate-100 items-center justify-center border border-slate-200/60">
                      <MaterialCommunityIcons
                        name="server"
                        size={16}
                        color="#475569"
                      />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {totalBoxes}
                    </Text>
                    <View className="bg-slate-100 px-2 py-0.5 rounded-full">
                      <Text className="text-[10px] font-poppins-bold text-[#475569]">
                        {mainBoxesCount} Main · {subBoxesCount} Sub
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-poppins text-[#94a3b8]">
                      Active Enclosures in Network
                    </Text>
                    {activeFilter === "ALL" && (
                      <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                        Showing All
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              </View>

              {/* Card 2: Tagged Boxes */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  onPress={() => handleKpiCardFilter("ACTIVE")}
                  activeOpacity={0.8}
                  className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
                    activeFilter === "ACTIVE"
                      ? "bg-emerald-50/70 border-2 border-emerald-600"
                      : "bg-white border-2 border-emerald-500/30 hover:border-emerald-500/60"
                  }`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Tagged Boxes
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-emerald-50 items-center justify-center border border-emerald-200">
                      <MaterialCommunityIcons
                        name="tag-check-outline"
                        size={16}
                        color="#059669"
                      />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {taggedBoxesCount}
                    </Text>
                    <View className="bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      <Text className="text-[10px] font-poppins-bold text-emerald-700">
                        {taggedPercentage}% Verified
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-poppins text-[#94a3b8]">
                      {taggedBoxesCount} of {totalBoxes} physically tagged
                    </Text>
                    {activeFilter === "ACTIVE" && (
                      <Text className="text-[10px] font-poppins-bold text-emerald-700">
                        Filtered
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              </View>

              {/* Card 3: Pending QR Tags */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  onPress={() => handleKpiCardFilter("NEEDS_TAG")}
                  activeOpacity={0.8}
                  className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
                    activeFilter === "NEEDS_TAG"
                      ? "bg-amber-50/80 border-2 border-amber-500"
                      : "bg-white border-2 border-amber-500/30 hover:border-amber-500/60"
                  }`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Pending QR Stickers
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-amber-50 items-center justify-center border border-amber-200">
                      <MaterialCommunityIcons
                        name="qrcode-scan"
                        size={16}
                        color="#d97706"
                      />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {pendingTagCount}
                    </Text>
                    <View className="bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                      <Text className="text-[10px] font-poppins-bold text-amber-700">
                        Needs Dispatch
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-poppins text-[#94a3b8]">
                      Awaiting physical QR label
                    </Text>
                    {activeFilter === "NEEDS_TAG" && (
                      <Text className="text-[10px] font-poppins-bold text-amber-700">
                        Filtered
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              </View>

              {/* Card 4: Hardware Alarms */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  onPress={() => handleKpiCardFilter("ISSUE")}
                  activeOpacity={0.8}
                  className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
                    activeFilter === "ISSUE"
                      ? "bg-rose-50/80 border-2 border-rose-500"
                      : "bg-white border-2 border-rose-500/30 hover:border-rose-500/60"
                  }`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Alarms & Faults
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-rose-50 items-center justify-center border border-rose-200">
                      <Ionicons name="alert" size={16} color="#dc2626" />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {issuesCount}
                    </Text>
                    <View className="bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                      <Text className="text-[10px] font-poppins-bold text-rose-700">
                        Hardware Alarms
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-poppins text-[#94a3b8]">
                      {issuesCount > 0
                        ? `${issuesCount} enclosures need inspection`
                        : "All systems operational"}
                    </Text>
                    {activeFilter === "ISSUE" && (
                      <Text className="text-[10px] font-poppins-bold text-rose-700">
                        Filtered
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              </View>
            </View>

            {/* 2. SEARCH & FILTER CONTROLS BAR */}
            <View
              className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm mb-5 flex-col md:flex-row md:items-center justify-between gap-3"
              style={{ zIndex: isFeederFilterOpen ? 60 : 5 }}
            >
              {/* Search Bar Input */}
              <View className="flex-1 flex-row items-center bg-[#f8fafc] border border-slate-200/80 rounded-2xl px-3.5 py-2.5">
                <Ionicons name="search" size={17} color="#64748b" />
                <TextInput
                  placeholder="Search by code, feeder, site name, or equipment..."
                  placeholderTextColor="#94a3b8"
                  value={searchQuery}
                  onChangeText={(text) => {
                    setSearchQuery(text);
                    setCurrentPage(1);
                  }}
                  className="flex-1 ml-2.5 text-xs font-poppins-medium text-[#0f172a]"
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity
                    onPress={() => {
                      setSearchQuery("");
                      setCurrentPage(1);
                    }}
                  >
                    <Ionicons name="close-circle" size={16} color="#94a3b8" />
                  </TouchableOpacity>
                )}
              </View>

              {/* Filter Tabs + Feeder Hierarchy Picker */}
              <View className="flex-row items-center flex-wrap gap-1.5">
                {[
                  { id: "ALL", label: `All (${boxes.length})` },
                  { id: "MAIN_BOX", label: `Main (${mainBoxesCount})` },
                  { id: "SUB_BOX", label: `Sub (${subBoxesCount})` },
                  {
                    id: "ACTIVE",
                    label: `Active (${taggedBoxesCount})`,
                  },
                  { id: "NEEDS_TAG", label: `Needs Tag (${pendingTagCount})` },
                  { id: "ISSUE", label: `Issues (${issuesCount})` },
                ].map((filter) => (
                  <TouchableOpacity
                    key={filter.id}
                    onPress={() => {
                      setActiveFilter(filter.id as CategoryFilter);
                      setCurrentPage(1);
                    }}
                    activeOpacity={0.8}
                    className={`px-3 py-1.5 rounded-xl border ${
                      activeFilter === filter.id
                        ? "bg-[#4d6029] border-[#4d6029]"
                        : "bg-white border-slate-200/80 hover:bg-slate-50"
                    }`}
                  >
                    <Text
                      className={`text-xs font-poppins-bold ${
                        activeFilter === filter.id
                          ? "text-white"
                          : "text-[#475569]"
                      }`}
                    >
                      {filter.label}
                    </Text>
                  </TouchableOpacity>
                ))}

                {/* Main Feeder Hierarchy Filter */}
                {mainFeederBoxes.length > 0 && (
                  <View
                    className="relative"
                    style={{ zIndex: isFeederFilterOpen ? 80 : 10 }}
                  >
                    <TouchableOpacity
                      onPress={() => setIsFeederFilterOpen(!isFeederFilterOpen)}
                      activeOpacity={0.8}
                      className={`px-3 py-1.5 rounded-xl border flex-row items-center ${
                        selectedFeederFilter !== "ALL"
                          ? "bg-sky-600 border-sky-600"
                          : "bg-slate-50 border-slate-200/90 hover:bg-slate-100"
                      }`}
                    >
                      <Ionicons
                        name="git-branch-outline"
                        size={12}
                        color={
                          selectedFeederFilter !== "ALL" ? "#ffffff" : "#475569"
                        }
                      />
                      <Text
                        className={`text-xs font-poppins-bold ml-1.5 ${
                          selectedFeederFilter !== "ALL"
                            ? "text-white"
                            : "text-[#475569]"
                        }`}
                      >
                        {selectedFeederFilter === "ALL"
                          ? "Feeder: All"
                          : `Feeder: ${selectedFeederFilter}`}
                      </Text>
                      {selectedFeederFilter !== "ALL" ? (
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation();
                            setSelectedFeederFilter("ALL");
                            setIsFeederFilterOpen(false);
                            setCurrentPage(1);
                          }}
                          className="ml-1.5"
                          accessibilityLabel="Clear feeder filter"
                        >
                          <Ionicons
                            name="close-circle"
                            size={14}
                            color="#ffffff"
                          />
                        </TouchableOpacity>
                      ) : (
                        <Ionicons
                          name={
                            isFeederFilterOpen ? "chevron-up" : "chevron-down"
                          }
                          size={12}
                          color="#64748b"
                          style={{ marginLeft: 4 }}
                        />
                      )}
                    </TouchableOpacity>

                    {isFeederFilterOpen && (
                      <View
                        className="bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden min-w-[220px]"
                        style={{
                          position: "absolute",
                          top: "100%",
                          right: 0,
                          marginTop: 6,
                          zIndex: 999,
                        }}
                      >
                        <TouchableOpacity
                          onPress={() => {
                            setSelectedFeederFilter("ALL");
                            setIsFeederFilterOpen(false);
                            setCurrentPage(1);
                          }}
                          className="px-3.5 py-2.5 flex-row items-center justify-between border-b border-slate-100 hover:bg-slate-50"
                        >
                          <Text className="text-xs font-poppins-bold text-[#0f172a]">
                            All Main Feeders
                          </Text>
                          {selectedFeederFilter === "ALL" && (
                            <Ionicons
                              name="checkmark"
                              size={14}
                              color="#4d6029"
                            />
                          )}
                        </TouchableOpacity>
                        {mainFeederBoxes.map((mb) => {
                          const childCount = boxes.filter(
                            (b) =>
                              b.category === "SUB_BOX" &&
                              b.parentCode?.trim().toUpperCase() ===
                                mb.code.trim().toUpperCase(),
                          ).length;
                          const isSelected = selectedFeederFilter === mb.code;
                          return (
                            <TouchableOpacity
                              key={mb.id}
                              onPress={() => handleFilterByFeeder(mb.code)}
                              className="px-3.5 py-2.5 flex-row items-center justify-between border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                            >
                              <View className="flex-1 mr-2">
                                <Text className="text-xs font-poppins-bold text-[#0f172a]">
                                  {mb.code}{" "}
                                  <Text className="text-[10px] font-poppins text-[#64748b]">
                                    ({childCount} sub)
                                  </Text>
                                </Text>
                                <Text
                                  className="text-[10px] font-poppins text-[#64748b]"
                                  numberOfLines={1}
                                >
                                  {mb.siteName}
                                </Text>
                              </View>
                              {isSelected && (
                                <Ionicons
                                  name="checkmark"
                                  size={14}
                                  color="#4d6029"
                                />
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}
              </View>
            </View>

            {/* API Refresh Error Banner (when stale boxes are still visible) */}
            {loadError && boxes.length > 0 && (
              <View className="mb-4 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 flex-row items-center justify-between gap-3">
                <View className="flex-row items-center flex-1">
                  <Ionicons name="alert-circle" size={18} color="#dc2626" />
                  <View className="ml-2.5 flex-1">
                    <Text className="text-xs font-poppins-bold text-rose-800">
                      Unable to refresh distribution boxes
                    </Text>
                    <Text className="text-[11px] font-poppins text-rose-700">
                      {loadError} Showing previously loaded records.
                    </Text>
                  </View>
                </View>
                <View className="flex-row items-center gap-2">
                  <TouchableOpacity
                    onPress={() => fetchBoxes()}
                    className="bg-rose-600 px-3 py-1.5 rounded-xl"
                    activeOpacity={0.8}
                  >
                    <Text className="text-[11px] font-poppins-bold text-white">
                      Retry
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setLoadError(null)}
                    className="p-1 rounded-lg"
                    accessibilityLabel="Dismiss error"
                  >
                    <Ionicons name="close" size={16} color="#9f1239" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* 3. DISTRIBUTION BOXES INVENTORY DATA TABLE */}
            <View className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden mb-6">
              {/* Table Header Summary Strip */}
              <View className="px-6 py-4 border-b border-slate-100 flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white">
                <View className="flex-row items-center flex-wrap gap-2">
                  <Text className="text-sm font-poppins-bold text-[#0f172a]">
                    Distribution Enclosure Inventory
                  </Text>
                  <View className="bg-slate-100 px-2.5 py-0.5 rounded-full">
                    <Text className="text-[11px] font-poppins-bold text-[#475569]">
                      {sortedBoxes.length} Records
                    </Text>
                  </View>
                  {sortField && (
                    <TouchableOpacity
                      onPress={() => setSortField(null)}
                      className="bg-[#4d6029]/10 border border-[#4d6029]/25 px-2.5 py-0.5 rounded-full flex-row items-center"
                    >
                      <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                        Sorted:{" "}
                        {sortField === "portUsage"
                          ? "Port Usage"
                          : sortField === "siteName"
                            ? "Site Name"
                            : sortField === "status"
                              ? "Status"
                              : "Box Code"}{" "}
                        ({sortDirection === "asc" ? "↑" : "↓"})
                      </Text>
                      <Ionicons
                        name="close"
                        size={11}
                        color="#4d6029"
                        style={{ marginLeft: 4 }}
                      />
                    </TouchableOpacity>
                  )}
                </View>
                <Text className="text-xs font-poppins text-[#94a3b8]">
                  Click column headers to sort · Check rows for batch QR print or CSV export
                </Text>
              </View>

              {/* Bulk Selection Action Bar */}
              {validSelectedIds.length > 0 && (
                <View className="px-6 py-3 bg-[#4d6029]/[0.07] border-b border-[#4d6029]/20 flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <View className="flex-row items-center flex-wrap gap-2">
                    <View className="bg-[#4d6029] px-2.5 py-0.5 rounded-full">
                      <Text className="text-[11px] font-poppins-bold text-white">
                        {validSelectedIds.length} Selected
                      </Text>
                    </View>
                    {validSelectedIds.length < sortedBoxes.length && (
                      <TouchableOpacity onPress={selectAllFiltered}>
                        <Text className="text-xs font-poppins-bold text-[#4d6029]">
                          Select all {sortedBoxes.length} filtered
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity onPress={clearRowSelection}>
                      <Text className="text-xs font-poppins-semibold text-[#64748b] hover:text-rose-600">
                        Clear
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View className="flex-row items-center flex-wrap gap-2">
                    <TouchableOpacity
                      onPress={handleBatchPrintSelected}
                      className="bg-[#4d6029] hover:bg-[#3f4f21] px-3.5 py-1.5 rounded-xl flex-row items-center shadow-xs"
                      activeOpacity={0.85}
                    >
                      <MaterialCommunityIcons
                        name="qrcode-scan"
                        size={13}
                        color="#ffffff"
                      />
                      <Text className="text-xs font-poppins-bold text-white ml-1.5">
                        Print {validSelectedIds.length} QR Sticker
                        {validSelectedIds.length === 1 ? "" : "s"}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleExportCsv(selectedBoxesList)}
                      className="bg-white border border-slate-200 hover:bg-slate-50 px-3.5 py-1.5 rounded-xl flex-row items-center"
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="download-outline"
                        size={13}
                        color="#334155"
                      />
                      <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                        Export Selected CSV
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Responsive Horizontal Scroll Container */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="w-full"
                contentContainerStyle={{ minWidth: "100%", flexGrow: 1 }}
              >
                <View className="w-full flex-1 min-w-[1110px]">
                  {/* Table Column Header (Aligned widths + Sortable triggers) */}
                  <View className="flex-row bg-[#f8fafc] border-b border-slate-200/80 px-6 py-3.5 items-center w-full">
                    {/* Select All Checkbox */}
                    <View className="w-[38px] min-w-[38px] pr-2 items-start justify-center">
                      <TouchableOpacity
                        onPress={toggleSelectAllOnPage}
                        disabled={paginatedBoxes.length === 0}
                        accessibilityLabel="Select all boxes on current page"
                        className={`w-4 h-4 rounded border items-center justify-center ${
                          isAllOnPageSelected
                            ? "bg-[#4d6029] border-[#4d6029]"
                            : "bg-white border-slate-300"
                        }`}
                      >
                        {isAllOnPageSelected && (
                          <Ionicons name="checkmark" size={11} color="#ffffff" />
                        )}
                      </TouchableOpacity>
                    </View>

                    {/* 1. Sortable Box Code */}
                    <TouchableOpacity
                      onPress={() => handleSortColumn("code")}
                      className="flex-[1.4] min-w-[155px] pr-2 flex-row items-center"
                      activeOpacity={0.7}
                    >
                      <Text
                        className={`text-[11px] font-poppins-bold uppercase tracking-wider ${
                          sortField === "code"
                            ? "text-[#4d6029]"
                            : "text-[#64748b]"
                        }`}
                      >
                        Box Code
                      </Text>
                      <Ionicons
                        name={
                          sortField === "code"
                            ? sortDirection === "asc"
                              ? "arrow-up"
                              : "arrow-down"
                            : "swap-vertical-outline"
                        }
                        size={12}
                        color={sortField === "code" ? "#4d6029" : "#94a3b8"}
                        style={{ marginLeft: 4 }}
                      />
                    </TouchableOpacity>

                    {/* 2. Sortable Site Location */}
                    <TouchableOpacity
                      onPress={() => handleSortColumn("siteName")}
                      className="flex-[2.2] min-w-[220px] pr-3 flex-row items-center"
                      activeOpacity={0.7}
                    >
                      <Text
                        className={`text-[11px] font-poppins-bold uppercase tracking-wider ${
                          sortField === "siteName"
                            ? "text-[#4d6029]"
                            : "text-[#64748b]"
                        }`}
                      >
                        Site Location & Address
                      </Text>
                      <Ionicons
                        name={
                          sortField === "siteName"
                            ? sortDirection === "asc"
                              ? "arrow-up"
                              : "arrow-down"
                            : "swap-vertical-outline"
                        }
                        size={12}
                        color={sortField === "siteName" ? "#4d6029" : "#94a3b8"}
                        style={{ marginLeft: 4 }}
                      />
                    </TouchableOpacity>

                    {/* 3. Sortable Status */}
                    <TouchableOpacity
                      onPress={() => handleSortColumn("status")}
                      className="flex-[1.2] min-w-[130px] px-2 flex-row items-center justify-center"
                      activeOpacity={0.7}
                    >
                      <Text
                        className={`text-[11px] font-poppins-bold uppercase tracking-wider text-center ${
                          sortField === "status"
                            ? "text-[#4d6029]"
                            : "text-[#64748b]"
                        }`}
                      >
                        Status
                      </Text>
                      <Ionicons
                        name={
                          sortField === "status"
                            ? sortDirection === "asc"
                              ? "arrow-up"
                              : "arrow-down"
                            : "swap-vertical-outline"
                        }
                        size={12}
                        color={sortField === "status" ? "#4d6029" : "#94a3b8"}
                        style={{ marginLeft: 4 }}
                      />
                    </TouchableOpacity>

                    {/* 4. Mounting Type */}
                    <View className="flex-[1.4] min-w-[145px] px-2 items-center justify-center">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider text-center">
                        Mounting Type
                      </Text>
                    </View>

                    {/* 5. Sortable Port Usage */}
                    <TouchableOpacity
                      onPress={() => handleSortColumn("portUsage")}
                      className="flex-[1.2] min-w-[125px] pr-3 flex-row items-center"
                      activeOpacity={0.7}
                    >
                      <Text
                        className={`text-[11px] font-poppins-bold uppercase tracking-wider ${
                          sortField === "portUsage"
                            ? "text-[#4d6029]"
                            : "text-[#64748b]"
                        }`}
                      >
                        Port Usage
                      </Text>
                      <Ionicons
                        name={
                          sortField === "portUsage"
                            ? sortDirection === "asc"
                              ? "arrow-up"
                              : "arrow-down"
                            : "swap-vertical-outline"
                        }
                        size={12}
                        color={
                          sortField === "portUsage" ? "#4d6029" : "#94a3b8"
                        }
                        style={{ marginLeft: 4 }}
                      />
                    </TouchableOpacity>

                    {/* 6. GPS Coordinates */}
                    <View className="flex-[1.9] min-w-[195px] px-2 items-center justify-center">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider text-center">
                        GPS Coordinates
                      </Text>
                    </View>

                    {/* 7. Actions */}
                    <View className="w-[175px] min-w-[175px] text-right">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider text-right">
                        Actions
                      </Text>
                    </View>
                  </View>

                  {/* Table Body Rows (Paginated) */}
                  {loading ? (
                    <View className="py-16 items-center justify-center">
                      <ActivityIndicator size="large" color="#4d6029" />
                      <Text className="text-xs font-poppins-medium text-[#64748b] mt-3">
                        Loading distribution enclosures...
                      </Text>
                    </View>
                  ) : loadError && boxes.length === 0 ? (
                    <View className="py-16 items-center justify-center px-4">
                      <View className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 items-center justify-center mb-3">
                        <Ionicons
                          name="cloud-offline-outline"
                          size={24}
                          color="#dc2626"
                        />
                      </View>
                      <Text className="text-sm font-poppins-bold text-[#0f172a]">
                        Failed to load distribution boxes
                      </Text>
                      <Text className="text-xs font-poppins text-[#64748b] text-center mt-1 max-w-md">
                        {loadError}
                      </Text>
                      <TouchableOpacity
                        onPress={() => fetchBoxes({ isInitialLoad: true })}
                        className="mt-4 bg-[#4d6029] px-4 py-2 rounded-xl flex-row items-center"
                        activeOpacity={0.85}
                      >
                        <Ionicons name="refresh" size={14} color="#ffffff" />
                        <Text className="text-xs font-poppins-bold text-white ml-1.5">
                          Retry Connection
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : paginatedBoxes.length === 0 ? (
                    <View className="py-16 items-center justify-center px-4">
                      <View className="w-12 h-12 rounded-2xl bg-slate-100 items-center justify-center mb-3">
                        <MaterialCommunityIcons
                          name="server-off"
                          size={24}
                          color="#94a3b8"
                        />
                      </View>
                      <Text className="text-sm font-poppins-bold text-[#0f172a]">
                        No distribution boxes found
                      </Text>
                      <Text className="text-xs font-poppins text-[#64748b] text-center mt-1 max-w-sm">
                        {searchQuery || selectedFeederFilter !== "ALL"
                          ? "No boxes match the current search or feeder filter. Try clearing your filters."
                          : "No enclosures registered yet. Click '+ Register New Box' above to register your first enclosure."}
                      </Text>
                    </View>
                  ) : (
                    paginatedBoxes.map((box, index) => {
                      const statusMeta = getStatusBadge(box.status);
                      const isRowSelected = validSelectedIds.includes(box.id);
                      const capacityPercent =
                        box.totalPorts > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (box.activePorts / box.totalPorts) * 100,
                              ),
                            )
                          : 0;

                      return (
                        <View
                          key={box.id}
                          className={`flex-row items-center px-6 py-4 border-b border-slate-100 hover:bg-slate-50 transition-colors w-full ${
                            isRowSelected
                              ? "bg-[#4d6029]/[0.05]"
                              : index % 2 === 1
                                ? "bg-[#fafbfc]"
                                : "bg-white"
                          }`}
                        >
                          {/* Row Checkbox */}
                          <View className="w-[38px] min-w-[38px] pr-2 items-start justify-center">
                            <TouchableOpacity
                              onPress={() => toggleRowSelection(box.id)}
                              accessibilityLabel={`Select ${box.code}`}
                              className={`w-4 h-4 rounded border items-center justify-center ${
                                isRowSelected
                                  ? "bg-[#4d6029] border-[#4d6029]"
                                  : "bg-white border-slate-300"
                              }`}
                            >
                              {isRowSelected && (
                                <Ionicons
                                  name="checkmark"
                                  size={11}
                                  color="#ffffff"
                                />
                              )}
                            </TouchableOpacity>
                          </View>

                          {/* 1. Box Code (clickable to Inspect) & Clickable Feeder Tag */}
                          <View className="flex-[1.4] min-w-[155px] pr-2">
                            <View className="flex-row items-center">
                              <TouchableOpacity
                                onPress={() => {
                                  setSelectedBoxForDetails(box);
                                  setActiveDetailsTab("CLIENTS");
                                  setPendingRemoveClientPort(null);
                                  setClientMutationError(null);
                                }}
                                activeOpacity={0.8}
                                className="bg-[#0f172a] hover:bg-[#4d6029] px-2.5 py-1 rounded-lg flex-row items-center"
                                accessibilityLabel={`Inspect ${box.code}`}
                              >
                                <MaterialCommunityIcons
                                  name={
                                    box.category === "MAIN_BOX"
                                      ? "server"
                                      : "router-network"
                                  }
                                  size={12}
                                  color="#ffffff"
                                />
                                <Text className="text-xs font-poppins-bold text-white ml-1.5">
                                  {box.code}
                                </Text>
                              </TouchableOpacity>
                            </View>
                            <View className="mt-1 flex-row items-center flex-wrap">
                              <Text
                                className={`text-[10px] font-poppins-bold uppercase ${
                                  box.category === "MAIN_BOX"
                                    ? "text-[#4d6029]"
                                    : "text-sky-700"
                                }`}
                              >
                                {box.category === "MAIN_BOX"
                                  ? "Main Feeder"
                                  : "Sub-Box"}
                              </Text>
                              {box.parentCode && (
                                <TouchableOpacity
                                  onPress={() =>
                                    handleFilterByFeeder(box.parentCode!)
                                  }
                                  className="ml-1 px-1.5 py-0.2 rounded bg-slate-100 hover:bg-sky-50"
                                  accessibilityLabel={`Filter by feeder ${box.parentCode}`}
                                >
                                  <Text className="text-[10px] font-poppins-semibold text-[#475569]">
                                    ↳ {box.parentCode}
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>

                          {/* 2. Site Location & Address */}
                          <View className="flex-[2.2] min-w-[220px] pr-3">
                            <Text
                              className="text-xs font-poppins-bold text-[#0f172a]"
                              numberOfLines={1}
                            >
                              {box.siteName}
                            </Text>
                            <View className="flex-row items-center mt-0.5">
                              <Ionicons
                                name="location-outline"
                                size={11}
                                color="#64748b"
                              />
                              <Text
                                className="text-[11px] font-poppins text-[#64748b] ml-1 flex-1"
                                numberOfLines={1}
                              >
                                {box.address}
                              </Text>
                            </View>
                          </View>

                          {/* 3. Status Badge */}
                          <View className="flex-[1.2] min-w-[130px] px-2 items-center justify-center">
                            <View
                              className={`inline-flex self-center px-2.5 py-1 rounded-lg flex-row items-center ${statusMeta.bg}`}
                            >
                              <View
                                className={`w-1.5 h-1.5 rounded-full mr-1.5 ${statusMeta.dot}`}
                              />
                              <Text
                                className={`text-[10px] font-poppins-bold ${statusMeta.text}`}
                              >
                                {statusMeta.label}
                              </Text>
                            </View>
                          </View>

                          {/* 4. Mounting Type */}
                          <View className="flex-[1.4] min-w-[145px] px-2 items-center justify-center">
                            <View className="inline-flex self-center bg-slate-100/90 border border-slate-200/80 px-2.5 py-1 rounded-lg flex-row items-center">
                              <Ionicons
                                name={
                                  (box.mountingType || "Utility Pole") ===
                                  "Utility Pole"
                                    ? "git-commit-outline"
                                    : (box.mountingType || "Utility Pole") ===
                                        "Wall Mount"
                                      ? "business-outline"
                                      : "cube-outline"
                                }
                                size={12}
                                color="#4d6029"
                              />
                              <Text className="text-xs font-poppins-semibold text-[#0f172a] ml-1.5">
                                {box.mountingType || "Utility Pole"}
                              </Text>
                            </View>
                          </View>

                          {/* 5. Port Usage */}
                          <View className="flex-[1.2] min-w-[125px] pr-3">
                            <View className="flex-row items-baseline justify-between mb-1">
                              <Text className="text-xs font-poppins-bold text-[#0f172a]">
                                {box.activePorts}/{box.totalPorts}
                              </Text>
                              <Text className="text-[10px] font-poppins-bold text-[#64748b]">
                                {capacityPercent}%
                              </Text>
                            </View>
                            <View className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <View
                                className={`h-full rounded-full ${
                                  capacityPercent > 85
                                    ? "bg-amber-500"
                                    : "bg-[#4d6029]"
                                }`}
                                style={{ width: `${capacityPercent}%` }}
                              />
                            </View>
                          </View>

                          {/* 6. GPS Coordinates + 1-Click Copy */}
                          <View className="flex-[1.9] min-w-[195px] px-2 items-center justify-center">
                            <View className="flex-row items-center">
                              <Ionicons
                                name="navigate-outline"
                                size={12}
                                color="#4d6029"
                              />
                              <Text
                                className="text-xs font-mono font-poppins-bold text-[#0f172a] ml-1 text-center"
                                numberOfLines={1}
                              >
                                {box.latitude !== undefined &&
                                box.latitude !== null
                                  ? Number(box.latitude).toFixed(6)
                                  : "0.000000"}
                                ,{" "}
                                {box.longitude !== undefined &&
                                box.longitude !== null
                                  ? Number(box.longitude).toFixed(6)
                                  : "0.000000"}
                              </Text>
                            </View>
                            <TouchableOpacity
                              onPress={() => handleCopyRowCoords(box)}
                              className="mt-1 flex-row items-center px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200"
                              activeOpacity={0.75}
                            >
                              <Ionicons
                                name={
                                  copiedRowCoordsId === box.id
                                    ? "checkmark"
                                    : "copy-outline"
                                }
                                size={10}
                                color={
                                  copiedRowCoordsId === box.id
                                    ? "#16a34a"
                                    : "#64748b"
                                }
                              />
                              <Text
                                className={`text-[10px] font-poppins-semibold ml-1 ${
                                  copiedRowCoordsId === box.id
                                    ? "text-emerald-700"
                                    : "text-[#64748b]"
                                }`}
                              >
                                {copiedRowCoordsId === box.id
                                  ? "Copied!"
                                  : "Copy GPS"}
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {/* 7. Actions */}
                          <View className="w-[175px] min-w-[175px] flex-row items-center justify-end gap-1.5">
                            <TouchableOpacity
                              onPress={() => setSelectedBoxForQR(box)}
                              className="w-7 h-7 rounded-lg bg-[#4d6029]/10 hover:bg-[#4d6029]/20 border border-[#4d6029]/30 items-center justify-center"
                              accessibilityLabel="Print QR"
                            >
                              <MaterialCommunityIcons
                                name="qrcode-scan"
                                size={13}
                                color="#4d6029"
                              />
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => handleOpenEditBoxModal(box)}
                              className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 items-center justify-center"
                              accessibilityLabel={`Edit ${box.code}`}
                            >
                              <Ionicons
                                name="create-outline"
                                size={14}
                                color="#334155"
                              />
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => handleOpenDeleteBoxModal(box)}
                              className="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 items-center justify-center"
                              accessibilityLabel={`Delete ${box.code}`}
                            >
                              <Ionicons
                                name="trash-outline"
                                size={13}
                                color="#dc2626"
                              />
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => {
                                setSelectedBoxForDetails(box);
                                setActiveDetailsTab("CLIENTS");
                                setPendingRemoveClientPort(null);
                                setClientMutationError(null);
                              }}
                              className="bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 rounded-lg flex-row items-center shadow-xs"
                            >
                              <Ionicons
                                name="folder-open-outline"
                                size={11}
                                color="#ffffff"
                              />
                              <Text className="text-[10px] font-poppins-bold text-white ml-1">
                                Inspect
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>
              </ScrollView>

              {/* Table Pagination Footer */}
              <View className="px-6 py-4 border-t border-slate-100 flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                {/* Left: Summary text & rows per page */}
                <View className="flex-row items-center flex-wrap gap-3">
                  <Text className="text-xs font-poppins-medium text-[#64748b]">
                    Showing{" "}
                    <Text className="font-poppins-bold text-[#0f172a]">
                      {sortedBoxes.length === 0 ? 0 : startIndex + 1} -{" "}
                      {endIndex}
                    </Text>{" "}
                    of{" "}
                    <Text className="font-poppins-bold text-[#0f172a]">
                      {sortedBoxes.length}
                    </Text>{" "}
                    boxes · Page{" "}
                    <Text className="font-poppins-bold text-[#0f172a]">
                      {safeCurrentPage}
                    </Text>{" "}
                    of{" "}
                    <Text className="font-poppins-bold text-[#0f172a]">
                      {totalPages}
                    </Text>
                  </Text>

                  {/* Rows per page selector */}
                  <View className="flex-row items-center bg-slate-100 px-2 py-0.5 rounded-lg">
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mr-1.5">
                      Show:
                    </Text>
                    {[5, 10, 20].map((size) => (
                      <TouchableOpacity
                        key={size}
                        onPress={() => {
                          setPageSize(size);
                          setCurrentPage(1);
                        }}
                        className={`px-2 py-0.5 rounded-md ${
                          pageSize === size ? "bg-[#4d6029]" : "bg-transparent"
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-poppins-bold ${
                            pageSize === size ? "text-white" : "text-[#475569]"
                          }`}
                        >
                          {size}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Right: Previous / Page Pills / Next */}
                <View className="flex-row items-center flex-wrap gap-1">
                  {/* Previous Button */}
                  <TouchableOpacity
                    onPress={() =>
                      setCurrentPage((prev) => Math.max(prev - 1, 1))
                    }
                    disabled={safeCurrentPage === 1}
                    className={`px-3 py-1.5 rounded-xl border flex-row items-center ${
                      safeCurrentPage === 1
                        ? "bg-slate-50 border-slate-200 opacity-40"
                        : "bg-white border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <Ionicons name="chevron-back" size={12} color="#475569" />
                    <Text className="text-xs font-poppins-bold text-[#475569] ml-1">
                      Previous
                    </Text>
                  </TouchableOpacity>

                  {/* Clickable Page Number Pills */}
                  {paginationItems.map((item, idx) =>
                    item === "ellipsis" ? (
                      <Text
                        key={`ellipsis-${idx}`}
                        className="px-1.5 text-xs font-poppins-bold text-[#94a3b8]"
                      >
                        …
                      </Text>
                    ) : (
                      <TouchableOpacity
                        key={item}
                        onPress={() => setCurrentPage(item)}
                        className={`min-w-[30px] px-2 py-1.5 rounded-xl border items-center justify-center ${
                          safeCurrentPage === item
                            ? "bg-[#4d6029] border-[#4d6029]"
                            : "bg-white border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <Text
                          className={`text-xs font-poppins-bold ${
                            safeCurrentPage === item
                              ? "text-white"
                              : "text-[#475569]"
                          }`}
                        >
                          {item}
                        </Text>
                      </TouchableOpacity>
                    ),
                  )}

                  {/* Next Button */}
                  <TouchableOpacity
                    onPress={() =>
                      setCurrentPage((prev) => Math.min(prev + 1, totalPages))
                    }
                    disabled={
                      safeCurrentPage === totalPages || totalPages === 0
                    }
                    className={`px-3 py-1.5 rounded-xl border flex-row items-center ${
                      safeCurrentPage === totalPages || totalPages === 0
                        ? "bg-slate-50 border-slate-200 opacity-40"
                        : "bg-white border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <Text className="text-xs font-poppins-bold text-[#475569] mr-1">
                      Next
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={12}
                      color="#475569"
                    />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>

      {/* MODAL 1: DETAILED BOX INSPECTOR & PORT DIRECTORY */}
      {selectedBoxForDetails && (
        <Modal
          visible={!!selectedBoxForDetails}
          transparent
          animationType="fade"
          statusBarTranslucent={true}
          onRequestClose={() => {
            setSelectedBoxForDetails(null);
            setModalClientSearch("");
          }}
        >
          <View className="flex-1 bg-black/60 items-center justify-center p-4">
            <View className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] shadow-2xl border border-slate-100 overflow-hidden flex-col">
              {/* 1. Inspector Header Overview (Classification, Status, Location, Topology) */}
              <View className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 shrink-0">
                {/* Top Row: Badges & Close Button */}
                <View className="flex-row items-center justify-between mb-2">
                  <View className="flex-row items-center flex-wrap gap-2">
                    {/* Box Code */}
                    <View className="bg-[#0f172a] px-3 py-1 rounded-xl flex-row items-center shadow-xs">
                      <MaterialCommunityIcons
                        name={
                          selectedBoxForDetails.category === "MAIN_BOX"
                            ? "server"
                            : "router-network"
                        }
                        size={13}
                        color="#ffffff"
                      />
                      <Text className="text-xs font-poppins-bold text-white ml-1.5">
                        {selectedBoxForDetails.code}
                      </Text>
                    </View>

                    {/* Tier Classification Badge */}
                    <View
                      className={`px-2.5 py-1 rounded-xl flex-row items-center border ${
                        selectedBoxForDetails.category === "MAIN_BOX"
                          ? "bg-[#4d6029]/10 border-[#4d6029]/30"
                          : "bg-sky-50 border-sky-200"
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-poppins-bold uppercase ${
                          selectedBoxForDetails.category === "MAIN_BOX"
                            ? "text-[#4d6029]"
                            : "text-sky-700"
                        }`}
                      >
                        {selectedBoxForDetails.category === "MAIN_BOX"
                          ? "🏢 Main Distribution Box"
                          : "🔀 Sub-Distribution Box"}
                      </Text>
                    </View>

                    {/* Status Badge */}
                    <View
                      className={`px-2.5 py-1 rounded-xl flex-row items-center ${
                        getStatusBadge(selectedBoxForDetails.status).bg
                      }`}
                    >
                      <View
                        className={`w-1.5 h-1.5 rounded-full mr-1.5 ${
                          getStatusBadge(selectedBoxForDetails.status).dot
                        }`}
                      />
                      <Text
                        className={`text-[10px] font-poppins-bold ${
                          getStatusBadge(selectedBoxForDetails.status).text
                        }`}
                      >
                        {getStatusBadge(selectedBoxForDetails.status).label}
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    onPress={() => {
                      setSelectedBoxForDetails(null);
                      setModalClientSearch("");
                    }}
                    className="w-8 h-8 rounded-full bg-white border border-slate-200 items-center justify-center shadow-xs active:bg-slate-100"
                  >
                    <Ionicons name="close" size={17} color="#475569" />
                  </TouchableOpacity>
                </View>

                {/* Site Name */}
                <Text className="text-base sm:text-lg font-poppins-bold text-[#0f172a]">
                  {selectedBoxForDetails.siteName}
                </Text>

                {/* Location Bar */}
                <View className="flex-row items-center mt-1">
                  <Ionicons name="location" size={13} color="#4d6029" />
                  <Text
                    className="text-xs font-poppins-medium text-[#64748b] ml-1 flex-1"
                    numberOfLines={1}
                  >
                    {selectedBoxForDetails.address}
                  </Text>
                </View>
              </View>

              {/* 2. Tab Switcher (flexGrow: 0 prevents vertical expansion) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="border-b border-slate-100 bg-white shrink-0"
                style={{ flexGrow: 0 }}
                contentContainerStyle={{
                  paddingHorizontal: 20,
                  paddingTop: 8,
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <TouchableOpacity
                  onPress={() => setActiveDetailsTab("CLIENTS")}
                  className={`pb-2.5 mr-4 sm:mr-5 flex-row items-center border-b-2 ${
                    activeDetailsTab === "CLIENTS"
                      ? "border-[#4d6029]"
                      : "border-transparent"
                  }`}
                >
                  <Ionicons
                    name="people"
                    size={14}
                    color={
                      activeDetailsTab === "CLIENTS" ? "#4d6029" : "#64748b"
                    }
                  />
                  <Text
                    className={`text-xs font-poppins-bold ml-1.5 ${
                      activeDetailsTab === "CLIENTS"
                        ? "text-[#4d6029]"
                        : "text-[#64748b]"
                    }`}
                  >
                    Connected Clients ({selectedBoxForDetails.clients.length})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setActiveDetailsTab("EQUIPMENT")}
                  className={`pb-2.5 mr-4 sm:mr-5 flex-row items-center border-b-2 ${
                    activeDetailsTab === "EQUIPMENT"
                      ? "border-[#4d6029]"
                      : "border-transparent"
                  }`}
                >
                  <MaterialCommunityIcons
                    name="tools"
                    size={14}
                    color={
                      activeDetailsTab === "EQUIPMENT" ? "#4d6029" : "#64748b"
                    }
                  />
                  <Text
                    className={`text-xs font-poppins-bold ml-1.5 ${
                      activeDetailsTab === "EQUIPMENT"
                        ? "text-[#4d6029]"
                        : "text-[#64748b]"
                    }`}
                  >
                    Hardware & Equipment (
                    {selectedBoxForDetails.equipment.length})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setActiveDetailsTab("LOCATION")}
                  className={`pb-2.5 mr-4 sm:mr-5 flex-row items-center border-b-2 ${
                    activeDetailsTab === "LOCATION"
                      ? "border-[#4d6029]"
                      : "border-transparent"
                  }`}
                >
                  <Ionicons
                    name="location"
                    size={14}
                    color={
                      activeDetailsTab === "LOCATION" ? "#4d6029" : "#64748b"
                    }
                  />
                  <Text
                    className={`text-xs font-poppins-bold ml-1.5 ${
                      activeDetailsTab === "LOCATION"
                        ? "text-[#4d6029]"
                        : "text-[#64748b]"
                    }`}
                  >
                    Location & Specs
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    setLoadingBoxLogs(true);
                    setActiveDetailsTab("SCAN_LOGS");
                  }}
                  className={`pb-2.5 pr-2 flex-row items-center border-b-2 ${
                    activeDetailsTab === "SCAN_LOGS"
                      ? "border-[#4d6029]"
                      : "border-transparent"
                  }`}
                >
                  <Ionicons
                    name="scan"
                    size={14}
                    color={
                      activeDetailsTab === "SCAN_LOGS" ? "#4d6029" : "#64748b"
                    }
                  />
                  <Text
                    className={`text-xs font-poppins-bold ml-1.5 ${
                      activeDetailsTab === "SCAN_LOGS"
                        ? "text-[#4d6029]"
                        : "text-[#64748b]"
                    }`}
                  >
                    Scan Telemetry
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              {/* 3. Tab Content Body */}
              <ScrollView
                className="p-5 sm:p-6 flex-1"
                showsVerticalScrollIndicator={true}
                contentContainerStyle={{ paddingBottom: 24 }}
              >
                {activeDetailsTab === "CLIENTS" && (
                  <View>
                    {/* Capacity Summary & In-Modal Client Search Bar */}
                    <View className="mb-4 bg-slate-50 p-4 rounded-2xl border border-slate-200/70">
                      {(() => {
                        const availableCount = getAvailablePorts(
                          selectedBoxForDetails,
                        ).length;
                        const occupiedCount = Math.max(
                          0,
                          selectedBoxForDetails.totalPorts - availableCount,
                        );
                        const suspendedCount = selectedBoxForDetails.clients.filter(
                          (c) => c.status !== "CONNECTED",
                        ).length;
                        const clampedUsagePct =
                          selectedBoxForDetails.totalPorts > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (occupiedCount /
                                    selectedBoxForDetails.totalPorts) *
                                    100,
                                ),
                              )
                            : 0;
                        return (
                          <>
                            <View className="flex-row items-center justify-between mb-2.5">
                              <View className="flex-1 mr-2">
                                <Text className="text-xs font-poppins-bold text-[#0f172a]">
                                  Port Allocation: {occupiedCount} of{" "}
                                  {selectedBoxForDetails.totalPorts} Ports
                                  Occupied
                                </Text>
                                <Text className="text-[11px] font-poppins text-[#64748b] mt-0.5">
                                  {selectedBoxForDetails.activePorts} Active
                                  {suspendedCount > 0
                                    ? ` · ${suspendedCount} Suspended`
                                    : ""}{" "}
                                  · {availableCount} Available for Drops
                                </Text>
                              </View>
                              <TouchableOpacity
                                onPress={() => handleOpenAddClientModal()}
                                className="bg-[#4d6029] px-3.5 py-2 rounded-xl flex-row items-center shadow-xs"
                                activeOpacity={0.8}
                              >
                                <Ionicons
                                  name="person-add"
                                  size={13}
                                  color="#ffffff"
                                />
                                <Text className="text-xs font-poppins-bold text-white ml-1.5">
                                  Connect Subscriber
                                </Text>
                              </TouchableOpacity>
                            </View>

                            <View className="w-full h-2 rounded-full bg-slate-200 overflow-hidden mb-3">
                              <View
                                className={`h-full rounded-full ${
                                  clampedUsagePct > 85
                                    ? "bg-amber-500"
                                    : "bg-[#4d6029]"
                                }`}
                                style={{
                                  width: `${clampedUsagePct}%`,
                                }}
                              />
                            </View>
                          </>
                        );
                      })()}

                      {/* Interactive Port Allocation Matrix (P1..PN) */}
                      <View className="mb-3">
                        <View className="flex-row items-center justify-between mb-2 px-0.5">
                          <View className="flex-row items-center">
                            <View className="w-2.5 h-2.5 rounded-full bg-[#4d6029] mr-1.5" />
                            <Text className="text-[10px] font-poppins-medium text-[#475569]">
                              Occupied
                            </Text>
                          </View>
                          <View className="flex-row items-center">
                            <View className="w-2.5 h-2.5 rounded-full bg-white border border-slate-300 mr-1.5" />
                            <Text className="text-[10px] font-poppins-medium text-[#475569]">
                              Available
                            </Text>
                          </View>
                        </View>

                        <View className="flex-row flex-wrap -mx-1">
                          {Array.from(
                            { length: selectedBoxForDetails.totalPorts },
                            (_, idx) => idx + 1,
                          ).map((portNum) => {
                            const portLabel = formatPortLabel(portNum);
                            const clientOnPort =
                              selectedBoxForDetails.clients.find(
                                (c) => extractPortNumber(c.port) === portNum,
                              );
                            const isOccupied = Boolean(clientOnPort);
                            const isSuspended =
                              clientOnPort?.status === "DISCONNECTED";
                            const isFilteredToThisPort =
                              modalClientSearch.toLowerCase().trim() !== "" &&
                              modalClientSearch
                                .toLowerCase()
                                .trim()
                                .startsWith("port") &&
                              extractPortNumber(modalClientSearch) === portNum;
                            const widthClass =
                              selectedBoxForDetails.totalPorts <= 8
                                ? "w-1/4"
                                : "w-1/4 sm:w-1/8";

                            return (
                              <View
                                key={portNum}
                                className={`${widthClass} px-1 mb-2`}
                              >
                                <TouchableOpacity
                                  onPress={() => {
                                    if (isOccupied) {
                                      setModalClientSearch(
                                        isFilteredToThisPort ? "" : portLabel,
                                      );
                                    } else {
                                      handleOpenAddClientModal(portLabel);
                                    }
                                  }}
                                  activeOpacity={0.75}
                                  className={`h-11 rounded-xl items-center justify-center border ${
                                    isOccupied
                                      ? isSuspended
                                        ? "bg-amber-600 border-amber-700"
                                        : isFilteredToThisPort
                                          ? "bg-[#2d3818] border-[#1e2610]"
                                          : "bg-[#4d6029] border-[#3e4e20]"
                                      : "bg-white border-slate-200 hover:border-[#4d6029]"
                                  }`}
                                >
                                  <Text
                                    className={`text-xs font-poppins-bold ${
                                      isOccupied
                                        ? "text-white"
                                        : "text-[#0f172a]"
                                    }`}
                                  >
                                    P{portNum}
                                  </Text>
                                  <Text
                                    className={`text-[8px] font-poppins ${
                                      isOccupied
                                        ? "text-white/85"
                                        : "text-emerald-700"
                                    }`}
                                    numberOfLines={1}
                                  >
                                    {isOccupied
                                      ? isFilteredToThisPort
                                        ? "Filtered"
                                        : "Occupied"
                                      : "+ Assign"}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            );
                          })}
                        </View>
                      </View>

                      {/* In-Modal Search Input */}
                      <View className="flex-row items-center bg-white border border-slate-200/90 rounded-xl px-3 py-2 shadow-xs">
                        <Ionicons name="search" size={14} color="#64748b" />
                        <TextInput
                          placeholder="Search connected subscriber, account #, or port..."
                          placeholderTextColor="#94a3b8"
                          value={modalClientSearch}
                          onChangeText={setModalClientSearch}
                          className="flex-1 ml-2 text-xs font-poppins text-[#0f172a]"
                        />
                        {modalClientSearch.length > 0 && (
                          <TouchableOpacity
                            onPress={() => setModalClientSearch("")}
                          >
                            <Ionicons
                              name="close-circle"
                              size={15}
                              color="#94a3b8"
                            />
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>

                    {/* Client Mutation Error Banner (rollback notification) */}
                    {clientMutationError && (
                      <View className="mb-3 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 flex-row items-center justify-between gap-2">
                        <View className="flex-row items-center flex-1">
                          <Ionicons
                            name="alert-circle"
                            size={15}
                            color="#dc2626"
                          />
                          <Text className="text-[11px] font-poppins-medium text-rose-700 ml-2 flex-1">
                            {clientMutationError}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => setClientMutationError(null)}
                          accessibilityLabel="Dismiss client error"
                        >
                          <Ionicons name="close" size={14} color="#9f1239" />
                        </TouchableOpacity>
                      </View>
                    )}

                    {/* Filtered Clients List */}
                    {(() => {
                      const query = modalClientSearch.toLowerCase().trim();
                      const queryPortNum = query.startsWith("port")
                        ? extractPortNumber(query)
                        : 0;
                      const filteredClients =
                        selectedBoxForDetails.clients.filter((c) => {
                          if (query === "") return true;
                          if (
                            queryPortNum > 0 &&
                            extractPortNumber(c.port) === queryPortNum
                          ) {
                            return true;
                          }
                          return (
                            c.name.toLowerCase().includes(query) ||
                            c.accountNumber.toLowerCase().includes(query) ||
                            c.port.toLowerCase().includes(query)
                          );
                        });

                      if (selectedBoxForDetails.clients.length === 0) {
                        return (
                          <View className="py-10 items-center justify-center bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
                            <Ionicons
                              name="people-outline"
                              size={36}
                              color="#cbd5e1"
                            />
                            <Text className="text-xs font-poppins-semibold text-[#64748b] mt-2">
                              No subscribers connected to this box yet.
                            </Text>
                            <TouchableOpacity
                              onPress={() => handleOpenAddClientModal()}
                              className="mt-3 bg-[#4d6029] px-4 py-2 rounded-xl flex-row items-center"
                              activeOpacity={0.8}
                            >
                              <Ionicons name="add" size={15} color="#ffffff" />
                              <Text className="text-xs font-poppins-bold text-white ml-1">
                                Connect First Subscriber
                              </Text>
                            </TouchableOpacity>
                          </View>
                        );
                      }

                      if (filteredClients.length === 0) {
                        return (
                          <View className="py-8 items-center justify-center">
                            <Ionicons
                              name="search-outline"
                              size={28}
                              color="#cbd5e1"
                            />
                            <Text className="text-xs font-poppins-medium text-[#94a3b8] mt-1.5">
                              {`No matching clients found for "${modalClientSearch}".`}
                            </Text>
                          </View>
                        );
                      }

                      return (
                        <View className="space-y-2">
                          {filteredClients.map((client) => {
                            const isConnected = client.status === "CONNECTED";
                            return (
                              <View
                                key={client.port}
                                className={`p-3.5 rounded-2xl border flex-row items-center justify-between mb-2 ${
                                  isConnected
                                    ? "bg-slate-50 border-slate-200/70"
                                    : "bg-rose-50/40 border-rose-200/70"
                                }`}
                              >
                                <View className="flex-row items-center flex-1 mr-2">
                                  <View
                                    className={`w-16 bg-white border py-1.5 rounded-xl items-center justify-center mr-3 shadow-xs ${
                                      isConnected
                                        ? "border-slate-200"
                                        : "border-rose-200"
                                    }`}
                                  >
                                    <Text
                                      className={`text-xs font-poppins-bold ${
                                        isConnected
                                          ? "text-[#0f172a]"
                                          : "text-rose-700"
                                      }`}
                                    >
                                      {client.port}
                                    </Text>
                                  </View>
                                  <View className="flex-1">
                                    <View className="flex-row items-center flex-wrap">
                                      <Text
                                        className="text-xs font-poppins-bold text-[#0f172a] mr-1.5"
                                        numberOfLines={1}
                                      >
                                        {client.name}
                                      </Text>
                                      {client.clientType && (
                                        <View
                                          className={`px-1.5 py-0.2 rounded border ${
                                            client.clientType
                                              .toUpperCase()
                                              .includes("COMMERCIAL")
                                              ? "bg-blue-50 border-blue-200"
                                              : "bg-emerald-50 border-emerald-200"
                                          }`}
                                        >
                                          <Text
                                            className={`text-[9px] font-poppins-bold ${
                                              client.clientType
                                                .toUpperCase()
                                                .includes("COMMERCIAL")
                                                ? "text-blue-700"
                                                : "text-emerald-700"
                                            }`}
                                          >
                                            {client.clientType
                                              .toUpperCase()
                                              .includes("COMMERCIAL")
                                              ? "Commercial"
                                              : "Residential"}
                                          </Text>
                                        </View>
                                      )}
                                    </View>
                                    <View className="flex-row items-center mt-0.5">
                                      <Text
                                        className="text-[11px] font-mono font-poppins-semibold text-[#64748b]"
                                        numberOfLines={1}
                                      >
                                        {client.accountNumber}
                                      </Text>
                                      {client.plan && (
                                        <Text
                                          className="text-[10px] font-poppins text-[#94a3b8] ml-1.5"
                                          numberOfLines={1}
                                        >
                                          · {client.plan}
                                        </Text>
                                      )}
                                    </View>
                                  </View>
                                </View>

                                <View className="flex-row items-center space-x-1.5">
                                  {pendingRemoveClientPort === client.port ? (
                                    <View className="flex-row items-center bg-rose-50 border border-rose-200 rounded-xl px-2 py-1 gap-1.5">
                                      <Text className="text-[10px] font-poppins-bold text-rose-800">
                                        Remove?
                                      </Text>
                                      <TouchableOpacity
                                        onPress={() =>
                                          setPendingRemoveClientPort(null)
                                        }
                                        className="px-2 py-0.5 rounded-md bg-white border border-slate-200"
                                      >
                                        <Text className="text-[10px] font-poppins-semibold text-[#475569]">
                                          Cancel
                                        </Text>
                                      </TouchableOpacity>
                                      <TouchableOpacity
                                        onPress={() =>
                                          handleRemoveClient(client.port)
                                        }
                                        disabled={Boolean(
                                          busyClientPorts[
                                            String(
                                              extractPortNumber(client.port),
                                            )
                                          ],
                                        )}
                                        className="px-2 py-0.5 rounded-md bg-rose-600"
                                      >
                                        <Text className="text-[10px] font-poppins-bold text-white">
                                          Confirm
                                        </Text>
                                      </TouchableOpacity>
                                    </View>
                                  ) : (
                                    <>
                                      {/* Toggle Active / Disconnected */}
                                      <TouchableOpacity
                                        onPress={() =>
                                          handleToggleClientStatus(client.port)
                                        }
                                        disabled={Boolean(
                                          busyClientPorts[
                                            String(
                                              extractPortNumber(client.port),
                                            )
                                          ],
                                        )}
                                        className={`px-2.5 py-1 rounded-lg border mr-1.5 flex-row items-center ${
                                          isConnected
                                            ? "bg-[#AEAC78]/35 border-[#AEAC78]/80"
                                            : "bg-rose-100 border-rose-200"
                                        } ${
                                          busyClientPorts[
                                            String(
                                              extractPortNumber(client.port),
                                            )
                                          ]
                                            ? "opacity-50"
                                            : ""
                                        }`}
                                        activeOpacity={0.7}
                                        accessibilityLabel={`Toggle status for ${client.name}`}
                                      >
                                        {busyClientPorts[
                                          String(extractPortNumber(client.port))
                                        ] ? (
                                          <ActivityIndicator
                                            size="small"
                                            color={
                                              isConnected
                                                ? "#2d3416"
                                                : "#9f1239"
                                            }
                                            style={{
                                              transform: [{ scale: 0.6 }],
                                              marginRight: 4,
                                            }}
                                          />
                                        ) : (
                                          <View
                                            className={`w-2 h-2 rounded-full mr-1.5 ${
                                              isConnected
                                                ? "bg-[#AEAC78]"
                                                : "bg-rose-500"
                                            }`}
                                          />
                                        )}
                                        <Text
                                          className={`text-[10px] font-poppins-bold ${
                                            isConnected
                                              ? "text-[#2d3416]"
                                              : "text-rose-800"
                                          }`}
                                        >
                                          {isConnected
                                            ? "Connected"
                                            : "Disconnected"}
                                        </Text>
                                      </TouchableOpacity>

                                      {/* Unassign / Delete Port Connection (requires inline confirmation) */}
                                      <TouchableOpacity
                                        onPress={() =>
                                          setPendingRemoveClientPort(
                                            client.port,
                                          )
                                        }
                                        disabled={Boolean(
                                          busyClientPorts[
                                            String(
                                              extractPortNumber(client.port),
                                            )
                                          ],
                                        )}
                                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100"
                                        activeOpacity={0.7}
                                        accessibilityLabel={`Remove subscriber ${client.name}`}
                                      >
                                        <Ionicons
                                          name="trash-outline"
                                          size={14}
                                          color="#dc2626"
                                        />
                                      </TouchableOpacity>
                                    </>
                                  )}
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      );
                    })()}
                  </View>
                )}

                {activeDetailsTab === "EQUIPMENT" && (
                  <View className="space-y-2.5">
                    {selectedBoxForDetails.equipment.map((eq) => (
                      <View
                        key={eq.id}
                        className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 flex-row items-center justify-between mb-2"
                      >
                        <View className="flex-row items-center flex-1 mr-2">
                          <View
                            className={`w-9 h-9 rounded-xl items-center justify-center mr-3 ${
                              eq.status === "FAULTY"
                                ? "bg-rose-100"
                                : "bg-[#4d6029]"
                            }`}
                          >
                            <MaterialCommunityIcons
                              name="cpu-64-bit"
                              size={18}
                              color={
                                eq.status === "FAULTY" ? "#dc2626" : "#ffffff"
                              }
                            />
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs font-poppins-bold text-[#0f172a]">
                              {eq.name}
                            </Text>
                            <Text className="text-[11px] font-poppins text-[#64748b]">
                              Type: {eq.type}
                            </Text>
                          </View>
                        </View>

                        <View
                          className={`px-2.5 py-1 rounded-lg border ${
                            eq.status === "FAULTY"
                              ? "bg-rose-100 border-rose-200"
                              : "bg-[#AEAC78]/30 border-[#AEAC78]/80"
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-poppins-bold ${
                              eq.status === "FAULTY"
                                ? "text-rose-800"
                                : "text-[#2d3416]"
                            }`}
                          >
                            {eq.status}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                )}

                {activeDetailsTab === "LOCATION" && (
                  <View className="space-y-3">
                    {/* Network Topology Card (Parent Feeder or Child Sub-Boxes) */}
                    {(() => {
                      const parentBox =
                        selectedBoxForDetails.category === "SUB_BOX" &&
                        selectedBoxForDetails.parentCode
                          ? boxes.find(
                              (b) =>
                                b.code.trim().toUpperCase() ===
                                selectedBoxForDetails.parentCode
                                  ?.trim()
                                  .toUpperCase(),
                            )
                          : null;
                      const childSubBoxes =
                        selectedBoxForDetails.category === "MAIN_BOX"
                          ? boxes.filter(
                              (b) =>
                                b.category === "SUB_BOX" &&
                                b.parentCode?.trim().toUpperCase() ===
                                  selectedBoxForDetails.code
                                    .trim()
                                    .toUpperCase(),
                            )
                          : [];

                      return (
                        <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-3">
                          <View className="flex-row items-center justify-between mb-2">
                            <View className="flex-row items-center">
                              <View className="w-9 h-9 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-3">
                                <Ionicons
                                  name={
                                    selectedBoxForDetails.category === "MAIN_BOX"
                                      ? "layers-outline"
                                      : "git-branch-outline"
                                  }
                                  size={17}
                                  color="#4d6029"
                                />
                              </View>
                              <View>
                                <Text className="text-[11px] font-poppins-medium text-[#64748b]">
                                  Network Topology
                                </Text>
                                <Text className="text-xs font-poppins-bold text-[#0f172a]">
                                  {selectedBoxForDetails.category === "MAIN_BOX"
                                    ? `Main Feeder · ${childSubBoxes.length} Connected Sub-Box${childSubBoxes.length === 1 ? "" : "es"}`
                                    : "Parent Main Feeder"}
                                </Text>
                              </View>
                            </View>
                          </View>

                          {selectedBoxForDetails.category === "SUB_BOX" ? (
                            parentBox ? (
                              <TouchableOpacity
                                onPress={() => {
                                  setSelectedBoxForDetails(parentBox);
                                  setPendingRemoveClientPort(null);
                                  setClientMutationError(null);
                                }}
                                className="bg-white border border-slate-200 hover:border-[#4d6029] rounded-xl px-3 py-2.5 flex-row items-center justify-between"
                                activeOpacity={0.75}
                              >
                                <View className="flex-row items-center flex-1 mr-2">
                                  <View className="bg-[#0f172a] px-2 py-0.5 rounded-md mr-2">
                                    <Text className="text-[10px] font-poppins-bold text-white">
                                      {parentBox.code}
                                    </Text>
                                  </View>
                                  <Text
                                    className="text-xs font-poppins-semibold text-[#0f172a] flex-1"
                                    numberOfLines={1}
                                  >
                                    {parentBox.siteName}
                                  </Text>
                                </View>
                                <View className="flex-row items-center">
                                  <Text className="text-[10px] font-poppins-bold text-[#4d6029] mr-1">
                                    Inspect
                                  </Text>
                                  <Ionicons
                                    name="arrow-forward"
                                    size={12}
                                    color="#4d6029"
                                  />
                                </View>
                              </TouchableOpacity>
                            ) : (
                              <Text className="text-xs font-poppins text-[#64748b]">
                                {selectedBoxForDetails.parentCode
                                  ? `Linked to ${selectedBoxForDetails.parentCode}`
                                  : "No parent Main Feeder linked yet."}
                              </Text>
                            )
                          ) : childSubBoxes.length === 0 ? (
                            <Text className="text-xs font-poppins text-[#64748b]">
                              No sub-distribution boxes are currently fed by this
                              Main Box.
                            </Text>
                          ) : (
                            <View className="gap-1.5">
                              {childSubBoxes.map((child) => (
                                <TouchableOpacity
                                  key={child.id}
                                  onPress={() => {
                                    setSelectedBoxForDetails(child);
                                    setPendingRemoveClientPort(null);
                                    setClientMutationError(null);
                                  }}
                                  className="bg-white border border-slate-200 hover:border-[#4d6029] rounded-xl px-3 py-2 flex-row items-center justify-between"
                                  activeOpacity={0.75}
                                >
                                  <View className="flex-row items-center flex-1 mr-2">
                                    <View className="bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md mr-2">
                                      <Text className="text-[10px] font-poppins-bold text-sky-700">
                                        {child.code}
                                      </Text>
                                    </View>
                                    <Text
                                      className="text-xs font-poppins-semibold text-[#0f172a] flex-1"
                                      numberOfLines={1}
                                    >
                                      {child.siteName}
                                    </Text>
                                  </View>
                                  <Text className="text-[10px] font-poppins-bold text-[#64748b] mr-1.5">
                                    {child.activePorts}/{child.totalPorts}
                                  </Text>
                                  <Ionicons
                                    name="chevron-forward"
                                    size={13}
                                    color="#64748b"
                                  />
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                        </View>
                      );
                    })()}

                    {/* Deployment Notes / Field Landmark Card */}
                    <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-3">
                      <View className="flex-row items-center justify-between mb-1.5">
                        <View className="flex-row items-center">
                          <Ionicons
                            name="document-text-outline"
                            size={15}
                            color="#4d6029"
                          />
                          <Text className="text-xs font-poppins-bold text-[#0f172a] ml-1.5">
                            Field Landmark & Deployment Notes
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            const target = selectedBoxForDetails;
                            setSelectedBoxForDetails(null);
                            handleOpenEditBoxModal(target);
                          }}
                        >
                          <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                            Edit Note
                          </Text>
                        </TouchableOpacity>
                      </View>
                      <Text className="text-xs font-poppins text-[#475569] leading-5">
                        {selectedBoxForDetails.notes?.trim()
                          ? selectedBoxForDetails.notes
                          : "No field landmark or deployment notes recorded yet."}
                      </Text>
                    </View>

                    {/* Mounting Type Card */}
                    <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-3 flex-row items-center justify-between">
                      <View className="flex-row items-center flex-1 mr-3">
                        <View className="w-10 h-10 rounded-xl bg-blue-100 items-center justify-center mr-3">
                          <Ionicons name="cube" size={18} color="#2563eb" />
                        </View>
                        <View className="flex-1">
                          <Text className="text-[11px] font-poppins-medium text-[#64748b]">
                            Mounting Architecture
                          </Text>
                          <Text className="text-sm font-poppins-bold text-[#0f172a]">
                            {selectedBoxForDetails.mountingType ||
                              "Utility Pole"}
                          </Text>
                        </View>
                      </View>
                      <View className="bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg">
                        <Text className="text-[10px] font-poppins-bold text-blue-700">
                          Structure
                        </Text>
                      </View>
                    </View>

                    {/* GPS Coordinates Card */}
                    <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70">
                      <View className="flex-row items-center justify-between mb-2">
                        <View className="flex-row items-center flex-1 mr-2">
                          <View className="w-10 h-10 rounded-xl bg-emerald-100 items-center justify-center mr-3">
                            <Ionicons
                              name="navigate"
                              size={18}
                              color="#059669"
                            />
                          </View>
                          <View className="flex-1">
                            <Text className="text-[11px] font-poppins-medium text-[#64748b]">
                              GPS Coordinates (WGS84)
                            </Text>
                            <Text className="text-sm font-poppins-bold text-[#0f172a]">
                              {selectedBoxForDetails.latitude.toFixed(6)}° N,{" "}
                              {selectedBoxForDetails.longitude.toFixed(6)}° E
                            </Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          onPress={() =>
                            handleCopyInspectorText(
                              `${selectedBoxForDetails.latitude.toFixed(6)}, ${selectedBoxForDetails.longitude.toFixed(6)}`,
                              "coords",
                            )
                          }
                          className="bg-white border border-slate-200 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg flex-row items-center"
                          activeOpacity={0.75}
                        >
                          <Ionicons
                            name={
                              copiedInspectorField === "coords"
                                ? "checkmark"
                                : "copy-outline"
                            }
                            size={12}
                            color={
                              copiedInspectorField === "coords"
                                ? "#16a34a"
                                : "#475569"
                            }
                          />
                          <Text
                            className={`text-[10px] font-poppins-bold ml-1 ${
                              copiedInspectorField === "coords"
                                ? "text-emerald-700"
                                : "text-[#475569]"
                            }`}
                          >
                            {copiedInspectorField === "coords"
                              ? "Copied"
                              : "Copy"}
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View className="flex-row gap-2 mt-2 pt-2 border-t border-slate-200/60">
                        <View className="flex-1 bg-white p-2.5 rounded-xl border border-slate-200">
                          <Text className="text-[10px] font-poppins-medium text-[#64748b]">
                            Latitude
                          </Text>
                          <Text className="text-xs font-mono font-poppins-bold text-[#0f172a]">
                            {selectedBoxForDetails.latitude.toFixed(7)}
                          </Text>
                        </View>
                        <View className="flex-1 bg-white p-2.5 rounded-xl border border-slate-200">
                          <Text className="text-[10px] font-poppins-medium text-[#64748b]">
                            Longitude
                          </Text>
                          <Text className="text-xs font-mono font-poppins-bold text-[#0f172a]">
                            {selectedBoxForDetails.longitude.toFixed(7)}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                )}

                {activeDetailsTab === "SCAN_LOGS" && (
                  <View className="space-y-3">
                    {/* Active Hardware Alarm Card (when box has ISSUE) */}
                    {(selectedBoxForDetails.status === "ISSUE" ||
                      selectedBoxForDetails.latestIssue) && (
                      <View className="bg-rose-50 border border-rose-200 rounded-2xl p-4 mb-3">
                        <View className="flex-row items-center justify-between mb-1.5">
                          <View className="flex-row items-center">
                            <Ionicons
                              name="warning"
                              size={16}
                              color="#dc2626"
                            />
                            <Text className="text-xs font-poppins-bold text-rose-800 ml-1.5">
                              Active Hardware Alarm
                            </Text>
                          </View>
                          {selectedBoxForDetails.latestIssue?.reportedAt && (
                            <Text className="text-[10px] font-poppins-semibold text-rose-700">
                              {selectedBoxForDetails.latestIssue.reportedAt}
                            </Text>
                          )}
                        </View>
                        <Text className="text-xs font-poppins text-rose-900 leading-5">
                          {selectedBoxForDetails.latestIssue?.notes ||
                            "Hardware issue reported during field inspection."}
                        </Text>
                        <View className="flex-row items-center flex-wrap gap-3 mt-2 pt-2 border-t border-rose-200/70">
                          {selectedBoxForDetails.latestIssue?.reportedBy && (
                            <Text className="text-[10px] font-poppins-semibold text-rose-700">
                              Reported by:{" "}
                              {selectedBoxForDetails.latestIssue.reportedBy}
                            </Text>
                          )}
                          {selectedBoxForDetails.latestIssue?.padlockVerified !==
                            undefined && (
                            <Text className="text-[10px] font-poppins-semibold text-rose-700">
                              Padlock:{" "}
                              {selectedBoxForDetails.latestIssue.padlockVerified
                                ? "Verified Secured"
                                : "Unsecured / Missing"}
                            </Text>
                          )}
                        </View>
                      </View>
                    )}

                    {/* Last Field Audit Summary */}
                    <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-3">
                      <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b] mb-2.5">
                        Last Field Audit Telemetry
                      </Text>
                      <View className="flex-row gap-2">
                        <View className="flex-1 bg-white p-3 rounded-xl border border-slate-200">
                          <Text className="text-[10px] font-poppins text-[#64748b]">
                            Last Scanned
                          </Text>
                          <Text
                            className="text-xs font-poppins-bold text-[#0f172a] mt-0.5"
                            numberOfLines={1}
                          >
                            {selectedBoxForDetails.lastScannedAt ||
                              selectedBoxForDetails.lastScanned ||
                              "Pending Audit"}
                          </Text>
                        </View>
                        <View className="flex-1 bg-white p-3 rounded-xl border border-slate-200">
                          <Text className="text-[10px] font-poppins text-[#64748b]">
                            Technician
                          </Text>
                          <Text
                            className="text-xs font-poppins-bold text-[#0f172a] mt-0.5"
                            numberOfLines={1}
                          >
                            {selectedBoxForDetails.lastScannedBy || "Unverified"}
                          </Text>
                        </View>
                        <View className="flex-1 bg-white p-3 rounded-xl border border-slate-200">
                          <Text className="text-[10px] font-poppins text-[#64748b]">
                            GPS Proximity
                          </Text>
                          <Text
                            className={`text-xs font-poppins-bold mt-0.5 ${
                              selectedBoxForDetails.latestScanLocationVerified ===
                              false
                                ? "text-amber-700"
                                : "text-emerald-700"
                            }`}
                            numberOfLines={1}
                          >
                            {selectedBoxForDetails.latestScanDistanceMeters !==
                              null &&
                            selectedBoxForDetails.latestScanDistanceMeters !==
                              undefined
                              ? `${Math.round(selectedBoxForDetails.latestScanDistanceMeters)}m`
                              : selectedBoxForDetails.status === "ACTIVE"
                                ? "Verified"
                                : "Pending"}
                          </Text>
                        </View>
                      </View>
                    </View>

                    {/* Physical Token & QR Identifier Card */}
                    <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-3">
                      <View className="flex-row items-center justify-between mb-2">
                        <View className="flex-row items-center flex-1 mr-2">
                          <View className="w-9 h-9 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5">
                            <Ionicons
                              name="qr-code"
                              size={18}
                              color="#4d6029"
                            />
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs font-poppins-bold text-[#0f172a]">
                              Physical Token & QR Identifier
                            </Text>
                            <Text className="text-[10px] font-poppins text-[#64748b]">
                              Unique encoded tag identifier
                            </Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          onPress={() =>
                            handleCopyInspectorText(
                              selectedBoxForDetails.qrToken,
                              "token",
                            )
                          }
                          className="bg-white border border-slate-200 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg flex-row items-center"
                          activeOpacity={0.75}
                        >
                          <Ionicons
                            name={
                              copiedInspectorField === "token"
                                ? "checkmark"
                                : "copy-outline"
                            }
                            size={12}
                            color={
                              copiedInspectorField === "token"
                                ? "#16a34a"
                                : "#475569"
                            }
                          />
                          <Text
                            className={`text-[10px] font-poppins-bold ml-1 ${
                              copiedInspectorField === "token"
                                ? "text-emerald-700"
                                : "text-[#475569]"
                            }`}
                          >
                            {copiedInspectorField === "token"
                              ? "Copied"
                              : "Copy Token"}
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View className="bg-white p-3 rounded-xl border border-slate-200 mt-1">
                        <Text className="text-xs font-mono font-poppins-semibold text-[#4d6029] select-all">
                          {selectedBoxForDetails.qrToken}
                        </Text>
                      </View>
                    </View>

                    {/* Recent Audit & Scan Activity History */}
                    <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70">
                      <View className="flex-row items-center justify-between mb-2.5">
                        <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b]">
                          Recent Box Activity ({boxAuditLogs.length})
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            const boxCode = selectedBoxForDetails.code;
                            setSelectedBoxForDetails(null);
                            router.push(
                              `/admin/activity-logs?boxCode=${encodeURIComponent(boxCode)}` as any,
                            );
                          }}
                        >
                          <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                            Full Activity Logs →
                          </Text>
                        </TouchableOpacity>
                      </View>

                      {loadingBoxLogs ? (
                        <View className="py-6 items-center justify-center">
                          <ActivityIndicator size="small" color="#4d6029" />
                          <Text className="text-[11px] font-poppins text-[#64748b] mt-2">
                            Loading scan telemetry...
                          </Text>
                        </View>
                      ) : boxAuditLogs.length === 0 ? (
                        <View className="py-5 bg-white rounded-xl border border-dashed border-slate-200 items-center justify-center px-3">
                          <Ionicons
                            name="time-outline"
                            size={22}
                            color="#cbd5e1"
                          />
                          <Text className="text-xs font-poppins-semibold text-[#64748b] mt-1.5">
                            No scan or audit logs recorded yet
                          </Text>
                          <Text className="text-[10px] font-poppins text-[#94a3b8] text-center mt-0.5">
                            Technician QR scans, alarms, and port changes for{" "}
                            {selectedBoxForDetails.code} will appear here.
                          </Text>
                        </View>
                      ) : (
                        <View className="gap-2">
                          {boxAuditLogs.map((log) => (
                            <View
                              key={log.id}
                              className="bg-white p-3 rounded-xl border border-slate-200/80"
                            >
                              <View className="flex-row items-center justify-between mb-1">
                                <View className="flex-row items-center flex-1 mr-2">
                                  <View
                                    className={`w-2 h-2 rounded-full mr-2 ${
                                      log.category === "ALARM"
                                        ? "bg-rose-500"
                                        : log.category === "SCAN"
                                          ? "bg-emerald-500"
                                          : "bg-[#4d6029]"
                                    }`}
                                  />
                                  <Text
                                    className="text-xs font-poppins-bold text-[#0f172a] flex-1"
                                    numberOfLines={1}
                                  >
                                    {log.title}
                                  </Text>
                                </View>
                                <Text className="text-[10px] font-poppins text-[#94a3b8]">
                                  {log.relativeTime || log.timestamp}
                                </Text>
                              </View>
                              <Text
                                className="text-[11px] font-poppins text-[#475569]"
                                numberOfLines={2}
                              >
                                {log.description}
                              </Text>
                              <View className="flex-row items-center justify-between mt-1.5">
                                <Text className="text-[10px] font-poppins-semibold text-[#64748b]">
                                  By {log.actorName}
                                </Text>
                                {log.distanceMeters !== null &&
                                  log.distanceMeters !== undefined && (
                                    <Text className="text-[10px] font-poppins-medium text-emerald-700">
                                      {Math.round(log.distanceMeters)}m from box
                                    </Text>
                                  )}
                              </View>
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                  </View>
                )}
              </ScrollView>

              {/* 4. Inspector Footer Actions */}
              <View className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex-row items-center justify-between flex-wrap gap-2 shrink-0">
                <View className="flex-row items-center flex-wrap gap-2">
                  <TouchableOpacity
                    onPress={() => {
                      const target = selectedBoxForDetails;
                      setSelectedBoxForDetails(null);
                      setModalClientSearch("");
                      setPendingRemoveClientPort(null);
                      setClientMutationError(null);
                      handleOpenEditBoxModal(target);
                    }}
                    className="bg-white border border-slate-200 px-3 py-2 rounded-xl flex-row items-center shadow-xs active:bg-slate-50"
                  >
                    <Ionicons name="create-outline" size={14} color="#334155" />
                    <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                      Edit
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      const target = selectedBoxForDetails;
                      setSelectedBoxForDetails(null);
                      setSelectedBoxForQR(target);
                    }}
                    className="bg-[#4d6029]/10 border border-[#4d6029]/30 px-3 py-2 rounded-xl flex-row items-center active:bg-[#4d6029]/20"
                  >
                    <MaterialCommunityIcons
                      name="qrcode-scan"
                      size={13}
                      color="#4d6029"
                    />
                    <Text className="text-xs font-poppins-bold text-[#4d6029] ml-1.5">
                      Print QR
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      const targetCode = selectedBoxForDetails.code;
                      setSelectedBoxForDetails(null);
                      setModalClientSearch("");
                      setPendingRemoveClientPort(null);
                      setClientMutationError(null);
                      router.push(
                        `/admin/dashboard?boxCode=${encodeURIComponent(targetCode)}` as any,
                      );
                    }}
                    className="bg-white border border-slate-200 px-3 py-2 rounded-xl flex-row items-center shadow-xs active:bg-slate-50"
                  >
                    <Ionicons name="map-outline" size={14} color="#475569" />
                    <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                      Map
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() =>
                      handleOpenDeleteBoxModal(selectedBoxForDetails)
                    }
                    className="bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl flex-row items-center active:bg-rose-100"
                  >
                    <Ionicons name="trash-outline" size={14} color="#dc2626" />
                    <Text className="text-xs font-poppins-bold text-rose-700 ml-1.5">
                      Delete
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  onPress={() => {
                    setSelectedBoxForDetails(null);
                    setModalClientSearch("");
                    setPendingRemoveClientPort(null);
                    setClientMutationError(null);
                  }}
                  className="px-5 py-2 bg-slate-200 rounded-xl active:bg-slate-300"
                >
                  <Text className="text-xs font-poppins-bold text-[#475569]">
                    Close
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL 2: REGISTER / EDIT DISTRIBUTION BOX */}
      {isRegisterModalOpen && (
        <Modal
          visible={isRegisterModalOpen}
          transparent
          animationType="fade"
          statusBarTranslucent={true}
          onRequestClose={handleRequestCloseRegisterModal}
        >
          <View className="flex-1 bg-black/60 items-center justify-center p-3 md:p-5">
            <View
              className="bg-white rounded-3xl w-full shadow-2xl border border-slate-200/80 overflow-hidden"
              style={{
                maxWidth: isWideModal ? 920 : 540,
                maxHeight: "92%",
              }}
            >
              {/* Modal Header */}
              <View className="flex-row items-center justify-between px-5 md:px-6 py-4 border-b border-slate-100 bg-white">
                <View className="flex-row items-center flex-1 mr-3">
                  <View className="w-9 h-9 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-3">
                    <Ionicons
                      name={editingBox ? "create-outline" : "add-circle"}
                      size={20}
                      color="#4d6029"
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-base font-poppins-bold text-[#0f172a]">
                      {editingBox
                        ? `Edit Distribution Box (${editingBox.code})`
                        : "Register New Distribution Box"}
                    </Text>
                    <Text className="text-[11px] font-poppins text-[#64748b]">
                      {editingBox
                        ? "Update enclosure details, coordinates, hardware, or port capacity."
                        : "Configure identity, location, and optical hardware to generate a QR tag."}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={handleRequestCloseRegisterModal}
                  disabled={isSubmittingBox}
                  className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200"
                  accessibilityLabel="Close modal"
                >
                  <Ionicons name="close" size={18} color="#475569" />
                </TouchableOpacity>
              </View>

              {/* Form Body */}
              <ScrollView
                showsVerticalScrollIndicator={true}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                  paddingHorizontal: isWideModal ? 24 : 18,
                  paddingVertical: 18,
                }}
              >
                <View
                  className={
                    isWideModal
                      ? "flex-row items-start gap-6"
                      : "flex-col gap-5"
                  }
                >
                  {/* LEFT COLUMN: IDENTITY, LOCATION & MOUNTING */}
                  <View
                    className={isWideModal ? "flex-1" : "w-full"}
                    style={{ zIndex: isParentDropdownOpen ? 50 : 2 }}
                  >
                    {/* Section 1 Header */}
                    <View className="flex-row items-center mb-3">
                      <View className="w-5 h-5 rounded-full bg-[#4d6029]/10 items-center justify-center mr-2">
                        <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                          1
                        </Text>
                      </View>
                      <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b]">
                        Identity & Classification
                      </Text>
                    </View>

                    {/* Category Picker */}
                    <View>
                      <Text className="text-xs font-poppins-semibold text-[#334155] mb-1.5">
                        Box Classification <Text className="text-rose-500">*</Text>
                      </Text>
                      <View className="flex-row gap-2">
                        <TouchableOpacity
                          onPress={() => handleCategoryChange("MAIN_BOX")}
                          className={`flex-1 py-2.5 px-3 rounded-xl border flex-row items-center justify-center ${
                            newCategory === "MAIN_BOX"
                              ? "bg-[#4d6029] border-[#4d6029]"
                              : "bg-slate-50 border-slate-200"
                          }`}
                          activeOpacity={0.8}
                        >
                          <Ionicons
                            name="layers-outline"
                            size={14}
                            color={newCategory === "MAIN_BOX" ? "#ffffff" : "#64748b"}
                          />
                          <Text
                            className={`text-xs font-poppins-bold ml-1.5 ${
                              newCategory === "MAIN_BOX"
                                ? "text-white"
                                : "text-[#475569]"
                            }`}
                          >
                            Main Box
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handleCategoryChange("SUB_BOX")}
                          className={`flex-1 py-2.5 px-3 rounded-xl border flex-row items-center justify-center ${
                            newCategory === "SUB_BOX"
                              ? "bg-[#4d6029] border-[#4d6029]"
                              : "bg-slate-50 border-slate-200"
                          }`}
                          activeOpacity={0.8}
                        >
                          <Ionicons
                            name="git-branch-outline"
                            size={14}
                            color={newCategory === "SUB_BOX" ? "#ffffff" : "#64748b"}
                          />
                          <Text
                            className={`text-xs font-poppins-bold ml-1.5 ${
                              newCategory === "SUB_BOX"
                                ? "text-white"
                                : "text-[#475569]"
                            }`}
                          >
                            Sub-Box
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    {/* Box Code & Parent Feeder */}
                    <View
                      className="flex-row gap-2.5 mt-3"
                      style={{
                        zIndex: isParentDropdownOpen ? 100 : 1,
                      }}
                    >
                      <View className="flex-1">
                        <Text className="text-xs font-poppins-semibold text-[#334155] mb-1">
                          Box Code <Text className="text-rose-500">*</Text>
                        </Text>
                        <View
                          className={`flex-row items-center bg-slate-50 border rounded-xl px-3 py-2 ${
                            formErrors.code || getDuplicateBoxByCode(newCode)
                              ? "border-rose-400 bg-rose-50/40"
                              : "border-slate-200"
                          }`}
                        >
                          <TextInput
                            placeholder="e.g. DB-SB-07"
                            placeholderTextColor="#94a3b8"
                            value={newCode}
                            autoCapitalize="characters"
                            onChangeText={(val) => {
                              setNewCode(val.toUpperCase());
                              clearFormError("code");
                            }}
                            className="flex-1 text-xs font-poppins-bold text-[#0f172a]"
                          />
                          <TouchableOpacity
                            onPress={() => {
                              setNewCode(getNextBoxCode(newCategory, boxes));
                              clearFormError("code");
                            }}
                            className="p-1 rounded-md bg-white border border-slate-200 ml-1.5"
                            accessibilityLabel="Generate next sequential box code"
                          >
                            <Ionicons name="refresh" size={13} color="#4d6029" />
                          </TouchableOpacity>
                        </View>
                        {formErrors.code ? (
                          <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                            {formErrors.code}
                          </Text>
                        ) : getDuplicateBoxByCode(newCode) ? (
                          <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                            Code already in use by{" "}
                            {getDuplicateBoxByCode(newCode)?.siteName || "another box"}
                          </Text>
                        ) : editingBox &&
                          newCode.trim().toUpperCase() !==
                            editingBox.code.trim().toUpperCase() ? (
                          <Text className="text-[10px] font-poppins-medium text-amber-700 mt-1">
                            Changing code requires reprinting its QR sticker.
                          </Text>
                        ) : null}
                      </View>

                      {newCategory === "SUB_BOX" && (
                        <View className="flex-1">
                          <View className="flex-row items-center justify-between mb-1">
                            <Text className="text-xs font-poppins-semibold text-[#334155]">
                              Feeder Parent <Text className="text-rose-500">*</Text>
                            </Text>
                          </View>
                          <View
                            className="relative"
                            style={{
                              zIndex: isParentDropdownOpen ? 100 : 1,
                            }}
                          >
                            <TouchableOpacity
                              onPress={() =>
                                setIsParentDropdownOpen(!isParentDropdownOpen)
                              }
                              className={`bg-slate-50 border rounded-xl px-3 py-2.5 flex-row items-center justify-between ${
                                formErrors.parentCode
                                  ? "border-rose-400 bg-rose-50/40"
                                  : "border-slate-200"
                              }`}
                              activeOpacity={0.8}
                            >
                              <Text
                                className={`text-xs ${
                                  newParentCode
                                    ? "font-poppins-bold text-[#0f172a]"
                                    : "font-poppins-medium text-[#94a3b8]"
                                }`}
                                numberOfLines={1}
                              >
                                {newParentCode || "Select Main Box"}
                              </Text>
                              <Ionicons
                                name={
                                  isParentDropdownOpen
                                    ? "chevron-up"
                                    : "chevron-down"
                                }
                                size={14}
                                color="#64748b"
                              />
                            </TouchableOpacity>

                            {parentAutoMatchedInfo && !formErrors.parentCode && (
                              <Text
                                className="text-[10px] font-poppins-medium text-[#4d6029] mt-1"
                                numberOfLines={1}
                              >
                                {parentAutoMatchedInfo}
                              </Text>
                            )}
                            {formErrors.parentCode && (
                              <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                                {formErrors.parentCode}
                              </Text>
                            )}

                            {/* Floating Absolute Overlay Dropdown Menu */}
                            {isParentDropdownOpen && (
                              <View
                                className="bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
                                style={{
                                  position: "absolute",
                                  top: "100%",
                                  left: 0,
                                  right: 0,
                                  marginTop: 6,
                                  zIndex: 9999,
                                  elevation: 50,
                                  shadowColor: "#0f172a",
                                  shadowOffset: { width: 0, height: 10 },
                                  shadowOpacity: 0.25,
                                  shadowRadius: 20,
                                }}
                              >
                                {boxes.filter((b) => b.category === "MAIN_BOX")
                                  .length === 0 ? (
                                  <View className="p-3">
                                    <Text className="text-xs font-poppins text-[#94a3b8] text-center">
                                      No Main Distribution Boxes registered yet.
                                    </Text>
                                  </View>
                                ) : (
                                  boxes
                                    .filter((b) => b.category === "MAIN_BOX")
                                    .map((mb) => {
                                      const isSelected = newParentCode === mb.code;
                                      return (
                                        <TouchableOpacity
                                          key={mb.id}
                                          onPress={() => {
                                            setNewParentCode(mb.code);
                                            setHasManuallyPickedParent(true);
                                            setParentAutoMatchedInfo(null);
                                            clearFormError("parentCode");
                                            setIsParentDropdownOpen(false);
                                          }}
                                          className="px-3 py-2.5 flex-row items-center border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                                        >
                                          {/* Single-select Radio Indicator */}
                                          <View
                                            className={`w-4 h-4 rounded-full border mr-2.5 items-center justify-center ${
                                              isSelected
                                                ? "border-[#4d6029]"
                                                : "border-slate-300 bg-white"
                                            }`}
                                          >
                                            {isSelected && (
                                              <View className="w-2 h-2 rounded-full bg-[#4d6029]" />
                                            )}
                                          </View>

                                          <View className="flex-1">
                                            <View className="flex-row items-center">
                                              <Text className="text-xs font-poppins-bold text-[#0f172a]">
                                                {mb.code}
                                              </Text>
                                              <View className="ml-1.5 px-1.5 py-0.5 rounded-md bg-[#4d6029]/10 border border-[#4d6029]/30">
                                                <Text className="text-[8px] font-poppins-bold text-[#4d6029]">
                                                  MAIN
                                                </Text>
                                              </View>
                                            </View>
                                            <Text
                                              className="text-[10px] font-poppins text-[#64748b] mt-0.5"
                                              numberOfLines={1}
                                            >
                                              {mb.siteName ||
                                                mb.address ||
                                                "Main Feeder Node"}
                                            </Text>
                                          </View>
                                        </TouchableOpacity>
                                      );
                                    })
                                )}
                              </View>
                            )}
                          </View>
                        </View>
                      )}
                    </View>

                    {/* Section 2 Header */}
                    <View className="flex-row items-center mt-5 mb-3 pt-4 border-t border-slate-100">
                      <View className="w-5 h-5 rounded-full bg-[#4d6029]/10 items-center justify-center mr-2">
                        <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                          2
                        </Text>
                      </View>
                      <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b]">
                        Site Location & Mounting
                      </Text>
                    </View>

                    {/* Site Name */}
                    <View>
                      <Text className="text-xs font-poppins-semibold text-[#334155] mb-1">
                        Site Location / Site Name{" "}
                        <Text className="text-rose-500">*</Text>
                      </Text>
                      <TextInput
                        placeholder="e.g. Suarez Terminal Secondary Node"
                        placeholderTextColor="#94a3b8"
                        value={newSiteName}
                        onChangeText={(val) => {
                          setNewSiteName(val);
                          clearFormError("siteName");
                        }}
                        className={`bg-slate-50 border rounded-xl px-3 py-2.5 text-xs font-poppins-medium text-[#0f172a] ${
                          formErrors.siteName
                            ? "border-rose-400 bg-rose-50/40"
                            : "border-slate-200"
                        }`}
                      />
                      {formErrors.siteName && (
                        <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                          {formErrors.siteName}
                        </Text>
                      )}
                    </View>

                    {/* Address */}
                    <View className="mt-3">
                      <Text className="text-xs font-poppins-semibold text-[#334155] mb-1">
                        Street Address <Text className="text-rose-500">*</Text>
                      </Text>
                      <TextInput
                        placeholder="e.g. National Highway, Suarez, Iligan City"
                        placeholderTextColor="#94a3b8"
                        value={newAddress}
                        onChangeText={handleAddressChange}
                        className={`bg-slate-50 border rounded-xl px-3 py-2.5 text-xs font-poppins-medium text-[#0f172a] ${
                          formErrors.address
                            ? "border-rose-400 bg-rose-50/40"
                            : "border-slate-200"
                        }`}
                      />
                      {formErrors.address && (
                        <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                          {formErrors.address}
                        </Text>
                      )}
                    </View>

                    {/* Mounting Type Selector */}
                    <View className="mt-3">
                      <Text className="text-xs font-poppins-semibold text-[#334155] mb-1.5">
                        Mounting Type
                      </Text>
                      <View className="flex-row gap-2">
                        {[
                          {
                            id: "Utility Pole",
                            label: "Utility Pole",
                            icon: "git-commit-outline",
                          },
                          {
                            id: "Wall Mount",
                            label: "Wall Mount",
                            icon: "business-outline",
                          },
                          {
                            id: "Cabinet",
                            label: "Cabinet / Ground",
                            icon: "cube-outline",
                          },
                        ].map((m) => {
                          const isSelected = newMountingType === m.id;
                          return (
                            <TouchableOpacity
                              key={m.id}
                              onPress={() =>
                                setNewMountingType(
                                  m.id as
                                    | "Utility Pole"
                                    | "Wall Mount"
                                    | "Cabinet",
                                )
                              }
                              className={`flex-1 py-2 px-2 rounded-xl border flex-row items-center justify-center ${
                                isSelected
                                  ? "bg-[#4d6029] border-[#4d6029]"
                                  : "bg-slate-50 border-slate-200"
                              }`}
                              activeOpacity={0.7}
                            >
                              <Ionicons
                                name={m.icon as any}
                                size={13}
                                color={isSelected ? "#ffffff" : "#64748b"}
                              />
                              <Text
                                className={`text-[11px] ml-1 ${
                                  isSelected
                                    ? "text-white font-poppins-bold"
                                    : "text-[#475569] font-poppins-medium"
                                }`}
                                numberOfLines={1}
                              >
                                {m.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>

                    {/* GPS Field Geolocation Coordinates */}
                    <View
                      className={`mt-3 bg-slate-50 border rounded-2xl p-3 ${
                        formErrors.coordinates
                          ? "border-rose-400 bg-rose-50/30"
                          : "border-slate-200/90"
                      }`}
                    >
                      <View className="flex-row items-center justify-between mb-2">
                        <View className="flex-row items-center">
                          <Ionicons
                            name="navigate-outline"
                            size={14}
                            color="#4d6029"
                          />
                          <Text className="text-xs font-poppins-semibold text-[#334155] ml-1.5">
                            GPS Coordinates{" "}
                            <Text className="text-rose-500">*</Text>
                          </Text>
                        </View>
                        <View className="flex-row items-center">
                          <TouchableOpacity
                            onPress={handleAutoDetectCoordinates}
                            disabled={isGeocoding}
                            className="bg-[#4d6029]/10 hover:bg-[#4d6029]/20 border border-[#4d6029]/30 px-2.5 py-1 rounded-lg flex-row items-center mr-2"
                            activeOpacity={0.7}
                            accessibilityLabel="Lookup GPS coordinates from site name and street address"
                          >
                            {isGeocoding ? (
                              <ActivityIndicator
                                size="small"
                                color="#4d6029"
                                style={{ transform: [{ scale: 0.7 }] }}
                              />
                            ) : (
                              <Ionicons
                                name="search"
                                size={11}
                                color="#4d6029"
                              />
                            )}
                            <Text className="text-[10px] font-poppins-bold text-[#4d6029] ml-1">
                              {isGeocoding
                                ? "Looking up..."
                                : "Lookup from Address"}
                            </Text>
                          </TouchableOpacity>
                          <Text className="text-[10px] font-poppins text-slate-500">
                            WGS84
                          </Text>
                        </View>
                      </View>

                      {geocodingStatus && (
                        <View className="flex-row items-center mb-2 px-1">
                          <Ionicons
                            name={
                              geocodingStatus.startsWith("Found:") ||
                              geocodingStatus.startsWith("Coordinates pasted")
                                ? "checkmark-circle"
                                : "information-circle-outline"
                            }
                            size={12}
                            color={
                              geocodingStatus.startsWith("Found:") ||
                              geocodingStatus.startsWith("Coordinates pasted")
                                ? "#16a34a"
                                : geocodingStatus.includes("not found")
                                  ? "#d97706"
                                  : "#64748b"
                            }
                          />
                          <Text
                            className={`text-[10px] font-poppins ml-1 flex-1 ${
                              geocodingStatus.startsWith("Found:") ||
                              geocodingStatus.startsWith("Coordinates pasted")
                                ? "text-emerald-700 font-poppins-medium"
                                : geocodingStatus.includes("not found")
                                  ? "text-amber-700 font-poppins-medium"
                                  : "text-[#64748b]"
                            }`}
                            numberOfLines={2}
                          >
                            {geocodingStatus}
                          </Text>
                        </View>
                      )}

                      <View className="flex-row gap-2">
                        <View className="flex-1">
                          <Text className="text-[10px] font-poppins-medium text-[#64748b] mb-1">
                            Latitude (°N)
                          </Text>
                          <TextInput
                            placeholder="e.g. 8.225210"
                            placeholderTextColor="#94a3b8"
                            value={newLatitude}
                            onChangeText={handleLatitudeChange}
                            keyboardType="numeric"
                            className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                          />
                        </View>
                        <View className="flex-1">
                          <Text className="text-[10px] font-poppins-medium text-[#64748b] mb-1">
                            Longitude (°E)
                          </Text>
                          <TextInput
                            placeholder="e.g. 124.239519"
                            placeholderTextColor="#94a3b8"
                            value={newLongitude}
                            onChangeText={handleLongitudeChange}
                            keyboardType="numeric"
                            className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                          />
                        </View>
                      </View>
                      <Text className="text-[10px] font-poppins text-[#94a3b8] mt-1.5">
                        Tip: Paste a &quot;lat, lng&quot; pair or Google Maps link into either field.
                      </Text>
                      {formErrors.coordinates && (
                        <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                          {formErrors.coordinates}
                        </Text>
                      )}
                    </View>

                    {/* Optional Deployment Notes / Landmark */}
                    <View className="mt-3">
                      <View className="flex-row items-center justify-between mb-1">
                        <Text className="text-xs font-poppins-semibold text-[#334155]">
                          Field Landmark / Deployment Notes
                        </Text>
                        <Text className="text-[10px] font-poppins text-[#94a3b8]">
                          Optional
                        </Text>
                      </View>
                      <TextInput
                        placeholder={
                          newMountingType === "Utility Pole"
                            ? "e.g. Pole #42, 2nd post from corner beside bakery"
                            : "e.g. Ground floor electrical room, padlock #4"
                        }
                        placeholderTextColor="#94a3b8"
                        value={newNotes}
                        onChangeText={setNewNotes}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                      />
                    </View>
                  </View>

                  {/* RIGHT COLUMN: HARDWARE EQUIPMENT & PORT CAPACITY */}
                  <View
                    className={
                      isWideModal
                        ? "flex-1 pl-6 border-l border-slate-100"
                        : "w-full pt-4 border-t border-slate-100"
                    }
                  >
                    {/* Section 3 Header + Quick Kit Button */}
                    <View className="flex-row items-center justify-between mb-3">
                      <View className="flex-row items-center">
                        <View className="w-5 h-5 rounded-full bg-[#4d6029]/10 items-center justify-center mr-2">
                          <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                            3
                          </Text>
                        </View>
                        <Text className="text-[11px] font-poppins-bold uppercase tracking-wider text-[#64748b]">
                          Hardware & Port Capacity
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={handleApplyStandardKit}
                        className="bg-[#4d6029]/10 hover:bg-[#4d6029]/20 border border-[#4d6029]/30 px-2.5 py-1 rounded-lg flex-row items-center"
                        activeOpacity={0.75}
                      >
                        <Ionicons
                          name="sparkles-outline"
                          size={11}
                          color="#4d6029"
                        />
                        <Text className="text-[10px] font-poppins-bold text-[#4d6029] ml-1">
                          Apply Standard Kit
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Hardware Equipment Multi-Select Section */}
                    <View>
                      <View className="flex-row items-center justify-between mb-1.5">
                        <Text className="text-xs font-poppins-semibold text-[#334155]">
                          Hardware Equipment{" "}
                          <Text className="text-rose-500">*</Text>
                        </Text>
                        {newSelectedEquipment.length > 0 && (
                          <View className="bg-[#AEAC78]/25 border border-[#AEAC78]/80 px-2 py-0.5 rounded-md">
                            <Text className="text-[10px] font-poppins-bold text-[#2d3416]">
                              {newSelectedEquipment.length} item
                              {newSelectedEquipment.length === 1 ? "" : "s"}{" "}
                              assigned
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Catalog Toggle Trigger Button */}
                      <TouchableOpacity
                        onPress={() =>
                          setIsEquipmentDropdownOpen(!isEquipmentDropdownOpen)
                        }
                        className={`bg-slate-50 border rounded-xl px-3.5 py-2.5 flex-row items-center justify-between ${
                          formErrors.equipment
                            ? "border-rose-400 bg-rose-50/40"
                            : "border-slate-200"
                        }`}
                        activeOpacity={0.8}
                      >
                        <View className="flex-row items-center flex-1 mr-2">
                          <MaterialCommunityIcons
                            name="chip"
                            size={16}
                            color="#4d6029"
                          />
                          <Text className="text-xs font-poppins-medium text-[#0f172a] ml-2">
                            {isEquipmentDropdownOpen
                              ? "Hide Equipment Catalog"
                              : "+ Select / Add Equipment from Catalog"}
                          </Text>
                        </View>
                        <Ionicons
                          name={
                            isEquipmentDropdownOpen
                              ? "chevron-up"
                              : "chevron-down"
                          }
                          size={16}
                          color="#64748b"
                        />
                      </TouchableOpacity>
                      {formErrors.equipment && (
                        <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                          {formErrors.equipment}
                        </Text>
                      )}

                      {/* Expanded Catalog Panel */}
                      {isEquipmentDropdownOpen && (
                        <View className="mt-2 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            className="mb-2.5"
                            contentContainerStyle={{
                              flexDirection: "row",
                              gap: 6,
                              alignItems: "center",
                              paddingVertical: 2,
                            }}
                          >
                            {[
                              "ALL",
                              "Optical Equipment",
                              "Circuit / Internal Management",
                              "Distribution Hardware",
                              "Protection Hardware",
                            ].map((cat) => (
                              <TouchableOpacity
                                key={cat}
                                onPress={() => setEquipmentCatalogFilter(cat)}
                                className={`px-2.5 py-1 rounded-xl border ${
                                  equipmentCatalogFilter === cat
                                    ? "bg-[#4d6029] border-[#4d6029]"
                                    : "bg-white border-slate-200"
                                }`}
                                activeOpacity={0.7}
                              >
                                <Text
                                  className={`text-[11px] ${
                                    equipmentCatalogFilter === cat
                                      ? "text-white font-poppins-bold"
                                      : "text-[#64748b] font-poppins-medium"
                                  }`}
                                >
                                  {cat === "ALL"
                                    ? "All"
                                    : cat === "Optical Equipment"
                                      ? "Optical"
                                      : cat === "Circuit / Internal Management"
                                        ? "Circuit"
                                        : cat === "Distribution Hardware"
                                          ? "Distribution"
                                          : "Protection"}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </ScrollView>

                          <ScrollView
                            className="max-h-48"
                            contentContainerStyle={{ paddingVertical: 2 }}
                            showsVerticalScrollIndicator={true}
                            nestedScrollEnabled={true}
                          >
                            {STANDARD_HARDWARE_CATALOG.filter(
                              (item) =>
                                equipmentCatalogFilter === "ALL" ||
                                item.category === equipmentCatalogFilter,
                            ).map((item) => {
                              const isSelected = newSelectedEquipment.includes(
                                item.name,
                              );
                              return (
                                <TouchableOpacity
                                  key={item.id}
                                  onPress={() =>
                                    handleToggleEquipment(item.name)
                                  }
                                  className="flex-row items-center justify-between p-2 rounded-xl border border-slate-200/80 mb-1.5 bg-white hover:bg-slate-50"
                                  activeOpacity={0.7}
                                >
                                  <View className="flex-row items-center flex-1 mr-2">
                                    <View
                                      className={`w-4 h-4 rounded border mr-2.5 items-center justify-center ${
                                        isSelected
                                          ? "bg-[#4d6029] border-[#4d6029]"
                                          : "border-slate-300 bg-white"
                                      }`}
                                    >
                                      {isSelected && (
                                        <Ionicons
                                          name="checkmark"
                                          size={11}
                                          color="#ffffff"
                                        />
                                      )}
                                    </View>
                                    <Text
                                      className={`text-xs flex-1 ${
                                        isSelected
                                          ? "font-poppins-bold text-[#0f172a]"
                                          : "font-poppins-medium text-[#1e293b]"
                                      }`}
                                    >
                                      {item.name}
                                    </Text>
                                  </View>
                                  <View className="bg-slate-100 px-2 py-0.5 rounded">
                                    <Text className="text-[9px] font-poppins text-[#64748b]">
                                      {item.category === "Optical Equipment"
                                        ? "Optical"
                                        : item.category ===
                                            "Circuit / Internal Management"
                                          ? "Circuit"
                                          : item.category ===
                                              "Distribution Hardware"
                                            ? "Distribution"
                                            : "Protection"}
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        </View>
                      )}

                      {/* Assigned Hardware Auto-Wrapping Chips */}
                      <View className="mt-2.5">
                        <View className="flex-row items-center justify-between mb-1.5">
                          <Text className="text-[11px] font-poppins-semibold text-[#64748b]">
                            Assigned Hardware
                          </Text>
                          {newSelectedEquipment.length > 0 && (
                            <TouchableOpacity
                              onPress={() => {
                                setNewSelectedEquipment([]);
                                setNewPorts("");
                              }}
                            >
                              <Text className="text-[10px] font-poppins-semibold text-slate-400 hover:text-rose-500">
                                Clear all
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>

                        {newSelectedEquipment.length === 0 ? (
                          <View className="py-3 px-4 bg-[#f8fafc] border border-dashed border-slate-300 rounded-2xl items-center justify-center">
                            <Text className="text-[11px] font-poppins text-[#94a3b8] text-center">
                              No hardware assigned yet. Use &quot;Apply Standard Kit&quot; or pick from the catalog above.
                            </Text>
                          </View>
                        ) : (
                          <View className="flex-row flex-wrap gap-1.5">
                            {newSelectedEquipment.map((eqName, idx) => (
                              <View
                                key={`${eqName}-${idx}`}
                                className="bg-[#AEAC78]/25 border border-[#AEAC78]/80 rounded-xl px-2.5 py-1.5 flex-row items-center max-w-full"
                              >
                                <Ionicons
                                  name="checkmark-circle"
                                  size={12}
                                  color="#4d6029"
                                />
                                <Text
                                  className="text-[11px] font-poppins-semibold text-[#1e293b] mx-1.5 shrink"
                                  numberOfLines={1}
                                >
                                  {eqName}
                                </Text>
                                <TouchableOpacity
                                  onPress={() => handleRemoveEquipment(eqName)}
                                  className="w-4 h-4 rounded-full bg-[#AEAC78]/50 hover:bg-[#AEAC78]/80 items-center justify-center"
                                  accessibilityLabel={`Remove ${eqName}`}
                                >
                                  <Ionicons
                                    name="close"
                                    size={10}
                                    color="#2d3416"
                                  />
                                </TouchableOpacity>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>

                      {/* Custom Hardware Write-In Row */}
                      <View className="mt-2.5">
                        <Text className="text-[11px] font-poppins-semibold text-[#64748b] mb-1">
                          + Add Custom / Unlisted Hardware
                        </Text>
                        <View className="flex-row items-center gap-2">
                          <TextInput
                            placeholder="e.g. Solar Inverter, Optical Splicer"
                            placeholderTextColor="#94a3b8"
                            value={customEquipmentInput}
                            onChangeText={setCustomEquipmentInput}
                            onSubmitEditing={handleAddCustomEquipment}
                            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-poppins-medium text-[#0f172a]"
                          />
                          <TouchableOpacity
                            onPress={handleAddCustomEquipment}
                            className={`px-3.5 py-2 rounded-xl flex-row items-center border ${
                              customEquipmentInput.trim()
                                ? "bg-[#4d6029] border-[#4d6029]"
                                : "bg-slate-100 border-slate-200"
                            }`}
                            disabled={!customEquipmentInput.trim()}
                            activeOpacity={0.8}
                          >
                            <Ionicons
                              name="add"
                              size={14}
                              color={
                                customEquipmentInput.trim()
                                  ? "#ffffff"
                                  : "#94a3b8"
                              }
                            />
                            <Text
                              className={`text-xs font-poppins-bold ml-1 ${
                                customEquipmentInput.trim()
                                  ? "text-white"
                                  : "text-slate-400"
                              }`}
                            >
                              Add
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>

                    {/* ALWAYS-VISIBLE Port Capacity Section */}
                    <View
                      className={`mt-4 p-3.5 rounded-2xl border ${
                        formErrors.ports
                          ? "border-rose-400 bg-rose-50/30"
                          : "border-slate-200/90 bg-slate-50/70"
                      }`}
                    >
                      <View className="flex-row items-center justify-between mb-2">
                        <Text className="text-xs font-poppins-semibold text-[#334155]">
                          Total Optical / Terminal Ports{" "}
                          <Text className="text-rose-500">*</Text>
                        </Text>
                        {hasOpticalEquipmentSelected && (
                          <View className="bg-[#4d6029]/10 border border-[#4d6029]/30 px-2 py-0.5 rounded-md">
                            <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                              {newSelectedEquipment.includes(
                                "FBT Optical Splitter",
                              ) &&
                              !newSelectedEquipment.includes(
                                "PLC Optical Splitter",
                              )
                                ? "FBT Splitter"
                                : newSelectedEquipment.includes(
                                      "PLC Optical Splitter",
                                    ) &&
                                    !newSelectedEquipment.includes(
                                      "FBT Optical Splitter",
                                    )
                                  ? "PLC Splitter"
                                  : "Optical Active"}
                            </Text>
                          </View>
                        )}
                      </View>

                      {!hasOpticalEquipmentSelected ? (
                        <View className="bg-white border border-dashed border-slate-300 rounded-xl p-3 flex-row items-center justify-between gap-2">
                          <Text className="text-[11px] font-poppins text-[#64748b] flex-1">
                            Select an optical splitter or fiber item above to unlock port capacity options.
                          </Text>
                          <TouchableOpacity
                            onPress={handleQuickAddPlcSplitter}
                            className="bg-[#4d6029] px-2.5 py-1.5 rounded-lg"
                            activeOpacity={0.8}
                          >
                            <Text className="text-[10px] font-poppins-bold text-white">
                              + Add PLC Splitter
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <View className="flex-row flex-wrap gap-2">
                          {getDynamicPortOptions(
                            newCategory,
                            newSelectedEquipment,
                          ).map((opt) => {
                            const isSelected = newPorts === opt.value;
                            return (
                              <TouchableOpacity
                                key={opt.value}
                                onPress={() => {
                                  setNewPorts(opt.value);
                                  clearFormError("ports");
                                }}
                                className={`px-3 py-2 rounded-xl border flex-row items-center ${
                                  isSelected
                                    ? "bg-[#4d6029] border-[#4d6029]"
                                    : "bg-white border-slate-200 hover:bg-slate-50"
                                }`}
                                activeOpacity={0.75}
                              >
                                <Ionicons
                                  name={
                                    isSelected
                                      ? "checkmark-circle"
                                      : "ellipse-outline"
                                  }
                                  size={13}
                                  color={isSelected ? "#ffffff" : "#94a3b8"}
                                />
                                <Text
                                  className={`text-xs ml-1.5 ${
                                    isSelected
                                      ? "text-white font-poppins-bold"
                                      : "text-[#1e293b] font-poppins-medium"
                                  }`}
                                >
                                  {opt.value} Ports
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                      {formErrors.ports && (
                        <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1.5">
                          {formErrors.ports}
                        </Text>
                      )}
                    </View>

                    {/* Compact Live Registration Summary */}
                    <View className="mt-4 p-3 rounded-2xl bg-[#4d6029]/[0.04] border border-[#4d6029]/15">
                      <Text className="text-[10px] font-poppins-bold uppercase tracking-wider text-[#4d6029] mb-1.5">
                        Box Preview
                      </Text>
                      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
                        <Text className="text-[11px] font-poppins-bold text-[#0f172a]">
                          {newCode.trim().toUpperCase() || "No Code"}
                        </Text>
                        <Text className="text-[11px] font-poppins text-[#64748b]">
                          {newCategory === "MAIN_BOX"
                            ? "Main Feeder"
                            : `Sub-Box · ${newParentCode || "No Feeder"}`}
                        </Text>
                        <Text className="text-[11px] font-poppins text-[#64748b]">
                          {newPorts ? `${newPorts} Ports` : "Ports unset"}
                        </Text>
                        <Text className="text-[11px] font-poppins text-[#64748b]">
                          {newMountingType}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>
              </ScrollView>

              {/* Footer: Inline Errors / Discard Prompt / Action Buttons */}
              <View className="px-5 md:px-6 py-3.5 border-t border-slate-100 bg-slate-50/70">
                {(formSubmitError || Object.keys(formErrors).length > 0) && (
                  <View className="mb-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex-row items-center">
                    <Ionicons
                      name="alert-circle"
                      size={15}
                      color="#dc2626"
                    />
                    <Text className="text-xs font-poppins-medium text-rose-700 ml-2 flex-1">
                      {formSubmitError ||
                        `Please review the ${Object.keys(formErrors).length} highlighted field${Object.keys(formErrors).length === 1 ? "" : "s"} above.`}
                    </Text>
                  </View>
                )}

                {confirmDiscardRegister ? (
                  <View className="flex-row items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                    <Text className="text-xs font-poppins-semibold text-amber-900 flex-1">
                      Discard unsaved changes?
                    </Text>
                    <View className="flex-row items-center gap-2">
                      <TouchableOpacity
                        onPress={() => setConfirmDiscardRegister(false)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-amber-200"
                      >
                        <Text className="text-xs font-poppins-semibold text-[#334155]">
                          Keep Editing
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={closeRegisterModalImmediately}
                        className="px-3 py-1.5 rounded-lg bg-rose-600"
                      >
                        <Text className="text-xs font-poppins-bold text-white">
                          Discard
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View className="flex-row items-center justify-between gap-3">
                    <TouchableOpacity
                      onPress={handleRequestCloseRegisterModal}
                      disabled={isSubmittingBox}
                      className="px-5 py-2.5 bg-white border border-slate-200 rounded-xl items-center justify-center hover:bg-slate-50"
                    >
                      <Text className="text-[#475569] text-xs font-poppins-bold">
                        Cancel
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={handleRegisterBox}
                      disabled={isSubmittingBox}
                      className={`px-6 py-2.5 rounded-xl items-center justify-center flex-row shadow-sm ${
                        isSubmittingBox
                          ? "bg-[#4d6029]/70"
                          : "bg-[#4d6029] hover:bg-[#3f4f21]"
                      }`}
                      activeOpacity={0.85}
                    >
                      {isSubmittingBox ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Ionicons
                          name="checkmark-circle"
                          size={16}
                          color="#ffffff"
                        />
                      )}
                      <Text className="text-white text-xs font-poppins-bold ml-1.5">
                        {isSubmittingBox
                          ? editingBox
                            ? "Saving Changes..."
                            : "Registering Box..."
                          : editingBox
                            ? "Save Changes"
                            : "Save Box & Generate QR"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL 3: 50x50mm THERMAL QR STICKER PREVIEW */}
      {selectedBoxForQR && (
        <Modal
          visible={!!selectedBoxForQR}
          transparent
          animationType="fade"
          statusBarTranslucent={true}
          onRequestClose={() => setSelectedBoxForQR(null)}
        >
          <View className="flex-1 bg-black/60 items-center justify-center p-4">
            <View className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-100">
              <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-4">
                <Text className="text-base font-poppins-bold text-[#0f172a]">
                  Thermal QR Sticker Label
                </Text>
                <TouchableOpacity
                  onPress={() => setSelectedBoxForQR(null)}
                  className="p-1.5 rounded-full bg-slate-100"
                >
                  <Ionicons name="close" size={18} color="#475569" />
                </TouchableOpacity>
              </View>

              {/* Printable Sticker Preview Card (50x50mm Format) */}
              <View className="bg-white p-5 rounded-2xl border-2 border-dashed border-slate-300 items-center mb-5">
                <View className="flex-row items-center mb-2">
                  <View className="w-5 h-5 rounded bg-[#4d6029] items-center justify-center mr-1.5">
                    <MaterialCommunityIcons
                      name="qrcode-scan"
                      size={12}
                      color="#ffffff"
                    />
                  </View>
                  <Text className="text-[11px] font-poppins-bold text-[#0f172a] uppercase tracking-wider">
                    MULTIFACTORS · ILIGAN
                  </Text>
                </View>

                {/* Real Scannable QR Code */}
                <View className="w-36 h-36 bg-[#f8fafc] border border-slate-200 rounded-2xl items-center justify-center p-2 mb-3 shadow-inner">
                  <Image
                    source={{
                      uri: `https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=${encodeURIComponent(
                        selectedBoxForQR.qrToken || selectedBoxForQR.code,
                      )}`,
                    }}
                    className="w-32 h-32"
                    resizeMode="contain"
                  />
                </View>

                <Text className="text-lg font-poppins-bold text-[#0f172a]">
                  {selectedBoxForQR.code}
                </Text>
                <Text className="text-xs font-poppins-semibold text-[#4d6029]">
                  {selectedBoxForQR.category === "MAIN_BOX"
                    ? "MAIN DISTRIBUTION BOX"
                    : "SUB-DISTRIBUTION BOX"}
                </Text>
                <Text className="text-[11px] font-poppins text-[#64748b] text-center mt-1">
                  {selectedBoxForQR.siteName}
                </Text>
                <Text className="text-[9px] font-mono text-[#94a3b8] mt-1.5">
                  {selectedBoxForQR.qrToken}
                </Text>
              </View>

              {/* Action Buttons */}
              <View className="flex-row space-x-2">
                <TouchableOpacity
                  onPress={async () => {
                    const currentBox = selectedBoxForQR;
                    if (isWeb && typeof window !== "undefined") {
                      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=${encodeURIComponent(
                        currentBox.qrToken || currentBox.code,
                      )}`;
                      const tierLabel =
                        currentBox.category === "MAIN_BOX"
                          ? "MAIN DISTRIBUTION BOX"
                          : "SUB-DISTRIBUTION BOX";
                      const printWin = window.open(
                        "",
                        "_blank",
                        "width=480,height=560",
                      );
                      if (printWin) {
                        printWin.document.write(`
                          <!DOCTYPE html>
                          <html>
                            <head>
                              <meta charset="utf-8" />
                              <title>QR Sticker - ${currentBox.code}</title>
                              <style>
                                @page { size: 50mm 50mm; margin: 0; }
                                * { box-sizing: border-box; margin: 0; padding: 0; }
                                body {
                                  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                                  display: flex;
                                  align-items: center;
                                  justify-content: center;
                                  min-height: 100vh;
                                  background: #ffffff;
                                  -webkit-print-color-adjust: exact;
                                  print-color-adjust: exact;
                                }
                                .sticker {
                                  width: 48mm;
                                  height: 48mm;
                                  border: 1.5px dashed #94a3b8;
                                  border-radius: 8px;
                                  padding: 2.5mm;
                                  display: flex;
                                  flex-direction: column;
                                  align-items: center;
                                  justify-content: space-between;
                                  text-align: center;
                                }
                                .header { font-size: 7.5px; font-weight: 800; color: #0f172a; letter-spacing: 0.5px; text-transform: uppercase; }
                                .qr-box img { width: 26mm; height: 26mm; display: block; }
                                .code { font-size: 12px; font-weight: 800; color: #0f172a; line-height: 1.1; }
                                .tier { font-size: 6.5px; font-weight: 700; color: #4d6029; text-transform: uppercase; }
                                .site { font-size: 6.5px; color: #475569; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                              </style>
                            </head>
                            <body>
                              <div class="sticker">
                                <div class="header">MULTIFACTORS · ILIGAN</div>
                                <div class="qr-box"><img id="qr-img" src="${qrUrl}" alt="${currentBox.code}" /></div>
                                <div>
                                  <div class="code">${currentBox.code}</div>
                                  <div class="tier">${tierLabel}</div>
                                  <div class="site">${currentBox.siteName || ""}</div>
                                </div>
                              </div>
                              <script>
                                var img = document.getElementById('qr-img');
                                function triggerPrint() { setTimeout(function() { window.focus(); window.print(); }, 150); }
                                if (img.complete) { triggerPrint(); } else { img.onload = triggerPrint; img.onerror = triggerPrint; }
                              </script>
                            </body>
                          </html>
                        `);
                        printWin.document.close();
                      } else {
                        window.print();
                      }
                    } else {
                      Alert.alert(
                        "Print Thermal Label",
                        `Sending 50x50mm label for ${currentBox.code} to thermal printer.`,
                      );
                    }
                    setSelectedBoxForQR(null);
                    // Asynchronously log dispatch to PostgreSQL qr_dispatches table
                    try {
                      await boxService.recordDispatch(
                        currentBox.id,
                        "50x50mm Door Placard",
                      );
                    } catch (err) {
                      console.warn("Failed to record qr_dispatch:", err);
                    }
                  }}
                  className="flex-1 bg-[#4d6029] py-3 rounded-xl items-center justify-center flex-row shadow-sm mr-2"
                  activeOpacity={0.85}
                >
                  <Ionicons name="print-outline" size={18} color="#ffffff" />
                  <Text className="text-white text-xs font-poppins-bold ml-1.5">
                    Print 50x50mm
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setSelectedBoxForQR(null)}
                  className="px-4 py-3 bg-slate-100 rounded-xl items-center justify-center"
                >
                  <Text className="text-[#475569] text-xs font-poppins-bold">
                    Close
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
      {/* MODAL 4: CONNECT NEW SUBSCRIBER */}
      {isAddClientModalOpen && selectedBoxForDetails && (
        <Modal
          visible={isAddClientModalOpen}
          transparent
          animationType="fade"
          statusBarTranslucent={true}
          onRequestClose={handleCloseAddClientModal}
        >
          <View className="flex-1 bg-black/60 items-center justify-center p-4">
            <View
              style={{ overflow: "visible" }}
              className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-slate-100 max-h-[90vh]"
            >
              {/* Modal Header */}
              <View className="flex-row items-center justify-between pb-3.5 border-b border-slate-100">
                <View className="flex-row items-center flex-1 mr-2">
                  <View className="w-10 h-10 rounded-2xl bg-[#4d6029]/10 items-center justify-center mr-3">
                    <Ionicons name="person-add" size={20} color="#4d6029" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-base font-poppins-bold text-[#0f172a]">
                      Connect Subscriber
                    </Text>
                    <Text
                      className="text-xs font-poppins text-[#64748b]"
                      numberOfLines={1}
                    >
                      {selectedBoxForDetails.code} ·{" "}
                      {selectedBoxForDetails.siteName}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={handleCloseAddClientModal}
                  className="p-2 rounded-full bg-slate-100 hover:bg-slate-200"
                >
                  <Ionicons name="close" size={18} color="#475569" />
                </TouchableOpacity>
              </View>

              {/* Modal Body */}
              <ScrollView
                className="py-4 space-y-4"
                style={{ zIndex: 50, overflow: "visible" }}
                contentContainerStyle={{
                  paddingBottom: isClientPlanDropdownOpen ? 140 : 16,
                }}
                showsVerticalScrollIndicator={false}
              >
                {/* Box Context Card */}
                <View className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 mb-3 flex-row items-center justify-between">
                  <View className="flex-row items-center">
                    <MaterialCommunityIcons
                      name="cube-outline"
                      size={18}
                      color="#4d6029"
                    />
                    <Text className="text-xs font-poppins-semibold text-[#0f172a] ml-1.5">
                      Target Box:{" "}
                      <Text className="font-poppins-bold text-[#4d6029]">
                        {selectedBoxForDetails.code}
                      </Text>
                    </Text>
                  </View>
                  <View className="bg-[#FCF0DA] border border-[#edd5a6] px-2.5 py-0.5 rounded-lg">
                    <Text className="text-[10px] font-poppins-bold text-[#78350f]">
                      {getAvailablePorts(selectedBoxForDetails).length} Ports
                      Available
                    </Text>
                  </View>
                </View>

                {/* 1. Port Selection Dropdown */}
                <View
                  className="mb-3.5 relative"
                  style={{ zIndex: isClientPortDropdownOpen ? 100 : 40 }}
                >
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Assign Optical Port *
                    </Text>
                    <Text className="text-[10px] font-poppins-semibold text-[#64748b]">
                      {selectedBoxForDetails.totalPorts -
                        getAvailablePorts(selectedBoxForDetails).length}{" "}
                      Occupied ·{" "}
                      {getAvailablePorts(selectedBoxForDetails).length} Free
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      setIsClientPortDropdownOpen(!isClientPortDropdownOpen);
                      setIsSubscriberDirectoryOpen(false);
                      setIsClientTypeDropdownOpen(false);
                      setIsClientPlanDropdownOpen(false);
                    }}
                    className={`flex-row items-center justify-between border rounded-xl px-3.5 py-2.5 ${
                      clientFormErrors.port
                        ? "bg-rose-50/40 border-rose-400"
                        : "bg-slate-50 border-slate-200"
                    }`}
                    activeOpacity={0.75}
                  >
                    <View className="flex-row items-center">
                      <MaterialCommunityIcons
                        name="ethernet"
                        size={18}
                        color="#4d6029"
                      />
                      <Text className="text-xs font-poppins-bold text-[#0f172a] ml-2">
                        {newClientPort || "Select an available port..."}
                      </Text>
                      {newClientPort && (
                        <View className="ml-2 bg-[#4d6029]/10 border border-[#4d6029]/30 px-2 py-0.5 rounded-md">
                          <Text className="text-[9px] font-poppins-bold text-[#4d6029]">
                            Available
                          </Text>
                        </View>
                      )}
                    </View>
                    <Ionicons
                      name={
                        isClientPortDropdownOpen ? "chevron-up" : "chevron-down"
                      }
                      size={16}
                      color="#64748b"
                    />
                  </TouchableOpacity>

                  {/* Visual Optical Port Allocation Grid Selector */}
                  {isClientPortDropdownOpen && (
                    <View
                      style={{
                        position: "absolute",
                        top: "100%",
                        left: 0,
                        right: 0,
                        marginTop: 6,
                        zIndex: 100,
                      }}
                      className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xl"
                    >
                      <View className="flex-row items-center justify-between mb-2.5 pb-2 border-b border-slate-100">
                        <Text className="text-[11px] font-poppins-bold text-[#0f172a]">
                          Optical Port Allocation (1–
                          {selectedBoxForDetails.totalPorts})
                        </Text>
                        <View className="flex-row items-center gap-3">
                          <View className="flex-row items-center">
                            <View className="w-2.5 h-2.5 rounded-sm bg-white border border-slate-300 mr-1" />
                            <Text className="text-[10px] font-poppins text-[#64748b]">
                              Available
                            </Text>
                          </View>
                          <View className="flex-row items-center">
                            <View className="w-2.5 h-2.5 rounded-sm bg-slate-200 border border-slate-300 mr-1" />
                            <Text className="text-[10px] font-poppins text-[#64748b]">
                              Occupied (Locked)
                            </Text>
                          </View>
                        </View>
                      </View>
                      <ScrollView
                        className="max-h-52"
                        nestedScrollEnabled={true}
                        showsVerticalScrollIndicator={true}
                      >
                        <View className="flex-row flex-wrap -mx-1 pb-1">
                          {Array.from(
                            { length: selectedBoxForDetails.totalPorts },
                            (_, idx) => idx + 1,
                          ).map((portNum) => {
                            const portLabel = formatPortLabel(portNum);
                            const occupant =
                              selectedBoxForDetails.clients.find(
                                (c) => extractPortNumber(c.port) === portNum,
                              ) || null;
                            const isOccupied = Boolean(occupant);
                            const isSelected =
                              !isOccupied &&
                              extractPortNumber(newClientPort) === portNum;

                            return (
                              <View key={portLabel} className="w-1/3 px-1 mb-2">
                                <TouchableOpacity
                                  disabled={isOccupied}
                                  onPress={() => {
                                    setNewClientPort(portLabel);
                                    clearClientFormError("port");
                                    setIsClientPortDropdownOpen(false);
                                  }}
                                  activeOpacity={0.75}
                                  className={`p-2 rounded-xl border ${
                                    isOccupied
                                      ? "bg-slate-100 border-slate-200 opacity-70"
                                      : isSelected
                                        ? "bg-[#4d6029] border-[#4d6029]"
                                        : "bg-white border-slate-200"
                                  }`}
                                >
                                  <View className="flex-row items-center justify-between">
                                    <Text
                                      className={`text-xs font-poppins-bold ${
                                        isOccupied
                                          ? "text-slate-500"
                                          : isSelected
                                            ? "text-white"
                                            : "text-[#0f172a]"
                                      }`}
                                    >
                                      {portLabel}
                                    </Text>
                                    <Ionicons
                                      name={
                                        isOccupied
                                          ? "lock-closed"
                                          : isSelected
                                            ? "checkmark-circle"
                                            : "ellipse-outline"
                                      }
                                      size={12}
                                      color={
                                        isOccupied
                                          ? "#94a3b8"
                                          : isSelected
                                            ? "#ffffff"
                                            : "#cbd5e1"
                                      }
                                    />
                                  </View>
                                  <Text
                                    className={`text-[9px] font-poppins mt-0.5 ${
                                      isOccupied
                                        ? "text-slate-500"
                                        : isSelected
                                          ? "text-white/90"
                                          : "text-emerald-700"
                                    }`}
                                    numberOfLines={1}
                                  >
                                    {isOccupied
                                      ? occupant?.name || "Occupied"
                                      : "Available"}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            );
                          })}
                        </View>
                      </ScrollView>
                    </View>
                  )}
                  {clientFormErrors.port && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {clientFormErrors.port}
                    </Text>
                  )}
                </View>

                {/* 2. Account Number Input with Auto-Detection & Directory Picker */}
                <View
                  className="mb-3.5 relative"
                  style={{ zIndex: isSubscriberDirectoryOpen ? 100 : 30 }}
                >
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Subscriber Account Number (10 Digits) *
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        setIsSubscriberDirectoryOpen(
                          !isSubscriberDirectoryOpen,
                        );
                        setIsClientPortDropdownOpen(false);
                        setIsClientTypeDropdownOpen(false);
                        setIsClientPlanDropdownOpen(false);
                      }}
                      className="flex-row items-center"
                    >
                      <Ionicons
                        name="folder-open-outline"
                        size={13}
                        color="#4d6029"
                      />
                      <Text className="text-[11px] font-poppins-semibold text-[#4d6029] ml-1">
                        {isSubscriberDirectoryOpen
                          ? "Close Directory"
                          : "Browse Directory"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View
                    className={`flex-row items-center border rounded-xl px-3.5 py-1 ${
                      clientFormErrors.account
                        ? "bg-rose-50/40 border-rose-400"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <Ionicons
                      name="barcode-outline"
                      size={16}
                      color="#64748b"
                    />
                    <TextInput
                      value={newClientAccount}
                      onChangeText={(val) => {
                        clearClientFormError("account");
                        handleAccountChange(val);
                      }}
                      placeholder="e.g. 2608000015 (10-digit)"
                      placeholderTextColor="#94a3b8"
                      keyboardType="numeric"
                      maxLength={10}
                      className="flex-1 ml-2 text-xs font-mono font-poppins-semibold text-[#0f172a] py-2"
                    />
                    {(() => {
                      const existingConn =
                        getExistingSubscriberConnection(newClientAccount);
                      if (existingConn) {
                        return (
                          <View className="bg-rose-50 border border-rose-200 px-2 py-0.5 rounded flex-row items-center">
                            <Ionicons
                              name="lock-closed"
                              size={11}
                              color="#e11d48"
                            />
                            <Text className="text-[10px] font-poppins-bold text-rose-700 ml-1">
                              {existingConn.port} ({existingConn.boxCode})
                            </Text>
                          </View>
                        );
                      }
                      if (matchedSubscriber) {
                        return (
                          <View className="bg-[#FCF0DA] border border-[#edd5a6] px-2 py-0.5 rounded flex-row items-center">
                            <Ionicons
                              name="checkmark-circle"
                              size={12}
                              color="#4d6029"
                            />
                            <Text className="text-[10px] font-poppins-bold text-[#78350f] ml-1">
                              Matched
                            </Text>
                          </View>
                        );
                      }
                      if (newClientAccount.length === 10) {
                        return (
                          <View className="bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded flex-row items-center">
                            <Ionicons name="flash" size={11} color="#059669" />
                            <Text className="text-[10px] font-poppins-semibold text-emerald-700 ml-1">
                              New 10-Digit
                            </Text>
                          </View>
                        );
                      }
                      return null;
                    })()}
                  </View>

                  {/* Floating Expandable Directory Browser */}
                  {isSubscriberDirectoryOpen && (
                    <View
                      style={{
                        position: "absolute",
                        top: "100%",
                        left: 0,
                        right: 0,
                        marginTop: 6,
                        zIndex: 100,
                      }}
                      className="p-3 bg-white rounded-2xl border border-slate-200 max-h-60 shadow-xl"
                    >
                      {liveDirectory.length === 0 ? (
                        <View className="py-5 items-center justify-center">
                          <Ionicons
                            name="folder-open-outline"
                            size={28}
                            color="#94a3b8"
                          />
                          <Text className="text-xs font-poppins-semibold text-[#64748b] mt-2">
                            Directory is empty (0 records)
                          </Text>
                          <Text className="text-[10px] font-poppins text-[#94a3b8] mt-0.5 text-center px-4">
                            No pre-registered subscribers found in the database.
                          </Text>
                        </View>
                      ) : (
                        <>
                          <View className="flex-row items-center justify-between mb-2">
                            <Text className="text-[11px] font-poppins-bold text-[#0f172a]">
                              Central Subscribers Directory (
                              {
                                liveDirectory.filter(
                                  (s: any) =>
                                    !getExistingSubscriberConnection(
                                      s.accountNumber,
                                    ) && s.status !== "ACTIVE",
                                ).length
                              }{" "}
                              pending)
                            </Text>
                            <Text className="text-[10px] font-poppins text-[#64748b]">
                              Tap pending subscriber to auto-fill
                            </Text>
                          </View>

                          <View className="flex-row items-center bg-white border border-slate-200 rounded-xl px-2.5 py-1 mb-2">
                            <Ionicons name="search" size={13} color="#94a3b8" />
                            <TextInput
                              value={directorySearchQuery}
                              onChangeText={setDirectorySearchQuery}
                              placeholder="Search by name, 10-digit account #, or plan..."
                              placeholderTextColor="#94a3b8"
                              className="flex-1 ml-2 text-xs font-poppins text-[#0f172a] py-1"
                            />
                            {directorySearchQuery.length > 0 && (
                              <TouchableOpacity
                                onPress={() => setDirectorySearchQuery("")}
                              >
                                <Ionicons
                                  name="close-circle"
                                  size={14}
                                  color="#94a3b8"
                                />
                              </TouchableOpacity>
                            )}
                          </View>

                          <ScrollView
                            className="max-h-36 space-y-1.5"
                            showsVerticalScrollIndicator={true}
                            nestedScrollEnabled={true}
                          >
                            {liveDirectory
                              .filter((s: any) => {
                                const q = directorySearchQuery
                                  .toLowerCase()
                                  .trim();
                                const sName = (
                                  s.customerName ||
                                  s.name ||
                                  ""
                                ).toLowerCase();
                                const sAcc = (
                                  s.accountNumber || ""
                                ).toLowerCase();
                                const sPlan = (
                                  s.servicePlan ||
                                  s.plan ||
                                  ""
                                ).toLowerCase();
                                const sCat = (
                                  s.subscriberType ||
                                  s.category ||
                                  ""
                                ).toLowerCase();
                                return (
                                  q === "" ||
                                  sName.includes(q) ||
                                  sAcc.includes(q) ||
                                  sPlan.includes(q) ||
                                  sCat.includes(q)
                                );
                              })
                              .slice()
                              .sort((a: any, b: any) => {
                                const aConnected =
                                  Boolean(
                                    getExistingSubscriberConnection(
                                      a.accountNumber,
                                    ),
                                  ) || a.status === "ACTIVE";
                                const bConnected =
                                  Boolean(
                                    getExistingSubscriberConnection(
                                      b.accountNumber,
                                    ),
                                  ) || b.status === "ACTIVE";
                                if (aConnected === bConnected) return 0;
                                return aConnected ? 1 : -1;
                              })
                              .map((sub: any) => {
                                const existingConn =
                                  getExistingSubscriberConnection(
                                    sub.accountNumber,
                                  );
                                const isAlreadyConnected =
                                  Boolean(existingConn) ||
                                  sub.status === "ACTIVE";
                                const isCurrentlySelected =
                                  !isAlreadyConnected &&
                                  (newClientAccount === sub.accountNumber ||
                                    newClientAccount ===
                                      String(sub.accountNumber).replace(
                                        /\D/g,
                                        "",
                                      ));
                                return (
                                  <TouchableOpacity
                                    key={sub.accountNumber}
                                    disabled={isAlreadyConnected}
                                    onPress={() =>
                                      handleSelectFromDirectory(sub)
                                    }
                                    className={`p-2 rounded-xl border flex-row items-center justify-between mb-1 ${
                                      isAlreadyConnected
                                        ? "bg-slate-50 border-slate-200/70 opacity-60"
                                        : isCurrentlySelected
                                          ? "bg-[#FCF0DA] border-[#edd5a6]"
                                          : "bg-white border-slate-200/80"
                                    }`}
                                    activeOpacity={0.7}
                                  >
                                    <View className="flex-1 mr-2">
                                      <View className="flex-row items-center">
                                        <Text
                                          className={`text-xs font-mono font-poppins-bold mr-2 ${
                                            isAlreadyConnected
                                              ? "text-slate-400"
                                              : "text-[#4d6029]"
                                          }`}
                                        >
                                          {sub.accountNumber}
                                        </Text>
                                        <Text
                                          className={`text-xs font-poppins-bold flex-1 ${
                                            isAlreadyConnected
                                              ? "text-slate-500"
                                              : "text-[#0f172a]"
                                          }`}
                                          numberOfLines={1}
                                        >
                                          {sub.customerName || sub.name}
                                        </Text>
                                      </View>
                                      <Text
                                        className="text-[10px] font-poppins text-[#64748b]"
                                        numberOfLines={1}
                                      >
                                        {sub.subscriberType || sub.category} ·{" "}
                                        {sub.servicePlan || sub.plan}
                                      </Text>
                                    </View>
                                    {isAlreadyConnected ? (
                                      <View className="bg-slate-200/80 px-2 py-0.5 rounded flex-row items-center">
                                        <Ionicons
                                          name="lock-closed"
                                          size={9}
                                          color="#64748b"
                                        />
                                        <Text className="text-[9px] font-poppins-semibold text-[#475569] ml-1">
                                          {existingConn?.port ||
                                            sub.assignedPort ||
                                            "Assigned"}
                                        </Text>
                                      </View>
                                    ) : (
                                      <View className="bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                        <Text className="text-[9px] font-poppins-semibold text-amber-800">
                                          Pending
                                        </Text>
                                      </View>
                                    )}
                                  </TouchableOpacity>
                                );
                              })}
                          </ScrollView>
                        </>
                      )}
                    </View>
                  )}
                  {clientFormErrors.account && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {clientFormErrors.account}
                    </Text>
                  )}
                </View>

                {/* 3. Customer / Entity Name */}
                <View className="mb-3.5">
                  <Text className="text-xs font-poppins-bold text-[#0f172a] mb-1.5">
                    Subscriber / Entity Name *
                  </Text>
                  <View
                    className={`flex-row items-center border rounded-xl px-3.5 py-1 ${
                      clientFormErrors.name
                        ? "bg-rose-50/40 border-rose-400"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <Ionicons name="person-outline" size={16} color="#64748b" />
                    <TextInput
                      value={newClientName}
                      onChangeText={(val) => {
                        setNewClientName(val);
                        clearClientFormError("name");
                      }}
                      placeholder="e.g. Juan Dela Cruz, Iligan Bank Corp."
                      placeholderTextColor="#94a3b8"
                      className="flex-1 ml-2 text-xs font-poppins-medium text-[#0f172a] py-2"
                    />
                  </View>
                  {clientFormErrors.name && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {clientFormErrors.name}
                    </Text>
                  )}
                </View>

                {/* 4. Subscriber Type Dropdown (Commercial vs Residential) */}
                <View
                  className="mb-3.5 relative"
                  style={{ zIndex: isClientTypeDropdownOpen ? 100 : 25 }}
                >
                  <Text className="text-xs font-poppins-bold text-[#0f172a] mb-1.5">
                    Subscriber Type (Classification) *
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      setIsClientTypeDropdownOpen(!isClientTypeDropdownOpen);
                      setIsClientPlanDropdownOpen(false);
                      setIsClientPortDropdownOpen(false);
                      setIsSubscriberDirectoryOpen(false);
                    }}
                    className={`border rounded-xl px-3.5 py-2.5 flex-row items-center justify-between ${
                      clientFormErrors.type
                        ? "bg-rose-50/40 border-rose-400"
                        : "bg-slate-50 border-slate-200"
                    }`}
                    activeOpacity={0.8}
                  >
                    <View className="flex-row items-center flex-1 mr-2">
                      <Ionicons
                        name={
                          newClientType === "Commercial"
                            ? "business-outline"
                            : newClientType === "Residential"
                              ? "home-outline"
                              : "people-outline"
                        }
                        size={16}
                        color={newClientType ? "#4d6029" : "#64748b"}
                      />
                      <Text
                        className={`text-xs ml-2 ${
                          newClientType
                            ? "font-poppins-semibold text-[#0f172a]"
                            : "font-poppins-medium text-[#94a3b8]"
                        }`}
                      >
                        {newClientType || "+ Select Subscriber Type"}
                      </Text>
                    </View>
                    <Ionicons
                      name={
                        isClientTypeDropdownOpen ? "chevron-up" : "chevron-down"
                      }
                      size={16}
                      color="#64748b"
                    />
                  </TouchableOpacity>

                  {/* Floating Dropdown Panel for Subscriber Type */}
                  {isClientTypeDropdownOpen && (
                    <View
                      style={{
                        position: "absolute",
                        top: "100%",
                        left: 0,
                        right: 0,
                        marginTop: 6,
                        zIndex: 100,
                      }}
                      className="bg-white border border-slate-200 rounded-2xl p-3"
                    >
                      {[
                        {
                          type: "Residential" as const,
                          name: "Residential",
                          badge: "Home",
                        },
                        {
                          type: "Commercial" as const,
                          name: "Commercial",
                          badge: "Business",
                        },
                      ].map((item) => {
                        const isSelected = newClientType === item.type;
                        return (
                          <TouchableOpacity
                            key={item.type}
                            onPress={() => {
                              setNewClientType(item.type);
                              clearClientFormError("type");
                              setIsClientTypeDropdownOpen(false);
                              setSubscriberPlanFilter(item.type);
                            }}
                            className="flex-row items-center justify-between p-2.5 rounded-xl border bg-white border-slate-200/80 mb-2"
                            activeOpacity={0.7}
                          >
                            <View className="flex-row items-center flex-1 mr-2">
                              <Ionicons
                                name={
                                  isSelected
                                    ? "radio-button-on"
                                    : "radio-button-off"
                                }
                                size={18}
                                color={isSelected ? "#4d6029" : "#94a3b8"}
                              />
                              <Text
                                className={`text-xs ml-2.5 font-poppins-medium ${
                                  isSelected
                                    ? "text-[#4d6029] font-poppins-semibold"
                                    : "text-[#0f172a]"
                                }`}
                              >
                                {item.name}
                              </Text>
                            </View>
                            <View className="bg-slate-100 px-2 py-0.5 rounded">
                              <Text className="text-[9px] font-poppins text-[#64748b]">
                                {item.badge}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                  {clientFormErrors.type && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {clientFormErrors.type}
                    </Text>
                  )}
                </View>

                {/* 5. Subscriber Plan Dropdown */}
                <View
                  className="mb-3.5 relative"
                  style={{ zIndex: isClientPlanDropdownOpen ? 100 : 20 }}
                >
                  <Text className="text-xs font-poppins-bold text-[#0f172a] mb-1.5">
                    Subscriber Plan *
                  </Text>
                  <View className="relative" style={{ zIndex: 100 }}>
                    <TouchableOpacity
                      onPress={() => {
                        setIsClientPlanDropdownOpen(!isClientPlanDropdownOpen);
                        setIsClientTypeDropdownOpen(false);
                        setIsClientPortDropdownOpen(false);
                        setIsSubscriberDirectoryOpen(false);
                      }}
                      className={`border rounded-xl px-3.5 py-2.5 flex-row items-center justify-between ${
                        clientFormErrors.plan
                          ? "bg-rose-50/40 border-rose-400"
                          : "bg-slate-50 border-slate-200"
                      }`}
                      activeOpacity={0.8}
                    >
                      <View className="flex-row items-center flex-1 mr-2">
                        <MaterialCommunityIcons
                          name="speedometer"
                          size={16}
                          color={newClientPlan ? "#4d6029" : "#64748b"}
                        />
                        <Text
                          className={`text-xs ml-2 flex-1 ${
                            newClientPlan
                              ? "font-poppins-semibold text-[#0f172a]"
                              : "font-poppins-medium text-[#94a3b8]"
                          }`}
                          numberOfLines={1}
                        >
                          {newClientPlan || "+ Add or Select Plan"}
                        </Text>
                      </View>
                      <Ionicons
                        name={
                          isClientPlanDropdownOpen
                            ? "chevron-up"
                            : "chevron-down"
                        }
                        size={16}
                        color="#64748b"
                      />
                    </TouchableOpacity>

                    {/* Floating Dropdown Panel for Subscriber Plan */}
                    {isClientPlanDropdownOpen && (
                      <View
                        style={{
                          position: "absolute",
                          top: "100%",
                          left: 0,
                          right: 0,
                          marginTop: 6,
                          zIndex: 100,
                        }}
                        className="bg-white border border-slate-200 rounded-2xl p-3"
                      >
                        {/* Plan Category Filter Tabs */}
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          className="mb-3"
                          contentContainerStyle={{
                            flexDirection: "row",
                            gap: 6,
                            alignItems: "center",
                            paddingLeft: 2,
                            paddingRight: 20,
                            paddingVertical: 2,
                          }}
                        >
                          {["ALL", "Residential", "Commercial"].map((cat) => (
                            <TouchableOpacity
                              key={cat}
                              onPress={() => setSubscriberPlanFilter(cat)}
                              className={`px-2.5 py-1 rounded-xl border ${
                                subscriberPlanFilter === cat
                                  ? "bg-[#4d6029] border-[#4d6029] shadow-xs"
                                  : "bg-white border-slate-200 shadow-xs"
                              }`}
                              activeOpacity={0.7}
                            >
                              <Text
                                className={`text-[11px] ${
                                  subscriberPlanFilter === cat
                                    ? "text-white font-poppins-bold"
                                    : "text-[#64748b] font-poppins-medium"
                                }`}
                              >
                                {cat === "ALL" ? "All" : cat}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>

                        {/* Plan Item Checklist */}
                        <ScrollView
                          className="max-h-56"
                          contentContainerStyle={{ paddingVertical: 2 }}
                          showsVerticalScrollIndicator={true}
                          nestedScrollEnabled={true}
                        >
                          {AVAILABLE_SUBSCRIBER_PLANS.filter(
                            (plan) =>
                              subscriberPlanFilter === "ALL" ||
                              plan.category === subscriberPlanFilter,
                          ).map((plan) => {
                            const isSelected = newClientPlan === plan.name;
                            return (
                              <TouchableOpacity
                                key={`${plan.category}-${plan.name}`}
                                onPress={() => {
                                  setNewClientPlan(plan.name);
                                  clearClientFormError("plan");
                                  const match =
                                    plan.name.match(/(\d+)\s*Mbps/i);
                                  if (match) {
                                    setCustomPlanSpeed(match[1]);
                                  } else {
                                    setCustomPlanSpeed("");
                                  }
                                  setIsClientPlanDropdownOpen(false);
                                }}
                                className="flex-row items-center justify-between p-2.5 rounded-xl border bg-white border-slate-200/80 mb-2"
                                activeOpacity={0.7}
                              >
                                <View className="flex-row items-center flex-1 mr-2">
                                  <Ionicons
                                    name={
                                      isSelected
                                        ? "radio-button-on"
                                        : "radio-button-off"
                                    }
                                    size={18}
                                    color={isSelected ? "#4d6029" : "#94a3b8"}
                                  />
                                  <Text
                                    className={`text-xs ml-2.5 font-poppins-medium ${
                                      isSelected
                                        ? "text-[#4d6029] font-poppins-semibold"
                                        : "text-[#0f172a]"
                                    }`}
                                  >
                                    {plan.name}
                                  </Text>
                                </View>
                                <View className="bg-slate-100 px-2 py-0.5 rounded">
                                  <Text className="text-[9px] font-poppins text-[#64748b]">
                                    {plan.category}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </View>
                    )}
                  </View>
                  {clientFormErrors.plan && (
                    <Text className="text-[10px] font-poppins-medium text-rose-600 mt-1">
                      {clientFormErrors.plan}
                    </Text>
                  )}
                </View>

                {/* 6. Custom Speed (Mbps) Input Field */}
                <View className="mb-3.5">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Custom Speed (Mbps)
                    </Text>
                    <Text className="text-[10px] font-poppins text-[#64748b]">
                      Direct Mbps speed input
                    </Text>
                  </View>
                  <View className="flex-row items-center bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-1">
                    <MaterialCommunityIcons
                      name="speedometer"
                      size={16}
                      color={customPlanSpeed ? "#4d6029" : "#64748b"}
                    />
                    <TextInput
                      value={customPlanSpeed}
                      onChangeText={handleCustomPlanSpeedChange}
                      placeholder="e.g. 150, 250, 500"
                      placeholderTextColor="#94a3b8"
                      keyboardType="numeric"
                      className="flex-1 ml-2 text-xs font-poppins-medium text-[#0f172a] py-2"
                    />
                    <View
                      className={`px-2.5 py-1 rounded-lg ${
                        customPlanSpeed ? "bg-[#4d6029]/15" : "bg-slate-200/60"
                      }`}
                    >
                      <Text
                        className={`text-xs font-poppins-bold ${
                          customPlanSpeed ? "text-[#4d6029]" : "text-[#64748b]"
                        }`}
                      >
                        Mbps
                      </Text>
                    </View>
                  </View>
                </View>
              </ScrollView>

              {/* Inline Validation Summary Banner */}
              {Object.keys(clientFormErrors).length > 0 && (
                <View className="mb-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex-row items-center">
                  <Ionicons name="alert-circle" size={15} color="#dc2626" />
                  <Text className="text-[11px] font-poppins-medium text-rose-700 ml-2 flex-1">
                    Please fix the {Object.keys(clientFormErrors).length}{" "}
                    highlighted field
                    {Object.keys(clientFormErrors).length === 1 ? "" : "s"}{" "}
                    above.
                  </Text>
                </View>
              )}

              {/* Action Buttons */}
              <View className="flex-row items-center gap-2 pt-4 border-t border-slate-100">
                <TouchableOpacity
                  onPress={handleSaveNewClient}
                  className="flex-1 bg-[#4d6029] py-3 rounded-xl items-center justify-center flex-row shadow-sm"
                  activeOpacity={0.85}
                >
                  <Ionicons name="checkmark-circle" size={15} color="#ffffff" />
                  <Text className="text-white text-xs font-poppins-bold ml-1.5">
                    Connect & Activate
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleQueueForFieldTech}
                  className="bg-[#FCF0DA] border border-[#edd5a6] px-3.5 py-3 rounded-xl items-center justify-center flex-row"
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="construct-outline"
                    size={14}
                    color="#78350f"
                  />
                  <Text className="text-[#78350f] text-xs font-poppins-bold ml-1.5">
                    Queue for Field Tech
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleCloseAddClientModal}
                  className="px-3.5 py-3 bg-slate-100 rounded-xl items-center justify-center"
                >
                  <Text className="text-[#475569] text-xs font-poppins-bold">
                    Cancel
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* MODAL 5: DELETE / DECOMMISSION DISTRIBUTION BOX CONFIRMATION */}
      {boxPendingDelete && (
        <Modal
          visible={!!boxPendingDelete}
          transparent
          animationType="fade"
          statusBarTranslucent={true}
          onRequestClose={handleCloseDeleteBoxModal}
        >
          {(() => {
            const childSubBoxes = boxes.filter(
              (b) =>
                b.category === "SUB_BOX" &&
                b.parentCode?.trim().toUpperCase() ===
                  boxPendingDelete.code.trim().toUpperCase(),
            );
            const assignedClientsCount = boxPendingDelete.clients.length;
            const requiresCodeConfirmation =
              assignedClientsCount > 0 || childSubBoxes.length > 0;
            const isCodeConfirmed =
              !requiresCodeConfirmation ||
              deleteCodeConfirmInput.trim().toUpperCase() ===
                boxPendingDelete.code.trim().toUpperCase();

            return (
              <View className="flex-1 bg-black/60 items-center justify-center p-4">
                <View className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200/80 overflow-hidden">
                  {/* Header */}
                  <View className="px-6 py-4 border-b border-slate-100 flex-row items-center justify-between bg-rose-50/40">
                    <View className="flex-row items-center flex-1 mr-2">
                      <View className="w-9 h-9 rounded-xl bg-rose-100 border border-rose-200 items-center justify-center mr-3">
                        <Ionicons
                          name="warning-outline"
                          size={19}
                          color="#dc2626"
                        />
                      </View>
                      <View className="flex-1">
                        <Text className="text-sm font-poppins-bold text-[#0f172a]">
                          Delete Distribution Box
                        </Text>
                        <Text className="text-[11px] font-poppins text-[#64748b]">
                          This action permanently removes the enclosure record.
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      onPress={handleCloseDeleteBoxModal}
                      disabled={isDeletingBox}
                      className="p-1.5 rounded-full bg-white border border-slate-200"
                    >
                      <Ionicons name="close" size={16} color="#475569" />
                    </TouchableOpacity>
                  </View>

                  {/* Body */}
                  <View className="p-6">
                    {/* Target Box Card */}
                    <View className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 mb-4">
                      <View className="flex-row items-center justify-between mb-1">
                        <Text className="text-sm font-poppins-bold text-[#0f172a]">
                          {boxPendingDelete.code}
                        </Text>
                        <View className="px-2 py-0.5 rounded-md bg-slate-200/70">
                          <Text className="text-[10px] font-poppins-bold text-[#475569]">
                            {boxPendingDelete.category === "MAIN_BOX"
                              ? "Main Feeder"
                              : "Sub-Box"}
                          </Text>
                        </View>
                      </View>
                      <Text className="text-xs font-poppins-semibold text-[#334155]">
                        {boxPendingDelete.siteName}
                      </Text>
                      <Text
                        className="text-[11px] font-poppins text-[#64748b] mt-0.5"
                        numberOfLines={2}
                      >
                        {boxPendingDelete.address}
                      </Text>
                    </View>

                    {/* Impact Warnings */}
                    <View className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 mb-4">
                      <Text className="text-[11px] font-poppins-bold text-amber-900 mb-1.5">
                        What will happen on deletion:
                      </Text>
                      {assignedClientsCount > 0 && (
                        <Text className="text-[11px] font-poppins text-amber-800 mb-1">
                          •{" "}
                          <Text className="font-poppins-bold">
                            {assignedClientsCount} assigned subscriber
                            {assignedClientsCount === 1 ? "" : "s"}
                          </Text>{" "}
                          will be disconnected and returned to Pending
                          Provisioning.
                        </Text>
                      )}
                      {childSubBoxes.length > 0 && (
                        <Text className="text-[11px] font-poppins text-amber-800 mb-1">
                          •{" "}
                          <Text className="font-poppins-bold">
                            {childSubBoxes.length} child sub-box
                            {childSubBoxes.length === 1 ? "" : "es"}
                          </Text>{" "}
                          (
                          {childSubBoxes
                            .slice(0, 3)
                            .map((c) => c.code)
                            .join(", ")}
                          {childSubBoxes.length > 3 ? ", ..." : ""}) will have
                          their Feeder Parent cleared.
                        </Text>
                      )}
                      <Text className="text-[11px] font-poppins text-amber-800">
                        • Associated scan audit logs, equipment assignments, and
                        QR dispatch history will be permanently removed.
                      </Text>
                    </View>

                    {/* Type-to-confirm safeguard when active subscribers or child boxes exist */}
                    {requiresCodeConfirmation && (
                      <View className="mb-4">
                        <Text className="text-xs font-poppins-semibold text-[#334155] mb-1.5">
                          Type{" "}
                          <Text className="font-mono font-poppins-bold text-rose-700">
                            {boxPendingDelete.code}
                          </Text>{" "}
                          to confirm deletion:
                        </Text>
                        <TextInput
                          value={deleteCodeConfirmInput}
                          onChangeText={(val) => {
                            setDeleteCodeConfirmInput(val);
                            if (deleteBoxError) setDeleteBoxError(null);
                          }}
                          autoCapitalize="characters"
                          placeholder={boxPendingDelete.code}
                          placeholderTextColor="#94a3b8"
                          className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-poppins-bold text-[#0f172a]"
                        />
                      </View>
                    )}

                    {deleteBoxError && (
                      <View className="mb-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex-row items-center">
                        <Ionicons
                          name="alert-circle"
                          size={14}
                          color="#dc2626"
                        />
                        <Text className="text-[11px] font-poppins-medium text-rose-700 ml-1.5 flex-1">
                          {deleteBoxError}
                        </Text>
                      </View>
                    )}

                    {/* Action Buttons */}
                    <View className="flex-row items-center justify-between gap-2.5">
                      <TouchableOpacity
                        onPress={handleCloseDeleteBoxModal}
                        disabled={isDeletingBox}
                        className="px-4 py-2.5 bg-slate-100 rounded-xl items-center justify-center"
                      >
                        <Text className="text-xs font-poppins-bold text-[#475569]">
                          Cancel
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={handleConfirmDeleteBox}
                        disabled={isDeletingBox || !isCodeConfirmed}
                        className={`flex-1 py-2.5 px-4 rounded-xl flex-row items-center justify-center ${
                          isDeletingBox || !isCodeConfirmed
                            ? "bg-rose-300"
                            : "bg-rose-600 hover:bg-rose-700"
                        }`}
                        activeOpacity={0.85}
                      >
                        {isDeletingBox ? (
                          <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                          <Ionicons
                            name="trash-outline"
                            size={15}
                            color="#ffffff"
                          />
                        )}
                        <Text className="text-xs font-poppins-bold text-white ml-1.5">
                          {isDeletingBox ? "Deleting..." : "Delete Box"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </View>
            );
          })()}
        </Modal>
      )}
    </SafeAreaView>
  );
}
