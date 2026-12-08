import { AddSubscriberModal } from "@/components/box-management/add-subscriber-modal";
import { BoxInspectorModal } from "@/components/box-management/box-inspector-modal";
import { BoxKpiCards } from "@/components/box-management/box-kpi-cards";
import { BoxTable } from "@/components/box-management/box-table";
import { DeleteBoxModal } from "@/components/box-management/delete-box-modal";
import { QrStickerModal } from "@/components/box-management/qr-sticker-modal";
import { RegisterBoxModal } from "@/components/box-management/register-box-modal";
import {
  AVAILABLE_SUBSCRIBER_PLANS,
  CategoryFilter,
  ClientConnection,
  DistributionBox,
  EquipmentItem,
  SortField,
} from "@/components/box-management/types";
import {
  buildBoxesCsv,
  computeBoxKpiStats,
  getAvailablePorts,
  mapApiBox,
} from "@/components/box-management/utils";
import {
  SidebarNavigation,
  useSidebarCollapse,
} from "@/components/sidebar-navigation";
import { useAdminToast } from "@/context/admin-toast-context";
import { boxService } from "@/services/boxes";
import { SubscriberRecord } from "@/services/subscribers";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export { AVAILABLE_SUBSCRIBER_PLANS };
export type { ClientConnection, DistributionBox, EquipmentItem };

