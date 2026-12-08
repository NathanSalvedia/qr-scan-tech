import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  BoxKpiStats,
  CategoryFilter,
  DistributionBox,
  SortField,
} from "./types";
import { getStatusBadge } from "./utils";

interface BoxTableProps {
  loading: boolean;
  loadError: string | null;
  totalBoxCount: number;
  stats: BoxKpiStats;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  activeFilter: CategoryFilter;
  onChangeActiveFilter: (f: CategoryFilter) => void;
  mainFeederBoxes: DistributionBox[];
  childCountByParent: Map<string, number>;
  selectedFeederFilter: string;
  onChangeFeederFilter: (feederCode: string) => void;
  sortField: SortField | null;
  sortDirection: "asc" | "desc";
  onSortColumn: (field: SortField) => void;
  onClearSort: () => void;
  sortedBoxesCount: number;
  paginatedBoxes: DistributionBox[];
  selectedIdSet: Set<string>;
  selectedCount: number;
  isAllOnPageSelected: boolean;
  onToggleRowSelection: (boxId: string) => void;
  onToggleSelectAllOnPage: () => void;
  onSelectAllFiltered: () => void;
  onClearRowSelection: () => void;
  onBatchPrintSelected: () => void;
  onExportSelectedCsv: () => void;
  currentPage: number;
  totalPages: number;
  pageSize: number;
  startIndex: number;
  endIndex: number;
  paginationItems: (number | "ellipsis")[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRetryLoad: (isInitialLoad?: boolean) => void;
  onDismissLoadError: () => void;
  onInspectBox: (box: DistributionBox) => void;
  onEditBox: (box: DistributionBox) => void;
  onDeleteBox: (box: DistributionBox) => void;
  onOpenQr: (box: DistributionBox) => void;
}

export function BoxTable({
  loading,
  loadError,
  totalBoxCount,
  stats,
  searchQuery,
  onChangeSearchQuery,
  activeFilter,
  onChangeActiveFilter,
  mainFeederBoxes,
  childCountByParent,
  selectedFeederFilter,
  onChangeFeederFilter,
  sortField,
  sortDirection,
  onSortColumn,
  onClearSort,
  sortedBoxesCount,
  paginatedBoxes,
  selectedIdSet,
  selectedCount,
  isAllOnPageSelected,
  onToggleRowSelection,
  onToggleSelectAllOnPage,
  onSelectAllFiltered,
  onClearRowSelection,
  onBatchPrintSelected,
  onExportSelectedCsv,
  currentPage,
  totalPages,
  pageSize,
  startIndex,
  endIndex,
  paginationItems,
  onPageChange,
  onPageSizeChange,
  onRetryLoad,
  onDismissLoadError,
  onInspectBox,
  onEditBox,
  onDeleteBox,
  onOpenQr,
}: BoxTableProps) {
  const [isFeederFilterOpen, setIsFeederFilterOpen] = useState(false);
  const [copiedRowCoordsId, setCopiedRowCoordsId] = useState<string | null>(
    null,
  );

  const isWeb = Platform.OS === "web";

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

  return (
    <>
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
            onChangeText={onChangeSearchQuery}
            className="flex-1 ml-2.5 text-xs font-poppins-medium text-[#0f172a]"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => onChangeSearchQuery("")}>
              <Ionicons name="close-circle" size={16} color="#94a3b8" />
            </TouchableOpacity>
          )}
        </View>

        {/* Filter Tabs + Feeder Hierarchy Picker */}
        <View className="flex-row items-center flex-wrap gap-1.5">
          {[
            { id: "ALL", label: `All (${stats.totalBoxes})` },
            { id: "MAIN_BOX", label: `Main (${stats.mainBoxesCount})` },
            { id: "SUB_BOX", label: `Sub (${stats.subBoxesCount})` },
            { id: "ACTIVE", label: `Active (${stats.taggedBoxesCount})` },
            { id: "NEEDS_TAG", label: `Needs Tag (${stats.pendingTagCount})` },
            { id: "ISSUE", label: `Issues (${stats.issuesCount})` },
          ].map((filter) => (
            <TouchableOpacity
              key={filter.id}
              onPress={() => onChangeActiveFilter(filter.id as CategoryFilter)}
              activeOpacity={0.8}
              className={`px-3 py-1.5 rounded-xl border ${
                activeFilter === filter.id
                  ? "bg-[#4d6029] border-[#4d6029]"
                  : "bg-white border-slate-200/80 hover:bg-slate-50"
              }`}
            >
              <Text
                className={`text-xs font-poppins-bold ${
                  activeFilter === filter.id ? "text-white" : "text-[#475569]"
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
                  color={selectedFeederFilter !== "ALL" ? "#ffffff" : "#475569"}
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
                      onChangeFeederFilter("ALL");
                      setIsFeederFilterOpen(false);
                    }}
                    className="ml-1.5"
                    accessibilityLabel="Clear feeder filter"
                  >
                    <Ionicons name="close-circle" size={14} color="#ffffff" />
                  </TouchableOpacity>
                ) : (
                  <Ionicons
                    name={isFeederFilterOpen ? "chevron-up" : "chevron-down"}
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
                      onChangeFeederFilter("ALL");
                      setIsFeederFilterOpen(false);
                    }}
                    className="px-3.5 py-2.5 flex-row items-center justify-between border-b border-slate-100 hover:bg-slate-50"
                  >
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      All Main Feeders
                    </Text>
                    {selectedFeederFilter === "ALL" && (
                      <Ionicons name="checkmark" size={14} color="#4d6029" />
                    )}
                  </TouchableOpacity>
                  {mainFeederBoxes.map((mb) => {
                    const childCount =
                      childCountByParent.get(mb.code.trim().toUpperCase()) || 0;
                    const isSelected = selectedFeederFilter === mb.code;
                    return (
                      <TouchableOpacity
                        key={mb.id}
                        onPress={() => {
                          onChangeFeederFilter(
                            isSelected ? "ALL" : mb.code,
                          );
                          setIsFeederFilterOpen(false);
                        }}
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
      {loadError && totalBoxCount > 0 && (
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
              onPress={() => onRetryLoad(false)}
              className="bg-rose-600 px-3 py-1.5 rounded-xl"
              activeOpacity={0.8}
            >
              <Text className="text-[11px] font-poppins-bold text-white">
                Retry
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onDismissLoadError}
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
                {sortedBoxesCount} Records
              </Text>
            </View>
            {sortField && (
              <TouchableOpacity
                onPress={onClearSort}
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
            Click column headers to sort · Check rows for batch QR print or CSV
            export
          </Text>
        </View>

        {/* Bulk Selection Action Bar */}
        {selectedCount > 0 && (
          <View className="px-6 py-3 bg-[#4d6029]/[0.07] border-b border-[#4d6029]/20 flex-col sm:flex-row sm:items-center justify-between gap-2">
            <View className="flex-row items-center flex-wrap gap-2">
              <View className="bg-[#4d6029] px-2.5 py-0.5 rounded-full">
                <Text className="text-[11px] font-poppins-bold text-white">
                  {selectedCount} Selected
                </Text>
              </View>
              {selectedCount < sortedBoxesCount && (
                <TouchableOpacity onPress={onSelectAllFiltered}>
                  <Text className="text-xs font-poppins-bold text-[#4d6029]">
                    Select all {sortedBoxesCount} filtered
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClearRowSelection}>
                <Text className="text-xs font-poppins-semibold text-[#64748b] hover:text-rose-600">
                  Clear
                </Text>
              </TouchableOpacity>
            </View>

            <View className="flex-row items-center flex-wrap gap-2">
              <TouchableOpacity
                onPress={onBatchPrintSelected}
                className="bg-[#4d6029] hover:bg-[#3f4f21] px-3.5 py-1.5 rounded-xl flex-row items-center shadow-xs"
                activeOpacity={0.85}
              >
                <MaterialCommunityIcons
                  name="qrcode-scan"
                  size={13}
                  color="#ffffff"
                />
                <Text className="text-xs font-poppins-bold text-white ml-1.5">
                  Print {selectedCount} QR Sticker
                  {selectedCount === 1 ? "" : "s"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={onExportSelectedCsv}
                className="bg-white border border-slate-200 hover:bg-slate-50 px-3.5 py-1.5 rounded-xl flex-row items-center"
                activeOpacity={0.8}
              >
                <Ionicons name="download-outline" size={13} color="#334155" />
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
            {/* Table Column Header */}
            <View className="flex-row bg-[#f8fafc] border-b border-slate-200/80 px-6 py-3.5 items-center w-full">
              {/* Select All Checkbox */}
              <View className="w-[38px] min-w-[38px] pr-2 items-start justify-center">
                <TouchableOpacity
                  onPress={onToggleSelectAllOnPage}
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
                onPress={() => onSortColumn("code")}
                className="flex-[1.4] min-w-[155px] pr-2 flex-row items-center"
                activeOpacity={0.7}
              >
                <Text
                  className={`text-[11px] font-poppins-bold uppercase tracking-wider ${
                    sortField === "code" ? "text-[#4d6029]" : "text-[#64748b]"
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
                onPress={() => onSortColumn("siteName")}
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
                onPress={() => onSortColumn("status")}
                className="flex-[1.2] min-w-[130px] px-2 flex-row items-center justify-center"
                activeOpacity={0.7}
              >
                <Text
                  className={`text-[11px] font-poppins-bold uppercase tracking-wider text-center ${
                    sortField === "status" ? "text-[#4d6029]" : "text-[#64748b]"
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
                onPress={() => onSortColumn("portUsage")}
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
                  color={sortField === "portUsage" ? "#4d6029" : "#94a3b8"}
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
            ) : loadError && totalBoxCount === 0 ? (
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
                  onPress={() => onRetryLoad(true)}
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
                const isRowSelected = selectedIdSet.has(box.id);
                const capacityPercent =
                  box.totalPorts > 0
                    ? Math.min(
                        100,
                        Math.round((box.activePorts / box.totalPorts) * 100),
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
                        onPress={() => onToggleRowSelection(box.id)}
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

                    {/* 1. Box Code & Feeder Tag */}
                    <View className="flex-[1.4] min-w-[155px] pr-2">
                      <View className="flex-row items-center">
                        <TouchableOpacity
                          onPress={() => onInspectBox(box)}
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
                              onChangeFeederFilter(
                                selectedFeederFilter === box.parentCode
                                  ? "ALL"
                                  : box.parentCode!,
                              )
                            }
                            className="ml-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-sky-50"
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
                          {box.latitude !== undefined && box.latitude !== null
                            ? Number(box.latitude).toFixed(6)
                            : "0.000000"}
                          ,{" "}
                          {box.longitude !== undefined && box.longitude !== null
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
                            copiedRowCoordsId === box.id ? "#16a34a" : "#64748b"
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
                        onPress={() => onOpenQr(box)}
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
                        onPress={() => onEditBox(box)}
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
                        onPress={() => onDeleteBox(box)}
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
                        onPress={() => onInspectBox(box)}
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
          <View className="flex-row items-center flex-wrap gap-3">
            <Text className="text-xs font-poppins-medium text-[#64748b]">
              Showing{" "}
              <Text className="font-poppins-bold text-[#0f172a]">
                {sortedBoxesCount === 0 ? 0 : startIndex + 1} - {endIndex}
              </Text>{" "}
              of{" "}
              <Text className="font-poppins-bold text-[#0f172a]">
                {sortedBoxesCount}
              </Text>{" "}
              boxes · Page{" "}
              <Text className="font-poppins-bold text-[#0f172a]">
                {currentPage}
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
                  onPress={() => onPageSizeChange(size)}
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
            <TouchableOpacity
              onPress={() => onPageChange(Math.max(currentPage - 1, 1))}
              disabled={currentPage === 1}
              className={`px-3 py-1.5 rounded-xl border flex-row items-center ${
                currentPage === 1
                  ? "bg-slate-50 border-slate-200 opacity-40"
                  : "bg-white border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Ionicons name="chevron-back" size={12} color="#475569" />
              <Text className="text-xs font-poppins-bold text-[#475569] ml-1">
                Previous
              </Text>
            </TouchableOpacity>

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
                  onPress={() => onPageChange(item)}
                  className={`min-w-[30px] px-2 py-1.5 rounded-xl border items-center justify-center ${
                    currentPage === item
                      ? "bg-[#4d6029] border-[#4d6029]"
                      : "bg-white border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <Text
                    className={`text-xs font-poppins-bold ${
                      currentPage === item ? "text-white" : "text-[#475569]"
                    }`}
                  >
                    {item}
                  </Text>
                </TouchableOpacity>
              ),
            )}

            <TouchableOpacity
              onPress={() =>
                onPageChange(Math.min(currentPage + 1, totalPages))
              }
              disabled={currentPage === totalPages || totalPages === 0}
              className={`px-3 py-1.5 rounded-xl border flex-row items-center ${
                currentPage === totalPages || totalPages === 0
                  ? "bg-slate-50 border-slate-200 opacity-40"
                  : "bg-white border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Text className="text-xs font-poppins-bold text-[#475569] mr-1">
                Next
              </Text>
              <Ionicons name="chevron-forward" size={12} color="#475569" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </>
  );
}
