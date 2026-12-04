import { useEffect, useRef } from 'react';
import { Stack, router } from 'expo-router';
import { View, ActivityIndicator, Alert, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useAuth } from '@/services/auth-state';
import { settingsService } from '@/services/settings';

export default function UserLayout() {
  const { isAuthenticated, isAdmin, isHydrated, logout } = useAuth();
  const isWeb = Platform.OS === 'web';
  const wasOfflineRef = useRef(false);

  // Auto-drain offline Outbox queue across all technician screens when network reconnects
  useEffect(() => {
    if (isWeb || !isHydrated || !isAuthenticated || isAdmin) return;

    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected) && state.isInternetReachable !== false;
      if (!online) {
        wasOfflineRef.current = true;
        return;
      }

      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        if (settleTimer) clearTimeout(settleTimer);
        // Brief settle delay so newly acquired cellular/Wi-Fi routes are ready
        settleTimer = setTimeout(() => {
          settingsService
            .getOutboxCount()
            .then((count) => {
              if (count > 0) {
                return settingsService.syncOutboxQueue();
              }
            })
            .catch(() => {});
        }, 1500);
      }
    });

    return () => {
      unsubscribe();
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, [isAuthenticated, isAdmin, isHydrated, isWeb]);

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
        <Stack.Screen name="tabs" options={{ animation: 'none' }} />
        <Stack.Screen name="scanner" options={{ animation: 'none' }} />
        <Stack.Screen name="box-details" options={{ animation: 'none' }} />
        <Stack.Screen name="scan-sound" options={{ animation: 'none' }} />
        <Stack.Screen name="change-password" options={{ animation: 'none' }} />
      </Stack>
    </View>
  );
}
