import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppProvider, useApp } from '@/state/app';
import { BrandMark } from '@/ui/brand';
import { ToastProvider } from '@/ui/kit';
import { useMotion } from '@/ui/motion';
import { FONTS, useTheme } from '@/ui/theme';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONTS);
  return (
    <SafeAreaProvider>
      <AppProvider>
        <Root fontsReady={fontsLoaded || !!fontError} />
      </AppProvider>
    </SafeAreaProvider>
  );
}

function Root({ fontsReady }: { fontsReady: boolean }) {
  const { ready, session, prefs } = useApp();
  const t = useTheme();
  const motion = useMotion();
  // Native screen transitions: iPhone-style pushes on both platforms, a fade on slow phones, none with Reduce Motion.
  const animation = motion === 'off' ? 'none' : motion === 'lite' ? 'fade' : Platform.OS === 'android' ? 'ios_from_right' : 'default';

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(t.c.bg).catch(() => {});
  }, [t.c.bg]);

  if (!ready || !fontsReady) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.bg }}>
        <BrandMark size={72} />
      </View>
    );
  }

  const role = session?.role;
  return (
    <ToastProvider>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      {/* A new language rebuilds the screens, so every text is read again. */}
      <Stack key={prefs.lang} screenOptions={{ headerShown: false, animation, contentStyle: { backgroundColor: t.c.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={!session}>
          <Stack.Screen name="welcome" />
          <Stack.Screen name="login" />
        </Stack.Protected>

        <Stack.Protected guard={role === 'patient'}>
          <Stack.Screen name="patient" />
          <Stack.Screen name="appointments" />
          <Stack.Screen name="doctor-page" />
          <Stack.Screen name="confirm" />
          <Stack.Screen name="booked" options={{ gestureEnabled: false, animation: motion === 'off' ? 'none' : 'fade' }} />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="children" />
          <Stack.Screen name="contacts" />
          <Stack.Screen name="review" options={{ presentation: 'modal' }} />
        </Stack.Protected>

        <Stack.Protected guard={role === 'doctor'}>
          <Stack.Screen name="doctor" />
          <Stack.Screen name="patient-card" />
          <Stack.Screen name="protocol" />
        </Stack.Protected>

        <Stack.Protected guard={role === 'manager'}>
          <Stack.Screen name="manager" />
          <Stack.Screen name="reviews" />
          <Stack.Screen name="audit" />
          <Stack.Screen name="news" />
          <Stack.Screen name="guardians" />
        </Stack.Protected>

        <Stack.Protected guard={!!session}>
          <Stack.Screen name="visit" />
          <Stack.Screen name="chat" />
          <Stack.Screen name="faq" />
        </Stack.Protected>
      </Stack>
    </ToastProvider>
  );
}
