import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

const ISSUE_OPTIONS = [
  {
    id: "Cable Damage / Cut",
    icon: "flash-outline",
    label: "Cable Cut / Damage",
  },
  {
    id: "Defective Port / Splitter",
    icon: "hardware-chip-outline",
    label: "Defective Splitter / Port",
  },
  {
    id: "Broken Lock / Door",
    icon: "lock-open-outline",
    label: "Broken Lock / Door",
  },
  {
    id: "Water / Weather Damage",
    icon: "rainy-outline",
    label: "Water / Weather Damage",
  },
  {
    id: "Others",
    icon: "alert-circle-outline",
    label: "Others (Please Specify)",
  },
] as const;

interface FieldAuditModalProps {
  visible: boolean;
  boxCode: string;
  currentBoxStatus: string;
  auditStatus: string;
  padlockVerified: boolean;
  selectedIssueType: string;
  customIssueType: string;
  auditNotes: string;
  evidencePhoto: string | null;
  isCapturingPhoto: boolean;
  isSubmitting: boolean;
  feedbackBanner?: { message: string; type: "success" | "error" } | null;
  onDismissFeedback?: () => void;
  onTogglePadlock: () => void;
  onSelectStatus: (status: "ACTIVE" | "NEEDS_TAG" | "ISSUE") => void;
  onSelectIssueType: (issueId: string) => void;
  onChangeCustomIssueType: (value: string) => void;
  onChangeAuditNotes: (value: string) => void;
  onRemovePhoto: () => void;
  onTakePhoto: () => void;
  onPickFromGallery: () => void;
  onSubmit: () => Promise<void> | void;
  onClose: () => void;
}

