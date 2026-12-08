import { LocalQrCode } from "@/components/local-qr-code";
import { SidebarNavigation, useSidebarCollapse } from "@/components/sidebar-navigation";
import { useAdminToast } from "@/context/admin-toast-context";
import { boxService } from "@/services/boxes";
import { settingsService } from "@/services/settings";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export interface PrintableBox {
  id: string;
  code: string;
  category: "MAIN_BOX" | "SUB_BOX";
  parentCode?: string;
  siteName: string;
  address: string;
  zone: string;
  latitude: number;
  longitude: number;
  status: "ACTIVE" | "NEEDS_TAG" | "ISSUE";
  totalPorts: number;
  activePorts: number;
  qrToken: string;
}

type FilterType = "ALL" | "NEEDS_TAG" | "MAIN_BOX" | "SUB_BOX";
type SheetLayoutMode = 4 | 2;

function mapPrintableBox(b: any, prefix = "ScanOps-Box-"): PrintableBox {
  return {
    id: b.id,
    code: b.code,
    category: b.category,
    parentCode: b.parentCode || b.parentBoxId,
    siteName: b.siteName || b.site_name,
    address: b.address,
    zone: b.zone || (b.poleNumber ? `Pole ${b.poleNumber}` : "Iligan City"),
    latitude: Number(b.latitude) || 0,
    longitude: Number(b.longitude) || 0,
    status: b.status || "NEEDS_TAG",
    totalPorts: Number(b.totalPorts || b.total_ports) || 24,
    activePorts: Number(b.activePorts) || 0,
    qrToken: b.qrToken || b.qr_token || `${prefix}${b.code}`,
  };
}

/**
 * Standard Placard Component (Reference Design)
 * 1. Dashed rounded outer border
 * 2. Header with green QR badge + Company/Placard Header
 * 3. Soft white rounded container with centered crisp QR code
 * 4. Box Code (e.g. DB-MN-01)
 * 5. Classification (e.g. MAIN DISTRIBUTION BOX)
 * 6. Site Name / Location
 */
function PlacardCard({
  box,
  placardHeader = "MULTIFACTORS · ILIGAN",
  compact = false,
}: {
  box: PrintableBox;
  placardHeader?: string;
  compact?: boolean;
}) {
  return (
    <View
      className={
        compact
          ? "flex-1 border-2 border-dashed border-slate-300 rounded-[24px] px-4 py-6 bg-white flex-col items-center justify-center gap-4 shadow-xs min-h-[340px] print-placard-card"
          : "w-full max-w-[380px] self-center border-2 border-dashed border-slate-300 rounded-[32px] px-6 py-7 bg-white flex-col items-center justify-center gap-5 shadow-xs my-2 print-placard-card-large"
      }
    >
      {/* 1. Header: Brand Logo & City Name */}
      <View className="flex-row items-center justify-center">
        <View
          className={`${
            compact ? "w-5 h-5 rounded-md mr-1.5" : "w-6 h-6 rounded-lg mr-2"
          } bg-[#4d6029] items-center justify-center shadow-xs`}
        >
          <MaterialCommunityIcons
            name="qrcode-scan"
            size={compact ? 11 : 13}
            color="#ffffff"
          />
        </View>
        <Text
          className={`${
            compact ? "text-[10px]" : "text-xs"
          } font-poppins-bold text-[#0f172a] uppercase tracking-wider`}
          numberOfLines={1}
        >
          {placardHeader}
        </Text>
      </View>

      {/* 2. QR Code Frame Container */}
      <View
        className={`${
          compact
            ? "w-44 h-44 rounded-2xl p-2"
            : "w-52 h-52 rounded-3xl p-2.5"
        } bg-[#f8fafc] border border-slate-200/80 items-center justify-center`}
      >
        <LocalQrCode
          value={box.qrToken || box.code}
          size={compact ? 160 : 176}
          className={compact ? "w-40 h-40" : "w-44 h-44"}
        />
      </View>

      {/* 3. Centered Identification Block */}
      <View className="items-center text-center w-full px-1">
        {/* Box Code */}
        <Text
          className={`${
            compact ? "text-xl" : "text-2xl"
          } font-poppins-bold text-[#0f172a] tracking-wide`}
          numberOfLines={1}
        >
          {box.code}
        </Text>

        {/* Classification Tier */}
        <Text
          className={`${
            compact ? "text-[10px]" : "text-xs"
          } font-poppins-bold text-[#4d6029] uppercase tracking-wider mt-0.5`}
          numberOfLines={1}
        >
          {box.category === "MAIN_BOX"
            ? "MAIN DISTRIBUTION BOX"
            : "SUB-DISTRIBUTION BOX"}
        </Text>

        {/* Site Location Name */}
        <Text
          className={`${
            compact ? "text-[11px]" : "text-xs"
          } font-poppins-medium text-[#475569] text-center mt-1 max-w-[95%]`}
          numberOfLines={2}
        >
          {box.siteName}
        </Text>
      </View>
    </View>
  );
}

