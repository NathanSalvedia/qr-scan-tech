import { OfflineCacheBanner } from "@/components/offline-cache-banner";
import { boxService, DistributionBox } from "@/services/boxes";
import { logsService, RecentScanItem } from "@/services/logs";
import { settingsService } from "@/services/settings";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  RefreshControl,
  ScrollView,
  SectionList,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type ActiveTab = "MY_SCANS" | "ALL_BOXES";
type BoxFilter = "ALL" | "ACTIVE" | "ISSUE" | "NEEDS_TAG" | "MAIN_BOX" | "SUB_BOX";

const VALID_FILTERS = new Set<BoxFilter>([
  "ALL",
  "ACTIVE",
  "ISSUE",
  "NEEDS_TAG",
  "MAIN_BOX",
  "SUB_BOX",
]);

const resolveScanStatus = (
  item: RecentScanItem,
): "ACTIVE" | "NEEDS_TAG" | "ISSUE" => {
  if (item.status === "ISSUE" || item.boxStatus === "ISSUE") return "ISSUE";
  if (item.status === "NEEDS_TAG" || item.boxStatus === "NEEDS_TAG") {
    return "NEEDS_TAG";
  }
  return "ACTIVE";
};

export default function UserBoxesScreen() {
  const params = useLocalSearchParams<{
    tab?: string | string[];
    filter?: string | string[];
  }>();
  const rawTabParam = (Array.isArray(params.tab) ? params.tab[0] : params.tab || "")
    .trim()
    .toUpperCase();
  const rawFilterParam = (
    Array.isArray(params.filter) ? params.filter[0] : params.filter || ""
  )
    .trim()
    .toUpperCase();
  const currentParamKey = `${rawTabParam}|${rawFilterParam}`;

  const [userSelection, setUserSelection] = useState<{
    paramKey: string;
    tab?: ActiveTab;
    filter?: BoxFilter;
  }>({ paramKey: currentParamKey });

  const activeTab: ActiveTab =
    userSelection.paramKey === currentParamKey && userSelection.tab
      ? userSelection.tab
      : rawTabParam === "ALL_BOXES"
        ? "ALL_BOXES"
        : "MY_SCANS";

  const activeFilter: BoxFilter =
    userSelection.paramKey === currentParamKey && userSelection.filter
      ? userSelection.filter
      : VALID_FILTERS.has(rawFilterParam as BoxFilter)
        ? (rawFilterParam as BoxFilter)
        : "ALL";

  const setActiveTab = (nextTab: ActiveTab) =>
    setUserSelection((prev) => ({
      paramKey: currentParamKey,
      filter: prev.paramKey === currentParamKey ? prev.filter : undefined,
      tab: nextTab,
    }));

  const setActiveFilter = (nextFilter: BoxFilter) =>
    setUserSelection((prev) => ({
      paramKey: currentParamKey,
      tab: prev.paramKey === currentParamKey ? prev.tab : undefined,
      filter: nextFilter,
    }));

  const [scans, setScans] = useState<RecentScanItem[]>([]);
  const [allBoxes, setAllBoxes] = useState<DistributionBox[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const isMountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, trimmed ? 180 : 0);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const filterTaggedBoxesOnly = useCallback((items: RecentScanItem[]) => {
    return items.filter((item) => resolveScanStatus(item) !== "NEEDS_TAG");
  }, []);

  const loadData = useCallback(
    async (isManualRefresh = false) => {
      const reqId = ++loadSeqRef.current;
      if (isManualRefresh) setRefreshing(true);
      try {
        const [scansRes, boxesRes] = await Promise.all([
          logsService.getMyRecentScans(50),
          boxService.getAll(),
        ]);

        if (!isMountedRef.current || reqId !== loadSeqRef.current) return;

        if (scansRes.success && Array.isArray(scansRes.scans)) {
          const tagged = filterTaggedBoxesOnly(scansRes.scans);
          setScans(tagged);
          settingsService.saveOfflineRecentScans(tagged).catch(() => {});
        } else {
          const cachedScans = await settingsService.getOfflineRecentScans();
          if (
            isMountedRef.current &&
            reqId === loadSeqRef.current &&
            cachedScans.length > 0
          ) {
            setScans(filterTaggedBoxesOnly(cachedScans as RecentScanItem[]));
          }
        }

        if (boxesRes.success && Array.isArray(boxesRes.boxes)) {
          setAllBoxes(boxesRes.boxes as DistributionBox[]);
          setIsOfflineCache(false);
          settingsService.saveOfflineBoxes(boxesRes.boxes).catch(() => {});
        } else {
          const [cached, syncTs] = await Promise.all([
            settingsService.getOfflineBoxes(),
            settingsService.getLastSyncTimestamp(),
          ]);
          if (!isMountedRef.current || reqId !== loadSeqRef.current) return;
          if (cached.length > 0) {
            setAllBoxes(cached);
            setIsOfflineCache(true);
            setLastSyncTime(settingsService.formatLastSyncTime(syncTs));
          } else if (boxesRes.isNetworkError || scansRes.isNetworkError) {
            setIsOfflineCache(true);
            setLastSyncTime(settingsService.formatLastSyncTime(syncTs));
          }
        }
      } catch (err) {
        console.warn("Failed to load boxes & scan history:", err);
        const [cached, cachedScans, syncTs] = await Promise.all([
          settingsService.getOfflineBoxes(),
          settingsService.getOfflineRecentScans(),
          settingsService.getLastSyncTimestamp(),
        ]);
        if (!isMountedRef.current || reqId !== loadSeqRef.current) return;
        if (cached.length > 0) {
          setAllBoxes(cached);
        }
        if (cachedScans.length > 0) {
          setScans(filterTaggedBoxesOnly(cachedScans as RecentScanItem[]));
        }
        setIsOfflineCache(true);
        setLastSyncTime(settingsService.formatLastSyncTime(syncTs));
      } finally {
        if (isMountedRef.current && reqId === loadSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filterTaggedBoxesOnly],
  );

  // Refresh whenever screen comes into focus (also handles initial load)
  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData]),
  );

  const handleSwitchTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (
      tab === "MY_SCANS" &&
      (activeFilter === "NEEDS_TAG" || activeFilter === "ACTIVE")
    ) {
      setActiveFilter("ALL");
    }
  };

  // Deduplicated Personal Scan History (latest scan per unique box)
  const uniqueScans = useMemo(() => {
    const seen = new Set<string>();
    const list: RecentScanItem[] = [];
    for (const entry of scans) {
      if (resolveScanStatus(entry) === "NEEDS_TAG") continue;
      const key = entry.boxId || entry.boxCode;
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      list.push(entry);
    }
    return list;
  }, [scans]);

  // Filtered Personal Scan History (strictly this technician's own scans)
  const filteredHistory = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    return uniqueScans.filter((entry) => {
      const matchesSearch =
        q === "" ||
        entry.boxCode.toLowerCase().includes(q) ||
        (entry.tier || "").toLowerCase().includes(q) ||
        (entry.siteName || "").toLowerCase().includes(q);

      if (!matchesSearch) return false;

      if (activeFilter === "MAIN_BOX") return entry.category === "MAIN_BOX";
      if (activeFilter === "SUB_BOX") return entry.category === "SUB_BOX";
      if (activeFilter === "ISSUE") return resolveScanStatus(entry) === "ISSUE";
      if (activeFilter === "ACTIVE") return resolveScanStatus(entry) === "ACTIVE";
      return true;
    });
  }, [uniqueScans, debouncedSearch, activeFilter]);

  // Filtered Network Boxes directory
  const filteredAllBoxes = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    return allBoxes.filter((box) => {
      const matchesSearch =
        q === "" ||
        (box.code || "").toLowerCase().includes(q) ||
        (box.siteName || "").toLowerCase().includes(q) ||
        (box.address || "").toLowerCase().includes(q) ||
        (box.zone || "").toLowerCase().includes(q);

      if (!matchesSearch) return false;

      if (activeFilter === "MAIN_BOX") return box.category === "MAIN_BOX";
      if (activeFilter === "SUB_BOX") return box.category === "SUB_BOX";
      if (activeFilter === "ACTIVE") return box.status === "ACTIVE";
      if (activeFilter === "ISSUE") return box.status === "ISSUE";
      if (activeFilter === "NEEDS_TAG") return box.status === "NEEDS_TAG";
      return true;
    });
  }, [allBoxes, debouncedSearch, activeFilter]);

  const todayLabel = `Today · ${new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  })}`;

  const formatScanTime = useCallback((createdAt?: string, fallback?: string): string => {
    if (!createdAt) return fallback || "Just now";
    try {
      const d = new Date(createdAt);
      if (isNaN(d.getTime())) return fallback || "Just now";
      return d.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Manila",
      });
    } catch {
      return fallback || "Just now";
    }
  }, []);

  const getScanDateGroup = useCallback(
    (createdAt?: string, serverGroup?: string): "TODAY" | "YESTERDAY" | "EARLIER" => {
      if (
        serverGroup &&
        (serverGroup === "TODAY" || serverGroup === "YESTERDAY" || serverGroup === "EARLIER")
      ) {
        return serverGroup;
      }
      if (!createdAt) return "TODAY";
      try {
        const d = new Date(createdAt);
        if (isNaN(d.getTime())) return "TODAY";
        const now = new Date();
        const todayManila = now.toLocaleDateString("en-US", { timeZone: "Asia/Manila" });
        const yesterdayDate = new Date(now);
        yesterdayDate.setDate(now.getDate() - 1);
        const yesterdayManila = yesterdayDate.toLocaleDateString("en-US", {
          timeZone: "Asia/Manila",
        });
        const scanManila = d.toLocaleDateString("en-US", { timeZone: "Asia/Manila" });

        if (scanManila === todayManila) return "TODAY";
        if (scanManila === yesterdayManila) return "YESTERDAY";
        return "EARLIER";
      } catch {
        return "TODAY";
      }
    },
    [],
  );

  const handleOpenBoxDetails = (boxCode: string, boxId?: string) => {
    router.push({
      pathname: "/user/box-details",
      params: boxId ? { code: boxCode, id: boxId } : { code: boxCode },
    });
  };

  const promptTaggingRequired = (boxCode: string) => {
    Alert.alert(
      "Tagging Required",
      `Distribution box "${boxCode}" has not been tagged with a physical QR placard yet.\n\nBox specifications, port configurations, and telemetry will become viewable once the tag is affixed and activated on-site.`,
      [
        { text: "Dismiss", style: "cancel" },
        {
          text: "Open Scanner",
          onPress: () => router.push("/user/scanner"),
        },
      ],
    );
  };

  const handleScanItemPress = (item: RecentScanItem) => {
    const status = item.status || item.boxStatus;
    if (status === "NEEDS_TAG" || (status !== "ACTIVE" && status !== "ISSUE")) {
      promptTaggingRequired(item.boxCode);
      return;
    }
    handleOpenBoxDetails(item.boxCode, item.boxId);
  };

  const handleNetworkBoxPress = (box: DistributionBox) => {
    if (box.status === "NEEDS_TAG") {
      promptTaggingRequired(box.code);
      return;
    }
    handleOpenBoxDetails(box.code, box.id);
  };

  const getCategoryBadge = (category: string) => {
    const isMain = category === "MAIN_BOX";
    return (
      <View
        className={`px-2 py-0.5 rounded-md ${
          isMain ? "bg-[#4d6029]/10" : "bg-amber-500/10"
        }`}
      >
        <Text
          className={`text-[9px] font-poppins-bold ${
            isMain ? "text-[#4d6029]" : "text-amber-800"
          }`}
        >
          {isMain ? "MAIN BOX" : "SUB BOX"}
        </Text>
      </View>
    );
  };

  const getStatusPill = (status: string, auditNotes?: string) => {
    if (status === "ACTIVE") {
      return (
        <View
          style={{ backgroundColor: "#AEAC7820", borderColor: "#AEAC7840" }}
          className="px-2.5 py-0.5 rounded-full flex-row items-center border"
        >
          <View
            style={{ backgroundColor: "#AEAC78" }}
            className="w-1.5 h-1.5 rounded-full mr-1.5"
          />
          <Text
            style={{ color: "#5c5b36" }}
            className="text-[10px] font-poppins-semibold"
          >
            Operational
          </Text>
        </View>
      );
    }
    if (status === "ISSUE") {
      const matches = auditNotes?.match(/\[(.*?)\]/g);
      let issueLabel = "Hardware Issue";
      if (matches) {
        for (const m of matches) {
          const inner = m.slice(1, -1).trim();
          if (inner && !inner.includes("LOCATION MISMATCH")) {
            issueLabel = inner;
            break;
          }
        }
      }

      return (
        <View className="bg-rose-100 border border-rose-200 px-2.5 py-0.5 rounded-full flex-row items-center max-w-[150px]">
          <View className="w-1.5 h-1.5 rounded-full bg-rose-600 mr-1.5 shrink-0" />
          <Text
            numberOfLines={1}
            className="text-[10px] font-poppins-semibold text-rose-800"
          >
            {issueLabel}
          </Text>
        </View>
      );
    }
    return (
      <View className="bg-amber-100 border border-amber-200 px-2.5 py-0.5 rounded-full flex-row items-center">
        <View className="w-1.5 h-1.5 rounded-full bg-amber-600 mr-1.5" />
        <Text className="text-[10px] font-poppins-semibold text-amber-800">
          Needs Tag
        </Text>
      </View>
    );
  };

  // Counts for active tab pills (derived from deduplicated uniqueScans on MY_SCANS)
  const activeSourceCount =
    activeTab === "MY_SCANS" ? uniqueScans.length : allBoxes.length;
  const activeBoxesCount = useMemo(
    () => allBoxes.filter((b) => b.status === "ACTIVE").length,
    [allBoxes],
  );
  const issuesCount = useMemo(() => {
    if (activeTab === "MY_SCANS") {
      return uniqueScans.filter((b) => resolveScanStatus(b) === "ISSUE").length;
    }
    return allBoxes.filter((b) => b.status === "ISSUE").length;
  }, [activeTab, uniqueScans, allBoxes]);

  const needsTagCount = useMemo(
    () => allBoxes.filter((b) => b.status === "NEEDS_TAG").length,
    [allBoxes],
  );

  const mainBoxesCount = useMemo(() => {
    if (activeTab === "MY_SCANS") {
      return uniqueScans.filter((b) => b.category === "MAIN_BOX").length;
    }
    return allBoxes.filter((b) => b.category === "MAIN_BOX").length;
  }, [activeTab, uniqueScans, allBoxes]);

  const subBoxesCount = useMemo(() => {
    if (activeTab === "MY_SCANS") {
      return uniqueScans.filter((b) => b.category === "SUB_BOX").length;
    }
    return allBoxes.filter((b) => b.category === "SUB_BOX").length;
  }, [activeTab, uniqueScans, allBoxes]);

  const networkIssuesTotal = useMemo(
    () => allBoxes.filter((b) => b.status === "ISSUE").length,
    [allBoxes],
  );

  const scanSections = useMemo(() => {
    const today: RecentScanItem[] = [];
    const yesterday: RecentScanItem[] = [];
    const earlier: RecentScanItem[] = [];

    for (const item of filteredHistory) {
      const group = getScanDateGroup(item.createdAt, item.dateGroup);
      if (group === "TODAY") {
        today.push(item);
      } else if (group === "YESTERDAY") {
        yesterday.push(item);
      } else {
        earlier.push(item);
      }
    }

    const sections: { title: string; isToday: boolean; data: RecentScanItem[] }[] =
      [];
    if (today.length > 0) {
      sections.push({ title: todayLabel, isToday: true, data: today });
    }
    if (yesterday.length > 0) {
      sections.push({ title: "Yesterday", isToday: false, data: yesterday });
    }
    if (earlier.length > 0) {
      sections.push({ title: "Earlier", isToday: false, data: earlier });
    }
    return sections;
  }, [filteredHistory, getScanDateGroup, todayLabel]);

  const renderScanCard = (item: RecentScanItem, isToday: boolean) => {
    const status = resolveScanStatus(item);
    return (
      <TouchableOpacity
        key={item.id}
        onPress={() => handleScanItemPress(item)}
        className="bg-white rounded-2xl p-4 mb-3 border border-slate-200/80 shadow-sm shadow-slate-200/40 active:bg-slate-50"
        activeOpacity={0.78}
      >
        <View className="flex-row items-center justify-between mb-2">
          <View className="flex-row items-center flex-1 pr-2">
            <View
              className={`w-8 h-8 rounded-xl items-center justify-center mr-2.5 ${
                isToday ? "bg-[#4d6029]/10" : "bg-slate-100"
              }`}
            >
              <MaterialCommunityIcons
                name={item.category === "MAIN_BOX" ? "server-network" : "cube-outline"}
                size={18}
                color={isToday ? "#4d6029" : "#475569"}
              />
            </View>
            <View className="flex-1">
              <View className="flex-row items-center">
                <Text className="text-sm font-poppins-bold text-[#0f172a] mr-2">
                  {item.boxCode}
                </Text>
                {getCategoryBadge(item.category)}
              </View>
              <Text
                numberOfLines={1}
                className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5"
              >
                {item.siteName || item.tier || "Distribution Node"}
              </Text>
            </View>
          </View>
          {getStatusPill(status, item.auditNote)}
        </View>

        <View className="flex-row items-center justify-between bg-[#f8fafc] rounded-xl p-2.5 my-1.5 border border-slate-100">
          <View className="flex-row items-center">
            <MaterialCommunityIcons name="lan" size={13} color="#64748b" />
            <Text className="text-[11px] font-poppins-medium text-[#475569] ml-1">
              {item.portsUsed ?? 0}/{item.totalPorts ?? 24} Ports
            </Text>
          </View>
          <View className="flex-row items-center">
            <Ionicons name="time-outline" size={13} color="#64748b" />
            <Text className="text-[11px] font-poppins-medium text-[#64748b] ml-1">
              {formatScanTime(item.createdAt, item.timeLabel)}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-[#f8fafc]">
      <StatusBar style="dark" />

      {/* Main Container */}
      <View className="flex-1 px-4 pt-3 max-w-[600px] w-full self-center">
        {/* Top Screen Header */}
        <View className="flex-row items-center justify-between mb-3.5">
          <View className="flex-1">
            <Text className="text-[11px] font-poppins-semibold tracking-wider text-[#64748b] uppercase">
              MultiFactors Sales
            </Text>
            <Text className="text-2xl font-poppins-bold text-[#0f172a] mt-0.5">
              Distribution Boxes
            </Text>
          </View>
          <View className="w-10 h-10 rounded-2xl bg-[#4d6029]/10 items-center justify-center border border-[#4d6029]/20">
            <MaterialCommunityIcons
              name={activeTab === "MY_SCANS" ? "archive-clock-outline" : "server-network"}
              size={22}
              color="#4d6029"
            />
          </View>
        </View>

        {/* Offline Cache Indicator */}
        {isOfflineCache && (
          <OfflineCacheBanner
            lastSyncTime={lastSyncTime}
            onRetry={() => loadData(true)}
            retrying={refreshing}
            className="mb-3"
          />
        )}

        {/* Segmented Mode Switcher: My Scans vs All Network Boxes */}
        <View className="bg-slate-200/70 p-1 rounded-2xl flex-row mb-3">
          <TouchableOpacity
            onPress={() => handleSwitchTab("MY_SCANS")}
            activeOpacity={0.85}
            className={`flex-1 py-2 rounded-xl flex-row items-center justify-center ${
              activeTab === "MY_SCANS" ? "bg-white shadow-xs" : "bg-transparent"
            }`}
          >
            <MaterialCommunityIcons
              name="history"
              size={14}
              color={activeTab === "MY_SCANS" ? "#4d6029" : "#64748b"}
            />
            <Text
              className={`text-xs font-poppins-bold ml-1.5 ${
                activeTab === "MY_SCANS" ? "text-[#0f172a]" : "text-[#64748b]"
              }`}
            >
              My Scans ({uniqueScans.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => handleSwitchTab("ALL_BOXES")}
            activeOpacity={0.85}
            className={`flex-1 py-2 rounded-xl flex-row items-center justify-center ${
              activeTab === "ALL_BOXES" ? "bg-white shadow-sm" : "bg-transparent"
            }`}
          >
            <Ionicons
              name="cube-outline"
              size={14}
              color={activeTab === "ALL_BOXES" ? "#4d6029" : "#64748b"}
            />
            <Text
              className={`text-xs font-poppins-bold ml-1.5 ${
                activeTab === "ALL_BOXES" ? "text-[#0f172a]" : "text-[#64748b]"
              }`}
            >
              All Boxes ({allBoxes.length})
            </Text>
            {networkIssuesTotal > 0 && (
              <View className="ml-1.5 bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded-full">
                <Text className="text-[9px] font-poppins-bold text-rose-700">
                  {networkIssuesTotal}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* Search Bar */}
        <View className="bg-white rounded-xl px-3.5 py-2.5 flex-row items-center border border-slate-200 shadow-sm mb-3">
          <Ionicons name="search-outline" size={18} color="#94a3b8" />
          <TextInput
            placeholder={
              activeTab === "MY_SCANS"
                ? "Search your scanned boxes (e.g. DB-MN-01)..."
                : "Search all boxes by code, site, or street..."
            }
            placeholderTextColor="#94a3b8"
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
            autoCorrect={false}
            className="flex-1 ml-2.5 text-xs font-poppins-medium text-[#0f172a] p-0"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchQuery("")}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={16} color="#94a3b8" />
            </TouchableOpacity>
          )}
        </View>

        {/* Filter Pills */}
        <View className="flex-row mb-3.5">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingRight: 12 }}
          >
            {/* Filter: All */}
            <TouchableOpacity
              onPress={() => setActiveFilter("ALL")}
              className={`px-3 py-1.5 rounded-full mr-2 border ${
                activeFilter === "ALL"
                  ? "bg-[#4d6029] border-[#4d6029]"
                  : "bg-white border-slate-200"
              }`}
            >
              <Text
                className={`text-[11px] font-poppins-semibold ${
                  activeFilter === "ALL" ? "text-white" : "text-[#64748b]"
                }`}
              >
                All ({activeSourceCount})
              </Text>
            </TouchableOpacity>

            {/* Filter: Active Tagged (All Boxes tab) */}
            {activeTab === "ALL_BOXES" && (
              <TouchableOpacity
                onPress={() => setActiveFilter("ACTIVE")}
                className={`px-3 py-1.5 rounded-full mr-2 border flex-row items-center ${
                  activeFilter === "ACTIVE"
                    ? "bg-[#4d6029] border-[#4d6029]"
                    : "bg-white border-slate-200"
                }`}
              >
                <Ionicons
                  name="checkmark-circle-outline"
                  size={12}
                  color={activeFilter === "ACTIVE" ? "#ffffff" : "#4d6029"}
                  style={{ marginRight: 4 }}
                />
                <Text
                  className={`text-[11px] font-poppins-semibold ${
                    activeFilter === "ACTIVE" ? "text-white" : "text-[#64748b]"
                  }`}
                >
                  Tagged ({activeBoxesCount})
                </Text>
              </TouchableOpacity>
            )}

            {/* Filter: Reported Issues */}
            <TouchableOpacity
              onPress={() => setActiveFilter("ISSUE")}
              className={`px-3 py-1.5 rounded-full mr-2 border flex-row items-center ${
                activeFilter === "ISSUE"
                  ? "bg-rose-600 border-rose-600"
                  : issuesCount > 0
                  ? "bg-rose-50 border-rose-300"
                  : "bg-white border-slate-200"
              }`}
            >
              <Ionicons
                name="alert-circle"
                size={12}
                color={
                  activeFilter === "ISSUE"
                    ? "#ffffff"
                    : issuesCount > 0
                    ? "#e11d48"
                    : "#64748b"
                }
                style={{ marginRight: 4 }}
              />
              <Text
                className={`text-[11px] font-poppins-semibold ${
                  activeFilter === "ISSUE"
                    ? "text-white"
                    : issuesCount > 0
                    ? "text-rose-700"
                    : "text-[#64748b]"
                }`}
              >
                Issues ({issuesCount})
              </Text>
            </TouchableOpacity>

            {/* Filter: Needs Tag (All Boxes tab only) */}
            {activeTab === "ALL_BOXES" && (
              <TouchableOpacity
                onPress={() => setActiveFilter("NEEDS_TAG")}
                className={`px-3 py-1.5 rounded-full mr-2 border flex-row items-center ${
                  activeFilter === "NEEDS_TAG"
                    ? "bg-amber-600 border-amber-600"
                    : needsTagCount > 0
                    ? "bg-amber-50 border-amber-300"
                    : "bg-white border-slate-200"
                }`}
              >
                <Ionicons
                  name="pricetag-outline"
                  size={12}
                  color={
                    activeFilter === "NEEDS_TAG"
                      ? "#ffffff"
                      : needsTagCount > 0
                      ? "#d97706"
                      : "#64748b"
                  }
                  style={{ marginRight: 4 }}
                />
                <Text
                  className={`text-[11px] font-poppins-semibold ${
                    activeFilter === "NEEDS_TAG"
                      ? "text-white"
                      : needsTagCount > 0
                      ? "text-amber-800"
                      : "text-[#64748b]"
                  }`}
                >
                  Needs Tag ({needsTagCount})
                </Text>
              </TouchableOpacity>
            )}

            {/* Category: Main Boxes */}
            <TouchableOpacity
              onPress={() => setActiveFilter("MAIN_BOX")}
              className={`px-3 py-1.5 rounded-full mr-2 border flex-row items-center ${
                activeFilter === "MAIN_BOX"
                  ? "bg-[#4d6029] border-[#4d6029]"
                  : "bg-white border-slate-200"
              }`}
            >
              <MaterialCommunityIcons
                name="server-network"
                size={12}
                color={activeFilter === "MAIN_BOX" ? "#ffffff" : "#4d6029"}
                style={{ marginRight: 4 }}
              />
              <Text
                className={`text-[11px] font-poppins-semibold ${
                  activeFilter === "MAIN_BOX" ? "text-white" : "text-[#64748b]"
                }`}
              >
                Main Boxes ({mainBoxesCount})
              </Text>
            </TouchableOpacity>

            {/* Category: Sub-Boxes */}
            <TouchableOpacity
              onPress={() => setActiveFilter("SUB_BOX")}
              className={`px-3 py-1.5 rounded-full border flex-row items-center ${
                activeFilter === "SUB_BOX"
                  ? "bg-[#4d6029] border-[#4d6029]"
                  : "bg-white border-slate-200"
              }`}
            >
              <MaterialCommunityIcons
                name="lan"
                size={12}
                color={activeFilter === "SUB_BOX" ? "#ffffff" : "#b45309"}
                style={{ marginRight: 4 }}
              />
              <Text
                className={`text-[11px] font-poppins-semibold ${
                  activeFilter === "SUB_BOX" ? "text-white" : "text-[#64748b]"
                }`}
              >
                Sub-Boxes ({subBoxesCount})
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* Virtualized List Content */}
        {loading && uniqueScans.length === 0 && allBoxes.length === 0 ? (
          <View className="bg-white rounded-2xl p-8 items-center justify-center border border-slate-200/80 my-4">
            <ActivityIndicator size="small" color="#4d6029" />
            <Text className="text-xs font-poppins-medium text-[#64748b] mt-3">
              Loading distribution boxes...
            </Text>
          </View>
        ) : activeTab === "MY_SCANS" ? (
          <SectionList
            className="flex-1"
            sections={scanSections}
            keyExtractor={(item) => item.id}
            stickySectionHeadersEnabled={false}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={5}
            removeClippedSubviews={Platform.OS === "android"}
            contentContainerStyle={{ paddingBottom: 32 }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => loadData(true)}
                colors={["#4d6029"]}
                tintColor="#4d6029"
              />
            }
            renderSectionHeader={({ section }) => (
              <Text
                className={`text-[11px] font-poppins-bold text-[#64748b] tracking-wider uppercase mb-2 ml-1 ${
                  section.isToday ? "" : "mt-2"
                }`}
              >
                {section.title}
              </Text>
            )}
            renderItem={({ item, section }) =>
              renderScanCard(item, section.isToday)
            }
            ListEmptyComponent={
              <View className="bg-white rounded-2xl p-8 items-center justify-center border border-slate-200/80 my-4">
                <Ionicons name="file-tray-outline" size={38} color="#94a3b8" />
                <Text className="text-sm font-poppins-bold text-[#0f172a] mt-3">
                  No Personal Scans Found
                </Text>
                <Text className="text-xs font-poppins-medium text-[#64748b] text-center mt-1">
                  {activeFilter === "ISSUE"
                    ? "You haven't scanned any boxes with active hardware issues."
                    : searchQuery || activeFilter !== "ALL"
                    ? "Try adjusting your search query or filter pills."
                    : "Boxes you scan with the QR scanner will appear here. Switch to All Boxes to browse the full network."}
                </Text>
                {(searchQuery.trim() !== "" || activeFilter !== "ALL") && (
                  <TouchableOpacity
                    onPress={() => {
                      setSearchQuery("");
                      setActiveFilter("ALL");
                    }}
                    className="mt-3 bg-slate-100 border border-slate-200 px-4 py-2 rounded-xl"
                    activeOpacity={0.85}
                  >
                    <Text className="text-xs font-poppins-bold text-[#334155]">
                      Reset Filters
                    </Text>
                  </TouchableOpacity>
                )}
                {uniqueScans.length === 0 && allBoxes.length > 0 && (
                  <TouchableOpacity
                    onPress={() => handleSwitchTab("ALL_BOXES")}
                    className="mt-3 bg-[#4d6029] px-4 py-2 rounded-xl"
                    activeOpacity={0.85}
                  >
                    <Text className="text-xs font-poppins-bold text-white">
                      Browse All Boxes ({allBoxes.length})
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            }
          />
        ) : (
          <FlatList
            className="flex-1"
            data={filteredAllBoxes}
            keyExtractor={(box) => box.id}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={5}
            removeClippedSubviews={Platform.OS === "android"}
            contentContainerStyle={{ paddingBottom: 32 }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => loadData(true)}
                colors={["#4d6029"]}
                tintColor="#4d6029"
              />
            }
            ListEmptyComponent={
              <View className="bg-white rounded-2xl p-8 items-center justify-center border border-slate-200/80 my-4">
                <Ionicons name="cube-outline" size={38} color="#94a3b8" />
                <Text className="text-sm font-poppins-bold text-[#0f172a] mt-3">
                  No Boxes Found
                </Text>
                <Text className="text-xs font-poppins-medium text-[#64748b] text-center mt-1">
                  {activeFilter === "ISSUE"
                    ? "All distribution boxes are currently nominal."
                    : searchQuery || activeFilter !== "ALL"
                    ? "Try adjusting your search query or filter pills."
                    : "No distribution boxes are available yet."}
                </Text>
                {(searchQuery.trim() !== "" || activeFilter !== "ALL") && (
                  <TouchableOpacity
                    onPress={() => {
                      setSearchQuery("");
                      setActiveFilter("ALL");
                    }}
                    className="mt-3 bg-slate-100 border border-slate-200 px-4 py-2 rounded-xl"
                    activeOpacity={0.85}
                  >
                    <Text className="text-xs font-poppins-bold text-[#334155]">
                      Reset Filters
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            }
            renderItem={({ item: box }) => {
              const isNeedsTag = box.status === "NEEDS_TAG";
              const usedPorts = box.portsUsed ?? box.activePorts ?? 0;
              const totalPorts = box.totalPorts ?? 24;

              return (
                <TouchableOpacity
                  onPress={() => handleNetworkBoxPress(box)}
                  className={`bg-white rounded-2xl p-4 mb-3 border ${
                    isNeedsTag
                      ? "border-amber-200/90 shadow-sm"
                      : box.status === "ISSUE"
                      ? "border-rose-200/90 shadow-sm shadow-rose-100/40"
                      : "border-slate-200/80 shadow-sm shadow-slate-200/40"
                  } active:bg-slate-50`}
                  activeOpacity={0.78}
                >
                  <View className="flex-row items-center justify-between mb-2">
                    <View className="flex-row items-center flex-1 pr-2">
                      <View
                        className={`w-8 h-8 rounded-xl items-center justify-center mr-2.5 ${
                          box.status === "ISSUE"
                            ? "bg-rose-50"
                            : isNeedsTag
                            ? "bg-amber-50"
                            : "bg-[#4d6029]/10"
                        }`}
                      >
                        <MaterialCommunityIcons
                          name={
                            box.category === "MAIN_BOX"
                              ? "server-network"
                              : "cube-outline"
                          }
                          size={18}
                          color={
                            box.status === "ISSUE"
                              ? "#e11d48"
                              : isNeedsTag
                              ? "#d97706"
                              : "#4d6029"
                          }
                        />
                      </View>
                      <View className="flex-1">
                        <View className="flex-row items-center">
                          <Text className="text-sm font-poppins-bold text-[#0f172a] mr-2">
                            {box.code}
                          </Text>
                          {getCategoryBadge(box.category)}
                        </View>
                        <Text
                          numberOfLines={1}
                          className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5"
                        >
                          {box.siteName || box.address || "Distribution Node"}
                        </Text>
                      </View>
                    </View>
                    {getStatusPill(box.status, box.latestIssue?.notes)}
                  </View>

                  {isNeedsTag ? (
                    <View className="flex-row items-center justify-between bg-amber-50/70 rounded-xl p-2.5 my-1 border border-amber-200/60">
                      <View className="flex-row items-center">
                        <Ionicons name="lock-closed" size={12} color="#d97706" />
                        <Text className="text-[11px] font-poppins-medium text-amber-800 ml-1.5">
                          Scan physical placard on-site to activate
                        </Text>
                      </View>
                      <Ionicons name="qr-code-outline" size={13} color="#b45309" />
                    </View>
                  ) : (
                    <View className="flex-row items-center justify-between bg-[#f8fafc] rounded-xl p-2.5 my-1 border border-slate-100">
                      <View className="flex-row items-center">
                        <MaterialCommunityIcons name="lan" size={13} color="#64748b" />
                        <Text className="text-[11px] font-poppins-medium text-[#475569] ml-1">
                          {usedPorts}/{totalPorts} Ports
                        </Text>
                      </View>
                      <View className="flex-row items-center flex-1 justify-end ml-3">
                        <Ionicons name="location-outline" size={12} color="#64748b" />
                        <Text
                          numberOfLines={1}
                          className="text-[10px] font-poppins-medium text-[#64748b] ml-1"
                        >
                          {box.zone || box.address || "Iligan City"}
                        </Text>
                      </View>
                    </View>
                  )}
                </TouchableOpacity>
              );
            }}
          />
        )}
      </View>
    </SafeAreaView>
  );
}
