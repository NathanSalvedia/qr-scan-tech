import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import type { SubscriberRecord } from "@/services/subscribers";

interface AssignPortModalProps {
  visible: boolean;
  portNumber: number | null;
  pendingWorkOrders: SubscriberRecord[];
  loadingWorkOrders: boolean;
  selectedWorkOrderAcc: string | null;
  isSubmitting: boolean;
  onSelectWorkOrder: (order: SubscriberRecord) => void;
  onConfirmAssign: () => void;
  onClose: () => void;
}

export function AssignPortModal({
  visible,
  portNumber,
  pendingWorkOrders,
  loadingWorkOrders,
  selectedWorkOrderAcc,
  isSubmitting,
  onSelectWorkOrder,
  onConfirmAssign,
  onClose,
}: AssignPortModalProps) {
  const [workOrderSearch, setWorkOrderSearch] = useState("");

  const handleClose = () => {
    setWorkOrderSearch("");
    onClose();
  };

  const filteredWorkOrders = useMemo(() => {
    const q = workOrderSearch.toLowerCase().trim();
    if (!q) return pendingWorkOrders;
    return pendingWorkOrders.filter(
      (wo) =>
        (wo.customerName || wo.name || "").toLowerCase().includes(q) ||
        String(wo.accountNumber).toLowerCase().includes(q) ||
        (wo.address || "").toLowerCase().includes(q) ||
        (wo.servicePlan || wo.plan || "").toLowerCase().includes(q),
    );
  }, [pendingWorkOrders, workOrderSearch]);

  if (!visible || portNumber === null) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View className="flex-1 bg-black/75 items-center justify-center p-4">
        <View className="bg-white rounded-3xl p-4 max-w-lg w-full max-h-[88%] shadow-2xl border border-slate-100">
          {/* Modal Header */}
          <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-3">
            <View className="flex-row items-center flex-1 mr-2">
              <View className="w-10 h-10 rounded-2xl bg-[#4d6029] items-center justify-center mr-2.5 shadow-xs shrink-0">
                <Text className="text-xs font-poppins-bold text-white">
                  P{portNumber}
                </Text>
              </View>
              <View className="flex-1">
                <Text
                  className="text-[15px] font-poppins-bold text-[#0f172a]"
                  numberOfLines={1}
                >
                  Assign Drop Wire · Port P{portNumber}
                </Text>
                <Text
                  className="text-[11px] font-poppins text-[#64748b]"
                  numberOfLines={2}
                >
                  Select a pending installation work order to bind to Port P
                  {portNumber}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              className="p-1.5 rounded-full bg-slate-100 shrink-0 active:opacity-70"
            >
              <Ionicons name="close" size={18} color="#475569" />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Pending Installation Work Orders */}
            <View className="mb-3.5">
              <View className="flex-row items-center justify-between mb-1.5">
                <View className="flex-row items-center flex-1 mr-2">
                  <Ionicons
                    name="clipboard-outline"
                    size={14}
                    color="#4d6029"
                  />
                  <Text
                    className="text-xs font-poppins-bold text-[#0f172a] ml-1.5 flex-1"
                    numberOfLines={1}
                  >
                    Pending Installation Work Orders
                  </Text>
                </View>
                <View className="bg-[#4d6029]/10 px-2 py-0.5 rounded-full shrink-0">
                  <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                    {pendingWorkOrders.length} Ready
                  </Text>
                </View>
              </View>

              {/* Search Pending Work Orders */}
              <View className="flex-row items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 mb-2">
                <Ionicons name="search" size={14} color="#64748b" />
                <TextInput
                  placeholder="Search work order name, account #, or address..."
                  placeholderTextColor="#94a3b8"
                  value={workOrderSearch}
                  onChangeText={setWorkOrderSearch}
                  className="flex-1 ml-2 text-xs font-poppins text-[#0f172a] py-0.5"
                />
                {workOrderSearch.length > 0 && (
                  <TouchableOpacity onPress={() => setWorkOrderSearch("")}>
                    <Ionicons name="close-circle" size={14} color="#94a3b8" />
                  </TouchableOpacity>
                )}
              </View>

              {/* Work Orders List */}
              {loadingWorkOrders ? (
                <View className="py-4 items-center justify-center bg-slate-50 rounded-2xl border border-slate-200/80">
                  <ActivityIndicator size="small" color="#4d6029" />
                  <Text className="text-[11px] font-poppins text-[#64748b] mt-1.5">
                    Loading pending work orders...
                  </Text>
                </View>
              ) : (
                <View className="max-h-64 bg-slate-50/70 rounded-2xl border border-slate-200/80 p-2">
                  <ScrollView
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={true}
                    keyboardShouldPersistTaps="handled"
                  >
                    {filteredWorkOrders.map((wo, idx) => {
                      const isSelected =
                        selectedWorkOrderAcc ===
                        String(wo.accountNumber).trim();
                      const woType = (
                        wo.subscriberType ||
                        wo.category ||
                        "Residential"
                      ).toUpperCase();
                      const isCommercial = woType.includes("COMMERCIAL");

                      return (
                        <TouchableOpacity
                          key={wo.accountNumber || idx}
                          onPress={() => onSelectWorkOrder(wo)}
                          activeOpacity={0.8}
                          className={`p-2.5 rounded-xl mb-1.5 border flex-row items-center justify-between ${
                            isSelected
                              ? "bg-[#4d6029]/12 border-[#4d6029]"
                              : "bg-white border-slate-200/90"
                          }`}
                        >
                          <View className="flex-1 mr-2">
                            <View className="flex-row items-center flex-wrap">
                              <Text
                                className="text-xs font-poppins-bold text-[#0f172a] mr-1.5"
                                numberOfLines={1}
                              >
                                {wo.customerName || wo.name}
                              </Text>
                              <View
                                className={`px-1.5 py-0.2 rounded border ${
                                  isCommercial
                                    ? "bg-blue-50 border-blue-200"
                                    : "bg-emerald-50 border-emerald-200"
                                }`}
                              >
                                <Text
                                  className={`text-[8px] font-poppins-bold ${
                                    isCommercial
                                      ? "text-blue-700"
                                      : "text-emerald-700"
                                  }`}
                                >
                                  {isCommercial ? "Commercial" : "Residential"}
                                </Text>
                              </View>
                            </View>
                            <Text
                              className="text-[10px] font-poppins text-[#475569] mt-0.5"
                              numberOfLines={1}
                            >
                              WO #{wo.accountNumber} ·{" "}
                              {wo.servicePlan || wo.plan}
                            </Text>
                            {wo.address ? (
                              <Text
                                className="text-[9px] font-poppins text-[#64748b] mt-0.5"
                                numberOfLines={1}
                              >
                                {wo.address}
                              </Text>
                            ) : null}
                          </View>
                          <Ionicons
                            name={
                              isSelected
                                ? "checkmark-circle"
                                : "ellipse-outline"
                            }
                            size={18}
                            color={isSelected ? "#4d6029" : "#cbd5e1"}
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </View>
          </ScrollView>

          {/* Modal Footer Buttons */}
          <View className="flex-row pt-3.5 mt-3 border-t border-slate-100 gap-2">
            <TouchableOpacity
              onPress={onConfirmAssign}
              disabled={isSubmitting || !selectedWorkOrderAcc}
              className={`flex-1 py-3 px-2 rounded-xl items-center justify-center flex-row shadow-xs ${
                selectedWorkOrderAcc
                  ? "bg-[#4d6029] active:opacity-85"
                  : "bg-slate-300"
              }`}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Ionicons name="flash" size={15} color="#ffffff" />
                  <Text
                    className="text-white text-xs font-poppins-bold ml-1.5"
                    numberOfLines={1}
                  >
                    Assign Drop Wire & Activate P{portNumber}
                  </Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleClose}
              disabled={isSubmitting}
              className="px-4 py-3 bg-slate-100 rounded-xl items-center justify-center shrink-0"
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