export default function BoxManagementScreen() {
  const [boxes, setBoxes] = useState<DistributionBox[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Table search, filter, sort, pagination & bulk selection
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [activeFilter, setActiveFilter] = useState<CategoryFilter>("ALL");
  const [selectedFeederFilter, setSelectedFeederFilter] =
    useState<string>("ALL");
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);

  // Active modal targets (stored by ID so open modals stay synced with live box state)
  const [inspectingBoxId, setInspectingBoxId] = useState<string | null>(null);
  const [qrBoxId, setQrBoxId] = useState<string | null>(null);
  const [deletingBoxId, setDeletingBoxId] = useState<string | null>(null);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [editingBoxId, setEditingBoxId] = useState<string | null>(null);

  // Add Subscriber modal state & shared subscriber directory
  const [isAddClientModalOpen, setIsAddClientModalOpen] = useState(false);
  const [addClientPresetPort, setAddClientPresetPort] = useState<
    string | undefined
  >(undefined);
  const [liveDirectory, setLiveDirectory] = useState<SubscriberRecord[]>([]);
  const [clientMutationError, setClientMutationError] = useState<string | null>(
    null,
  );

  const {
    isCollapsed: isSidebarCollapsed,
    toggleSidebar: toggleSidebarCollapse,
  } = useSidebarCollapse();
  const { showToast } = useAdminToast();
  const { boxCode: initialBoxCode } = useLocalSearchParams<{
    boxCode?: string;
  }>();

  const isWeb = Platform.OS === "web";

  // Resolve active modal box records from canonical boxes array
  const boxById = useMemo(
    () => new Map(boxes.map((b) => [b.id, b])),
    [boxes],
  );
  const inspectedBox = inspectingBoxId
    ? boxById.get(inspectingBoxId) || null
    : null;
  const qrBox = qrBoxId ? boxById.get(qrBoxId) || null : null;
  const deletingBox = deletingBoxId ? boxById.get(deletingBoxId) || null : null;
  const editingBox = editingBoxId ? boxById.get(editingBoxId) || null : null;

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
              setInspectingBoxId(matched.id);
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

          if (initialBoxCode) {
            const target = String(initialBoxCode).trim().toUpperCase();
            const matched = mapped.find(
              (b) => String(b.code).trim().toUpperCase() === target,
            );
            if (matched) {
              setSearchQuery(matched.code);
              setInspectingBoxId(matched.id);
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

  // Single-pass memoized KPI stats (reused by both KPI cards and Sidebar badges)
  const kpiStats = useMemo(() => computeBoxKpiStats(boxes), [boxes]);

  // Memoized Main Feeder list + child sub-box counts per feeder
  const { mainFeederBoxes, childCountByParent } = useMemo(() => {
    const feeders: DistributionBox[] = [];
    const childCounts = new Map<string, number>();

    for (const b of boxes) {
      if (b.category === "MAIN_BOX") {
        feeders.push(b);
      } else if (b.category === "SUB_BOX" && b.parentCode) {
        const key = b.parentCode.trim().toUpperCase();
        childCounts.set(key, (childCounts.get(key) || 0) + 1);
      }
    }

    feeders.sort((a, b) =>
      a.code.localeCompare(b.code, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );

    return { mainFeederBoxes: feeders, childCountByParent: childCounts };
  }, [boxes]);

  // Memoized filter pipeline
  const filteredBoxes = useMemo(() => {
    const query = deferredSearchQuery.toLowerCase().trim();
    const targetFeeder =
      selectedFeederFilter !== "ALL"
        ? selectedFeederFilter.trim().toUpperCase()
        : null;

    return boxes.filter((box) => {
      const matchesQuery =
        query === "" ||
        box.code.toLowerCase().includes(query) ||
        box.siteName.toLowerCase().includes(query) ||
        box.address.toLowerCase().includes(query) ||
        (box.parentCode && box.parentCode.toLowerCase().includes(query)) ||
        (box.poleNumber && box.poleNumber.toLowerCase().includes(query)) ||
        (box.latitude !== undefined && String(box.latitude).includes(query)) ||
        (box.longitude !== undefined &&
          String(box.longitude).includes(query)) ||
        (box.mountingType && box.mountingType.toLowerCase().includes(query)) ||
        box.equipment.some((eq) => eq.name.toLowerCase().includes(query));

      if (!matchesQuery) return false;

      if (targetFeeder) {
        const isMatchingMain =
          box.category === "MAIN_BOX" &&
          box.code.trim().toUpperCase() === targetFeeder;
        const isMatchingChild =
          box.category === "SUB_BOX" &&
          box.parentCode?.trim().toUpperCase() === targetFeeder;
        if (!isMatchingMain && !isMatchingChild) return false;
      }

      if (activeFilter === "MAIN_BOX") return box.category === "MAIN_BOX";
      if (activeFilter === "SUB_BOX") return box.category === "SUB_BOX";
      if (activeFilter === "ACTIVE") return box.status === "ACTIVE";
      if (activeFilter === "NEEDS_TAG") return box.status === "NEEDS_TAG";
      if (activeFilter === "ISSUE") return box.status === "ISSUE";
      return true;
    });
  }, [boxes, deferredSearchQuery, selectedFeederFilter, activeFilter]);

  // Memoized sort pipeline
  const sortedBoxes = useMemo(() => {
    if (!sortField) return filteredBoxes;
    const dir = sortDirection === "asc" ? 1 : -1;
    const rank: Record<DistributionBox["status"], number> = {
      ISSUE: 0,
      NEEDS_TAG: 1,
      ACTIVE: 2,
    };

    return filteredBoxes.slice().sort((a, b) => {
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
        const diff = rank[a.status] - rank[b.status];
        return diff !== 0 ? diff * dir : naturalCodeCompare();
      }
      const pctA = a.totalPorts > 0 ? a.activePorts / a.totalPorts : 0;
      const pctB = b.totalPorts > 0 ? b.activePorts / b.totalPorts : 0;
      if (pctA !== pctB) return (pctA - pctB) * dir;
      return naturalCodeCompare();
    });
  }, [filteredBoxes, sortField, sortDirection]);

  // Memoized pagination slices
  const totalPages = Math.max(1, Math.ceil(sortedBoxes.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, sortedBoxes.length);

  const paginatedBoxes = useMemo(
    () => sortedBoxes.slice(startIndex, endIndex),
    [sortedBoxes, startIndex, endIndex],
  );

  const paginationItems = useMemo<(number | "ellipsis")[]>(() => {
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
  }, [safeCurrentPage, totalPages]);

  // O(1) Set-based bulk selection helpers
  const { selectedIdSet, selectedBoxesList, isAllOnPageSelected } =
    useMemo(() => {
      const idSet = new Set<string>();
      const list: DistributionBox[] = [];
      for (const id of selectedRowIds) {
        const match = boxById.get(id);
        if (match && !idSet.has(id)) {
          idSet.add(id);
          list.push(match);
        }
      }
      const allOnPage =
        paginatedBoxes.length > 0 &&
        paginatedBoxes.every((b) => idSet.has(b.id));
      return {
        selectedIdSet: idSet,
        selectedBoxesList: list,
        isAllOnPageSelected: allOnPage,
      };
    }, [selectedRowIds, boxById, paginatedBoxes]);

  const handleUpdateBox = useCallback(
    (boxId: string, updater: (box: DistributionBox) => DistributionBox) => {
      setBoxes((prev) => prev.map((b) => (b.id === boxId ? updater(b) : b)));
    },
    [],
  );

  const handleMarkSubscriberPending = useCallback((accountNumber: string) => {
    const cleanAcc = String(accountNumber).replace(/\D/g, "");
    setLiveDirectory((prev) =>
      prev.map((s) =>
        String(s.accountNumber).replace(/\D/g, "") === cleanAcc ||
        s.accountNumber === accountNumber
          ? {
              ...s,
              status: "PENDING_PROVISIONING",
              assignedBoxId: undefined,
              assignedPort: undefined,
            }
          : s,
      ),
    );
  }, []);

  const handleKpiCardFilter = useCallback((targetFilter: CategoryFilter) => {
    setActiveFilter((prev) =>
      targetFilter !== "ALL" && prev === targetFilter ? "ALL" : targetFilter,
    );
    setCurrentPage(1);
  }, []);

  const handleSortColumn = useCallback((field: SortField) => {
    setSortField((prevField) => {
      if (prevField === field) {
        setSortDirection((prevDir) => (prevDir === "asc" ? "desc" : "asc"));
        return prevField;
      }
      setSortDirection(field === "portUsage" ? "desc" : "asc");
      return field;
    });
    setCurrentPage(1);
  }, []);

  const handleExportCsv = useCallback(
    (targetBoxes: DistributionBox[]) => {
      if (targetBoxes.length === 0) {
        showToast({
          title: "Nothing to Export",
          description:
            "No distribution boxes match the current selection or filter.",
          category: "INFO",
        });
        return;
      }

      const { csvContent, filename } = buildBoxesCsv(targetBoxes);

      if (isWeb && typeof document !== "undefined") {
        const blob = new Blob([csvContent], {
          type: "text/csv;charset=utf-8;",
        });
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
    },
    [isWeb, showToast],
  );

  const handleOpenAddClientModal = useCallback(
    (presetPort?: string) => {
      if (!inspectedBox) return;
      const available = getAvailablePorts(inspectedBox);
      if (available.length === 0) {
        setClientMutationError(
          "Capacity Full: All ports on this distribution box are currently occupied.",
        );
        return;
      }
      setAddClientPresetPort(presetPort);
      setIsAddClientModalOpen(true);
    },
    [inspectedBox],
  );

  const handleBoxSaved = useCallback(
    (savedBox: DistributionBox, isEdit: boolean) => {
      if (isEdit) {
        const previousCode = editingBox?.code?.trim().toUpperCase();
        const nextCode = savedBox.code.trim().toUpperCase();
        setBoxes((prev) =>
          prev.map((b) => {
            if (b.id === savedBox.id) return savedBox;
            if (
              previousCode &&
              previousCode !== nextCode &&
              b.parentCode?.trim().toUpperCase() === previousCode
            ) {
              return { ...b, parentCode: savedBox.code };
            }
            return b;
          }),
        );
        setIsRegisterModalOpen(false);
        setEditingBoxId(null);
      } else {
        setBoxes((prev) => [savedBox, ...prev]);
        setIsRegisterModalOpen(false);
        setEditingBoxId(null);
        setQrBoxId(savedBox.id);
      }
    },
    [editingBox?.code],
  );

  const handleBoxDeleted = useCallback((deletedBox: DistributionBox) => {
    const deletedCode = deletedBox.code.trim().toUpperCase();
    setBoxes((prev) =>
      prev
        .filter((b) => b.id !== deletedBox.id)
        .map((b) =>
          b.parentCode?.trim().toUpperCase() === deletedCode
            ? { ...b, parentCode: undefined }
            : b,
        ),
    );
    setInspectingBoxId((cur) => (cur === deletedBox.id ? null : cur));
    setQrBoxId((cur) => (cur === deletedBox.id ? null : cur));
    setDeletingBoxId(null);
  }, []);

  const toggleRowSelection = useCallback((boxId: string) => {
    setSelectedRowIds((prev) =>
      prev.includes(boxId)
        ? prev.filter((id) => id !== boxId)
        : [...prev, boxId],
    );
  }, []);

  const toggleSelectAllOnPage = useCallback(() => {
    const pageIds = paginatedBoxes.map((b) => b.id);
    if (isAllOnPageSelected) {
      const pageSet = new Set(pageIds);
      setSelectedRowIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedRowIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  }, [paginatedBoxes, isAllOnPageSelected]);

  const handleBatchPrintSelected = useCallback(() => {
    if (selectedBoxesList.length === 0) return;
    const codesParam = selectedBoxesList.map((b) => b.code).join(",");
    router.push(
      `/admin/qr-print?codes=${encodeURIComponent(codesParam)}` as any,
    );
  }, [selectedBoxesList]);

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
              boxes:
                kpiStats.totalBoxes > 0 ? kpiStats.totalBoxes : undefined,
              newQr:
                kpiStats.pendingTagCount > 0
                  ? `${kpiStats.pendingTagCount} New`
                  : undefined,
              logs:
                kpiStats.issuesCount > 0
                  ? String(kpiStats.issuesCount)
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
                  onPress={() => {
                    setEditingBoxId(null);
                    setIsRegisterModalOpen(true);
                  }}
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
            <BoxKpiCards
              stats={kpiStats}
              activeFilter={activeFilter}
              onSelectFilter={handleKpiCardFilter}
            />

            {/* 2 & 3. SEARCH, FILTERS, BULK ACTIONS & INVENTORY TABLE */}
            <BoxTable
              loading={loading}
              loadError={loadError}
              totalBoxCount={boxes.length}
              stats={kpiStats}
              searchQuery={searchQuery}
              onChangeSearchQuery={(q) => {
                setSearchQuery(q);
                setCurrentPage(1);
              }}
              activeFilter={activeFilter}
              onChangeActiveFilter={(f) => {
                setActiveFilter(f);
                setCurrentPage(1);
              }}
              mainFeederBoxes={mainFeederBoxes}
              childCountByParent={childCountByParent}
              selectedFeederFilter={selectedFeederFilter}
              onChangeFeederFilter={(feederCode) => {
                setSelectedFeederFilter(feederCode);
                setCurrentPage(1);
              }}
              sortField={sortField}
              sortDirection={sortDirection}
              onSortColumn={handleSortColumn}
              onClearSort={() => setSortField(null)}
              sortedBoxesCount={sortedBoxes.length}
              paginatedBoxes={paginatedBoxes}
              selectedIdSet={selectedIdSet}
              selectedCount={selectedIdSet.size}
              isAllOnPageSelected={isAllOnPageSelected}
              onToggleRowSelection={toggleRowSelection}
              onToggleSelectAllOnPage={toggleSelectAllOnPage}
              onSelectAllFiltered={() =>
                setSelectedRowIds(sortedBoxes.map((b) => b.id))
              }
              onClearRowSelection={() => setSelectedRowIds([])}
              onBatchPrintSelected={handleBatchPrintSelected}
              onExportSelectedCsv={() => handleExportCsv(selectedBoxesList)}
              currentPage={safeCurrentPage}
              totalPages={totalPages}
              pageSize={pageSize}
              startIndex={startIndex}
              endIndex={endIndex}
              paginationItems={paginationItems}
              onPageChange={setCurrentPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
              onRetryLoad={(isInitialLoad) => fetchBoxes({ isInitialLoad })}
              onDismissLoadError={() => setLoadError(null)}
              onInspectBox={(box) => {
                setClientMutationError(null);
                setInspectingBoxId(box.id);
              }}
              onEditBox={(box) => {
                setEditingBoxId(box.id);
                setIsRegisterModalOpen(true);
              }}
              onDeleteBox={(box) => setDeletingBoxId(box.id)}
              onOpenQr={(box) => setQrBoxId(box.id)}
            />
          </ScrollView>
        </View>
      </View>

      {/* MODAL 1: DETAILED BOX INSPECTOR & PORT DIRECTORY */}
      {inspectedBox && (
        <BoxInspectorModal
          key={inspectedBox.id}
          box={inspectedBox}
          boxes={boxes}
          clientMutationError={clientMutationError}
          onSetClientMutationError={setClientMutationError}
          onClose={() => {
            setInspectingBoxId(null);
            setClientMutationError(null);
          }}
          onSelectBox={(target) => setInspectingBoxId(target.id)}
          onEditBox={(target) => {
            setInspectingBoxId(null);
            setClientMutationError(null);
            setEditingBoxId(target.id);
            setIsRegisterModalOpen(true);
          }}
          onOpenQr={(target) => {
            setInspectingBoxId(null);
            setQrBoxId(target.id);
          }}
          onDeleteBox={(target) => setDeletingBoxId(target.id)}
          onOpenAddClient={handleOpenAddClientModal}
          onUpdateBox={handleUpdateBox}
          onMarkSubscriberPending={handleMarkSubscriberPending}
        />
      )}

      {/* MODAL 2: REGISTER / EDIT DISTRIBUTION BOX */}
      {isRegisterModalOpen && (
        <RegisterBoxModal
          key={editingBox?.id ?? "new"}
          visible={isRegisterModalOpen}
          editingBox={editingBox}
          boxes={boxes}
          onClose={() => {
            setIsRegisterModalOpen(false);
            setEditingBoxId(null);
          }}
          onSaved={handleBoxSaved}
        />
      )}

      {/* MODAL 3: 50x50mm THERMAL QR STICKER PREVIEW */}
      {qrBox && (
        <QrStickerModal
          key={qrBox.id}
          box={qrBox}
          onClose={() => setQrBoxId(null)}
        />
      )}

      {/* MODAL 4: CONNECT NEW SUBSCRIBER */}
      {isAddClientModalOpen && inspectedBox && (
        <AddSubscriberModal
          key={`${inspectedBox.id}-${addClientPresetPort ?? "auto"}`}
          visible={isAddClientModalOpen}
          box={inspectedBox}
          presetPort={addClientPresetPort}
          boxes={boxes}
          liveDirectory={liveDirectory}
          onDirectoryChange={setLiveDirectory}
          onClose={() => {
            setIsAddClientModalOpen(false);
            setAddClientPresetPort(undefined);
          }}
          onUpdateBox={handleUpdateBox}
          onMutationError={setClientMutationError}
        />
      )}

      {/* MODAL 5: DELETE / DECOMMISSION DISTRIBUTION BOX CONFIRMATION */}
      {deletingBox && (
        <DeleteBoxModal
          key={deletingBox.id}
          box={deletingBox}
          boxes={boxes}
          onClose={() => setDeletingBoxId(null)}
          onDeleted={handleBoxDeleted}
        />
      )}
    </SafeAreaView>
  );
}
