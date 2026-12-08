import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import type { ClientConnectionItem } from "./types";

interface PortInspectorModalProps {
  visible: boolean;
  boxCode: string;
  portNumber: number | null;
  client: ClientConnectionItem | null;
  isSubmitting: boolean;
  feedbackBanner?: { message: string; type: "success" | "error" } | null;
  onDismissFeedback?: () => void;
  onToggleStatus: () => void;
  onConfirmRelease: () => Promise<void> | void;
  onClose: () => void;
}

export function PortInspectorModal({
  visible,
  boxCode,
  portNumber,
  client,
  isSubmitting,
  feedbackBanner,
  onDismissFeedback,
  onToggleStatus,
  onConfirmRelease,
  onClose,
}: PortInspectorModalProps) {
  const [showConfirmRelease, setShowConfirmRelease] = useState(false);

  if (!visible || portNumber === null || !client) {
    return null;
  }

  const handleClose = () => {
    setShowConfirmRelease(false);
    onClose();
  };

  const handleReleasePress = async () => {
    try {
      await onConfirmRelease();
    } finally {
      setShowConfirmRelease(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View className="flex-1 bg-black/75 items-center justify-center p-4">
        <View className="bg-white rounded-3xl p-5 max-w-md w-full max-h-[88%] shadow-2xl border border-slate-100">
          {/* Header */}
          <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-3 shrink-0">
            <View className="flex-row items-center flex-1 mr-2">
              <View
                className={`w-10 h-10 rounded-2xl items-center justify-center mr-3 shrink-0 ${
                  client.status === "DISCONNECTED"
                    ? "bg-amber-600"
                    : "bg-[#4d6029]"
                }`}
              >
                <Text className="text-xs font-poppins-bold text-white">
                  P{portNumber}
                </Text>
              </View>
              <View className="flex-1">
                <Text
                  className="text-base font-poppins-bold text-[#0f172a]"
                  numberOfLines={1}
                >
                  Port P{portNumber} · Occupied
                </Text>
                <Text
                  className="text-[11px] font-poppins text-[#64748b]"
                  numberOfLines={1}
                >
                  {boxCode} · Active Drop Cable Assignment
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

          {feedbackBanner && (
            <View
              className={`mb-3 px-3.5 py-2.5 rounded-2xl flex-row items-center justify-between border ${
                feedbackBanner.type === "error"
                  ? "bg-rose-50 border-rose-200"
                  : "bg-emerald-50 border-emerald-200"
              }`}
            >
              <View className="flex-row items-center flex-1 mr-2">
                <Ionicons
                  name={
                    feedbackBanner.type === "error"
                      ? "alert-circle"
                      : "checkmark-circle"
                  }
                  size={16}
                  color={feedbackBanner.type === "error" ? "#dc2626" : "#059669"}
                />
                <Text
                  className={`text-[11px] font-poppins-semibold ml-2 flex-1 ${
                    feedbackBanner.type === "error"
                      ? "text-rose-800"
                      : "text-emerald-800"
                  }`}
                >
                  {feedbackBanner.message}
                </Text>
              </View>
              {onDismissFeedback && (
                <TouchableOpacity onPress={onDismissFeedback}>
                  <Ionicons
                    name="close"
                    size={15}
                    color={feedbackBanner.type === "error" ? "#dc2626" : "#059669"}
                  />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Modal Body ScrollView */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Subscriber Details Card */}
            <View className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 mb-4 space-y-2.5">
              <View className="flex-row items-center justify-between">
                <Text className="text-[11px] font-poppins text-[#64748b]">
                  Port Status
                </Text>
                <View
                  className={`px-2.5 py-0.5 rounded-lg border flex-row items-center ${
                    client.status === "DISCONNECTED"
                      ? "bg-amber-100 border-amber-300"
                      : "bg-[#AEAC78]/30 border-[#AEAC78]/90"
                  }`}
                >
                  <View
                    className={`w-1.5 h-1.5 rounded-full mr-1.5 ${
                      client.status === "DISCONNECTED"
                        ? "bg-amber-600"
                        : "bg-[#4d6029]"
                    }`}
                  />
                  <Text
                    className={`text-[10px] font-poppins-bold ${
                      client.status === "DISCONNECTED"
                        ? "text-amber-800"
                        : "text-[#2d3416]"
                    }`}
                  >
                    {client.status || "CONNECTED"}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center justify-between pt-2 border-t border-slate-200/60">
                <Text className="text-[11px] font-poppins text-[#64748b]">
                  Subscriber Name
                </Text>
                <Text
                  className="text-xs font-poppins-bold text-[#0f172a] max-w-[60%] text-right"
                  numberOfLines={1}
                >
                  {client.name}
                </Text>
              </View>

              <View className="flex-row items-center justify-between pt-2 border-t border-slate-200/60">
                <Text className="text-[11px] font-poppins text-[#64748b]">
                  Account Number
                </Text>
                <Text className="text-xs font-mono font-bold text-[#0f172a]">
                  {client.accountNumber}
                </Text>
              </View>

              <View className="flex-row items-center justify-between pt-2 border-t border-slate-200/60">
                <Text className="text-[11px] font-poppins text-[#64748b]">
                  Classification
                </Text>
                <Text className="text-xs font-poppins-semibold text-[#334155]">
                  {client.clientType || "Residential"}
                </Text>
              </View>

              <View className="flex-row items-center justify-between pt-2 border-t border-slate-200/60">
                <Text className="text-[11px] font-poppins text-[#64748b]">
                  Fiber Service Plan
                </Text>
                <Text className="text-xs font-poppins-bold text-[#4d6029]">
                  {client.plan || "100 Mbps Fiber Plan"}
                </Text>
              </View>
            </View>

            {/* Port Lock Notice */}
            <View className="bg-[#AEAC78]/20 border border-[#AEAC78]/60 rounded-2xl p-3 mb-4 flex-row items-center">
              <Ionicons name="lock-closed" size={16} color="#4d6029" />
              <Text className="text-[10px] font-poppins text-[#2d3416] ml-2 flex-1">
                Port P{portNumber} is locked to prevent duplicate field
                drop-wire patching.
              </Text>
            </View>

            {showConfirmRelease ? (
              <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 mb-2">
                <Text className="text-xs font-poppins-bold text-rose-900 mb-1">
                  Disconnect & Release Port P{portNumber}?
                </Text>
                <Text className="text-[11px] font-poppins text-rose-700 mb-3">
                  This will unassign {client.name} from Port P{portNumber} and
                  make the port available again.
                </Text>
                <View className="flex-row gap-2">
                  <TouchableOpacity
                    onPress={() => setShowConfirmRelease(false)}
                    disabled={isSubmitting}
                    className="flex-1 py-2.5 bg-white border border-slate-200 rounded-xl items-center"
                  >
                    <Text className="text-xs font-poppins-bold text-[#475569]">
                      Keep Assigned
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleReleasePress}
                    disabled={isSubmitting}
                    className="flex-1 py-2.5 bg-rose-600 rounded-xl items-center justify-center flex-row"
                  >
                    {isSubmitting ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text className="text-xs font-poppins-bold text-white">
                        Confirm Release
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View className="gap-2">
                <View className="flex-row gap-2">
                  <TouchableOpacity
                    onPress={onToggleStatus}
                    disabled={isSubmitting}
                    className="flex-1 py-2.5 bg-slate-100 border border-slate-200 rounded-xl items-center justify-center flex-row"
                  >
                    <Ionicons
                      name={
                        client.status === "DISCONNECTED"
                          ? "flash-outline"
                          : "pause-circle-outline"
                      }
                      size={15}
                      color="#334155"
                    />
                    <Text className="text-xs font-poppins-bold text-[#334155] ml-1.5">
                      {client.status === "DISCONNECTED"
                        ? "Reconnect Port"
                        : "Suspend Port"}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setShowConfirmRelease(true)}
                    disabled={isSubmitting}
                    className="flex-1 py-2.5 bg-rose-50 border border-rose-200 rounded-xl items-center justify-center flex-row"
                  >
                    <Ionicons name="unlink-outline" size={15} color="#dc2626" />
                    <Text className="text-xs font-poppins-bold text-rose-700 ml-1.5">
                      Release Port
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  onPress={handleClose}
                  className="w-full py-2.5 bg-[#4d6029] rounded-xl items-center justify-center mt-1"
                >
                  <Text className="text-xs font-poppins-bold text-white">
                    Done
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
