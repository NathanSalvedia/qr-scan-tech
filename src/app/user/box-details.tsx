import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import { OfflineCacheBanner } from "@/components/offline-cache-banner";
import { AssignPortModal } from "@/components/box-details/assign-port-modal";
import { FieldAuditModal } from "@/components/box-details/field-audit-modal";
import { PortGridCard } from "@/components/box-details/port-grid-card";
import { PortInspectorModal } from "@/components/box-details/port-inspector-modal";
import type {
  BoxDetailData,
  ClientConnectionItem,
  HardwareEquipmentItem,
} from "@/components/box-details/types";
import { boxService } from "@/services/boxes";
import { generateClientEventId, logsService } from "@/services/logs";
import { settingsService } from "@/services/settings";
import { SubscriberRecord, subscriberService } from "@/services/subscribers";
import {
  calculateDistanceInMeters,
  evaluateProximity,
  getCurrentLocationAsync,
  normalizeLongitude,
  openGoogleMapsNavigation,
} from "@/utils/geo";

export type { BoxDetailData, ClientConnectionItem, HardwareEquipmentItem };

// Keep base64 evidence payloads safely under Vercel's 4.5 MB serverless body limit (leaving room for JSON fields)
const MAX_EVIDENCE_PHOTO_CHARS = 3_800_000;
const MAX_EVIDENCE_PHOTO_WIDTH = 1280;

/**
 * Downscales large camera/gallery photos to max 1280px wide (~150-250 KB JPEG)
 * for fast uploads over weak field data and reliable offline queuing.
 */
async function encodeCompressedEvidencePhoto(
  asset: ImagePicker.ImagePickerAsset,
): Promise<string | null> {
  if (asset.uri) {
    try {
      const ctx = ImageManipulator.manipulate(asset.uri);
      if (!asset.width || asset.width > MAX_EVIDENCE_PHOTO_WIDTH) {
        ctx.resize({ width: MAX_EVIDENCE_PHOTO_WIDTH });
      }
      const rendered = await ctx.renderAsync();
      const saved = await rendered.saveAsync({
        compress: 0.65,
        format: SaveFormat.JPEG,
        base64: true,
      });
      if (typeof rendered.release === "function") {
        rendered.release();
      }
      if (typeof ctx.release === "function") {
        ctx.release();
      }
      if (saved.base64) {
        return `data:image/jpeg;base64,${saved.base64}`;
      }
    } catch (err) {
      console.warn("Image downscale skipped, falling back to picker base64:", err);
    }
  }
  return asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : null;
}

