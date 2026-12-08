import { SidebarNavigation, useSidebarCollapse } from "@/components/sidebar-navigation";
import { useAdminToast } from "@/context/admin-toast-context";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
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
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  logsService,
  type AuditLogItem,
  type EventCategory,
} from "@/services/logs";
import { formatDistance } from "@/utils/geo";

export type { AuditLogItem, EventCategory };

type CategoryFilter =
  | "ALL"
  | "SCAN"
  | "ALARM"
  | "BOX_UPDATE"
  | "PRINT"
  | "PORT_CHANGE"
  | "USER_REGISTER"
  | "OPERATIONS";

type DateRangeFilter = "ALL" | "TODAY" | "7D" | "30D";

const VALID_CATEGORY_FILTERS = new Set<CategoryFilter>([
  "ALL",
  "SCAN",
  "ALARM",
  "BOX_UPDATE",
  "PRINT",
  "PORT_CHANGE",
  "USER_REGISTER",
  "OPERATIONS",
]);

const OPERATIONS_CATEGORIES = new Set<EventCategory>([
  "USER_REGISTER",
  "BOX_UPDATE",
  "PORT_CHANGE",
  "PRINT",
]);

const isInspectableBoxCode = (item: AuditLogItem): boolean => {
  if (item.category === "USER_REGISTER") return false;
  const code = (item.targetBoxCode || "").trim().toUpperCase();
  return (
    Boolean(code) &&
    code !== "BOX" &&
    code !== "USER" &&
    code !== "SYS-ADMIN" &&
    code !== "SYSTEM" &&
    code !== "N/A"
  );
};

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

const parseLogTimestampMs = (item: Pick<AuditLogItem, "timestamp" | "timestampMs" | "createdAtIso">): number | null => {
  if (typeof item.timestampMs === "number" && Number.isFinite(item.timestampMs)) {
    return item.timestampMs;
  }
  if (item.createdAtIso) {
    const isoParsed = Date.parse(item.createdAtIso);
    if (!Number.isNaN(isoParsed)) return isoParsed;
  }
  if (!item.timestamp) return null;
  const normalized = item.timestamp.replace("·", " ").replace(/\s+/g, " ").trim();
  const parsed = Date.parse(normalized);
  if (!Number.isNaN(parsed)) return parsed;
  const datePart = item.timestamp.split("·")[0]?.trim();
  if (!datePart) return null;
  const fallback = Date.parse(datePart);
  return Number.isNaN(fallback) ? null : fallback;
};

const getVisiblePageNumbers = (
  currentPage: number,
  totalPages: number,
): (number | "...")[] => {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: (number | "...")[] = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push("...");
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  if (end < totalPages - 1) pages.push("...");
  pages.push(totalPages);
  return pages;
};

