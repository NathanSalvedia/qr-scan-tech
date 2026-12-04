import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";

interface OfflineCacheBannerProps {
  lastSyncTime?: string | null;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

export function OfflineCacheBanner({
  lastSyncTime,
  onRetry,
  retrying = false,
  className = "",
}: OfflineCacheBannerProps) {
  return (
    <View
      className={`bg-amber-50 border border-amber-200/90 rounded-2xl px-3.5 py-2.5 flex-row items-center justify-between ${className}`}
    >
      <View className="flex-row items-center flex-1 mr-2.5">
        <View className="w-7 h-7 rounded-xl bg-amber-100 border border-amber-200 items-center justify-center mr-2.5 shrink-0">
          <Ionicons name="cloud-offline-outline" size={15} color="#b45309" />
        </View>
        <View className="flex-1">
          <Text className="text-[11px] font-poppins-bold text-amber-900">
            Offline Mode · Showing Cached Data
          </Text>
          <Text
            className="text-[10px] font-poppins-medium text-amber-700"
            numberOfLines={2}
          >
            {lastSyncTime && lastSyncTime !== "Never synced"
              ? `Last synced: ${lastSyncTime}`
              : "Live server unreachable — port availability may be outdated"}
          </Text>
        </View>
      </View>

      {onRetry && (
        <TouchableOpacity
          onPress={onRetry}
          disabled={retrying}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Retry syncing live server data"
          className="bg-amber-600 px-3 py-1.5 rounded-xl flex-row items-center shrink-0"
        >
          {retrying ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <>
              <Ionicons name="refresh" size={12} color="#ffffff" />
              <Text className="text-[10px] font-poppins-bold text-white ml-1">
                Retry
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}
