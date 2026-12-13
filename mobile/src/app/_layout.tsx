import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppProvider, useApp } from '@/state/app';
import { LaunchIntro } from '@/ui/launch-intro';
import { ToastProvider } from '@/ui/kit';
import { useMotion } from '@/ui/motion';
import { LockScreen, PinConfirm, PinSetup } from '@/ui/pinpad';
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
  const { ready, prefs } = useApp();
  const [launching, setLaunching] = useState(true);
  const finishLaunch = useCallback(() => setLaunching(false), []);
  const loaded = ready && fontsReady;
  return (
    <>
      {loaded && <Navigation />}
      {launching && <LaunchIntro ready={loaded} calm={prefs.calm} onFinish={finishLaunch} />}
    </>
  );
}

function Navigation() {
  const { session, prefs, locked, pinPrompt } = useApp();
  const t = useTheme();
  const motion = useMotion();
  // Native screen transitions: iPhone-style pushes on both platforms, a fade on slow phones, none with Reduce Motion.
  const animation = motion === 'off' ? 'none' : motion === 'lite' ? 'fade' : Platform.OS === 'android' ? 'ios_from_right' : 'default';

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(t.c.bg).catch(() => {});
  }, [t.c.bg]);

  const role = session?.role;
  // While the code is asked, screen readers (TalkBack, VoiceOver) must not wander into the app underneath.
  const covered = locked || !!pinPrompt;
  return (
    <ToastProvider>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <View style={{ flex: 1 }} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={covered}>
      {/* A new language rebuilds the screens, so every text is read again. */}
      <Stack key={prefs.lang} screenOptions={{ headerShown: false, animation, contentStyle: { backgroundColor: t.c.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={!session}>
          <Stack.Screen name="welcome" />
        </Stack.Protected>
        {/* Someone in with a test account signs in to their own from Profile, on top of the app. */}
        <Stack.Protected guard={!session || !!session.guest}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        {/* Registration: a new number, or a doctor or owner who becomes a patient too. */}
        <Stack.Protected guard={!session || !!session.guest || role === 'doctor' || role === 'manager'}>
          <Stack.Screen name="register" />
        </Stack.Protected>

        {/* A guest walks the patient's app too: the screens themselves ask to sign in where records would be. */}
        <Stack.Protected guard={role === 'patient' || role === 'guest'}>
          <Stack.Screen name="patient" />
          <Stack.Screen name="appointments" />
          <Stack.Screen name="doctor-page" />
          <Stack.Screen name="confirm" />
          <Stack.Screen name="booked" options={{ gestureEnabled: false, animation: motion === 'off' ? 'none' : 'fade' }} />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="children" />
          <Stack.Screen name="contacts" />
          <Stack.Screen name="labs" />
          <Stack.Screen name="documents" />
          <Stack.Screen name="review" options={{ presentation: 'modal' }} />
        </Stack.Protected>

        <Stack.Protected guard={role === 'doctor'}>
          <Stack.Screen name="doctor" />
          <Stack.Screen name="patient-card" />
          <Stack.Screen name="doctor-search" />
          <Stack.Screen name="protocol" />
        </Stack.Protected>

        <Stack.Protected guard={role === 'manager'}>
          <Stack.Screen name="manager" />
          <Stack.Screen name="reviews" />
          <Stack.Screen name="audit" />
          <Stack.Screen name="news" />
          <Stack.Screen name="guardians" />
        </Stack.Protected>

        <Stack.Protected guard={role === 'doctor' || role === 'manager'}>
          <Stack.Screen name="outages" />
        </Stack.Protected>

        <Stack.Protected guard={!!session}>
          <Stack.Screen name="visit" />
          <Stack.Screen name="chat" />
          <Stack.Screen name="faq" />
          <Stack.Screen name="settings" />
        </Stack.Protected>
        <Stack.Screen name="privacy" />
      </Stack>
      </View>
      {/* The code lies over the app: the screens underneath keep their place and load while it is asked. */}
      {locked ? <LockScreen /> : pinPrompt === 'confirm-change' || pinPrompt === 'confirm-off' ? <PinConfirm /> : pinPrompt ? <PinSetup /> : null}
    </ToastProvider>
  );
}
