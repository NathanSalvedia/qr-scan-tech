import { Tabs } from "expo-router";
import { UserBottomNavigation } from "@/components/user-bottom-navigation";

export default function UserTabsLayout() {
  return (
    <Tabs
      initialRouteName="dashboard"
      screenOptions={{
        headerShown: false,
        animation: "none",
        sceneStyle: { backgroundColor: "#f8fafc" },
      }}
      tabBar={(props) => <UserBottomNavigation tabBarProps={props} />}
    >
      <Tabs.Screen name="dashboard" />
      <Tabs.Screen name="map" />
      <Tabs.Screen name="boxes" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
