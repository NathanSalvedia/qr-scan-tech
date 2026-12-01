import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { router, usePathname } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { authService } from "@/services/auth";
import { AuthUser, useAuth } from "@/services/auth-state";

export const SIDEBAR_COLLAPSED_STORAGE_KEY = "@admin_sidebar_collapsed";

// Global in-memory cache & reactive listeners for instantaneous cross-route sync
let cachedSidebarCollapsed = false;
let isStorageHydrated = false;
const listeners = new Set<() => void>();

function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot() {
  return cachedSidebarCollapsed;
}

function getServerSnapshot() {
  return false;
}

// Synchronous check on Web to prevent layout flicker/shift on load or refresh
if (Platform.OS === "web" && typeof window !== "undefined" && window.localStorage) {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
    if (saved !== null) {
      cachedSidebarCollapsed = saved === "true";
      isStorageHydrated = true;
    }
  } catch {
    // ignore
  }
}

export function setSidebarCollapsed(collapsed: boolean) {
  cachedSidebarCollapsed = collapsed;
  listeners.forEach((listener) => listener());

  if (Platform.OS === "web" && typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
    } catch {
      // ignore
    }
  }
  AsyncStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed)).catch(() => {});
}

export function toggleSidebarCollapse() {
  setSidebarCollapsed(!cachedSidebarCollapsed);
}

export function useSidebarCollapse() {
  const collapsed = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    if (!isStorageHydrated) {
      AsyncStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)
        .then((saved) => {
          if (saved !== null) {
            cachedSidebarCollapsed = saved === "true";
            listeners.forEach((listener) => listener());
          }
        })
        .catch(() => {})
        .finally(() => {
          isStorageHydrated = true;
        });
    }
  }, []);

  return {
    isCollapsed: collapsed,
    setIsCollapsed: setSidebarCollapsed,
    toggleSidebar: toggleSidebarCollapse,
  };
}

export interface SidebarBadgeCounts {
  boxes?: number | string;
  newQr?: number | string;
  technicians?: number | string;
  logs?: number | string;
  [key: string]: number | string | undefined;
}

export interface SidebarNavigationProps {
  activeRoute?: string;
  onNavigate?: (route: string) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  className?: string;
  locationLabel?: string;
  badgeCounts?: SidebarBadgeCounts;
  user?: AuthUser | null;
}

interface MenuItem {
  title: string;
  route: string;
  icon: string;
  iconType: "ionicons" | "material";
  badge?: string;
  badgeType?: "default" | "amber" | "green";
}

/**
 * Helper to compute user initials (e.g., "AD", "SA")
 */
function getUserInitials(user: AuthUser | null): string {
  if (!user) return "AD";

  const first = user.firstName?.trim();
  const last = user.lastName?.trim();

  if (first && last) {
    return `${first[0]}${last[0]}`.toUpperCase();
  }
  if (first) {
    return first.slice(0, 2).toUpperCase();
  }
  if (user.name?.trim()) {
    const parts = user.name.trim().split(" ").filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return user.name.trim().slice(0, 2).toUpperCase();
  }
  if (user.email) {
    return user.email.slice(0, 2).toUpperCase();
  }
  return "AD";
}

/**
 * Helper to get clean display name
 */
function getUserDisplayName(user: AuthUser | null): string {
  if (!user) return "Administrator";

  const first = user.firstName?.trim();
  const last = user.lastName?.trim();

  if (first && last) {
    return `${first} ${last}`;
  }
  if (first) return first;
  if (user.name?.trim()) return user.name.trim();
  if (user.email) return user.email.split("@")[0];
  return "Administrator";
}

/**
 * Helper to get formatted user role
 */
function getUserDisplayRole(user: AuthUser | null): string {
  if (!user?.role) return "System Admin";

  const roleLower = user.role.toLowerCase();
  if (roleLower === "admin") return "System Admin";
  if (roleLower === "technician" || roleLower === "user") return "Field Technician";
  return user.role.charAt(0).toUpperCase() + user.role.slice(1);
}