export function FieldAuditModal({
  visible,
  boxCode,
  currentBoxStatus,
  auditStatus,
  padlockVerified,
  selectedIssueType,
  customIssueType,
  auditNotes,
  evidencePhoto,
  isCapturingPhoto,
  isSubmitting,
  feedbackBanner,
  onDismissFeedback,
  onTogglePadlock,
  onSelectStatus,
  onSelectIssueType,
  onChangeCustomIssueType,
  onChangeAuditNotes,
  onRemovePhoto,
  onTakePhoto,
  onPickFromGallery,
  onSubmit,
  onClose,
}: FieldAuditModalProps) {
  const [showConfirmSubmit, setShowConfirmSubmit] = useState(false);

  if (!visible) {
    return null;
  }

  const handleClose = () => {
    setShowConfirmSubmit(false);
    onClose();
  };

  const handleConfirmSubmit = async () => {
    try {
      await onSubmit();
    } finally {
      setShowConfirmSubmit(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => {
        if (showConfirmSubmit) {
          setShowConfirmSubmit(false);
        } else {
          handleClose();
        }
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1 bg-black/75 items-center justify-center p-4 relative"
      >
        <View className="bg-white rounded-3xl p-5 max-w-lg w-full max-h-[88%] shadow-2xl border border-slate-100">
          {/* Modal Header */}
          <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-3 shrink-0">
            <View className="flex-row items-center">
              <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-2.5">
                <Ionicons name="shield-checkmark" size={18} color="#4d6029" />
              </View>
              <Text className="text-base font-poppins-bold text-[#0f172a]">
                Inspect {boxCode}
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              className="p-1.5 rounded-full bg-slate-100 active:opacity-70"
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

          {/* Modal Body */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Physical Padlock Verification Toggle */}
            <TouchableOpacity
              onPress={onTogglePadlock}
              style={{
                padding: 14,
                borderRadius: 16,
                borderWidth: 1,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 12,
                backgroundColor: padlockVerified
                  ? "rgba(174, 172, 120, 0.2)"
                  : "rgba(255, 241, 242, 0.9)",
                borderColor: padlockVerified
                  ? "rgba(174, 172, 120, 0.7)"
                  : "#fecdd3",
              }}
              activeOpacity={0.8}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flex: 1,
                  marginRight: 8,
                }}
              >
                <Ionicons
                  name={padlockVerified ? "lock-closed" : "lock-open"}
                  size={18}
                  color={padlockVerified ? "#4d6029" : "#dc2626"}
                />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 12,
                      fontFamily: "Poppins_700Bold",
                      color: "#0f172a",
                    }}
                  >
                    Cabinet Padlock & Seal
                  </Text>
                  <Text
                    style={{
                      fontSize: 10,
                      fontFamily: "Poppins_400Regular",
                      color: "#64748b",
                    }}
                  >
                    {padlockVerified
                      ? "Physical lock latched and intact"
                      : "Lock unlatched or seal broken"}
                  </Text>
                </View>
              </View>
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                  borderRadius: 8,
                  borderWidth: 1,
                  backgroundColor: padlockVerified
                    ? "rgba(174, 172, 120, 0.3)"
                    : "#ffe4e6",
                  borderColor: padlockVerified
                    ? "rgba(174, 172, 120, 0.8)"
                    : "#fca5a5",
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontFamily: "Poppins_700Bold",
                    color: padlockVerified ? "#4d6029" : "#9f1239",
                  }}
                >
                  {padlockVerified ? "VERIFIED" : "ISSUE"}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Status Selection */}
            <View style={{ marginBottom: 12 }}>
              <Text
                style={{
                  fontSize: 12,
                  fontFamily: "Poppins_600SemiBold",
                  color: "#475569",
                  marginBottom: 6,
                }}
              >
                Box Operational Status:
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(["ACTIVE", "NEEDS_TAG", "ISSUE"] as const).map((st) => {
                  const isSelected = auditStatus === st;
                  const activeBg =
                    st === "ACTIVE"
                      ? "#4d6029"
                      : st === "NEEDS_TAG"
                        ? "#d97706"
                        : "#dc2626";
                  const activeBorder =
                    st === "ACTIVE"
                      ? "#3e4e20"
                      : st === "NEEDS_TAG"
                        ? "#b45309"
                        : "#b91c1c";

                  return (
                    <TouchableOpacity
                      key={st}
                      onPress={() => onSelectStatus(st)}
                      style={{
                        flex: 1,
                        paddingVertical: 8,
                        borderRadius: 12,
                        alignItems: "center",
                        borderWidth: 1,
                        backgroundColor: isSelected ? activeBg : "#f1f5f9",
                        borderColor: isSelected ? activeBorder : "#e2e8f0",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          fontFamily: "Poppins_700Bold",
                          color: isSelected ? "#ffffff" : "#475569",
                        }}
                      >
                        {st === "ACTIVE"
                          ? "Active"
                          : st === "NEEDS_TAG"
                            ? "Needs Tag"
                            : "Issue"}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Hardware Issue Selection Chips or Operational Confirmation */}
            {auditStatus === "ISSUE" ? (
              <View
                style={{
                  marginBottom: 12,
                  backgroundColor: "rgba(255, 241, 242, 0.7)",
                  borderColor: "rgba(254, 205, 211, 0.9)",
                  borderWidth: 1,
                  borderRadius: 16,
                  padding: 12,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontFamily: "Poppins_700Bold",
                    color: "#881337",
                    marginBottom: 8,
                  }}
                >
                  Select Problem Type:
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                  }}
                >
                  {ISSUE_OPTIONS.map((issue) => {
                    const isSelected = selectedIssueType === issue.id;
                    return (
                      <TouchableOpacity
                        key={issue.id}
                        onPress={() => onSelectIssueType(issue.id)}
                        activeOpacity={0.8}
                        style={{
                          width: issue.id === "Others" ? "100%" : "48.5%",
                          marginBottom: 8,
                          paddingVertical: 8,
                          paddingHorizontal: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          flexDirection: "row",
                          alignItems: "center",
                          minHeight: 44,
                          backgroundColor: isSelected ? "#dc2626" : "#ffffff",
                          borderColor: isSelected ? "#b91c1c" : "#fecdd3",
                        }}
                      >
                        <Ionicons
                          name={issue.icon as any}
                          size={14}
                          color={isSelected ? "#ffffff" : "#dc2626"}
                          style={{ marginRight: 6 }}
                        />
                        <Text
                          numberOfLines={2}
                          style={{
                            fontSize: 10,
                            lineHeight: 13,
                            fontFamily: "Poppins_700Bold",
                            flex: 1,
                            color: isSelected ? "#ffffff" : "#881337",
                          }}
                        >
                          {issue.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Dedicated input when Others is selected */}
                {selectedIssueType === "Others" && (
                  <View style={{ marginTop: 2, marginBottom: 2 }}>
                    <Text
                      style={{
                        fontSize: 10,
                        fontFamily: "Poppins_700Bold",
                        color: "#881337",
                        marginBottom: 4,
                      }}
                    >
                      Please Specify Problem Type:
                    </Text>
                    <TextInput
                      placeholder="e.g. Broken bracket, hinge damage, rodent bite..."
                      placeholderTextColor="#fda4af"
                      value={customIssueType}
                      onChangeText={onChangeCustomIssueType}
                      style={{
                        backgroundColor: "#ffffff",
                        borderWidth: 1.5,
                        borderColor: "#f43f5e",
                        borderRadius: 12,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        fontSize: 11,
                        fontFamily: "Poppins_500Medium",
                        color: "#881337",
                      }}
                    />
                  </View>
                )}
              </View>
            ) : auditStatus === "NEEDS_TAG" ? (
              <View
                style={{
                  marginBottom: 12,
                  backgroundColor: "#fffbeb",
                  borderColor: "#fcd34d",
                  borderWidth: 1,
                  borderRadius: 16,
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <Ionicons name="pricetag-outline" size={18} color="#d97706" />
                <Text
                  style={{
                    fontSize: 11,
                    fontFamily: "Poppins_400Regular",
                    color: "#92400e",
                    marginLeft: 8,
                    flex: 1,
                  }}
                >
                  This enclosure will be marked as Pending QR Tagging until a replacement physical placard is affixed on-site.
                </Text>
              </View>
            ) : (
              <View
                style={{
                  marginBottom: 12,
                  backgroundColor: "rgba(174, 172, 120, 0.2)",
                  borderColor: "rgba(174, 172, 120, 0.7)",
                  borderWidth: 1,
                  borderRadius: 16,
                  padding: 12,
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <Ionicons name="checkmark-circle" size={18} color="#4d6029" />
                <Text
                  style={{
                    fontSize: 11,
                    fontFamily: "Poppins_400Regular",
                    color: "#4d6029",
                    marginLeft: 8,
                    flex: 1,
                  }}
                >
                  {currentBoxStatus === "ISSUE" && auditStatus === "ACTIVE"
                    ? "Hardware maintenance completed. Enclosure & optical ports restored to nominal state."
                    : "All optical ports, enclosure, and hardware verified operational on-site."}
                </Text>
              </View>
            )}

            {/* Audit Notes Input */}
            <View>
              <Text
                style={{
                  fontSize: 12,
                  fontFamily: "Poppins_600SemiBold",
                  color: "#475569",
                  marginBottom: 4,
                }}
              >
                Field Inspection Notes:
              </Text>
              <TextInput
                placeholder={
                  auditStatus === "ISSUE"
                    ? "Describe specific damage (e.g. Port 4 connector cracked)..."
                    : currentBoxStatus === "ISSUE" && auditStatus === "ACTIVE"
                      ? "Describe corrective maintenance performed (e.g. Replaced defective splitter)..."
                      : "Optional notes on cabinet condition, maintenance performed..."
                }
                placeholderTextColor="#94a3b8"
                value={auditNotes}
                onChangeText={onChangeAuditNotes}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                style={{
                  backgroundColor: "#f8fafc",
                  borderWidth: 1,
                  borderColor: "#e2e8f0",
                  borderRadius: 16,
                  padding: 12,
                  fontSize: 12,
                  fontFamily: "Poppins_400Regular",
                  color: "#0f172a",
                  height: 80,
                }}
              />
            </View>

            {/* Photo Evidence Attachment Section */}
            <View className="mt-3.5">
              <View className="flex-row items-center justify-between mb-1.5">
                <Text
                  style={{
                    fontSize: 12,
                    fontFamily: "Poppins_600SemiBold",
                    color: "#475569",
                  }}
                >
                  Photo Evidence{" "}
                  {auditStatus === "ISSUE" ? "(Damage Proof)" : "(Optional)"}:
                </Text>
                {evidencePhoto && (
                  <TouchableOpacity
                    onPress={onRemovePhoto}
                    className="flex-row items-center py-0.5 px-2 rounded-md bg-rose-50"
                  >
                    <Ionicons name="trash-outline" size={12} color="#dc2626" />
                    <Text className="text-[10px] font-poppins-semibold text-rose-600 ml-1">
                      Remove
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {evidencePhoto ? (
                <View className="bg-slate-50 border border-slate-200 rounded-2xl p-2.5">
                  <View className="relative rounded-xl overflow-hidden mb-2 bg-slate-900 border border-slate-200">
                    <Image
                      source={{ uri: evidencePhoto }}
                      style={{ width: "100%", height: 160 }}
                      resizeMode="cover"
                    />
                    <View className="absolute top-2 left-2 bg-black/60 px-2 py-0.5 rounded-full flex-row items-center">
                      <Ionicons
                        name="checkmark-circle"
                        size={12}
                        color="#84cc16"
                      />
                      <Text className="text-[10px] font-poppins-bold text-white ml-1">
                        Proof Attached
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row gap-2">
                    <TouchableOpacity
                      onPress={onTakePhoto}
                      disabled={isCapturingPhoto}
                      className="flex-1 py-2 px-3 bg-white border border-slate-200 rounded-xl flex-row items-center justify-center active:bg-slate-50 shadow-xs"
                    >
                      <Ionicons name="camera" size={14} color="#4d6029" />
                      <Text className="text-xs font-poppins-bold text-[#4d6029] ml-1.5">
                        Retake Photo
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={onPickFromGallery}
                      disabled={isCapturingPhoto}
                      className="flex-1 py-2 px-3 bg-white border border-slate-200 rounded-xl flex-row items-center justify-center active:bg-slate-50 shadow-xs"
                    >
                      <Ionicons
                        name="images-outline"
                        size={14}
                        color="#64748b"
                      />
                      <Text className="text-xs font-poppins-bold text-slate-700 ml-1.5">
                        Gallery
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View className="border border-dashed border-slate-300 rounded-2xl p-3 bg-slate-50/70">
                  <Text className="text-[11px] font-poppins text-slate-500 mb-2.5 text-center">
                    Attach visual proof of physical defect, broken hardware, or
                    maintenance work.
                  </Text>
                  <View className="flex-row gap-2">
                    <TouchableOpacity
                      onPress={onTakePhoto}
                      disabled={isCapturingPhoto}
                      className="flex-1 py-2.5 bg-[#4d6029]/10 border border-[#4d6029]/25 rounded-xl flex-row items-center justify-center active:bg-[#4d6029]/20"
                      activeOpacity={0.8}
                    >
                      {isCapturingPhoto ? (
                        <ActivityIndicator size="small" color="#4d6029" />
                      ) : (
                        <>
                          <Ionicons name="camera" size={16} color="#4d6029" />
                          <Text className="text-xs font-poppins-bold text-[#4d6029] ml-1.5">
                            Take Photo
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={onPickFromGallery}
                      disabled={isCapturingPhoto}
                      className="flex-1 py-2.5 bg-white border border-slate-200 rounded-xl flex-row items-center justify-center active:bg-slate-100"
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="images-outline"
                        size={16}
                        color="#475569"
                      />
                      <Text className="text-xs font-poppins-bold text-slate-700 ml-1.5">
                        Upload Gallery
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </ScrollView>

          {/* Submit / Cancel Buttons */}
          <View className="flex-row pt-3 mt-2 border-t border-slate-100 gap-2 shrink-0">
            <TouchableOpacity
              onPress={() => setShowConfirmSubmit(true)}
              disabled={isSubmitting}
              className="flex-1 bg-[#4d6029] py-3 rounded-xl items-center justify-center flex-row shadow-xs active:opacity-85"
            >
              <Ionicons name="checkmark-circle" size={16} color="#ffffff" />
              <Text className="text-white text-xs font-poppins-bold ml-1.5">
                Submit Inspection Report
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleClose}
              disabled={isSubmitting}
              className="px-4 py-3 bg-slate-100 rounded-xl items-center justify-center"
            >
              <Text className="text-[#475569] text-xs font-poppins-bold">
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Submit Confirmation Overlay */}
        {showConfirmSubmit && (
          <View className="absolute inset-0 bg-black/60 items-center justify-center p-4 z-50">
            <View className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-100 items-center">
              {/* Status Badge Icon */}
              <View
                className={`w-14 h-14 rounded-2xl items-center justify-center mb-3.5 border ${
                  auditStatus === "ISSUE"
                    ? "bg-rose-50 border-rose-200"
                    : auditStatus === "NEEDS_TAG"
                      ? "bg-amber-50 border-amber-200"
                      : "bg-[#AEAC78]/25 border-[#AEAC78]/70"
                }`}
              >
                <Ionicons
                  name={
                    auditStatus === "ISSUE"
                      ? "alert-circle"
                      : auditStatus === "NEEDS_TAG"
                        ? "pricetag"
                        : "shield-checkmark"
                  }
                  size={28}
                  color={
                    auditStatus === "ISSUE"
                      ? "#dc2626"
                      : auditStatus === "NEEDS_TAG"
                        ? "#d97706"
                        : "#4d6029"
                  }
                />
              </View>

              {/* Header Title & Subtitle */}
              <Text className="text-base font-poppins-bold text-[#0f172a] text-center">
                Submit Field Inspection
              </Text>
              <Text className="text-xs font-poppins text-[#64748b] text-center mt-1 mb-4 leading-relaxed">
                Confirm inspection submission for{" "}
                <Text className="font-mono font-bold text-[#0f172a]">
                  {boxCode}
                </Text>
                ?
              </Text>

              {/* Summary Card */}
              <View className="w-full bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 mb-5 space-y-2.5">
                {/* Status */}
                <View className="flex-row items-center justify-between">
                  <Text className="text-[11px] font-poppins-medium text-[#64748b]">
                    Reported Status:
                  </Text>
                  <View
                    className={`px-2 py-0.5 rounded-lg border ${
                      auditStatus === "ACTIVE"
                        ? "bg-[#AEAC78]/30 border-[#AEAC78]/80"
                        : auditStatus === "NEEDS_TAG"
                          ? "bg-amber-100 border-amber-300"
                          : "bg-rose-100 border-rose-300"
                    }`}
                  >
                    <Text
                      className={`text-[10px] font-poppins-bold ${
                        auditStatus === "ACTIVE"
                          ? "text-[#4d6029]"
                          : auditStatus === "NEEDS_TAG"
                            ? "text-amber-800"
                            : "text-rose-800"
                      }`}
                    >
                      {auditStatus === "ACTIVE"
                        ? "Active & Verified"
                        : auditStatus === "NEEDS_TAG"
                          ? "Needs Tag"
                          : "Issue Reported"}
                    </Text>
                  </View>
                </View>

                {/* Problem Type if ISSUE */}
                {auditStatus === "ISSUE" && (
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-poppins-medium text-[#64748b]">
                      Problem Type:
                    </Text>
                    <Text
                      className="text-[11px] font-poppins-bold text-rose-700 max-w-[55%] text-right"
                      numberOfLines={1}
                    >
                      {selectedIssueType === "Others" && customIssueType.trim()
                        ? customIssueType.trim()
                        : selectedIssueType}
                    </Text>
                  </View>
                )}

                {/* Padlock */}
                <View className="flex-row items-center justify-between">
                  <Text className="text-[11px] font-poppins-medium text-[#64748b]">
                    Cabinet Padlock:
                  </Text>
                  <View className="flex-row items-center">
                    <Ionicons
                      name={
                        padlockVerified ? "checkmark-circle" : "close-circle"
                      }
                      size={13}
                      color={padlockVerified ? "#4d6029" : "#dc2626"}
                      style={{ marginRight: 3 }}
                    />
                    <Text
                      className={`text-[11px] font-poppins-bold ${
                        padlockVerified ? "text-[#4d6029]" : "text-rose-700"
                      }`}
                    >
                      {padlockVerified
                        ? "Verified Intact"
                        : "Unlatched / Broken"}
                    </Text>
                  </View>
                </View>

                {/* Notes preview if entered */}
                {auditNotes.trim().length > 0 && (
                  <View className="pt-2 border-t border-slate-200/60">
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mb-0.5">
                      Inspection Notes:
                    </Text>
                    <Text
                      numberOfLines={2}
                      className="text-[11px] font-poppins text-[#334155] italic bg-white p-2 rounded-xl border border-slate-200/60"
                    >
                      &ldquo;{auditNotes.trim()}&rdquo;
                    </Text>
                  </View>
                )}

                {/* Photo Evidence Preview */}
                {evidencePhoto && (
                  <View className="pt-2 border-t border-slate-200/60 flex-row items-center justify-between">
                    <View className="flex-row items-center">
                      <Ionicons name="camera" size={14} color="#4d6029" />
                      <Text className="text-[10px] font-poppins-semibold text-slate-600 ml-1.5">
                        Photo Evidence:
                      </Text>
                    </View>
                    <Image
                      source={{ uri: evidencePhoto }}
                      style={{ width: 36, height: 36, borderRadius: 8 }}
                      resizeMode="cover"
                    />
                  </View>
                )}
              </View>

              {/* Actions */}
              <View className="flex-row gap-2.5 w-full">
                <TouchableOpacity
                  onPress={() => setShowConfirmSubmit(false)}
                  disabled={isSubmitting}
                  className="flex-1 bg-slate-100 py-3 rounded-xl items-center justify-center active:opacity-80"
                >
                  <Text className="text-xs font-poppins-bold text-[#475569]">
                    Cancel
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleConfirmSubmit}
                  disabled={isSubmitting}
                  className={`flex-1 py-3 rounded-xl items-center justify-center flex-row shadow-sm active:opacity-90 ${
                    auditStatus === "ISSUE" ? "bg-rose-600" : "bg-[#4d6029]"
                  }`}
                >
                  {isSubmitting ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Ionicons
                        name="checkmark-circle"
                        size={16}
                        color="#ffffff"
                      />
                      <Text className="text-white text-xs font-poppins-bold ml-1.5">
                        Submit
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}