function BlankPlacardSlot({ compact = false }: { compact?: boolean }) {
  return (
    <View
      className={
        compact
          ? "flex-1 border-2 border-dashed border-slate-300 rounded-[24px] p-4 bg-slate-50/50 items-center justify-center min-h-[340px] print-placard-card"
          : "w-full max-w-[380px] self-center border-2 border-dashed border-slate-300 rounded-[32px] p-8 bg-slate-50/50 items-center justify-center my-2 min-h-[260px] print-placard-card-large"
      }
    >
      <Ionicons
        name="document-outline"
        size={compact ? 24 : 32}
        color="#94a3b8"
      />
      <Text
        className={`${
          compact ? "text-[11px]" : "text-xs"
        } font-poppins-bold text-[#64748b] mt-2 text-center`}
      >
        {compact ? "Blank Slot" : "Blank Bottom Half (Reserved for 2nd Box)"}
      </Text>
      <Text
        className={`${
          compact ? "text-[10px]" : "text-[11px]"
        } font-poppins text-[#94a3b8] mt-1 text-center`}
      >
        {compact
          ? "Select more boxes or enable duplicate auto-fill."
          : 'Select an even number of boxes or check "Auto-fill blank slots with duplicate backups" above.'}
      </Text>
    </View>
  );
}