export default function BoxDetailsScreen() {
  const params = useLocalSearchParams<{
    code?: string | string[];
    id?: string | string[];
    fromScan?: string | string[];
    distanceMeters?: string | string[];
    locationVerified?: string | string[];
    proximityStatus?: string | string[];
  }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const rawCode = Array.isArray(params.code) ? params.code[0] : params.code;
  const rawFromScan = Array.isArray(params.fromScan)
    ? params.fromScan[0]
    : params.fromScan;
  const rawDistanceMeters = Array.isArray(params.distanceMeters)
    ? params.distanceMeters[0]
    : params.distanceMeters;

  const boxIdentifier = (rawId || rawCode || "").trim();
  const isFromLiveScan =
    rawFromScan === "1" ||
    (rawDistanceMeters !== undefined && rawDistanceMeters !== "");

  // Dynamic box state
  const [box, setBox] = useState<BoxDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);

  // Proximity evaluation: check route params from scan first, then fallback to box data
  const resolvedDistanceMeters = useMemo(() => {
    if (rawDistanceMeters !== undefined && rawDistanceMeters !== "") {
      const num = Number(rawDistanceMeters);
      return Number.isNaN(num) ? null : num;
    }
    if (
      box?.latestScanDistanceMeters !== undefined &&
      box?.latestScanDistanceMeters !== null
    ) {
      const num = Number(box.latestScanDistanceMeters);
      return Number.isNaN(num) ? null : num;
    }
    return null;
  }, [rawDistanceMeters, box?.latestScanDistanceMeters]);

  const proximityInfo = useMemo(
    () => evaluateProximity(resolvedDistanceMeters),
    [resolvedDistanceMeters],
  );

  // Field audit modal state
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isSubmittingAudit, setIsSubmittingAudit] = useState(false);
  const [auditNotes, setAuditNotes] = useState("");
  const [padlockVerified, setPadlockVerified] = useState(true);
  const [auditStatus, setAuditStatus] = useState<string>("ACTIVE");
  const [selectedIssueType, setSelectedIssueType] = useState<string>(
    "Defective Port / Splitter",
  );
  const [customIssueType, setCustomIssueType] = useState<string>("");
  const [evidencePhoto, setEvidencePhoto] = useState<string | null>(null);
  const [isCapturingPhoto, setIsCapturingPhoto] = useState(false);

  // Interactive Port Assignment & Drop Cable Activation state
  const [selectedPortNumber, setSelectedPortNumber] = useState<number | null>(
    null,
  );
  const [isAssignPortModalOpen, setIsAssignPortModalOpen] = useState(false);
  const [selectedPortClient, setSelectedPortClient] =
    useState<ClientConnectionItem | null>(null);
  const [isPortInspectorModalOpen, setIsPortInspectorModalOpen] =
    useState(false);
  const [isSubmittingPortAction, setIsSubmittingPortAction] = useState(false);

  // Pending installation work orders & subscriber assignment fields
  const [pendingWorkOrders, setPendingWorkOrders] = useState<
    SubscriberRecord[]
  >([]);
  const [loadingWorkOrders, setLoadingWorkOrders] = useState(false);
  const [workOrdersError, setWorkOrdersError] = useState<string | null>(null);
  const [selectedWorkOrderAcc, setSelectedWorkOrderAcc] = useState<
    string | null
  >(null);
  const [assignAccountNumber, setAssignAccountNumber] = useState("");
  const [assignSubscriberName, setAssignSubscriberName] = useState("");
  const [assignSubscriberType, setAssignSubscriberType] = useState<
    "Residential" | "Commercial"
  >("Residential");
  const [assignServicePlan, setAssignServicePlan] = useState<string>(
    "100 Mbps Fiber Plan",
  );

  // In-enclosure worksite ergonomics: hardware torch
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [isTorchOn, setIsTorchOn] = useState(false);

  // Toast notification (also surfaced inside active Modals via feedbackBanner prop)
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<"success" | "error">("success");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastMessage(null);
  }, []);

  const showToast = useCallback(
    (msg: string, type: "success" | "error" = "success") => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToastMessage(msg);
      setToastType(type);
      toastTimerRef.current = setTimeout(() => {
        setToastMessage(null);
        toastTimerRef.current = null;
      }, 3800);
    },
    [],
  );

  const toggleTorch = async () => {
    try {
      if (!isTorchOn) {
        if (!cameraPermission?.granted) {
          if (cameraPermission?.canAskAgain === false) {
            showToast(
              "Camera permission is disabled in Settings. Opening app settings...",
              "error",
            );
            Linking.openSettings().catch(() => {});
            return;
          }
          const res = await requestCameraPermission();
          if (!res.granted) {
            showToast(
              "Camera permission required to activate flashlight.",
              "error",
            );
            return;
          }
        }
        setIsTorchOn(true);
        showToast("Cabinet flashlight turned ON");
      } else {
        setIsTorchOn(false);
        showToast("Cabinet flashlight turned OFF");
      }
    } catch (err: any) {
      console.warn("Failed to toggle torch:", err);
      showToast("Unable to toggle flashlight.", "error");
    }
  };

  // Load pending installation work orders for drop cable activation (with offline cache fallback)
  const loadPendingWorkOrders = useCallback(
    async (currentClients: ClientConnectionItem[] = []) => {
      const connectedAccounts = new Set(
        currentClients.map((c) => String(c.accountNumber).trim()),
      );
      const filterPending = (list: SubscriberRecord[]) =>
        list.filter(
          (s) =>
            !connectedAccounts.has(String(s.accountNumber).trim()) &&
            (s.status === "PENDING_PROVISIONING" || !s.assignedBoxId),
        );

      try {
        setLoadingWorkOrders(true);
        setWorkOrdersError(null);
        const res = await subscriberService.getAllSubscribers();

        if (res.success && Array.isArray(res.subscribers)) {
          settingsService.saveOfflineWorkOrders(res.subscribers).catch(() => {});
          setPendingWorkOrders(filterPending(res.subscribers));
          return;
        }

        const cachedOrders = await settingsService.getOfflineWorkOrders();
        if (cachedOrders.length > 0) {
          setPendingWorkOrders(filterPending(cachedOrders));
          return;
        }

        setPendingWorkOrders([]);
        setWorkOrdersError(
          res.message ||
            "Could not reach subscriber server. Check connection and retry.",
        );
      } catch (err: any) {
        const cachedOrders = await settingsService.getOfflineWorkOrders();
        if (cachedOrders.length > 0) {
          setPendingWorkOrders(filterPending(cachedOrders));
          return;
        }
        setPendingWorkOrders([]);
        setWorkOrdersError(
          err?.message ||
            "Offline or server unreachable. Sync before going offline to cache work orders.",
        );
      } finally {
        setLoadingWorkOrders(false);
      }
    },
    [],
  );

  const handleTapPortTile = (
    portNum: number,
    occupant: ClientConnectionItem | null,
  ) => {
    setSelectedPortNumber(portNum);
    if (occupant) {
      setSelectedPortClient(occupant);
      setIsPortInspectorModalOpen(true);
    } else {
      setSelectedWorkOrderAcc(null);
      setAssignAccountNumber("");
      setAssignSubscriberName("");
      setAssignSubscriberType("Residential");
      setAssignServicePlan("100 Mbps Fiber Plan");
      setIsAssignPortModalOpen(true);
      loadPendingWorkOrders(box?.clients || []);
    }
  };

  const handleSelectWorkOrder = (order: SubscriberRecord) => {
    const cleanAcc = String(order.accountNumber).trim();
    if (selectedWorkOrderAcc === cleanAcc) {
      setSelectedWorkOrderAcc(null);
      setAssignAccountNumber("");
      setAssignSubscriberName("");
      setAssignSubscriberType("Residential");
      setAssignServicePlan("100 Mbps Fiber Plan");
      return;
    }
    setSelectedWorkOrderAcc(cleanAcc);
    setAssignAccountNumber(cleanAcc);
    setAssignSubscriberName(order.customerName || order.name || "");
    const rawType = (
      order.subscriberType ||
      order.category ||
      ""
    ).toUpperCase();
    setAssignSubscriberType(
      rawType.includes("COMMERCIAL") ? "Commercial" : "Residential",
    );
    const selectedPlan =
      order.servicePlan || order.plan || "100 Mbps Fiber Plan";
    setAssignServicePlan(selectedPlan);
  };

  const handleConfirmAssignDropWire = async () => {
    if (!box || !selectedPortNumber) return;
    const cleanName = assignSubscriberName.trim();
    const cleanAcc = assignAccountNumber.trim();

    if (!selectedWorkOrderAcc || !cleanName || !cleanAcc) {
      showToast(
        "Please select a pending installation work order from the list.",
        "error",
      );
      return;
    }

    try {
      setIsSubmittingPortAction(true);
      const clientPayload = {
        port: `Port ${selectedPortNumber}`,
        accountNumber: cleanAcc,
        name: cleanName,
        clientType: assignSubscriberType,
        plan: assignServicePlan,
        preventOverwrite: true,
      };

      const res = await boxService.assignClient(box.id, clientPayload);
      let isOfflineSaved = false;

      if (!res.success && res.isNetworkError) {
        console.warn("Network error assigning drop wire, saving to Outbox:", res.message);
        await settingsService.addOutboxItem({
          type: "PORT_PROVISION",
          title: `Drop Wire: Port ${selectedPortNumber} -> ${cleanName}`,
          payload: {
            boxId: box.id,
            clientData: clientPayload,
          },
        });
        isOfflineSaved = true;
      }

      if (!res.success && !isOfflineSaved) {
        showToast(
          res.message || `Port P${selectedPortNumber} could not be assigned.`,
          "error",
        );
        fetchBoxDetails(true);
        return;
      }

      // Optimistically update local box state immediately so P{portNum} locks in green
      const newClientItem: ClientConnectionItem = {
        id: res?.client?.id || `port-${selectedPortNumber}-${cleanAcc}`,
        port: `Port ${selectedPortNumber}`,
        portNumber: selectedPortNumber,
        accountNumber: cleanAcc,
        name: cleanName,
        clientType: assignSubscriberType,
        plan: assignServicePlan,
        status: "CONNECTED",
      };

      const applyClientToBox = <T extends { clients?: any[] }>(prevBox: T): T => {
        const filtered = (prevBox.clients || []).filter(
          (c: any) =>
            c.portNumber !== selectedPortNumber &&
            c.port !== `Port ${selectedPortNumber}` &&
            parseInt(String(c.port || "").replace(/\D/g, ""), 10) !==
              selectedPortNumber,
        );
        const nextClients = [...filtered, newClientItem].sort((a: any, b: any) => {
          const pA =
            a.portNumber ||
            parseInt(String(a.port || "").replace(/\D/g, ""), 10) ||
            0;
          const pB =
            b.portNumber ||
            parseInt(String(b.port || "").replace(/\D/g, ""), 10) ||
            0;
          return pA - pB;
        });
        const nextActive = nextClients.filter(
          (c: any) => c.status === "CONNECTED" || c.status === "ACTIVE",
        ).length;
        return {
          ...prevBox,
          clients: nextClients,
          clientsCount: nextClients.length,
          activePorts: nextActive,
          portsUsed: nextActive,
        };
      };

      setBox((prev) => (prev ? applyClientToBox(prev) : prev));

      if (isOfflineSaved) {
        await Promise.all([
          settingsService.updateOfflineBoxCache(box.id, (cachedBox) =>
            applyClientToBox(cachedBox),
          ),
          settingsService.removeOfflineWorkOrder(cleanAcc),
        ]);
      }

      setIsAssignPortModalOpen(false);
      if (isOfflineSaved) {
        showToast(
          `📡 Offline: Drop wire for ${cleanName} saved to Outbox! Will auto-sync when connected.`
        );
      } else {
        showToast(
          `Drop wire activated on Port P${selectedPortNumber} for ${cleanName}!`,
        );
        fetchBoxDetails(true);
      }
    } catch (err: any) {
      showToast(err.message || "Failed to activate drop wire.", "error");
    } finally {
      setIsSubmittingPortAction(false);
    }
  };

  const handleTogglePortStatus = async () => {
    if (!box || !selectedPortNumber || !selectedPortClient) return;
    const nextStatus =
      selectedPortClient.status === "CONNECTED"
        ? "DISCONNECTED"
        : "CONNECTED";

    const applyStatusToggle = <T extends { clients?: any[] }>(prevBox: T): T => {
      const nextClients = (prevBox.clients || []).map((c: any) => {
        const pNum =
          c.portNumber ||
          parseInt(String(c.port || "").replace(/\D/g, ""), 10) ||
          0;
        if (pNum === selectedPortNumber) {
          return { ...c, status: nextStatus };
        }
        return c;
      });
      const nextActive = nextClients.filter(
        (c: any) => c.status === "CONNECTED" || c.status === "ACTIVE",
      ).length;
      return {
        ...prevBox,
        clients: nextClients,
        activePorts: nextActive,
        portsUsed: nextActive,
      };
    };

    try {
      setIsSubmittingPortAction(true);
      const res = await boxService.toggleClientStatus(
        box.id,
        String(selectedPortNumber),
      );

      if (res.success) {
        setSelectedPortClient({ ...selectedPortClient, status: nextStatus });
        setBox((prev) => (prev ? applyStatusToggle(prev) : prev));
        showToast(`Port P${selectedPortNumber} marked as ${nextStatus}.`);
        fetchBoxDetails(true);
      } else if (res.isNetworkError) {
        await settingsService.addOutboxItem({
          type: "PORT_STATUS_TOGGLE",
          title: `Port P${selectedPortNumber} -> ${nextStatus} (${box.code})`,
          payload: {
            boxId: box.id,
            boxCode: box.code,
            portNumber: selectedPortNumber,
            targetStatus: nextStatus,
          },
        });
        setSelectedPortClient({ ...selectedPortClient, status: nextStatus });
        setBox((prev) => (prev ? applyStatusToggle(prev) : prev));
        await settingsService.updateOfflineBoxCache(box.id, (cachedBox) =>
          applyStatusToggle(cachedBox),
        );
        showToast(
          `📡 Offline: Port P${selectedPortNumber} (${nextStatus}) queued in Outbox!`,
        );
      } else {
        showToast(res.message || "Failed to update port status.", "error");
      }
    } catch (err: any) {
      showToast(err.message || "Failed to update port status.", "error");
    } finally {
      setIsSubmittingPortAction(false);
    }
  };

  const handleReleasePort = async () => {
    if (!box || !selectedPortNumber) return;

    const applyPortRelease = <T extends { clients?: any[] }>(prevBox: T): T => {
      const nextClients = (prevBox.clients || []).filter((c: any) => {
        const pNum =
          c.portNumber ||
          parseInt(String(c.port || "").replace(/\D/g, ""), 10) ||
          0;
        return pNum !== selectedPortNumber;
      });
      const nextActive = nextClients.filter(
        (c: any) => c.status === "CONNECTED" || c.status === "ACTIVE",
      ).length;
      return {
        ...prevBox,
        clients: nextClients,
        clientsCount: nextClients.length,
        activePorts: nextActive,
        portsUsed: nextActive,
      };
    };

    try {
      setIsSubmittingPortAction(true);
      const res = await boxService.removeClient(
        box.id,
        String(selectedPortNumber),
      );
      if (res.success) {
        setIsPortInspectorModalOpen(false);
        setBox((prev) => (prev ? applyPortRelease(prev) : prev));
        showToast(
          `Port P${selectedPortNumber} disconnected and released for field allocation.`,
        );
        fetchBoxDetails(true);
      } else if (res.isNetworkError) {
        await settingsService.addOutboxItem({
          type: "PORT_RELEASE",
          title: `Release Port P${selectedPortNumber} (${box.code})`,
          payload: {
            boxId: box.id,
            boxCode: box.code,
            portNumber: selectedPortNumber,
          },
        });
        setIsPortInspectorModalOpen(false);
        setBox((prev) => (prev ? applyPortRelease(prev) : prev));
        await settingsService.updateOfflineBoxCache(box.id, (cachedBox) =>
          applyPortRelease(cachedBox),
        );
        showToast(
          `📡 Offline: Port P${selectedPortNumber} release queued in Outbox!`,
        );
      } else {
        showToast(res.message || "Failed to release port.", "error");
      }
    } catch (err: any) {
      showToast(err.message || "Failed to release port.", "error");
    } finally {
      setIsSubmittingPortAction(false);
    }
  };

  // Helper to resolve a box from offline AsyncStorage cache when network is unreachable
  const findOfflineCachedBox = useCallback(
    async (identifier: string): Promise<BoxDetailData | null> => {
      const cached = await settingsService.getOfflineBoxes();
      const targetUpper = identifier.trim().toUpperCase();
      const match = cached.find(
        (b) =>
          b.id === identifier ||
          b.code?.trim().toUpperCase() === targetUpper ||
          b.qrToken?.trim().toUpperCase() === targetUpper,
      );
      return (match as BoxDetailData) || null;
    },
    [],
  );

  // Load box details from backend API (with offline cache fallback)
  const fetchBoxDetails = useCallback(
    async (isRefresh = false) => {
      if (!boxIdentifier) {
        setBox(null);
        setError("No distribution box identifier was provided. Please scan a QR code or select a box from the list.");
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        if (isRefresh) setRefreshing(true);
        setError(null);

        const res = await boxService.getById(boxIdentifier);
        if (res.success && res.box) {
          setBox(res.box);
          setIsOfflineCache(false);
          settingsService
            .updateOfflineBoxCache(res.box.id, () => res.box)
            .catch(() => {});
          return;
        }

        // If network is unreachable, immediately check local offline cache
        if (res.isNetworkError) {
          const [cachedMatch, syncTs] = await Promise.all([
            findOfflineCachedBox(boxIdentifier),
            settingsService.getLastSyncTimestamp(),
          ]);
          if (cachedMatch) {
            setBox(cachedMatch);
            setIsOfflineCache(true);
            setLastSyncTime(settingsService.formatLastSyncTime(syncTs));
            return;
          }
          setError(
            "Offline: Unable to reach server and this box is not in your offline cache yet.",
          );
          return;
        }

        // Fallback: search all boxes if direct getById didn't resolve
        const allRes = await boxService.getAll();
        if (allRes.success && Array.isArray(allRes.boxes)) {
          settingsService.saveOfflineBoxes(allRes.boxes).catch(() => {});
          const targetUpper = boxIdentifier.trim().toUpperCase();
          const match = allRes.boxes.find(
            (b) =>
              b.id === boxIdentifier ||
              b.code?.trim().toUpperCase() === targetUpper ||
              b.qrToken?.trim().toUpperCase() === targetUpper,
          );
          if (match) {
            setBox(match);
            setIsOfflineCache(false);
            return;
          }
        } else if (allRes.isNetworkError) {
          const [cachedMatch, syncTs] = await Promise.all([
            findOfflineCachedBox(boxIdentifier),
            settingsService.getLastSyncTimestamp(),
          ]);
          if (cachedMatch) {
            setBox(cachedMatch);
            setIsOfflineCache(true);
            setLastSyncTime(settingsService.formatLastSyncTime(syncTs));
            return;
          }
        }

        setError(
          res.message || `Distribution box "${boxIdentifier}" not found.`,
        );
      } catch (err: any) {
        console.warn("Failed to load box details:", err?.message || err);
        const [cachedMatch, syncTs] = await Promise.all([
          findOfflineCachedBox(boxIdentifier),
          settingsService.getLastSyncTimestamp(),
        ]);
        if (cachedMatch) {
          setBox(cachedMatch);
          setIsOfflineCache(true);
          setLastSyncTime(settingsService.formatLastSyncTime(syncTs));
        } else {
          setError(err.message || "Failed to connect to box database.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [boxIdentifier, findOfflineCachedBox],
  );

  useFocusEffect(
    useCallback(() => {
      fetchBoxDetails(false);
      return () => {
        setIsTorchOn(false);
        if (toastTimerRef.current) {
          clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
        }
      };
    }, [fetchBoxDetails]),
  );

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/user/scanner");
    }
  };

  const handleOpenAuditModal = () => {
    if (!box) return;
    const initialStatus = box.status || "ACTIVE";
    setAuditStatus(initialStatus);

    // If box currently has an issue, preselect its existing problem type if recorded
    let initialIssueType = "Defective Port / Splitter";
    let initialCustomIssue = "";
    if (initialStatus === "ISSUE" && box.latestIssue?.notes) {
      const match = box.latestIssue.notes.match(/^\[(.*?)\]/);
      if (match && match[1]) {
        const rawType = match[1].trim();
        if (rawType.startsWith("Other:")) {
          initialIssueType = "Others";
          initialCustomIssue = rawType.replace(/^Other:\s*/i, "").trim();
        } else if (
          [
            "Cable Damage / Cut",
            "Defective Port / Splitter",
            "Broken Lock / Door",
            "Water / Weather Damage",
          ].includes(rawType)
        ) {
          initialIssueType = rawType;
          initialCustomIssue = "";
        } else {
          initialIssueType = "Others";
          initialCustomIssue = rawType;
        }
      }
    }
    setSelectedIssueType(initialIssueType);
    setCustomIssueType(initialCustomIssue);

    // Sync padlock verification: if Broken Lock, padlockVerified is false
    if (
      initialStatus === "ISSUE" &&
      (initialIssueType === "Broken Lock / Door" ||
        box.latestIssue?.padlockVerified === false)
    ) {
      setPadlockVerified(false);
    } else {
      setPadlockVerified(true);
    }

    setAuditNotes("");
    setEvidencePhoto(null);
    setIsAuditModalOpen(true);
  };

  const handleSelectStatus = (st: "ACTIVE" | "NEEDS_TAG" | "ISSUE") => {
    setAuditStatus(st);
    if (st === "ISSUE") {
      if (!selectedIssueType) {
        setSelectedIssueType("Defective Port / Splitter");
      }
      if (selectedIssueType === "Broken Lock / Door") {
        setPadlockVerified(false);
      }
    } else {
      setPadlockVerified(true);
    }
  };

  const handleSelectIssueType = (issueId: string) => {
    setSelectedIssueType(issueId);
    if (issueId === "Broken Lock / Door") {
      setPadlockVerified(false);
    } else if (!padlockVerified && selectedIssueType === "Broken Lock / Door") {
      setPadlockVerified(true);
    }
  };

  const handleTogglePadlock = () => {
    const nextPadlock = !padlockVerified;
    setPadlockVerified(nextPadlock);
    if (!nextPadlock) {
      // Unlatched / broken padlock automatically selects ISSUE and Broken Lock / Door!
      setAuditStatus("ISSUE");
      setSelectedIssueType("Broken Lock / Door");
    } else if (selectedIssueType === "Broken Lock / Door") {
      setSelectedIssueType("Defective Port / Splitter");
    }
  };

  const handleTakePhoto = async () => {
    try {
      setIsCapturingPhoto(true);
      // Release the hidden CameraView torch session before opening native camera capture
      if (isTorchOn) {
        setIsTorchOn(false);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        showToast(
          "Camera access is needed to capture damage proof.",
          "error",
        );
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.7,
        base64: true,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const uri = await encodeCompressedEvidencePhoto(asset);
        if (!uri) {
          showToast(
            "Could not encode photo for upload. Please try again.",
            "error",
          );
          return;
        }
        if (uri.length > MAX_EVIDENCE_PHOTO_CHARS) {
          showToast(
            "Photo is too large to upload. Crop closer or lower camera resolution.",
            "error",
          );
          return;
        }
        setEvidencePhoto(uri);
        showToast("Photo evidence attached!");
      }
    } catch (err: any) {
      console.warn("Camera capture error:", err);
      showToast(
        "Unable to capture photo: " + (err.message || "Unknown error"),
        "error",
      );
    } finally {
      setIsCapturingPhoto(false);
    }
  };

  const handlePickFromGallery = async () => {
    try {
      setIsCapturingPhoto(true);
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showToast(
          "Photo library access is needed to attach evidence.",
          "error",
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.7,
        base64: true,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const uri = await encodeCompressedEvidencePhoto(asset);
        if (!uri) {
          showToast(
            "Could not encode selected image for upload. Please try another photo.",
            "error",
          );
          return;
        }
        if (uri.length > MAX_EVIDENCE_PHOTO_CHARS) {
          showToast(
            "Selected photo is too large. Please crop or choose a smaller image.",
            "error",
          );
          return;
        }
        setEvidencePhoto(uri);
        showToast("Photo evidence attached!");
      }
    } catch (err: any) {
      console.warn("Gallery selection error:", err);
      showToast(
        "Unable to select photo: " + (err.message || "Unknown error"),
        "error",
      );
    } finally {
      setIsCapturingPhoto(false);
    }
  };

  const handleSubmitAudit = async () => {
    if (!box) return;
    try {
      setIsSubmittingAudit(true);
      let fullNotes = auditNotes.trim();
      const isResolvingPriorIssue =
        box.status === "ISSUE" && auditStatus === "ACTIVE";

      if (auditStatus === "ISSUE") {
        const effectiveProblemType =
          selectedIssueType === "Others"
            ? customIssueType.trim()
              ? `Other: ${customIssueType.trim()}`
              : "Other Issue"
            : selectedIssueType;

        fullNotes = fullNotes
          ? `[${effectiveProblemType}] ${fullNotes}`
          : `[${effectiveProblemType}] Hardware problem reported during field inspection`;
      } else if (isResolvingPriorIssue) {
        fullNotes = fullNotes
          ? `[Hardware Maintenance Resolved] ${fullNotes}`
          : `[Hardware Maintenance Resolved] Corrective maintenance completed. Enclosure and components restored to operational condition.`;
      } else if (!fullNotes) {
        fullNotes =
          auditStatus === "ACTIVE"
            ? "Field inspection passed. Enclosure & hardware operational."
            : "Field inspection complete. Pending QR placard affixing.";
      }

      const scanType =
        auditStatus === "ISSUE" || isResolvingPriorIssue
          ? "MAINTENANCE"
          : "ROUTINE_AUDIT";

      let scanLat: number | null = null;
      let scanLon: number | null = null;
      let gpsAccuracyMeters: number | null = null;
      let distanceMeters: number | null = null;
      let locationVerified = true;

      const deviceCoords = await getCurrentLocationAsync(3500);
      if (deviceCoords) {
        scanLat = deviceCoords.latitude;
        scanLon = deviceCoords.longitude;
        gpsAccuracyMeters = deviceCoords.accuracy ?? null;

        if (box.latitude && box.longitude) {
          const bLat = Number(box.latitude);
          const bLon = Number(box.longitude);
          if (Number.isFinite(bLat) && Number.isFinite(bLon)) {
            const computed = calculateDistanceInMeters(
              bLat,
              bLon,
              scanLat,
              scanLon,
            );
            if (Number.isFinite(computed)) {
              distanceMeters = computed;
              const evaluation = evaluateProximity(distanceMeters);
              locationVerified = evaluation.isVerified;
            }
          }
        }
      }

      const auditPayload = {
        clientEventId: generateClientEventId(),
        boxId: box.id,
        boxCode: box.code,
        scanType,
        padlockVerified,
        auditNotes: fullNotes,
        evidencePhoto: evidencePhoto || undefined,
        boxStatusAtScan: auditStatus,
        scanLatitude: scanLat ?? undefined,
        scanLongitude: scanLon ?? undefined,
        distanceMeters,
        locationVerified,
        gpsAccuracyMeters,
      };

      const res = await logsService.recordScan(auditPayload);
      let isOfflineSaved = false;

      if (!res.success && res.isNetworkError) {
        console.warn("Network unreachable, saving audit to Outbox queue:", res.message);
        await settingsService.addOutboxItem({
          type: "AUDIT",
          title: `Field Audit for ${box.code} (${auditStatus})`,
          payload: auditPayload,
        });
        isOfflineSaved = true;
      }

      if (res.success || isOfflineSaved) {
        if (auditStatus !== box.status) {
          setBox((prev) => (prev ? { ...prev, status: auditStatus as any } : prev));
        }
        if (isOfflineSaved) {
          await settingsService.updateOfflineBoxCache(box.id, (cachedBox) => ({
            ...cachedBox,
            status: auditStatus as any,
          }));
        }
        setIsAuditModalOpen(false);

        if (isOfflineSaved) {
          showToast(
            `📡 Offline: Audit for ${box.code} saved to Outbox! Will auto-sync when cellular signal returns.`
          );
        } else {
          showToast(
            auditStatus === "ISSUE"
              ? `Hardware issue logged for ${box.code}`
              : isResolvingPriorIssue
                ? `Hardware maintenance resolved for ${box.code}!`
                : `Inspection for ${box.code} recorded successfully!`
          );
          fetchBoxDetails(true);
        }
      } else {
        throw new Error(res.message || "Failed to record inspection");
      }
    } catch (err: any) {
      console.error("Error submitting inspection:", err);
      showToast(err.message || "Failed to submit inspection.", "error");
    } finally {
      setIsSubmittingAudit(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "ACTIVE":
        return {
          bg: "bg-[#AEAC78]/25",
          border: "border-[#AEAC78]/80",
          text: "text-[#2d3416]",
          dot: "bg-[#AEAC78]",
          label: "Active & Verified",
        };
      case "NEEDS_TAG":
        return {
          bg: "bg-amber-50",
          border: "border-amber-200",
          text: "text-amber-700",
          dot: "bg-amber-500",
          label: "Pending Tagging",
        };
      case "ISSUE":
        return {
          bg: "bg-rose-50",
          border: "border-rose-200",
          text: "text-rose-700",
          dot: "bg-rose-500",
          label: "Alarm / Issue",
        };
      default:
        return {
          bg: "bg-slate-50",
          border: "border-slate-200",
          text: "text-slate-700",
          dot: "bg-slate-500",
          label: status,
        };
    }
  };

  // Return registered box hardware equipment (never fabricate synthetic serials)
  const getDisplayEquipment = (
    boxData: BoxDetailData,
  ): HardwareEquipmentItem[] => {
    if (Array.isArray(boxData.equipment) && boxData.equipment.length > 0) {
      return boxData.equipment;
    }
    return [];
  };

  // Loading Screen
  if (loading && !box) {
    return (
      <SafeAreaView
        edges={["top"]}
        className="flex-1 bg-[#f8fafc] items-center justify-center p-6"
      >
        <StatusBar style="dark" />
        <ActivityIndicator size="large" color="#4d6029" />
        <Text className="text-sm font-poppins-medium text-[#475569] mt-3">
          Loading box specifications...
        </Text>
      </SafeAreaView>
    );
  }

  // Error Screen
  if (error && !box) {
    return (
      <SafeAreaView
        edges={["top"]}
        className="flex-1 bg-[#f8fafc] items-center justify-center p-6"
      >
        <StatusBar style="dark" />
        <View className="w-16 h-16 rounded-3xl bg-rose-100 items-center justify-center mb-4">
          <Ionicons name="alert-circle" size={32} color="#e11d48" />
        </View>
        <Text className="text-lg font-poppins-bold text-[#0f172a] text-center mb-1">
          Box Not Found
        </Text>
        <Text className="text-xs font-poppins text-[#64748b] text-center mb-6 max-w-xs">
          {error}
        </Text>
        <View className="flex-row gap-3">
          <TouchableOpacity
            onPress={handleGoBack}
            className="bg-slate-200 px-5 py-2.5 rounded-xl"
            activeOpacity={0.8}
          >
            <Text className="text-xs font-poppins-semibold text-[#334155]">
              Go Back
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => fetchBoxDetails(false)}
            className="bg-[#4d6029] px-5 py-2.5 rounded-xl flex-row items-center"
            activeOpacity={0.8}
          >
            <Ionicons
              name="refresh"
              size={14}
              color="#ffffff"
              style={{ marginRight: 6 }}
            />
            <Text className="text-xs font-poppins-bold text-white">Retry</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (!box) return null;

  // Untagged Box: Block view until physical QR tag is affixed
  if (box.status === "NEEDS_TAG") {
    return (
      <SafeAreaView
        edges={["top"]}
        className="flex-1 bg-[#f8fafc] items-center justify-center p-6"
      >
        <StatusBar style="dark" />
        <View className="w-16 h-16 rounded-3xl bg-amber-100 items-center justify-center mb-4 border border-amber-200">
          <Ionicons name="pricetag-outline" size={32} color="#d97706" />
        </View>
        <Text className="text-lg font-poppins-bold text-[#0f172a] text-center mb-1">
          Box Details Unavailable
        </Text>
        <View className="bg-amber-100 border border-amber-200 px-3 py-1 rounded-full mb-3">
          <Text className="text-xs font-poppins-bold text-amber-800">
            {box.code} · Needs Tag
          </Text>
        </View>
        <Text className="text-xs font-poppins text-[#64748b] text-center mb-6 max-w-xs leading-relaxed">
          This distribution box has not been affixed with a physical QR placard
          on-site. Specifications, port configurations, and hardware telemetry
          cannot be viewed until the box is physically tagged.
        </Text>
        <View className="flex-row gap-3">
          <TouchableOpacity
            onPress={handleGoBack}
            className="bg-slate-200 px-5 py-2.5 rounded-xl"
            activeOpacity={0.8}
          >
            <Text className="text-xs font-poppins-semibold text-[#334155]">
              Go Back
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.replace("/user/scanner")}
            className="bg-[#4d6029] px-5 py-2.5 rounded-xl flex-row items-center shadow-xs"
            activeOpacity={0.8}
          >
            <Ionicons
              name="qr-code-outline"
              size={14}
              color="#ffffff"
              style={{ marginRight: 6 }}
            />
            <Text className="text-xs font-poppins-bold text-white">
              Open Scanner
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const displayEquipment = getDisplayEquipment(box);
  const statusInfo = getStatusBadge(box.status);
  const portsOccupied =
    box.portsUsed ?? box.activePorts ?? (box.clients ? box.clients.length : 0);

  return (
    <View className="flex-1 bg-[#f8fafc]">
      <StatusBar style="light" />

      {/* Hidden CameraView for Hardware Flashlight / Torch */}
      {isTorchOn && (
        <CameraView
          style={{ width: 1, height: 1, opacity: 0, position: "absolute" }}
          facing="back"
          enableTorch={isTorchOn}
        />
      )}

      {/* Top Safe Area & Main Header Banner */}
      <SafeAreaView edges={["top"]} className="bg-[#4d6029] shadow-md z-20">
        <View className="bg-[#4d6029] px-4 py-3 flex-row items-center justify-between">
          <View className="flex-row items-center flex-1 mr-2.5">
            {/* Back Button */}
            <TouchableOpacity
              onPress={handleGoBack}
              className="w-9 h-9 rounded-xl bg-white/20 items-center justify-center mr-2.5 shrink-0 active:bg-white/30"
              accessibilityLabel="Go back"
            >
              <Ionicons name="chevron-back" size={20} color="#ffffff" />
            </TouchableOpacity>

            {/* Box Brand Icon */}
            <View className="w-9 h-9 rounded-2xl bg-white/20 items-center justify-center mr-2.5 border border-white/30 shrink-0">
              <MaterialCommunityIcons
                name="cube-outline"
                size={20}
                color="#ffffff"
              />
            </View>

            {/* Box Header Info */}
            <View className="flex-1">
              <Text
                className="text-[15px] font-poppins-bold text-white leading-tight"
                numberOfLines={1}
              >
                {box.code}
              </Text>
              <Text
                className="text-[11px] font-poppins text-white/80 mt-0.5"
                numberOfLines={1}
              >
                {box.siteName}
              </Text>
            </View>
          </View>

          {/* Header Action Buttons: Torch, Inspect */}
          <View className="flex-row items-center gap-2 shrink-0">
            {/* Flashlight / Torch Toggle Button */}
            <TouchableOpacity
              onPress={toggleTorch}
              className={`w-10 h-10 rounded-xl items-center justify-center border active:opacity-80 ${
                isTorchOn
                  ? "bg-amber-400 border-amber-300 shadow-sm"
                  : "bg-white/20 border-white/30"
              }`}
              accessibilityLabel="Toggle cabinet flashlight"
            >
              <Ionicons
                name={isTorchOn ? "flashlight" : "flashlight-outline"}
                size={18}
                color={isTorchOn ? "#78350f" : "#ffffff"}
              />
            </TouchableOpacity>

            {/* Field Audit / Inspect Button */}
            <TouchableOpacity
              onPress={handleOpenAuditModal}
              className="bg-white/25 border border-white/30 px-3 py-2 rounded-xl flex-row items-center active:bg-white/35"
            >
              <Ionicons name="shield-checkmark" size={14} color="#ffffff" />
              <Text className="text-[11px] font-poppins-bold text-white ml-1">
                Inspect
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>

      {/* Floating Toast Notification */}
      {toastMessage && (
        <View
          className={`mx-4 mt-2 px-4 py-3 rounded-2xl flex-row items-center justify-between shadow-lg z-50 border ${
            toastType === "error"
              ? "bg-rose-900 border-rose-500"
              : "bg-[#4d6029] border-[#3e4e20]"
          }`}
        >
          <View className="flex-row items-center flex-1 mr-2">
            <Ionicons
              name={toastType === "error" ? "alert-circle" : "checkmark-circle"}
              size={18}
              color="#ffffff"
            />
            <Text className="text-xs font-poppins-bold text-white ml-2 flex-1">
              {toastMessage}
            </Text>
          </View>
          <TouchableOpacity onPress={dismissToast}>
            <Ionicons name="close" size={16} color="#ffffff" />
          </TouchableOpacity>
        </View>
      )}

      {/* Scrollable Page Body */}
      <ScrollView
        className="flex-1 px-3.5 pt-3.5"
        contentContainerStyle={{ paddingBottom: 48 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchBoxDetails(true)}
            tintColor="#4d6029"
          />
        }
      >
        <View className="max-w-2xl w-full self-center">
          {/* Offline Cache Status Banner */}
          {isOfflineCache && (
            <OfflineCacheBanner
              lastSyncTime={lastSyncTime}
              onRetry={() => fetchBoxDetails(true)}
              retrying={refreshing}
              className="mb-3.5"
            />
          )}

          {/* GPS Proximity Guard: Location Mismatch Alert Banner */}
          {proximityInfo.status === "MISMATCH" && (
            <View className="bg-rose-50 border-2 border-rose-300 rounded-3xl p-4 mb-3.5 shadow-sm">
              <View className="flex-row items-center justify-between mb-1.5">
                <View className="flex-row items-center flex-1 mr-2">
                  <View className="w-8 h-8 rounded-xl bg-rose-500/15 items-center justify-center mr-2.5 shrink-0">
                    <Ionicons
                      name="location-outline"
                      size={18}
                      color="#dc2626"
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-rose-900">
                      {isFromLiveScan
                        ? "Scan Location Mismatch Detected"
                        : "Last Field Scan Outside Pole Radius"}
                    </Text>
                    <Text className="text-[10px] font-poppins text-rose-600">
                      GPS Proximity Verification
                    </Text>
                  </View>
                </View>
                <View className="bg-rose-100 border border-rose-300 px-2 py-0.5 rounded-lg shrink-0">
                  <Text className="text-[9px] font-poppins-bold text-rose-800">
                    FLAGGED ({proximityInfo.formattedDistance})
                  </Text>
                </View>
              </View>
              <Text className="text-xs font-poppins text-rose-800">
                {isFromLiveScan ? (
                  <>
                    You scanned this box{" "}
                    <Text className="font-poppins-bold">
                      {proximityInfo.formattedDistance}
                    </Text>{" "}
                    away from its registered pole coordinates. This scan has
                    been flagged in activity logs for review.
                  </>
                ) : (
                  <>
                    The most recent field scan for this box was recorded{" "}
                    <Text className="font-poppins-bold">
                      {proximityInfo.formattedDistance}
                    </Text>{" "}
                    away from its registered pole coordinates.
                  </>
                )}
              </Text>
            </View>
          )}

          {/* GPS Proximity Guard: Nearby Tolerance Banner */}
          {proximityInfo.status === "NEARBY" && (
            <View className="bg-amber-50 border border-amber-200/90 rounded-2xl px-3.5 py-2.5 mb-3.5 flex-row items-center justify-between shadow-xs">
              <View className="flex-row items-center flex-1 mr-2">
                <Ionicons name="location" size={16} color="#d97706" />
                <View className="ml-2 flex-1">
                  <Text className="text-xs font-poppins-bold text-amber-800">
                    Nearby Pole ({proximityInfo.formattedDistance})
                  </Text>
                  <Text className="text-[10px] font-poppins text-amber-600">
                    Within acceptable physical setback tolerance
                  </Text>
                </View>
              </View>
              <View className="bg-amber-100/80 border border-amber-200 px-2 py-0.5 rounded-md shrink-0">
                <Text className="text-[9px] font-poppins-bold text-amber-700">
                  ACCEPTABLE
                </Text>
              </View>
            </View>
          )}

          {/* Active Hardware Issue Alert Banner */}
          {box.status === "ISSUE" && (
            <View className="bg-rose-50 border border-rose-200/90 rounded-3xl p-4 mb-3.5 shadow-xs">
              <View className="flex-row items-center justify-between mb-1.5">
                <View className="flex-row items-center flex-1 mr-2">
                  <View className="w-8 h-8 rounded-xl bg-rose-500/15 items-center justify-center mr-2.5 shrink-0">
                    <Ionicons name="warning" size={17} color="#dc2626" />
                  </View>
                  <Text className="text-xs font-poppins-bold text-rose-900 flex-1">
                    Active Hardware Issue Reported
                  </Text>
                </View>
                <View className="bg-rose-100 border border-rose-300 px-2 py-0.5 rounded-lg shrink-0">
                  <Text className="text-[9px] font-poppins-bold text-rose-800">
                    NEEDS REPAIR
                  </Text>
                </View>
              </View>
              <Text className="text-xs font-poppins text-rose-800">
                {box.latestIssue?.notes ||
                  box.notes ||
                  "Hardware problem or physical degradation reported. Inspection and repair required."}
              </Text>
              {box.latestIssue?.reportedBy && (
                <Text className="text-[10px] font-poppins text-rose-500 mt-1">
                  Reported by {box.latestIssue.reportedBy} ·{" "}
                  {box.latestIssue.reportedAt}
                </Text>
              )}
            </View>
          )}

          {/* 1. Classification & Hierarchy Card */}
          <View className="bg-white border border-slate-200/90 rounded-3xl p-4 mb-3.5 shadow-xs">
            <View
              className={`flex-row items-center justify-between ${
                box.category === "SUB_BOX" && !!box.parentCode ? "mb-3" : ""
              }`}
            >
              <View className="flex-row items-center flex-1 mr-2">
                <View
                  className={`w-10 h-10 rounded-2xl items-center justify-center mr-2.5 shrink-0 ${
                    box.category === "MAIN_BOX"
                      ? "bg-[#4d6029]/10"
                      : "bg-amber-500/10"
                  }`}
                >
                  <MaterialCommunityIcons
                    name="server-network"
                    size={20}
                    color={box.category === "MAIN_BOX" ? "#4d6029" : "#b45309"}
                  />
                </View>
                <View className="flex-1">
                  <Text
                    className="text-[13px] font-poppins-bold text-[#0f172a]"
                    numberOfLines={1}
                  >
                    {box.category === "MAIN_BOX"
                      ? "Main Distribution Box"
                      : "Sub-Distribution Box"}
                  </Text>
                </View>
              </View>

              {/* Status Pill */}
              <View
                className={`px-2.5 py-1 rounded-xl flex-row items-center border shrink-0 ${statusInfo.bg} ${statusInfo.border}`}
              >
                <View
                  className={`w-2 h-2 rounded-full mr-1.5 ${statusInfo.dot}`}
                />
                <Text
                  className={`text-[10px] font-poppins-bold ${statusInfo.text}`}
                >
                  {statusInfo.label}
                </Text>
              </View>
            </View>

            {/* Parent Box reference for Sub Boxes */}
            {box.category === "SUB_BOX" && !!box.parentCode && (
              <View className="pt-3 border-t border-slate-100 flex-row items-center justify-between">
                <View className="flex-row items-center flex-1 mr-2">
                  <Ionicons
                    name="git-network-outline"
                    size={14}
                    color="#64748b"
                  />
                  <Text className="text-xs font-poppins-medium text-[#475569] ml-1.5">
                    Parent Feeder Box:
                  </Text>
                </View>
                <View className="bg-slate-100 border border-slate-200/80 px-2.5 py-1 rounded-xl shrink-0">
                  <Text className="text-xs font-mono font-bold text-[#0f172a]">
                    {box.parentCode}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* 2. Location & GIS Coordinates Card */}
          <View className="bg-white border border-slate-200/90 rounded-3xl p-4 mb-3.5 shadow-xs">
            <View className="flex-row items-start">
              <View className="w-9 h-9 rounded-2xl bg-[#4d6029]/10 items-center justify-center mr-2.5 mt-0.5 shrink-0">
                <Ionicons name="location" size={18} color="#4d6029" />
              </View>
              <View className="flex-1">
                <Text className="text-[13px] font-poppins-bold text-[#0f172a]">
                  {box.siteName}
                </Text>
                <Text className="text-xs font-poppins text-[#64748b] mt-0.5 leading-relaxed">
                  {box.address}
                </Text>
                <Text className="text-[11px] font-poppins text-slate-500 mt-1">
                  Latitude:{" "}
                  <Text className="font-mono text-[#0f172a]">
                    {Number.isFinite(Number(box.latitude))
                      ? Number(box.latitude).toFixed(4)
                      : "N/A"}
                  </Text>
                  {" · "}
                  Longitude:{" "}
                  <Text className="font-mono text-[#0f172a]">
                    {Number.isFinite(normalizeLongitude(Number(box.longitude)))
                      ? normalizeLongitude(Number(box.longitude)).toFixed(4)
                      : "N/A"}
                  </Text>
                </Text>
              </View>
            </View>

            <View className="flex-row items-center justify-between flex-wrap gap-1.5 mt-3 pt-2.5 border-t border-slate-100">
              <View className="flex-row items-center">
                <Ionicons
                  name={
                    proximityInfo.isVerified ? "shield-checkmark" : "warning"
                  }
                  size={13}
                  color={proximityInfo.isVerified ? "#4d6029" : "#dc2626"}
                />
                <Text className="text-[10px] font-poppins-semibold text-slate-500 ml-1.5">
                  Proximity Guard:
                </Text>
              </View>
              <View
                className={`px-2.5 py-0.5 rounded-full border shrink-0 ${proximityInfo.badgeBg} ${proximityInfo.badgeBorder}`}
              >
                <Text
                  className={`text-[10px] font-poppins-bold ${proximityInfo.badgeText}`}
                >
                  {proximityInfo.badgeLabel}
                </Text>
              </View>
            </View>

            {/* Google Maps Turn-by-Turn Navigation */}
            <TouchableOpacity
              onPress={async () => {
                const opened = await openGoogleMapsNavigation(
                  box.latitude,
                  box.longitude,
                  box.siteName,
                );
                if (!opened) {
                  showToast(
                    "Unable to open Google Maps for this box's coordinates.",
                    "error",
                  );
                }
              }}
              className="mt-3 py-2 px-3 bg-[#4d6029]/10 border border-[#4d6029]/25 rounded-2xl flex-row items-center justify-center active:bg-[#4d6029]/20"
              activeOpacity={0.8}
            >
              <Ionicons name="navigate" size={15} color="#4d6029" />
              <Text className="text-xs font-poppins-bold text-[#4d6029] ml-1.5">
                Navigate to Box
              </Text>
              <Text className="text-[10px] font-poppins text-[#4d6029]/80 ml-1">
                (Google Maps)
              </Text>
              <Ionicons
                name="open-outline"
                size={13}
                color="#4d6029"
                style={{ marginLeft: 5, opacity: 0.7 }}
              />
            </TouchableOpacity>
          </View>

          {/* 3. Hardware Equipment Card */}
          <View className="bg-white border border-slate-200/90 rounded-3xl p-4 mb-3.5 shadow-sm">
            <View className="flex-row items-center justify-between mb-3 pb-2.5 border-b border-slate-100">
              <View className="flex-row items-center flex-1 mr-2">
                <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5 shrink-0">
                  <MaterialCommunityIcons
                    name="tools"
                    size={16}
                    color="#4d6029"
                  />
                </View>
                <Text
                  className="text-[13px] font-poppins-bold text-[#0f172a] flex-1"
                  numberOfLines={1}
                >
                  Hardware Equipment
                </Text>
              </View>
              <View className="bg-[#4d6029]/10 border border-[#4d6029]/20 px-2.5 py-0.5 rounded-full shrink-0">
                <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                  {displayEquipment.length} Registered
                </Text>
              </View>
            </View>

            {displayEquipment.length === 0 ? (
              <View className="bg-slate-50 p-4 rounded-2xl border border-slate-100 items-center justify-center">
                <MaterialCommunityIcons
                  name="toolbox-outline"
                  size={24}
                  color="#94a3b8"
                />
                <Text className="text-xs font-poppins-bold text-slate-700 mt-1.5">
                  No Registered Hardware Catalog Items
                </Text>
                <Text className="text-[11px] font-poppins text-slate-400 text-center mt-0.5">
                  Hardware components can be assigned to this box from the Admin
                  Console.
                </Text>
              </View>
            ) : (
              <View className="gap-2">
                {displayEquipment.map((item) => (
                  <View
                    key={item.id}
                    className="bg-slate-50 p-3 rounded-2xl border border-slate-200/70 flex-row items-center justify-between"
                  >
                    <View className="flex-row items-center flex-1 mr-2">
                      <View className="w-8 h-8 rounded-xl bg-[#4d6029] items-center justify-center mr-2.5 shrink-0">
                        <MaterialCommunityIcons
                          name={
                            (item.type || "").toLowerCase().includes("splitter")
                              ? "resistor-nodes"
                              : (item.type || "")
                                    .toLowerCase()
                                    .includes("breaker")
                                ? "flash"
                                : "shield-check"
                          }
                          size={16}
                          color="#ffffff"
                        />
                      </View>
                      <View className="flex-1">
                        <Text
                          className="text-xs font-poppins-bold text-[#0f172a] leading-snug"
                          numberOfLines={2}
                        >
                          {item.name}
                        </Text>
                        <Text
                          className="text-[10px] font-poppins text-[#64748b] mt-0.5"
                          numberOfLines={1}
                        >
                          {item.type} {item.serial ? `· SN: ${item.serial}` : ""}
                        </Text>
                      </View>
                    </View>

                    <View className="bg-[#AEAC78]/25 border border-[#AEAC78]/80 px-2 py-0.5 rounded-lg flex-row items-center shrink-0">
                      <View className="w-1.5 h-1.5 rounded-full bg-[#AEAC78] mr-1" />
                      <Text className="text-[9px] font-poppins-bold text-[#2d3416]">
                        {item.status || "OPERATIONAL"}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* 4. Splitter Port Matrix (Interactive Technician Drop Cable Activation) */}
          <PortGridCard
            totalPorts={box.totalPorts}
            portsOccupied={portsOccupied}
            clients={box.clients}
            onTapPort={handleTapPortTile}
          />

          {/* Connected Subscribers / Clients */}
          <View className="bg-white border border-slate-200/90 rounded-3xl p-4 mb-5 shadow-sm">
            <View className="flex-row items-center justify-between mb-3">
              <View className="flex-row items-center flex-1 mr-2">
                <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5 shrink-0">
                  <Ionicons name="people" size={16} color="#4d6029" />
                </View>
                <Text
                  className="text-[13px] font-poppins-bold text-[#0f172a] flex-1"
                  numberOfLines={1}
                >
                  Connected Subscribers
                </Text>
              </View>
              <Text className="text-xs font-poppins text-[#64748b] shrink-0">
                {box.clients?.length || 0} Assigned
              </Text>
            </View>

            {!box.clients || box.clients.length === 0 ? (
              <View className="bg-slate-50 p-5 rounded-2xl border border-slate-100 items-center justify-center">
                <Ionicons name="people-outline" size={28} color="#94a3b8" />
                <Text className="text-xs font-poppins-bold text-slate-700 mt-2">
                  No Active Subscribers
                </Text>
                <Text className="text-[11px] font-poppins text-slate-400 text-center mt-0.5">
                  Tap any empty port above (e.g. P1) to assign a drop wire from
                  pending work orders.
                </Text>
              </View>
            ) : (
              <View className="gap-2.5">
                {box.clients.map((sub, idx) => {
                  const resolvedPortNum =
                    sub.portNumber ||
                    parseInt(
                      String(sub.port || "").replace(/[^0-9]/g, ""),
                      10,
                    ) ||
                    idx + 1;
                  const isSubDisconnected = sub.status === "DISCONNECTED";
                  return (
                    <TouchableOpacity
                      key={sub.id || idx}
                      onPress={() => handleTapPortTile(resolvedPortNum, sub)}
                      activeOpacity={0.8}
                      className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 flex-row items-center justify-between"
                    >
                      <View className="flex-row items-center flex-1 mr-2">
                        <View
                          className={`w-8 h-8 rounded-xl items-center justify-center mr-2.5 shrink-0 ${
                            isSubDisconnected ? "bg-amber-600" : "bg-[#4d6029]"
                          }`}
                        >
                          <Text className="text-[10px] font-poppins-bold text-white">
                            P{resolvedPortNum}
                          </Text>
                        </View>
                        <View className="flex-1">
                          <View className="flex-row items-center flex-wrap">
                            <Text
                              className="text-xs font-poppins-bold text-[#0f172a] mr-1.5"
                              numberOfLines={1}
                            >
                              {sub.name}
                            </Text>
                            {sub.clientType && (
                              <View
                                className={`px-1.5 py-0.2 rounded border ${
                                  sub.clientType
                                    .toUpperCase()
                                    .includes("COMMERCIAL")
                                    ? "bg-blue-50 border-blue-200"
                                    : "bg-emerald-50 border-emerald-200"
                                }`}
                              >
                                <Text
                                  className={`text-[8px] font-poppins-bold ${
                                    sub.clientType
                                      .toUpperCase()
                                      .includes("COMMERCIAL")
                                      ? "text-blue-700"
                                      : "text-emerald-700"
                                  }`}
                                >
                                  {sub.clientType
                                    .toUpperCase()
                                    .includes("COMMERCIAL")
                                    ? "Commercial"
                                    : "Residential"}
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text
                            className="text-[10px] font-poppins text-[#64748b] mt-0.5"
                            numberOfLines={1}
                          >
                            {sub.accountNumber} · {sub.plan || "Standard Fiber"}
                          </Text>
                        </View>
                      </View>

                      <View
                        className={`px-2 py-0.5 rounded-lg flex-row items-center border shrink-0 ${
                          isSubDisconnected
                            ? "bg-amber-50 border-amber-300"
                            : "bg-[#AEAC78]/25 border-[#AEAC78]/80"
                        }`}
                      >
                        <View
                          className={`w-1.5 h-1.5 rounded-full mr-1 ${
                            isSubDisconnected ? "bg-amber-500" : "bg-[#AEAC78]"
                          }`}
                        />
                        <Text
                          className={`text-[9px] font-poppins-bold ${
                            isSubDisconnected
                              ? "text-amber-800"
                              : "text-[#2d3416]"
                          }`}
                        >
                          {sub.status || "CONNECTED"}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* 7. Field Audit Inspection Modal */}
      {isAuditModalOpen && (
        <FieldAuditModal
          visible={isAuditModalOpen}
          boxCode={box.code}
          currentBoxStatus={box.status}
          auditStatus={auditStatus}
          padlockVerified={padlockVerified}
          selectedIssueType={selectedIssueType}
          customIssueType={customIssueType}
          auditNotes={auditNotes}
          evidencePhoto={evidencePhoto}
          isCapturingPhoto={isCapturingPhoto}
          isSubmitting={isSubmittingAudit}
          feedbackBanner={
            toastMessage ? { message: toastMessage, type: toastType } : null
          }
          onDismissFeedback={dismissToast}
          onTogglePadlock={handleTogglePadlock}
          onSelectStatus={handleSelectStatus}
          onSelectIssueType={handleSelectIssueType}
          onChangeCustomIssueType={setCustomIssueType}
          onChangeAuditNotes={setAuditNotes}
          onRemovePhoto={() => setEvidencePhoto(null)}
          onTakePhoto={handleTakePhoto}
          onPickFromGallery={handlePickFromGallery}
          onSubmit={handleSubmitAudit}
          onClose={() => setIsAuditModalOpen(false)}
        />
      )}

      {/* 8. Assign Drop Wire Modal (Technician Drop Cable Activation on Empty Port) */}
      {isAssignPortModalOpen && selectedPortNumber !== null && (
        <AssignPortModal
          visible={isAssignPortModalOpen}
          portNumber={selectedPortNumber}
          pendingWorkOrders={pendingWorkOrders}
          loadingWorkOrders={loadingWorkOrders}
          workOrdersError={workOrdersError}
          selectedWorkOrderAcc={selectedWorkOrderAcc}
          isSubmitting={isSubmittingPortAction}
          feedbackBanner={
            toastMessage ? { message: toastMessage, type: toastType } : null
          }
          onDismissFeedback={dismissToast}
          onRetryWorkOrders={() => loadPendingWorkOrders(box?.clients || [])}
          onSelectWorkOrder={handleSelectWorkOrder}
          onConfirmAssign={handleConfirmAssignDropWire}
          onClose={() => setIsAssignPortModalOpen(false)}
        />
      )}

      {/* 9. Port Subscriber Inspector Modal (Occupied Port Details & Actions) */}
      {isPortInspectorModalOpen &&
        selectedPortNumber !== null &&
        selectedPortClient && (
          <PortInspectorModal
            visible={isPortInspectorModalOpen}
            boxCode={box.code}
            portNumber={selectedPortNumber}
            client={selectedPortClient}
            isSubmitting={isSubmittingPortAction}
            feedbackBanner={
              toastMessage ? { message: toastMessage, type: toastType } : null
            }
            onDismissFeedback={dismissToast}
            onToggleStatus={handleTogglePortStatus}
            onConfirmRelease={handleReleasePort}
            onClose={() => setIsPortInspectorModalOpen(false)}
          />
        )}
    </View>
  );
}
