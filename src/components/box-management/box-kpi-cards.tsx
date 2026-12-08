import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { Text, TouchableOpacity, View } from "react-native";
import { BoxKpiStats, CategoryFilter } from "./types";

interface BoxKpiCardsProps {
  stats: BoxKpiStats;
  activeFilter: CategoryFilter;
  onSelectFilter: (filter: CategoryFilter) => void;
}

export function BoxKpiCards({
  stats,
  activeFilter,
  onSelectFilter,
}: BoxKpiCardsProps) {
  return (
    <View className="flex-row flex-wrap -mx-2 mb-5">
      {/* Card 1: Total Enclosures */}
      <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
        <TouchableOpacity
          onPress={() => onSelectFilter("ALL")}
          activeOpacity={0.8}
          className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
            activeFilter === "ALL"
              ? "bg-[#4d6029]/[0.04] border-2 border-[#4d6029]"
              : "bg-white border border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-poppins-medium text-[#64748b]">
              Total Distribution Boxes
            </Text>
            <View className="w-8 h-8 rounded-xl bg-slate-100 items-center justify-center border border-slate-200/60">
              <MaterialCommunityIcons name="server" size={16} color="#475569" />
            </View>
          </View>
          <View className="flex-row items-baseline space-x-2">
            <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
              {stats.totalBoxes}
            </Text>
            <View className="bg-slate-100 px-2 py-0.5 rounded-full">
              <Text className="text-[10px] font-poppins-bold text-[#475569]">
                {stats.mainBoxesCount} Main · {stats.subBoxesCount} Sub
              </Text>
            </View>
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-poppins text-[#94a3b8]">
              Active Enclosures in Network
            </Text>
            {activeFilter === "ALL" && (
              <Text className="text-[10px] font-poppins-bold text-[#4d6029]">
                Showing All
              </Text>
            )}
          </View>
        </TouchableOpacity>
      </View>

      {/* Card 2: Tagged Boxes */}
      <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
        <TouchableOpacity
          onPress={() => onSelectFilter("ACTIVE")}
          activeOpacity={0.8}
          className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
            activeFilter === "ACTIVE"
              ? "bg-emerald-50/70 border-2 border-emerald-600"
              : "bg-white border-2 border-emerald-500/30 hover:border-emerald-500/60"
          }`}
        >
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-poppins-medium text-[#64748b]">
              Tagged Boxes
            </Text>
            <View className="w-8 h-8 rounded-xl bg-emerald-50 items-center justify-center border border-emerald-200">
              <MaterialCommunityIcons
                name="tag-check-outline"
                size={16}
                color="#059669"
              />
            </View>
          </View>
          <View className="flex-row items-baseline space-x-2">
            <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
              {stats.taggedBoxesCount}
            </Text>
            <View className="bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
              <Text className="text-[10px] font-poppins-bold text-emerald-700">
                {stats.taggedPercentage}% Verified
              </Text>
            </View>
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-poppins text-[#94a3b8]">
              {stats.taggedBoxesCount} of {stats.totalBoxes} physically tagged
            </Text>
            {activeFilter === "ACTIVE" && (
              <Text className="text-[10px] font-poppins-bold text-emerald-700">
                Filtered
              </Text>
            )}
          </View>
        </TouchableOpacity>
      </View>

      {/* Card 3: Pending QR Tags */}
      <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
        <TouchableOpacity
          onPress={() => onSelectFilter("NEEDS_TAG")}
          activeOpacity={0.8}
          className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
            activeFilter === "NEEDS_TAG"
              ? "bg-amber-50/80 border-2 border-amber-500"
              : "bg-white border-2 border-amber-500/30 hover:border-amber-500/60"
          }`}
        >
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-poppins-medium text-[#64748b]">
              Pending QR Stickers
            </Text>
            <View className="w-8 h-8 rounded-xl bg-amber-50 items-center justify-center border border-amber-200">
              <MaterialCommunityIcons
                name="qrcode-scan"
                size={16}
                color="#d97706"
              />
            </View>
          </View>
          <View className="flex-row items-baseline space-x-2">
            <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
              {stats.pendingTagCount}
            </Text>
            <View className="bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
              <Text className="text-[10px] font-poppins-bold text-amber-700">
                Needs Dispatch
              </Text>
            </View>
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-poppins text-[#94a3b8]">
              Awaiting physical QR label
            </Text>
            {activeFilter === "NEEDS_TAG" && (
              <Text className="text-[10px] font-poppins-bold text-amber-700">
                Filtered
              </Text>
            )}
          </View>
        </TouchableOpacity>
      </View>

      {/* Card 4: Hardware Alarms */}
      <View className="w-full sm:w-1/2 lg:w-1/4 px-2 mb-3">
        <TouchableOpacity
          onPress={() => onSelectFilter("ISSUE")}
          activeOpacity={0.8}
          className={`p-5 rounded-3xl shadow-sm justify-between h-32 ${
            activeFilter === "ISSUE"
              ? "bg-rose-50/80 border-2 border-rose-500"
              : "bg-white border-2 border-rose-500/30 hover:border-rose-500/60"
          }`}
        >
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-poppins-medium text-[#64748b]">
              Alarms & Faults
            </Text>
            <View className="w-8 h-8 rounded-xl bg-rose-50 items-center justify-center border border-rose-200">
              <Ionicons name="alert" size={16} color="#dc2626" />
            </View>
          </View>
          <View className="flex-row items-baseline space-x-2">
            <Text className="text-3xl font-poppins-bold text-[#0f172a] mr-2">
              {stats.issuesCount}
            </Text>
            <View className="bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
              <Text className="text-[10px] font-poppins-bold text-rose-700">
                Hardware Alarms
              </Text>
            </View>
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-poppins text-[#94a3b8]">
              {stats.issuesCount > 0
                ? `${stats.issuesCount} enclosures need inspection`
                : "All systems operational"}
            </Text>
            {activeFilter === "ISSUE" && (
              <Text className="text-[10px] font-poppins-bold text-rose-700">
                Filtered
              </Text>
            )}
          </View>
        </TouchableOpacity>
      </View>
    </View>
  );
}
