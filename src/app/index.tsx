import React from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/services/auth-state';

export default function Index() {
  const { isHydrated, isAuthenticated, isAdmin, token } = useAuth();

  if (!isHydrated) {
    return (
      <View className="flex-1 bg-[#f0f3f6] items-center justify-center">
        <ActivityIndicator size="small" color="#4d6029" />
      </View>
    );
  }

  // Restore persisted session directly on launch so field technicians can work offline
  if (isAuthenticated && token) {
    if (Platform.OS === 'web' && isAdmin) {
      return <Redirect href="/admin/dashboard" />;
    }
    if (Platform.OS !== 'web' && !isAdmin) {
      return <Redirect href="/user/tabs/dashboard" />;
    }
  }

  return <Redirect href="/auth/sign-in" />;
}
