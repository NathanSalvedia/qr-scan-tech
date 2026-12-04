import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState } from "react";
import {
  Image,
  LayoutChangeEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

export type UserTabRoute =
  | "/user/tabs/dashboard"
  | "/user/tabs/map"
  | "/user/scanner"
  | "/user/tabs/boxes"
  | "/user/tabs/profile";

type TabScreenName = "dashboard" | "map" | "boxes" | "profile";

const TAB_NAME_TO_ROUTE: Record<TabScreenName, UserTabRoute> = {
  dashboard: "/user/tabs/dashboard",
  map: "/user/tabs/map",
  boxes: "/user/tabs/boxes",
  profile: "/user/tabs/profile",
};

interface UserBottomNavigationProps {
  activeRoute?: UserTabRoute;
  tabBarProps?: {
    state: {
      index: number;
      routes: { key: string; name: string }[];
    };
    descriptors: Record<string, { options?: { tabBarStyle?: any } }>;
    navigation: {
      emit: (event: any) => any;
      navigate: (name: string, params?: any) => void;
    };
  };
}

export function UserBottomNavigation({
  activeRoute: explicitActiveRoute,
  tabBarProps,
}: UserBottomNavigationProps) {
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [navWidth, setNavWidth] = useState<number>(windowWidth);

  // Respect tabBarStyle={{ display: 'none' }} (e.g., when Field Map is in fullscreen mode)
  if (tabBarProps) {
    const focusedRoute = tabBarProps.state.routes[tabBarProps.state.index];
    const focusedOptions = focusedRoute
      ? tabBarProps.descriptors[focusedRoute.key]?.options
      : undefined;
    const flatTabBarStyle = StyleSheet.flatten(focusedOptions?.tabBarStyle);
    if (flatTabBarStyle?.display === "none") {
      return null;
    }
  }

  const focusedName = tabBarProps
    ? (tabBarProps.state.routes[tabBarProps.state.index]?.name as TabScreenName)
    : undefined;
  const activeRoute: UserTabRoute =
    explicitActiveRoute ||
    (focusedName && TAB_NAME_TO_ROUTE[focusedName]) ||
    "/user/tabs/dashboard";

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0 && width !== navWidth) {
      setNavWidth(width);
    }
  };

  const bottomInset = Math.max(insets.bottom, 0);
  const barHeight = 78;
  const totalHeight = barHeight + bottomInset;
  const w = navWidth || windowWidth || 380;
  const cx = w / 2;

  // Smooth top corner radius
  const rCorner = 20;

  // Wide, smooth U-cradle cutout framing the extra large circular button
  const cutoutPath = `
    M 0 ${rCorner}
    Q 0 0 ${rCorner} 0
    L ${cx - 56} 0
    C ${cx - 46} 0, ${cx - 40} 24, ${cx - 36} 42
    C ${cx - 32} 60, ${cx - 16} 68, ${cx} 68
    C ${cx + 16} 68, ${cx + 32} 60, ${cx + 36} 42
    C ${cx + 40} 24, ${cx + 46} 0, ${cx + 56} 0
    L ${w - rCorner} 0
    Q ${w} 0 ${w} ${rCorner}
    L ${w} ${totalHeight}
    L 0 ${totalHeight}
    Z
  `;

  // Top contour stroke line with crisp definition
  const borderStrokePath = `
    M 0 ${rCorner}
    Q 0 0 ${rCorner} 0
    L ${cx - 56} 0
    C ${cx - 46} 0, ${cx - 40} 24, ${cx - 36} 42
    C ${cx - 32} 60, ${cx - 16} 68, ${cx} 68
    C ${cx + 16} 68, ${cx + 32} 60, ${cx + 36} 42
    C ${cx + 40} 24, ${cx + 46} 0, ${cx + 56} 0
    L ${w - rCorner} 0
    Q ${w} 0 ${w} ${rCorner}
  `;

  const navigateToTab = (tabName: TabScreenName) => {
    const targetRoute = TAB_NAME_TO_ROUTE[tabName];
    if (tabBarProps) {
      const routeEntry = tabBarProps.state.routes.find((r) => r.name === tabName);
      const isFocused = focusedName === tabName;
      if (routeEntry) {
        const event = tabBarProps.navigation.emit({
          type: "tabPress",
          target: routeEntry.key,
          canPreventDefault: true,
        });
        if (!isFocused && !event.defaultPrevented) {
          tabBarProps.navigation.navigate(tabName);
        }
        return;
      }
    }
    if (activeRoute !== targetRoute) {
      router.replace(targetRoute);
    }
  };

  const handleOpenScanner = () => {
    router.push("/user/scanner");
  };

  const fabOverhang = 10;

  return (
    <View
      onLayout={handleLayout}
      className="relative w-full z-40 bg-transparent"
      style={{
        height: totalHeight + fabOverhang,
        marginTop: -fabOverhang,
        paddingTop: fabOverhang,
        shadowColor: "#0f172a",
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
        elevation: 14,
      }}
    >
      {/* SVG Background Layer with Rounded Top Corners, Deep Center Cradle & Safe-Area Extension */}
      <View
        pointerEvents="none"
        className="absolute left-0 right-0 bottom-0 z-0"
        style={{ top: fabOverhang }}
      >
        <Svg
          width={w}
          height={totalHeight}
          viewBox={`0 0 ${w} ${totalHeight}`}
          style={{ position: "absolute", top: 0, left: 0 }}
        >
          <Path d={cutoutPath} fill="#ffffff" />
          <Path
            d={borderStrokePath}
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="1.5"
          />
        </Svg>
      </View>

      {/* Extra Large Floating Action Button (FAB) fully inside container bounds so Android never clips touches */}
      <View
        pointerEvents="box-none"
        className="absolute z-30 items-center justify-center"
        style={{
          left: cx - 35,
          top: 2,
          width: 70,
          height: 70,
        }}
      >
        <TouchableOpacity
          onPress={handleOpenScanner}
          className={`w-[70px] h-[70px] rounded-full items-center justify-center border-[4px] border-white ${
            activeRoute === "/user/scanner" ? "bg-[#3a481f]" : "bg-[#4d6029]"
          }`}
          style={{
            shadowColor: "#4d6029",
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.45,
            shadowRadius: 10,
            elevation: 14,
          }}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Launch QR Scanner"
        >
          <Image
            source={require("@/assets/images/app-logo-white.png")}
            style={{ width: 34, height: 34 }}
            resizeMode="contain"
          />
        </TouchableOpacity>
      </View>

      {/* 4 Standard Nav Tabs (2 on Left, 2 on Right) */}
      <View
        className="w-full flex-row items-center justify-between px-3 pt-2 pb-2 z-10"
        style={{ height: barHeight }}
      >
        {/* LEFT GROUP: Home & Map */}
        <View className="flex-row items-center justify-around flex-1 pr-3">
          {/* 1. Home */}
          <TouchableOpacity
            onPress={() => navigateToTab("dashboard")}
            className="items-center justify-center py-1 px-2 flex-1 active:opacity-75"
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeRoute === "/user/tabs/dashboard" }}
            accessibilityLabel="Home Dashboard"
          >
            <Ionicons
              name={activeRoute === "/user/tabs/dashboard" ? "home" : "home-outline"}
              size={23}
              color={activeRoute === "/user/tabs/dashboard" ? "#4d6029" : "#64748b"}
            />
            <Text
              className={`text-[10px] mt-0.5 ${
                activeRoute === "/user/tabs/dashboard"
                  ? "text-[#4d6029] font-poppins-bold"
                  : "text-[#64748b] font-poppins-medium"
              }`}
            >
              Home
            </Text>
          </TouchableOpacity>

          {/* 2. Map */}
          <TouchableOpacity
            onPress={() => navigateToTab("map")}
            className="items-center justify-center py-1 px-2 flex-1 active:opacity-75"
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeRoute === "/user/tabs/map" }}
            accessibilityLabel="Field Map"
          >
            <Ionicons
              name={activeRoute === "/user/tabs/map" ? "map" : "map-outline"}
              size={23}
              color={activeRoute === "/user/tabs/map" ? "#4d6029" : "#64748b"}
            />
            <Text
              className={`text-[10px] mt-0.5 ${
                activeRoute === "/user/tabs/map"
                  ? "text-[#4d6029] font-poppins-bold"
                  : "text-[#64748b] font-poppins-medium"
              }`}
            >
              Map
            </Text>
          </TouchableOpacity>
        </View>

        {/* Center Spacer for Extra Large Deep Cutout & FAB */}
        <View style={{ width: 78 }} />

        {/* RIGHT GROUP: Boxes & Menu */}
        <View className="flex-row items-center justify-around flex-1 pl-3">
          {/* 3. Boxes */}
          <TouchableOpacity
            onPress={() => navigateToTab("boxes")}
            className="items-center justify-center py-1 px-2 flex-1 active:opacity-75"
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeRoute === "/user/tabs/boxes" }}
            accessibilityLabel="Distribution Boxes"
          >
            <Ionicons
              name={
                activeRoute === "/user/tabs/boxes" ? "archive" : "archive-outline"
              }
              size={23}
              color={activeRoute === "/user/tabs/boxes" ? "#4d6029" : "#64748b"}
            />
            <Text
              className={`text-[10px] mt-0.5 ${
                activeRoute === "/user/tabs/boxes"
                  ? "text-[#4d6029] font-poppins-bold"
                  : "text-[#64748b] font-poppins-medium"
              }`}
            >
              Boxes
            </Text>
          </TouchableOpacity>

          {/* 4. Menu */}
          <TouchableOpacity
            onPress={() => navigateToTab("profile")}
            className="items-center justify-center py-1 px-2 flex-1 active:opacity-75"
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeRoute === "/user/tabs/profile" }}
            accessibilityLabel="Menu and Settings"
          >
            <Ionicons
              name={activeRoute === "/user/tabs/profile" ? "menu" : "menu-outline"}
              size={24}
              color={activeRoute === "/user/tabs/profile" ? "#4d6029" : "#64748b"}
            />
            <Text
              className={`text-[10px] mt-0.5 ${
                activeRoute === "/user/tabs/profile"
                  ? "text-[#4d6029] font-poppins-bold"
                  : "text-[#64748b] font-poppins-medium"
              }`}
            >
              Menu
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}
