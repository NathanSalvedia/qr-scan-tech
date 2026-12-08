import { LocalQrCode } from "@/components/local-qr-code";
import { boxService } from "@/services/boxes";
import { settingsService } from "@/services/settings";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { DistributionBox } from "./types";
import { buildThermalStickerHtml } from "./utils";

interface QrStickerModalProps {
  box: DistributionBox | null;
  onClose: () => void;
}

export function QrStickerModal({ box, onClose }: QrStickerModalProps) {
  const [placardHeader, setPlacardHeader] = useState("MULTIFACTORS · ILIGAN");

  useEffect(() => {
    if (!box) return;
    let mounted = true;
    settingsService
      .getSystemSettings()
      .then((sys) => {
        if (mounted && sys?.placardHeader) {
          setPlacardHeader(sys.placardHeader);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [box]);

  if (!box) return null;

  const isWeb = Platform.OS === "web";

  const handlePrint = async () => {
    const currentBox = box;
    if (isWeb && typeof window !== "undefined") {
      const printWin = window.open("", "_blank", "width=480,height=560");
      if (printWin) {
        printWin.document.write(
          buildThermalStickerHtml(currentBox, placardHeader),
        );
        printWin.document.close();
      } else {
        window.print();
      }
    } else {
      Alert.alert(
        "Print Thermal Label",
        `Sending 50x50mm label for ${currentBox.code} to thermal printer.`,
      );
    }

    onClose();

    try {
      await boxService.recordDispatch(currentBox.id, "50x50mm Door Placard");
    } catch (err) {
      console.warn("Failed to record qr_dispatch:", err);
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
        <View className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-100">
          <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <Text className="text-base font-poppins-bold text-[#0f172a]">
              Thermal QR Sticker Label
            </Text>
            <TouchableOpacity
              onPress={onClose}
              className="p-1.5 rounded-full bg-slate-100"
            >
              <Ionicons name="close" size={18} color="#475569" />
            </TouchableOpacity>
          </View>

          {/* Printable Sticker Preview Card (50x50mm Format) */}
          <View className="bg-white p-5 rounded-2xl border-2 border-dashed border-slate-300 items-center mb-5">
            <View className="flex-row items-center mb-2">
              <View className="w-5 h-5 rounded bg-[#4d6029] items-center justify-center mr-1.5">
                <MaterialCommunityIcons
                  name="qrcode-scan"
                  size={12}
                  color="#ffffff"
                />
              </View>
              <Text className="text-[11px] font-poppins-bold text-[#0f172a] uppercase tracking-wider">
                {placardHeader}
              </Text>
            </View>

            {/* Real Scannable Local QR Code */}
            <View className="w-36 h-36 bg-[#f8fafc] border border-slate-200 rounded-2xl items-center justify-center p-2 mb-3 shadow-inner">
              <LocalQrCode
                value={box.qrToken || box.code}
                size={128}
                className="w-32 h-32"
              />
            </View>

            <Text className="text-lg font-poppins-bold text-[#0f172a]">
              {box.code}
            </Text>
            <Text className="text-xs font-poppins-semibold text-[#4d6029]">
              {box.category === "MAIN_BOX"
                ? "MAIN DISTRIBUTION BOX"
                : "SUB-DISTRIBUTION BOX"}
            </Text>
            <Text className="text-[11px] font-poppins text-[#64748b] text-center mt-1">
              {box.siteName}
            </Text>
            <Text className="text-[9px] font-mono text-[#94a3b8] mt-1.5">
              {box.qrToken}
            </Text>
          </View>

          {/* Action Buttons */}
          <View className="flex-row space-x-2">
            <TouchableOpacity
              onPress={handlePrint}
              className="flex-1 bg-[#4d6029] py-3 rounded-xl items-center justify-center flex-row shadow-sm mr-2"
              activeOpacity={0.85}
            >
              <Ionicons name="print-outline" size={18} color="#ffffff" />
              <Text className="text-white text-xs font-poppins-bold ml-1.5">
                Print 50x50mm
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onClose}
              className="px-4 py-3 bg-slate-100 rounded-xl items-center justify-center"
            >
              <Text className="text-[#475569] text-xs font-poppins-bold">
                Close
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
