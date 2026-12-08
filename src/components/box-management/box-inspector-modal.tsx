import { boxService } from "@/services/boxes";
import { AuditLogItem, logsService } from "@/services/logs";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { DetailsTab, DistributionBox } from "./types";
import {
  extractPortNumber,
  formatPortLabel,
  getAvailablePorts,
  getStatusBadge,
} from "./utils";

interface BoxInspectorModalProps {
  box: DistributionBox | null;
  boxes: DistributionBox[];
  clientMutationError: string | null;
  onSetClientMutationError: (msg: string | null) => void;
  onClose: () => void;
  onSelectBox: (box: DistributionBox) => void;
  onEditBox: (box: DistributionBox) => void;
  onOpenQr: (box: DistributionBox) => void;
  onDeleteBox: (box: DistributionBox) => void;
  onOpenAddClient: (presetPort?: string) => void;
  onUpdateBox: (
    boxId: string,
    updater: (box: DistributionBox) => DistributionBox,
  ) => void;
  onMarkSubscriberPending: (accountNumber: string) => void;
}

export function BoxInspectorModal({
  box,
  boxes,
  clientMutationError,
  onSetClientMutationError,
  onClose,
  onSelectBox,
  onEditBox,
  onOpenQr,
  onDeleteBox,
  onOpenAddClient,
  onUpdateBox,
  onMarkSubscriberPending,
}: BoxInspectorModalProps) {
  const [activeDetailsTab, setActiveDetailsTab] =
    useState<DetailsTab>("CLIENTS");
  const [modalClientSearch, setModalClientSearch] = useState("");
  const [boxAuditLogs, setBoxAuditLogs] = useState<AuditLogItem[]>([]);
  const [loadingBoxLogs, setLoadingBoxLogs] = useState(false);
  const [copiedInspectorField, setCopiedInspectorField] = useState<
    "token" | "coords" | null
  >(null);
  const [pendingRemoveClientPort, setPendingRemoveClientPort] = useState<
    string | null
  >(null);
  const [busyClientPorts, setBusyClientPorts] = useState<
    Record<string, boolean>
  >({});

  // Fetch recent audit logs on-demand when viewing SCAN_LOGS tab
  useEffect(() => {
    const targetCode = box?.code?.trim().toUpperCase();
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
  }, [box?.code, activeDetailsTab]);

  const availablePorts = useMemo(() => getAvailablePorts(box), [box]);

  const filteredClients = useMemo(() => {
    if (!box) return [];
    const query = modalClientSearch.toLowerCase().trim();
    const queryPortNum = query.startsWith("port")
      ? extractPortNumber(query)
      : 0;
    return box.clients.filter((c) => {
      if (query === "") return true;
      if (queryPortNum > 0 && extractPortNumber(c.port) === queryPortNum) {
        return true;
      }
      return (
        c.name.toLowerCase().includes(query) ||
        c.accountNumber.toLowerCase().includes(query) ||
        c.port.toLowerCase().includes(query)
      );
    });
  }, [box, modalClientSearch]);

  const topology = useMemo(() => {
    if (!box) return { parentBox: null, childSubBoxes: [] as DistributionBox[] };
    const parentBox =
      box.category === "SUB_BOX" && box.parentCode
        ? boxes.find(
            (b) =>
              b.code.trim().toUpperCase() ===
              box.parentCode?.trim().toUpperCase(),
          ) || null
        : null;
    const childSubBoxes =
      box.category === "MAIN_BOX"
        ? boxes.filter(
            (b) =>
              b.category === "SUB_BOX" &&
              b.parentCode?.trim().toUpperCase() ===
                box.code.trim().toUpperCase(),
          )
        : [];
    return { parentBox, childSubBoxes };
  }, [box, boxes]);

  if (!box) return null;

  const statusMeta = getStatusBadge(box.status);
  const availableCount = availablePorts.length;
  const occupiedCount = Math.max(0, box.totalPorts - availableCount);
  const suspendedCount = box.clients.filter(
    (c) => c.status !== "CONNECTED",
  ).length;
  const clampedUsagePct =
    box.totalPorts > 0
      ? Math.min(100, Math.round((occupiedCount / box.totalPorts) * 100))
      : 0;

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

  const handleToggleClientStatus = async (port: string) => {
    const portKey = String(extractPortNumber(port));
    if (busyClientPorts[portKey]) return;

    const targetBoxId = box.id;
    const targetNum = extractPortNumber(port);
    const targetClient = box.clients.find(
      (c) => extractPortNumber(c.port) === targetNum,
    );
    if (!targetClient) return;

    const prevStatus = targetClient.status;
    const nextStatus: "CONNECTED" | "DISCONNECTED" =
      prevStatus === "CONNECTED" ? "DISCONNECTED" : "CONNECTED";

    onSetClientMutationError(null);
    setBusyClientPorts((prev) => ({ ...prev, [portKey]: true }));

    const applyStatus = (status: "CONNECTED" | "DISCONNECTED") => {
      onUpdateBox(targetBoxId, (currentBox) => {
        const updatedClients = currentBox.clients.map((c) =>
          extractPortNumber(c.port) === targetNum ? { ...c, status } : c,
        );
        return {
          ...currentBox,
          clients: updatedClients,
          activePorts: updatedClients.filter((c) => c.status === "CONNECTED")
            .length,
        };
      });
    };

    applyStatus(nextStatus);

    try {
      const res = await boxService.toggleClientStatus(targetBoxId, port);
      if (!res.success) {
        applyStatus(prevStatus);
        onSetClientMutationError(
          res.message ||
            `Failed to update status for ${port}. Reverted to previous state.`,
        );
      }
    } catch (err: any) {
      console.error("Error toggling client status:", err);
      applyStatus(prevStatus);
      onSetClientMutationError(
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
    const portKey = String(extractPortNumber(port));
    if (busyClientPorts[portKey]) return;

    const targetBoxId = box.id;
    const targetNum = extractPortNumber(port);
    const removedClient = box.clients.find(
      (c) => extractPortNumber(c.port) === targetNum,
    );
    if (!removedClient) return;

    setPendingRemoveClientPort(null);
    onSetClientMutationError(null);
    setBusyClientPorts((prev) => ({ ...prev, [portKey]: true }));

    onUpdateBox(targetBoxId, (currentBox) => {
      const updatedClients = currentBox.clients.filter(
        (c) => extractPortNumber(c.port) !== targetNum,
      );
      return {
        ...currentBox,
        clients: updatedClients,
        activePorts: updatedClients.filter((c) => c.status === "CONNECTED")
          .length,
      };
    });

    if (removedClient.accountNumber) {
      onMarkSubscriberPending(removedClient.accountNumber);
    }

    const restoreRemovedClient = () => {
      onUpdateBox(targetBoxId, (currentBox) => {
        if (
          currentBox.clients.some((c) => extractPortNumber(c.port) === targetNum)
        ) {
          return currentBox;
        }
        const restoredClients = [...currentBox.clients, removedClient].sort(
          (a, b) => extractPortNumber(a.port) - extractPortNumber(b.port),
        );
        return {
          ...currentBox,
          clients: restoredClients,
          activePorts: restoredClients.filter((c) => c.status === "CONNECTED")
            .length,
        };
      });
    };

    try {
      const res = await boxService.removeClient(targetBoxId, port);
      if (!res.success) {
        restoreRemovedClient();
        onSetClientMutationError(
          res.message ||
            `Failed to remove ${removedClient.name || port}. Reverted to previous state.`,
        );
      }
    } catch (err: any) {
      console.error("Error removing client:", err);
      restoreRemovedClient();
      onSetClientMutationError(
        err?.message ||
          `Network error removing ${removedClient.name || port}. Reverted to previous state.`,
      );
    } finally {
      setBusyClientPorts((prev) => {
        const next = { ...prev };
        delete next[portKey];
        return next;
      });
    }
  };

  return (
    <Modal
      visible={Boolean(box)}
      transparent
      animationType="fade"
      statusBarTranslucent={true}
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-black/60 items-center justify-center p-4">
        <View className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] shadow-2xl border border-slate-100 overflow-hidden flex-col">
          {/* 1. Inspector Header Overview */}
          <View className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 shrink-0">
            <View className="flex-row items-center justify-between mb-2">
              <View className="flex-row items-center flex-wrap gap-2">
                <View className="bg-[#0f172a] px-3 py-1 rounded-xl flex-row items-center shadow-xs">
                  <MaterialCommunityIcons
                    name={
                      box.category === "MAIN_BOX" ? "server" : "router-network"
                    }
                    size={13}
                    color="#ffffff"
                  />
                  <Text className="text-xs font-poppins-bold text-white ml-1.5">
                    {box.code}
                  </Text>
                </View>

                <View
                  className={`px-2.5 py-1 rounded-xl flex-row items-center border ${
                    box.category === "MAIN_BOX"
                      ? "bg-[#4d6029]/10 border-[#4d6029]/30"
                      : "bg-sky-50 border-sky-200"
                  }`}
                >
                  <Text
                    className={`text-[10px] font-poppins-bold uppercase ${
                      box.category === "MAIN_BOX"
                        ? "text-[#4d6029]"
                        : "text-sky-700"
                    }`}
                  >
                    {box.category === "MAIN_BOX"
                      ? "🏢 Main Distribution Box"
                      : "🔀 Sub-Distribution Box"}
                  </Text>
                </View>

                <View
                  className={`px-2.5 py-1 rounded-xl flex-row items-center ${statusMeta.bg}`}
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

              <TouchableOpacity
                onPress={onClose}
                className="w-8 h-8 rounded-full bg-white border border-slate-200 items-center justify-center shadow-xs active:bg-slate-100"
              >
                <Ionicons name="close" size={17} color="#475569" />
              </TouchableOpacity>
            </View>

            <Text className="text-base sm:text-lg font-poppins-bold text-[#0f172a]">
              {box.siteName}
            </Text>

            <View className="flex-row items-center mt-1">
              <Ionicons name="location" size={13} color="#4d6029" />
              <Text
                className="text-xs font-poppins-medium text-[#64748b] ml-1 flex-1"
                numberOfLines={1}
              >
                {box.address}
              </Text>
            </View>
          </View>

          {/* 2. Tab Switcher */}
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
                color={activeDetailsTab === "CLIENTS" ? "#4d6029" : "#64748b"}
              />
              <Text
                className={`text-xs font-poppins-bold ml-1.5 ${
                  activeDetailsTab === "CLIENTS"
                    ? "text-[#4d6029]"
                    : "text-[#64748b]"
                }`}
              >
                Connected Clients ({box.clients.length})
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
                color={activeDetailsTab === "EQUIPMENT" ? "#4d6029" : "#64748b"}
              />
              <Text
                className={`text-xs font-poppins-bold ml-1.5 ${
                  activeDetailsTab === "EQUIPMENT"
                    ? "text-[#4d6029]"
                    : "text-[#64748b]"
                }`}
              >
                Hardware & Equipment ({box.equipment.length})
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
                color={activeDetailsTab === "LOCATION" ? "#4d6029" : "#64748b"}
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
                color={activeDetailsTab === "SCAN_LOGS" ? "#4d6029" : "#64748b"}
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
                  <View className="flex-row items-center justify-between mb-2.5">
                    <View className="flex-1 mr-2">
                      <Text className="text-xs font-poppins-bold text-[#0f172a]">
                        Port Allocation: {occupiedCount} of {box.totalPorts}{" "}
                        Ports Occupied
                      </Text>
                      <Text className="text-[11px] font-poppins text-[#64748b] mt-0.5">
                        {box.activePorts} Active
                        {suspendedCount > 0
                          ? ` · ${suspendedCount} Suspended`
                          : ""}{" "}
                        · {availableCount} Available for Drops
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => onOpenAddClient()}
                      className="bg-[#4d6029] px-3.5 py-2 rounded-xl flex-row items-center shadow-xs"
                      activeOpacity={0.8}
                    >
                      <Ionicons name="person-add" size={13} color="#ffffff" />
                      <Text className="text-xs font-poppins-bold text-white ml-1.5">
                        Connect Subscriber
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View className="w-full h-2 rounded-full bg-slate-200 overflow-hidden mb-3">
                    <View
                      className={`h-full rounded-full ${
                        clampedUsagePct > 85 ? "bg-amber-500" : "bg-[#4d6029]"
                      }`}
                      style={{ width: `${clampedUsagePct}%` }}
                    />
                  </View>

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
                        { length: box.totalPorts },
                        (_, idx) => idx + 1,
                      ).map((portNum) => {
                        const portLabel = formatPortLabel(portNum);
                        const clientOnPort = box.clients.find(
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
                          box.totalPorts <= 8 ? "w-1/4" : "w-1/4 sm:w-1/8";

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
                                  onOpenAddClient(portLabel);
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
                                  isOccupied ? "text-white" : "text-[#0f172a]"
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

                {/* Client Mutation Error Banner */}
                {clientMutationError && (
                  <View className="mb-3 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 flex-row items-center justify-between gap-2">
                    <View className="flex-row items-center flex-1">
                      <Ionicons name="alert-circle" size={15} color="#dc2626" />
                      <Text className="text-[11px] font-poppins-medium text-rose-700 ml-2 flex-1">
                        {clientMutationError}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => onSetClientMutationError(null)}
                      accessibilityLabel="Dismiss client error"
                    >
                      <Ionicons name="close" size={14} color="#9f1239" />
                    </TouchableOpacity>
                  </View>
                )}

                {/* Filtered Clients List */}
                {box.clients.length === 0 ? (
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
                      onPress={() => onOpenAddClient()}
                      className="mt-3 bg-[#4d6029] px-4 py-2 rounded-xl flex-row items-center"
                      activeOpacity={0.8}
                    >
                      <Ionicons name="add" size={15} color="#ffffff" />
                      <Text className="text-xs font-poppins-bold text-white ml-1">
                        Connect First Subscriber
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : filteredClients.length === 0 ? (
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
                ) : (
                  <View className="space-y-2">
                    {filteredClients.map((client) => {
                      const isConnected = client.status === "CONNECTED";
                      const portKey = String(extractPortNumber(client.port));
                      const isPortBusy = Boolean(busyClientPorts[portKey]);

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
                                    className={`px-1.5 py-0.5 rounded border ${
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
                                  disabled={isPortBusy}
                                  className="px-2 py-0.5 rounded-md bg-rose-600"
                                >
                                  <Text className="text-[10px] font-poppins-bold text-white">
                                    Confirm
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            ) : (
                              <>
                                <TouchableOpacity
                                  onPress={() =>
                                    handleToggleClientStatus(client.port)
                                  }
                                  disabled={isPortBusy}
                                  className={`px-2.5 py-1 rounded-lg border mr-1.5 flex-row items-center ${
                                    isConnected
                                      ? "bg-[#AEAC78]/35 border-[#AEAC78]/80"
                                      : "bg-rose-100 border-rose-200"
                                  } ${isPortBusy ? "opacity-50" : ""}`}
                                  activeOpacity={0.7}
                                  accessibilityLabel={`Toggle status for ${client.name}`}
                                >
                                  {isPortBusy ? (
                                    <ActivityIndicator
                                      size="small"
                                      color={
                                        isConnected ? "#2d3416" : "#9f1239"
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
                                    {isConnected ? "Connected" : "Disconnected"}
                                  </Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                  onPress={() =>
                                    setPendingRemoveClientPort(client.port)
                                  }
                                  disabled={isPortBusy}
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
                )}
              </View>
            )}

            {activeDetailsTab === "EQUIPMENT" && (
              <View className="space-y-2.5">
                {box.equipment.map((eq) => (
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
                          color={eq.status === "FAULTY" ? "#dc2626" : "#ffffff"}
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
                {/* Network Topology Card */}
                <View className="bg-slate-50 p-4 rounded-2xl border border-slate-200/70 mb-3">
                  <View className="flex-row items-center justify-between mb-2">
                    <View className="flex-row items-center">
                      <View className="w-9 h-9 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-3">
                        <Ionicons
                          name={
                            box.category === "MAIN_BOX"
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
                          {box.category === "MAIN_BOX"
                            ? `Main Feeder · ${topology.childSubBoxes.length} Connected Sub-Box${topology.childSubBoxes.length === 1 ? "" : "es"}`
                            : "Parent Main Feeder"}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {box.category === "SUB_BOX" ? (
                    topology.parentBox ? (
                      <TouchableOpacity
                        onPress={() => {
                          onSetClientMutationError(null);
                          onSelectBox(topology.parentBox!);
                        }}
                        className="bg-white border border-slate-200 hover:border-[#4d6029] rounded-xl px-3 py-2.5 flex-row items-center justify-between"
                        activeOpacity={0.75}
                      >
                        <View className="flex-row items-center flex-1 mr-2">
                          <View className="bg-[#0f172a] px-2 py-0.5 rounded-md mr-2">
                            <Text className="text-[10px] font-poppins-bold text-white">
                              {topology.parentBox.code}
                            </Text>
                          </View>
                          <Text
                            className="text-xs font-poppins-semibold text-[#0f172a] flex-1"
                            numberOfLines={1}
                          >
                            {topology.parentBox.siteName}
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
                        {box.parentCode
                          ? `Linked to ${box.parentCode}`
                          : "No parent Main Feeder linked yet."}
                      </Text>
                    )
                  ) : topology.childSubBoxes.length === 0 ? (
                    <Text className="text-xs font-poppins text-[#64748b]">
                      No sub-distribution boxes are currently fed by this Main
                      Box.
                    </Text>
                  ) : (
                    <View className="gap-1.5">
                      {topology.childSubBoxes.map((child) => (
                        <TouchableOpacity
                          key={child.id}
                          onPress={() => {
                            onSetClientMutationError(null);
                            onSelectBox(child);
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
                    <TouchableOpacity onPress={() => onEditBox(box)}>
                      <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                        Edit Note
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <Text className="text-xs font-poppins text-[#475569] leading-5">
                    {box.notes?.trim()
                      ? box.notes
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
                        {box.mountingType || "Utility Pole"}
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
                        <Ionicons name="navigate" size={18} color="#059669" />
                      </View>
                      <View className="flex-1">
                        <Text className="text-[11px] font-poppins-medium text-[#64748b]">
                          GPS Coordinates (WGS84)
                        </Text>
                        <Text className="text-sm font-poppins-bold text-[#0f172a]">
                          {box.latitude.toFixed(6)}° N,{" "}
                          {box.longitude.toFixed(6)}° E
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        handleCopyInspectorText(
                          `${box.latitude.toFixed(6)}, ${box.longitude.toFixed(6)}`,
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
                        {copiedInspectorField === "coords" ? "Copied" : "Copy"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View className="flex-row gap-2 mt-2 pt-2 border-t border-slate-200/60">
                    <View className="flex-1 bg-white p-2.5 rounded-xl border border-slate-200">
                      <Text className="text-[10px] font-poppins-medium text-[#64748b]">
                        Latitude
                      </Text>
                      <Text className="text-xs font-mono font-poppins-bold text-[#0f172a]">
                        {box.latitude.toFixed(7)}
                      </Text>
                    </View>
                    <View className="flex-1 bg-white p-2.5 rounded-xl border border-slate-200">
                      <Text className="text-[10px] font-poppins-medium text-[#64748b]">
                        Longitude
                      </Text>
                      <Text className="text-xs font-mono font-poppins-bold text-[#0f172a]">
                        {box.longitude.toFixed(7)}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>
            )}

            {activeDetailsTab === "SCAN_LOGS" && (
              <View className="space-y-3">
                {/* Active Hardware Alarm Card */}
                {(box.status === "ISSUE" || box.latestIssue) && (
                  <View className="bg-rose-50 border border-rose-200 rounded-2xl p-4 mb-3">
                    <View className="flex-row items-center justify-between mb-1.5">
                      <View className="flex-row items-center">
                        <Ionicons name="warning" size={16} color="#dc2626" />
                        <Text className="text-xs font-poppins-bold text-rose-800 ml-1.5">
                          Active Hardware Alarm
                        </Text>
                      </View>
                      {box.latestIssue?.reportedAt && (
                        <Text className="text-[10px] font-poppins-semibold text-rose-700">
                          {box.latestIssue.reportedAt}
                        </Text>
                      )}
                    </View>
                    <Text className="text-xs font-poppins text-rose-900 leading-5">
                      {box.latestIssue?.notes ||
                        "Hardware issue reported during field inspection."}
                    </Text>
                    <View className="flex-row items-center flex-wrap gap-3 mt-2 pt-2 border-t border-rose-200/70">
                      {box.latestIssue?.reportedBy && (
                        <Text className="text-[10px] font-poppins-semibold text-rose-700">
                          Reported by: {box.latestIssue.reportedBy}
                        </Text>
                      )}
                      {box.latestIssue?.padlockVerified !== undefined && (
                        <Text className="text-[10px] font-poppins-semibold text-rose-700">
                          Padlock:{" "}
                          {box.latestIssue.padlockVerified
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
                        {box.lastScannedAt ||
                          box.lastScanned ||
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
                        {box.lastScannedBy || "Unverified"}
                      </Text>
                    </View>
                    <View className="flex-1 bg-white p-3 rounded-xl border border-slate-200">
                      <Text className="text-[10px] font-poppins text-[#64748b]">
                        GPS Proximity
                      </Text>
                      <Text
                        className={`text-xs font-poppins-bold mt-0.5 ${
                          box.latestScanLocationVerified === false
                            ? "text-amber-700"
                            : "text-emerald-700"
                        }`}
                        numberOfLines={1}
                      >
                        {box.latestScanDistanceMeters !== null &&
                        box.latestScanDistanceMeters !== undefined
                          ? `${Math.round(box.latestScanDistanceMeters)}m`
                          : box.status === "ACTIVE"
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
                        <Ionicons name="qr-code" size={18} color="#4d6029" />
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
                        handleCopyInspectorText(box.qrToken, "token")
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
                      {box.qrToken}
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
                        const boxCode = box.code;
                        onClose();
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
                        {box.code} will appear here.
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
                onPress={() => onEditBox(box)}
                className="bg-white border border-slate-200 px-3 py-2 rounded-xl flex-row items-center shadow-xs active:bg-slate-50"
              >
                <Ionicons name="create-outline" size={14} color="#334155" />
                <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                  Edit
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => onOpenQr(box)}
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
                  const targetCode = box.code;
                  onClose();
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
                onPress={() => onDeleteBox(box)}
                className="bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl flex-row items-center active:bg-rose-100"
              >
                <Ionicons name="trash-outline" size={14} color="#dc2626" />
                <Text className="text-xs font-poppins-bold text-rose-700 ml-1.5">
                  Delete
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={onClose}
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
  );
}