export default function QRPrintScreen() {
  const { codes: initialCodesParam } = useLocalSearchParams<{
    codes?: string;
  }>();
  const { showToast } = useAdminToast();
  const [boxes, setBoxes] = useState<PrintableBox[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [selectedBoxIds, setSelectedBoxIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<FilterType>("NEEDS_TAG");
  const { isCollapsed: isSidebarCollapsed, toggleSidebar: toggleSidebarCollapse } = useSidebarCollapse();
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [placardsPerSheet, setPlacardsPerSheet] = useState<SheetLayoutMode>(4);
  const [showDuplicateIfSingle, setShowDuplicateIfSingle] = useState(true);
  const [placardHeader, setPlacardHeader] = useState("MULTIFACTORS · ILIGAN");
  const [tokenPrefix, setTokenPrefix] = useState("ScanOps-Box-");

  const handleRefreshBoxes = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await boxService.getAll();
      if (res.success && Array.isArray(res.boxes)) {
        setBoxes(res.boxes.map((b: any) => mapPrintableBox(b, tokenPrefix)));
      } else {
        setLoadError(res.message || "Failed to load distribution boxes.");
      }
    } catch (err: any) {
      setLoadError(err?.message || "Network error loading distribution boxes.");
    } finally {
      setLoading(false);
    }
  }, [tokenPrefix]);

  // Load real boxes & system settings from API
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      let resolvedPrefix = "ScanOps-Box-";
      try {
        // Fetch system settings
        try {
          const sys = await settingsService.getSystemSettings();
          if (isMounted && sys) {
            if (sys.placardHeader) {
              setPlacardHeader(sys.placardHeader);
            }
            if (sys.autoFillDuplicate !== undefined) {
              setShowDuplicateIfSingle(sys.autoFillDuplicate);
            }
            if (sys.tokenPrefix) {
              resolvedPrefix = sys.tokenPrefix;
              setTokenPrefix(sys.tokenPrefix);
            }
            if (sys.paperFormat) {
              if (sys.paperFormat.includes("2 Placards")) {
                setPlacardsPerSheet(2);
              } else if (sys.paperFormat.includes("4 Placards")) {
                setPlacardsPerSheet(4);
              }
            }
          }
        } catch (settingsErr) {
          console.warn("Failed to load settings in QR Print:", settingsErr);
        }

        const res = await boxService.getAll();
        if (!isMounted) return;
        if (res.success && Array.isArray(res.boxes)) {
          const mapped = res.boxes.map((b: any) =>
            mapPrintableBox(b, resolvedPrefix),
          );
          setBoxes(mapped);
          setLoadError(null);

          // Pre-select boxes when deep-linked from Box Management bulk selection (?codes=DB-SB-01,DB-SB-02)
          if (initialCodesParam) {
            const targetCodes = new Set(
              String(initialCodesParam)
                .split(",")
                .map((c) => c.trim().toUpperCase())
                .filter(Boolean),
            );
            const matchedIds = mapped
              .filter((b) => targetCodes.has(b.code.trim().toUpperCase()))
              .map((b) => b.id);
            setSelectedBoxIds(matchedIds);
            if (matchedIds.length > 0) {
              setActiveFilter("ALL");
              setActiveSheetIndex(0);
            }
          } else {
            setSelectedBoxIds([]);
          }
        } else {
          setBoxes([]);
          setLoadError(res.message || "Failed to load distribution boxes.");
        }
      } catch (err: any) {
        if (!isMounted) return;
        console.error("Failed to load boxes for QR print:", err);
        setBoxes([]);
        setLoadError(err?.message || "Network error loading distribution boxes.");
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, [initialCodesParam]);


  const isWeb = Platform.OS === "web";

  // Filter boxes based on filter and search
  const filteredBoxes = boxes.filter((box) => {
    const query = searchQuery.toLowerCase().trim();
    const matchesQuery =
      query === "" ||
      box.code.toLowerCase().includes(query) ||
      box.siteName.toLowerCase().includes(query) ||
      box.address.toLowerCase().includes(query) ||
      box.zone.toLowerCase().includes(query);

    if (!matchesQuery) return false;

    if (activeFilter === "NEEDS_TAG") return box.status === "NEEDS_TAG";
    if (activeFilter === "MAIN_BOX") return box.category === "MAIN_BOX";
    if (activeFilter === "SUB_BOX") return box.category === "SUB_BOX";
    return true;
  });

  // Selected boxes in order
  const selectedBoxes = boxes.filter((box) => selectedBoxIds.includes(box.id));

  // Partition selected boxes into A4 Sheets (4 per sheet 2x2 grid, or 2 per sheet 1x2)
  const a4Sheets: (PrintableBox | null)[][] = [];
  for (let i = 0; i < selectedBoxes.length; i += placardsPerSheet) {
    const chunk = selectedBoxes.slice(i, i + placardsPerSheet);
    const slots: (PrintableBox | null)[] = Array.from(
      { length: placardsPerSheet },
      (_, slotIdx) => {
        if (slotIdx < chunk.length) return chunk[slotIdx];
        if (showDuplicateIfSingle && chunk.length > 0) {
          return chunk[slotIdx % chunk.length];
        }
        return null;
      },
    );
    a4Sheets.push(slots);
  }

  const safeActiveSheetIndex =
    a4Sheets.length > 0 ? Math.min(activeSheetIndex, a4Sheets.length - 1) : 0;
  const currentSheet =
    a4Sheets.length > 0 ? a4Sheets[safeActiveSheetIndex] : null;

  const handleToggleSelectBox = (id: string) => {
    if (selectedBoxIds.includes(id)) {
      setSelectedBoxIds(selectedBoxIds.filter((item) => item !== id));
    } else {
      setSelectedBoxIds([...selectedBoxIds, id]);
    }
  };

  const handleSelectAllFiltered = () => {
    const allFilteredIds = filteredBoxes.map((b) => b.id);
    const newSelected = Array.from(
      new Set([...selectedBoxIds, ...allFilteredIds]),
    );
    setSelectedBoxIds(newSelected);
  };

  const handleSelectAllPendingTags = () => {
    const pendingIds = boxes
      .filter((b) => b.status === "NEEDS_TAG")
      .map((b) => b.id);
    if (pendingIds.length === 0) return;
    setSelectedBoxIds((prev) => Array.from(new Set([...prev, ...pendingIds])));
    setActiveSheetIndex(0);
  };

  const handleClearSelection = () => {
    setSelectedBoxIds([]);
    setActiveSheetIndex(0);
  };

  const handlePrint = async () => {
    if (selectedBoxIds.length === 0 || isPrinting) return;

    const boxIdsSnapshot = [...selectedBoxIds];
    const sheetCountSnapshot = a4Sheets.length;

    const recordDispatchBatch = async () => {
      setIsPrinting(true);
      try {
        const res = await boxService.recordBatchDispatch(boxIdsSnapshot);
        if (res.success) {
          showToast({
            title: "Batch QR Dispatch Logged",
            description: `Recorded ${boxIdsSnapshot.length} QR placard${boxIdsSnapshot.length === 1 ? "" : "s"} across ${sheetCountSnapshot} A4 sheet${sheetCountSnapshot === 1 ? "" : "s"}.`,
            category: "INFO",
          });
        } else {
          showToast({
            title: "Dispatch Log Warning",
            description:
              res.message ||
              "Could not log dispatch record. Please retry from Print Studio.",
            category: "ALARM",
          });
        }
      } catch (err) {
        console.warn("Failed to log batch qr_dispatch:", err);
      } finally {
        setIsPrinting(false);
      }
    };

    if (isWeb && typeof window !== "undefined") {
      let handled = false;
      const onAfterPrint = () => {
        if (handled) return;
        handled = true;
        window.removeEventListener("afterprint", onAfterPrint);
        const confirmed = window.confirm(
          `Did you complete printing ${boxIdsSnapshot.length} QR placard${boxIdsSnapshot.length === 1 ? "" : "s"}?\n\nClick OK to log this batch dispatch to Activity Logs, or Cancel if you cancelled printing.`,
        );
        if (confirmed) {
          void recordDispatchBatch();
        }
      };

      window.addEventListener("afterprint", onAfterPrint);
      window.print();
      return;
    }

    await recordDispatchBatch();
  };

  const pendingTagCount = boxes.filter((b) => b.status === "NEEDS_TAG").length;
  const issueCount = boxes.filter((b) => b.status === "ISSUE").length;

  return (
    <SafeAreaView className="flex-1 bg-[#f0f3f6] print-safe-area">
      <StatusBar style="dark" />

      {/* Web Print Media Styles for Native A4 Output */}
      {isWeb && (
        <style
          dangerouslySetInnerHTML={{
            __html: `
              .print-hidden-sheet {
                display: none !important;
              }
              @media print {
                @page {
                  size: A4 portrait;
                  margin: 0;
                }
                html, body {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                html, body, #root, #root > div,
                .print-safe-area, .print-shell, .print-main,
                .print-scroll, .print-scroll > div,
                .print-workspace, .print-canvas-wrapper, .print-sheet-list {
                  background: #ffffff !important;
                  background-color: #ffffff !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  width: 100% !important;
                  max-width: none !important;
                  height: auto !important;
                  min-height: 0 !important;
                  max-height: none !important;
                  overflow: visible !important;
                  border: none !important;
                  box-shadow: none !important;
                }
                #root div:has(.print-canvas-wrapper) {
                  background: #ffffff !important;
                  background-color: #ffffff !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  height: auto !important;
                  min-height: 0 !important;
                  max-height: none !important;
                  overflow: visible !important;
                  position: static !important;
                }
                body * {
                  scrollbar-width: none !important;
                }
                body *::-webkit-scrollbar {
                  display: none !important;
                  width: 0 !important;
                  height: 0 !important;
                }
                .no-print, nav, aside, header {
                  display: none !important;
                }
                .print-canvas-wrapper {
                  display: block !important;
                }
                .print-hidden-sheet {
                  display: flex !important;
                }
                .a4-print-page {
                  display: flex !important;
                  flex-direction: column !important;
                  justify-content: space-between !important;
                  gap: 10mm !important;
                  page-break-after: always !important;
                  break-after: page !important;
                  page-break-inside: avoid !important;
                  break-inside: avoid !important;
                  box-shadow: none !important;
                  border: none !important;
                  border-radius: 0 !important;
                  margin: 0 auto !important;
                  width: 210mm !important;
                  max-width: 210mm !important;
                  height: 296mm !important;
                  min-height: 296mm !important;
                  max-height: 296mm !important;
                  padding: 12mm !important;
                  background: #ffffff !important;
                  box-sizing: border-box !important;
                  overflow: hidden !important;
                }
                .a4-print-page:last-child {
                  page-break-after: auto !important;
                  break-after: auto !important;
                }
                .print-placard-row {
                  display: flex !important;
                  flex-direction: row !important;
                  flex: 1 1 0% !important;
                  gap: 10mm !important;
                  width: 100% !important;
                }
                .print-placard-card {
                  flex: 1 1 0% !important;
                  height: 100% !important;
                  min-height: 0 !important;
                  margin: 0 !important;
                  box-shadow: none !important;
                }
                .print-placard-card-large {
                  width: 100% !important;
                  max-width: 155mm !important;
                  flex: 1 1 0% !important;
                  min-height: 0 !important;
                  margin: 0 auto !important;
                  box-shadow: none !important;
                }
              }
            `,
          }}
        />
      )}

      <View className="flex-1 flex-row h-full print-shell">
        {/* Collapsible Sidebar Navigation */}
        {isWeb && (
          <SidebarNavigation
            activeRoute="/admin/qr-print"
            collapsed={isSidebarCollapsed}
            onToggleCollapse={toggleSidebarCollapse}
            className="hidden md:flex no-print"
            badgeCounts={{
              boxes: boxes.length > 0 ? boxes.length : undefined,
              newQr: pendingTagCount > 0 ? `${pendingTagCount} New` : undefined,
              logs: issueCount > 0 ? String(issueCount) : undefined,
            }}
          />
        )}

        {/* Main Content Area */}
        <View className="flex-1 flex-col h-full overflow-hidden print-main">
          <ScrollView
            showsVerticalScrollIndicator={true}
            className="flex-1 p-4 md:p-6 print-scroll"
            contentContainerStyle={{ paddingBottom: 40 }}
          >
            {/* Top Page Header */}
            <View className="flex-col md:flex-row md:items-center justify-between pb-5 border-b border-slate-200/80 gap-4 mb-5 no-print">
              <View>
                <View className="flex-row items-center">
                  <View className="w-9 h-9 rounded-2xl bg-[#4d6029]/10 items-center justify-center mr-3">
                    <MaterialCommunityIcons
                      name="printer"
                      size={20}
                      color="#4d6029"
                    />
                  </View>
                  <Text className="text-2xl font-poppins-bold text-[#0f172a]">
                    Print QR Labels (A4 Bondpaper)
                  </Text>
                </View>
                <Text className="text-xs font-poppins text-[#64748b] mt-1 ml-12">
                  Batch format standard A4 bondpaper sheets with{" "}
                  {placardsPerSheet} high-resolution QR placards per page.
                </Text>
              </View>

              {/* Action Buttons */}
              <View className="flex-row items-center flex-wrap gap-2">
                <TouchableOpacity
                  onPress={handleRefreshBoxes}
                  disabled={loading}
                  className="bg-white border border-slate-200/80 px-3.5 py-2.5 rounded-2xl flex-row items-center shadow-sm"
                  activeOpacity={0.8}
                  accessibilityLabel="Refresh boxes"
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
                  onPress={() => router.push("/admin/box-management")}
                  className="bg-white border border-slate-200/80 px-4 py-2.5 rounded-2xl flex-row items-center shadow-sm"
                  activeOpacity={0.8}
                >
                  <MaterialCommunityIcons
                    name="server-network"
                    size={16}
                    color="#475569"
                  />
                  <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                    Box Inventory
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handlePrint}
                  disabled={selectedBoxIds.length === 0 || isPrinting}
                  className={`px-5 py-2.5 rounded-2xl flex-row items-center shadow-md ${
                    selectedBoxIds.length === 0 || isPrinting
                      ? "bg-slate-300 shadow-none"
                      : "bg-[#4d6029] shadow-[#4d6029]/25"
                  }`}
                  activeOpacity={0.85}
                >
                  {isPrinting ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <MaterialCommunityIcons
                      name="printer"
                      size={18}
                      color="#ffffff"
                    />
                  )}
                  <Text className="text-xs font-poppins-bold text-white ml-1.5">
                    {isPrinting
                      ? "Preparing Print..."
                      : `Print ${a4Sheets.length} A4 ${a4Sheets.length === 1 ? "Sheet" : "Sheets"} (${selectedBoxIds.length} QR)`}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* API Load Error Banner */}
            {loadError && (
              <View className="mb-5 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 flex-row items-center justify-between gap-3 no-print">
                <View className="flex-row items-center flex-1">
                  <Ionicons name="alert-circle" size={18} color="#dc2626" />
                  <View className="ml-2.5 flex-1">
                    <Text className="text-xs font-poppins-bold text-rose-800">
                      Failed to load distribution boxes for printing
                    </Text>
                    <Text className="text-[11px] font-poppins text-rose-700">
                      {loadError}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={handleRefreshBoxes}
                  disabled={loading}
                  className="bg-rose-600 px-3.5 py-1.5 rounded-xl"
                  activeOpacity={0.85}
                >
                  <Text className="text-[11px] font-poppins-bold text-white">
                    Retry
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Quick Status Bar */}
            <View className="flex-row flex-wrap items-center justify-between bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm mb-5 gap-3 no-print">
              <View className="flex-row items-center flex-wrap gap-4">
                <View className="flex-row items-center">
                  <View className="w-7 h-7 rounded-xl bg-amber-50 items-center justify-center mr-2 border border-amber-200">
                    <MaterialCommunityIcons
                      name="qrcode-scan"
                      size={15}
                      color="#d97706"
                    />
                  </View>
                  <View>
                    <Text className="text-[10px] font-poppins text-[#64748b]">
                      Awaiting Physical Tag
                    </Text>
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      {boxes.filter((b) => b.status === "NEEDS_TAG").length}{" "}
                      Distribution Boxes
                    </Text>
                  </View>
                </View>

                <View className="h-7 w-[1px] bg-slate-200" />

                <View className="flex-row items-center">
                  <View className="w-7 h-7 rounded-xl bg-emerald-50 items-center justify-center mr-2 border border-emerald-200">
                    <Ionicons
                      name="document-text-outline"
                      size={15}
                      color="#059669"
                    />
                  </View>
                  <View>
                    <Text className="text-[10px] font-poppins text-[#64748b]">
                      Paper Layout Specification
                    </Text>
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      A4 (210 × 297mm) · {placardsPerSheet} Placards / Sheet
                    </Text>
                  </View>
                </View>

                <View className="h-7 w-[1px] bg-slate-200" />

                <View className="flex-row items-center">
                  <View className="w-7 h-7 rounded-xl bg-slate-100 items-center justify-center mr-2 border border-slate-200">
                    <Ionicons
                      name="checkbox-outline"
                      size={15}
                      color="#475569"
                    />
                  </View>
                  <View>
                    <Text className="text-[10px] font-poppins text-[#64748b]">
                      Selected for Printing
                    </Text>
                    <Text className="text-xs font-poppins-bold text-[#4d6029]">
                      {selectedBoxIds.length} Boxes ({a4Sheets.length}{" "}
                      {a4Sheets.length === 1 ? "Sheet" : "Sheets"})
                    </Text>
                  </View>
                </View>
              </View>

              {/* Sheet Density Toggle (4 per A4 vs 2 per A4) + Auto-fill Toggle */}
              <View className="flex-row items-center flex-wrap gap-2">
                <View className="flex-row items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
                  {([4, 2] as const).map((mode) => {
                    const isSelected = placardsPerSheet === mode;
                    return (
                      <TouchableOpacity
                        key={mode}
                        onPress={() => {
                          setPlacardsPerSheet(mode);
                          setActiveSheetIndex(0);
                        }}
                        className={`px-2.5 py-1 rounded-lg ${
                          isSelected ? "bg-[#4d6029] shadow-xs" : ""
                        }`}
                      >
                        <Text
                          className={`text-[11px] font-poppins-bold ${
                            isSelected ? "text-white" : "text-[#475569]"
                          }`}
                        >
                          {mode} / Sheet ({mode === 4 ? "2×2" : "1×2"})
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TouchableOpacity
                  onPress={() =>
                    setShowDuplicateIfSingle(!showDuplicateIfSingle)
                  }
                  className="flex-row items-center bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200"
                >
                  <Ionicons
                    name={showDuplicateIfSingle ? "checkbox" : "square-outline"}
                    size={16}
                    color={showDuplicateIfSingle ? "#4d6029" : "#94a3b8"}
                  />
                  <Text className="text-[11px] font-poppins-medium text-[#475569] ml-1.5">
                    Auto-fill blank slots with duplicate backups
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* 2-COLUMN WORKSPACE: LEFT SELECTOR | RIGHT LIVE A4 SHEET PREVIEW */}
            <View className="flex-col lg:flex-row gap-6 print-workspace">
              {/* LEFT COLUMN: Box Selection & Batch Queue (40% width) */}
              <View className="w-full lg:w-5/12 flex-col gap-4 no-print">
                {/* Filter & Search Box Card */}
                <View className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm">
                  {/* Search input */}
                  <View className="flex-row items-center bg-[#f8fafc] border border-slate-200/80 rounded-2xl px-3.5 py-2.5 mb-3">
                    <Ionicons name="search" size={16} color="#64748b" />
                    <TextInput
                      placeholder="Search box code, site, or zone..."
                      placeholderTextColor="#94a3b8"
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      className="flex-1 ml-2 text-xs font-poppins text-[#0f172a]"
                    />
                    {searchQuery.length > 0 && (
                      <TouchableOpacity onPress={() => setSearchQuery("")}>
                        <Ionicons
                          name="close-circle"
                          size={15}
                          color="#94a3b8"
                        />
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Filter Pills */}
                  <View className="flex-row items-center flex-wrap gap-1.5 mb-3">
                    {[
                      {
                        id: "NEEDS_TAG",
                        label: `Needs QR Tag (${boxes.filter((b) => b.status === "NEEDS_TAG").length})`,
                      },
                      { id: "ALL", label: `All Boxes (${boxes.length})` },
                      {
                        id: "MAIN_BOX",
                        label: `Main Boxes (${boxes.filter((b) => b.category === "MAIN_BOX").length})`,
                      },
                      {
                        id: "SUB_BOX",
                        label: `Sub-Boxes (${boxes.filter((b) => b.category === "SUB_BOX").length})`,
                      },
                    ].map((tab) => (
                      <TouchableOpacity
                        key={tab.id}
                        onPress={() => setActiveFilter(tab.id as FilterType)}
                        className={`px-3 py-1.5 rounded-xl border ${
                          activeFilter === tab.id
                            ? "bg-[#4d6029] border-[#4d6029]"
                            : "bg-white border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <Text
                          className={`text-[11px] font-poppins-bold ${
                            activeFilter === tab.id
                              ? "text-white"
                              : "text-[#475569]"
                          }`}
                        >
                          {tab.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Batch Select Controls */}
                  <View className="flex-row items-center justify-between flex-wrap gap-2 pt-2 border-t border-slate-100">
                    <View className="flex-row items-center flex-wrap gap-3">
                      <TouchableOpacity
                        onPress={handleSelectAllFiltered}
                        className="flex-row items-center"
                      >
                        <Ionicons
                          name="checkmark-done-outline"
                          size={14}
                          color="#4d6029"
                        />
                        <Text className="text-[11px] font-poppins-bold text-[#4d6029] ml-1">
                          Select Filtered ({filteredBoxes.length})
                        </Text>
                      </TouchableOpacity>

                      {pendingTagCount > 0 && activeFilter !== "NEEDS_TAG" && (
                        <TouchableOpacity
                          onPress={handleSelectAllPendingTags}
                          className="flex-row items-center bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg"
                        >
                          <Ionicons
                            name="pricetag-outline"
                            size={11}
                            color="#b45309"
                          />
                          <Text className="text-[10px] font-poppins-bold text-amber-800 ml-1">
                            Queue Pending ({pendingTagCount})
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    <TouchableOpacity onPress={handleClearSelection}>
                      <Text className="text-[11px] font-poppins-medium text-[#64748b] hover:text-rose-600">
                        Clear Selection
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Box Selection List */}
                <View className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
                  <View className="px-5 py-3.5 bg-slate-50 border-b border-slate-100 flex-row items-center justify-between">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Enclosure Directory ({filteredBoxes.length})
                    </Text>
                    <Text className="text-[11px] font-poppins text-[#64748b]">
                      Click checkbox to add to A4 queue
                    </Text>
                  </View>

                  <ScrollView
                    nestedScrollEnabled={true}
                    showsVerticalScrollIndicator={true}
                    className="max-h-[580px]"
                  >
                    {loading ? (
                      <View className="py-12 items-center justify-center">
                        <ActivityIndicator size="small" color="#4d6029" />
                        <Text className="text-xs font-poppins-medium text-[#64748b] mt-2">
                          Loading distribution boxes from database...
                        </Text>
                      </View>
                    ) : loadError && boxes.length === 0 ? (
                      <View className="py-12 px-4 items-center justify-center">
                        <Ionicons
                          name="cloud-offline-outline"
                          size={28}
                          color="#dc2626"
                        />
                        <Text className="text-xs font-poppins-bold text-[#0f172a] mt-2 text-center">
                          Could not load enclosures
                        </Text>
                        <Text className="text-[11px] font-poppins text-[#64748b] mt-1 text-center">
                          {loadError}
                        </Text>
                        <TouchableOpacity
                          onPress={handleRefreshBoxes}
                          className="mt-3 bg-[#4d6029] px-3.5 py-1.5 rounded-xl"
                        >
                          <Text className="text-xs font-poppins-bold text-white">
                            Retry
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : filteredBoxes.length === 0 ? (
                      <View className="py-12 px-4 items-center justify-center">
                        <Ionicons name="search-outline" size={28} color="#cbd5e1" />
                        <Text className="text-xs font-poppins-medium text-[#94a3b8] mt-2 text-center">
                          {boxes.length === 0
                            ? "No distribution boxes found in database."
                            : `No boxes match "${searchQuery || activeFilter}".`}
                        </Text>
                      </View>
                    ) : (
                      filteredBoxes.map((box) => {
                        const isSelected = selectedBoxIds.includes(box.id);
                        return (
                          <TouchableOpacity
                            key={box.id}
                            onPress={() => handleToggleSelectBox(box.id)}
                            activeOpacity={0.7}
                            className={`p-4 flex-row items-center justify-between border-b border-slate-100 last:border-b-0 transition-colors ${
                              isSelected ? "bg-[#4d6029]/5" : "hover:bg-slate-50"
                            }`}
                          >
                            <View className="flex-row items-center flex-1 mr-3">
                              <View className="mr-3">
                                <Ionicons
                                  name={
                                    isSelected ? "checkbox" : "square-outline"
                                  }
                                  size={20}
                                  color={isSelected ? "#4d6029" : "#cbd5e1"}
                                />
                              </View>

                              <View className="flex-1">
                                <View className="flex-row items-center">
                                  <Text className="text-xs font-poppins-bold text-[#0f172a]">
                                    {box.code}
                                  </Text>
                                  <View
                                    className={`ml-2 px-2 py-0.5 rounded-md ${
                                      box.category === "MAIN_BOX"
                                        ? "bg-[#4d6029]/10"
                                        : "bg-sky-100"
                                    }`}
                                  >
                                    <Text
                                      className={`text-[9px] font-poppins-bold uppercase ${
                                        box.category === "MAIN_BOX"
                                          ? "text-[#4d6029]"
                                          : "text-sky-800"
                                      }`}
                                    >
                                      {box.category === "MAIN_BOX"
                                        ? "Main Distribution Box"
                                        : "Sub-Distribution Box"}
                                    </Text>
                                  </View>

                                  {box.status === "NEEDS_TAG" && (
                                    <View className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 border border-amber-200">
                                      <Text className="text-[8px] font-poppins-bold text-amber-800">
                                        Needs Tag
                                      </Text>
                                    </View>
                                  )}
                                </View>

                                <Text
                                  className="text-xs font-poppins-medium text-[#334155] mt-0.5"
                                  numberOfLines={1}
                                >
                                  {box.siteName}
                                </Text>

                                <Text
                                  className="text-[10px] font-poppins text-[#64748b]"
                                  numberOfLines={1}
                                >
                                  {box.address} · {box.zone}
                                </Text>
                              </View>
                            </View>

                            <View className="items-end">
                              <Text className="text-[10px] font-mono text-[#64748b]">
                                {box.totalPorts} Ports
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                </View>
              </View>

              {/* RIGHT COLUMN: LIVE A4 BONDPAPER SHEET PREVIEW (60% width) */}
              <View className="w-full lg:w-7/12 flex-col gap-4 print-canvas-wrapper">
                {/* Preview Toolbar */}
                <View className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm flex-row items-center justify-between flex-wrap gap-2 no-print">
                  <View className="flex-row items-center">
                    <Ionicons name="eye-outline" size={16} color="#475569" />
                    <Text className="text-xs font-poppins-bold text-[#0f172a] ml-1.5">
                      Live A4 Sheet Preview
                    </Text>
                    {a4Sheets.length > 0 && (
                      <View className="bg-slate-100 px-2 py-0.5 rounded-full ml-2">
                        <Text className="text-[10px] font-poppins-bold text-[#475569]">
                          Sheet {safeActiveSheetIndex + 1} of {a4Sheets.length}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Sheet Navigation Pills (using clamped safeActiveSheetIndex) */}
                  {a4Sheets.length > 1 && (
                    <View className="flex-row items-center space-x-1">
                      <TouchableOpacity
                        onPress={() =>
                          setActiveSheetIndex(
                            Math.max(0, safeActiveSheetIndex - 1),
                          )
                        }
                        disabled={safeActiveSheetIndex === 0}
                        className={`p-1.5 rounded-lg border ${
                          safeActiveSheetIndex === 0
                            ? "bg-slate-50 border-slate-200 opacity-40"
                            : "bg-white border-slate-200"
                        }`}
                      >
                        <Ionicons
                          name="chevron-back"
                          size={14}
                          color="#475569"
                        />
                      </TouchableOpacity>

                      {a4Sheets.map((_, idx) => (
                        <TouchableOpacity
                          key={idx}
                          onPress={() => setActiveSheetIndex(idx)}
                          className={`w-7 h-7 rounded-lg items-center justify-center border mx-0.5 ${
                            safeActiveSheetIndex === idx
                              ? "bg-[#4d6029] border-[#4d6029]"
                              : "bg-white border-slate-200"
                          }`}
                        >
                          <Text
                            className={`text-xs font-poppins-bold ${
                              safeActiveSheetIndex === idx
                                ? "text-white"
                                : "text-[#475569]"
                            }`}
                          >
                            {idx + 1}
                          </Text>
                        </TouchableOpacity>
                      ))}

                      <TouchableOpacity
                        onPress={() =>
                          setActiveSheetIndex(
                            Math.min(
                              a4Sheets.length - 1,
                              safeActiveSheetIndex + 1,
                            ),
                          )
                        }
                        disabled={safeActiveSheetIndex === a4Sheets.length - 1}
                        className={`p-1.5 rounded-lg border ${
                          safeActiveSheetIndex === a4Sheets.length - 1
                            ? "bg-slate-50 border-slate-200 opacity-40"
                            : "bg-white border-slate-200"
                        }`}
                      >
                        <Ionicons
                          name="chevron-forward"
                          size={14}
                          color="#475569"
                        />
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Direct Print Button */}
                  <TouchableOpacity
                    onPress={handlePrint}
                    disabled={!currentSheet || isPrinting}
                    className={`px-4 py-2 rounded-xl flex-row items-center ${
                      !currentSheet || isPrinting
                        ? "bg-slate-300"
                        : "bg-[#4d6029]"
                    }`}
                  >
                    {isPrinting ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Ionicons
                        name="print-outline"
                        size={15}
                        color="#ffffff"
                      />
                    )}
                    <Text className="text-xs font-poppins-bold text-white ml-1.5">
                      {isPrinting
                        ? "Preparing..."
                        : a4Sheets.length > 1
                          ? `Print All ${a4Sheets.length} A4 Sheets`
                          : "Print A4 Sheet"}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* THE ACTUAL A4 BONDPAPER SHEET CANVAS (Previews active sheet on screen; prints ALL sheets on window.print()) */}
                {a4Sheets.length > 0 ? (
                  <View className="w-full print-sheet-list">
                    {a4Sheets.map((slots, sheetIdx) => {
                      const isActivePreview = sheetIdx === safeActiveSheetIndex;
                      const sheetKey = `a4-sheet-${placardsPerSheet}-${sheetIdx}-${slots
                        .map((s) => s?.id || "blank")
                        .join("-")}`;

                      if (placardsPerSheet === 4) {
                        const [topLeft, topRight, bottomLeft, bottomRight] =
                          slots;
                        return (
                          <View
                            key={sheetKey}
                            className={`bg-white rounded-3xl shadow-xl border border-slate-300 p-5 md:p-6 a4-print-page w-full min-h-[780px] flex-col justify-between ${
                              isActivePreview ? "" : "print-hidden-sheet"
                            }`}
                          >
                            {/* TOP ROW (2 Placards Side-by-Side) */}
                            <View className="flex-row items-stretch gap-3 flex-1 print-placard-row">
                              {topLeft ? (
                                <PlacardCard
                                  box={topLeft}
                                  placardHeader={placardHeader}
                                  compact
                                />
                              ) : (
                                <BlankPlacardSlot compact />
                              )}

                              {/* Vertical Center Cut Line */}
                              <View className="w-[1px] border-r border-dashed border-slate-300 my-3 no-print" />

                              {topRight ? (
                                <PlacardCard
                                  box={topRight}
                                  placardHeader={placardHeader}
                                  compact
                                />
                              ) : (
                                <BlankPlacardSlot compact />
                              )}
                            </View>

                            {/* HORIZONTAL CENTER CUT GUIDE (A4 Center 148.5mm) */}
                            <View className="my-3 flex-row items-center justify-center no-print">
                              <View className="flex-1 border-b border-dashed border-slate-300" />
                              <View className="flex-row items-center bg-slate-50 px-3 py-1 rounded-full mx-2 border border-slate-200">
                                <MaterialCommunityIcons
                                  name="content-cut"
                                  size={12}
                                  color="#64748b"
                                />
                                <Text className="text-[9px] font-poppins-medium text-[#64748b] uppercase tracking-wider ml-1">
                                  2×2 A4 Cut Lines (105mm × 148.5mm)
                                </Text>
                              </View>
                              <View className="flex-1 border-b border-dashed border-slate-300" />
                            </View>

                            {/* BOTTOM ROW (2 Placards Side-by-Side) */}
                            <View className="flex-row items-stretch gap-3 flex-1 print-placard-row">
                              {bottomLeft ? (
                                <PlacardCard
                                  box={bottomLeft}
                                  placardHeader={placardHeader}
                                  compact
                                />
                              ) : (
                                <BlankPlacardSlot compact />
                              )}

                              {/* Vertical Center Cut Line */}
                              <View className="w-[1px] border-r border-dashed border-slate-300 my-3 no-print" />

                              {bottomRight ? (
                                <PlacardCard
                                  box={bottomRight}
                                  placardHeader={placardHeader}
                                  compact
                                />
                              ) : (
                                <BlankPlacardSlot compact />
                              )}
                            </View>
                          </View>
                        );
                      }

                      // 2-per-sheet (1x2 Large) layout
                      const [topBox, bottomBox] = slots;
                      return (
                        <View
                          key={sheetKey}
                          className={`bg-white rounded-3xl shadow-xl border border-slate-300 p-6 md:p-8 a4-print-page w-full min-h-[780px] flex-col justify-between ${
                            isActivePreview ? "" : "print-hidden-sheet"
                          }`}
                        >
                          {/* PLACARD 1: TOP HALF (210mm x 148.5mm reference design) */}
                          {topBox ? (
                            <PlacardCard
                              box={topBox}
                              placardHeader={placardHeader}
                            />
                          ) : (
                            <BlankPlacardSlot />
                          )}

                          {/* CENTER CUT GUIDE (Exact Middle 148.5mm line) */}
                          <View className="my-2.5 flex-row items-center justify-center no-print">
                            <View className="flex-1 border-b border-dashed border-slate-300" />
                            <View className="flex-row items-center bg-slate-50 px-3 py-1 rounded-full mx-2 border border-slate-200">
                              <MaterialCommunityIcons
                                name="content-cut"
                                size={12}
                                color="#64748b"
                              />
                              <Text className="text-[9px] font-poppins-medium text-[#64748b] uppercase tracking-wider ml-1">
                                Cut Along Line (A4 Center 148.5mm)
                              </Text>
                            </View>
                            <View className="flex-1 border-b border-dashed border-slate-300" />
                          </View>

                          {/* PLACARD 2: BOTTOM HALF (210mm x 148.5mm reference design) */}
                          {bottomBox ? (
                            <PlacardCard
                              box={bottomBox}
                              placardHeader={placardHeader}
                            />
                          ) : (
                            <BlankPlacardSlot />
                          )}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View className="bg-white rounded-3xl p-16 border border-slate-200/80 shadow-sm items-center justify-center min-h-[580px]">
                    <MaterialCommunityIcons
                      name="printer"
                      size={48}
                      color="#cbd5e1"
                    />
                    <Text className="text-base font-poppins-bold text-[#0f172a] mt-3 text-center">
                      No Boxes Selected for Printing
                    </Text>
                    <Text className="text-xs font-poppins text-[#64748b] mt-1.5 text-center max-w-sm leading-relaxed">
                      Check one or more distribution boxes on the left to generate your printable A4 bondpaper sheet.
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </SafeAreaView>
  );
}
