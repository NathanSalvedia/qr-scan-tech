import { authService } from "@/services/auth";
import { useAuth } from "@/services/auth-state";
import { boxService } from "@/services/boxes";
import { BeepSoundStyle, settingsService } from "@/services/settings";
import { BEEP_SOUND_OPTIONS } from "@/services/sound";
import { subscriberService } from "@/services/subscribers";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function UserProfileScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const isMountedRef = useRef(true);
  const syncToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (syncToastTimerRef.current) {
        clearTimeout(syncToastTimerRef.current);
      }
    };
  }, []);

  // Dynamic Technician Profile Details
  const initials = useMemo(() => {
    const first = user?.firstName?.trim()?.[0] || "";
    const last = user?.lastName?.trim()?.[0] || "";
    if (first || last) return (first + last).toUpperCase();
    const parts = (user?.name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    if (parts.length === 1 && parts[0].length > 0) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return "TU";
  }, [user]);

  const fullName = useMemo(() => {
    const combined = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();
    if (combined) return combined;
    if (user?.name?.trim()) return user.name.trim();
    return "Technician";
  }, [user]);

  const email = useMemo(() => {
    return user?.email || "No email on file";
  }, [user]);

  const roleLabel = "Field Technician";

  // Scanner Preferences (Persisted in AsyncStorage)
  const [vibrateOnScan, setVibrateOnScan] = useState(true);
  const [autoFlashlight, setAutoFlashlight] = useState(false);
  const [beepOnScan, setBeepOnScan] = useState(true);
  const [beepSoundStyle, setBeepSoundStyle] =
    useState<BeepSoundStyle>("tech-chirp");

  const currentSoundOption = useMemo(() => {
    return (
      BEEP_SOUND_OPTIONS.find((s) => s.id === beepSoundStyle) ||
      BEEP_SOUND_OPTIONS[0]
    );
  }, [beepSoundStyle]);

  // Sync State
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState("Checking...");
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);

  useEffect(() => {
    return settingsService.subscribeOutboxChanges(() => {
      settingsService
        .getOutboxCount()
        .then((cnt) => {
          if (isMountedRef.current) setPendingOutboxCount(cnt);
        })
        .catch(() => {});
    });
  }, []);
  const [syncToast, setSyncToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  // Logout Modal State
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const showSyncToast = useCallback(
    (message: string, type: "success" | "error") => {
      if (syncToastTimerRef.current) {
        clearTimeout(syncToastTimerRef.current);
      }
      setSyncToast({ message, type });
      syncToastTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) setSyncToast(null);
        syncToastTimerRef.current = null;
      }, 3800);
    },
    [],
  );

  // Load and refresh persisted settings on mount and screen focus
  useFocusEffect(
    useCallback(() => {
      let isMounted = true;
      (async () => {
        try {
          const [prefs, syncTs, outboxCnt] = await Promise.all([
            settingsService.getScannerPreferences(),
            settingsService.getLastSyncTimestamp(),
            settingsService.getOutboxCount(),
          ]);
          if (!isMounted) return;
          setVibrateOnScan(prefs.vibrateOnScan);
          setAutoFlashlight(prefs.autoFlashlight);
          setBeepOnScan(prefs.beepOnScan);
          if (prefs.beepSoundStyle) {
            setBeepSoundStyle(prefs.beepSoundStyle);
          }
          setLastSyncTime(settingsService.formatLastSyncTime(syncTs));
          setPendingOutboxCount(outboxCnt);
        } catch (e) {
          console.warn("Failed to load user settings:", e);
        }
      })();
      return () => {
        isMounted = false;
      };
    }, []),
  );

  const handleToggleVibrate = async (val: boolean) => {
    setVibrateOnScan(val);
    await settingsService.setScannerPreferences({ vibrateOnScan: val });
  };

  const handleToggleAutoFlash = async (val: boolean) => {
    setAutoFlashlight(val);
    await settingsService.setScannerPreferences({ autoFlashlight: val });
  };

  const handleToggleBeep = async (val: boolean) => {
    setBeepOnScan(val);
    await settingsService.setScannerPreferences({ beepOnScan: val });
  };

  // Dynamic Offline Sync (uploads pending Outbox items + refreshes local box & work-order caches)
  const handleSyncData = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const outboxRes = await settingsService.syncOutboxQueue();
      const remainingOutbox = await settingsService.getOutboxCount();
      if (isMountedRef.current) {
        setPendingOutboxCount(remainingOutbox);
      }

      if (outboxRes.authExpired) {
        showSyncToast(
          "Session expired. Tap Sign Out → Keep Queue, then sign back in to upload.",
          "error",
        );
        return;
      }

      const [res, subsRes] = await Promise.all([
        boxService.getAll(),
        subscriberService.getAllSubscribers().catch(() => null),
      ]);
      if (!isMountedRef.current) return;

      if (subsRes && subsRes.success && Array.isArray(subsRes.subscribers)) {
        await settingsService.saveOfflineWorkOrders(subsRes.subscribers);
      }

      if (res.success && Array.isArray(res.boxes)) {
        await settingsService.saveOfflineBoxes(res.boxes);
        const nowIso = new Date().toISOString();
        if (!isMountedRef.current) return;
        setLastSyncTime(settingsService.formatLastSyncTime(nowIso));
        const uploadedNote =
          outboxRes.syncedCount > 0
            ? ` Uploaded ${outboxRes.syncedCount} pending record${outboxRes.syncedCount === 1 ? "" : "s"}.`
            : "";
        showSyncToast(
          `Synced ${res.boxes.length} box records & work orders for offline use.${uploadedNote}`,
          "success",
        );
      } else {
        showSyncToast(
          res.message || "Sync failed: Could not load distribution boxes.",
          "error",
        );
      }
    } catch (e: any) {
      console.warn("Sync offline data error:", e?.message || e);
      if (isMountedRef.current) {
        showSyncToast("Sync failed: Server connection unavailable.", "error");
      }
    } finally {
      if (isMountedRef.current) {
        setIsSyncing(false);
      }
    }
  };

  // Sign Out Handler (clears shared-device caches; optionally preserves user-scoped Outbox for re-auth)
  const handleConfirmLogout = async (preserveOutbox = false) => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await settingsService.clearOfflineUserData({ preserveOutbox });
      await authService.logout(user);
      if (isMountedRef.current) {
        setShowLogoutModal(false);
      }
      router.replace("/auth/sign-in");
    } finally {
      if (isMountedRef.current) {
        setIsLoggingOut(false);
      }
    }
  };

  const appVersion = Constants.expoConfig?.version || "1.0.0";

  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-[#f8fafc]">
      <StatusBar style="dark" />

      {/* Main Container */}
      <View className="flex-1 px-4 pt-3 max-w-[600px] w-full self-center">
        {/* Top Header */}
        <View className="flex-row items-center justify-between mb-4">
          <View className="flex-1">
            <Text className="text-[11px] font-poppins-semibold tracking-wider text-[#64748b] uppercase">
              MultiFactors Sales
            </Text>
            <Text className="text-2xl font-poppins-bold text-[#0f172a] mt-0.5">
              Menu & Settings
            </Text>
          </View>
          <View className="w-10 h-10 rounded-2xl bg-[#4d6029]/10 items-center justify-center border border-[#4d6029]/20">
            <Ionicons name="settings-outline" size={22} color="#4d6029" />
          </View>
        </View>

        {/* Sync Toast Notification */}
        {syncToast && (
          <View
            className={`rounded-xl py-2.5 px-4 mb-3 flex-row items-center justify-between shadow-sm ${
              syncToast.type === "error" ? "bg-rose-600" : "bg-emerald-600"
            }`}
          >
            <View className="flex-row items-center flex-1 mr-2">
              <Ionicons
                name={
                  syncToast.type === "error"
                    ? "alert-circle"
                    : "checkmark-circle"
                }
                size={18}
                color="#ffffff"
              />
              <Text className="text-xs font-poppins-semibold text-white ml-2 flex-1">
                {syncToast.message}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setSyncToast(null)}>
              <Ionicons name="close" size={16} color="#ffffff" />
            </TouchableOpacity>
          </View>
        )}

        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 32 }}
        >
          {/* Technician Profile Card */}
          <View className="bg-white rounded-2xl p-4 mb-4 border border-slate-200/80 shadow-sm shadow-slate-200/40">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center flex-1 pr-2">
                <View className="w-12 h-12 rounded-2xl bg-[#4d6029] items-center justify-center mr-3 shadow-sm shadow-[#4d6029]/20">
                  <Text className="text-lg font-poppins-bold text-white">
                    {initials}
                  </Text>
                </View>
                <View className="flex-1">
                  <Text className="text-base font-poppins-bold text-[#0f172a]">
                    {fullName}
                  </Text>
                  <Text className="text-xs font-poppins-medium text-[#64748b] mt-0.5">
                    {email}
                  </Text>
                  <Text className="text-[11px] font-poppins-semibold text-[#4d6029] mt-0.5">
                    {roleLabel}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Section 1: Scanner Preferences */}
          <View className="mb-4">
            <Text className="text-[11px] font-poppins-bold text-[#64748b] tracking-wider uppercase mb-2 ml-1">
              Scanner Preferences
            </Text>

            <View className="bg-white rounded-2xl border border-slate-200/80 shadow-sm shadow-slate-200/40 overflow-hidden">
              {/* Vibrate on Scan */}
              <View className="p-4 flex-row items-center justify-between border-b border-slate-100">
                <View className="flex-row items-center flex-1 pr-3">
                  <View className="w-8 h-8 rounded-xl bg-slate-100 items-center justify-center mr-3">
                    <MaterialCommunityIcons
                      name="vibrate"
                      size={18}
                      color="#475569"
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Vibrate on QR Scan
                    </Text>
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5">
                      Haptic pulse upon successful detection
                    </Text>
                  </View>
                </View>
                <Switch
                  value={vibrateOnScan}
                  onValueChange={handleToggleVibrate}
                  trackColor={{ false: "#cbd5e1", true: "#4d6029" }}
                  thumbColor="#ffffff"
                />
              </View>

              {/* Always Enable Flashlight on Scanner */}
              <View className="p-4 flex-row items-center justify-between border-b border-slate-100">
                <View className="flex-row items-center flex-1 pr-3">
                  <View className="w-8 h-8 rounded-xl bg-slate-100 items-center justify-center mr-3">
                    <Ionicons
                      name="flashlight-outline"
                      size={18}
                      color="#475569"
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Always Enable Flashlight on Scanner
                    </Text>
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5">
                      Turn on the camera torch whenever the QR scanner opens
                    </Text>
                  </View>
                </View>
                <Switch
                  value={autoFlashlight}
                  onValueChange={handleToggleAutoFlash}
                  trackColor={{ false: "#cbd5e1", true: "#4d6029" }}
                  thumbColor="#ffffff"
                />
              </View>

              {/* Beep Sound on Scan */}
              <View className="p-4 flex-row items-center justify-between border-b border-slate-100">
                <View className="flex-row items-center flex-1 pr-3">
                  <View className="w-8 h-8 rounded-xl bg-slate-100 items-center justify-center mr-3">
                    <Ionicons
                      name="volume-medium-outline"
                      size={18}
                      color="#475569"
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Beep Sound on Scan
                    </Text>
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5">
                      Play confirmation audio tone
                    </Text>
                  </View>
                </View>
                <Switch
                  value={beepOnScan}
                  onValueChange={handleToggleBeep}
                  trackColor={{ false: "#cbd5e1", true: "#4d6029" }}
                  thumbColor="#ffffff"
                />
              </View>

              {/* Beep Sound Tone Selector Page Navigation */}
              <TouchableOpacity
                onPress={() => router.push("/user/scan-sound")}
                activeOpacity={0.7}
                className={`px-4 py-3 bg-slate-50/70 flex-row items-center justify-between active:bg-slate-100 ${
                  beepOnScan ? "" : "opacity-60"
                }`}
              >
                <View className="flex-row items-center flex-1 pr-2">
                  <View className="w-8 h-8 rounded-xl bg-[#4d6029]/10 items-center justify-center mr-3 border border-[#4d6029]/20">
                    <Ionicons name="musical-note" size={16} color="#4d6029" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Beep Sound Tone
                    </Text>
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5">
                      {beepOnScan ? "Current: " : "Muted · "}
                      <Text className="font-poppins-bold text-[#4d6029]">
                        {currentSoundOption.name}
                      </Text>
                    </Text>
                  </View>
                </View>
                <View className="flex-row items-center">
                  <Text className="text-[10px] font-poppins-semibold text-[#4d6029] mr-1">
                    Change
                  </Text>
                  <Ionicons name="chevron-forward" size={14} color="#4d6029" />
                </View>
              </TouchableOpacity>
            </View>
          </View>

          {/* Section 2: System & Account */}
          <View className="mb-4">
            <Text className="text-[11px] font-poppins-bold text-[#64748b] tracking-wider uppercase mb-2 ml-1">
              System & Account
            </Text>

            <View className="bg-white rounded-2xl border border-slate-200/80 shadow-sm shadow-slate-200/40 overflow-hidden">
              {/* Sync Box Data Offline */}
              <View className="p-4 flex-row items-center justify-between border-b border-slate-100">
                <View className="flex-row items-center flex-1 pr-3">
                  <View className="w-8 h-8 rounded-xl bg-emerald-50 items-center justify-center mr-3">
                    <Ionicons name="sync-outline" size={18} color="#4d6029" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Sync Box Data & Outbox
                    </Text>
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5">
                      Last updated: {lastSyncTime}
                      {pendingOutboxCount > 0
                        ? ` · ${pendingOutboxCount} pending upload`
                        : ""}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={handleSyncData}
                  disabled={isSyncing}
                  className="bg-[#4d6029]/10 px-3 py-1.5 rounded-lg border border-[#4d6029]/20 flex-row items-center active:bg-[#4d6029]/20"
                  activeOpacity={0.8}
                >
                  {isSyncing ? (
                    <ActivityIndicator
                      size="small"
                      color="#4d6029"
                      style={{ marginRight: 4 }}
                    />
                  ) : (
                    <Ionicons
                      name="refresh-outline"
                      size={13}
                      color="#4d6029"
                      style={{ marginRight: 4 }}
                    />
                  )}
                  <Text className="text-xs font-poppins-semibold text-[#4d6029]">
                    {isSyncing ? "Syncing..." : "Sync"}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Change Password */}
              <TouchableOpacity
                onPress={() => router.push("/user/change-password")}
                className="p-4 flex-row items-center justify-between border-b border-slate-100 active:bg-slate-50"
                activeOpacity={0.75}
              >
                <View className="flex-row items-center flex-1 pr-3">
                  <View className="w-8 h-8 rounded-xl bg-slate-100 items-center justify-center mr-3">
                    <Ionicons name="key-outline" size={18} color="#475569" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-[#0f172a]">
                      Change Password
                    </Text>
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5">
                      Update your login security credentials
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
              </TouchableOpacity>

              {/* Sign Out */}
              <TouchableOpacity
                onPress={() => setShowLogoutModal(true)}
                className="p-4 flex-row items-center justify-between active:bg-rose-50/50"
                activeOpacity={0.75}
              >
                <View className="flex-row items-center flex-1 pr-3">
                  <View className="w-8 h-8 rounded-xl bg-rose-50 items-center justify-center mr-3 border border-rose-100">
                    <Ionicons
                      name="log-out-outline"
                      size={18}
                      color="#e11d48"
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-poppins-bold text-[#e11d48]">
                      Sign Out
                    </Text>
                    <Text className="text-[10px] font-poppins-medium text-[#64748b] mt-0.5">
                      Log out of user session
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#f43f5e" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Footer Metadata */}
          <View className="items-center justify-center pt-3">
            <Text className="text-[9px] font-poppins-medium text-[#cbd5e1] mt-0.5">
              ScanOps · Version {appVersion}
            </Text>
          </View>
        </ScrollView>
      </View>

      {/* Sign Out Confirmation Modal */}
      <Modal
        visible={showLogoutModal}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!isLoggingOut) setShowLogoutModal(false);
        }}
      >
        <View className="flex-1 bg-black/60 justify-center px-5">
          <View className="bg-white rounded-3xl p-6 max-w-sm w-full self-center items-center shadow-2xl">
            <View className="w-14 h-14 rounded-2xl bg-rose-50 items-center justify-center mb-3 border border-rose-100">
              <Ionicons name="log-out-outline" size={28} color="#e11d48" />
            </View>

            <Text className="text-base font-poppins-bold text-[#0f172a] text-center">
              Sign Out?
            </Text>
            <Text className="text-xs font-poppins text-[#64748b] text-center mt-1 mb-4">
              Are you sure you want to end your current session? You will need
              to log in again.
            </Text>

            {pendingOutboxCount > 0 && (
              <View className="w-full bg-amber-50 border border-amber-200 rounded-2xl p-3 mb-4 flex-row items-start">
                <Ionicons
                  name="warning"
                  size={16}
                  color="#d97706"
                  style={{ marginTop: 1 }}
                />
                <Text className="text-[11px] font-poppins-medium text-amber-900 ml-2 flex-1">
                  You have {pendingOutboxCount} unsynced offline{" "}
                  {pendingOutboxCount === 1 ? "record" : "records"}. Choose{" "}
                  <Text className="font-poppins-bold">Keep Queue</Text> if you
                  are re-signing in to refresh an expired session (saved under
                  your account only).
                </Text>
              </View>
            )}

            {pendingOutboxCount > 0 ? (
              <View className="w-full gap-2">
                <TouchableOpacity
                  onPress={() => handleConfirmLogout(true)}
                  disabled={isLoggingOut}
                  className="w-full bg-[#4d6029] py-3 rounded-xl flex-row items-center justify-center shadow-sm"
                  activeOpacity={0.88}
                >
                  {isLoggingOut ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text className="text-xs font-poppins-bold text-white">
                      Sign Out & Keep Unsynced Queue
                    </Text>
                  )}
                </TouchableOpacity>

                <View className="flex-row gap-2.5 w-full">
                  <TouchableOpacity
                    onPress={() => setShowLogoutModal(false)}
                    disabled={isLoggingOut}
                    className="flex-1 bg-slate-100 py-3 rounded-xl items-center justify-center"
                    activeOpacity={0.8}
                  >
                    <Text className="text-xs font-poppins-semibold text-[#64748b]">
                      Cancel
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleConfirmLogout(false)}
                    disabled={isLoggingOut}
                    className="flex-1 bg-rose-600 py-3 rounded-xl items-center justify-center shadow-sm"
                    activeOpacity={0.88}
                  >
                    <Text className="text-xs font-poppins-bold text-white">
                      Discard & Sign Out
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View className="flex-row gap-3 w-full">
                <TouchableOpacity
                  onPress={() => setShowLogoutModal(false)}
                  disabled={isLoggingOut}
                  className="flex-1 bg-slate-100 py-3 rounded-xl items-center justify-center"
                  activeOpacity={0.8}
                >
                  <Text className="text-xs font-poppins-semibold text-[#64748b]">
                    Cancel
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => handleConfirmLogout(false)}
                  disabled={isLoggingOut}
                  className="flex-1 bg-rose-600 py-3 rounded-xl flex-row items-center justify-center shadow-sm"
                  activeOpacity={0.88}
                >
                  {isLoggingOut ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text className="text-xs font-poppins-bold text-white">
                      Sign Out
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
