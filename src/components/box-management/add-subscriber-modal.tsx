import { useAdminToast } from "@/context/admin-toast-context";
import { boxService } from "@/services/boxes";
import { SubscriberRecord, subscriberService } from "@/services/subscribers";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AVAILABLE_SUBSCRIBER_PLANS,
  ClientConnection,
  ClientFormErrors,
  DistributionBox,
} from "./types";
import {
  extractPortNumber,
  findExistingSubscriberConnection,
  formatPortLabel,
  getAvailablePorts,
} from "./utils";

interface AddSubscriberModalProps {
  visible: boolean;
  box: DistributionBox | null;
  presetPort?: string;
  boxes: DistributionBox[];
  liveDirectory: SubscriberRecord[];
  onDirectoryChange: React.Dispatch<React.SetStateAction<SubscriberRecord[]>>;
  onClose: () => void;
  onUpdateBox: (
    boxId: string,
    updater: (box: DistributionBox) => DistributionBox,
  ) => void;
  onMutationError: (msg: string | null) => void;
}

export function AddSubscriberModal({
  visible,
  box,
  presetPort,
  boxes,
  liveDirectory,
  onDirectoryChange,
  onClose,
  onUpdateBox,
  onMutationError,
}: AddSubscriberModalProps) {
  const { showToast } = useAdminToast();

  const availablePorts = useMemo(() => getAvailablePorts(box), [box]);

  const [newClientPort, setNewClientPort] = useState(() => {
    const available = getAvailablePorts(box);
    return presetPort && available.includes(presetPort)
      ? presetPort
      : available[0] || "";
  });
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
  const [isClientPortDropdownOpen, setIsClientPortDropdownOpen] =
    useState(false);
  const [matchedSubscriber, setMatchedSubscriber] = useState<any | null>(null);
  const [isSubscriberDirectoryOpen, setIsSubscriberDirectoryOpen] =
    useState(false);
  const [directorySearchQuery, setDirectorySearchQuery] = useState("");

  // Fetch live subscriber directory from backend when mounted
  useEffect(() => {
    if (!visible || !box) return;
    let active = true;
    subscriberService
      .getAllSubscribers()
      .then((dirRes) => {
        if (!active) return;
        if (dirRes.success && Array.isArray(dirRes.subscribers)) {
          onDirectoryChange(dirRes.subscribers);
        }
      })
      .catch((e) => {
        console.warn("Could not fetch live directory:", e);
      });

    return () => {
      active = false;
    };
  }, [visible, box, onDirectoryChange]);

  const existingAccountConn = useMemo(
    () =>
      findExistingSubscriberConnection(newClientAccount, boxes, liveDirectory),
    [newClientAccount, boxes, liveDirectory],
  );

  const pendingDirectoryCount = useMemo(
    () =>
      liveDirectory.filter(
        (s: any) =>
          !findExistingSubscriberConnection(
            s.accountNumber,
            boxes,
            liveDirectory,
          ) && s.status !== "ACTIVE",
      ).length,
    [liveDirectory, boxes],
  );

  const filteredDirectory = useMemo(() => {
    const q = directorySearchQuery.toLowerCase().trim();
    return liveDirectory
      .filter((s: any) => {
        if (q === "") return true;
        const sName = (s.customerName || s.name || "").toLowerCase();
        const sAcc = (s.accountNumber || "").toLowerCase();
        const sPlan = (s.servicePlan || s.plan || "").toLowerCase();
        const sCat = (s.subscriberType || s.category || "").toLowerCase();
        return (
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
            findExistingSubscriberConnection(
              a.accountNumber,
              boxes,
              liveDirectory,
            ),
          ) || a.status === "ACTIVE";
        const bConnected =
          Boolean(
            findExistingSubscriberConnection(
              b.accountNumber,
              boxes,
              liveDirectory,
            ),
          ) || b.status === "ACTIVE";
        if (aConnected === bConnected) return 0;
        return aConnected ? 1 : -1;
      });
  }, [directorySearchQuery, liveDirectory, boxes]);

  if (!visible || !box) return null;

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

  const handleAccountChange = async (acc: string) => {
    const clean = acc.replace(/\D/g, "").slice(0, 10);
    setNewClientAccount(clean);
    if (!clean) {
      setMatchedSubscriber(null);
      return;
    }

    const matched = liveDirectory.find(
      (s: any) =>
        s.accountNumber === clean ||
        String(s.accountNumber).replace(/\D/g, "") === clean,
    );

    if (matched) {
      const subName = (matched as any).customerName || (matched as any).name;
      setNewClientName(subName || "");
      setMatchedSubscriber(matched);
      const cat = (matched as any).subscriberType || (matched as any).category;
      if (cat === "Commercial" || cat === "Residential") {
        setNewClientType(cat);
      } else if (
        cat === "Enterprise" ||
        cat === "Government" ||
        cat === "Academic"
      ) {
        setNewClientType("Commercial");
      }
      const planName = (matched as any).servicePlan || (matched as any).plan;
      if (planName) {
        setNewClientPlan(planName);
        const match = planName.match(/(\d+)\s*Mbps/i);
        setCustomPlanSpeed(match ? match[1] : "");
      }
      return;
    }

    if (clean.length === 10) {
      try {
        const lookup = await subscriberService.lookupSubscriber(clean);
        if (lookup.success && lookup.matched && lookup.subscriber) {
          const sub: any = lookup.subscriber;
          setNewClientName(sub.customerName || sub.name || "");
          setMatchedSubscriber(sub);
          const cat = sub.subscriberType || sub.category;
          if (cat === "Commercial" || cat === "Residential") {
            setNewClientType(cat);
          } else {
            setNewClientType("Commercial");
          }
          if (sub.servicePlan || sub.plan) {
            const planVal = sub.servicePlan || sub.plan;
            setNewClientPlan(planVal);
            const match = planVal.match(/(\d+)\s*Mbps/i);
            setCustomPlanSpeed(match ? match[1] : "");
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
    const existingConn = findExistingSubscriberConnection(
      acc,
      boxes,
      liveDirectory,
    );
    if (existingConn || sub.status === "ACTIVE") {
      return;
    }
    setNewClientAccount(acc);
    setNewClientName(sub.customerName || sub.name || "");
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
      setCustomPlanSpeed(match ? match[1] : "");
    }
    setClientFormErrors((prev) => ({
      ...(prev.port ? { port: prev.port } : {}),
    }));
    setIsSubscriberDirectoryOpen(false);
  };

  const handleQueueForFieldTech = () => {
    const errors: ClientFormErrors = {};
    if (!newClientAccount.trim()) {
      errors.account = "Enter a 10-digit subscriber account number.";
    } else {
      const existingConn = findExistingSubscriberConnection(
        newClientAccount,
        boxes,
        liveDirectory,
      );
      if (existingConn) {
        errors.account = `Already connected on ${existingConn.boxCode} · ${existingConn.port} (${existingConn.clientName}).`;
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

    const queuedRecord: SubscriberRecord = {
      accountNumber: cleanAccount,
      customerName: cleanName,
      name: cleanName,
      subscriberType: newClientType,
      category: newClientType,
      servicePlan: effectivePlan,
      plan: effectivePlan,
      status: "PENDING_PROVISIONING",
    };

    onDirectoryChange((prev) => {
      const filtered = prev.filter(
        (s) =>
          String(s.accountNumber).replace(/\D/g, "") !==
          cleanAccount.replace(/\D/g, ""),
      );
      return [queuedRecord, ...filtered];
    });

    onClose();

    subscriberService
      .createSubscriber({
        accountNumber: cleanAccount,
        customerName: cleanName,
        subscriberType: newClientType,
        servicePlan: effectivePlan,
        address: box.address,
      })
      .catch((err) =>
        console.warn("Error queueing subscriber work order:", err),
      );

    showToast({
      title: "Work Order Queued",
      description: `${cleanName} (${cleanAccount}) queued as Pending Installation for field technicians.`,
      category: "BOX_UPDATE",
      targetBoxCode: box.code,
    });
  };

  const handleSaveNewClient = () => {
    const errors: ClientFormErrors = {};
    const targetPortNum = extractPortNumber(newClientPort);

    if (!targetPortNum) {
      errors.port = "Select an available optical port.";
    } else {
      const alreadyOnTargetPort = box.clients.find(
        (c) => extractPortNumber(c.port) === targetPortNum,
      );
      if (alreadyOnTargetPort) {
        errors.port = `${formatPortLabel(targetPortNum)} is occupied by ${alreadyOnTargetPort.name}. Pick a free port.`;
      }
    }

    if (!newClientAccount.trim()) {
      errors.account = "Enter a subscriber account number.";
    } else {
      const existingConn = findExistingSubscriberConnection(
        newClientAccount,
        boxes,
        liveDirectory,
      );
      if (existingConn) {
        errors.account = `Already connected on ${existingConn.boxCode} · ${existingConn.port} (${existingConn.clientName}).`;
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
    const targetBoxId = box.id;
    const targetBoxCode = box.code;

    const newClient: ClientConnection = {
      port: normalizedPortLabel,
      accountNumber: cleanAccount,
      name: cleanName,
      clientType: newClientType,
      plan: effectivePlan,
      status: "CONNECTED",
    };

    const previousDirectory = liveDirectory;

    onMutationError(null);
    onUpdateBox(targetBoxId, (currentBox) => {
      const updatedClients = [...currentBox.clients, newClient].sort(
        (a, b) => extractPortNumber(a.port) - extractPortNumber(b.port),
      );
      return {
        ...currentBox,
        clients: updatedClients,
        activePorts: updatedClients.filter((c) => c.status === "CONNECTED")
          .length,
      };
    });

    onDirectoryChange((prev) =>
      prev.map((s) =>
        String(s.accountNumber).replace(/\D/g, "") ===
          cleanAccount.replace(/\D/g, "") || s.accountNumber === cleanAccount
          ? {
              ...s,
              status: "ACTIVE",
              assignedBoxId: targetBoxId,
              assignedPort: normalizedPortLabel,
            }
          : s,
      ),
    );

    onClose();

    const rollbackPort = () => {
      onUpdateBox(targetBoxId, (currentBox) => {
        const revertedClients = currentBox.clients.filter(
          (c) =>
            !(
              extractPortNumber(c.port) === targetPortNum &&
              c.accountNumber === cleanAccount
            ),
        );
        return {
          ...currentBox,
          clients: revertedClients,
          activePorts: revertedClients.filter((c) => c.status === "CONNECTED")
            .length,
        };
      });
      onDirectoryChange(previousDirectory);
    };

    boxService
      .assignClient(targetBoxId, {
        port: normalizedPortLabel,
        accountNumber: cleanAccount,
        name: cleanName,
        clientType: newClientType,
        plan: effectivePlan,
      })
      .then((res) => {
        if (!res.success) {
          rollbackPort();
          onMutationError(
            res.message ||
              `Failed to assign ${cleanName} to ${normalizedPortLabel}. Changes were reverted.`,
          );
        } else {
          showToast({
            title: "Subscriber Connected",
            description: `${cleanName} assigned to ${targetBoxCode} · ${normalizedPortLabel}.`,
            category: "BOX_UPDATE",
            targetBoxCode,
          });
        }
      })
      .catch((err) => {
        console.error("Error saving client:", err);
        rollbackPort();
        onMutationError(
          err?.message ||
            `Network error assigning ${cleanName} to ${normalizedPortLabel}. Changes were reverted.`,
        );
      });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent={true}
      onRequestClose={onClose}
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
                  {box.code} · {box.siteName}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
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
                    {box.code}
                  </Text>
                </Text>
              </View>
              <View className="bg-[#FCF0DA] border border-[#edd5a6] px-2.5 py-0.5 rounded-lg">
                <Text className="text-[10px] font-poppins-bold text-[#78350f]">
                  {availablePorts.length} Ports Available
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
                  {box.totalPorts - availablePorts.length} Occupied ·{" "}
                  {availablePorts.length} Free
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
                      Optical Port Allocation (1–{box.totalPorts})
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
                        { length: box.totalPorts },
                        (_, idx) => idx + 1,
                      ).map((portNum) => {
                        const portLabel = formatPortLabel(portNum);
                        const occupant =
                          box.clients.find(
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
                    setIsSubscriberDirectoryOpen(!isSubscriberDirectoryOpen);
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
                <Ionicons name="barcode-outline" size={16} color="#64748b" />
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
                {existingAccountConn ? (
                  <View className="bg-rose-50 border border-rose-200 px-2 py-0.5 rounded flex-row items-center">
                    <Ionicons name="lock-closed" size={11} color="#e11d48" />
                    <Text className="text-[10px] font-poppins-bold text-rose-700 ml-1">
                      {existingAccountConn.port} ({existingAccountConn.boxCode})
                    </Text>
                  </View>
                ) : matchedSubscriber ? (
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
                ) : newClientAccount.length === 10 ? (
                  <View className="bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded flex-row items-center">
                    <Ionicons name="flash" size={11} color="#059669" />
                    <Text className="text-[10px] font-poppins-semibold text-emerald-700 ml-1">
                      New 10-Digit
                    </Text>
                  </View>
                ) : null}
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
                          Central Subscribers Directory ({pendingDirectoryCount}{" "}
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
                        {filteredDirectory.map((sub: any) => {
                          const existingConn = findExistingSubscriberConnection(
                            sub.accountNumber,
                            boxes,
                            liveDirectory,
                          );
                          const isAlreadyConnected =
                            Boolean(existingConn) || sub.status === "ACTIVE";
                          const isCurrentlySelected =
                            !isAlreadyConnected &&
                            (newClientAccount === sub.accountNumber ||
                              newClientAccount ===
                                String(sub.accountNumber).replace(/\D/g, ""));
                          return (
                            <TouchableOpacity
                              key={sub.accountNumber}
                              disabled={isAlreadyConnected}
                              onPress={() => handleSelectFromDirectory(sub)}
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
                      isClientPlanDropdownOpen ? "chevron-up" : "chevron-down"
                    }
                    size={16}
                    color="#64748b"
                  />
                </TouchableOpacity>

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
                              const match = plan.name.match(/(\d+)\s*Mbps/i);
                              setCustomPlanSpeed(match ? match[1] : "");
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
                {Object.keys(clientFormErrors).length === 1 ? "" : "s"} above.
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
              <Ionicons name="construct-outline" size={14} color="#78350f" />
              <Text className="text-[#78350f] text-xs font-poppins-bold ml-1.5">
                Queue for Field Tech
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onClose}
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
  );
}
