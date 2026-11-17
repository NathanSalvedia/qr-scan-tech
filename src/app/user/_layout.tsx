import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { View, ActivityIndicator, Alert, Platform } from 'react-native';
import { useAuth } from '@/services/auth-state';

export default function UserLayout() {
  const { isAuthenticated, isAdmin, isHydrated, logout } = useAuth();
  const isWeb = Platform.OS === 'web';

  useEffect(() => {
    if (!isHydrated) return;

    if (isWeb) {
      if (isAuthenticated) {
        logout();
      }
      if (typeof window !== 'undefined') {
        window.alert(
          'Web Access Restricted: Technician/User accounts cannot sign in through the web portal. Please use the ScanOps Mobile App.'
        );
      }
      router.replace('/auth/sign-in');
      return;
    }

    if (!isAuthenticated) {
      router.replace('/auth/sign-in');
      return;
    }

    if (isAdmin) {
      logout();
      Alert.alert(
        'Mobile Access Restricted',
        'Administrator accounts cannot sign in through the mobile app. Please use the Web Management Console.'
      );
      router.replace('/auth/sign-in');
    }
  }, [isAuthenticated, isAdmin, isHydrated, isWeb, logout]);

  if (!isHydrated || isWeb || !isAuthenticated || isAdmin) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="small" color="#4d6029" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'none',
          contentStyle: { backgroundColor: '#f8fafc' },
        }}
      >
        <Stack.Screen name="dashboard" options={{ animation: 'none' }} />
        <Stack.Screen name="map" options={{ animation: 'none' }} />
        <Stack.Screen name="scanner" options={{ animation: 'none' }} />
        <Stack.Screen name="boxes" options={{ animation: 'none' }} />
        <Stack.Screen name="box-details" options={{ animation: 'none' }} />
        <Stack.Screen name="profile" options={{ animation: 'none' }} />
        <Stack.Screen name="scan-sound" options={{ animation: 'none' }} />
        <Stack.Screen name="change-password" options={{ animation: 'none' }} />
      </Stack>
    </View>
  );
}