export default function ActivityLogsScreen() {
  const { showToast } = useAdminToast();
  const params = useLocalSearchParams<{
    boxCode?: string | string[];
    category?: string | string[];
  }>();

  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rawBoxCodeParam = Array.isArray(params.boxCode)
    ? params.boxCode[0]
    : params.boxCode;
  const rawCategoryParam = Array.isArray(params.category)
    ? params.category[0]
    : params.category;
  const cleanBoxCodeParam = (rawBoxCodeParam || "").trim();
  const cleanCategoryParam = (rawCategoryParam || "").trim().toUpperCase();
  const currentParamKey = `${cleanBoxCodeParam}|${cleanCategoryParam}`;

  const [searchQuery, setSearchQuery] = useState(cleanBoxCodeParam);
  const [activeCategoryFilter, setActiveCategoryFilter] =
    useState<CategoryFilter>(() =>
      VALID_CATEGORY_FILTERS.has(cleanCategoryParam as CategoryFilter)
        ? (cleanCategoryParam as CategoryFilter)
        : "ALL",
    );
  const [onlyGpsMismatches, setOnlyGpsMismatches] = useState(
    () =>
      cleanCategoryParam === "MISMATCH" ||
      cleanCategoryParam === "GPS_MISMATCH",
  );
  const [dateRange, setDateRange] = useState<DateRangeFilter>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [appliedParamKey, setAppliedParamKey] = useState(currentParamKey);

  if (currentParamKey !== appliedParamKey) {
    setAppliedParamKey(currentParamKey);
    if (cleanBoxCodeParam) {
      setSearchQuery(cleanBoxCodeParam);
    }
    if (
      cleanCategoryParam === "MISMATCH" ||
      cleanCategoryParam === "GPS_MISMATCH"
    ) {
      setOnlyGpsMismatches(true);
      setActiveCategoryFilter("ALL");
    } else if (VALID_CATEGORY_FILTERS.has(cleanCategoryParam as CategoryFilter)) {
      setActiveCategoryFilter(cleanCategoryParam as CategoryFilter);
      setOnlyGpsMismatches(false);
    }
    setCurrentPage(1);
  }

  useEffect(() => {
    let isMounted = true;

    async function loadLogs() {
      try {
        const res = await logsService.getAll();
        if (!isMounted) return;

        if (res.success && res.logs) {
          setLogs(res.logs);
        } else {
          setError(res.message || "Failed to load audit logs");
        }
      } catch (err: any) {
        if (!isMounted) return;
        setError(err.message || "Failed to connect to logs service");
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    loadLogs();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);

    try {
      const res = await logsService.getAll();
      if (res.success && res.logs) {
        setLogs(res.logs);
      } else {
        setError(res.message || "Failed to load audit logs");
      }
    } catch (err: any) {
      setError(err.message || "Failed to connect to logs service");
    } finally {
      setRefreshing(false);
    }
  }, []);
  const { isCollapsed: isSidebarCollapsed, toggleSidebar: toggleSidebarCollapse } = useSidebarCollapse();

  // Inspector Modal State + On-demand Evidence Photo Cache
  const [selectedLogForDetails, setSelectedLogForDetails] =
    useState<AuditLogItem | null>(null);
  const [loadedPhotoUri, setLoadedPhotoUri] = useState<string | null>(null);
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  const photoCacheRef = useRef<Record<string, string | null>>({});
  const activePhotoRequestRef = useRef<string | null>(null);

  const handleOpenLogDetails = useCallback(async (item: AuditLogItem) => {
    setSelectedLogForDetails(item);

    if (item.evidencePhoto) {
      activePhotoRequestRef.current = null;
      setLoadedPhotoUri(item.evidencePhoto);
      setLoadingPhoto(false);
      return;
    }

    if (item.hasEvidencePhoto && item.scanRecordId) {
      const scanId = item.scanRecordId;
      if (scanId in photoCacheRef.current && photoCacheRef.current[scanId]) {
        activePhotoRequestRef.current = null;
        setLoadedPhotoUri(photoCacheRef.current[scanId]);
        setLoadingPhoto(false);
        return;
      }

      activePhotoRequestRef.current = scanId;
      setLoadedPhotoUri(null);
      setLoadingPhoto(true);
      try {
        const res = await logsService.getScanPhoto(scanId);
        const photoUri = res.success ? res.evidencePhoto || null : null;
        // Only cache successfully loaded photos so transient failures can be retried
        if (res.success && photoUri) {
          photoCacheRef.current[scanId] = photoUri;
        }
        if (activePhotoRequestRef.current === scanId) {
          setLoadedPhotoUri(photoUri);
        }
      } catch {
        if (activePhotoRequestRef.current === scanId) {
          setLoadedPhotoUri(null);
        }
      } finally {
        if (activePhotoRequestRef.current === scanId) {
          setLoadingPhoto(false);
        }
      }
      return;
    }

    activePhotoRequestRef.current = null;
    setLoadedPhotoUri(null);
    setLoadingPhoto(false);
  }, []);

  const handleRetryEvidencePhoto = useCallback(async () => {
    if (!selectedLogForDetails?.scanRecordId) return;
    const scanId = selectedLogForDetails.scanRecordId;
    delete photoCacheRef.current[scanId];
    activePhotoRequestRef.current = scanId;
    setLoadedPhotoUri(null);
    setLoadingPhoto(true);
    try {
      const res = await logsService.getScanPhoto(scanId);
      const photoUri = res.success ? res.evidencePhoto || null : null;
      if (res.success && photoUri) {
        photoCacheRef.current[scanId] = photoUri;
      }
      if (activePhotoRequestRef.current === scanId) {
        setLoadedPhotoUri(photoUri);
      }
    } catch {
      if (activePhotoRequestRef.current === scanId) {
        setLoadedPhotoUri(null);
      }
    } finally {
      if (activePhotoRequestRef.current === scanId) {
        setLoadingPhoto(false);
      }
    }
  }, [selectedLogForDetails]);

  const handleCloseLogDetails = useCallback(() => {
    activePhotoRequestRef.current = null;
    setSelectedLogForDetails(null);
    setLoadedPhotoUri(null);
    setLoadingPhoto(false);
  }, []);

  const isWeb = Platform.OS === "web";

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    activeCategoryFilter !== "ALL" ||
    onlyGpsMismatches ||
    dateRange !== "ALL";

  const handleClearFilters = useCallback(() => {
    setSearchQuery("");
    setActiveCategoryFilter("ALL");
    setOnlyGpsMismatches(false);
    setDateRange("ALL");
    setCurrentPage(1);
  }, []);

  const handleInspectBox = useCallback(
    (boxCode: string) => {
      handleCloseLogDetails();
      router.push(
        `/admin/box-management?boxCode=${encodeURIComponent(boxCode)}` as any,
      );
    },
    [handleCloseLogDetails],
  );

  // Filter & Search Logic
  const filteredLogs = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    const now = new Date();
    const nowMs = now.getTime();
    const manilaNow = new Date(nowMs + MANILA_OFFSET_MS);
    const startOfTodayMs =
      Date.UTC(
        manilaNow.getUTCFullYear(),
        manilaNow.getUTCMonth(),
        manilaNow.getUTCDate(),
      ) - MANILA_OFFSET_MS;
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    return logs.filter((item) => {
      const matchesQuery =
        query === "" ||
        item.id.toLowerCase().includes(query) ||
        item.targetBoxCode.toLowerCase().includes(query) ||
        item.targetBoxName.toLowerCase().includes(query) ||
        item.actorName.toLowerCase().includes(query) ||
        item.title.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query);

      if (!matchesQuery) return false;

      if (activeCategoryFilter === "OPERATIONS") {
        if (!OPERATIONS_CATEGORIES.has(item.category)) return false;
      } else if (
        activeCategoryFilter !== "ALL" &&
        item.category !== activeCategoryFilter
      ) {
        return false;
      }

      if (onlyGpsMismatches && item.locationVerified !== false) {
        return false;
      }

      if (dateRange !== "ALL") {
        const tsMs = parseLogTimestampMs(item);
        if (tsMs === null) return false;
        if (dateRange === "TODAY" && tsMs < startOfTodayMs) return false;
        if (dateRange === "7D" && nowMs - tsMs > sevenDaysMs) return false;
        if (dateRange === "30D" && nowMs - tsMs > thirtyDaysMs) return false;
      }

      return true;
    });
  }, [logs, searchQuery, activeCategoryFilter, onlyGpsMismatches, dateRange]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredLogs.length);
  const paginatedLogs = filteredLogs.slice(startIndex, endIndex);
  const visiblePageNumbers = useMemo(
    () => getVisiblePageNumbers(safeCurrentPage, totalPages),
    [safeCurrentPage, totalPages],
  );

  const getCategoryBadge = (cat: EventCategory) => {
    switch (cat) {
      case "SCAN":
        return {
          bg: "bg-[#4d6029]/10 border border-[#4d6029]/20",
          text: "text-[#4d6029]",
          icon: "qrcode-scan",
          label: "QR Field Scan",
        };
      case "ALARM":
        return {
          bg: "bg-rose-50 border border-rose-200",
          text: "text-rose-700",
          icon: "alert-circle",
          label: "Hardware Alarm",
        };
      case "BOX_UPDATE":
        return {
          bg: "bg-[#4d6029]/10 border border-[#4d6029]/20",
          text: "text-[#4d6029]",
          icon: "server-network",
          iconColor: "#4d6029",
          label: "Box Registered",
        };
      case "PRINT":
        return {
          bg: "bg-[#4d6029]/10 border border-[#4d6029]/20",
          text: "text-[#4d6029]",
          icon: "printer",
          iconColor: "#4d6029",
          label: "A4 Print Batch",
        };
      case "PORT_CHANGE":
        return {
          bg: "bg-[#4d6029]/10 border border-[#4d6029]/20",
          text: "text-[#4d6029]",
          icon: "lan-connect",
          iconColor: "#4d6029",
          label: "Port Provisioned",
        };
      case "USER_REGISTER":
        return {
          bg: "bg-[#AEAC78]/25 border border-[#AEAC78]/80",
          text: "text-[#2d3416]",
          icon: "account-plus",
          label: "User Registered",
        };
    }
  };

  const handleExportLogs = () => {
    if (filteredLogs.length === 0) {
      showToast({
        title: "Nothing to Export",
        description: "No audit logs match the current search or filter criteria.",
        category: "INFO",
      });
      return;
    }

    const headers = [
      "Event ID",
      "Timestamp",
      "Category",
      "Actor Name",
      "Actor ID",
      "Target Box Code",
      "Target Box Name",
      "Title",
      "Description",
      "Device / IP",
      "Distance to Pole",
      "Location Verified",
    ];
    const rows = filteredLogs.map((l) => [
      `"${(l.id || "").replace(/"/g, '""')}"`,
      `"${(l.timestamp || "").replace(/"/g, '""')}"`,
      `"${(l.category || "").replace(/"/g, '""')}"`,
      `"${(l.actorName || "").replace(/"/g, '""')}"`,
      `"${(l.actorId || l.actorType || "").replace(/"/g, '""')}"`,
      `"${(l.targetBoxCode || "").replace(/"/g, '""')}"`,
      `"${(l.targetBoxName || "").replace(/"/g, '""')}"`,
      `"${(l.title || "").replace(/"/g, '""')}"`,
      `"${(l.description || "").replace(/"/g, '""')}"`,
      `"${(l.deviceOrIp || "").replace(/"/g, '""')}"`,
      `"${l.distanceMeters !== undefined && l.distanceMeters !== null ? formatDistance(l.distanceMeters) : "N/A"}"`,
      `"${l.locationVerified === false ? "MISMATCH" : l.distanceMeters !== undefined && l.distanceMeters !== null ? "VERIFIED" : "N/A"}"`,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const filename = `audit_logs_${hasActiveFilters ? "filtered_" : ""}${new Date().toISOString().slice(0, 10)}.csv`;

    if (isWeb && typeof document !== "undefined") {
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      showToast({
        title: "Audit Log Exported",
        description: `Downloaded ${filteredLogs.length} audit record${filteredLogs.length === 1 ? "" : "s"} (${filename}).`,
        category: "INFO",
      });
    } else {
      Alert.alert(
        "Audit Log Export",
        `Generated CSV report with ${filteredLogs.length} matching records.`,
      );
    }
  };

  const scanCount = logs.filter((l) => l.category === "SCAN").length;
  const alarmCount = logs.filter((l) => l.category === "ALARM").length;
  const updateCount = logs.filter((l) => l.category === "BOX_UPDATE").length;
  const portChangeCount = logs.filter(
    (l) => l.category === "PORT_CHANGE",
  ).length;
  const printCount = logs.filter((l) => l.category === "PRINT").length;
  const userRegCount = logs.filter(
    (l) => l.category === "USER_REGISTER",
  ).length;
  const operationsCount =
    userRegCount + printCount + updateCount + portChangeCount;
  const gpsMismatchCount = logs.filter(
    (l) => l.locationVerified === false,
  ).length;

  return (
    <SafeAreaView className="flex-1 bg-[#f0f3f6]">
      <StatusBar style="dark" />

      <View className="flex-1 flex-row h-full">
        {/* Responsive Collapsible Sidebar */}
        {isWeb && (
          <SidebarNavigation
            activeRoute="/admin/activity-logs"
            collapsed={isSidebarCollapsed}
            onToggleCollapse={toggleSidebarCollapse}
            className="hidden md:flex"
            badgeCounts={{
              logs: alarmCount > 0 ? String(alarmCount) : undefined,
            }}
          />
        )}

        {/* Main Activity Logs Canvas */}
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
                    <Ionicons
                      name="shield-checkmark"
                      size={20}
                      color="#4d6029"
                    />
                  </View>
                  <Text className="text-2xl font-poppins-bold text-[#0f172a]">
                    System Activity & Field Audit Logs
                  </Text>
                </View>
                <Text className="text-xs font-poppins text-[#64748b] mt-1 ml-12">
                  Immutable real-time audit trail of QR scans, enclosure
                  updates, print jobs, and alarm telemetry.
                </Text>
              </View>

              {/* Action Buttons */}
              <View className="flex-row items-center space-x-2.5">
                <TouchableOpacity
                  onPress={handleRefresh}
                  disabled={refreshing}
                  className="bg-white border border-slate-200/80 px-3.5 py-2.5 rounded-2xl flex-row items-center shadow-sm mr-2"
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="refresh-outline"
                    size={16}
                    color="#475569"
                  />
                  <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                    {refreshing ? "Refreshing..." : "Refresh"}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleExportLogs}
                  className="bg-white border border-slate-200/80 px-4 py-2.5 rounded-2xl flex-row items-center shadow-sm"
                  activeOpacity={0.8}
                >
                  <Ionicons name="download-outline" size={16} color="#475569" />
                  <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                    {hasActiveFilters
                      ? `Export Filtered (${filteredLogs.length})`
                      : "Export Audit Log"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Error Notification Banner */}
            {error && (
              <View className="mb-4 bg-rose-50 border border-rose-200 p-4 rounded-2xl flex-row items-center justify-between">
                <View className="flex-row items-center flex-1 mr-2">
                  <Ionicons name="alert-circle" size={18} color="#e11d48" />
                  <Text className="text-xs font-poppins text-rose-800 ml-2">
                    {error}
                  </Text>
                </View>
                <TouchableOpacity onPress={handleRefresh}>
                  <Text className="text-xs font-poppins-bold text-rose-700 underline">
                    Retry
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 1. TOP ROW OF 4 INTERACTIVE SUMMARY METRIC CARDS */}
            <View className="flex-row flex-wrap -mx-2 mb-5">
              {/* Card 1: Total Events */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    setActiveCategoryFilter("ALL");
                    setOnlyGpsMismatches(false);
                    setCurrentPage(1);
                  }}
                  className={`bg-white p-5 rounded-3xl shadow-sm justify-between h-32 ${
                    activeCategoryFilter === "ALL" && !onlyGpsMismatches
                      ? "border-2 border-[#4d6029]"
                      : "border border-slate-200/80"
                  }`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Total Events Logged
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-slate-100 items-center justify-center border border-slate-200">
                      <MaterialCommunityIcons
                        name="history"
                        size={16}
                        color="#475569"
                      />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {logs.length}
                    </Text>
                    <View className="bg-slate-100 px-2 py-0.5 rounded-full">
                      <Text className="text-[10px] font-poppins-bold text-[#475569]">
                        100% Immutable
                      </Text>
                    </View>
                  </View>
                  <Text className="text-[11px] font-poppins text-[#94a3b8]">
                    {activeCategoryFilter === "ALL" && !onlyGpsMismatches
                      ? "Showing all categories"
                      : "Click to show all events"}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Card 2: Field QR Scans */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    setOnlyGpsMismatches(false);
                    setActiveCategoryFilter((prev) =>
                      prev === "SCAN" ? "ALL" : "SCAN",
                    );
                    setCurrentPage(1);
                  }}
                  className={`bg-white p-5 rounded-3xl shadow-sm justify-between h-32 ${
                    activeCategoryFilter === "SCAN"
                      ? "border-2 border-[#4d6029]"
                      : "border border-slate-200/80"
                  }`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Verified QR Scans
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center border border-[#4d6029]/20">
                      <MaterialCommunityIcons
                        name="qrcode-scan"
                        size={16}
                        color="#4d6029"
                      />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {scanCount}
                    </Text>
                    <View className="bg-[#4d6029]/10 px-2.5 py-0.5 rounded-full border border-[#4d6029]/20">
                      <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                        GPS Verified
                      </Text>
                    </View>
                  </View>
                  <Text className="text-[11px] font-poppins text-[#94a3b8]">
                    {activeCategoryFilter === "SCAN"
                      ? "Filtered to QR scans"
                      : "Click to filter on-site scans"}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Card 3: Hardware Alarms */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    setOnlyGpsMismatches(false);
                    setActiveCategoryFilter((prev) =>
                      prev === "ALARM" ? "ALL" : "ALARM",
                    );
                    setCurrentPage(1);
                  }}
                  className={`bg-white p-5 rounded-3xl border-2 ${
                    activeCategoryFilter === "ALARM"
                      ? "border-rose-600"
                      : alarmCount > 0
                      ? "border-rose-500/30"
                      : "border-slate-200/80"
                  } shadow-sm justify-between h-32`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Hardware Alarms
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-rose-50 items-center justify-center border border-rose-200">
                      <Ionicons
                        name="alert-circle"
                        size={16}
                        color={alarmCount > 0 ? "#dc2626" : "#64748b"}
                      />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {alarmCount}
                    </Text>
                    <View
                      className={`px-2 py-0.5 rounded-full border ${
                        alarmCount > 0
                          ? "bg-rose-50 border-rose-200"
                          : "bg-slate-50 border-slate-200"
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-poppins-bold ${
                          alarmCount > 0 ? "text-rose-700" : "text-slate-600"
                        }`}
                      >
                        {alarmCount > 0
                          ? `${alarmCount} Active Fault${alarmCount > 1 ? "s" : ""}`
                          : "Nominal"}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-[11px] font-poppins text-[#94a3b8]">
                    {activeCategoryFilter === "ALARM"
                      ? "Filtered to hardware alarms"
                      : alarmCount > 0
                      ? "Click to filter active alarms"
                      : "Zero Active Anomalies"}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Card 4: Registrations & System Activity */}
              <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    setOnlyGpsMismatches(false);
                    setActiveCategoryFilter((prev) =>
                      prev === "OPERATIONS" ? "ALL" : "OPERATIONS",
                    );
                    setCurrentPage(1);
                  }}
                  className={`bg-white p-5 rounded-3xl shadow-sm justify-between h-32 ${
                    activeCategoryFilter === "OPERATIONS"
                      ? "border-2 border-[#4d6029]"
                      : "border border-slate-200/80"
                  }`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-medium text-[#64748b]">
                      Registrations & Prints
                    </Text>
                    <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center border border-[#4d6029]/20">
                      <MaterialCommunityIcons
                        name="account-plus-outline"
                        size={16}
                        color="#4d6029"
                      />
                    </View>
                  </View>
                  <View className="flex-row items-baseline space-x-2">
                    <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
                      {operationsCount}
                    </Text>
                    <View className="bg-[#4d6029]/10 px-2.5 py-0.5 rounded-full border border-[#4d6029]/20">
                      <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                        {userRegCount} Registered
                      </Text>
                    </View>
                  </View>
                  <Text className="text-[11px] font-poppins text-[#94a3b8]">
                    {activeCategoryFilter === "OPERATIONS"
                      ? "Filtered to ops & prints"
                      : "Click to filter users, nodes & prints"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* 2. SEARCH & FILTER CONTROLS BAR */}
            <View className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm mb-5 gap-3">
              {/* Row 1: Search Bar + Date Range + GPS Mismatch Filter */}
              <View className="flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Search Bar Input */}
                <View className="flex-1 flex-row items-center bg-[#f8fafc] border border-slate-200/80 rounded-2xl px-3.5 py-2.5">
                  <Ionicons name="search" size={17} color="#64748b" />
                  <TextInput
                    placeholder="Search by box code (e.g. DB-MN-01), user name, event ID, or keyword..."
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

                {/* Date Range & GPS Mismatch Controls */}
                <View className="flex-row items-center flex-wrap gap-2">
                  {/* Date Range Quick Filter */}
                  <View className="flex-row items-center bg-slate-100 p-1 rounded-xl">
                    {(
                      [
                        { id: "ALL", label: "All Time" },
                        { id: "TODAY", label: "Today" },
                        { id: "7D", label: "7 Days" },
                        { id: "30D", label: "30 Days" },
                      ] as { id: DateRangeFilter; label: string }[]
                    ).map((range) => (
                      <TouchableOpacity
                        key={range.id}
                        onPress={() => {
                          setDateRange(range.id);
                          setCurrentPage(1);
                        }}
                        activeOpacity={0.8}
                        className={`px-2.5 py-1 rounded-lg ${
                          dateRange === range.id ? "bg-white shadow-xs" : ""
                        }`}
                      >
                        <Text
                          className={`text-[11px] font-poppins-bold ${
                            dateRange === range.id
                              ? "text-[#0f172a]"
                              : "text-[#64748b]"
                          }`}
                        >
                          {range.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* GPS Mismatches Toggle Pill */}
                  <TouchableOpacity
                    onPress={() => {
                      setOnlyGpsMismatches((prev) => !prev);
                      setCurrentPage(1);
                    }}
                    activeOpacity={0.8}
                    className={`px-3 py-1.5 rounded-xl border flex-row items-center ${
                      onlyGpsMismatches
                        ? "bg-rose-600 border-rose-600"
                        : gpsMismatchCount > 0
                        ? "bg-rose-50 border-rose-200"
                        : "bg-white border-slate-200/80"
                    }`}
                  >
                    <Ionicons
                      name="warning-outline"
                      size={13}
                      color={
                        onlyGpsMismatches
                          ? "#ffffff"
                          : gpsMismatchCount > 0
                          ? "#dc2626"
                          : "#64748b"
                      }
                    />
                    <Text
                      className={`text-xs font-poppins-bold ml-1 ${
                        onlyGpsMismatches
                          ? "text-white"
                          : gpsMismatchCount > 0
                          ? "text-rose-700"
                          : "text-[#475569]"
                      }`}
                    >
                      GPS Mismatches ({gpsMismatchCount})
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Row 2: Category Filter Tabs + Clear Button */}
              <View className="flex-row items-center justify-between flex-wrap gap-2 pt-1 border-t border-slate-100">
                <View className="flex-row items-center flex-wrap gap-1.5">
                  {[
                    { id: "ALL", label: `All Events (${logs.length})` },
                    { id: "SCAN", label: `📱 Scans (${scanCount})` },
                    { id: "ALARM", label: `🚨 Alarms (${alarmCount})` },
                    { id: "USER_REGISTER", label: `👤 Registrations (${userRegCount})` },
                    { id: "BOX_UPDATE", label: `📦 Updates (${updateCount})` },
                    { id: "PORT_CHANGE", label: `🔌 Ports (${portChangeCount})` },
                    { id: "PRINT", label: `🖨️ Prints (${printCount})` },
                  ].map((filter) => (
                    <TouchableOpacity
                      key={filter.id}
                      onPress={() => {
                        setActiveCategoryFilter(filter.id as CategoryFilter);
                        setCurrentPage(1);
                      }}
                      activeOpacity={0.8}
                      className={`px-3 py-1.5 rounded-xl border ${
                        activeCategoryFilter === filter.id
                          ? "bg-[#4d6029] border-[#4d6029]"
                          : "bg-white border-slate-200/80 hover:bg-slate-50"
                      }`}
                    >
                      <Text
                        className={`text-xs font-poppins-bold ${
                          activeCategoryFilter === filter.id
                            ? "text-white"
                            : "text-[#475569]"
                        }`}
                      >
                        {filter.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {hasActiveFilters && (
                  <TouchableOpacity
                    onPress={handleClearFilters}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 flex-row items-center"
                  >
                    <Ionicons name="close-circle-outline" size={14} color="#475569" />
                    <Text className="text-[11px] font-poppins-bold text-[#475569] ml-1">
                      Reset Filters
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* 3. AUDIT LOGS TIMELINE DATA TABLE */}
            <View className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden mb-6">
              {/* Table Header Summary Strip */}
              <View className="px-6 py-4 border-b border-slate-100 flex-row items-center justify-between bg-white">
                <View className="flex-row items-center">
                  <Text className="text-sm font-poppins-bold text-[#0f172a]">
                    Audit Events Feed
                  </Text>
                  <View className="bg-slate-100 px-2.5 py-0.5 rounded-full ml-2.5">
                    <Text className="text-[11px] font-poppins-bold text-[#475569]">
                      {filteredLogs.length} Records
                    </Text>
                  </View>
                </View>
                <Text className="text-xs font-poppins text-[#94a3b8]">
                  Automated security logging with timestamp signatures
                </Text>
              </View>

              {/* Responsive Horizontal Scroll Container */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="w-full"
                contentContainerStyle={{ minWidth: "100%", flexGrow: 1 }}
              >
                <View className="w-full flex-1 min-w-[1140px]">
                  {/* Table Column Header */}
                  <View className="flex-row bg-[#f8fafc] border-b border-slate-200/80 px-6 py-3.5 items-center w-full">
                    <View className="flex-[1.4] min-w-[140px] pr-2">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider">
                        Timestamp
                      </Text>
                    </View>
                    <View className="flex-[2.4] min-w-[250px] pr-2">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider">
                        Event Category
                      </Text>
                    </View>
                    <View className="flex-[1.8] min-w-[180px] pr-2">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider">
                        Actor / User
                      </Text>
                    </View>
                    <View className="flex-[1.8] min-w-[180px] pr-2">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider">
                        Target Box
                      </Text>
                    </View>
                    <View className="flex-[3] min-w-[300px] pr-3">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider">
                        Activity Summary & Notes
                      </Text>
                    </View>
                    <View className="w-[90px] min-w-[90px] text-right">
                      <Text className="text-[11px] font-poppins-bold text-[#64748b] uppercase tracking-wider text-right">
                        Action
                      </Text>
                    </View>
                  </View>

                  {/* Table Body Rows */}
                  {loading && logs.length === 0 ? (
                    <View className="py-16 items-center justify-center">
                      <ActivityIndicator size="large" color="#4d6029" />
                      <Text className="text-xs font-poppins-medium text-slate-500 mt-3">
                        Loading system activity logs...
                      </Text>
                    </View>
                  ) : paginatedLogs.length === 0 ? (
                    <View className="py-16 items-center justify-center px-4">
                      <View className="w-12 h-12 rounded-2xl bg-slate-100 items-center justify-center mb-3">
                        <MaterialCommunityIcons
                          name="text-box-search-outline"
                          size={24}
                          color="#94a3b8"
                        />
                      </View>
                      <Text className="text-sm font-poppins-bold text-[#0f172a]">
                        No activity records found
                      </Text>
                      <Text className="text-xs font-poppins text-slate-500 text-center max-w-sm mt-1">
                        {hasActiveFilters
                          ? "Try adjusting your search terms, date range, or category filters to find matching records."
                          : "No activity records have been logged in the system yet."}
                      </Text>
                      {hasActiveFilters && (
                        <TouchableOpacity
                          onPress={handleClearFilters}
                          className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl"
                        >
                          <Text className="text-xs font-poppins-bold text-slate-700">
                            Clear Filters
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ) : (
                    paginatedLogs.map((item, index) => {
                      const catMeta = getCategoryBadge(item.category);
                      const canInspectBox = isInspectableBoxCode(item);

                      return (
                        <View
                          key={item.id}
                          className={`flex-row items-center px-6 py-4 border-b border-slate-100 hover:bg-slate-50 transition-colors w-full ${
                            index % 2 === 1 ? "bg-[#fafbfc]" : "bg-white"
                          }`}
                        >
                          {/* 1. Timestamp */}
                          <View className="flex-[1.4] min-w-[140px] pr-2">
                            <Text className="text-xs font-poppins-bold text-[#0f172a]">
                              {item.timestamp.split("·")[1]?.trim() ||
                                item.timestamp}
                            </Text>
                            <View className="flex-row items-center mt-0.5">
                              <Text className="text-[10px] font-poppins text-[#64748b]">
                                {item.timestamp.split("·")[0]?.trim()} ·{" "}
                                {item.relativeTime}
                              </Text>
                            </View>
                          </View>

                          {/* 2. Event Category (2-Column Grid Layout) */}
                          <View className="flex-[2.4] min-w-[250px] pr-2 flex-row items-center">
                            {/* Column A: Category Badge */}
                            <View className="flex-1 mr-2 items-start justify-center">
                              <View
                                className={`inline-flex self-start px-2.5 py-1 rounded-full flex-row items-center border ${catMeta.bg}`}
                              >
                                <MaterialCommunityIcons
                                  name={catMeta.icon as any}
                                  size={12}
                                  color={
                                    item.category === "ALARM"
                                      ? "#dc2626"
                                      : "#4d6029"
                                  }
                                />
                                <Text
                                  className={`text-[10px] font-poppins-bold ml-1.5 ${catMeta.text}`}
                                >
                                  {catMeta.label}
                                </Text>
                              </View>
                            </View>

                            {/* Column B: Proximity Guard Badge */}
                            <View className="flex-1 items-start justify-center">
                              {item.distanceMeters !== undefined && item.distanceMeters !== null && (
                                <View
                                  className={`inline-flex self-start px-2.5 py-0.5 rounded-full flex-row items-center border ${
                                    item.locationVerified === false
                                      ? "bg-rose-50 border-rose-300"
                                      : item.distanceMeters <= 50
                                      ? "bg-[#4d6029]/10 border-[#4d6029]/20"
                                      : "bg-amber-50 border-amber-200"
                                  }`}
                                >
                                  <Ionicons
                                    name={item.locationVerified === false ? "warning" : "shield-checkmark"}
                                    size={10}
                                    color={item.locationVerified === false ? "#dc2626" : "#4d6029"}
                                  />
                                  <Text
                                    className={`text-[9px] font-poppins-bold ml-1 ${
                                      item.locationVerified === false
                                        ? "text-rose-700"
                                        : item.distanceMeters <= 50
                                        ? "text-[#4d6029]"
                                        : "text-amber-800"
                                    }`}
                                  >
                                    {item.locationVerified === false
                                      ? `Mismatch (${formatDistance(item.distanceMeters)})`
                                      : `On-Site (${formatDistance(item.distanceMeters)})`}
                                  </Text>
                                </View>
                              )}
                            </View>
                          </View>

                          {/* 3. Actor / User */}
                          <View className="flex-[1.8] min-w-[180px] pr-2">
                            <Text
                              className="text-xs font-poppins-bold text-[#0f172a]"
                              numberOfLines={1}
                            >
                              {item.actorName}
                            </Text>
                            <Text
                              className="text-[10px] font-poppins text-[#64748b]"
                              numberOfLines={1}
                            >
                              {(item.actorId || item.actorType || "").replace(/technician/gi, "User")}
                            </Text>
                          </View>

                          {/* 4. Target Box */}
                          <View className="flex-[1.8] min-w-[180px] pr-2">
                            <View className="flex-row items-center flex-wrap gap-1">
                              {canInspectBox ? (
                                <TouchableOpacity
                                  onPress={() => handleInspectBox(item.targetBoxCode)}
                                  activeOpacity={0.8}
                                  className="px-2 py-0.5 rounded-md bg-[#0f172a] hover:bg-[#4d6029] flex-row items-center"
                                >
                                  <Text className="text-[10px] font-poppins-bold text-white">
                                    {item.targetBoxCode}
                                  </Text>
                                  <Ionicons
                                    name="open-outline"
                                    size={10}
                                    color="#cbd5e1"
                                    style={{ marginLeft: 3 }}
                                  />
                                </TouchableOpacity>
                              ) : (
                                <View
                                  className={`px-2 py-0.5 rounded-md ${
                                    item.category === "USER_REGISTER"
                                      ? "bg-[#4d6029]"
                                      : "bg-[#0f172a]"
                                  }`}
                                >
                                  <Text className="text-[10px] font-poppins-bold text-white">
                                    {item.targetBoxCode}
                                  </Text>
                                </View>
                              )}
                              {(item.hasEvidencePhoto || item.evidencePhoto) && (
                                <View className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 flex-row items-center">
                                  <Ionicons name="camera" size={10} color="#d97706" />
                                  <Text className="text-[9px] font-poppins-bold text-amber-800 ml-1">
                                    Photo
                                  </Text>
                                </View>
                              )}
                            </View>
                            <Text
                              className="text-[10px] font-poppins text-[#64748b] mt-0.5"
                              numberOfLines={1}
                            >
                              {item.targetBoxName}
                            </Text>
                          </View>

                          {/* 5. Summary & Description */}
                          <View className="flex-[3] min-w-[300px] pr-3">
                            <Text
                              className="text-xs font-poppins-bold text-[#0f172a]"
                              numberOfLines={1}
                            >
                              {item.title}
                            </Text>
                            <Text
                              className="text-[11px] font-poppins text-[#64748b] mt-0.5"
                              numberOfLines={2}
                            >
                              {item.description}
                            </Text>
                          </View>

                          {/* 6. Actions */}
                          <View className="w-[90px] min-w-[90px] flex-row items-center justify-end">
                            <TouchableOpacity
                              onPress={() => handleOpenLogDetails(item)}
                              className="bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 rounded-lg flex-row items-center shadow-xs"
                            >
                              <Ionicons
                                name="eye-outline"
                                size={12}
                                color="#ffffff"
                              />
                              <Text className="text-[10px] font-poppins-bold text-white ml-1">
                                View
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
                      {filteredLogs.length === 0 ? 0 : startIndex + 1} -{" "}
                      {endIndex}
                    </Text>{" "}
                    of{" "}
                    <Text className="font-poppins-bold text-[#0f172a]">
                      {filteredLogs.length}
                    </Text>{" "}
                    events
                  </Text>

                  {/* Rows per page selector */}
                  <View className="flex-row items-center bg-slate-100 px-2 py-0.5 rounded-lg">
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mr-1.5">
                      Show:
                    </Text>
                    {[5, 10, 20, 50].map((size) => (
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

                {/* Right: Page Indicator + Page Pills + Previous / Next */}
                <View className="flex-row items-center flex-wrap gap-1.5">
                  <Text className="text-[11px] font-poppins-medium text-[#64748b] mr-2">
                    Page{" "}
                    <Text className="font-poppins-bold text-[#0f172a]">
                      {safeCurrentPage}
                    </Text>{" "}
                    of{" "}
                    <Text className="font-poppins-bold text-[#0f172a]">
                      {totalPages}
                    </Text>
                  </Text>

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

                  {/* Page Number Pills */}
                  <View className="flex-row items-center gap-1">
                    {visiblePageNumbers.map((page, idx) =>
                      page === "..." ? (
                        <Text
                          key={`ellipsis-${idx}`}
                          className="px-1.5 text-xs font-poppins-bold text-slate-400"
                        >
                          …
                        </Text>
                      ) : (
                        <TouchableOpacity
                          key={page}
                          onPress={() => setCurrentPage(page)}
                          className={`min-w-[30px] h-[30px] px-2 rounded-xl items-center justify-center border ${
                            safeCurrentPage === page
                              ? "bg-[#4d6029] border-[#4d6029]"
                              : "bg-white border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          <Text
                            className={`text-xs font-poppins-bold ${
                              safeCurrentPage === page
                                ? "text-white"
                                : "text-[#475569]"
                            }`}
                          >
                            {page}
                          </Text>
                        </TouchableOpacity>
                      ),
                    )}
                  </View>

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

      {/* INSPECTOR MODAL: AUDIT EVENT DETAIL & TELEMETRY */}
      {selectedLogForDetails && (
        <Modal
          visible={!!selectedLogForDetails}
          transparent
          animationType="fade"
          onRequestClose={handleCloseLogDetails}
        >
          <View className="flex-1 bg-black/60 items-center justify-center p-4">
            <View className="bg-white rounded-3xl max-w-lg w-full max-h-[85vh] shadow-2xl border border-slate-100 overflow-hidden flex-col">
              {/* Header */}
              <View className="px-6 py-5 border-b border-slate-100 bg-slate-50 flex-row items-center justify-between">
                <View className="flex-row items-center">
                  <View className="w-9 h-9 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-3">
                    <Ionicons
                      name="shield-checkmark"
                      size={18}
                      color="#4d6029"
                    />
                  </View>
                  <View>
                    <Text className="text-base font-poppins-bold text-[#0f172a]">
                      Audit Event Record
                    </Text>
                    <Text className="text-[11px] font-mono text-[#64748b]">
                      {selectedLogForDetails.id}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={handleCloseLogDetails}
                  className="w-8 h-8 rounded-full bg-white border border-slate-200 items-center justify-center shadow-xs"
                >
                  <Ionicons name="close" size={18} color="#475569" />
                </TouchableOpacity>
              </View>

              {/* Event Content Body */}
              <ScrollView className="p-6 flex-1 max-h-[55vh] space-y-3.5">
                {/* Event Category & Title */}
                <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-3">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <View
                      className={`inline-flex self-start px-2.5 py-0.5 rounded-full border ${
                        getCategoryBadge(selectedLogForDetails.category).bg
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-poppins-bold ${
                          getCategoryBadge(selectedLogForDetails.category).text
                        }`}
                      >
                        {getCategoryBadge(selectedLogForDetails.category).label}
                      </Text>
                    </View>
                    <Text className="text-[10px] font-poppins text-[#64748b]">
                      {selectedLogForDetails.timestamp}
                    </Text>
                  </View>

                  <Text className="text-sm font-poppins-bold text-[#0f172a]">
                    {selectedLogForDetails.title}
                  </Text>
                  <Text className="text-xs font-poppins text-[#475569] mt-1 leading-relaxed">
                    {selectedLogForDetails.description}
                  </Text>
                </View>

                {/* Target Box & Actor Grid */}
                <View className="flex-row gap-2.5 mb-3">
                  {isInspectableBoxCode(selectedLogForDetails) ? (
                    <TouchableOpacity
                      onPress={() =>
                        handleInspectBox(selectedLogForDetails.targetBoxCode)
                      }
                      activeOpacity={0.8}
                      className="flex-1 bg-slate-50 hover:bg-[#4d6029]/5 p-3 rounded-xl border border-slate-200/70"
                    >
                      <View className="flex-row items-center justify-between">
                        <Text className="text-[10px] font-poppins-semibold text-[#64748b]">
                          Target Enclosure
                        </Text>
                        <Ionicons
                          name="open-outline"
                          size={12}
                          color="#4d6029"
                        />
                      </View>
                      <Text className="text-xs font-poppins-bold text-[#4d6029] mt-0.5">
                        {selectedLogForDetails.targetBoxCode}
                      </Text>
                      <Text
                        className="text-[10px] font-poppins text-[#64748b]"
                        numberOfLines={1}
                      >
                        {selectedLogForDetails.targetBoxName}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <View className="flex-1 bg-slate-50 p-3 rounded-xl border border-slate-200/70">
                      <Text className="text-[10px] font-poppins-semibold text-[#64748b]">
                        {selectedLogForDetails.category === "USER_REGISTER"
                          ? "Account Role"
                          : "Target Enclosure"}
                      </Text>
                      <Text className="text-xs font-poppins-bold text-[#0f172a] mt-0.5">
                        {selectedLogForDetails.targetBoxCode}
                      </Text>
                      <Text
                        className="text-[10px] font-poppins text-[#64748b]"
                        numberOfLines={1}
                      >
                        {selectedLogForDetails.targetBoxName}
                      </Text>
                    </View>
                  )}

                  <View className="flex-1 bg-slate-50 p-3 rounded-xl border border-slate-200/70">
                    <Text className="text-[10px] font-poppins-semibold text-[#64748b]">
                      {selectedLogForDetails.category === "USER_REGISTER"
                        ? "Registered User"
                        : "Actor / User"}
                    </Text>
                    <Text className="text-xs font-poppins-bold text-[#0f172a] mt-0.5">
                      {selectedLogForDetails.actorName}
                    </Text>
                    <Text
                      className="text-[10px] font-poppins text-[#64748b]"
                      numberOfLines={1}
                    >
                      {(selectedLogForDetails.actorId ||
                        selectedLogForDetails.actorType || "").replace(/technician/gi, "User")}
                    </Text>
                  </View>
                </View>

                {/* GPS Proximity Guard Inspection Card */}
                {selectedLogForDetails.distanceMeters !== undefined &&
                  selectedLogForDetails.distanceMeters !== null && (
                    <View
                      className={`mb-3.5 p-3.5 rounded-2xl border ${
                        selectedLogForDetails.locationVerified
                          ? "bg-[#4d6029]/10 border-[#4d6029]/20"
                          : "bg-rose-50 border-rose-300"
                      }`}
                    >
                      <View className="flex-row items-center justify-between mb-1.5">
                        <View className="flex-row items-center space-x-1.5">
                          <Ionicons
                            name={
                              selectedLogForDetails.locationVerified
                                ? "shield-checkmark"
                                : "warning"
                            }
                            size={16}
                            color={
                              selectedLogForDetails.locationVerified
                                ? "#4d6029"
                                : "#dc2626"
                            }
                          />
                          <Text className="text-xs font-poppins-bold text-[#0f172a] ml-1">
                            GPS Proximity Guard
                          </Text>
                        </View>
                        <View
                          className={`px-2.5 py-0.5 rounded-full border ${
                            selectedLogForDetails.locationVerified
                              ? "bg-[#4d6029]/15 border-[#4d6029]/30"
                              : "bg-rose-100 border-rose-300"
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-poppins-bold ${
                              selectedLogForDetails.locationVerified
                                ? "text-[#4d6029]"
                                : "text-rose-800"
                            }`}
                          >
                            {selectedLogForDetails.locationVerified
                              ? "Physical On-Site Verified"
                              : "Location Mismatch Flagged"}
                          </Text>
                        </View>
                      </View>
                      <Text className="text-[11px] font-poppins text-[#475569] mb-2">
                        {selectedLogForDetails.locationVerified
                          ? `Device coordinates verified within physical tolerance (${formatDistance(
                              selectedLogForDetails.distanceMeters
                            )}) of the registered pole.`
                          : `Scan submitted ${formatDistance(
                              selectedLogForDetails.distanceMeters
                            )} away from registered pole coordinates. Anti-cheating guard flagged this record.`}
                      </Text>
                      <View className="bg-white/80 p-2.5 rounded-xl border border-slate-200/60 flex-row justify-between items-center">
                        <View>
                          <Text className="text-[9px] font-poppins text-[#64748b] uppercase">
                            Distance to Pole
                          </Text>
                          <Text
                            className={`text-xs font-poppins-bold ${
                              selectedLogForDetails.locationVerified
                                ? "text-[#4d6029]"
                                : "text-rose-600"
                            }`}
                          >
                            {formatDistance(selectedLogForDetails.distanceMeters)}
                          </Text>
                        </View>
                        {selectedLogForDetails.scanLatitude &&
                          selectedLogForDetails.scanLongitude && (
                            <View className="items-end">
                              <Text className="text-[9px] font-poppins text-[#64748b] uppercase">
                                Scan Device GPS
                              </Text>
                              <Text className="text-[11px] font-mono text-[#0f172a]">
                                {Number(
                                  selectedLogForDetails.scanLatitude
                                ).toFixed(4)}
                                °,{" "}
                                {Number(
                                  selectedLogForDetails.scanLongitude
                                ).toFixed(4)}
                                °
                              </Text>
                            </View>
                          )}
                      </View>
                    </View>
                  )}

                {/* Attached Photo Evidence (Loaded On-Demand) */}
                {(selectedLogForDetails.hasEvidencePhoto ||
                  selectedLogForDetails.evidencePhoto) && (
                  <View className="mb-4 bg-slate-50 p-4 rounded-2xl border border-slate-200/70">
                    <View className="flex-row items-center justify-between mb-2.5">
                      <View className="flex-row items-center">
                        <Ionicons name="camera" size={16} color="#4d6029" />
                        <Text className="text-xs font-poppins-bold text-[#0f172a] ml-1.5">
                          Attached Field Photo Evidence:
                        </Text>
                      </View>
                      <View className="px-2 py-0.5 rounded-full bg-[#4d6029]/10 border border-[#4d6029]/20">
                        <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                          Field Proof
                        </Text>
                      </View>
                    </View>
                    {loadingPhoto ? (
                      <View className="rounded-xl bg-slate-100 border border-slate-200 h-[220px] items-center justify-center">
                        <ActivityIndicator size="small" color="#4d6029" />
                        <Text className="text-[11px] font-poppins-medium text-slate-500 mt-2">
                          Loading photo evidence...
                        </Text>
                      </View>
                    ) : loadedPhotoUri ? (
                      <View className="rounded-xl overflow-hidden bg-slate-900 border border-slate-200">
                        <Image
                          source={{ uri: loadedPhotoUri }}
                          style={{ width: "100%", height: 220 }}
                          resizeMode="contain"
                        />
                      </View>
                    ) : (
                      <View className="rounded-xl bg-slate-100 border border-slate-200 py-8 items-center justify-center">
                        <Ionicons
                          name="image-outline"
                          size={22}
                          color="#94a3b8"
                        />
                        <Text className="text-[11px] font-poppins text-slate-500 mt-1.5">
                          Photo evidence could not be loaded.
                        </Text>
                        {selectedLogForDetails.scanRecordId && (
                          <TouchableOpacity
                            onPress={handleRetryEvidencePhoto}
                            className="mt-3 px-3.5 py-1.5 rounded-xl bg-white border border-slate-300 flex-row items-center shadow-xs"
                            activeOpacity={0.8}
                          >
                            <Ionicons name="refresh" size={13} color="#4d6029" />
                            <Text className="text-[11px] font-poppins-bold text-[#4d6029] ml-1.5">
                              Retry Loading Photo
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    )}
                  </View>
                )}

                {/* Telemetry & Device Metadata */}
                <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70">
                  <Text className="text-xs font-poppins-bold text-[#0f172a] mb-2">
                    Diagnostic Telemetry & Metadata:
                  </Text>

                  <View className="space-y-1.5 text-xs">
                    <View className="flex-row justify-between py-1 border-b border-slate-200/60">
                      <Text className="text-[11px] font-poppins text-[#64748b]">
                        Client Device / IP
                      </Text>
                      <Text className="text-[11px] font-mono font-medium text-[#0f172a]">
                        {selectedLogForDetails.deviceOrIp}
                      </Text>
                    </View>

                    {selectedLogForDetails.gpsCoordinates && (
                      <View className="flex-row justify-between py-1 border-b border-slate-200/60">
                        <Text className="text-[11px] font-poppins text-[#64748b]">
                          GPS Coordinates
                        </Text>
                        <Text className="text-[11px] font-mono font-medium text-[#4d6029]">
                          {selectedLogForDetails.gpsCoordinates}
                        </Text>
                      </View>
                    )}

                    {selectedLogForDetails.metadata &&
                      Object.entries(selectedLogForDetails.metadata).map(
                        ([k, v]) => (
                          <View
                            key={k}
                            className="flex-row justify-between py-1 border-b border-slate-200/60"
                          >
                            <Text className="text-[11px] font-poppins text-[#64748b]">
                              {k}
                            </Text>
                            <Text className="text-[11px] font-poppins-bold text-[#0f172a]">
                              {v}
                            </Text>
                          </View>
                        ),
                      )}
                  </View>
                </View>
              </ScrollView>

              {/* Footer */}
              <View className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex-row items-center justify-between gap-2">
                {isInspectableBoxCode(selectedLogForDetails) ? (
                  <TouchableOpacity
                    onPress={() =>
                      handleInspectBox(selectedLogForDetails.targetBoxCode)
                    }
                    className="px-4 py-2.5 bg-[#4d6029]/10 border border-[#4d6029]/30 rounded-xl flex-row items-center"
                  >
                    <Ionicons name="cube-outline" size={14} color="#4d6029" />
                    <Text className="text-xs font-poppins-bold text-[#4d6029] ml-1.5">
                      Inspect {selectedLogForDetails.targetBoxCode}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View />
                )}

                <TouchableOpacity
                  onPress={handleCloseLogDetails}
                  className="px-5 py-2.5 bg-slate-900 rounded-xl"
                >
                  <Text className="text-xs font-poppins-bold text-white">
                    Close
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}
