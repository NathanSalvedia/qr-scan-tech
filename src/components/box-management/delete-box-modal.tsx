import { boxService } from "@/services/boxes";
import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { DistributionBox } from "./types";

interface DeleteBoxModalProps {
  box: DistributionBox | null;
  boxes: DistributionBox[];
  onClose: () => void;
  onDeleted: (deletedBox: DistributionBox) => void;
}

export function DeleteBoxModal({
  box,
  boxes,
  onClose,
  onDeleted,
}: DeleteBoxModalProps) {
  const [deleteCodeConfirmInput, setDeleteCodeConfirmInput] = useState("");
  const [isDeletingBox, setIsDeletingBox] = useState(false);
  const [deleteBoxError, setDeleteBoxError] = useState<string | null>(null);

  const childSubBoxes = useMemo(() => {
    if (!box) return [];
    const targetCode = box.code.trim().toUpperCase();
    return boxes.filter(
      (b) =>
        b.category === "SUB_BOX" &&
        b.parentCode?.trim().toUpperCase() === targetCode,
    );
  }, [box, boxes]);

  if (!box) return null;

  const assignedClientsCount = box.clients.length;
  const requiresCodeConfirmation =
    assignedClientsCount > 0 || childSubBoxes.length > 0;
  const isCodeConfirmed =
    !requiresCodeConfirmation ||
    deleteCodeConfirmInput.trim().toUpperCase() ===
      box.code.trim().toUpperCase();

  const handleClose = () => {
    if (isDeletingBox) return;
    onClose();
  };

  const handleConfirmDelete = async () => {
    if (isDeletingBox) return;
    if (
      requiresCodeConfirmation &&
      deleteCodeConfirmInput.trim().toUpperCase() !==
        box.code.trim().toUpperCase()
    ) {
      setDeleteBoxError(
        `Type "${box.code}" exactly to confirm deleting this active box.`,
      );
      return;
    }

    setIsDeletingBox(true);
    setDeleteBoxError(null);

    try {
      const res = await boxService.delete(box.id);
      if (res.success) {
        onDeleted(box);
      } else {
        setDeleteBoxError(res.message || "Failed to delete distribution box.");
      }
    } catch (err: any) {
      setDeleteBoxError(err?.message || "Failed to delete distribution box.");
    } finally {
      setIsDeletingBox(false);
    }
  };

  return (
    <Modal
      visible={Boolean(box)}
      transparent
      animationType="fade"
      statusBarTranslucent={true}
      onRequestClose={handleClose}
    >
      <View className="flex-1 bg-black/60 items-center justify-center p-4">
        <View className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200/80 overflow-hidden">
          {/* Header */}
          <View className="px-6 py-4 border-b border-slate-100 flex-row items-center justify-between bg-rose-50/40">
            <View className="flex-row items-center flex-1 mr-2">
              <View className="w-9 h-9 rounded-xl bg-rose-100 border border-rose-200 items-center justify-center mr-3">
                <Ionicons name="warning-outline" size={19} color="#dc2626" />
              </View>
              <View className="flex-1">
                <Text className="text-sm font-poppins-bold text-[#0f172a]">
                  Delete Distribution Box
                </Text>
                <Text className="text-[11px] font-poppins text-[#64748b]">
                  This action permanently removes the enclosure record.
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              disabled={isDeletingBox}
              className="p-1.5 rounded-full bg-white border border-slate-200"
            >
              <Ionicons name="close" size={16} color="#475569" />
            </TouchableOpacity>
          </View>

          {/* Body */}
          <View className="p-6">
            {/* Target Box Card */}
            <View className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 mb-4">
              <View className="flex-row items-center justify-between mb-1">
                <Text className="text-sm font-poppins-bold text-[#0f172a]">
                  {box.code}
                </Text>
                <View className="px-2 py-0.5 rounded-md bg-slate-200/70">
                  <Text className="text-[10px] font-poppins-bold text-[#475569]">
                    {box.category === "MAIN_BOX" ? "Main Feeder" : "Sub-Box"}
                  </Text>
                </View>
              </View>
              <Text className="text-xs font-poppins-semibold text-[#334155]">
                {box.siteName}
              </Text>
              <Text
                className="text-[11px] font-poppins text-[#64748b] mt-0.5"
                numberOfLines={2}
              >
                {box.address}
              </Text>
            </View>

            {/* Impact Warnings */}
            <View className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 mb-4">
              <Text className="text-[11px] font-poppins-bold text-amber-900 mb-1.5">
                What will happen on deletion:
              </Text>
              {assignedClientsCount > 0 && (
                <Text className="text-[11px] font-poppins text-amber-800 mb-1">
                  •{" "}
                  <Text className="font-poppins-bold">
                    {assignedClientsCount} assigned subscriber
                    {assignedClientsCount === 1 ? "" : "s"}
                  </Text>{" "}
                  will be disconnected and returned to Pending Provisioning.
                </Text>
              )}
              {childSubBoxes.length > 0 && (
                <Text className="text-[11px] font-poppins text-amber-800 mb-1">
                  •{" "}
                  <Text className="font-poppins-bold">
                    {childSubBoxes.length} child sub-box
                    {childSubBoxes.length === 1 ? "" : "es"}
                  </Text>{" "}
                  (
                  {childSubBoxes
                    .slice(0, 3)
                    .map((c) => c.code)
                    .join(", ")}
                  {childSubBoxes.length > 3 ? ", ..." : ""}) will have their
                  Feeder Parent cleared.
                </Text>
              )}
              <Text className="text-[11px] font-poppins text-amber-800">
                • Associated scan audit logs, equipment assignments, and QR
                dispatch history will be permanently removed.
              </Text>
            </View>

            {/* Type-to-confirm safeguard when active subscribers or child boxes exist */}
            {requiresCodeConfirmation && (
              <View className="mb-4">
                <Text className="text-xs font-poppins-semibold text-[#334155] mb-1.5">
                  Type{" "}
                  <Text className="font-mono font-poppins-bold text-rose-700">
                    {box.code}
                  </Text>{" "}
                  to confirm deletion:
                </Text>
                <TextInput
                  value={deleteCodeConfirmInput}
                  onChangeText={(val) => {
                    setDeleteCodeConfirmInput(val);
                    if (deleteBoxError) setDeleteBoxError(null);
                  }}
                  autoCapitalize="characters"
                  placeholder={box.code}
                  placeholderTextColor="#94a3b8"
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-poppins-bold text-[#0f172a]"
                />
              </View>
            )}

            {deleteBoxError && (
              <View className="mb-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex-row items-center">
                <Ionicons name="alert-circle" size={14} color="#dc2626" />
                <Text className="text-[11px] font-poppins-medium text-rose-700 ml-1.5 flex-1">
                  {deleteBoxError}
                </Text>
              </View>
            )}

            {/* Action Buttons */}
            <View className="flex-row items-center justify-between gap-2.5">
              <TouchableOpacity
                onPress={handleClose}
                disabled={isDeletingBox}
                className="px-4 py-2.5 bg-slate-100 rounded-xl items-center justify-center"
              >
                <Text className="text-xs font-poppins-bold text-[#475569]">
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleConfirmDelete}
                disabled={isDeletingBox || !isCodeConfirmed}
                className={`flex-1 py-2.5 px-4 rounded-xl flex-row items-center justify-center ${
                  isDeletingBox || !isCodeConfirmed
                    ? "bg-rose-300"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
                activeOpacity={0.85}
              >
                {isDeletingBox ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Ionicons name="trash-outline" size={15} color="#ffffff" />
                )}
                <Text className="text-xs font-poppins-bold text-white ml-1.5">
                  {isDeletingBox ? "Deleting..." : "Delete Box"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