export function SidebarNavigation({
  activeRoute: explicitActiveRoute,
  onNavigate,
  collapsed: externalCollapsed,
  onToggleCollapse,
  className = "",
  locationLabel = "Admin Portal · Iligan",
  badgeCounts,
  user: propUser,
}: SidebarNavigationProps) {
  // Reactive Auth state
  const { user: contextUser } = useAuth();
  const currentUser = propUser !== undefined ? propUser : contextUser;

  // Active route: falls back to current router pathname if activeRoute is omitted
  const currentPath = usePathname();
  const activeRoute = explicitActiveRoute || currentPath || "/admin/dashboard";

  // Persistent sidebar collapse state (synced across screens & routes)
  const { isCollapsed: persistentCollapsed, toggleSidebar } = useSidebarCollapse();
  const isCollapsed =
    externalCollapsed !== undefined ? externalCollapsed : persistentCollapsed;

  const handleToggle = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      toggleSidebar();
    }
  };

  // Dynamic box counts calculation - strictly from passed dynamic props
  const totalBoxesCount =
    badgeCounts?.boxes !== undefined ? String(badgeCounts.boxes) : undefined;

  const needsTagCount =
    badgeCounts?.newQr !== undefined ? String(badgeCounts.newQr) : undefined;

  const menuItems: MenuItem[] = [
    {
      title: "Dashboard",
      route: "/admin/dashboard",
      icon: "grid-outline",
      iconType: "ionicons",
    },
    {
      title: "Distribution Boxes",
      route: "/admin/box-management",
      icon: "server-network",
      iconType: "material",
      badge: totalBoxesCount,
      badgeType: "default",
    },
    {
      title: "Print QR",
      route: "/admin/qr-print",
      icon: "printer",
      iconType: "material",
      badge: needsTagCount,
      badgeType: "amber",
    },
    {
      title: "Technicians",
      route: "/admin/technicians",
      icon: "people-outline",
      iconType: "ionicons",
      badge: badgeCounts?.technicians ? String(badgeCounts.technicians) : undefined,
      badgeType: "default",
    },
    {
      title: "Activity Logs",
      route: "/admin/activity-logs",
      icon: "shield-checkmark-outline",
      iconType: "ionicons",
      badge: badgeCounts?.logs ? String(badgeCounts.logs) : undefined,
      badgeType: "default",
    },
    {
      title: "Settings",
      route: "/admin/settings",
      icon: "settings-outline",
      iconType: "ionicons",
    },
  ];

  const handleItemPress = (route: string) => {
    if (onNavigate) {
      onNavigate(route);
      return;
    }
    if (activeRoute === route) return;
    router.push(route as any);
  };

  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = () => {
    setShowLogoutModal(true);
  };

  const handleConfirmSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await authService.logout(currentUser);
      setShowLogoutModal(false);
      router.replace("/auth/sign-in");
    } finally {
      setIsSigningOut(false);
    }
  };

  const initials = getUserInitials(currentUser);
  const displayName = getUserDisplayName(currentUser);
  const displayRole = getUserDisplayRole(currentUser);

  return (
    <View
      className={`bg-white border-r border-slate-200/80 h-full flex-col justify-between transition-all duration-300 ${
        isCollapsed ? "w-20" : "w-72"
      } ${className}`}
    >
      <View className="flex-1 min-h-0 overflow-hidden">
        {/* Top Header: Hamburger Button & MultiFactors Logo */}
        <View
          className={`px-4 py-5 border-b border-slate-100 flex-row items-center ${
            isCollapsed ? "justify-center" : "justify-between"
          }`}
        >
          {/* Olive Green Hamburger Menu Button */}
          <TouchableOpacity
            onPress={handleToggle}
            activeOpacity={0.8}
            className="w-11 h-11 rounded-2xl bg-[#4d6029] items-center justify-center shadow-sm"
            accessibilityLabel="Toggle Sidebar"
          >
            <Ionicons name="menu-outline" size={24} color="#ffffff" />
          </TouchableOpacity>

          {/* Logo & Portal Subtitle (Expanded Mode) */}
          {!isCollapsed && (
            <View className="flex-1 ml-3.5">
              <Image
                source={require("@/assets/images/logo-final.jpg")}
                style={{ width: 145, height: 32 }}
                resizeMode="contain"
              />
              <View className="flex-row items-center mt-1">
                <View className="w-2 h-2 rounded-full bg-[#4d6029] mr-1.5" />
                <Text className="text-[11px] font-poppins-medium text-[#4d6029]">
                  {locationLabel}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Section Title */}
        {!isCollapsed && (
          <View className="px-5 pt-6 pb-2">
            <Text className="text-[11px] font-poppins-semibold text-[#8a99ad] uppercase tracking-wider">
              MAIN NAVIGATION
            </Text>
          </View>
        )}

        {/* Navigation Items List */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          className={`py-2 ${isCollapsed ? "px-2.5" : "px-4"}`}
          contentContainerStyle={{ paddingBottom: 20 }}
        >
          {menuItems.map((item) => {
            const isActive = activeRoute === item.route;
            return (
              <TouchableOpacity
                key={item.route}
                onPress={() => handleItemPress(item.route)}
                activeOpacity={0.8}
                className={`flex-row items-center rounded-2xl mb-2 transition-all relative ${
                  isCollapsed ? "p-3 justify-center" : "px-4 py-3.5"
                } ${
                  isActive
                    ? "bg-[#4d6029] shadow-sm shadow-[#4d6029]/30"
                    : "bg-transparent hover:bg-slate-50"
                }`}
              >
                {/* Menu Icon */}
                <View className="relative">
                  {item.iconType === "material" ? (
                    <MaterialCommunityIcons
                      name={item.icon as any}
                      size={21}
                      color={isActive ? "#ffffff" : "#64748b"}
                    />
                  ) : (
                    <Ionicons
                      name={item.icon as any}
                      size={21}
                      color={isActive ? "#ffffff" : "#64748b"}
                    />
                  )}
                  {/* Collapsed notification dot */}
                  {isCollapsed && item.badge && (
                    <View
                      className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-white ${
                        item.badgeType === "amber"
                          ? "bg-amber-500"
                          : "bg-[#4d6029]"
                      }`}
                    />
                  )}
                </View>

                {/* Menu Title & Badge (Expanded Mode) */}
                {!isCollapsed && (
                  <View className="flex-1 flex-row items-center justify-between ml-3">
                    <Text
                      numberOfLines={1}
                      className={`text-sm ${
                        isActive
                          ? "text-white font-poppins-bold"
                          : "text-[#1e293b] font-poppins-medium"
                      }`}
                    >
                      {item.title}
                    </Text>

                    {item.badge && (
                      <View
                        className={`px-2 py-0.5 rounded-full ${
                          isActive
                            ? "bg-white/20"
                            : item.badgeType === "amber"
                              ? "bg-amber-100"
                              : "bg-slate-100"
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-poppins-bold ${
                            isActive
                              ? "text-white"
                              : item.badgeType === "amber"
                                ? "text-amber-800"
                                : "text-slate-600"
                          }`}
                        >
                          {item.badge}
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Footer / User Profile Card */}
      <View className="p-3.5 border-t border-slate-100">
        {isCollapsed ? (
          /* Collapsed User Avatar (no logout button when collapsed) */
          <View className="w-12 h-12 rounded-2xl bg-[#e2e9d8] border border-[#4d6029]/20 items-center justify-center self-center">
            <Text className="text-xs font-poppins-bold text-[#4d6029]">
              {initials}
            </Text>
          </View>
        ) : (
          /* Expanded User Card matching exact mockup */
          <View className="bg-[#f0f4f8] rounded-2xl p-3 border border-slate-200/60 flex-row items-center justify-between">
            <View className="flex-row items-center flex-1 mr-2">
              <View className="w-10 h-10 rounded-xl bg-[#e2e9d8] border border-[#4d6029]/20 items-center justify-center mr-3">
                <Text className="text-xs font-poppins-bold text-[#4d6029]">
                  {initials}
                </Text>
              </View>
              <View className="flex-1">
                <Text
                  numberOfLines={1}
                  className="text-sm font-poppins-bold text-[#0f172a]"
                >
                  {displayName}
                </Text>
                <Text
                  numberOfLines={1}
                  className="text-xs font-poppins text-[#8a99ad]"
                >
                  {displayRole}
                </Text>
              </View>
            </View>

            {/* Logout Icon */}
            <TouchableOpacity
              onPress={handleSignOut}
              accessibilityLabel="Sign Out"
              activeOpacity={0.7}
              className="p-2 rounded-xl hover:bg-rose-50"
            >
              <Ionicons name="log-out-outline" size={20} color="#e11d48" />
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Sign Out Confirmation Modal */}
      <Modal
        visible={showLogoutModal}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!isSigningOut) setShowLogoutModal(false);
        }}
      >
        <View
          className="flex-1 justify-center items-center px-5"
          style={{ backgroundColor: "rgba(15, 23, 42, 0.55)" }}
        >
          <View className="bg-white rounded-3xl p-6 max-w-sm w-full items-center shadow-2xl border border-slate-100">
            <View className="w-14 h-14 rounded-2xl bg-rose-50 items-center justify-center mb-3.5 border border-rose-100">
              <Ionicons name="log-out-outline" size={28} color="#e11d48" />
            </View>

            <Text className="text-lg font-poppins-bold text-[#0f172a] text-center">
              Sign Out?
            </Text>
            <Text className="text-xs font-poppins text-[#64748b] text-center mt-1.5 mb-6 leading-5 px-2">
              Are you sure you want to end your current session? You will need
              to sign in again to access the Admin Portal.
            </Text>

            <View className="flex-row gap-3 w-full">
              <TouchableOpacity
                onPress={() => setShowLogoutModal(false)}
                disabled={isSigningOut}
                className="flex-1 bg-slate-100 hover:bg-slate-200/80 py-3 rounded-xl items-center justify-center"
                activeOpacity={0.8}
              >
                <Text className="text-xs font-poppins-semibold text-[#64748b]">
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleConfirmSignOut}
                disabled={isSigningOut}
                className={`flex-1 bg-rose-600 hover:bg-rose-700 py-3 rounded-xl items-center justify-center shadow-sm ${
                  isSigningOut ? "opacity-75" : ""
                }`}
                activeOpacity={0.85}
              >
                {isSigningOut ? (
                  <View className="flex-row items-center">
                    <ActivityIndicator size="small" color="#ffffff" />
                    <Text className="text-xs font-poppins-bold text-white ml-2">
                      Signing Out...
                    </Text>
                  </View>
                ) : (
                  <Text className="text-xs font-poppins-bold text-white">
                    Sign Out
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export default SidebarNavigation;
